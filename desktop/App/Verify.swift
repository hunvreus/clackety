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
    bad.sanitize()
    precondition(bad.tone == 12 && bad.pitch == 0 && bad.mouseRelease == 1.5)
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
    let choices: [Choice] = try resource("Keyboards")
    precondition(choices.count == 25 && codes[36] == "Enter" && codes[126] == "ArrowUp")
    precondition(Preferences().voice == "novelkeys-cream")
    precondition(Packs.mice.count == 5 && Set(Packs.mice.map(\.id)).count == 5)
    precondition(keyLabel("MetaRight") == "Right Command" && keyLabel("NumpadEnter") == "Keypad Enter")
    precondition(Set(selectableKeys).count == selectableKeys.count)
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
        print("Verified Mechvibes keyboard and mouse ZIPs with Ogg Vorbis audio")
    }
    print("Verified default keyboard and", Packs.mice.count, "mouse packs")
    let input = Input()
    var events: [String] = []
    input.key = { key, down, _ in events.append(key + (down ? "+" : "-")) }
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
        local.key = { _, _, _ in count += 1 }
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
    if CommandLine.arguments.contains("--bench") {
        let mixer = Mixer()
        let note = Note(sample: bank.bell, left: 0.5, right: 0.5)
        var l = [Float](repeating: 0, count: 512)
        var r = [Float](repeating: 0, count: 512)
        var timings: [UInt64] = []
        for i in 0..<2100 {
            for _ in 0..<8 { mixer.push(note, from: bank) }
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
            let silent = Note(sample: bank.bell, step: 100, left: 0, right: 0)
            out.mixer.push(silent, from: bank)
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
                out.mixer.push(silent, from: bank)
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
            out.mixer.push(silent, from: bank)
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

// Queue a long note, switch banks and wrap the voice pool. A short note
// finishing must free its own storage, never the still-audible long note.
private func verifyContinuity(_ choices: [Choice], _ replacement: Bank) throws {
    let mixer = Mixer()
    let check = Mixer()
    check.push(Note(sample: replacement.bell, step: .infinity), from: replacement)
    precondition(check.write.load(ordering: .relaxed) == 0)
    check.push(Note(sample: replacement.bell, left: 0.5, right: 0, arrival: 10), from: replacement)
    check.push(Note(sample: replacement.bell, left: 0, right: 0.5, arrival: 210), from: replacement)
    var left = [Float](repeating: 0, count: 512), right = left
    check.render(&left, &right, 512)
    precondition(right.prefix(200).allSatisfy { $0 == 0 } && right.dropFirst(200).elementsEqual(left.prefix(312)))
    precondition(right.contains { $0 != 0 })
    weak var previous: Bank?
    do {
        let source = try Bank(Layout(base: "novelkeys-cream"), choices: choices)
        previous = source
        mixer.push(Note(sample: source.bell, left: 0.5, right: 0.5), from: source)
    }
    var l = [Float](repeating: 0, count: 512), r = l
    let short = Note(sample: replacement.bell, step: 1000)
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
