import SwiftUI
import ServiceManagement

@MainActor
func settingsController(_ model: Model) -> NSTabViewController {
    let lastPane = UserDefaults.standard.string(forKey: "settingsPane")
    let tabs = SettingsTabs()
    tabs.tabStyle = .toolbar
    tabs.canPropagateSelectedChildViewControllerTitle = false
    for page in SettingsPage.allCases {
        let view = PreferencesView(model: model, page: page) { [weak tabs] height in
            tabs?.measure(page, height: height)
        }
        let host = NSHostingController(rootView: view)
        host.sizingOptions = []
        let item = NSTabViewItem(viewController: host)
        item.label = page.rawValue
        item.image = NSImage(systemSymbolName: page.icon, accessibilityDescription: page.rawValue)
        tabs.addTabViewItem(item)
    }
    tabs.preferredContentSize = NSSize(width: 620, height: 430)
    if let index = SettingsPage.allCases.firstIndex(where: { $0.rawValue == lastPane }) {
        tabs.selectedTabViewItemIndex = index
    }
    return tabs
}

// The toolbar stays in place while the selected pane grows or shrinks.
private final class SettingsTabs: NSTabViewController {
    private var heights: [String: CGFloat] = [:]
    private var queued = false

    // Form can report estimated and final row heights in one layout pass.
    // Defer AppKit changes until SwiftUI has finished measuring.
    private func queueFit() {
        guard !queued else { return }
        queued = true
        DispatchQueue.main.async { [weak self] in
            self?.queued = false
            self?.fitPane()
        }
    }

    func measure(_ page: SettingsPage, height: CGFloat) {
        guard height > 0 else { return }
        heights[page.rawValue] = ceil(height)
        if tabView.selectedTabViewItem?.label == page.rawValue { queueFit() }
    }

    override func viewDidAppear() {
        super.viewDidAppear()
        queueFit()
    }

    override func tabView(_ tabView: NSTabView, didSelect tabViewItem: NSTabViewItem?) {
        super.tabView(tabView, didSelect: tabViewItem)
        if let name = tabViewItem?.label, tabView.window != nil {
            UserDefaults.standard.set(name, forKey: "settingsPane")
        }
        queueFit()
    }

    private func fitPane() {
        guard isViewLoaded, let window = view.window, let name = tabView.selectedTabViewItem?.label else { return }
        if window.title != name { window.title = name }
        guard let height = heights[name] else { return }
        let size = NSSize(width: 620, height: height)
        if preferredContentSize != size { preferredContentSize = size }
    }
}

private enum SettingsPage: String, CaseIterable {
    case keyboard = "Keyboard", mouse = "Mouse", playback = "Playback", general = "General", about = "About"
    var icon: String {
        switch self {
        case .playback: "speaker.wave.2"
        case .keyboard: "keyboard"
        case .mouse: "computermouse"
        case .general: "gearshape"
        case .about: "info.circle"
        }
    }
}

private struct PreferencesView: View {
    @ObservedObject var model: Model
    let page: SettingsPage
    let measure: (CGFloat) -> Void
    @State private var formHeight: CGFloat = 0
    @State private var statusHeight: CGFloat = 0
    @State private var login = SMAppService.mainApp.status
    @State private var dropping = false
    @State private var confirmingReset = false
    @State private var removal: Choice?
    @State private var loginIssue = ""
    var body: some View {
        if page == .about {
            AboutView().onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { measure($0) }
        } else {
            settings
                .sheet(isPresented: Binding(get: { page == .keyboard && model.editingKeys }, set: { presented in
                    if !presented && page == .keyboard { model.finishKeyEditing(save: false) }
                })) {
                    KeyEditorSheet(model: model)
                }
                .onChange(of: formHeight + statusHeight) {
                    if formHeight > 0 { measure(formHeight + statusHeight) }
                }
        }
    }

    private var settings: some View {
        VStack(spacing: 0) {
            Form {
                switch page {
                case .playback: playback
                case .keyboard, .mouse:
                    PackControls(model: model, mouse: page == .mouse, removal: $removal)
                    if page == .mouse { mouse } else { KeyboardSettings(model: model) }
                case .general: general
                case .about: EmptyView()
                }
            }.formStyle(.grouped).tint(.clackety).disabled(model.importing)
                .onScrollGeometryChange(for: CGFloat.self) { geometry in
                    geometry.contentSize.height + geometry.contentInsets.top + geometry.contentInsets.bottom
                } action: { _, height in formHeight = height }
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
                    guard types.contains(file.pathExtension.lowercased()) else {
                        model.reportPackIssue(page == .mouse ? "Drop a mouse ZIP." : "Drop a keyboard ZIP, .clackety or JSON file.", mouse: page == .mouse)
                        return false
                    }
                    model.importFile(file, mouse: page == .mouse)
                    return true
                } isTargeted: { active in
                    dropping = active && (page == .keyboard || page == .mouse)
                }
            VStack(spacing: 0) {
                if model.importing {
                    ProgressView().controlSize(.small).padding(.bottom, 10)
                }
                if page == .keyboard && !model.keyboardIssue.isEmpty { issue($model.keyboardIssue) }
                if page == .mouse && !model.mouseIssue.isEmpty { issue($model.mouseIssue) }
                if model.missingOutput {
                    HStack {
                        Label("Output disconnected", systemImage: "speaker.slash")
                        Button("Use System Default") { model.selectDevice("") }
                    }.padding(.bottom, 10)
                }
                if !model.error.isEmpty {
                    Label(model.error, systemImage: "exclamationmark.triangle").padding(.bottom, 10)
                }
            }.onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { statusHeight = $0 }
        }.frame(width: 620)
            .alert(item: $removal) { item in
                let edited = page == .keyboard && !model.edits.isEmpty
                return Alert(title: Text("Remove “" + item.name + "”?"),
                      message: Text(edited ? "Your key edits will be deleted. The original file won’t change." : "The original file won’t change."),
                      primaryButton: .destructive(Text("Remove")) { model.remove(item, mouse: page == .mouse) },
                      secondaryButton: .cancel())
            }
    }

    private func issue(_ message: Binding<String>) -> some View {
        HStack {
            Label(message.wrappedValue, systemImage: "exclamationmark.triangle")
            Button("Dismiss") { message.wrappedValue = "" }
        }.padding(.horizontal).padding(.bottom, 10)
    }

    @ViewBuilder private var playback: some View {
        Section("Output") {
            Picker("Device", selection: Binding(get: { model.prefs.output }, set: model.selectDevice)) {
                Text("System default").tag("")
                ForEach(model.devices) { device in Text(device.name).tag(device.uid) }
                if model.missingOutput { Text("Disconnected").tag(model.prefs.output) }
            }
            Level(label: "Master volume", value: $model.prefs.volume, maximum: 2)
            Level(label: "Stereo width", value: $model.prefs.width, stereo: true)
            Toggle("Limit loud sounds", isOn: $model.prefs.soften)
                .help("Boosted sounds always have peak protection.")
        }
        Section("Pause automatically") {
            Toggle("While the microphone is in use", isOn: $model.prefs.muteMic)
                .onChange(of: model.prefs.muteMic) { model.tick() }
            Toggle("While another app uses audio", isOn: $model.prefs.muteMedia)
                .onChange(of: model.prefs.muteMedia) { model.tick() }
        }
    }

    @ViewBuilder private var mouse: some View {
        Section {
            Level(label: "Volume", value: $model.prefs.mouseVolume, maximum: 1.5)
            Level(label: "Button release volume", value: Binding(get: { model.prefs.mouseRelease ?? 0.75 },
                set: { model.prefs.mouseRelease = $0 }), maximum: 1.5)
        }
        Section {
            Toggle("Play mouse clicks", isOn: $model.prefs.mouse)
        }
    }

    @ViewBuilder private var general: some View {
        Section {
            Toggle("Launch at login", isOn: Binding(get: { login == .enabled || login == .requiresApproval }, set: { enabled in
                do {
                    if enabled { try SMAppService.mainApp.register() }
                    else { try SMAppService.mainApp.unregister() }
                    loginIssue = ""
                } catch { loginIssue = "Couldn’t update Login Items." }
                login = SMAppService.mainApp.status
            })).onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
                login = SMAppService.mainApp.status
            }
            if login == .requiresApproval {
                LabeledContent("Approval required") {
                    Button("Open Login Items…") { SMAppService.openSystemSettingsLoginItems() }
                }
            }
            if !loginIssue.isEmpty { Text(loginIssue) }
        }
        Section {
            Toggle("Global shortcuts", isOn: $model.prefs.shortcuts)
            if model.prefs.shortcuts {
                ForEach(ShortcutAction.allCases, id: \.rawValue) { action in
                    LabeledContent(action.title) {
                        if model.shortcutConflicts.contains(action.rawValue) {
                            Label("In use", systemImage: "exclamationmark.triangle")
                        }
                        ShortcutField(action: action, shortcut: $model.prefs.bindings[action.rawValue],
                                      onRecording: model.setRecordingShortcut)
                            .frame(width: 134, height: 24)
                    }
                }
            }
        } footer: {
            if model.prefs.shortcuts {
                Text(model.monitoring ? "Click a shortcut to change it. Press Delete to clear it." : "Shortcuts work when Clackety is on.")
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        Section {
            HStack {
                Spacer()
                Button("Reset Sound Settings…") { confirmingReset = true }
                    .alert("Reset sound settings?", isPresented: $confirmingReset) {
                        Button("Cancel", role: .cancel) {}
                        Button("Reset", role: .destructive) { model.resetSoundSettings() }
                    } message: {
                        Text("This restores default levels and sounds and turns off mouse clicks and automatic pauses. Your packs, key edits, output device and shortcuts stay the same.")
                    }
            }
        }
    }
}

private struct ExternalLink: View {
    let title: String
    let destination: URL

    init(_ title: String, _ url: String) {
        self.title = title
        destination = URL(string: url)!
    }

    var body: some View {
        Link(destination: destination) {
            HStack(spacing: 3) {
                Text(title)
                Image(systemName: "arrow.up.right").imageScale(.small).accessibilityHidden(true)
            }
        }
    }
}

private struct AboutView: View {
    var body: some View {
        let info = Bundle.main.infoDictionary
        let version = info?["CFBundleShortVersionString"] as? String ?? ""
        let build = info?["CFBundleVersion"] as? String ?? ""
        VStack(spacing: 8) {
            Image(nsImage: NSApp.applicationIconImage)
                .resizable().frame(width: 100, height: 100).accessibilityHidden(true)
            Wordmark(title: "Clackety for Mac", size: 44)
            Text("Version \(version) (\(build))").foregroundStyle(.secondary).textSelection(.enabled)
            HStack(spacing: 20) {
                ExternalLink("Website", "https://clackety.dev/")
                ExternalLink("Support", "https://clackety.dev/support")
                ExternalLink("Privacy Policy", "https://clackety.dev/privacy#mac")
                ExternalLink("Sound Credits", "https://github.com/hunvreus/clackety/blob/main/NOTICE.md")
            }.padding(.vertical, 16)
            Text(info?["NSHumanReadableCopyright"] as? String ?? "")
                .font(.callout).foregroundStyle(.secondary)
        }.padding(.vertical, 32).fixedSize()
    }
}

struct GainSlider: View {
    let label: String
    @Binding var value: Double
    var maximum = 1.0
    var stereo = false
    var compact = false
    var onEditing: (Bool) -> Void = { _ in }

    var body: some View {
        let amount = value == 0 && stereo ? "Mono" : value.formatted(.percent.precision(.fractionLength(0)))
        HStack {
            Slider(value: $value, in: 0...maximum) { editing in
                // Keep keyboard adjustments independent of the drag detent.
                if !editing && maximum > 1 && abs(value - 1) < 0.025 && NSApp.currentEvent?.type != .keyDown {
                    value = 1
                }
                onEditing(editing)
            }
            .labelsHidden()
            .overlay {
                if maximum > 1 {
                    GeometryReader { proxy in
                        // The knob travels between its own radius and the opposite inset.
                        let inset = proxy.size.height / 2
                        Capsule().fill(.secondary).frame(width: 2, height: 4)
                            .position(x: inset + (proxy.size.width - 2 * inset) / maximum,
                                      y: proxy.size.height + 6)
                    }.allowsHitTesting(false).accessibilityHidden(true)
                }
            }
            .accessibilityLabel(label).accessibilityValue(amount)
            .help(stereo ? "Set to 0% for mono." : maximum > 1 ? "Release near the mark to set the volume to 100%." : label)
            Text(amount).monospacedDigit().frame(width: compact ? 45 : 96, alignment: .trailing)
        }
    }
}

struct Level: View {
    let label: String
    @Binding var value: Double
    var maximum = 1.0
    var stereo = false
    var onEditing: (Bool) -> Void = { _ in }
    var body: some View {
        HStack {
            Text(label).frame(width: 146, alignment: .leading)
            GainSlider(label: label, value: $value, maximum: maximum, stereo: stereo, onEditing: onEditing)
        }
    }
}

private struct PitchSlider: View {
    @Binding var value: Double
    var onEditing: (Bool) -> Void = { _ in }
    var body: some View {
        HStack {
            Text("Pitch").frame(width: 146, alignment: .leading)
            Slider(value: $value, in: -12...12, onEditingChanged: onEditing)
                .labelsHidden().accessibilityLabel("Pitch in semitones")
            Text("\(Int(value))" + (abs(value) == 1 ? " semitone" : " semitones"))
                .monospacedDigit().frame(width: 96, alignment: .trailing)
        }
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
            Text("Key volume").frame(width: 146, alignment: .leading)
            GainSlider(label: "Key volume", value: Binding(get: { initial.volume ?? 1 },
                set: { initial.volume = $0; if !dragging { save() } }), maximum: 2, onEditing: edited)
        }
        PitchSlider(value: Binding(get: { initial.tone ?? 0 },
            set: { initial.tone = $0.rounded(); if !dragging { save() } }), onEditing: edited)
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

private struct PackControls: View {
    @ObservedObject var model: Model
    let mouse: Bool
    @Binding var removal: Choice?

    private var imported: Choice? {
        if mouse { return model.mice.first { $0.id == model.mouseID && $0.id.hasPrefix("Mouse-") } }
        return model.keyboards.first { $0.id == model.prefs.voice }
    }

    private var importActions: some View {
        let kind = mouse ? "mouse" : "keyboard"
        return HStack(spacing: 12) {
            Button("Import…") { model.importPack(mouse: mouse) }
                .help(mouse ? "Import a Mechvibes or Thock mouse ZIP" : "Import a Clackety keyboard, Mechvibes or Thock ZIP")
            ExternalLink("Browse Mechvibes", "https://mechvibes.com/sound-packs?type=" + kind)
        }
    }

    private var packActions: some View {
        HStack(spacing: 12) {
            if !mouse {
                Button("Customize Keys…") { model.beginKeyEditing() }
                    .disabled(model.keyboard == nil)
                Button("Export…") { model.exportKeyboard() }
            }
            if let pack = imported {
                Button("Remove…", role: .destructive) { removal = pack }
            }
        }
    }

    var body: some View {
        Section {
            PackPicker(model: model, mouse: mouse)
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 12) {
                    importActions.fixedSize()
                    Spacer(minLength: 0)
                    packActions.fixedSize()
                }
                VStack(alignment: .leading, spacing: 8) {
                    importActions
                    packActions
                }
            }
            .disabled(model.pendingVoice != nil || model.pendingMouse != nil || model.editingKeys)
            if !mouse && model.savedEditCount > 0 {
                Text(model.savedEditCount == 1 ? "1 key changed" : "\(model.savedEditCount) keys changed")
                    .font(.callout).foregroundStyle(.secondary)
            }
        }
    }
}

private struct KeyboardSettings: View {
    @ObservedObject var model: Model
    var body: some View {
        Section {
            Level(label: "Volume", value: $model.prefs.keyboardVolume, maximum: 1.5)
            Level(label: "Key release volume", value: $model.prefs.release, maximum: 1.5)
            PitchSlider(value: Binding(get: { model.prefs.tone }, set: { model.prefs.tone = $0.rounded() }))
            HStack {
                Text("Pitch variation").frame(width: 146, alignment: .leading)
                Slider(value: Binding(get: { model.prefs.pitch },
                    set: { model.prefs.pitch = ($0 * 100).rounded() / 100 }), in: 0...0.1)
                    .labelsHidden().accessibilityLabel("Pitch variation")
                Text(model.prefs.pitch, format: .percent.precision(.fractionLength(0)))
                    .monospacedDigit().frame(width: 96, alignment: .trailing)
            }
        }
        Section {
            Toggle("Play modifier keys", isOn: $model.prefs.modifiers)
        }
        Section {
            HStack {
                Text("Extra sound on Return").frame(width: 146, alignment: .leading)
                PackMenu(label: "Extra sound on Return", builtIn: [Choice(id: "", name: "Off")] +
                    ReturnSound.allCases.map { Choice(id: $0.rawValue, name: $0.name) },
                    imported: [], selection: Binding(
                        get: { model.prefs.ding ? model.prefs.returnSound.rawValue : "" },
                        set: { model.selectReturnSound(ReturnSound(rawValue: $0)) }
                    )).frame(maxWidth: .infinity)
                Button { model.preview(key: "Enter") } label: { Image(systemName: "play.fill") }
                    .accessibilityLabel("Preview Return").help("Preview Return")
                    .disabled(model.pendingVoice != nil || model.missingOutput || model.isMuted("Enter"))
            }
            if model.prefs.ding {
                Level(label: "Extra sound volume", value: $model.prefs.returnVolume, maximum: 2) { editing in
                    if !editing { model.auditionEdit("Enter") }
                }
                Toggle("Only on Shift-Return", isOn: $model.prefs.shiftReturnOnly)
                    .help("Pressing Return without Shift still plays the regular key sound.")
            }
        }
    }
}

private struct KeyEditorSheet: View {
    @ObservedObject var model: Model
    @State private var code: String

    init(model: Model) {
        self.model = model
        _code = State(initialValue: model.edits.keys.sorted().first ?? "Space")
    }

    private func keyItems(_ keys: [String]) -> some View {
        ForEach(keys, id: \.self) { key in
            Button(keyLabel(key)) {
                code = key
                model.auditionEdit(key)
            }
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                VStack(alignment: .leading, spacing: 3) {
                    Text(model.available.first { $0.id == model.prefs.voice }?.name ?? "Customize keyboard")
                        .font(.title3).fontWeight(.semibold).lineLimit(1)
                    Text("Click a key to edit it. Return saves changes and Esc cancels.").foregroundStyle(.secondary)
                }
                Spacer()
                Menu("All Keys") {
                    if !model.edits.isEmpty {
                        Menu("Changed Keys") {
                            keyItems(selectableKeys.filter { model.edits[$0] != nil })
                        }
                        Divider()
                    }
                    ForEach(KeyGroup.allCases, id: \.self) { group in
                        if let keys = KeyGroup.keys[group] {
                            Menu(group.rawValue) { keyItems(keys) }
                        }
                    }
                }.fixedSize().tint(.gray)
            }
            .disabled(model.loadingKey)
            .padding(.bottom, 12)
            KeyGrid(model: model, selection: $code)
                .disabled(model.loadingKey)
            Form {
                Section {
                    HStack {
                        Text(keyLabel(code)).font(.headline).fixedSize()
                        Button { model.preview(key: code) } label: { Image(systemName: "play.fill") }
                            .disabled(model.isMuted(code) || model.missingOutput)
                            .accessibilityLabel("Preview " + keyLabel(code))
                        Spacer()
                        if model.edits[code] != nil {
                            Button("Reset Key") { model.setKey(code, edit: nil) }.fixedSize().accessibilityLabel("Reset " + keyLabel(code))
                        }
                        Text("Mute").fixedSize()
                        Toggle("Mute " + keyLabel(code), isOn: Binding(get: { model.isMuted(code) },
                            set: { _ in model.toggleMute(code) })).labelsHidden().toggleStyle(.switch).fixedSize()
                    }
                    KeyEdit(model: model, code: code, initial: model.keySettings(code))
                        .disabled(model.isMuted(code)).id(model.prefs.voice + "/" + code)
                }
            }
            .formStyle(.grouped).scrollContentBackground(.hidden)
            .padding(.horizontal, -20).frame(height: 202)
            .disabled(model.loadingKey)
            HStack {
                if model.loadingKey {
                    ProgressView().controlSize(.small).accessibilityLabel("Loading key sound")
                } else if !model.keyIssue.isEmpty {
                    Label(model.keyIssue, systemImage: "exclamationmark.triangle")
                } else if model.missingOutput {
                    Text("Output disconnected").foregroundStyle(.secondary)
                }
                if !model.loadingKey, let last = model.history.last {
                    Button("Undo") { code = last.code; model.undoKey() }
                        .keyboardShortcut("z").help("Undo change to " + keyLabel(last.code))
                }
                Spacer()
                Button("Cancel") { model.finishKeyEditing(save: false) }
                    .keyboardShortcut(.cancelAction)
                Button("Done") { model.finishKeyEditing(save: true) }
                    .keyboardShortcut(.defaultAction).disabled(model.loadingKey)
            }
        }
        .padding(20).frame(width: 596).tint(.clackety)
    }
}
