import SwiftUI
import Carbon

enum ShortcutAction: Int, CaseIterable {
    case previous = 43, next = 47, pause = 40, mouse = 46

    var title: String {
        switch self {
        case .previous: "Previous keyboard"
        case .next: "Next keyboard"
        case .pause: "Pause or resume"
        case .mouse: "Toggle mouse clicks"
        }
    }
}

struct Shortcut: Hashable, Codable {
    let key: Int
    let modifiers: UInt32
    static let defaults = Dictionary(uniqueKeysWithValues: ShortcutAction.allCases.map {
        ($0.rawValue, Shortcut(key: $0.rawValue, flags: [.maskAlternate, .maskShift]))
    })

    init(key: Int, flags: CGEventFlags) {
        self.key = key
        var mask = 0
        if flags.contains(.maskControl) { mask |= controlKey }
        if flags.contains(.maskAlternate) { mask |= optionKey }
        if flags.contains(.maskShift) { mask |= shiftKey }
        if flags.contains(.maskCommand) { mask |= cmdKey }
        modifiers = UInt32(mask)
    }

    var validationMessage: String? {
        let mask = Int(modifiers)
        if mask == cmdKey { return "Add ⇧, ⌥ or ⌃" }
        if mask & (controlKey | cmdKey | optionKey) == 0 { return "Include ⌘, ⌥ or ⌃" }
        guard codes.indices.contains(key), codes[key] != "default",
              mask & ~(controlKey | cmdKey | optionKey | shiftKey) == 0 else { return "Try another key" }
        return nil
    }

    var valid: Bool { validationMessage == nil }

    var title: String {
        let names = ["Space":"Space", "Comma":",", "Period":".", "Enter":"↩", "Backspace":"⌫",
                     "ArrowLeft":"←", "ArrowUp":"↑", "ArrowDown":"↓", "ArrowRight":"→"]
        let prefix = [(controlKey,"⌃"), (optionKey,"⌥"), (shiftKey,"⇧"), (cmdKey,"⌘")]
            .filter { Int(modifiers) & $0.0 != 0 }.map { $0.1 }.joined()
        return prefix + (names[codes[key]] ?? keyLabel(codes[key]))
    }
}

// Receive key events only while this field has keyboard focus.
private final class RecordingButton: NSButton {
    var save: ((Shortcut?) -> Void)?
    var onRecording: ((Bool) -> Void)?
    var binding: Shortcut?
    override var acceptsFirstResponder: Bool { true }
    private var recording = false
    func refresh() { if !recording { title = binding?.title ?? "Record…" } }

    @objc func record() {
        guard !recording, let window, window.makeFirstResponder(self) else { return }
        recording = true
        onRecording?(true)
        title = "Press shortcut…"
        NotificationCenter.default.addObserver(self, selector: #selector(endRecording),
            name: NSWindow.didResignKeyNotification, object: window)
    }

    @objc func endRecording() {
        guard recording else { return }
        NotificationCenter.default.removeObserver(self, name: NSWindow.didResignKeyNotification, object: window)
        recording = false
        refresh()
        onRecording?(false)
    }

    override func viewWillMove(toWindow newWindow: NSWindow?) {
        endRecording()
        super.viewWillMove(toWindow: newWindow)
    }

    override func resignFirstResponder() -> Bool {
        endRecording()
        return super.resignFirstResponder()
    }

    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        guard recording, event.type == .keyDown else { return super.performKeyEquivalent(with: event) }
        keyDown(with: event)
        return true
    }

    override func keyDown(with event: NSEvent) {
        guard recording else { super.keyDown(with: event); return }
        if event.keyCode == 53 { window?.makeFirstResponder(nil); return }
        if event.keyCode == 51 && event.modifierFlags.intersection(.deviceIndependentFlagsMask).isEmpty {
            save?(nil)
        } else {
            let shortcut = Shortcut(key: Int(event.keyCode), flags: CGEventFlags(rawValue: UInt64(event.modifierFlags.rawValue)))
            if let message = shortcut.validationMessage {
                title = message
                return
            }
            save?(shortcut)
        }
        window?.makeFirstResponder(nil)
    }
}

struct ShortcutField: NSViewRepresentable {
    let action: ShortcutAction
    @Binding var shortcut: Shortcut?
    let onRecording: (Bool) -> Void

    func makeNSView(context: Context) -> NSButton {
        let button = RecordingButton()
        button.bezelStyle = .rounded
        button.target = button
        button.action = #selector(RecordingButton.record)
        button.setAccessibilityLabel(action.title)
        button.toolTip = "Click to record. Delete clears the shortcut. Escape cancels."
        return button
    }

    func updateNSView(_ button: NSButton, context: Context) {
        guard let field = button as? RecordingButton else { return }
        field.binding = shortcut
        field.save = { shortcut = $0 }
        field.onRecording = onRecording
        field.refresh()
    }
}
