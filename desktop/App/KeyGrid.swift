import SwiftUI

private let legends = ["Space":"space", "Escape":"esc", "Backspace":"⌫", "Minus":"-", "Equal":"=", "Tab":"⇥",
    "BracketLeft":"[", "BracketRight":"]", "Backslash":"\\", "CapsLock":"⇪", "Semicolon":";",
    "Quote":"'", "Enter":"↩", "ShiftLeft":"⇧", "ShiftRight":"⇧", "Comma":",", "Period":".",
    "Slash":"/", "ControlLeft":"⌃", "AltLeft":"⌥", "MetaLeft":"⌘", "MetaRight":"⌘",
    "ArrowLeft":"←", "ArrowRight":"→", "ArrowUp":"↑", "ArrowDown":"↓"]

private let keyNames = [
    "Enter":"Return", "Space":"Space bar", "CapsLock":"Caps Lock", "Backspace":"Delete",
    "Delete":"Forward Delete", "AltLeft":"Left Option", "AltRight":"Right Option",
    "ControlLeft":"Left Control", "ControlRight":"Right Control", "ShiftLeft":"Left Shift",
    "ShiftRight":"Right Shift", "MetaLeft":"Left Command", "MetaRight":"Right Command",
    "ArrowLeft":"Left arrow", "ArrowRight":"Right arrow", "ArrowDown":"Down arrow", "ArrowUp":"Up arrow",
    "BracketLeft":"Left bracket", "BracketRight":"Right bracket", "Quote":"Apostrophe", "Equal":"Equals",
    "PageUp":"Page Up", "PageDown":"Page Down", "ContextMenu":"Menu", "IntlBackslash":"ISO backslash",
    "IntlYen":"Yen", "IntlRo":"Ro", "Lang1":"Language 1", "Lang2":"Language 2",
    "Backquote":"Grave accent",
    "AudioVolumeUp":"Volume up", "AudioVolumeDown":"Volume down", "AudioVolumeMute":"Mute audio",
]

func keyLabel(_ code: String) -> String {
    if (code.hasPrefix("Key") && code.count == 4) || code.hasPrefix("Digit") { return String(code.suffix(1)) }
    if code.hasPrefix("Numpad") {
        let key = String(code.dropFirst(6))
        return "Keypad " + (key == "Enter" ? key : key.lowercased())
    }
    return keyNames[code] ?? code
}

let selectableKeys = codes.filter { $0 != "default" }.reduce(into: [String]()) { result, code in
    if !result.contains(code) { result.append(code) }
}.sorted { keyLabel($0).localizedStandardCompare(keyLabel($1)) == .orderedAscending }

enum KeyGroup: String, CaseIterable {
    case letters = "Letters", numbers = "Numbers", punctuation = "Punctuation"
    case editing = "Typing and editing", modifiers = "Modifiers", navigation = "Navigation"
    case function = "Function keys", keypad = "Numeric keypad", other = "Other keys"

    static func group(for key: String) -> KeyGroup {
        if key.hasPrefix("Key") { return .letters }
        if key.hasPrefix("Digit") { return .numbers }
        if key.hasPrefix("Numpad") || key == "Clear" { return .keypad }
        if key.first == "F", Int(key.dropFirst()) != nil { return .function }
        switch key {
        case "MetaLeft", "MetaRight", "AltLeft", "AltRight", "ShiftLeft", "ShiftRight",
             "ControlLeft", "ControlRight", "CapsLock", "Fn": return .modifiers
        case "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown": return .navigation
        case "Backquote", "Minus", "Equal", "BracketLeft", "BracketRight", "Semicolon", "Quote",
             "Backslash", "Comma", "Period", "Slash": return .punctuation
        case "Escape", "Enter", "Tab", "Space", "Backspace", "Delete", "Insert": return .editing
        default: return .other
        }
    }

    static let keys = Dictionary(grouping: selectableKeys, by: group(for:))
}

// Match physical positions with playback. Leave commands, focus traversal,
// grid navigation and the sheet's default and cancel actions to AppKit.
func editorKey(_ keyCode: Int, flags: NSEvent.ModifierFlags) -> String? {
    guard codes.indices.contains(keyCode), flags.intersection([.command, .control, .option]).isEmpty else { return nil }
    let key = codes[keyCode]
    switch key {
    case "default", "Escape", "Tab", "Enter", "NumpadEnter", "Power",
         "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "AudioVolumeUp", "AudioVolumeDown", "AudioVolumeMute":
        return nil
    default: return key
    }
}

private struct PhysicalKeySelection: NSViewRepresentable {
    @Binding var selection: String
    let model: Model

    final class Listener: NSView {
        var select: ((String) -> Void)?
        private var monitor: Any?
        private var modifier: Int?

        override func viewWillMove(toWindow newWindow: NSWindow?) {
            super.viewWillMove(toWindow: newWindow)
            if let monitor { NSEvent.removeMonitor(monitor); self.monitor = nil }
            guard let newWindow else { return }
            monitor = NSEvent.addLocalMonitorForEvents(matching: [.keyDown, .flagsChanged, .leftMouseDown]) {
                [weak self, weak newWindow] event in
                guard let self else { return event }
                let previous = self.modifier
                self.modifier = nil
                guard let newWindow, newWindow.isKeyWindow, event.window === newWindow,
                      event.type != .leftMouseDown else { return event }
                let id = Int(event.keyCode)
                // A modifier used alone selects on release. A chord or click cancels it.
                if event.type == .flagsChanged {
                    guard codes.indices.contains(id), KeyGroup.group(for: codes[id]) == .modifiers else { return event }
                    let held = event.modifierFlags.intersection([.shift, .command, .control, .option, .function])
                    if held.isEmpty && (previous == id || codes[id] == "CapsLock") { self.select?(codes[id]) }
                    else if held.rawValue.nonzeroBitCount == 1 && previous == nil { self.modifier = id }
                    return event
                }
                guard let key = editorKey(id, flags: event.modifierFlags) else { return event }
                if key == "Space" && (NSApp.isFullKeyboardAccessEnabled || newWindow.firstResponder is NSControl) {
                    return event
                }
                if !event.isARepeat { self.select?(key) }
                return nil
            }
        }
    }

    func makeNSView(context: Context) -> Listener { Listener() }
    func updateNSView(_ listener: Listener, context: Context) {
        listener.select = { key in
            guard model.editingKeys, !model.loadingKey else { return }
            // The normal input listener already plays a physical keystroke.
            selection = key
        }
    }
}

struct KeyGrid: View {
    @ObservedObject var model: Model
    @Binding var selection: String
    @FocusState private var focused: Bool
    private static let rows = [
        "Escape 1 2 3 4 5 6 7 8 9 0 Minus Equal Backspace",
        "Tab Q W E R T Y U I O P BracketLeft BracketRight Backslash",
        "CapsLock A S D F G H J K L Semicolon Quote Enter",
        "ShiftLeft Z X C V B N M Comma Period Slash ShiftRight",
        "ControlLeft AltLeft MetaLeft Space MetaRight ArrowLeft ArrowUp ArrowDown ArrowRight"
    ].map { row in row.split(separator: " ").map { s in
        s.count == 1 ? (s.first!.isNumber ? "Digit" : "Key") + s : String(s)
    } }
    private static let widths: [String: CGFloat] = ["Backspace":2, "Tab":1.5, "Backslash":1.5,
        "CapsLock":1.75, "Enter":2.25, "ShiftLeft":2.25, "ShiftRight":2.75,
        "ControlLeft":1.25, "AltLeft":1.25, "MetaLeft":1.5, "MetaRight":1.5, "Space":5.5]

    var body: some View {
        GeometryReader { geo in
            VStack(spacing: 4) {
                ForEach(Self.rows.indices, id: \.self) { i in
                    HStack(spacing: 4) {
                        ForEach(Self.rows[i], id: \.self) { key in
                            cap(key, unit: (geo.size.width + 4) / 15)
                        }
                    }
                }
            }
        }.frame(height: 156).padding(.vertical, 4)
            .background(PhysicalKeySelection(selection: $selection, model: model))
            .focusable().focused($focused)
            .onMoveCommand { direction in
                let current = selection
                guard let row = Self.rows.firstIndex(where: { $0.contains(current) }),
                      let col = Self.rows[row].firstIndex(of: current) else {
                    selection = "Escape"
                    return
                }
                let vertical = direction == .up || direction == .down
                let step = direction == .up || direction == .left ? -1 : 1
                let targetRow = row + (vertical ? step : 0)
                guard Self.rows.indices.contains(targetRow) else { return }
                let target = Self.rows[targetRow]
                let next = vertical ? min(col, target.count - 1) : col + step
                guard target.indices.contains(next) else { return }
                selection = target[next]
                model.auditionEdit(target[next])
            }
    }

    private func cap(_ key: String, unit: CGFloat) -> some View {
        let selected = key == selection
        let muted = model.isMuted(key)
        return Button {
            focused = true
            selection = key
            model.auditionEdit(key)
        } label: {
            Text(legends[key] ?? keyLabel(key)).font(.system(size: 12, weight: .medium))
                .frame(width: unit * (Self.widths[key] ?? 1) - 4, height: 28)
                .foregroundStyle(selected ? Color.black : .primary)
                .background(selected ? Color.clackety : Color.primary.opacity(0.08), in: RoundedRectangle(cornerRadius: 5))
                .overlay(alignment: .topTrailing) {
                    if muted {
                        Image(systemName: "speaker.slash.fill").font(.system(size: 8))
                            .foregroundStyle(selected ? Color.black : Color.primary).padding(2)
                    }
                }
                .overlay(alignment: .bottom) {
                    if !muted && model.edits[key] != nil {
                        Circle().fill(selected ? Color.black : .clackety).frame(width: 4, height: 4).padding(.bottom, 2)
                    }
                }
        }.buttonStyle(.plain).focusable(false).help(keyLabel(key) + (muted ? " (muted)" : "")).accessibilityLabel(keyLabel(key))
            .accessibilityValue([muted ? "Muted" : nil, model.edits[key] != nil ? "Edited" : nil].compactMap { $0 }.joined(separator: ", "))
            .accessibilityAddTraits(selected ? .isSelected : [])
    }
}
