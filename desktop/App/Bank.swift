import AVFoundation
import Darwin
import CVorbis

enum SoundError: Error { case invalid, duplicate(String), invalidTiming(String), unavailable, unsupportedOgg, tooLarge, status(OSStatus) }
struct Choice: Decodable, Identifiable, Equatable {
    let id: String
    let name: String
}
struct Assignment: Codable, Equatable {
    var voice: String?
    var muted: Bool?
    var volume: Double?
    var tone: Double?
    var audio: String?
}
struct Layout: Codable {
    struct Imported: Codable {
        struct Key: Codable {
            let file: Int
            let upFile: Int?
            let timing: [[Double]]?
        }
        var name: String?
        var files: [String]
        var keys: [String: Key]
    }
    var base: String
    var name: String?
    var overrides: [String: Assignment] = [:]
    var imported: Imported?
}
enum ReturnSound: String, CaseIterable, Codable {
    case typewriter, smallBell = "small-bell", glass, ceramic, woodblock, kalimba, pop

    var name: String { self == .smallBell ? "Small bell" : rawValue.capitalized }
}

struct Sample {
    let left, right: UnsafePointer<Float>
    let frames: Int
    let rate: Double
}
struct Sounds {
    var down: [Sample] = []
    var up: [Sample] = []
}
struct Ranges: Decodable {
    let down, up: [[Int]]
}
func resource<T: Decodable>(_ name: String) throws -> T {
    guard let url = Bundle.main.url(forResource: name, withExtension: "json") else { throw SoundError.invalid }
    return try JSONDecoder().decode(T.self, from: Data(contentsOf: url))
}

// Give each channel its own complete VM pages. Even an attack shorter
// than one page can then stay resident without locking a neighbor's memory.
private final class SamplePages {
    static let page = Int(getpagesize())
    static func padded(_ bytes: Int) -> Int { (bytes + page - 1) / page * page }

    let list: UnsafeMutableAudioBufferListPointer
    let bytes: UnsafeMutableRawPointer
    init(channels: Int, frames: Int) {
        let length = frames * MemoryLayout<Float>.stride
        let stride = Self.padded(length)
        bytes = .allocate(byteCount: stride * channels, alignment: Self.page)
        list = AudioBufferList.allocate(maximumBuffers: channels)
        list.count = channels
        for i in 0..<channels {
            list[i] = AudioBuffer(mNumberChannels: 1, mDataByteSize: UInt32(length), mData: bytes + stride * i)
        }
    }
    deinit {
        bytes.deallocate()
        list.unsafeMutablePointer.deallocate()
    }

    static func buffer(_ format: AVAudioFormat, frames: Int) -> AVAudioPCMBuffer? {
        guard format.commonFormat == .pcmFormatFloat32, !format.isInterleaved else { return nil }
        let pages = SamplePages(channels: Int(format.channelCount), frames: frames)
        return AVAudioPCMBuffer(pcmFormat: format, bufferListNoCopy: pages.list.unsafePointer) { _ in
            withExtendedLifetime(pages) {}
        }
    }
}

// Immutable after preparation. The producer keeps the bank alive for each
// queued or ringing note, even when a different pack has been selected.
final class Bank {
    static let maxFrames = 24_000_000
    private let frameLimit: Int
    let layout: Layout
    private var buffers: [AVAudioPCMBuffer] = []
    private var packs: [String: [String: Sounds]] = [:]
    private(set) var frames = 0
    private(set) var keys: [String: Sounds] = [:]
    private(set) var accents: [ReturnSound: Sample] = [:]
    private(set) var mouse: [String: Sounds] = [:]

    init(_ layout: Layout, choices: [Choice], frameLimit: Int = Bank.maxFrames) throws {
        self.frameLimit = frameLimit
        self.layout = layout
        guard layout.overrides.count <= 256 else { throw SoundError.invalid }
        if let pack = layout.imported { packs["imported"] = try decodePack(pack) }
        func resolve(_ name: String) throws -> [String: Sounds] {
            if let cached = packs[name] { return cached }
            guard choices.contains(where: { $0.id == name }) else { throw SoundError.invalid }
            let sounds = try builtIn(name)
            packs[name] = sounds
            return sounds
        }
        let original = try resolve(layout.base)
        keys = original
        for (key, edit) in layout.overrides {
            guard (0...2).contains(edit.volume ?? 1), (-12...12).contains(edit.tone ?? 0),
                  edit.audio == nil || edit.voice == nil else { throw SoundError.invalid }
            // Keep muted samples available so unmuting doesn't require I/O.
            if let data = edit.audio { keys[key] = try Sounds(down: [sample(decode(data))]) }
            else {
                let source = try resolve(edit.voice ?? layout.base)
                func find(_ sounds: [String: Sounds]) -> Sounds? {
                    sounds[key] ?? (key == "NumpadEnter" ? sounds["Enter"] : nil) ?? sounds["default"]
                }
                keys[key] = find(source) ?? find(original) ?? Sounds()
            }
        }
        packs.removeAll()
    }

    // Shared across keyboards. Load once when enabled, before handing the
    // snapshot to the input loop, and keep ringing notes alive across edits.
    static let returnSounds = try? Bank(accents: ReturnSound.allCases)

    private init(accents: [ReturnSound]) throws {
        frameLimit = Bank.maxFrames
        layout = Layout(base: "")
        for sound in accents {
            guard let url = Bundle.main.url(forResource: "return-" + sound.rawValue, withExtension: "wav")
                else { throw SoundError.invalid }
            self.accents[sound] = try sample(read(url))
        }
        prepareForPlayback()
    }

    init(mouse id: String, pack: Layout.Imported?) throws {
        frameLimit = Bank.maxFrames
        layout = Layout(base: "")
        if let mousePack = pack {
            mouse = try decodePack(mousePack)
            guard mouse["Left"] != nil, mouse["Right"] != nil else { throw SoundError.invalid }
        } else {
            guard Packs.mice.contains(where: { $0.id == id }) else { throw SoundError.invalid }
            mouse = try builtIn(id)
        }
    }

    // Best effort only. Bound wired memory even for large imported packs.
    // Never fault in pages or call mlock from the real-time callback.
    private var locked: [(UnsafeRawPointer, Int)] = []
    func prepareForPlayback(limit: Int = 8 * 1024 * 1024) {
        guard locked.isEmpty else { return }
        var remaining = limit
        let page = SamplePages.page
        // First cover each recording's attack, then wire longer tails with
        // the remaining per-bank allowance. mlock is always best effort.
        for first in [true, false] {
            for buffer in buffers {
                guard let data = buffer.floatChannelData else { continue }
                let size = SamplePages.padded(Int(buffer.frameLength) * MemoryLayout<Float>.stride)
                let start = first ? 0 : page
                let count = first ? min(size, page) : size - page
                for channel in 0..<Int(buffer.format.channelCount) {
                    guard remaining >= page else { return }
                    let raw = UnsafeRawPointer(data[channel]) + start
                    let bytes = min(remaining, count) / page * page
                    if bytes > 0 && mlock(raw, bytes) == 0 {
                        locked.append((raw, bytes))
                        remaining -= bytes
                    }
                }
            }
        }
    }

    private static let cleanup = DispatchQueue(label: "dev.clackety.samples", qos: .utility)
    deinit {
        // The last note can return a bank on the input thread. Release its
        // potentially large PCM allocation and wired pages off that thread.
        guard !locked.isEmpty || frames > 256_000 else { return }
        Self.cleanup.async(execute: DispatchWorkItem { [locked, buffers] in
            withExtendedLifetime(buffers) {
                for (pointer, size) in locked { munlock(pointer, size) }
            }
        })
    }

    private func decodePack(_ pack: Layout.Imported) throws -> [String: Sounds] {
        guard pack.files.count <= 256, pack.keys.count <= 256 else { throw SoundError.invalid }
        let files = try pack.files.map { try decode($0) }
        var imported: [String: Sounds] = [:]
        for (key, entry) in pack.keys {
            guard files.indices.contains(entry.file) else { throw SoundError.invalid }
            let buffer = files[entry.file]
            let scale = buffer.format.sampleRate / 1000
            func slice(_ times: [Double]) throws -> Sample {
                guard times.count == 2, times[0] >= 0, times[1] > times[0],
                      times[1] <= Double(buffer.frameLength) / scale + 100 else { throw SoundError.invalidTiming(key) }
                let start = Int(times[0] * scale)
                let end = min(Int(buffer.frameLength), Int(times[1] * scale))
                guard end > start else { throw SoundError.invalidTiming(key) }
                return try sample(buffer, [start, end - start])
            }
            var sounds: Sounds
            if let timing = entry.timing {
                guard (1...2).contains(timing.count) else { throw SoundError.invalidTiming(key) }
                sounds = try Sounds(down: [slice(timing[0])], up: timing.count == 2 ? [slice(timing[1])] : [])
            } else {
                sounds = try Sounds(down: [sample(buffer)])
            }
            // The portable format can pair a sliced press with a separate release.
            if let up = entry.upFile {
                guard files.indices.contains(up) else { throw SoundError.invalid }
                sounds.up = [try sample(files[up])]
            }
            imported[key] = sounds
        }
        guard !imported.isEmpty else { throw SoundError.invalid }
        return imported
    }

    private func read(_ url: URL) throws -> AVAudioPCMBuffer {
        let file = try AVAudioFile(forReading: url)
        guard file.length > 0, file.length <= Int64(frameLimit - frames),
              (1...2).contains(file.processingFormat.channelCount),
              let buffer = SamplePages.buffer(file.processingFormat, frames: Int(file.length))
        else { throw SoundError.invalid }
        try file.read(into: buffer)
        frames += Int(buffer.frameLength)
        buffers.append(buffer)
        return buffer
    }

    private func decode(_ encoded: String) throws -> AVAudioPCMBuffer {
        guard let data = Data(base64Encoded: encoded) else { throw SoundError.invalid }
        let suffix: String
        switch String(decoding: data.prefix(4), as: UTF8.self) {
        case "RIFF": suffix = "wav"
        case "FORM": suffix = "aiff"
        case "fLaC": suffix = "flac"
        case "OggS": suffix = "ogg"
        default: suffix = data.starts(with: [0x49, 0x44, 0x33]) || data.first == 0xff ? "mp3" : "audio"
        }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString).appendingPathExtension(suffix)
        try data.write(to: url, options: .atomic)
        defer { try? FileManager.default.removeItem(at: url) }
        if suffix == "ogg" { return try readVorbis(url) }
        return try read(url)
    }

    // Imported packs are decoded once on the pack loader, never on the audio thread.
    // Reject chained streams so the channel layout cannot change mid-copy.
    private func readVorbis(_ url: URL) throws -> AVAudioPCMBuffer {
        var file = OggVorbis_File()
        guard ov_fopen(url.path, &file) == 0 else { throw SoundError.unsupportedOgg }
        defer { ov_clear(&file) }
        let count = ov_pcm_total(&file, -1)
        guard ov_streams(&file) == 1, count > 0, count <= Int64(frameLimit - frames),
              let info = ov_info(&file, 0)?.pointee, (1...2).contains(info.channels),
              (8000...192000).contains(info.rate),
              let format = AVAudioFormat(standardFormatWithSampleRate: Double(info.rate), channels: UInt32(info.channels)),
              let buffer = SamplePages.buffer(format, frames: Int(count)),
              let channels = buffer.floatChannelData else { throw SoundError.invalid }
        var source: UnsafeMutablePointer<UnsafeMutablePointer<Float>?>?
        var offset = 0
        while offset < Int(count) {
            let remaining = Int(count) - offset
            let read = ov_read_float(&file, &source, Int32(min(4096, remaining)), nil)
            guard read > 0, read <= remaining, let source else { throw SoundError.invalid }
            for c in 0..<Int(info.channels) {
                guard let pcm = source[c] else { throw SoundError.invalid }
                (channels[c] + offset).update(from: pcm, count: read)
            }
            offset += read
        }
        buffer.frameLength = UInt32(offset)
        frames += offset
        buffers.append(buffer)
        return buffer
    }

    private func sample(_ buffer: AVAudioPCMBuffer, _ range: [Int]? = nil) throws -> Sample {
        let count = Int(buffer.frameLength)
        let r = range ?? [0, count]
        guard r.count == 2, r[0] >= 0, r[0] < count, r[1] > 0, r[1] <= count - r[0],
              let data = buffer.floatChannelData else { throw SoundError.invalid }
        return Sample(left: data[0] + r[0], right: data[buffer.format.channelCount == 2 ? 1 : 0] + r[0],
                      frames: r[1], rate: buffer.format.sampleRate)
    }

    private func builtIn(_ name: String) throws -> [String: Sounds] {
        guard let url = Bundle.main.url(forResource: name, withExtension: "wav") else { throw SoundError.invalid }
        let buffer = try read(url)
        let keys: [String: Ranges] = try resource(name)
        return try keys.mapValues { ranges in
            try Sounds(down: ranges.down.map { try sample(buffer, $0) }, up: ranges.up.map { try sample(buffer, $0) })
        }
    }
}
