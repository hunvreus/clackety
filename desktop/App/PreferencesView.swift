import SwiftUI
import ServiceManagement

@MainActor
func settingsController(_ model: Model) -> NSTabViewController {
    let tabs = NSTabViewController()
    tabs.tabStyle = .toolbar
    tabs.canPropagateSelectedChildViewControllerTitle = false
    for page in SettingsPage.allCases {
        let view = PreferencesView(model: model, page: page)
        let item = NSTabViewItem(viewController: NSHostingController(rootView: view))
        item.label = page.rawValue
        item.image = NSImage(systemSymbolName: page.icon, accessibilityDescription: page.rawValue)
        tabs.addTabViewItem(item)
    }
    tabs.preferredContentSize = NSSize(width: 620, height: 560)
    return tabs
}

private enum SettingsPage: String, CaseIterable {
    case sound = "Sound", keyboard = "Keyboard", mouse = "Mouse", general = "General"
    var icon: String {
        switch self {
        case .sound: "speaker.wave.2"
        case .keyboard: "keyboard"
        case .mouse: "computermouse"
        case .general: "gearshape"
        }
    }
}

private struct PreferencesView: View {
    @ObservedObject var model: Model
    let page: SettingsPage
    @State private var login = SMAppService.mainApp.status
    @State private var dropping = false
    var body: some View {
        VStack(spacing: 0) {
            Form {
                switch page {
                case .sound: sound
                case .keyboard: KeyboardSettings(model: model)
                case .mouse: mouse
                case .general: general
                }
            }.formStyle(.grouped).disabled(model.importing)
                .overlay {
                    if dropping {
                        RoundedRectangle(cornerRadius: 12).strokeBorder(Color.clackety, lineWidth: 2)
                            .padding(6).allowsHitTesting(false)
                    }
                }
                .dropDestination(for: URL.self) { files, _ in
                    guard page == .keyboard || page == .mouse, files.count == 1,
                          let file = files.first, file.isFileURL else { return false }
                    let types = page == .mouse ? ["zip"] : ["zip", "clackety", "json"]
                    guard types.contains(file.pathExtension.lowercased()) else { return false }
                    model.importFile(file, mouse: page == .mouse)
                    return true
                } isTargeted: { active in
                    dropping = active && (page == .keyboard || page == .mouse)
                }
            if model.importing {
                ProgressView("Importing…").controlSize(.small).padding(.bottom, 10)
            }
            if !model.error.isEmpty {
                Text(model.error).foregroundStyle(Color.clackety).padding(.bottom, 10)
            }
        }.frame(width: 620, height: 560).tint(Color.clackety)
    }

    @ViewBuilder private var sound: some View {
        Section("Output") {
            Picker("Device", selection: Binding(get: { model.prefs.output }, set: model.selectDevice)) {
                Text("System default").tag("")
                ForEach(model.devices) { device in Text(device.name).tag(device.uid) }
                if !model.prefs.output.isEmpty && !model.devices.contains(where: { $0.uid == model.prefs.output }) {
                    Text("Disconnected · Using system default").tag(model.prefs.output)
                }
            }
            Level(label: "Master volume", value: $model.prefs.volume, max: 2)
            Level(label: "Stereo width", value: $model.prefs.width)
            Toggle("Limit loud sounds", isOn: $model.prefs.soften)
        }
        Section("Keyboard") {
            Level(label: "Keyboard volume", value: $model.prefs.keyboardVolume, max: 1.5)
            Level(label: "Key release volume", value: $model.prefs.release, max: 1.5)
            TonePad(tone: $model.prefs.tone, pitch: $model.prefs.pitch)
            LabeledContent(model.available.first { $0.id == model.prefs.voice }?.name ?? "Keyboard") {
                Button { model.preview() } label: { Label("Preview", systemImage: "play.fill") }
            }
        }
    }

    @ViewBuilder private var mouse: some View {
        Section("Playback") {
            Toggle("Play mouse clicks", isOn: $model.prefs.mouse)
            Level(label: "Mouse volume", value: $model.prefs.mouseVolume, max: 1.5)
            Level(label: "Button release volume", value: Binding(get: { model.prefs.mouseRelease ?? 0.75 },
                set: { model.prefs.mouseRelease = $0 }), max: 1.5)
        }
        Section("Mouse sounds") {
            ForEach(model.mice) { pack in
                HStack {
                    Button { model.chooseMouse(pack.id) } label: {
                        HStack {
                            Image(systemName: "checkmark").foregroundStyle(Color.clackety)
                                .opacity(model.mouseID == pack.id ? 1 : 0)
                            Text(pack.name).lineLimit(1).truncationMode(.middle)
                            Spacer()
                        }.contentShape(Rectangle())
                    }.buttonStyle(.plain)
                    Button { model.previewMouse(pack.id) } label: { Image(systemName: "play.fill") }
                        .accessibilityLabel("Preview " + pack.name)
                        .help("Preview " + pack.name)
                }
            }
            HStack {
                Button("Import mouse pack…") { model.importPack(mouse: true) }
                Spacer()
                Link(destination: URL(string: "https://mechvibes.com/sound-packs?type=mouse")!) {
                    Label("Browse Mechvibes", systemImage: "arrow.up.right.square")
                }
            }
        }
    }

    @ViewBuilder private var general: some View {
        Section {
            Toggle("Launch at login", isOn: Binding(get: { login == .enabled || login == .requiresApproval }, set: { enabled in
                do {
                    if enabled { try SMAppService.mainApp.register() }
                    else { try SMAppService.mainApp.unregister() }
                    model.error = ""
                } catch { model.error = "Couldn’t update Login Items." }
                login = SMAppService.mainApp.status
            })).onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
                login = SMAppService.mainApp.status
            }
            if login == .requiresApproval { Button("Open Login Items…") { SMAppService.openSystemSettingsLoginItems() } }
        } footer: {
            HStack(spacing: 14) {
                Link("Help", destination: URL(string: "https://clackety.dev/support")!)
                Link("Privacy Policy", destination: URL(string: "https://clackety.dev/privacy#mac")!)
            }
        }
        Section("Mute automatically") {
            Toggle("When the microphone is in use", isOn: $model.prefs.muteMic)
                .onChange(of: model.prefs.muteMic) { model.tick() }
            Toggle("When another app uses audio output", isOn: $model.prefs.muteMedia)
                .onChange(of: model.prefs.muteMedia) { model.tick() }
        }
        Section {
            Toggle("Global shortcuts", isOn: $model.prefs.shortcuts)
            Group {
                LabeledContent("Previous keyboard", value: "⌥ ⇧ ,")
                LabeledContent("Next keyboard", value: "⌥ ⇧ .")
                LabeledContent("Sleep for 15 minutes or wake", value: "⌥ ⇧ K")
                LabeledContent("Toggle mouse clicks", value: "⌥ ⇧ M")
            }.disabled(!model.prefs.shortcuts)
        } header: { Text("Shortcuts") } footer: {
            if model.shortcutConflict {
                Text("Another app uses one of these shortcuts. Turn shortcuts off and on to retry.").foregroundStyle(Color.clackety)
            } else if model.prefs.shortcuts && !model.monitoring {
                Text("Shortcuts are active when Clackety is enabled.")
            } else if model.prefs.shortcuts {
                Text("These combinations replace their usual characters in other apps.")
            }
        }
    }
}

private struct KeyboardSettings: View {
    @ObservedObject var model: Model
    @State private var code = "Space"
    private let packs = URL(string: "https://mechvibes.com/sound-packs?type=keyboard")!

    var body: some View {
        Section {
            HStack {
                KeyboardPicker(model: model)
                Spacer()
                HStack(spacing: 6) {
                    Button("Import…") { model.importPack(mouse: false) }
                        .help("Open a Clackety keyboard, Mechvibes or Thock pack")
                    Button("Export…") { model.exportKeyboard() }
                        .help("Save a .clackety keyboard for Mac or Chrome")
                }.fixedSize().disabled(model.pendingVoice != nil || model.loadingKey)
            }
            HStack(spacing: 8) {
                Link(destination: packs) {
                    Label("Browse Mechvibes", systemImage: "arrow.up.right.square")
                }
                Text("Drop a keyboard ZIP here or choose Import.").foregroundStyle(.secondary)
            }.font(.callout)
            HStack {
                Toggle("Play modifier keys", isOn: $model.prefs.modifiers)
                Spacer()
                Toggle("Bell on Return", isOn: $model.prefs.ding)
            }.toggleStyle(.checkbox)
        }
        Section {
            KeyGrid(model: model, selection: $code)
            HStack(spacing: 10) {
                Picker("Selected key", selection: $code) {
                    ForEach(selectableKeys, id: \.self) { name in
                        Text(keyLabel(name) + (model.edits[name] == nil ? "" : "  •")).tag(name)
                    }
                }.labelsHidden().lineLimit(1).fixedSize()
                Button { model.preview(key: code) } label: { Image(systemName: "play.fill") }
                    .disabled(model.isMuted(code)).help("Preview " + keyLabel(code))
                Spacer()
                Button { model.toggleMute(code) } label: {
                    Label(model.isMuted(code) ? "Unmute key" : "Mute key",
                          systemImage: model.isMuted(code) ? "speaker.wave.2" : "speaker.slash")
                }.labelStyle(.titleAndIcon)
                    .accessibilityLabel((model.isMuted(code) ? "Unmute " : "Mute ") + keyLabel(code))
                Button("Reset key") { model.setKey(code, edit: nil) }.disabled(model.edits[code] == nil)
            }
            KeyEdit(model: model, code: code, initial: model.keySettings(code))
                .disabled(model.isMuted(code))
                .id(model.prefs.voice + "/" + code)
        }.disabled(model.loadingKey || model.pendingVoice != nil)
    }
}

private struct KeyEdit: View {
    @ObservedObject var model: Model
    let code: String
    @State var initial: Assignment
    @State private var dragging = false
    var body: some View {
        Picker("Key sound", selection: Binding(get: { initial.voice ?? "" }, set: {
            initial.voice = $0.isEmpty ? nil : $0
            save()
        })) {
            Text(model.originalSound(code)).tag("")
            ForEach(model.available.filter { $0.id != model.prefs.voice }) { item in Text(item.name).tag(item.id) }
        }
        .onChange(of: model.loadingKey) {
            if !model.loadingKey { initial = model.keySettings(code) }
        }
        .onChange(of: model.edits[code]) {
            if !dragging { initial = model.keySettings(code) }
        }
        HStack {
            Text("Key volume").frame(width: 88, alignment: .leading)
            Slider(value: Binding(get: { initial.volume ?? 1 }, set: { initial.volume = $0; if !dragging { save() } }), in: 0...2,
                   onEditingChanged: edited).accessibilityLabel("Key volume")
            Text("\(Int(((initial.volume ?? 1) * 100).rounded()))%").monospacedDigit().frame(width: 52, alignment: .trailing)
        }
        HStack {
            Text("Pitch shift").frame(width: 88, alignment: .leading)
            Slider(value: Binding(get: { initial.tone ?? 0 }, set: { initial.tone = $0.rounded(); if !dragging { save() } }), in: -12...12, step: 1,
                   onEditingChanged: edited).accessibilityLabel("Pitch shift in semitones")
            Text(semitones(initial.tone ?? 0)).monospacedDigit().frame(width: 105, alignment: .trailing)
        }
    }
    private func edited(_ active: Bool) {
        dragging = active
        if !active { save() }
    }

    private func save() {
        model.setKey(code, edit: initial)
        if !model.loadingKey { initial = model.keySettings(code) }
    }
}
