import Foundation
import Testing
@testable import DesktopFileHider

struct FileVisibilityServiceTests {
    @Test("read-only volume errors are mapped to a friendly recovery hint")
    func mapsReadOnlyVolumeErrorsToFriendlyMessage() {
        let error = NSError(domain: NSCocoaErrorDomain, code: CocoaError.fileWriteVolumeReadOnly.rawValue)

        let reason = ToggleFailureReason.from(error: error)

        #expect(reason == .readOnlyVolume)
        #expect(reason.message.contains("只读"))
    }

    @Test("toggle hides a visible file without moving it")
    func hidesVisibleFileWithoutMovingIt() throws {
        try withTemporaryDirectory { directoryURL in
            let fileURL = directoryURL.appendingPathComponent("visible.txt")
            try Data("hello".utf8).write(to: fileURL)

            let service = FileVisibilityService()
            let results = service.toggleVisibility(for: [fileURL])

            #expect(results.count == 1)

            let result = try #require(results.first)
            #expect(result.url == fileURL)
            #expect(result.action == .hidden)
            #expect(result.isSuccess)
            #expect(result.failureReason == nil)
            #expect(fileURL.path == result.url.path)
            #expect(FileManager.default.fileExists(atPath: fileURL.path))
            #expect(try hiddenState(for: fileURL) == true)
        }
    }

    @Test("toggle restores a hidden file to visible")
    func restoresHiddenFile() throws {
        try withTemporaryDirectory { directoryURL in
            let fileURL = directoryURL.appendingPathComponent("hidden.txt")
            try Data("hello".utf8).write(to: fileURL)
            try setHidden(true, for: fileURL)

            let service = FileVisibilityService()
            let results = service.toggleVisibility(for: [fileURL])

            let result = try #require(results.first)
            #expect(result.action == .restored)
            #expect(result.isSuccess)
            #expect(try hiddenState(for: fileURL) == false)
        }
    }

    @Test("toggle handles mixed results independently")
    func handlesMixedResultsIndependently() throws {
        try withTemporaryDirectory { directoryURL in
            let visibleFileURL = directoryURL.appendingPathComponent("visible.txt")
            try Data("hello".utf8).write(to: visibleFileURL)

            let hiddenFolderURL = directoryURL.appendingPathComponent("hidden-folder", isDirectory: true)
            try FileManager.default.createDirectory(at: hiddenFolderURL, withIntermediateDirectories: true)
            try setHidden(true, for: hiddenFolderURL)

            let missingURL = directoryURL.appendingPathComponent("missing.txt")

            let service = FileVisibilityService()
            let results = service.toggleVisibility(for: [visibleFileURL, hiddenFolderURL, missingURL])
            let summary = ToggleSummary(results: results)

            #expect(results.count == 3)
            #expect(summary.hiddenCount == 1)
            #expect(summary.restoredCount == 1)
            #expect(summary.failedCount == 1)

            let missingResult = try #require(results.first(where: { $0.url == missingURL }))
            #expect(missingResult.isSuccess == false)
            #expect(missingResult.failureReason == .fileNotFound)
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

private func hiddenState(for url: URL) throws -> Bool {
    try url.resourceValues(forKeys: [.isHiddenKey]).isHidden ?? false
}

private func setHidden(_ isHidden: Bool, for url: URL) throws {
    var mutableURL = url
    var resourceValues = URLResourceValues()
    resourceValues.isHidden = isHidden
    try mutableURL.setResourceValues(resourceValues)
}
