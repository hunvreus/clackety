import Cocoa
import Carbon
import IOKit.hidsystem

// Physical key positions, independent of the active input language.
let codes = """
KeyA KeyS KeyD KeyF KeyH KeyG KeyZ KeyX KeyC KeyV IntlBackslash KeyB KeyQ KeyW KeyE KeyR
KeyY KeyT Digit1 Digit2 Digit3 Digit4 Digit6 Digit5 Equal Digit9 Digit7 Minus Digit8 Digit0 BracketRight KeyO
KeyU BracketLeft KeyI KeyP Enter KeyL KeyJ Quote KeyK Semicolon Backslash Comma Slash KeyN KeyM Period
Tab Space Backquote Backspace NumpadEnter Escape MetaRight MetaLeft ShiftLeft CapsLock AltLeft ControlLeft ShiftRight AltRight ControlRight Fn
F17 NumpadDecimal default NumpadMultiply default NumpadAdd default Clear AudioVolumeUp AudioVolumeDown AudioVolumeMute NumpadDivide NumpadEnter default NumpadSubtract F18
F19 NumpadEqual Numpad0 Numpad1 Numpad2 Numpad3 Numpad4 Numpad5 Numpad6 Numpad7 F20 Numpad8 Numpad9 IntlYen IntlRo NumpadComma
F5 F6 F7 F3 F8 F9 Lang2 F11 Lang1 F13 F16 F14 default F10 ContextMenu F12
default F15 Insert Home PageUp Delete F4 End F2 PageDown F1 ArrowLeft ArrowRight ArrowDown ArrowUp Power
""".split(whereSeparator: { $0.isWhitespace }).map(String.init)

let positions: [String: Double] = {
    var result = ["Enter": 1.0, "Tab": -1, "Backspace": 1, "ShiftLeft": -1, "ShiftRight": 1]
    for row in ["1234567890", "QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"] {
        for (index, char) in row.enumerated() {
            result[(char.isNumber ? "Digit" : "Key") + String(char)] = Double(2 * index - row.count + 1) / 10
        }
    }
    return result
}()

// flagsChanged reports the *resulting* modifier state. Device bits let us
// distinguish two held Shift keys even when the aggregate flag stays set.
private let modifierFlags: [Int: (Int32, Int32, CGEventFlags)] = [
    54: (NX_DEVICERCMDKEYMASK, NX_DEVICELCMDKEYMASK, .maskCommand),
    55: (NX_DEVICELCMDKEYMASK, NX_DEVICERCMDKEYMASK, .maskCommand),
    56: (NX_DEVICELSHIFTKEYMASK, NX_DEVICERSHIFTKEYMASK, .maskShift),
    60: (NX_DEVICERSHIFTKEYMASK, NX_DEVICELSHIFTKEYMASK, .maskShift),
    58: (NX_DEVICELALTKEYMASK, NX_DEVICERALTKEYMASK, .maskAlternate),
    61: (NX_DEVICERALTKEYMASK, NX_DEVICELALTKEYMASK, .maskAlternate),
    59: (NX_DEVICELCTLKEYMASK, NX_DEVICERCTLKEYMASK, .maskControl),
    62: (NX_DEVICERCTLKEYMASK, NX_DEVICELCTLKEYMASK, .maskControl)
]

private func modifierDown(_ id: Int, _ flags: CGEventFlags) -> Bool {
    if id == 57 { return flags.contains(.maskAlphaShift) }
    if id == 63 { return flags.contains(.maskSecondaryFn) }
    guard let (mask, opposite, group) = modifierFlags[id] else { return false }
    if flags.rawValue & UInt64(mask | opposite) != 0 { return flags.rawValue & UInt64(mask) != 0 }
    return flags.contains(group)
}

// A listen-only tap cannot consume shortcuts. Register them with macOS only
// when explicitly enabled and suppress only registered combinations.
final class HotKeys {
    struct Registration {
        var active = Set<Shortcut>()
        var conflicts = Set<Int>()

        init() {}
        init(_ bindings: [Int: Shortcut], register: (Int, Shortcut) -> Bool) {
            for (code, binding) in bindings.sorted(by: { $0.key < $1.key }) {
                if !active.contains(binding) && register(code, binding) {
                    active.insert(binding)
                } else {
                    conflicts.insert(code)
                }
            }
        }
    }
    private(set) var registration = Registration()
    private static let signature: OSType = 0x436c6b79 // Clky
    private var registrations: [EventHotKeyRef] = []
    private var handler: EventHandlerRef?
    private let action: (Int) -> Void

    init?(_ bindings: [Int: Shortcut], action: @escaping (Int) -> Void) {
        self.action = action
        var type = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        guard InstallEventHandler(GetApplicationEventTarget(), { _, event, context in
            var hotkey = EventHotKeyID()
            guard let context, let event,
                  GetEventParameter(event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID),
                    nil, MemoryLayout<EventHotKeyID>.size, nil, &hotkey) == noErr,
                  hotkey.signature == HotKeys.signature else { return OSStatus(eventNotHandledErr) }
            Unmanaged<HotKeys>.fromOpaque(context).takeUnretainedValue().action(Int(hotkey.id))
            return noErr
        }, 1, &type, Unmanaged.passUnretained(self).toOpaque(), &handler) == noErr else { return nil }
        registration = Registration(bindings) { code, binding in
            let id = EventHotKeyID(signature: Self.signature, id: UInt32(code))
            var ref: EventHotKeyRef?
            guard RegisterEventHotKey(UInt32(binding.key), binding.modifiers, id, GetApplicationEventTarget(), 0, &ref) == noErr,
                  let ref else { return false }
            registrations.append(ref)
            return true
        }
    }
    deinit {
        for ref in registrations { UnregisterEventHotKey(ref) }
        if let handler { RemoveEventHandler(handler) }
    }
}

final class Input {
    private var tap: CFMachPort?
    private var source: CFRunLoopSource?
    private var held = Set<Int>()
    private var capsLock: Bool?
    var active: Bool { tap != nil }
    var key: ((String, Bool, Bool, CGEventFlags) -> Void)?
    var mouse: ((String, Bool, Double) -> Void)?
    var shortcuts = Set<Shortcut>()
    var mouseEnabled = false

    func start() -> Bool {
        if active { return true }
        let types: [CGEventType] = [.keyDown, .keyUp, .flagsChanged, .leftMouseDown, .leftMouseUp, .rightMouseDown, .rightMouseUp, .otherMouseDown, .otherMouseUp]
        let mask = types.reduce(CGEventMask(0)) { $0 | (1 << $1.rawValue) }
        guard let port = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .tailAppendEventTap,
            options: .listenOnly, eventsOfInterest: mask, callback: { _, type, event, ref in
                if let ref { Unmanaged<Input>.fromOpaque(ref).takeUnretainedValue().handle(type, event) }
                return Unmanaged.passUnretained(event)
            }, userInfo: Unmanaged.passUnretained(self).toOpaque()) else { return false }
        guard let runLoopSource = CFMachPortCreateRunLoopSource(nil, port, 0) else {
            CFMachPortInvalidate(port)
            return false
        }
        tap = port
        source = runLoopSource
        CFRunLoopAddSource(CFRunLoopGetCurrent(), runLoopSource, .commonModes)
        CGEvent.tapEnable(tap: port, enable: true)
        guard CGEvent.tapIsEnabled(tap: port) else { stop(); return false }
        return true
    }

    func recoverIfNeeded() -> Bool {
        guard let tap else { return false }
        guard CFMachPortIsValid(tap) else { return false }
        if !CGEvent.tapIsEnabled(tap: tap) {
            held.removeAll()
            capsLock = nil
            CGEvent.tapEnable(tap: tap, enable: true)
        }
        return CGEvent.tapIsEnabled(tap: tap)
    }

    func stop() {
        if let source { CFRunLoopRemoveSource(CFRunLoopGetCurrent(), source, .commonModes) }
        if let tap { CFMachPortInvalidate(tap) }
        source = nil
        tap = nil
        held.removeAll()
        capsLock = nil
    }
    deinit { stop() }

    func handle(_ type: CGEventType, _ event: CGEvent) {
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
            held.removeAll()
            capsLock = nil
            if let tap { CGEvent.tapEnable(tap: tap, enable: true) }
            return
        }
        if type == .keyDown || type == .keyUp || type == .flagsChanged {
            guard event.getIntegerValueField(.keyboardEventAutorepeat) == 0 else { return }
            let id = Int(event.getIntegerValueField(.keyboardEventKeycode))
            guard codes.indices.contains(id) else { return }
            let modifier = type == .flagsChanged
            let down = modifier ? modifierDown(id, event.flags) : type == .keyDown
            // Caps Lock reports a toggle, not the physical release. Give
            // each transition a complete click regardless of its new state.
            if modifier && id == 57 {
                guard capsLock != down else { return }
                capsLock = down
                key?(codes[id], true, true, event.flags)
                key?(codes[id], false, true, event.flags)
                return
            }
            if !shortcuts.isEmpty && shortcuts.contains(Shortcut(key: id, flags: event.flags)) { return }
            if down {
                if !held.insert(id).inserted && modifier { return }
            }
            else if held.remove(id) == nil { return }
            key?(codes[id], down, modifier, event.flags)
        } else {
            guard mouseEnabled else { return }
            // Avoid layering the active clicks over previews in Clackety.
            if event.getIntegerValueField(.eventTargetUnixProcessID) == Int64(getpid()) { return }
            let point = event.location
            var display = CGDirectDisplayID(), count: UInt32 = 0
            CGGetDisplaysWithPoint(point, 1, &display, &count)
            let bounds = CGDisplayBounds(count == 0 ? CGMainDisplayID() : display)
            let pan = (point.x - bounds.minX) * 2 / max(1, bounds.width) - 1
            let right = type == .rightMouseDown || type == .rightMouseUp
            mouse?(right ? "Right" : "Left", type == .leftMouseDown || type == .rightMouseDown || type == .otherMouseDown, pan)
        }
    }
}
