import Foundation
import Testing
@testable import DesktopFileHider

@MainActor
struct DropZoneViewModelTests {
    @Test("view model loads persisted history and sorts hidden items first")
    func loadsPersistedHistorySortedByStatus() throws {
        let hiddenRecord = HistoryRecord(
            filePath: "/tmp/hidden.txt",
            fileName: "hidden.txt",
            lastAction: .hidden,
            lastUpdatedAt: Date(timeIntervalSince1970: 20),
            lastKnownStatus: .hidden
        )
        let visibleRecord = HistoryRecord(
            filePath: "/tmp/visible.txt",
            fileName: "visible.txt",
            lastAction: .restored,
            lastUpdatedAt: Date(timeIntervalSince1970: 10),
            lastKnownStatus: .visible
        )

        let service = MockFileVisibilityService(
            statuses: [
                URL(fileURLWithPath: hiddenRecord.filePath): .hidden,
                URL(fileURLWithPath: visibleRecord.filePath): .visible,
            ]
        )
        let store = InMemoryHistoryStore(records: [visibleRecord, hiddenRecord])

        let viewModel = DropZoneViewModel(service: service, historyStore: store)

        #expect(viewModel.historyRecords.map(\.fileName) == ["hidden.txt", "visible.txt"])
    }

    @Test("handle dropped files persists only the latest record per path")
    func handleDroppedFilesPersistsLatestPerPath() {
        let url = URL(fileURLWithPath: "/tmp/demo.txt")
        let oldRecord = HistoryRecord(
            filePath: url.path,
            fileName: "demo.txt",
            lastAction: .restored,
            lastUpdatedAt: Date(timeIntervalSince1970: 10),
            lastKnownStatus: .visible
        )
        let service = MockFileVisibilityService(
            toggleResults: [
                ToggleResult(url: url, action: .hidden, isSuccess: true, failureReason: nil),
            ],
            statuses: [url: .hidden]
        )
        let store = InMemoryHistoryStore(records: [oldRecord])

        let viewModel = DropZoneViewModel(service: service, historyStore: store)
        viewModel.handleDroppedFiles([url])

        #expect(viewModel.historyRecords.count == 1)
        #expect(viewModel.historyRecords.first?.lastAction == .hidden)
        #expect(viewModel.historyRecords.first?.lastKnownStatus == .hidden)
        #expect(store.savedRecords.count == 1)
    }

    @Test("restore action unhides a hidden history item and persists the update")
    func restoreActionUpdatesHistory() {
        let url = URL(fileURLWithPath: "/tmp/restore-me.txt")
        let record = HistoryRecord(
            filePath: url.path,
            fileName: "restore-me.txt",
            lastAction: .hidden,
            lastUpdatedAt: Date(timeIntervalSince1970: 10),
            lastKnownStatus: .hidden
        )

        let service = MockFileVisibilityService(
            toggleResults: [
                ToggleResult(url: url, action: .restored, isSuccess: true, failureReason: nil),
            ],
            statuses: [url: .hidden]
        )
        let store = InMemoryHistoryStore(records: [record])
        let viewModel = DropZoneViewModel(service: service, historyStore: store)

        service.statuses[url] = .hidden
        viewModel.restore(record)

        #expect(viewModel.historyRecords.first?.lastKnownStatus == .visible)
        #expect(viewModel.historyRecords.first?.lastAction == .restored)
        #expect(viewModel.results.first?.action == .restored)
    }

    @Test("search filters history records by filename while keeping hidden matches")
    func searchFiltersHistoryByFilename() {
        let hiddenRecord = HistoryRecord(
            filePath: "/tmp/草莓订单管理系统.app",
            fileName: "草莓订单管理系统.app",
            lastAction: .hidden,
            lastUpdatedAt: Date(timeIntervalSince1970: 20),
            lastKnownStatus: .hidden
        )
        let visibleRecord = HistoryRecord(
            filePath: "/tmp/主业助手.app",
            fileName: "主业助手.app",
            lastAction: .restored,
            lastUpdatedAt: Date(timeIntervalSince1970: 10),
            lastKnownStatus: .visible
        )

        let viewModel = DropZoneViewModel(
            service: MockFileVisibilityService(
                statuses: [
                    URL(fileURLWithPath: hiddenRecord.filePath): .hidden,
                    URL(fileURLWithPath: visibleRecord.filePath): .visible,
                ]
            ),
            historyStore: InMemoryHistoryStore(records: [hiddenRecord, visibleRecord])
        )

        viewModel.searchText = "草莓"

        #expect(viewModel.filteredHistoryRecords.map(\.fileName) == ["草莓订单管理系统.app"])
    }
}

private final class MockFileVisibilityService: FileVisibilityServing {
    var toggleResults: [ToggleResult]
    var statuses: [URL: VisibilityState]

    init(toggleResults: [ToggleResult] = [], statuses: [URL: VisibilityState] = [:]) {
        self.toggleResults = toggleResults
        self.statuses = statuses
    }

    func toggleVisibility(for urls: [URL]) -> [ToggleResult] {
        if !toggleResults.isEmpty {
            for result in toggleResults where result.isSuccess {
                statuses[result.url] = result.action == .hidden ? .hidden : .visible
            }

            return toggleResults
        }

        return urls.map { url in
            let nextState: VisibilityState = statuses[url] == .hidden ? .visible : .hidden
            statuses[url] = nextState
            return ToggleResult(
                url: url,
                action: nextState == .hidden ? .hidden : .restored,
                isSuccess: true,
                failureReason: nil
            )
        }
    }

    func currentVisibilityState(for url: URL) -> VisibilityState {
        statuses[url] ?? .missing
    }
}

private final class InMemoryHistoryStore: HistoryStoring {
    var records: [HistoryRecord]
    var savedRecords: [HistoryRecord] = []

    init(records: [HistoryRecord]) {
        self.records = records
    }

    func load() throws -> [HistoryRecord] {
        records
    }

    func save(_ records: [HistoryRecord]) throws {
        self.records = records
        self.savedRecords = records
    }
}
