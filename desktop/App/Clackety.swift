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
    private func installMenus() {
        let main = NSMenu()
        let app = NSMenu()
        main.addItem(withTitle: "", action: nil, keyEquivalent: "").submenu = app
        app.addItem(withTitle: "Settings…", action: #selector(openSettings), keyEquivalent: ",").target = self
        app.addItem(withTitle: "Quit Clackety", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let window = NSMenu(title: "Window")
        main.addItem(withTitle: "", action: nil, keyEquivalent: "").submenu = window
        window.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        NSApp.mainMenu = main
    }
    private var openedDocument = false
    private var iconState: AnyCancellable?
    private lazy var settingsWindow: NSWindow = {
        let window = NSWindow(contentViewController: settingsController(model))
        window.styleMask = [.titled, .closable]
        window.toolbarStyle = .preference
        window.isReleasedWhenClosed = false
        window.center()
        return window
    }()

    @objc private func openSettings() {
        controls.orderOut(nil)
        model.refreshDevices()
        NSApp.activate(ignoringOtherApps: true)
        settingsWindow.makeKeyAndOrderFront(nil)
    }

    private let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    private let controls = ControlsPanel(contentRect: .zero, styleMask: .borderless,
                                         backing: .buffered, defer: false)

    func applicationDidFinishLaunching(_ notification: Notification) {
        installMenus()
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
            let model = self.model
            func refreshStatus() {
                let status = "Clackety · " + model.status
                button.toolTip = status
                button.setAccessibilityLabel(status)
                button.alphaValue = model.audible ? 1 : 0.55
            }
            refreshStatus()
            iconState = model.objectWillChange.receive(on: DispatchQueue.main).sink { refreshStatus() }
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
        if model.editingKeys {
            let alert = NSAlert()
            alert.messageText = "Finish editing keys first"
            alert.informativeText = "Click Done or Cancel, then open the keyboard file again."
            alert.runModal()
            return true
        }
        (settingsWindow.contentViewController as? NSTabViewController)?.selectedTabViewItemIndex = 0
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
        if model.editingKeys { openSettings(); return }
        model.refreshDevices()
        NSApp.activate(ignoringOtherApps: true)
        positionControls()
        controls.makeKeyAndOrderFront(nil)
        DispatchQueue.main.async { [weak self] in self?.positionControls() }
    }
}

struct Wordmark: View {
    var title = "Clackety"
    var size: CGFloat = 29
    private static let descriptor: CTFontDescriptor? = {
        guard let url = Bundle.main.url(forResource: "InstrumentSerif", withExtension: "woff2"),
              let descriptors = CTFontManagerCreateFontDescriptorsFromURL(url as CFURL) as? [CTFontDescriptor] else { return nil }
        return descriptors.first
    }()

    var body: some View {
        let face = Self.descriptor.map { Font(CTFontCreateWithFontDescriptor($0, size, nil)) }
        Text(title).font(face ?? .headline).tracking(-size * 0.028).fixedSize()
    }
}

struct Panel: View {
    @ObservedObject var model: Model
    let toggleSound: (Bool) -> Void
    let openSettings: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 11) {
            HStack(spacing: 8) {
                Wordmark().frame(maxWidth: .infinity, alignment: .leading)
                if !model.waitingForAccess {
                    PauseMenu(model: model).fixedSize()
                    Toggle("Enable Clackety", isOn: Binding(get: { model.monitoring }, set: toggleSound))
                        .labelsHidden().toggleStyle(.switch).tint(model.sleeping ? .secondary : .clackety)
                        .help("Play sounds across macOS")
                }
            }
            if model.waitingForAccess {
                Text("Turn on Clackety in Input Monitoring to hear typing sounds in other apps.")
                    .fixedSize(horizontal: false, vertical: true)
                Text("Clackety never saves what you type.").font(.callout).foregroundStyle(.secondary)
                HStack {
                    Button("Not now") { model.disable() }.buttonStyle(.plain)
                    Spacer()
                    Button("Open System Settings") {
                        NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent")!)
                    }.buttonStyle(.borderedProminent).tint(.clackety).foregroundStyle(.black)
                }
            }
            if let message = model.pauseReason {
                Text(message).font(.callout).foregroundStyle(.secondary)
                if model.missingOutput {
                    Button("Use System Default") { model.selectDevice("") }
                }
            }
            if !model.error.isEmpty {
                Label(model.error, systemImage: "exclamationmark.triangle").fixedSize(horizontal: false, vertical: true)
            }
            Divider()
            HStack {
                Image(systemName: "speaker.wave.2").frame(width: 22).accessibilityHidden(true)
                GainSlider(label: "Master volume", value: $model.prefs.volume, maximum: 2, compact: true)
            }
            PackPicker(model: model, mouse: false, compact: true)
            PackPicker(model: model, mouse: true, compact: true)
            Divider()
            HStack {
                Button(action: openSettings) { Label("Settings…", systemImage: "gearshape") }
                Spacer()
                Button("Quit Clackety") { NSApp.terminate(nil) }.foregroundStyle(.secondary)
            }.buttonStyle(.plain)
        }
        .padding(.horizontal, 15).padding(.vertical, 12).frame(width: 326).tint(.clackety)
    }
}

// SwiftUI's bordered Menu renders as a pop-up field on macOS. Pause runs
// commands, so use a push button with a standard menu anchored below it.
private struct PauseMenu: NSViewRepresentable {
    @ObservedObject var model: Model

    final class PauseButton: NSButton {
        weak var model: Model?

        @objc func showDurations() {
            guard let model else { return }
            let menu = NSMenu()
            func add(_ title: String, minutes: Int) {
                let item = menu.addItem(withTitle: title, action: #selector(choose(_:)), keyEquivalent: "")
                item.target = self
                item.tag = minutes
            }
            if model.sleeping {
                add("Resume", minutes: 0)
                menu.addItem(.separator())
            }
            for minutes in [5, 15, 30, 60] {
                add(minutes == 60 ? "For 1 Hour" : "For \(minutes) Minutes", minutes: minutes)
            }
            let origin = NSPoint(x: bounds.minX, y: isFlipped ? bounds.maxY : bounds.minY)
            menu.popUp(positioning: nil, at: origin, in: self)
        }

        @objc func choose(_ item: NSMenuItem) {
            model?.sleep(item.tag)
        }
    }

    func makeNSView(context: Context) -> PauseButton {
        let button = PauseButton(frame: .zero)
        button.setButtonType(.momentaryPushIn)
        button.bezelStyle = .rounded
        button.font = .systemFont(ofSize: 12)
        button.image = NSImage(systemSymbolName: "chevron.down", accessibilityDescription: nil)?
            .withSymbolConfiguration(.init(pointSize: 10, weight: .medium))
        button.imagePosition = .imageTrailing
        button.imageHugsTitle = true
        button.target = button
        button.action = #selector(PauseButton.showDurations)
        button.setAccessibilityHelp("Choose a pause duration or resume sounds.")
        return button
    }

    func updateNSView(_ button: PauseButton, context: Context) {
        button.model = model
        button.isEnabled = model.monitoring || model.sleeping
        button.title = model.manualPause ?? "Pause"
        button.bezelColor = model.sleeping ? NSColor(Color.clackety) : nil
    }
}

struct PackPicker: View {
    @ObservedObject var model: Model
    let mouse: Bool
    var compact = false

    var body: some View {
        let kind = mouse ? "mouse sound" : "keyboard"
        let imported = mouse ? model.mice.filter { $0.id.hasPrefix("Mouse-") } : model.keyboards
        HStack(spacing: compact ? 5 : 8) {
            if compact {
                Image(systemName: mouse ? "computermouse" : "keyboard")
                    .frame(width: 22).accessibilityHidden(true)
            } else {
                ControlGroup {
                    Button { model.cycle(-1, mouse: mouse, autoplay: true) } label: { Image(systemName: "chevron.left") }
                        .accessibilityLabel("Previous " + kind).help("Previous " + kind)
                    Button { model.cycle(1, mouse: mouse, autoplay: true) } label: { Image(systemName: "chevron.right") }
                        .accessibilityLabel("Next " + kind).help("Next " + kind)
                }.frame(width: 64)
            }
            PackMenu(label: mouse ? "Mouse sound" : "Keyboard", builtIn: mouse ? Packs.mice : model.choices,
                     imported: imported, selection: Binding(
                        get: { model.selectedPack(mouse: mouse) },
                        set: { model.choose($0, mouse: mouse, autoplay: !compact) }
                     ))
                .frame(maxWidth: .infinity)
            Button { model.preview(mouse: mouse) } label: { Image(systemName: "play.fill") }
                .accessibilityLabel("Preview " + kind).help("Preview " + kind)
                .disabled((mouse ? model.pendingMouse : model.pendingVoice) != nil || model.missingOutput)
            if compact && mouse {
                Toggle("Mouse clicks", isOn: $model.prefs.mouse)
                    .labelsHidden().toggleStyle(.switch).controlSize(.small)
                    .fixedSize().help("Play mouse clicks")
            }
        }.disabled(model.editingKeys || model.importing)
    }
}

// Grouped SwiftUI forms shrink the picker to its title. Use an AppKit pop-up
// so the entire field opens the menu, including the space after a short name.
struct PackMenu: NSViewRepresentable {
    let label: String
    let builtIn: [Choice]
    let imported: [Choice]
    @Binding var selection: String

    final class Button: NSPopUpButton {
        var selection: Binding<String>?
        var imported: [Choice]?
        @objc func choose() {
            if let id = selectedItem?.representedObject as? String { selection?.wrappedValue = id }
        }
    }

    func makeNSView(context: Context) -> Button {
        let button = Button(frame: .zero, pullsDown: false)
        button.contentTintColor = .labelColor
        button.setContentHuggingPriority(.defaultLow, for: .horizontal)
        button.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        button.cell?.lineBreakMode = .byTruncatingTail
        button.setAccessibilityLabel(label)
        button.target = button
        button.action = #selector(Button.choose)
        return button
    }

    func updateNSView(_ button: Button, context: Context) {
        button.isEnabled = context.environment.isEnabled
        button.selection = $selection
        if button.imported != imported {
            button.imported = imported
            let menu = NSMenu()
            func add(_ pack: Choice) {
                let item = menu.addItem(withTitle: pack.name, action: nil, keyEquivalent: "")
                item.representedObject = pack.id
            }
            builtIn.forEach(add)
            if !imported.isEmpty {
                menu.addItem(.separator())
                menu.addItem(.sectionHeader(title: "Imported"))
                imported.forEach(add)
            }
            button.menu = menu
        }
        if button.selectedItem?.representedObject as? String != selection {
            button.selectItem(at: button.indexOfItem(withRepresentedObject: selection))
        }
    }
}
