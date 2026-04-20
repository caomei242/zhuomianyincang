import Foundation
import Testing
@testable import DesktopFileHider

struct HistoryStoreTests {
    @Test("json history store saves and loads records")
    func savesAndLoadsRecords() throws {
        try withTemporaryDirectory { directoryURL in
            let storageURL = directoryURL.appendingPathComponent("history.json")
            let store = JSONHistoryStore(storageURL: storageURL)
            let timestamp = Date(timeIntervalSince1970: 1_234_567)
            let record = HistoryRecord(
                filePath: "/tmp/demo.txt",
                fileName: "demo.txt",
                lastAction: .hidden,
                lastUpdatedAt: timestamp,
                lastKnownStatus: .hidden
            )

            try store.save([record])
            let loaded = try store.load()

            #expect(loaded == [record])
        }
    }
}

private func withTemporaryDirectory(_ body: (URL) throws -> Void) throws {
    let directoryURL = FileManager.default.temporaryDirectory
        .appendingPathComponent(UUID().uuidString, isDirectory: true)

    try FileManager.default.createDirectory(at: directoryURL, withIntermediateDirectories: true)

    defer {
        try? FileManager.default.removeItem(at: directoryURL)
    }

    try body(directoryURL)
}
