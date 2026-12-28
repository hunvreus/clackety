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
    "AudioVolumeUp":"Volume up", "AudioVolumeDown":"Volume down", "AudioVolumeMute":"Mute audio",
]

func keyLabel(_ code: String) -> String {
    if (code.hasPrefix("Key") && code.count == 4) || code.hasPrefix("Digit") { return String(code.suffix(1)) }
    if code.hasPrefix("Numpad") { return "Keypad " + code.dropFirst(6) }
    return keyNames[code] ?? code
}

let selectableKeys = codes.filter { $0 != "default" }.reduce(into: [String]()) { result, code in
    if !result.contains(code) { result.append(code) }
}.sorted { keyLabel($0).localizedStandardCompare(keyLabel($1)) == .orderedAscending }

struct KeyGrid: View {
    @ObservedObject var model: Model
    @Binding var selection: String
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
    }

    private func cap(_ key: String, unit: CGFloat) -> some View {
        let selected = key == selection
        let muted = model.isMuted(key)
        return Button {
            selection = key
            model.preview(key: key)
        } label: {
            Text(legends[key] ?? keyLabel(key)).font(.system(size: 12, weight: .medium))
                .frame(width: unit * (Self.widths[key] ?? 1) - 4, height: 28)
                .foregroundStyle(selected ? Color.white : .primary)
                .background(selected ? Color.clackety : Color.primary.opacity(0.08), in: RoundedRectangle(cornerRadius: 5))
                .overlay(alignment: .topTrailing) {
                    if muted {
                        Image(systemName: "speaker.slash.fill").font(.system(size: 8))
                            .foregroundStyle(selected ? Color.white : Color.primary).padding(2)
                    }
                }
                .overlay(alignment: .bottom) {
                    if !muted && model.edits[key] != nil {
                        Circle().fill(selected ? Color.white : .clackety).frame(width: 4, height: 4).padding(.bottom, 2)
                    }
                }
        }.buttonStyle(.plain).help(keyLabel(key) + (muted ? " (muted)" : "")).accessibilityLabel(keyLabel(key))
            .accessibilityValue(muted ? "Muted" : "")
            .accessibilityAddTraits(selected ? .isSelected : [])
    }
}
