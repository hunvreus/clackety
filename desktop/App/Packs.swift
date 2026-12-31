import Foundation
import JavaScriptCore
import UniformTypeIdentifiers

extension UTType {
    static let clacketyKeyboard = UTType(exportedAs: "dev.clackety.keyboard", conformingTo: .json)
}

enum Packs {
    // Offline verification must never touch the user's imported library.
    static let folder = CommandLine.arguments.contains("--test")
        ? FileManager.default.temporaryDirectory.appending(path: "Clackety-" + UUID().uuidString)
        : URL.applicationSupportDirectory.appending(path: "Clackety")
    static let mice: [Choice] = (try? resource("MousePacks")) ?? []

    static func read(_ url: URL) throws -> Data {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        guard try url.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile == true else { throw SoundError.invalid }
        let file = try FileHandle(forReadingFrom: url)
        defer { try? file.close() }
        guard let data = try file.read(upToCount: 8_500_001), data.count <= 8_500_000 else { throw SoundError.invalid }
        return data
    }

    static func unpack(_ url: URL, mouse: Bool) throws -> Layout.Imported {
        let data = try read(url)
        guard let parser = Bundle.main.url(forResource: "Import", withExtension: "js"),
              let context = JSContext() else { throw SoundError.invalid }
        context.evaluateScript(try String(contentsOf: parser, encoding: .utf8))
        guard let json = context.objectForKeyedSubscript("unpack")?.call(withArguments: [data.base64EncodedString(), mouse])?.toString(),
              context.exception == nil else { throw SoundError.invalid }
        return try JSONDecoder().decode(Layout.Imported.self, from: Data(json.utf8))
    }

    static func list(mouse: Bool) -> [Choice] {
        let files = (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []
        return files.sorted().compactMap { file in
            if !mouse && file == "Layout.json" { return Choice(id: "custom", name: "My keyboard") }
            let prefix = mouse ? "Mouse-" : "Keyboard-"
            guard file.hasPrefix(prefix), file.hasSuffix(".json") else { return nil }
            return Choice(id: String(file.dropLast(5)), name: String(file.dropFirst(prefix.count).dropLast(5)))
        }
    }

    static func url(_ id: String) -> URL {
        folder.appendingPathComponent((id == "custom" ? "Layout" : id) + ".json")
    }

    static func encode<T: Encodable>(_ pack: T) throws -> Data {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.withoutEscapingSlashes, .sortedKeys]
        let data = try encoder.encode(pack)
        guard data.count <= 8_500_000 else { throw SoundError.tooLarge }
        return data
    }

    static func save<T: Codable>(_ pack: T, from source: URL, mouse: Bool, name suggested: String?) throws -> Choice {
        let parts = suggested?.components(separatedBy: CharacterSet.controlCharacters.union(CharacterSet(charactersIn: "/:")))
        let cleaned = parts?.joined(separator: " ").split(whereSeparator: { $0.isWhitespace }).joined(separator: " ") ?? ""
        let base = String((cleaned.isEmpty ? source.deletingPathExtension().lastPathComponent : cleaned).prefix(45))
        let prefix = mouse ? "Mouse-" : "Keyboard-"
        var name = base, number = 1
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let data = try encode(pack)
        while FileManager.default.fileExists(atPath: url(prefix + name).path) {
            if let existing = try? read(url(prefix + name)),
               let value = try? JSONDecoder().decode(T.self, from: existing),
               (try? encode(value)) == data { throw SoundError.duplicate(name) }
            number += 1
            name = base + " (\(number))"
        }
        try data.write(to: url(prefix + name), options: .atomic)
        return Choice(id: prefix + name, name: name)
    }
}

// Capture the catalog on main. All file access below can run on the loader.
struct Catalog {
    let choices, keyboards, mice: [Choice]

    func keyboard(_ id: String, changes: [String: Assignment]) throws -> Keyboard {
        let base = try bank(id)
        base.prepareForPlayback()
        var keyboard = Keyboard(base: base)
        try keyboard.apply(changes, restoring: true, load: bank)
        return keyboard
    }

    func bank(_ id: String, frameLimit: Int = Bank.maxFrames) throws -> Bank {
        let layout: Layout
        if keyboards.contains(where: { $0.id == id }) {
            layout = try JSONDecoder().decode(Layout.self, from: Packs.read(Packs.url(id)))
        } else {
            guard choices.contains(where: { $0.id == id }) else { throw SoundError.invalid }
            layout = Layout(base: id)
        }
        return try Bank(layout, choices: choices, frameLimit: frameLimit)
    }

    func mouse(_ id: String) throws -> Bank {
        guard mice.contains(where: { $0.id == id }) else { throw SoundError.invalid }
        let pack = id.hasPrefix("Mouse-")
            ? try JSONDecoder().decode(Layout.Imported.self, from: Packs.read(Packs.url(id))) : nil
        let bank = try Bank(mouse: id, pack: pack)
        bank.prepareForPlayback(limit: 512 * 1024)
        return bank
    }
}
