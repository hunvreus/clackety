import Combine
import SwiftUI

extension Color {
    static let clackety = Color(red: 0.960784, green: 0.341176, blue: 0.078431)
}

private final class ControlsPanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override func cancelOperation(_ sender: Any?) { orderOut(nil) }
}

@main
@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate {
    static func main() {
        if CommandLine.arguments.contains("--test") {
            do { try verify(); exit(0) }
            catch { print("Verification failed", error); exit(1) }
        }
        let app = NSApplication.shared
        let delegate = AppDelegate()
        app.delegate = delegate
        withExtendedLifetime(delegate) { app.run() }
    }

    private let model = Model()
    private var openedDocument = false
    private var iconState: AnyCancellable?
    private lazy var settingsWindow: NSWindow = {
        let window = NSWindow(contentViewController: settingsController(model))
        window.title = "Clackety Settings"
        window.styleMask = [.titled, .closable, .miniaturizable]
        window.toolbarStyle = .preference
        window.isReleasedWhenClosed = false
        window.center()
        return window
    }()

    private func openSettings() {
        controls.orderOut(nil)
        model.refreshDevices()
        NSApp.activate(ignoringOtherApps: true)
        settingsWindow.makeKeyAndOrderFront(nil)
    }

    private let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    private let controls = ControlsPanel(contentRect: .zero, styleMask: .borderless,
                                         backing: .buffered, defer: false)

    func applicationDidFinishLaunching(_ notification: Notification) {
        #if CLACKETY_DEVELOPMENT
        UserDefaults.standard.register(defaults: ["NSStatusItem Preferred Position ClacketyLocal": 260])
        item.autosaveName = "ClacketyLocal"
        #else
        item.autosaveName = "Clackety"
        #endif
        if let button = item.button {
            let icon = NSImage(named: "MenuReturn")
            icon?.isTemplate = true
            button.image = icon
            iconState = Publishers.CombineLatest4(model.$monitoring, model.$sleeping, model.$busy, model.$media)
                .map { $0 && !$1 && !$2 && !$3 }
                .combineLatest(model.$secureInput) { active, secure in active && !secure }
                .removeDuplicates()
                .sink { [weak button] active in button?.alphaValue = active ? 1 : 0.55 }
            button.toolTip = "Clackety"
            button.setAccessibilityLabel("Clackety")
            button.target = self
            button.action = #selector(toggleControls)
            button.sendAction(on: .leftMouseDown)
        }

        let host = NSHostingController(rootView: Panel(model: model, toggleSound: { [weak self] enabled in
            guard let self else { return }
            if enabled { self.model.enable() } else { self.model.disable() }
        }, openSettings: { [weak self] in self?.openSettings() })
            .fixedSize()
            .onGeometryChange(for: CGSize.self, of: { $0.size }) { [weak self] size in
                DispatchQueue.main.async {
                    guard let self else { return }
                    let rounded = NSSize(width: ceil(size.width), height: ceil(size.height))
                    if self.controls.frame.size != rounded { self.controls.setContentSize(rounded) }
                }
            }
            .background(.regularMaterial)
            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous)))
        host.sizingOptions = []
        controls.title = "Clackety"
        controls.isOpaque = false
        controls.backgroundColor = .clear
        controls.hasShadow = true
        controls.level = .popUpMenu
        controls.isReleasedWhenClosed = false
        controls.hidesOnDeactivate = false
        controls.collectionBehavior = [.moveToActiveSpace, .fullScreenAuxiliary]
        controls.contentViewController = host
        controls.setContentSize(NSSize(width: 326, height: 280))
        controls.delegate = self
        // AppKit places the status button after the launch callback returns.
        if let anchor = item.button?.window {
            NotificationCenter.default.addObserver(self, selector: #selector(anchorMoved),
                name: NSWindow.didMoveNotification, object: anchor)
        }
        let event = NSAppleEventManager.shared().currentAppleEvent
        if !openedDocument && event?.paramDescriptor(forKeyword: keyAEPropData)?.enumCodeValue != keyAELaunchedAsLogInItem {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
                if !self.openedDocument { self.showControls() }
            }
        }
    }

    func application(_ sender: NSApplication, openFile filename: String) -> Bool {
        let url = URL(fileURLWithPath: filename)
        guard url.pathExtension.lowercased() == "clackety" else { return false }
        openedDocument = true
        openSettings()
        (settingsWindow.contentViewController as? NSTabViewController)?.selectedTabViewItemIndex = 1
        let confirm = NSAlert()
        confirm.messageText = "Import this keyboard?"
        confirm.informativeText = url.lastPathComponent + " will be added to your keyboards and selected. Your current keyboard will be kept."
        confirm.addButton(withTitle: "Import")
        confirm.addButton(withTitle: "Cancel")
        if confirm.runModal() == .alertFirstButtonReturn { model.importFile(url) }
        return true
    }

    func applicationWillTerminate(_ notification: Notification) {
        model.savePreferences()
    }

    @objc private func toggleControls() {
        if controls.isVisible { controls.orderOut(nil) }
        else { showControls() }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        showControls()
        return false
    }

    func applicationDidResignActive(_ notification: Notification) {
        controls.orderOut(nil)
    }

    @objc private func anchorMoved(_ notification: Notification) {
        if controls.isVisible { positionControls() }
    }

    func windowDidResize(_ notification: Notification) {
        if controls.isVisible { positionControls() }
    }

    private func positionControls() {
        let anchor = item.button?.window
        guard let screen = anchor?.screen ?? NSScreen.main else { return }
        let area = screen.visibleFrame
        let half = controls.frame.width / 2
        // macOS can put a crowded status item behind the camera housing.
        // Reopening still shows the same panel inside the usable screen area.
        let center = anchor?.isVisible == true ? (anchor?.frame.midX ?? area.midX) : area.midX
        let x = max(area.minX + 6, min(center - half, area.maxX - 2 * half - 6))
        controls.setFrameTopLeftPoint(NSPoint(x: x, y: area.maxY - 5))
    }

    private func showControls() {
        model.refreshDevices()
        NSApp.activate(ignoringOtherApps: true)
        positionControls()
        controls.makeKeyAndOrderFront(nil)
        DispatchQueue.main.async { [weak self] in self?.positionControls() }
    }
}

struct Level: View {
    let label: String
    @Binding var value: Double
    var max = 1.0
    var body: some View {
        HStack {
            Text(label).frame(width: 155, alignment: .leading)
            Slider(value: $value, in: 0...max).labelsHidden().accessibilityLabel(label)
            Text(value, format: .percent.precision(.fractionLength(0)))
                .monospacedDigit().foregroundStyle(.secondary).frame(width: 46, alignment: .trailing)
        }
    }
}

func semitones(_ value: Double) -> String {
    let amount = Int(value)
    return String(amount) + (abs(amount) == 1 ? " semitone" : " semitones")
}

struct TonePad: View {
    @Binding var tone: Double
    @Binding var pitch: Double
    var body: some View {
        VStack(spacing: 6) {
            HStack {
                Text("Pitch shift").fontWeight(.medium)
                Spacer()
                Text("\(semitones(tone))   ·   ±\(Int((pitch * 100).rounded()))% variation")
                    .monospacedDigit().foregroundStyle(.secondary)
                Button { tone = 0; pitch = 0.01 } label: { Image(systemName: "arrow.counterclockwise") }
                    .buttonStyle(.plain).help("Reset pitch and variation")
            }
            GeometryReader { geo in
                let w = geo.size.width - 20, h = geo.size.height - 20
                ZStack(alignment: .topLeading) {
                    RoundedRectangle(cornerRadius: 9).fill(.quaternary.opacity(0.55))
                    Canvas { ctx, _ in
                        for col in 0...24 {
                            for row in 0...10 {
                                let x = w * CGFloat(col) / 24 + 9
                                let y = h * CGFloat(row) / 10 + 9
                                ctx.fill(Path(ellipseIn: CGRect(x: x, y: y, width: 2, height: 2)),
                                         with: .color(.secondary.opacity(col == 12 ? 0.9 : 0.35)))
                            }
                        }
                    }
                    Circle().fill(Color.clackety).frame(width: 13, height: 13)
                        .overlay(Circle().stroke(.white, lineWidth: 1.5)).shadow(radius: 1)
                        .position(x: 10 + CGFloat(tone + 12) * w / 24, y: 10 + CGFloat(1 - pitch * 10) * h)
                }
                .contentShape(Rectangle())
                .gesture(DragGesture(minimumDistance: 0).onChanged { drag in
                    tone = min(12, max(-12, (Double((drag.location.x - 10) / w) * 24 - 12).rounded()))
                    pitch = min(10, max(0, ((1 - Double((drag.location.y - 10) / h)) * 10).rounded())) / 100
                })
                .accessibilityRepresentation {
                    Slider(value: $tone, in: -12...12, step: 1) { Text("Pitch shift") }
                    Slider(value: $pitch, in: 0...0.1, step: 0.01) { Text("Pitch variation") }
                }
            }.frame(height: 100)
            HStack { Text("Lower pitch"); Spacer(); Text("↑ More variation"); Spacer(); Text("Higher pitch") }
                .font(.caption).foregroundStyle(.secondary)
        }
    }
}

struct Panel: View {
    @ObservedObject var model: Model
    let toggleSound: (Bool) -> Void
    let openSettings: () -> Void
    var body: some View {
        Group {
            if model.waitingForAccess {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Enable typing sounds").font(.headline)
                    Text("Clackety needs Input Monitoring to play sounds as you type across apps. Your keystrokes are never recorded.")
                        .fixedSize(horizontal: false, vertical: true)
                    HStack {
                        Spacer()
                        Button("Not now") { model.disable() }
                        Button("Open System Settings") {
                            NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent")!)
                        }.buttonStyle(.borderedProminent)
                    }.padding(.top, 4)
                }
            } else {
                controls
            }
        }
        .padding(14).frame(width: 326).tint(Color.clackety)
    }

    private var controls: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("Clackety").font(.headline)
                Spacer()
                if model.sleeping {
                    Button("Wake") { model.sleep(0) }
                } else if model.monitoring {
                    Menu {
                        ForEach([5, 15, 30, 60], id: \.self) { minutes in
                            Button(minutes == 60 ? "Sleep for 1 hour" : "Sleep for \(minutes) minutes") { model.sleep(minutes) }
                        }
                    } label: { Image(systemName: "moon") }.fixedSize().help("Sleep temporarily")
                }
                Toggle("Enable Clackety", isOn: Binding(get: { model.monitoring }, set: toggleSound))
                    .labelsHidden().toggleStyle(.switch).help("Play sounds across macOS")
            }
            if let message = model.pauseReason {
                Text(message).font(.callout).foregroundStyle(.secondary)
            }
            if !model.error.isEmpty {
                Text(model.error).foregroundStyle(Color.clackety).fixedSize(horizontal: false, vertical: true)
            }
            Divider()
            HStack {
                Image(systemName: "speaker.wave.2").frame(width: 22)
                Slider(value: $model.prefs.volume, in: 0...2).accessibilityLabel("Volume")
                Text(model.prefs.volume, format: .percent.precision(.fractionLength(0)))
                    .monospacedDigit().foregroundStyle(.secondary).frame(width: 44, alignment: .trailing)
            }
            KeyboardPicker(model: model, showArrows: false)
            MousePicker(model: model)
            Divider()
            HStack {
                Button(action: openSettings) { Label("Settings…", systemImage: "gearshape") }
                    .keyboardShortcut(",")
                Spacer()
                Button("Quit Clackety") { NSApp.terminate(nil) }.keyboardShortcut("q")
            }.buttonStyle(.plain).foregroundStyle(.secondary)
        }
    }
}

struct KeyboardPicker: View {
    @ObservedObject var model: Model
    var showArrows = true
    var body: some View {
        HStack(spacing: 5) {
            if !showArrows { Image(systemName: "keyboard").frame(width: 22) }
            if showArrows {
                Button { model.cycle(-1) } label: { Image(systemName: "chevron.left") }.help("Previous keyboard")
            }
            Picker("Keyboard", selection: Binding(get: { model.pendingVoice ?? model.prefs.voice }, set: model.choose)) {
                ForEach(model.available) { item in Text(item.name).tag(item.id) }
            }.labelsHidden().lineLimit(1).frame(maxWidth: .infinity)
            if showArrows {
                Button { model.cycle(1) } label: { Image(systemName: "chevron.right") }.help("Next keyboard")
            }
            Button { model.preview() } label: { Image(systemName: "play.fill") }
                .buttonStyle(.borderedProminent).accessibilityLabel("Preview keyboard").help("Preview keyboard")
                .disabled(model.pendingVoice != nil)
        }.disabled(model.loadingKey || model.importing)
    }
}


struct MousePicker: View {
    @ObservedObject var model: Model
    var body: some View {
        HStack(spacing: 5) {
            Image(systemName: "computermouse").frame(width: 22)
            Picker("Mouse clicks", selection: Binding(get: { model.prefs.mouse ? model.mouseID : "" }, set: model.chooseMouse)) {
                Text("Mouse sounds off").tag("")
                Divider()
                ForEach(model.mice) { item in Text(item.name).tag(item.id) }
            }.labelsHidden().lineLimit(1).frame(maxWidth: .infinity)
            Button { model.preview(mouse: true) } label: { Image(systemName: "play.fill") }
                .buttonStyle(.borderedProminent).accessibilityLabel("Preview mouse clicks").help("Preview " + (model.mice.first { $0.id == model.mouseID }?.name ?? "mouse clicks"))
        }
    }
}
