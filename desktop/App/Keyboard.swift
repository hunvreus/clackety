import Foundation

// Keep file-backed audio independent of the small, user-editable mix.
// Copies share the same decoded banks until a new source is needed.
struct Keyboard {
    let base: Bank
    private(set) var edits: [String: Assignment] = [:]
    private var sources: [String: Bank] = [:]

    init(base: Bank) { self.base = base }

    func settings(_ code: String) -> Assignment {
        let original = base.layout.overrides[code]
        var edit = edits[code] ?? Assignment()
        edit.volume = edit.volume ?? original?.volume
        edit.tone = edit.tone ?? original?.tone
        edit.muted = edit.muted ?? original?.muted
        return edit
    }

    func source(_ code: String) -> Bank {
        if let id = edits[code]?.voice, let source = sources[id] { return source }
        return base
    }

    var previewKeys: [String] {
        func playable(_ code: String) -> Bool {
            let edit = settings(code)
            guard code != "default", edit.muted != true, edit.volume != 0 else { return false }
            let keys = source(code).keys
            let samples = keys[code] ?? (code == "NumpadEnter" ? keys["Enter"] : nil) ?? keys["default"]
            return samples?.down.isEmpty == false
        }
        let preferred = ["KeyA", "KeyS", "Space", "KeyK", "Enter"].filter(playable)
        if !preferred.isEmpty { return preferred }
        let candidates = Set(base.keys.keys).union(edits.keys)
        return Array(candidates.sorted().filter(playable).prefix(5))
    }

    // Flatten Mac-only references to other keyboards into a portable file.
    // Referenced imported samples share one file table across all keys.
    func export(name: String) throws -> Data {
        var layout = base.layout
        let clean = name.components(separatedBy: .controlCharacters).joined(separator: " ").trimmingCharacters(in: .whitespaces)
        var title = String(clean.prefix(75))
        while title.utf16.count > 75 { title.removeLast() }
        if title.isEmpty { title = "My keyboard" }
        layout.name = title
        var pack = layout.imported ?? Layout.Imported(name: title, files: [], keys: [:])
        if pack.name?.isEmpty != false { pack.name = title }
        for code in edits.keys.sorted() {
            let origin = source(code)
            var edit = settings(code)
            let original = origin.layout.overrides[code]
            edit.audio = original?.audio
            edit.voice = original?.voice
            if origin !== base && edit.audio == nil {
                edit.voice = original?.voice ?? origin.layout.base
                if edit.voice == "imported" {
                    guard let source = origin.layout.imported,
                          let key = source.keys[code] ?? (code == "NumpadEnter" ? source.keys["Enter"] : nil) ?? source.keys["default"] else { throw SoundError.invalid }
                    func index(_ file: Int) throws -> Int {
                        guard source.files.indices.contains(file) else { throw SoundError.invalid }
                        let encoded = source.files[file]
                        if let existing = pack.files.firstIndex(of: encoded) { return existing }
                        guard pack.files.count < 256 else { throw SoundError.tooLarge }
                        pack.files.append(encoded)
                        return pack.files.count - 1
                    }
                    // Assigning Return must not change the keypad's inherited sound.
                    if code == "Enter" && pack.keys["NumpadEnter"] == nil {
                        pack.keys["NumpadEnter"] = pack.keys["Enter"] ?? pack.keys["default"]
                    }
                    pack.keys[code] = try Layout.Imported.Key(file: index(key.file), upFile: key.upFile.map(index), timing: key.timing)
                }
            }
            layout.overrides[code] = edit
        }
        if !pack.files.isEmpty { layout.imported = pack }
        guard pack.keys.count <= 256 && layout.overrides.count <= 256 else { throw SoundError.tooLarge }
        return try Packs.encode(layout)
    }

    func hasSource(_ edit: Assignment?) -> Bool {
        guard let id = edit?.voice else { return true }
        return sources[id] != nil
    }

    // Recover individual unavailable sound sources on restore, while keeping
    // valid per-key edits and the original saved choices for a future launch.
    mutating func apply(_ changes: [String: Assignment], restoring: Bool = false,
                        load: (String, Int) throws -> Bank) throws {
        let used = Set(changes.values.compactMap(\.voice))
        var next = sources.filter { used.contains($0.key) }
        var remaining = Bank.maxFrames - base.frames - next.values.reduce(0) { $0 + $1.frames }
        for id in used.sorted() where next[id] == nil {
            do {
                let bank = try load(id, remaining)
                guard bank.frames <= remaining else { throw SoundError.invalid }
                remaining -= bank.frames
                bank.prepareForPlayback(limit: 512 * 1024)
                next[id] = bank
            } catch {
                if !restoring { throw error }
            }
        }
        var resolved = changes
        for (code, edit) in changes {
            guard let id = edit.voice else { continue }
            let keys = next[id]?.keys
            let sounds = keys?[code] ?? (code == "NumpadEnter" ? keys?["Enter"] : nil) ?? keys?["default"]
            if sounds?.down.isEmpty == false { continue }
            guard restoring else { throw SoundError.invalid }
            resolved[code]?.voice = nil
            if resolved[code] == Assignment() { resolved[code] = nil }
        }
        sources = next
        edits = resolved
    }
}

// One outstanding selection per control. Superseded requests never change
// the active selection. File reads, JS unpacking and decoding all run off main.
final class PackLoader {
    private static let queue = DispatchQueue(label: "dev.clackety.packs", qos: .userInitiated)
    private var task: DispatchWorkItem?
    private var revision = 0

    func cancel() {
        revision += 1
        task?.cancel()
        task = nil
    }

    func load<T>(_ prepare: @escaping () throws -> T, completion: @escaping (Result<T, Error>) -> Void) {
        cancel()
        let current = revision
        let item = DispatchWorkItem { [weak self] in
            let result = Result { try prepare() }
            DispatchQueue.main.async {
                guard let self, self.revision == current else { return }
                self.task = nil
                completion(result)
            }
        }
        task = item
        Self.queue.async(execute: item)
    }
}
