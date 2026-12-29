import Foundation
import CoreGraphics

func verify() throws {
    let older = Data(#"{"voice":"topre","enabled":true,"mouseSound":"classic","volume":0,"width":"bad"}"#.utf8)
    let saved = try JSONDecoder().decode(Preferences.self, from: older)
    precondition(saved.enabled && saved.voice == "topre" && saved.mouseSound == "classic" && saved.volume == 0)
    precondition(saved.width == Preferences().width && saved.release == Preferences().release)
    var bad = Preferences()
    bad.tone = 1e308
    bad.pitch = -1
    bad.mouseRelease = 1e300
    bad.volume = 3
    bad.returnVolume = 3
    bad.release = 1.6
    bad.keyboardVolume = 1.4
    bad.mouseVolume = 1.8
    bad.sanitize()
    precondition(bad.tone == 12 && bad.pitch == 0 && bad.mouseRelease == 1.5)
    precondition(bad.returnVolume == 2 && Preferences().returnVolume == 0.75)
    precondition(bad.volume == 2 && bad.keyboardVolume == 1.4 && bad.release == 1.5 && bad.mouseVolume == 1.5)
    precondition(!Shortcut(key: 40, flags: [.maskShift]).valid)
    for key in [8, 9, 13, 12, 6] { // Copy, paste, close, quit, undo
        precondition(!Shortcut(key: key, flags: .maskCommand).valid)
    }
    precondition(Shortcut(key: 40, flags: [.maskCommand, .maskShift]).valid)
    var rate = DeviceRate(0)
    precondition(!rate.changed(to: 44100) && !rate.changed(to: 44100))
    precondition(!rate.changed(to: 0) && rate.changed(to: 48000) && !rate.changed(to: 48000))
    var watch = RenderWatchdog(count: 9, now: 10)
    for tick in 11...14 { precondition(!watch.stalled(9, now: Double(tick))) }
    precondition(watch.stalled(9, now: 15) && !watch.stalled(10, now: 16))
    precondition(!watch.stalled(10, now: 17) && watch.stalled(10, now: 18) && !watch.stalled(11, now: 19))
    var prompts = 0
    var granted = false
    var access = InputAuthorization(requested: false, granted: { granted }, request: {
        prompts += 1
        return false
    })
    precondition(!access.canStart(userInitiated: false) && prompts == 0)
    precondition(!access.canStart(userInitiated: true) && prompts == 1)
    for _ in 0..<10 {
        precondition(!access.canStart(userInitiated: false))
        precondition(!access.canStart(userInitiated: true))
    }
    granted = true
    precondition(access.canStart(userInitiated: false))
    precondition(access.canStart(userInitiated: true) && prompts == 1)
    var stale = InputAuthorization(requested: true, granted: { false }, request: { fatalError("Repeated request") })
    precondition(!stale.canStart(userInitiated: true))
    print("Verified permission retries and background checks")
    precondition(CommandLine.arguments.contains("--test"))
    defer { try? FileManager.default.removeItem(at: Packs.folder) }
    let choices: [Choice] = try resource("Keyboards")
    precondition(choices.count == 23 && codes[36] == "Enter" && codes[126] == "ArrowUp")
    precondition(Preferences().voice == "novelkeys-cream")
    precondition(Packs.mice.count == 5 && Set(Packs.mice.map(\.id)).count == 5)
    precondition(keyLabel("MetaRight") == "Right Command" && keyLabel("NumpadEnter") == "Keypad Enter")
    let grouped = KeyGroup.allCases.flatMap { KeyGroup.keys[$0] ?? [] }
    precondition(Set(grouped) == Set(codes).subtracting(["default"]) && Set(grouped).count == grouped.count)
    precondition(KeyGroup.group(for: "Fn") == .modifiers && KeyGroup.group(for: "F12") == .function)
    precondition(KeyGroup.group(for: "NumpadEnter") == .keypad && KeyGroup.group(for: "Digit0") == .numbers)
    precondition(editorKey(0, flags: []) == "KeyA" && editorKey(49, flags: []) == "Space")
    precondition(editorKey(9, flags: [.shift]) == "KeyV" && editorKey(6, flags: [.command]) == nil)
    for code in [36, 48, 53, 76, 123, 124, 125, 126, 1000] {
        precondition(editorKey(code, flags: []) == nil)
    }
    print("Verified key groups, physical key mapping, shortcuts and sheet navigation")
    for mouse in Packs.mice {
        let clickBank = try Bank(mouse: mouse.id, pack: nil)
        for side in ["Left", "Right"] {
            guard let sounds = clickBank.mouse[side], let down = sounds.down.first, let up = sounds.up.first else { throw SoundError.invalid }
            for clip in [down, up] {
                precondition(UnsafeBufferPointer(start: clip.left, count: clip.frames).contains { abs($0) > 0.0001 })
            }
        }
    }
    if let i = CommandLine.arguments.firstIndex(of: "--packs") {
        let keyboard = try Packs.unpack(URL(fileURLWithPath: CommandLine.arguments[i+1]), mouse: false)
        let mouse = try Packs.unpack(URL(fileURLWithPath: CommandLine.arguments[i+2]), mouse: true)
        let imported = try Bank(Layout(base: "imported", imported: keyboard), choices: choices)
        let importedMouse = try Bank(mouse: "", pack: mouse)
        precondition(!imported.keys.isEmpty && importedMouse.mouse["Right"]?.up.isEmpty == false)
        var invalid = keyboard
        invalid.keys["KeyG"] = .init(file: 0, upFile: nil, timing: [[1e18, 2e18]])
        do {
            _ = try Bank(Layout(base: "imported", imported: invalid), choices: choices)
            preconditionFailure("Imported an out-of-range recording")
        } catch SoundError.invalidTiming("KeyG") {}
        try verifySettings(keyboardURL: URL(fileURLWithPath: CommandLine.arguments[i+1]),
                           mouseURL: URL(fileURLWithPath: CommandLine.arguments[i+2]))
        print("Verified ZIP import", imported.keys.count, "keys and both mouse buttons")
    }
    if let i = CommandLine.arguments.firstIndex(of: "--mechvibes") {
        let pack = try Packs.unpack(URL(fileURLWithPath: CommandLine.arguments[i+1]), mouse: false)
        let clicks = try Packs.unpack(URL(fileURLWithPath: CommandLine.arguments[i+2]), mouse: true)
        let keyboard = try Bank(Layout(base: "imported", imported: pack), choices: choices)
        let mouse = try Bank(mouse: "", pack: clicks)
        guard let press = keyboard.keys["KeyA"]?.down.first, let release = keyboard.keys["KeyA"]?.up.first,
              let left = mouse.mouse["Left"]?.up.first, mouse.mouse["Right"]?.up.isEmpty == true
        else { throw SoundError.invalid }
        precondition(press.frames == Int(press.rate * 0.02) && left.frames == release.frames)
        precondition(UnsafeBufferPointer(start: press.left, count: press.frames).contains { abs($0) > 0.0001 })
        do {
            _ = try Bank(Layout(base: "imported", imported: pack), choices: choices, frameLimit: 10)
            preconditionFailure("Decoded more Vorbis audio than allowed")
        } catch SoundError.invalid {}
        var partial = pack
        partial.keys = ["KeyB": pack.keys["KeyA"]!]
        let sparse = try Bank(Layout(base: "imported", imported: partial), choices: choices)
        var preview = Keyboard(base: sparse)
        precondition(preview.previewKeys == ["KeyB"])
        try preview.apply(["KeyB": Assignment(muted: true)]) { _, _ in throw SoundError.invalid }
        precondition(preview.previewKeys.isEmpty)
        let old = Layout(base: "topre", overrides: ["KeyA": Assignment(voice: "imported")], imported: partial)
        let fallback = try Bank(old, choices: choices)
        precondition(fallback.keys["KeyA"]?.down.isEmpty == false)
        precondition(fallback.keys["KeyA"]?.up.isEmpty == false)
        print("Verified sparse previews, fallback and Mechvibes keyboard and mouse ZIPs with Ogg Vorbis audio")
    }
    print("Verified default keyboard and", Packs.mice.count, "mouse packs")
    let input = Input()
    var events: [String] = []
    input.key = { key, down, _, _ in events.append(key + (down ? "+" : "-")) }
    input.mouse = { key, down, _ in events.append(key + (down ? "+" : "-")) }
    // Exercise the callbacks locally without posting any OS input.
    let press = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: true)!
    input.handle(.keyDown, press)
    press.setIntegerValueField(.keyboardEventAutorepeat, value: 1)
    input.handle(.keyDown, press)
    input.handle(.keyUp, CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: false)!)
    input.handle(.rightMouseDown, CGEvent(source: nil)!)
    precondition(events == ["KeyA+", "KeyA-"])
    input.mouseEnabled = true
    let ownClick = CGEvent(source: nil)!
    ownClick.setIntegerValueField(.eventTargetUnixProcessID, value: Int64(getpid()))
    input.handle(.leftMouseDown, ownClick)
    input.handle(.leftMouseUp, ownClick)
    input.handle(.rightMouseDown, CGEvent(source: nil)!)
    input.handle(.rightMouseUp, CGEvent(source: nil)!)
    precondition(events == ["KeyA+", "KeyA-", "Right+", "Right-"])
    events.removeAll()
    func flags(_ code: CGKeyCode, _ flags: CGEventFlags) {
        let event = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: true)!
        event.flags = flags
        input.handle(.flagsChanged, event)
    }
    flags(55, []) // release after starting or recovering the tap
    flags(55, .maskCommand)
    flags(56, [.maskCommand, .maskShift])
    flags(60, CGEventFlags(rawValue: 0x06))
    flags(56, CGEventFlags(rawValue: 0x04))
    flags(60, .maskCommand)
    flags(55, [])
    precondition(events == ["MetaLeft+", "ShiftLeft+", "ShiftRight+", "ShiftLeft-", "ShiftRight-", "MetaLeft-"])
    events.removeAll()
    flags(57, [])
    flags(57, [])
    flags(57, .maskAlphaShift)
    precondition(events == ["CapsLock+", "CapsLock-", "CapsLock+", "CapsLock-"])
    // Blocking this run loop deliberately would also block a main-thread tap.
    let delivered = DispatchSemaphore(value: 0)
    InputLoop.shared.submit {
        precondition(!Thread.isMainThread)
        let local = Input()
        var count = 0
        local.key = { _, _, _, _ in count += 1 }
        for _ in 0..<60 {
            local.handle(.keyDown, CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: true)!)
            local.handle(.keyUp, CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: false)!)
        }
        precondition(count == 120)
        delivered.signal()
    }
    precondition(delivered.wait(timeout: .now() + 3) == .success)
    print("Verified 120 synthetic input events while main was blocked")
    if let i = CommandLine.arguments.firstIndex(of: "--layout") {
        let url = URL(fileURLWithPath: CommandLine.arguments[i+1])
        let layout = try JSONDecoder().decode(Layout.self, from: Data(contentsOf: url))
        let imported = try Bank(layout, choices: choices)
        precondition(!imported.keys.isEmpty)
        print("Loaded keyboard", layout.base, "with", layout.overrides.count, "edits")
        if let j = CommandLine.arguments.firstIndex(of: "--export"), CommandLine.arguments.indices.contains(j + 1) {
            var test = Keyboard(base: imported)
            try test.apply(["KeyA": Assignment(voice: "topre", volume: 0.5, tone: -3),
                            "KeyB": Assignment(muted: true)]) { id, remaining in
                try Bank(Layout(base: id), choices: choices, frameLimit: remaining)
            }
            let data = try test.export(name: "Clackety round trip")
            let reopened = try JSONDecoder().decode(Layout.self, from: data)
            precondition(reopened.overrides["KeyA"]?.voice == "topre" && reopened.overrides["KeyB"]?.muted == true)
            _ = try Bank(reopened, choices: choices)
            try data.write(to: URL(fileURLWithPath: CommandLine.arguments[j+1]), options: .atomic)
        }
    }
    let mouse = try Bank(mouse: "orochi", pack: nil)
    var cases = 0
    for voice in choices {
        let bank = try Bank(Layout(base: voice.id), choices: choices)
        let mixer = Mixer()
        guard let keys = bank.keys["default"], let left = mouse.mouse["Left"], let right = mouse.mouse["Right"] else {
            throw SoundError.invalid
        }
        for (sounds, owner) in [(keys, bank), (left, mouse), (right, mouse)] {
            for notes in [sounds.down, sounds.up] {
                guard let note = notes.first else { throw SoundError.invalid }
                mixer.push(Note(sample: note, step: note.rate / 48000, left: 0.5, right: 0.5), from: owner)
                var l = [Float](repeating: 0, count: 96000), r = l
                mixer.render(&l, &r, l.count)
                precondition(l.contains { abs($0) > 0.0001 } || r.contains { abs($0) > 0.0001 })
                cases += 1
            }
        }
    }
    let layout = Layout(base: "topre", overrides: ["KeyA": Assignment(muted: true), "Enter": Assignment(voice: "novelkeys-cream")])
    let bank = try Bank(layout, choices: choices)
    var keyboard = Keyboard(base: bank)
    precondition(keyboard.settings("KeyA").muted == true && !bank.keys["Enter"]!.up.isEmpty)
    try keyboard.apply(["KeyA": Assignment(muted: false, volume: 0.5)]) { _, _ in fatalError("Re-decoded audio for a mix change") }
    precondition(keyboard.settings("KeyA").muted == false && keyboard.source("KeyA") === bank)
    precondition(keyboard.source("KeyA").keys["KeyA"]?.down.isEmpty == false)
    let portable = try keyboard.export(name: "Test")
    let reopened = try JSONDecoder().decode(Layout.self, from: portable)
    precondition(reopened.overrides["KeyA"]?.muted == false && reopened.overrides["Enter"]?.voice == "novelkeys-cream")
    precondition(reopened.overrides["KeyA"]?.volume == 0.5)
    var restored = Keyboard(base: bank)
    try restored.apply(["KeyA": Assignment(voice: "novelkeys-cream"), "KeyB": Assignment(voice: "missing", tone: -2),
                        "KeyC": Assignment(muted: true)], restoring: true) { id, limit in
        precondition(limit <= Bank.maxFrames - bank.frames)
        return try Bank(Layout(base: id), choices: choices, frameLimit: limit)
    }
    precondition(restored.source("KeyA") !== bank && restored.source("KeyB") === bank)
    precondition(restored.edits["KeyB"] == Assignment(tone: -2) && restored.edits["KeyC"]?.muted == true)
    var edits = restored.edits
    edits["KeyD"] = Assignment(volume: 0.4)
    try restored.apply(edits) { _, _ in fatalError("Unexpected decode when restoring a mix") }
    let restoredData = try restored.export(name: String(repeating: "🎹", count: 50))
    let restoredLayout = try JSONDecoder().decode(Layout.self, from: restoredData)
    precondition(restoredLayout.name == String(repeating: "🎹", count: 37))
    precondition(restoredLayout.overrides["KeyA"]?.voice == "novelkeys-cream")
    print("Verified partial recovery without resetting valid edits")
    try verifyContinuity(choices, bank)
    try verifyReturnSounds(keyboard)
    guard let accents = Bank.returnSounds, let bell = accents.accents[.typewriter] else { throw SoundError.invalid }
    if CommandLine.arguments.contains("--bench") {
        let mixer = Mixer()
        let note = Note(sample: bell, left: 0.5, right: 0.5)
        var l = [Float](repeating: 0, count: 512)
        var r = [Float](repeating: 0, count: 512)
        var timings: [UInt64] = []
        for i in 0..<2100 {
            for _ in 0..<8 { mixer.push(note, from: accents) }
            let start = DispatchTime.now().uptimeNanoseconds
            mixer.render(&l, &r, 512)
            let elapsed = DispatchTime.now().uptimeNanoseconds - start
            if i >= 100 { timings.append(elapsed) }
        }
        timings.sort()
        print("48-voice mixer, 512 frames, microseconds p50", Double(timings[1000])/1000, "p95", Double(timings[1900])/1000)
    }
    if CommandLine.arguments.contains("--output") {
        for id in [0, Device.output] {
            let out = try Output(device: id)
            let silent = Note(sample: bell, step: 100, left: 0, right: 0)
            out.mixer.push(silent, from: accents)
            Thread.sleep(forTimeInterval: 0.2)
            precondition(out.mixer.read.load(ordering: .acquiring) == 1)
            precondition(!out.service(now: .greatestFiniteMagnitude) && out.idle)
            precondition(!out.service() && out.idle)
            Output.transport.sync {} // the unit really is stopped
            let gate = DispatchSemaphore(value: 0)
            Output.transport.async { _ = gate.wait(timeout: .now() + 1) }
            let submitted = DispatchSemaphore(value: 0)
            let begin = DispatchTime.now().uptimeNanoseconds
            InputLoop.shared.submit {
                out.mixer.push(silent, from: accents)
                out.noteQueued()
                submitted.signal()
            }
            precondition(submitted.wait(timeout: .now() + 0.5) == .success, "Audio wake blocked the input thread")
            let queued = ProcessInfo.processInfo.systemUptime
            for tick in 1...3 { precondition(!out.service(now: queued + Double(tick))) }
            let wake = DispatchTime.now().uptimeNanoseconds
            gate.signal()
            while out.mixer.read.load(ordering: .acquiring) != 2 && DispatchTime.now().uptimeNanoseconds - wake < 2_000_000_000 {
                Thread.sleep(forTimeInterval: 0.00025)
            }
            let consumed = DispatchTime.now().uptimeNanoseconds
            precondition(!out.idle && out.mixer.read.load(ordering: .acquiring) == 2)
            print("Silent output, idle and first note OK", id, out.rate, "input ms", Double(wake - begin) / 1e6,
                  "first callback ms", Double(consumed - wake) / 1e6)

            // A switch while typing must not shorten the normal idle window.
            let active = ProcessInfo.processInfo.systemUptime
            out.prepareForTyping(now: active)
            precondition(!out.service(now: active + 6) && !out.idle)
            precondition(!out.service(now: active + 61) && out.idle)
            Output.transport.sync {}
            // Just switching applications should not leave the route running.
            out.prepareForTyping(now: active + 62)
            precondition(!out.idle && !out.service(now: active + 68) && out.idle)
            Output.transport.sync {}
            let previous = out.mixer.rendered.load(ordering: .acquiring)
            out.prepareForTyping()
            let activation = DispatchTime.now().uptimeNanoseconds
            while out.mixer.rendered.load(ordering: .acquiring) == previous &&
                    DispatchTime.now().uptimeNanoseconds - activation < 2_000_000_000 {
                Thread.sleep(forTimeInterval: 0.00025)
            }
            precondition(out.mixer.rendered.load(ordering: .acquiring) != previous)
            precondition(out.mixer.read.load(ordering: .acquiring) == 2, "App switches must never play a note")
            let press = DispatchTime.now().uptimeNanoseconds
            out.mixer.push(silent, from: accents)
            out.noteQueued()
            while out.mixer.read.load(ordering: .acquiring) != 3 &&
                    DispatchTime.now().uptimeNanoseconds - press < 2_000_000_000 {
                Thread.sleep(forTimeInterval: 0.00025)
            }
            precondition(out.mixer.read.load(ordering: .acquiring) == 3)
            print("First note after app switch OK", id, "callback ms", Double(DispatchTime.now().uptimeNanoseconds - press) / 1e6)
        }
    }
    print("Verified", choices.count, "keyboards,", cases, "renders and per-key overrides")
}

private func verifyReturnSounds(_ keyboard: Keyboard) throws {
    guard let accents = Bank.returnSounds else { throw SoundError.invalid }
    var prefs = try JSONDecoder().decode(Preferences.self, from: Data(#"{"ding":true}"#.utf8))
    precondition(prefs.ding && prefs.returnSound == .typewriter && !prefs.shiftReturnOnly)
    prefs.shiftReturnOnly = true
    prefs.returnVolume = 1
    prefs.pitch = 0
    func play(_ code: String, _ down: Bool, _ flags: CGEventFlags?, notes: Int) -> Mixer {
        let mixer = Mixer()
        let state = PlaybackState(output: nil, keyboard: keyboard, clicks: nil, accents: accents, prefs: prefs, live: true)
        precondition(state.enqueue(code, down, nil, flags: flags, mixer: mixer, rate: 48000))
        precondition(mixer.write.load(ordering: .relaxed) == notes)
        return mixer
    }
    let input = Input()
    var received = 0
    input.key = { code, down, _, flags in
        _ = play(code, down, flags, notes: down && received == 2 ? 2 : 1)
        received += 1
    }
    for flags: CGEventFlags in [[], .maskShift, [.maskCommand, .maskShift]] {
        for down in [true, false] {
            let event = CGEvent(keyboardEventSource: nil, virtualKey: 36, keyDown: down)!
            event.flags = flags
            input.handle(down ? .keyDown : .keyUp, event)
        }
    }
    precondition(received == 6)
    _ = play("NumpadEnter", true, [.maskNumericPad], notes: 1)
    _ = play("NumpadEnter", true, [.maskNumericPad, .maskShift], notes: 2)
    _ = play("KeyA", true, .maskShift, notes: 1)
    let plain = play("Enter", true, [], notes: 1)
    var baseline = [Float](repeating: 0, count: 180000), baselineRight = baseline
    plain.render(&baseline, &baselineRight, baseline.count)
    for sound in ReturnSound.allCases {
        prefs.returnSound = sound
        guard let clip = accents.accents[sound] else { throw SoundError.invalid }
        precondition(clip.frames > 12000 && clip.frames < baseline.count - 720 && clip.rate == 48000)
        let mixer = play("Enter", true, nil, notes: 2)
        var left = [Float](repeating: 0, count: baseline.count), right = left
        mixer.render(&left, &right, left.count)
        precondition(left.prefix(720).elementsEqual(baseline.prefix(720)))
        precondition(zip(left, baseline).contains { abs($0 - $1) > 0.001 })
        // Compare the entire ring-out against the source, including the
        // part after key-up and the end of the longest sample.
        let angle = (1 + prefs.width * 0.30) * Double.pi / 4
        let l = Float(prefs.volume * cos(angle)), r = Float(prefs.volume * sin(angle))
        var energy = 0.0, strongest = 0.0
        for i in 0..<clip.frames {
            precondition(abs(left[720 + i] - baseline[720 + i] - clip.left[i] * l) < 0.00001)
            precondition(abs(right[720 + i] - baselineRight[720 + i] - clip.right[i] * r) < 0.00001)
            // Check the strongest 30 ms so a quiet replacement cannot pass
            // simply because the mixer reproduced its samples correctly.
            energy += Double(clip.left[i] * clip.left[i])
            if i >= 1440 { energy -= Double(clip.left[i-1440] * clip.left[i-1440]) }
            strongest = max(strongest, energy)
        }
        precondition((0.12...0.16).contains(sqrt(strongest / 1440)))
        precondition(left.suffix(480).allSatisfy { $0 == 0 })
    }
    let saved = try JSONDecoder().decode(Preferences.self, from: JSONEncoder().encode(prefs))
    precondition(saved.returnSound == prefs.returnSound && saved.shiftReturnOnly)
    prefs.shiftReturnOnly = false
    _ = play("Enter", true, [], notes: 2)
    // Compare two successive accents against an isolated second strike.
    // After the 30 ms fade the first must contribute no further samples.
    prefs.returnSound = .kalimba
    prefs.returnVolume = 2
    for width in [0.0, 1.0] {
        prefs.width = width
        let mixer = play("Enter", true, [], notes: 2)
        var left = [Float](repeating: 0, count: 12000), right = left
        mixer.render(&left, &right, left.count)
        let state = PlaybackState(output: nil, keyboard: keyboard, clicks: nil, accents: accents, prefs: prefs, live: true)
        precondition(state.enqueue("Enter", true, nil, flags: [], mixer: mixer, rate: 48000))
        var nextLeft = left, nextRight = right
        mixer.render(&nextLeft, &nextRight, nextLeft.count)
        precondition(!nextRight.prefix(1440).elementsEqual(right.prefix(1440)))
        precondition(nextLeft.dropFirst(1440).elementsEqual(left.dropFirst(1440)))
        precondition(nextRight.dropFirst(1440).elementsEqual(right.dropFirst(1440)))
        precondition(left.dropFirst(6000).contains { abs($0) > 0.001 })
        precondition((left == right) == (width == 0))
    }
    prefs.returnVolume = 0
    _ = play("Enter", true, [], notes: 1)
    prefs.returnVolume = 1
    prefs.ding = false
    _ = play("Enter", true, .maskShift, notes: 1)
    print("Verified", ReturnSound.allCases.count, "Return sounds, Shift-Return, keypad Enter and preview playback")
}

// Queue a long note, switch banks and wrap the voice pool. A short note
// finishing must free its own storage, never the still-audible long note.
private func verifyContinuity(_ choices: [Choice], _ replacement: Bank) throws {
    let mixer = Mixer()
    let check = Mixer()
    check.push(Note(sample: replacement.keys["Enter"]!.down[0], step: .infinity), from: replacement)
    precondition(check.write.load(ordering: .relaxed) == 0)
    check.push(Note(sample: replacement.keys["Enter"]!.down[0], left: 0.5, right: 0, arrival: 10), from: replacement)
    check.push(Note(sample: replacement.keys["Enter"]!.down[0], left: 0, right: 0.5, arrival: 210), from: replacement)
    var left = [Float](repeating: 0, count: 512), right = left
    check.render(&left, &right, 512)
    precondition(right.prefix(200).allSatisfy { $0 == 0 } && right.dropFirst(200).elementsEqual(left.prefix(312)))
    precondition(right.contains { $0 != 0 })
    weak var previous: Bank?
    do {
        let source = try Bank(Layout(base: "novelkeys-cream"), choices: choices)
        previous = source
        mixer.push(Note(sample: source.keys["Enter"]!.down[0], left: 0.5, right: 0.5), from: source)
    }
    var l = [Float](repeating: 0, count: 512), r = l
    let short = Note(sample: replacement.keys["Enter"]!.down[0], step: 1000)
    for _ in 0..<47 { mixer.push(short, from: replacement) }
    mixer.reclaim()
    precondition(previous != nil)
    mixer.render(&l, &r, 512)
    mixer.push(short, from: replacement)
    mixer.render(&l, &r, 512)
    mixer.reclaim()
    precondition(previous != nil && l.contains { abs($0) > 0.0001 })
    for _ in 0..<48 { mixer.render(&l, &r, 512) }
    mixer.reclaim()
    precondition(previous == nil)
    for _ in 0..<20 {
        for _ in 0..<140 { mixer.push(short, from: replacement) }
        mixer.render(&l, &r, 512)
        mixer.reclaim()
        precondition(mixer.read.load(ordering: .acquiring) == mixer.write.load(ordering: .acquiring))
    }
    print("Verified uninterrupted bank changes, voice reuse and sample lifetime")
}

private func verifySettings(keyboardURL: URL, mouseURL: URL) throws {
    let suite = "ClacketyVerify-" + UUID().uuidString
    let defaults = UserDefaults(suiteName: suite)!
    defer { defaults.removePersistentDomain(forName: suite) }
    let denied = InputAuthorization(requested: true, granted: { false },
                                    request: { fatalError("Background permission request") })
    let model = Model(defaults: defaults, authorization: denied)
    model.prefs.enabled = true
    model.monitoring = true // simulate loss of a previously live tap
    model.tick()
    precondition(!model.monitoring && model.waitingForAccess && model.error.isEmpty)
    model.disable()
    precondition(!model.waitingForAccess && !model.prefs.enabled)
    func wait(_ pending: () -> Bool) {
        let deadline = Date().addingTimeInterval(12)
        while pending() && Date() < deadline {
            RunLoop.main.run(until: Date().addingTimeInterval(0.01))
        }
        precondition(!pending())
    }

    model.selectDevice("unavailable-device")
    precondition(model.missingOutput && !model.live)
    model.pauseOrResume()
    precondition(model.sleeping)
    let keySettings = "keys." + model.prefs.voice
    model.beginKeyEditing()
    model.setKey("Space", edit: Assignment(volume: 0.5))
    model.toggleMute("Space")
    precondition(model.isMuted("Space"))
    model.undoKey()
    precondition(!model.isMuted("Space") && model.keySettings("Space").volume == 0.5)
    model.undoKey()
    precondition(model.edits.isEmpty && model.history.isEmpty)
    model.setKey("Space", edit: Assignment(volume: 0.75))
    precondition(defaults.data(forKey: keySettings) == nil && model.savedEditCount == 0)
    model.finishKeyEditing(save: true)
    precondition(model.savedEditCount == 1)
    let saved = defaults.data(forKey: keySettings)!
    let changes = try JSONDecoder().decode([String: Assignment].self, from: saved)
    precondition(changes["Space"]?.volume == 0.75 && model.history.isEmpty)
    model.beginKeyEditing()
    model.cycle(1)
    precondition(model.pendingVoice == nil)
    model.toggleMute("Space")
    model.setKey("KeyA", edit: Assignment(voice: "cherry-mx-red-abs"))
    precondition(model.loadingKey)
    model.finishKeyEditing(save: false)
    precondition(!model.editingKeys && !model.loadingKey && model.history.isEmpty)
    precondition(model.edits == changes && defaults.data(forKey: keySettings) == saved)
    model.beginKeyEditing()
    model.setKey("Space", edit: nil)
    model.toggleMute("KeyB")
    model.finishKeyEditing(save: true)
    let updated = try JSONDecoder().decode([String: Assignment].self, from: defaults.data(forKey: keySettings)!)
    precondition(updated.count == 1 && updated["KeyB"]?.muted == true)
    print("Verified key editor save, reset, undo and cancellation during sound loading")
    model.pauseOrResume()
    precondition(!model.sleeping)
    model.selectDevice("")
    precondition(!model.missingOutput)
    model.sleep(5)
    let beforeReset = model.prefs
    model.prefs.volume = 1.8
    model.prefs.ding = true
    model.prefs.mouse = true
    model.resetSoundSettings()
    precondition(model.prefs.volume == 0.55 && !model.prefs.ding && !model.prefs.mouse)
    precondition(model.prefs.until == beforeReset.until && model.prefs.voice == beforeReset.voice &&
                 model.prefs.mouseSound == beforeReset.mouseSound && model.prefs.output == beforeReset.output &&
                 model.prefs.enabled == beforeReset.enabled && model.prefs.bindings == beforeReset.bindings)
    model.prefs = beforeReset
    precondition(model.manualPause?.hasPrefix("Paused until ") == true && model.pauseReason == nil)
    model.sleep(0)
    precondition(!model.sleeping && model.manualPause == nil)
    model.sleep(15)
    model.prefs.until = .distantPast
    model.tick()
    precondition(!model.sleeping)
    model.sleep(30)
    let first = model.prefs.voice
    model.cycle(-1, autoplay: true)
    model.cycle(1, autoplay: true)
    wait { model.pendingVoice != nil }
    precondition(model.prefs.voice == first)
    let lastMouse = model.mice.last!.id
    model.cycle(-1, mouse: true, autoplay: true)
    wait { model.pendingMouse != nil }
    precondition(model.mouseID == lastMouse && !model.prefs.mouse)
    model.cycle(1, mouse: true, autoplay: true)
    wait { model.pendingMouse != nil }
    precondition(model.mouseID == "orochi")
    model.sleep(0)
    print("Verified timed pauses, resume, rapid pack changes and mouse wraparound")
    model.choose("classic", mouse: true)
    wait { model.mouseID != "classic" }
    precondition(!model.prefs.mouse)
    model.importFile(mouseURL, mouse: true)
    wait { model.importing }
    precondition(!model.prefs.mouse && model.mice.count == Packs.mice.count + 1)
    model.remove(model.mice.last!, mouse: true)
    wait { model.importing }
    precondition(model.mice.count == Packs.mice.count && model.mouseID == "orochi")
    model.importFile(keyboardURL)
    wait { model.importing }
    precondition(model.keyboards.count == 1)
    model.importFile(keyboardURL)
    wait { model.importing }
    precondition(model.keyboards.count == 1 && !model.keyboardIssue.isEmpty)
    model.remove(model.keyboards[0], mouse: false)
    wait { model.importing }
    precondition(model.keyboards.isEmpty && model.prefs.voice == Preferences().voice)
    model.prefs.bindings[40] = nil
    let settings = try JSONDecoder().decode(Preferences.self, from: JSONEncoder().encode(model.prefs))
    precondition(settings.bindings.count == 3 && settings.bindings[40] == nil)
    var bindings = Shortcut.defaults
    bindings[47] = bindings[43]
    let result = HotKeys.Registration(bindings) { code, _ in code != 46 }
    precondition(result.conflicts == [46, 47] && result.active == [bindings[40]!, bindings[43]!])
    print("Verified pause, missing device, key undo, mouse opt-in, pack removal, duplicate detection and shortcuts")
}
