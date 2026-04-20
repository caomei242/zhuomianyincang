import Foundation

protocol HistoryStoring {
    func load() throws -> [HistoryRecord]
    func save(_ records: [HistoryRecord]) throws
}

struct JSONHistoryStore: HistoryStoring {
    private let storageURL: URL
    private let fileManager: FileManager
    private let encoder: JSONEncoder
    private let decoder: JSONDecoder

    init(
        storageURL: URL? = nil,
        fileManager: FileManager = .default
    ) {
        self.fileManager = fileManager
        self.storageURL = storageURL ?? JSONHistoryStore.defaultStorageURL(fileManager: fileManager)
        encoder = JSONEncoder()
        decoder = JSONDecoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
    }

    func load() throws -> [HistoryRecord] {
        guard fileManager.fileExists(atPath: storageURL.path) else {
            return []
        }

        let data = try Data(contentsOf: storageURL)
        return try decoder.decode([HistoryRecord].self, from: data)
    }

    func save(_ records: [HistoryRecord]) throws {
        let directoryURL = storageURL.deletingLastPathComponent()
        try fileManager.createDirectory(at: directoryURL, withIntermediateDirectories: true)

        let data = try encoder.encode(records)
        try data.write(to: storageURL, options: .atomic)
    }

    private static func defaultStorageURL(fileManager: FileManager) -> URL {
        let baseURL = (try? fileManager.url(
            for: .applicationSupportDirectory,
            in: .userDomainMask,
            appropriateFor: nil,
            create: true
        )) ?? fileManager.homeDirectoryForCurrentUser

        return baseURL
            .appendingPathComponent("DesktopFileHider", isDirectory: true)
            .appendingPathComponent("history.json")
    }
}
