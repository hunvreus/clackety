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
    var mouse = false, ding = false, modifiers = true, soften = false
    var muteMic = false, muteMedia = false, shortcuts = false, enabled = false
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
        modifiers = saved(.modifiers, modifiers)
        soften = saved(.soften, soften)
        muteMic = saved(.muteMic, muteMic)
        muteMedia = saved(.muteMedia, muteMedia)
        shortcuts = saved(.shortcuts, shortcuts)
        enabled = saved(.enabled, enabled)
        until = saved(.until, until)
        output = saved(.output, output)
    }
}

final class Model: ObservableObject {
    let choices: [Choice]
    private let input = Playback()
    private var hotKeys: HotKeys?
    @Published private(set) var shortcutConflict = false
    private var authorization = InputAuthorization(
        requested: UserDefaults.standard.bool(forKey: "requestedInput"),
        granted: CGPreflightListenEventAccess, request: CGRequestListenEventAccess)
    @Published private(set) var waitingForAccess = false
    private var output: Output? { didSet { updatePlayback() } }
    @Published private(set) var keyboard: Keyboard? { didSet { updatePlayback() } }
    private var clicks: Bank? { didSet { updatePlayback() } }
    private var catalog: Catalog { Catalog(choices: choices, keyboards: keyboards, mice: mice) }
    private let keyboardLoader = PackLoader(), mouseLoader = PackLoader(), previewLoader = PackLoader()
    @Published private(set) var pendingVoice: String?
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
            if oldValue.shortcuts != prefs.shortcuts { configureShortcuts() }
            if oldValue.mouse && !prefs.mouse { mouseLoader.cancel() }
        }
    }
    var live: Bool { monitoring && !sleeping && !busy && !media }
    var available: [Choice] { choices + keyboards }
    var pauseReason: String? {
        if sleeping { return "Asleep until " + prefs.until.formatted(date: .omitted, time: .shortened) }
        if busy { return "Microphone in use" }
        if media { return "Another app is using audio" }
        if monitoring && secureInput { return "macOS Secure Keyboard Entry is on" }
        return nil
    }

    private func updatePlayback() {
        input.update(PlaybackState(output: output, keyboard: keyboard, clicks: clicks, prefs: prefs, live: live))
    }

    func savePreferences() {
        if let data = try? JSONEncoder().encode(prefs) { UserDefaults.standard.set(data, forKey: "mix") }
    }

    deinit {
        timer?.invalidate()
        if let wakeObserver { NSWorkspace.shared.notificationCenter.removeObserver(wakeObserver) }
        if let activationObserver { NSWorkspace.shared.notificationCenter.removeObserver(activationObserver) }
    }

    init() {
        choices = (try? resource("Keyboards")) ?? []
        var initial = (try? JSONDecoder().decode(Preferences.self, from: UserDefaults.standard.data(forKey: "mix") ?? Data())) ?? Preferences()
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
            error = "Input monitoring interrupted. Retrying…"
        }
        if prefs.enabled && !monitoring && Date() >= inputRetryAt {
            if authorization.canStart(userInitiated: false) {
                startListening()
                return
            } else if !waitingForAccess { waitingForAccess = true }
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
        // A temporarily disconnected device falls back to System default.
        // Keep its UID so reconnecting restores the user's selection.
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

    private func configureShortcuts() {
        hotKeys = nil
        input.setShortcuts(false)
        shortcutConflict = false
        guard prefs.shortcuts && monitoring else { return }
        hotKeys = HotKeys { [weak self] id in
            guard let self else { return }
            switch id {
            case 40: self.sleep(self.sleeping ? 0 : 15)
            case 43: self.cycle(-1)
            case 47: self.cycle(1)
            case 46: self.prefs.mouse.toggle()
            default: break
            }
        }
        input.setShortcuts(hotKeys != nil)
        shortcutConflict = hotKeys == nil
    }

    func enable() {
        guard !monitoring else { return }
        prefs.enabled = true
        inputFailures = 0
        inputRetryAt = .distantPast
        error = ""
        let allowed = authorization.canStart(userInitiated: true)
        if authorization.requested { UserDefaults.standard.set(true, forKey: "requestedInput") }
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
                error = "Input monitoring interrupted. Retrying…"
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
        guard output == nil else { return }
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
    private func savedEdits(_ id: String) -> [String: Assignment] {
        let saved = (try? JSONDecoder().decode([String: Assignment].self,
            from: UserDefaults.standard.data(forKey: "keys." + id) ?? Data())) ?? [:]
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

    private func commit(_ next: Keyboard, key: String) {
        // An unavailable pack on another key may be restored later. Only
        // change the one entry the user edited, even after a partial restore.
        var saved = savedEdits(prefs.voice)
        saved[key] = next.edits[key]
        if let data = try? JSONEncoder().encode(saved) {
            UserDefaults.standard.set(data, forKey: "keys." + prefs.voice)
        }
        keyboard = next
        error = ""
        if !isMuted(key) { preview(key: key) }
        else { cancelPreview() }
    }

    func setKey(_ code: String, edit: Assignment?) {
        guard var next = keyboard, !loadingKey, pendingVoice == nil, !importing else { return }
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
                commit(next, key: code)
            } catch { self.error = "Could not apply the key settings." }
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
            do { self.commit(try result.get(), key: code) }
            catch { self.error = "Could not load this key sound." }
        }
    }

    func choose(_ id: String) {
        guard !importing, !loadingKey else { return }
        let files = catalog, changes = savedEdits(id)
        pendingVoice = id
        cancelPreview()
        keyboardLoader.load({
            try files.keyboard(id, changes: changes)
        }) { [weak self] result in
            guard let self else { return }
            self.pendingVoice = nil
            do {
                self.keyboard = try result.get()
                self.prefs.voice = id
                self.error = self.edits == changes ? "" : "Some keys are using their original sounds because a pack is unavailable."
            } catch { self.error = "Could not load this keyboard." }
        }
    }

    func cycle(_ step: Int) {
        let list = available
        guard let i = list.firstIndex(where: { $0.id == (pendingVoice ?? prefs.voice) }) else { return }
        choose(list[(i + list.count + step) % list.count].id)
    }

    func chooseMouse(_ id: String) {
        guard !importing else { return }
        mouseLoader.cancel()
        cancelPreview()
        if id.isEmpty { prefs.mouse = false; return }
        if id == mouseID { prefs.mouse = true; return }
        let files = catalog
        mouseLoader.load({ try files.mouse(id) }) { [weak self] result in
            guard let self else { return }
            do {
                self.clicks = try result.get()
                self.prefs.mouseSound = id
                self.prefs.mouse = true
                self.error = ""
            } catch { self.error = "Could not load this mouse sound." }
        }
    }

    private let importer = PackLoader()
    private let exportQueue = DispatchQueue(label: "dev.clackety.exports", qos: .userInitiated)
    func exportKeyboard() {
        guard let keyboard, !importing, !loadingKey, pendingVoice == nil else { return }
        let panel = NSSavePanel()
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
                catch SoundError.tooLarge { self?.error = "This keyboard is too large. Use less than 8.5 MB including audio." }
                catch { self?.error = "Could not export this keyboard." }
            }
        }
    }

    func importPack(mouse: Bool) {
        guard !importing, !loadingKey, pendingVoice == nil else { return }
        let panel = NSOpenPanel()
        panel.allowedContentTypes = mouse ? [.zip] : [.clacketyKeyboard, .json, .zip]
        panel.message = mouse ? "Choose a Mechvibes or Thock mouse ZIP." : "Choose a Clackety keyboard (.clackety or .json) or a Mechvibes or Thock ZIP."
        guard panel.runModal() == .OK, let url = panel.url else { return }
        importFile(url, mouse: mouse)
    }

    func importFile(_ url: URL, mouse: Bool = false) {
        guard !importing, !loadingKey, pendingVoice == nil else {
            error = "Wait for the current keyboard to load, then open this file again."
            return
        }
        importing = true
        if mouse { mouseLoader.cancel() }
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
                    self.prefs.mouse = true
                } else {
                    self.keyboards.append(choice)
                    self.keyboard = Keyboard(base: bank)
                    self.prefs.voice = choice.id
                }
                self.error = ""
            } catch SoundError.invalidTiming(let key) {
                self.error = "Check the audio timing for " + keyLabel(String(key.prefix(32))) + " in this pack."
            } catch SoundError.unsupportedOgg {
                self.error = "This Ogg file needs Vorbis audio. WAV, FLAC and MP3 also work."
            } catch SoundError.tooLarge {
                self.error = "Use a keyboard under 8.5 MB including audio."
            } catch {
                self.error = url.pathExtension.lowercased() == "zip"
                    ? "Couldn’t import this ZIP. Check the format and use up to 6 MB of audio."
                    : "Couldn’t open this keyboard. Choose a valid Clackety file under 8.5 MB."
            }
        }
    }

    private func cancelPreview() {
        previewID += 1
        previewLoader.cancel()
    }

    func previewMouse(_ id: String) {
        cancelPreview()
        if id == mouseID { preview(mouse: true); return }
        let files = catalog
        previewLoader.load({ try files.mouse(id) }) { [weak self] result in
            guard let self else { return }
            do { self.preview(mouse: true, audition: try result.get()) }
            catch { self.error = "Could not preview the clicks." }
        }
    }

    func preview(mouse: Bool = false, key: String? = nil, audition: Bank? = nil) {
        cancelPreview()
        startOutput()
        let id = previewID
        let sequence: [String] = key.map { [$0] } ?? (mouse ? ["Left", "Right"] : ["KeyA", "KeyS", "Space", "KeyK", "Enter"])
        for (index, code) in sequence.enumerated() {
            for down in [true, false] {
                let delay: Double = Double(index) * (mouse ? 0.25 : 0.115) + (down ? 0.0 : 0.075)
                DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
                    guard let self, self.previewID == id else { return }
                    self.input.preview(code, down, mouse ? (index == 0 ? -0.5 : 0.5) : nil, audition: audition)
                }
            }
        }
        previewUntil = Date().addingTimeInterval(1.5)
    }
}
