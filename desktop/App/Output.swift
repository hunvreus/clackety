import AudioToolbox
import Foundation
import Synchronization

struct Note {
    var sample: Sample?
    var slot = 0
    var cursor = 0.0
    var step = 1.0
    var left: Float = 0
    var right: Float = 0
    var mono = false
    var soften = false
    var arrival: UInt64 = 0
    var delay = 0
    var accentFadeFrames = 0
    var fadeRemaining = 0
}

// One producer on the input run loop and one consumer on the audio thread.
// Each pending/active note borrows one bank. Only the producer ever retains
// or releases PCM storage. The render callback returns slots with a single
// atomic store, so changing packs cannot invalidate a still-playing sample.
final class Mixer {
    private static let queueSize = 128, voices = 48
    private static let capacity = queueSize + voices
    private var owners = [Bank?](repeating: nil, count: capacity)
    private let occupied = UnsafeMutablePointer<Atomic<Bool>>.allocate(capacity: capacity)
    private var slot = 0
    let write = Atomic<Int>(0)
    let read = Atomic<Int>(0)
    let rendered = Atomic<UInt32>(0)
    private let pending = UnsafeMutablePointer<Note>.allocate(capacity: queueSize)
    private let active = UnsafeMutablePointer<Note>.allocate(capacity: voices)
    private var next = 0
    init() {
        for i in 0..<Self.capacity { (occupied + i).initialize(to: Atomic(false)) }
        pending.initialize(repeating: Note(), count: Self.queueSize)
        active.initialize(repeating: Note(), count: Self.voices)
    }
    deinit {
        occupied.deinitialize(count: Self.capacity).deallocate()
        pending.deinitialize(count: Self.queueSize).deallocate()
        active.deinitialize(count: Self.voices).deallocate()
    }
    func reclaim() {
        for i in owners.indices where owners[i] != nil && !occupied[i].load(ordering: .acquiring) {
            owners[i] = nil
        }
    }
    var silent: Bool { !owners.contains { $0 != nil } }

    func push(_ note: Note, from bank: Bank) {
        let i = write.load(ordering: .relaxed)
        let n = (i + 1) % Self.queueSize
        guard note.sample != nil, note.step.isFinite, note.step > 0, note.step < 1024,
              note.left.isFinite, note.right.isFinite, n != read.load(ordering: .acquiring) else { return }
        // The ring reserves one empty entry. Even with all voices active
        // there is always a free slot when the queue has room.
        while occupied[slot].load(ordering: .acquiring) { slot = (slot + 1) % Self.capacity }
        owners[slot] = bank
        occupied[slot].store(true, ordering: .relaxed)
        pending[i] = note
        pending[i].slot = slot
        slot = (slot + 1) % Self.capacity
        write.store(n, ordering: .releasing)
    }
    func render(_ left: UnsafeMutablePointer<Float>, _ right: UnsafeMutablePointer<Float>, _ count: Int) {
        rendered.wrappingAdd(1, ordering: .relaxed)
        left.update(repeating: 0, count: count)
        right.update(repeating: 0, count: count)
        var i = read.load(ordering: .relaxed)
        let end = write.load(ordering: .acquiring)
        var next = self.next
        // Preserve close down/up transients that arrived in one buffer.
        // The earliest event still plays at frame zero.
        let first = i == end ? 0 : pending[i].arrival
        while i != end {
            // Only retriggering the optional accent shortens its decay.
            // Leave the physical press, release and all other voices alone.
            if pending[i].accentFadeFrames > 0 {
                for index in 0..<Self.voices where active[index].accentFadeFrames > 0
                        && active[index].sample != nil && active[index].fadeRemaining == 0 {
                    active[index].fadeRemaining = active[index].accentFadeFrames
                }
            }
            // Prefer an idle voice over chopping the tail of a longer sound.
            if active[next].sample != nil {
                for offset in 1..<Self.voices {
                    let candidate = (next + offset) % Self.voices
                    if active[candidate].sample == nil { next = candidate; break }
                }
            }
            if active[next].sample != nil { occupied[active[next].slot].store(false, ordering: .releasing) }
            active[next] = pending[i]
            if active[next].arrival > first && count > 0 {
                active[next].delay += Int(min(UInt64(count - 1), active[next].arrival - first))
            }
            next = (next + 1) % Self.voices
            i = (i + 1) % Self.queueSize
        }
        self.next = next
        read.store(i, ordering: .releasing)
        var playing = false, soft = false
        for index in 0..<Self.voices {
            var note = active[index]
            guard let clip = note.sample else { continue }
            let offset = min(note.delay, count)
            note.delay -= offset
            playing = true
            soft = soft || note.soften
            for frame in offset..<count {
                let j = Int(note.cursor)
                if j >= clip.frames {
                    note.sample = nil
                    occupied[note.slot].store(false, ordering: .releasing)
                    break
                }
                let k = min(j + 1, clip.frames - 1)
                let f = Float(note.cursor - Double(j))
                let l = clip.left[j] + (clip.left[k] - clip.left[j]) * f
                let r = clip.right[j] + (clip.right[k] - clip.right[j]) * f
                left[frame] += (note.mono ? (l + r) * 0.5 : l) * note.left
                right[frame] += (note.mono ? (l + r) * 0.5 : r) * note.right
                if note.fadeRemaining > 0 {
                    note.fadeRemaining -= 1
                    if note.fadeRemaining == 0 {
                        note.sample = nil
                        occupied[note.slot].store(false, ordering: .releasing)
                        break
                    }
                    let factor = Float(note.fadeRemaining) / Float(note.fadeRemaining + 1)
                    note.left *= factor
                    note.right *= factor
                }
                note.cursor += note.step
            }
            active[index] = note
        }
        if !playing { return }
        func limit(_ x: Float) -> Float {
            if soft && abs(x) > 0.9 { return copysignf(0.9 + 0.1 * tanhf((abs(x) - 0.9) * 10), x) }
            return max(-1, min(1, x))
        }
        for j in 0..<count {
            left[j] = limit(left[j])
            right[j] = limit(right[j])
        }
    }
}

struct Device: Identifiable, Equatable {
    let id: AudioDeviceID
    let name: String
    let uid: String

    static func value(_ id: AudioObjectID, _ selector: AudioObjectPropertySelector) -> UInt32 {
        var address = AudioObjectPropertyAddress(mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal, mElement: 0)
        var value: UInt32 = 0, size: UInt32 = 4
        return AudioObjectGetPropertyData(id, &address, 0, nil, &size, &value) == noErr ? value : 0
    }
    static let system = AudioObjectID(kAudioObjectSystemObject)
    static var output: UInt32 { value(system, kAudioHardwarePropertyDefaultOutputDevice) }
    static func activity(input: Bool, output: Bool) -> (mic: Bool, media: Bool) {
        var mic = false, media = false
        guard input || output else { return (false, false) }
        let ownPID = UInt32(getpid())
        for id in objects(kAudioHardwarePropertyProcessObjectList) {
            let pid = value(id, kAudioProcessPropertyPID)
            guard pid != 0, pid != ownPID else { continue }
            if input && !mic { mic = value(id, kAudioProcessPropertyIsRunningInput) != 0 }
            if output && !media { media = value(id, kAudioProcessPropertyIsRunningOutput) != 0 }
            if (!input || mic) && (!output || media) { break }
        }
        return (mic, media)
    }

    static func sampleRate(_ id: AudioDeviceID) -> Double {
        var a = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyNominalSampleRate, mScope: kAudioObjectPropertyScopeGlobal, mElement: 0)
        var rate: Double = 0, size = UInt32(MemoryLayout<Double>.size)
        return AudioObjectGetPropertyData(id, &a, 0, nil, &size, &rate) == noErr ? rate : 0
    }

    private static func objects(_ selector: AudioObjectPropertySelector) -> [UInt32] {
        var address = AudioObjectPropertyAddress(mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal, mElement: 0)
        var size: UInt32 = 0
        guard AudioObjectGetPropertyDataSize(system, &address, 0, nil, &size) == noErr, size > 0 else { return [] }
        var ids = [UInt32](repeating: 0, count: Int(size)/4)
        guard AudioObjectGetPropertyData(system, &address, 0, nil, &size, &ids) == noErr else { return [] }
        return ids
    }
    static func outputs() -> [Device] {
        objects(kAudioHardwarePropertyDevices).compactMap { id in
            var size: UInt32 = 0
            var streams = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyStreams, mScope: kAudioDevicePropertyScopeOutput, mElement: 0)
            guard AudioObjectGetPropertyDataSize(id, &streams, 0, nil, &size) == noErr, size > 0 else { return nil }
            func string(_ selector: AudioObjectPropertySelector) -> String? {
                var a = AudioObjectPropertyAddress(mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal, mElement: 0)
                var text: Unmanaged<CFString>?
                var bytes = UInt32(MemoryLayout.size(ofValue: text))
                guard AudioObjectGetPropertyData(id, &a, 0, nil, &bytes, &text) == noErr else { return nil }
                return text?.takeRetainedValue() as String?
            }
            guard let name = string(kAudioObjectPropertyName), let uid = string(kAudioDevicePropertyDeviceUID) else { return nil }
            return Device(id: id, name: name, uid: uid)
        }
    }
}

// Observe route changes immediately, even if the selected device is currently
// disconnected. The periodic health check also covers hardware rate changes.
final class DeviceObserver {
    private let selectors = [kAudioHardwarePropertyDevices, kAudioHardwarePropertyDefaultOutputDevice]
    private let handler: AudioObjectPropertyListenerBlock

    init(_ changed: @escaping () -> Void) {
        handler = { _, _ in changed() }
        for selector in selectors {
            var a = AudioObjectPropertyAddress(mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal, mElement: 0)
            AudioObjectAddPropertyListenerBlock(Device.system, &a, .main, handler)
        }
    }

    deinit {
        for selector in selectors {
            var a = AudioObjectPropertyAddress(mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal, mElement: 0)
            AudioObjectRemovePropertyListenerBlock(Device.system, &a, .main, handler)
        }
    }
}

// Allow a late callback without recycling a healthy output unit.
struct RenderWatchdog {
    private var previous: UInt32
    private var startupDeadline: Double
    private var missed = 0
    init(count: UInt32 = 0, now: Double = ProcessInfo.processInfo.systemUptime) {
        previous = count
        // A Bluetooth route may need a few seconds to deliver its first callback.
        startupDeadline = now + 5
    }
    mutating func stalled(_ count: UInt32, now: Double) -> Bool {
        if count != previous {
            previous = count
            missed = 0
            startupDeadline = 0
            return false
        }
        missed += 1
        return missed >= 2 && now >= startupDeadline
    }
}

// The stream rate can legitimately differ from a virtual device's nominal
// rate. Only compare hardware readings with other hardware readings.
struct DeviceRate {
    private var previous: Double
    init(_ initial: Double) { previous = initial }

    mutating func changed(to rate: Double) -> Bool {
        guard rate > 0, rate.isFinite else { return false }
        defer { previous = rate }
        return previous > 0 && abs(previous - rate) > 0.1
    }
}

final class Output {
    private var watchdog = RenderWatchdog()
    private var parkAt = ProcessInfo.processInfo.systemUptime + 60
    private(set) var idle = false
    // HAL calls can block for tens of milliseconds, especially on Bluetooth.
    // Serialize them away from both the tap run loop and the render callback.
    static let transport = DispatchQueue(label: "dev.clackety.output", qos: .userInteractive)
    private let failed = Atomic<Bool>(false)

    private func requestRunning(_ start: Bool) {
        idle = !start
        watchdog = RenderWatchdog(count: mixer.rendered.load(ordering: .relaxed))
        Self.transport.async { [weak self] in
            guard let self, let unit = self.unit else { return }
            let result = start ? AudioOutputUnitStart(unit) : AudioOutputUnitStop(unit)
            if result != noErr { self.failed.store(true, ordering: .releasing) }
        }
    }

    // Park the initialized unit once all tails have finished. Enqueue the
    // first note before waking it so the first callback cannot miss that key.
    func noteQueued() {
        parkAt = ProcessInfo.processInfo.systemUptime + 60
        if idle { requestRunning(true) }
    }

    // Give an idle route a head start during an app switch. If the user
    // only looks at the new window, go back to sleep after five seconds.
    func prepareForTyping(now: Double = ProcessInfo.processInfo.systemUptime) {
        parkAt = idle ? now + 5 : max(parkAt, now + 5)
        if idle { requestRunning(true) }
    }

    func service(now: Double = ProcessInfo.processInfo.systemUptime) -> Bool {
        mixer.reclaim()
        if failed.load(ordering: .acquiring) { return true }
        if idle { return false }
        if now >= parkAt, mixer.silent {
            requestRunning(false)
            return false
        }
        return watchdog.stalled(mixer.rendered.load(ordering: .relaxed), now: now)
    }

    let mixer: Mixer
    private var unit: AudioUnit?
    private(set) var rate = 48000.0
    let device: UInt32
    let resolvedDevice: UInt32
    var hardwareRate: DeviceRate
    init(device: UInt32) throws {
        mixer = Mixer()
        self.device = device
        resolvedDevice = device == 0 ? Device.output : device
        hardwareRate = DeviceRate(Device.sampleRate(resolvedDevice))
        func check(_ result: OSStatus) throws {
            if result != noErr { throw SoundError.status(result) }
        }
        var desc = AudioComponentDescription(componentType: kAudioUnitType_Output,
            componentSubType: device == 0 ? kAudioUnitSubType_DefaultOutput : kAudioUnitSubType_HALOutput,
            componentManufacturer: kAudioUnitManufacturer_Apple, componentFlags: 0, componentFlagsMask: 0)
        guard let component = AudioComponentFindNext(nil, &desc) else { throw SoundError.unavailable }
        try check(AudioComponentInstanceNew(component, &unit))
        guard let u = unit else { throw SoundError.unavailable }
        if device != 0 {
            var id = device
            try check(AudioUnitSetProperty(u, kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0, &id, 4))
        }
        var format = AudioStreamBasicDescription()
        var size = UInt32(MemoryLayout.size(ofValue: format))
        try check(AudioUnitGetProperty(u, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Output, 0, &format, &size))
        guard format.mSampleRate > 0 else { throw SoundError.unavailable }
        rate = format.mSampleRate
        var client = AudioStreamBasicDescription(mSampleRate: rate, mFormatID: kAudioFormatLinearPCM,
            mFormatFlags: kAudioFormatFlagsNativeFloatPacked | kAudioFormatFlagIsNonInterleaved,
            mBytesPerPacket: 4, mFramesPerPacket: 1, mBytesPerFrame: 4, mChannelsPerFrame: 2,
            mBitsPerChannel: 32, mReserved: 0)
        try check(AudioUnitSetProperty(u, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Input, 0, &client, size))
        var callback = AURenderCallbackStruct(inputProc: { ref, _, _, _, count, buffers in
            guard let buffers else { return kAudio_ParamError }
            let list = UnsafeMutableAudioBufferListPointer(buffers)
            guard list.count == 2, let l = list[0].mData, let r = list[1].mData else { return kAudio_ParamError }
            Unmanaged<Mixer>.fromOpaque(ref).takeUnretainedValue().render(
                l.assumingMemoryBound(to: Float.self), r.assumingMemoryBound(to: Float.self), Int(count))
            return noErr
        }, inputProcRefCon: Unmanaged.passUnretained(mixer).toOpaque())
        try check(AudioUnitSetProperty(u, kAudioUnitProperty_SetRenderCallback, kAudioUnitScope_Input,
                                        0, &callback, UInt32(MemoryLayout.size(ofValue: callback))))
        try check(AudioUnitInitialize(u))
        requestRunning(true)
    }
    deinit {
        guard let u = unit else { return }
        // The callback borrows the mixer pointer. Keep the mixer, including
        // every in-flight sample, alive until Core Audio releases that pointer.
        Self.transport.async(execute: DispatchWorkItem { [mixer] in
            withExtendedLifetime(mixer) {
                AudioOutputUnitStop(u)
                AudioUnitUninitialize(u)
                AudioComponentInstanceDispose(u)
            }
        })
    }
}
