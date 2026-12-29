import SwiftUI
import Combine
import CoreAudio
import Carbon

// A saved preference is only an intention. Only a user action can request
// macOS access, and a successful permission check still needs a working tap.
struct InputAuthorization {
    let granted: () -> Bool
    let request: () -> Bool
    private(set) var requested: Bool

    init(requested: Bool, granted: @escaping () -> Bool, request: @escaping () -> Bool) {
        self.requested = requested
        self.granted = granted
        self.request = request
    }

    mutating func canStart(userInitiated: Bool) -> Bool {
        if granted() { return true }
        guard userInitiated && !requested else { return false }
        requested = true
        return request()
    }
}

struct Preferences: Codable {
    var voice = "novelkeys-cream"
    var volume = 0.55, width = 0.6, tone = 0.0, pitch = 0.01
    var keyboardVolume = 1.0, mouseVolume = 1.0, release = 0.75
    var mouseSound: String?
    var mouseRelease: Double?
    var returnSound = ReturnSound.typewriter
    var returnVolume = 0.75
    var shiftReturnOnly = false
    var mouse = false, ding = false, modifiers = true, soften = false
    var muteMic = false, muteMedia = false, shortcuts = false, enabled = false
    var bindings = Shortcut.defaults
    var until = Date.distantPast
    var output = ""

    mutating func sanitize() {
        func bound(_ value: Double, _ low: Double, _ high: Double) -> Double {
            value.isFinite ? min(high, max(low, value)) : 0
        }
        volume = bound(volume, 0, 2)
        width = bound(width, 0, 1)
        tone = bound(tone, -12, 12)
        pitch = bound(pitch, 0, 0.1)
        keyboardVolume = bound(keyboardVolume, 0, 1.5)
        mouseVolume = bound(mouseVolume, 0, 1.5)
        release = bound(release, 0, 1.5)
        returnVolume = bound(returnVolume, 0, 2)
        mouseRelease = mouseRelease.map { bound($0, 0, 1.5) }
    }
}

// Old builds can omit fields. A missing or corrupt setting should only reset
// that setting, including when a newer version adds a non-optional property.
extension Preferences {
    init(from decoder: Decoder) throws {
        self.init()
        let data = try decoder.container(keyedBy: CodingKeys.self)
        func saved<T: Decodable>(_ key: CodingKeys, _ fallback: T) -> T {
            (try? data.decode(T.self, forKey: key)) ?? fallback
        }
        voice = saved(.voice, voice)
        volume = saved(.volume, volume)
        width = saved(.width, width)
        tone = saved(.tone, tone)
        pitch = saved(.pitch, pitch)
        keyboardVolume = saved(.keyboardVolume, keyboardVolume)
        mouseVolume = saved(.mouseVolume, mouseVolume)
        release = saved(.release, release)
        mouseSound = saved(.mouseSound, mouseSound)
        mouseRelease = saved(.mouseRelease, mouseRelease)
        mouse = saved(.mouse, mouse)
        ding = saved(.ding, ding)
        returnSound = saved(.returnSound, returnSound)
        returnVolume = saved(.returnVolume, returnVolume)
        shiftReturnOnly = saved(.shiftReturnOnly, shiftReturnOnly)
        modifiers = saved(.modifiers, modifiers)
        soften = saved(.soften, soften)
        muteMic = saved(.muteMic, muteMic)
        muteMedia = saved(.muteMedia, muteMedia)
        shortcuts = saved(.shortcuts, shortcuts)
        enabled = saved(.enabled, enabled)
        bindings = saved(.bindings, bindings).filter { ShortcutAction(rawValue: $0.key) != nil && $0.value.valid }
        until = saved(.until, until)
        output = saved(.output, output)
    }
}

final class Model: ObservableObject {
    let choices: [Choice]
    private let input = Playback()
    private var hotKeys: HotKeys?
    @Published private(set) var shortcutConflicts = Set<Int>()
    private let defaults: UserDefaults
    private var authorization: InputAuthorization
    @Published private(set) var waitingForAccess = false
    @Published private var output: Output? { didSet { updatePlayback() } }
    @Published private(set) var keyboard: Keyboard? { didSet { updatePlayback() } }
    private var clicks: Bank? { didSet { updatePlayback() } }
    private var catalog: Catalog { Catalog(choices: choices, keyboards: keyboards, mice: mice) }
    private let keyboardLoader = PackLoader(), mouseLoader = PackLoader()
    @Published private(set) var pendingVoice: String?
    @Published private(set) var pendingMouse: String?
    @Published private(set) var loadingKey = false
    @Published private(set) var importing = false
    private var saveWork: DispatchWorkItem?
    private var wakeObserver: NSObjectProtocol?
    private var activationObserver: NSObjectProtocol?
    private var timer: Timer?
    private var previewID = 0
    private var retryAt = Date.distantPast
    private var inputFailures = 0
    private var inputRetryAt = Date.distantPast
    private var deviceObserver: DeviceObserver?
    private let activityQueue = DispatchQueue(label: "dev.clackety.audio.activity", qos: .utility)
    private var activityPending = false
    private var previewUntil = Date.distantPast
    @Published var keyboards = Packs.list(mouse: false)
    @Published var mice = Packs.mice + Packs.list(mouse: true)
    var mouseID: String { prefs.mouseSound ?? "orochi" }
    @Published var devices = Device.outputs()
    @Published var monitoring = false
    @Published private(set) var secureInput = false
    @Published var busy = false
    @Published var media = false
    @Published var sleeping = false
    @Published var error = ""
    @Published var prefs: Preferences {
        didSet {
            updatePlayback()
            saveWork?.cancel()
            let work = DispatchWorkItem { [weak self] in self?.savePreferences() }
            saveWork = work
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.2, execute: work)
            if oldValue.shortcuts != prefs.shortcuts || oldValue.bindings != prefs.bindings { configureShortcuts() }
        }
    }
    var missingOutput: Bool { !prefs.output.isEmpty && deviceID == 0 }
    var live: Bool { monitoring && !sleeping && !busy && !media && !missingOutput }
    var audible: Bool { live && !secureInput && output != nil && prefs.volume > 0 }
    var status: String {
        if waitingForAccess { return "Input Monitoring required" }
        if let reason = pauseReason ?? manualPause { return reason }
        if !error.isEmpty { return error }
        return monitoring ? "On" : "Off"
    }
    var available: [Choice] { choices + keyboards }
    var manualPause: String? {
        guard sleeping else { return nil }
        return prefs.until == .distantFuture ? "Paused" : "Paused until " + prefs.until.formatted(date: .omitted, time: .shortened)
    }
    var pauseReason: String? {
        if missingOutput { return "Output disconnected" }
        if sleeping { return nil }
        if busy { return "Paused while the microphone is in use" }
        if media { return "Paused while another app uses audio" }
        if monitoring && secureInput { return "macOS Secure Keyboard Entry is on" }
        if prefs.volume == 0 { return "Master volume is 0%" }
        if monitoring && prefs.keyboardVolume == 0 { return "Keyboard volume is 0%" }
        return nil
    }

    private func updatePlayback() {
        input.update(PlaybackState(output: output, keyboard: keyboard, clicks: clicks,
                                  accents: prefs.ding ? Bank.returnSounds : nil, prefs: prefs, live: live))
    }

    func savePreferences() {
        if let data = try? JSONEncoder().encode(prefs) { defaults.set(data, forKey: "mix") }
    }

    deinit {
        timer?.invalidate()
        if let wakeObserver { NSWorkspace.shared.notificationCenter.removeObserver(wakeObserver) }
        if let activationObserver { NSWorkspace.shared.notificationCenter.removeObserver(activationObserver) }
    }

    init(defaults: UserDefaults = .standard, authorization: InputAuthorization? = nil) {
        self.defaults = defaults
        self.authorization = authorization ?? InputAuthorization(requested: defaults.bool(forKey: "requestedInput"),
            granted: CGPreflightListenEventAccess, request: CGRequestListenEventAccess)
        choices = (try? resource("Keyboards")) ?? []
        var initial = (try? JSONDecoder().decode(Preferences.self, from: defaults.data(forKey: "mix") ?? Data())) ?? Preferences()
        initial.sanitize()
        prefs = initial
        if !mice.contains(where: { $0.id == mouseID }) { prefs.mouseSound = nil }
        // Prepare the initial sounds before installing the event tap.
        keyboard = try? catalog.keyboard(prefs.voice, changes: savedEdits(prefs.voice))
        if keyboard == nil {
            prefs.voice = Preferences().voice
            keyboard = try? catalog.keyboard(prefs.voice, changes: savedEdits(prefs.voice))
        }
        clicks = try? catalog.mouse(mouseID)
        if clicks == nil {
            prefs.mouseSound = nil
            clicks = try? catalog.mouse(mouseID)
        }
        refreshDevices()
        deviceObserver = DeviceObserver { [weak self] in self?.refreshDevices() }
        tick()
        let timer = Timer(timeInterval: 1, repeats: true) { [weak self] _ in self?.tick() }
        timer.tolerance = 0.15
        RunLoop.main.add(timer, forMode: .common)
        self.timer = timer
        wakeObserver = NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didWakeNotification, object: nil, queue: .main) { [weak self] _ in
            self?.tick()
            self?.input.prepareForTyping()
        }
        activationObserver = NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main) { [weak self] _ in
            self?.input.prepareForTyping()
        }
    }

    func tick() {
        let health = input.check()
        // Report temporary system suppression without prompting for access,
        // restarting audio, or changing the system's secure input state.
        let secure = monitoring && IsSecureEventInputEnabled()
        if secureInput != secure { secureInput = secure }
        let wasLive = live
        let asleep = prefs.until > Date()
        if asleep != sleeping { sleeping = asleep }
        if !prefs.muteMic && busy { busy = false }
        if !prefs.muteMedia && media { media = false }
        checkActivity()
        if monitoring && !health.listening {
            input.stop()
            monitoring = false
            configureShortcuts()
        }
        // Distinguish revoked access from a temporary tap failure. Never ask
        // macOS for permission during background recovery.
        if prefs.enabled && !monitoring && Date() >= inputRetryAt {
            if authorization.canStart(userInitiated: false) {
                startListening()
                return
            }
            if !waitingForAccess {
                waitingForAccess = true
                error = ""
            }
        }
        let stalled = live && Date() >= retryAt && (output == nil || health.stalled)
        if wasLive != live || stalled {
            restart()
        } else if !live && output != nil && (health.stalled || (health.silent && Date() >= previewUntil)) {
            // A long recording is allowed to ring out after the last preview.
            output = nil
        }
    }

    private func checkActivity() {
        guard !activityPending else { return }
        let mic = monitoring && prefs.muteMic, other = monitoring && prefs.muteMedia
        guard mic || other || output != nil else { return }
        activityPending = true
        let selected = output?.device ?? 0
        activityQueue.async { [weak self, weak unit = output] in
            let activity = Device.activity(input: mic, output: other)
            let rate = Device.sampleRate(selected == 0 ? Device.output : selected)
            DispatchQueue.main.async { [weak self, weak unit] in
                guard let self else { return }
                self.activityPending = false
                let wasLive = self.live
                if self.monitoring && self.prefs.muteMic == mic && self.prefs.muteMedia == other {
                    if self.busy != activity.mic { self.busy = activity.mic }
                    if self.media != activity.media { self.media = activity.media }
                }
                let changed = unit === self.output && unit?.hardwareRate.changed(to: rate) == true
                if wasLive != self.live || changed { self.restart() }
            }
        }
    }

    func refreshDevices() {
        let next = Device.outputs()
        if next != devices { devices = next }
        // An explicitly selected route must never spill to another device.
        if missingOutput {
            if output != nil { restart() }
            return
        }
        if let output {
            if output.device != deviceID || (deviceID == 0 && output.resolvedDevice != Device.output) { restart() }
        } else if live { startOutput() }
    }

    private var deviceID: UInt32 { devices.first { $0.uid == prefs.output }?.id ?? 0 }

    func selectDevice(_ uid: String) {
        guard prefs.output != uid else { return }
        prefs.output = uid
        restart()
    }

    private var recordingShortcut = false

    func setRecordingShortcut(_ active: Bool) {
        recordingShortcut = active
        configureShortcuts()
    }

    private func configureShortcuts() {
        hotKeys = nil
        input.setShortcuts([])
        // A registered global shortcut would otherwise fire before the
        // recorder can see that combination.
        guard !recordingShortcut else { return }
        guard prefs.shortcuts && monitoring else {
            if !shortcutConflicts.isEmpty { shortcutConflicts = [] }
            return
        }
        hotKeys = HotKeys(prefs.bindings) { [weak self] id in
            guard let self else { return }
            switch id {
            case 40: self.pauseOrResume()
            case 43: self.cycle(-1)
            case 47: self.cycle(1)
            case 46: self.prefs.mouse.toggle()
            default: break
            }
        }
        input.setShortcuts(hotKeys?.registration.active ?? [])
        let conflicts = hotKeys?.registration.conflicts ?? Set(prefs.bindings.keys)
        if shortcutConflicts != conflicts { shortcutConflicts = conflicts }
    }

    func enable() {
        guard !monitoring else { return }
        prefs.enabled = true
        inputFailures = 0
        inputRetryAt = .distantPast
        error = ""
        let allowed = authorization.canStart(userInitiated: true)
        if authorization.requested { defaults.set(true, forKey: "requestedInput") }
        if allowed { startListening() }
        else { waitingForAccess = true }
    }

    private func startListening() {
        waitingForAccess = false
        monitoring = input.start()
        configureShortcuts()
        if monitoring {
            inputFailures = 0
            inputRetryAt = .distantPast
            checkActivity()
            error = ""
        } else {
            // An event tap can briefly be unavailable during wake or fast
            // user switching. Retry the tap, never the permission request.
            inputFailures += 1
            if inputFailures < 4 {
                inputRetryAt = Date().addingTimeInterval(Double(1 << (inputFailures - 1)))
                error = "Input Monitoring interrupted. Retrying…"
            } else {
                prefs.enabled = false
                error = "Couldn’t start listening. Turn Clackety on to try again."
            }
        }
        restart()
    }
    func disable() {
        waitingForAccess = false
        input.stop()
        monitoring = false
        secureInput = false
        configureShortcuts()
        prefs.enabled = false
        prefs.until = .distantPast
        sleeping = false
        media = false
        busy = false
        error = ""
        restart()
    }
    func resetSoundSettings() {
        var restored = Preferences()
        restored.voice = prefs.voice
        restored.mouseSound = prefs.mouseSound
        restored.output = prefs.output
        restored.enabled = prefs.enabled
        restored.until = prefs.until
        restored.shortcuts = prefs.shortcuts
        restored.bindings = prefs.bindings
        prefs = restored
        tick()
    }

    func pauseOrResume() {
        prefs.until = sleeping ? .distantPast : .distantFuture
        tick()
    }

    func sleep(_ minutes: Int) {
        prefs.until = Date().addingTimeInterval(Double(minutes) * 60)
        tick()
    }
    func restart() {
        cancelPreview()
        output = nil
        if live { startOutput() }
    }
    private func startOutput() {
        guard output == nil, !missingOutput else { return }
        do {
            output = try Output(device: deviceID)
            retryAt = .distantPast
            error = ""
        } catch {
            retryAt = Date().addingTimeInterval(5)
            self.error = "Audio unavailable. Try another output."
        }
    }

    var edits: [String: Assignment] { keyboard?.edits ?? [:] }
    var savedEditCount: Int { (originalKeyboard ?? keyboard)?.edits.count ?? 0 }
    private func savedEdits(_ id: String) -> [String: Assignment] {
        let saved = (try? JSONDecoder().decode([String: Assignment].self,
            from: defaults.data(forKey: "keys." + id) ?? Data())) ?? [:]
        let known = Set(available.map(\.id))
        return saved.compactMapValues { original in
            var edit = original
            if let voice = edit.voice, voice == id || !known.contains(voice) { edit.voice = nil }
            if let gain = edit.volume { edit.volume = min(2, max(0, gain)) }
            if let tone = edit.tone { edit.tone = min(12, max(-12, tone)) }
            return edit == Assignment() ? nil : edit
        }
    }

    func originalSound(_ code: String) -> String {
        let original = keyboard?.base.layout.overrides[code]
        if original?.audio != nil { return "Imported audio" }
        let voice = original?.voice ?? keyboard?.base.layout.base ?? prefs.voice
        if let choice = choices.first(where: { $0.id == voice }) { return "Default (" + choice.name + ")" }
        return "Imported sound"
    }

    func keySettings(_ code: String) -> Assignment { keyboard?.settings(code) ?? Assignment() }

    func toggleMute(_ code: String) {
        var edit = edits[code] ?? Assignment()
        let mute = !isMuted(code)
        edit.muted = mute == (keyboard?.base.layout.overrides[code]?.muted ?? false) ? nil : mute
        setKey(code, edit: edit == Assignment() ? nil : edit)
    }

    func isMuted(_ code: String) -> Bool { keySettings(code).muted == true }

    struct KeyChange {
        let code: String
        let previous: Assignment?
    }
    @Published private(set) var history = [KeyChange]()
    // The live keyboard previews the draft. Keep the original banks for
    // instant cancellation, even when a replacement sound is still loading.
    @Published private var originalKeyboard: Keyboard?
    @Published private(set) var keyIssue = ""
    var editingKeys: Bool { originalKeyboard != nil }

    func beginKeyEditing() {
        guard !editingKeys, pendingVoice == nil, !importing else { return }
        originalKeyboard = keyboard
    }

    func finishKeyEditing(save: Bool) {
        guard let original = originalKeyboard else { return }
        if save {
            guard !loadingKey else { return }
            // Preserve unavailable assignments that were skipped during restore.
            var saved = savedEdits(prefs.voice)
            for code in Set(original.edits.keys).union(edits.keys) where original.edits[code] != edits[code] {
                saved[code] = edits[code]
            }
            if original.edits != edits {
                guard let data = try? JSONEncoder().encode(saved) else {
                    keyIssue = "Couldn’t save these key changes."
                    return
                }
                defaults.set(data, forKey: "keys." + prefs.voice)
            }
        } else {
            keyboardLoader.cancel()
            loadingKey = false
            cancelPreview()
            keyboard = original
        }
        originalKeyboard = nil
        history.removeAll()
        keyIssue = ""
    }

    func undoKey() {
        guard let change = history.last else { return }
        setKey(change.code, edit: change.previous, undo: true)
    }
    private func updateDraft(_ next: Keyboard, key: String, undo: Bool) {
        if undo { history.removeLast() }
        else if edits[key] != next.edits[key] {
            if history.count == 50 { history.removeFirst() }
            history.append(KeyChange(code: key, previous: edits[key]))
        }
        keyboard = next
        keyIssue = ""
        if !isMuted(key) { auditionEdit(key) }
        else { cancelPreview() }
    }

    func auditionEdit(_ code: String) {
        guard canAutoplay(mouse: false), !missingOutput, !isMuted(code) else { return }
        preview(key: code)
    }

    func setKey(_ code: String, edit: Assignment?, undo: Bool = false) {
        guard editingKeys, var next = keyboard, !loadingKey else { return }
        var changes = edits
        var normalized = edit
        if normalized?.voice == prefs.voice { normalized?.voice = nil }
        let original = next.base.layout.overrides[code]
        if normalized?.volume == (original?.volume ?? 1) { normalized?.volume = nil }
        if normalized?.tone == (original?.tone ?? 0) { normalized?.tone = nil }
        if normalized?.muted == (original?.muted ?? false) { normalized?.muted = nil }
        if normalized == Assignment() { normalized = nil }
        changes[code] = normalized
        let files = catalog
        if next.hasSource(normalized) {
            do {
                try next.apply(changes, load: files.bank)
                updateDraft(next, key: code, undo: undo)
            } catch { keyIssue = "Couldn’t apply the key settings." }
            return
        }
        loadingKey = true
        keyboardLoader.load({
            var updated = next
            try updated.apply(changes, load: files.bank)
            return updated
        }) { [weak self] result in
            guard let self else { return }
            self.loadingKey = false
            do { self.updateDraft(try result.get(), key: code, undo: undo) }
            catch { self.keyIssue = "Couldn’t load this key sound." }
        }
    }

    func selectedPack(mouse: Bool) -> String {
        mouse ? (pendingMouse ?? mouseID) : (pendingVoice ?? prefs.voice)
    }

    func cycle(_ step: Int, mouse: Bool = false, autoplay: Bool = false) {
        let list = mouse ? mice : available
        let current = selectedPack(mouse: mouse)
        guard let i = list.firstIndex(where: { $0.id == current }) else { return }
        choose(list[(i + list.count + step) % list.count].id, mouse: mouse, autoplay: autoplay)
    }

    func choose(_ id: String, mouse: Bool = false, autoplay: Bool = false) {
        guard !importing, !editingKeys, !id.isEmpty else { return }
        cancelPreview()
        // A newer selection or manual preview takes precedence, even if the
        // two pack loaders finish in a different order.
        let request = previewID
        let files = catalog
        if mouse {
            pendingMouse = id
            mouseLoader.load({ try files.mouse(id) }) { [weak self] result in
                guard let self else { return }
                self.pendingMouse = nil
                do {
                    self.clicks = try result.get()
                    self.prefs.mouseSound = id
                    self.error = ""
                    if autoplay { self.previewSelection(request, mouse: true) }
                } catch { self.error = "Couldn’t load this mouse sound." }
            }
        } else {
            let changes = savedEdits(id)
            pendingVoice = id
            keyboardLoader.load({ try files.keyboard(id, changes: changes) }) { [weak self] result in
                guard let self else { return }
                self.pendingVoice = nil
                do {
                    self.keyboard = try result.get()
                    self.prefs.voice = id
                    self.error = self.edits == changes ? "" : "Some keys are using their original sounds because a pack is unavailable."
                    if autoplay { self.previewSelection(request, mouse: false) }
                } catch { self.error = "Couldn’t load this keyboard." }
            }
        }
    }

    private func previewSelection(_ request: Int, mouse: Bool) {
        guard request == previewID, canAutoplay(mouse: mouse) else { return }
        preview(mouse: mouse)
    }

    private func canAutoplay(mouse: Bool) -> Bool {
        !sleeping && !busy && !media && !secureInput && prefs.volume > 0
            && (mouse ? prefs.mouseVolume : prefs.keyboardVolume) > 0
    }

    func selectReturnSound(_ sound: ReturnSound?) {
        var next = prefs
        next.ding = sound != nil
        if let sound { next.returnSound = sound }
        prefs = next
        if sound != nil { auditionEdit("Enter") }
    }

    @Published var keyboardIssue = ""
    @Published var mouseIssue = ""
    func reportPackIssue(_ message: String, mouse: Bool) {
        if mouse { mouseIssue = message } else { keyboardIssue = message }
    }

    func remove(_ item: Choice, mouse: Bool) {
        guard !editingKeys, pendingVoice == nil, !importing,
              (mouse ? mice : keyboards).contains(where: { $0.id == item.id }),
              item.id.hasPrefix(mouse ? "Mouse-" : "Keyboard-") || (!mouse && item.id == "custom") else { return }
        if !mouse, let owner = available.first(where: { source in
            source.id != item.id && savedEdits(source.id).values.contains { $0.voice == item.id }
        }) {
            keyboardIssue = "“" + owner.name + "” uses this pack. Reset its linked keys before removing it."
            return
        }
        let replaceMouse = mouse && mouseID == item.id
        let replaceKeyboard = !mouse && prefs.voice == item.id
        let files = catalog
        let fallback = Preferences().voice
        let changes = savedEdits(fallback)
        mouseLoader.cancel()
        pendingMouse = nil
        cancelPreview()
        importing = true
        importer.load({ () -> (Keyboard?, Bank?) in
            let next = replaceKeyboard ? try files.keyboard(fallback, changes: changes) : nil
            let clicks = replaceMouse ? try files.mouse("orochi") : nil
            try FileManager.default.removeItem(at: Packs.url(item.id))
            return (next, clicks)
        }) { [weak self] result in
            guard let self else { return }
            self.importing = false
            do {
                let (next, clicks) = try result.get()
                self.reportPackIssue("", mouse: mouse)
                if mouse {
                    if let clicks { self.clicks = clicks; self.prefs.mouseSound = nil }
                    self.mice.removeAll { $0.id == item.id }
                } else {
                    if let next { self.keyboard = next; self.prefs.voice = fallback }
                    self.keyboards.removeAll { $0.id == item.id }
                    self.defaults.removeObject(forKey: "keys." + item.id)
                }
            } catch { self.reportPackIssue("Couldn’t remove this pack.", mouse: mouse) }
        }
    }

    private let importer = PackLoader()
    private let exportQueue = DispatchQueue(label: "dev.clackety.exports", qos: .userInitiated)
    func exportKeyboard() {
        guard let keyboard, !importing, !editingKeys, pendingVoice == nil else { return }
        keyboardIssue = ""
        let panel = NSSavePanel()
        panel.message = "Includes sounds and key edits for Clackety on Mac and Chrome. Playback settings stay on this Mac."
        let name = available.first { $0.id == prefs.voice }?.name ?? "My keyboard"
        panel.nameFieldStringValue = name + ".clackety"
        panel.allowedContentTypes = [.clacketyKeyboard]
        guard panel.runModal() == .OK, let url = panel.url else { return }
        // Each confirmed Save panel is a distinct export. A later export
        // must never cancel a previous write.
        let title = url.deletingPathExtension().lastPathComponent
        exportQueue.async { [weak self] in
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            let result = Result { try keyboard.export(name: title).write(to: url, options: .atomic) }
            DispatchQueue.main.async { [weak self] in
                do { try result.get() }
                catch SoundError.tooLarge { self?.keyboardIssue = "This keyboard is too large. The limit is 8.5 MB including audio." }
                catch { self?.keyboardIssue = "Couldn’t export this keyboard." }
            }
        }
    }

    func importPack(mouse: Bool) {
        guard !importing, !editingKeys, pendingVoice == nil else { return }
        let panel = NSOpenPanel()
        panel.allowedContentTypes = mouse ? [.zip] : [.clacketyKeyboard, .json, .zip]
        panel.message = mouse ? "Choose a Mechvibes or Thock mouse ZIP." : "Choose a Clackety keyboard (.clackety or .json) or a Mechvibes or Thock ZIP."
        guard panel.runModal() == .OK, let url = panel.url else { return }
        importFile(url, mouse: mouse)
    }

    func importFile(_ url: URL, mouse: Bool = false) {
        guard !editingKeys else { return }
        guard !importing, pendingVoice == nil else {
            error = "Wait for the current keyboard to load, then open this file again."
            return
        }
        reportPackIssue("", mouse: mouse)
        importing = true
        if mouse { mouseLoader.cancel(); pendingMouse = nil }
        cancelPreview()
        let builtins = choices
        importer.load({ () -> (Choice, Bank) in
            if mouse {
                let pack = try Packs.unpack(url, mouse: true)
                let bank = try Bank(mouse: "", pack: pack)
                bank.prepareForPlayback(limit: 512 * 1024)
                return (try Packs.save(pack, from: url, mouse: true, name: pack.name), bank)
            }
            let layout = url.pathExtension.lowercased() == "zip"
                ? Layout(base: "imported", imported: try Packs.unpack(url, mouse: false))
                : try JSONDecoder().decode(Layout.self, from: Packs.read(url))
            let bank = try Bank(layout, choices: builtins)
            bank.prepareForPlayback()
            return (try Packs.save(layout, from: url, mouse: false, name: layout.name ?? layout.imported?.name), bank)
        }) { [weak self] result in
            guard let self else { return }
            self.importing = false
            do {
                let (choice, bank) = try result.get()
                if mouse {
                    self.mice.append(choice)
                    self.clicks = bank
                    self.prefs.mouseSound = choice.id
                } else {
                    self.keyboards.append(choice)
                    self.keyboard = Keyboard(base: bank)
                    self.prefs.voice = choice.id
                }
            } catch SoundError.duplicate(let name) {
                self.reportPackIssue("“" + name + "” is already in your library.", mouse: mouse)
            } catch SoundError.invalidTiming(let key) {
                self.reportPackIssue("Check the audio timing for " + keyLabel(String(key.prefix(32))) + " in this pack.", mouse: mouse)
            } catch SoundError.unsupportedOgg {
                self.reportPackIssue("This Ogg file needs Vorbis audio. WAV, FLAC and MP3 also work.", mouse: mouse)
            } catch SoundError.tooLarge {
                self.reportPackIssue("This pack exceeds the 8.5 MB limit.", mouse: mouse)
            } catch {
                let message = url.pathExtension.lowercased() == "zip"
                    ? "Couldn’t import this ZIP. Check the format and use up to 6 MB of audio."
                    : "Couldn’t open this keyboard. Choose a valid Clackety file under 8.5 MB."
                self.reportPackIssue(message, mouse: mouse)
            }
        }
    }

    private func cancelPreview() {
        previewID += 1
    }

    func preview(mouse: Bool = false, key: String? = nil) {
        cancelPreview()
        guard !missingOutput else { return }
        startOutput()
        let id = previewID
        let sequence = key.map { [$0] } ?? (mouse ? ["Left", "Right"] : keyboard?.previewKeys ?? [])
        for (index, code) in sequence.enumerated() {
            for down in [true, false] {
                let delay: Double = Double(index) * (mouse ? 0.25 : 0.115) + (down ? 0.0 : 0.075)
                DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
                    guard let self, self.previewID == id else { return }
                    self.input.preview(code, down, mouse ? (index == 0 ? -0.5 : 0.5) : nil)
                }
            }
        }
        previewUntil = Date().addingTimeInterval(1.5)
    }
}
