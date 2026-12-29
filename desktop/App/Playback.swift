import Foundation
import CoreGraphics

// Core Graphics delivers events on this run loop. A slow settings redraw,
// file panel or Core Audio device query cannot delay the next key press.
// The render callback never touches the run loop, SwiftUI, or a lock.
final class InputLoop {
    static let shared = InputLoop()
    private var loop: CFRunLoop!

    private init() {
        let ready = DispatchSemaphore(value: 0)
        let thread = Thread { [self] in
            RunLoop.current.add(Port(), forMode: .default)
            loop = CFRunLoopGetCurrent()
            ready.signal()
            CFRunLoopRun()
        }
        thread.name = "Clackety input"
        thread.qualityOfService = .userInteractive
        thread.start()
        ready.wait()
    }

    func submit(_ work: @escaping () -> Void) {
        CFRunLoopPerformBlock(loop, CFRunLoopMode.defaultMode.rawValue) { autoreleasepool(invoking: work) }
        CFRunLoopWakeUp(loop)
    }

    // Only used for starting, stopping and inspecting the tap, never per key.
    func sync<T>(_ work: @escaping () -> T) -> T {
        if CFRunLoopGetCurrent() === loop { return work() }
        let done = DispatchSemaphore(value: 0)
        var result: T!
        submit { result = work(); done.signal() }
        done.wait()
        return result
    }
}

// Send immutable snapshots across the thread boundary. Swift dictionaries
// share their storage until edited, and the PCM banks are immutable.
struct PlaybackState {
    let output: Output?
    let keyboard: Keyboard?
    let clicks: Bank?
    let accents: Bank?
    let prefs: Preferences
    let live: Bool

    func play(_ code: String, _ down: Bool, _ cursor: Double? = nil, flags: CGEventFlags? = nil) {
        guard let output else { return }
        if enqueue(code, down, cursor, flags: flags, mixer: output.mixer, rate: output.rate) {
            output.noteQueued()
        }
    }

    // Previews have no event flags. Always include the selected effect in
    // a preview, even when live playback requires Shift.
    func enqueue(_ code: String, _ down: Bool, _ cursor: Double?, flags: CGEventFlags?,
                 mixer: Mixer, rate: Double) -> Bool {
        let mouse = cursor != nil
        guard let bank = mouse ? clicks : keyboard?.source(code) else { return false }
        let edit = mouse ? nil : keyboard?.settings(code)
        guard edit?.muted != true else { return false }
        let key = code == "NumpadEnter" ? "Enter" : code
        guard let sounds = mouse ? bank.mouse[code] : bank.keys[code] ?? bank.keys[key] ?? bank.keys["default"],
              let sample = (down ? sounds.down : sounds.up).randomElement() else { return false }
        let gain = prefs.volume * (mouse ? prefs.mouseVolume : prefs.keyboardVolume)
            * (down ? 1 : (mouse ? prefs.mouseRelease ?? 0.75 : prefs.release)) * (edit?.volume ?? 1)
        guard gain > 0 else { return false }
        let pan: Double = cursor ?? positions[key] ?? 0.0
        let angle = (1.0 + max(-1.0, min(1.0, pan)) * prefs.width) * Double.pi / 4.0
        let speed = mouse ? 1 : pow(2, (prefs.tone + (edit?.tone ?? 0)) / 12)
            * (1 + Double.random(in: -prefs.pitch...prefs.pitch))
        let time = UInt64(Double(DispatchTime.now().uptimeNanoseconds) * 1e-9 * rate)
        let delay = code == "CapsLock" && !down ? Int(rate * 0.06) : 0
        let left = Float(gain * cos(angle)), right = Float(gain * sin(angle))
        mixer.push(Note(sample: sample, step: sample.rate * speed / rate,
                        left: left, right: right, mono: prefs.width == 0,
                        soften: prefs.soften || gain > 1, arrival: time, delay: delay), from: bank)
        if down && key == "Enter" && prefs.ding && prefs.returnVolume > 0,
           let accents, let accent = accents.accents[prefs.returnSound] {
            let modifiers: CGEventFlags = [.maskShift, .maskCommand, .maskControl, .maskAlternate]
            if !prefs.shiftReturnOnly || flags == nil || flags?.intersection(modifiers) == .maskShift {
                // Keep the ring near the center even at full stereo width.
                // The key's own level controls the strike. Mute still silences both.
                let angle = (1 + pan * prefs.width * 0.30) * Double.pi / 4
                let level = prefs.volume * prefs.keyboardVolume * prefs.returnVolume
                mixer.push(Note(sample: accent, step: accent.rate / rate,
                                left: Float(level * cos(angle)), right: Float(level * sin(angle)),
                                soften: true, arrival: time, delay: Int(rate * 0.015),
                                accentFadeFrames: Int(rate * 0.030)), from: accents)
            }
        }
        return true
    }
}

// Input, previews, sample reclamation and idle/wake are serialized here.
// The mixer still has exactly one producer.
final class Playback {
    private let loop = InputLoop.shared
    private let input = Input()
    private var state: PlaybackState?

    init() {
        input.key = { [weak self] code, down, modifier, flags in
            guard let state = self?.state, state.live, !modifier || state.prefs.modifiers else { return }
            state.play(code, down, flags: flags)
        }
        input.mouse = { [weak self] code, down, pan in
            guard let state = self?.state, state.live, state.prefs.mouse else { return }
            state.play(code, down, pan)
        }
    }

    func update(_ next: PlaybackState) {
        loop.submit { [weak self] in
            self?.input.mouseEnabled = next.live && next.prefs.mouse
            self?.state = next
        }
    }
    func setShortcuts(_ shortcuts: Set<Shortcut>) { loop.submit { [input] in input.shortcuts = shortcuts } }
    func start() -> Bool { loop.sync { [input] in input.start() } }
    func stop() { loop.sync { [input] in input.stop() } }
    deinit { stop() }

    func prepareForTyping() {
        loop.submit { [weak self] in
            guard let self, let state = self.state, state.live else { return }
            if self.input.recoverIfNeeded(), state.prefs.volume > 0 {
                state.output?.prepareForTyping()
            }
        }
    }

    func check() -> (listening: Bool, stalled: Bool, silent: Bool) {
        loop.sync { [self] in
            let listening = input.recoverIfNeeded()
            let stalled = state?.output?.service() ?? false
            return (listening, stalled, state?.output?.mixer.silent ?? true)
        }
    }

    func preview(_ code: String, _ down: Bool, _ cursor: Double?) {
        loop.submit { [weak self] in self?.state?.play(code, down, cursor) }
    }
}
