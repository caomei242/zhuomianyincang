import Observation
import Foundation

@MainActor
@Observable
final class DropZoneViewModel {
    var isDropTargeted = false
    var results: [ToggleResult] = []
    var summary: ToggleSummary?
    var historyRecords: [HistoryRecord] = []
    var searchText = ""

    private let service: FileVisibilityServing
    private let historyStore: HistoryStoring

    init(
        service: FileVisibilityServing = FileVisibilityService(),
        historyStore: HistoryStoring = JSONHistoryStore()
    ) {
        self.service = service
        self.historyStore = historyStore
        loadHistory()
        refreshHistoryStatuses()
    }

    var hasResults: Bool {
        !results.isEmpty
    }

    var summaryMessage: String {
        summary?.message ?? "把文件或文件夹拖进来，就能在隐藏和显示之间切换。"
    }

    var desktopHint: String {
        "为整理桌面而设计，也支持处理其他位置的文件和文件夹。"
    }

    var filteredHistoryRecords: [HistoryRecord] {
        let query = searchText.trimmingCharacters(in: .whitespacesAndNewlines)

        guard !query.isEmpty else {
            return historyRecords
        }

        return historyRecords.filter { record in
            record.fileName.localizedCaseInsensitiveContains(query) ||
            record.filePath.localizedCaseInsensitiveContains(query)
        }
    }

    func handleDroppedFiles(_ urls: [URL]) {
        let uniqueURLs = Array(Set(urls.map(\.standardizedFileURL))).sorted { $0.path < $1.path }

        guard !uniqueURLs.isEmpty else {
            return
        }

        let toggleResults = service.toggleVisibility(for: uniqueURLs)
        apply(toggleResults)
    }

    func restore(_ record: HistoryRecord) {
        let currentStatus = service.currentVisibilityState(for: record.url)

        switch currentStatus {
        case .hidden:
            apply(service.toggleVisibility(for: [record.url]))
        case .visible:
            updateHistoryStatus(for: record.url, status: .visible, action: .restored)
            results = [ToggleResult(url: record.url, action: .restored, isSuccess: true, failureReason: nil)]
            summary = ToggleSummary(results: results)
        case .missing:
            updateHistoryStatus(for: record.url, status: .missing, action: record.lastAction)
            results = [ToggleResult(url: record.url, action: .none, isSuccess: false, failureReason: .fileNotFound)]
            summary = ToggleSummary(results: results)
        }
    }

    private func apply(_ toggleResults: [ToggleResult]) {
        results = toggleResults
        summary = ToggleSummary(results: toggleResults)
        mergeHistory(with: toggleResults)
    }

    private func loadHistory() {
        historyRecords = (try? historyStore.load()) ?? []
    }

    private func refreshHistoryStatuses() {
        guard !historyRecords.isEmpty else {
            return
        }

        var refreshed = historyRecords

        for index in refreshed.indices {
            refreshed[index].lastKnownStatus = service.currentVisibilityState(for: refreshed[index].url)
        }

        historyRecords = sortHistory(refreshed)
        persistHistory()
    }

    private func mergeHistory(with toggleResults: [ToggleResult]) {
        var merged = historyRecords

        for result in toggleResults {
            let status: VisibilityState
            if result.isSuccess {
                status = result.action == .hidden ? .hidden : .visible
            } else if result.failureReason == .fileNotFound {
                status = .missing
            } else {
                status = service.currentVisibilityState(for: result.url)
            }

            let newRecord = HistoryRecord(
                filePath: result.url.path,
                fileName: result.url.lastPathComponent,
                lastAction: result.action,
                lastUpdatedAt: Date(),
                lastKnownStatus: status
            )

            if let index = merged.firstIndex(where: { $0.filePath == newRecord.filePath }) {
                merged[index] = newRecord
            } else {
                merged.append(newRecord)
            }
        }

        historyRecords = sortHistory(merged)
        persistHistory()
    }

    private func updateHistoryStatus(for url: URL, status: VisibilityState, action: ToggleAction) {
        var updated = historyRecords

        if let index = updated.firstIndex(where: { $0.filePath == url.path }) {
            updated[index].lastKnownStatus = status
            updated[index].lastAction = action
            updated[index].lastUpdatedAt = Date()
        } else {
            updated.append(
                HistoryRecord(
                    filePath: url.path,
                    fileName: url.lastPathComponent,
                    lastAction: action,
                    lastUpdatedAt: Date(),
                    lastKnownStatus: status
                )
            )
        }

        historyRecords = sortHistory(updated)
        persistHistory()
    }

    private func sortHistory(_ records: [HistoryRecord]) -> [HistoryRecord] {
        records.sorted { lhs, rhs in
            let lhsRank = sortRank(for: lhs.lastKnownStatus)
            let rhsRank = sortRank(for: rhs.lastKnownStatus)

            if lhsRank != rhsRank {
                return lhsRank < rhsRank
            }

            return lhs.lastUpdatedAt > rhs.lastUpdatedAt
        }
    }

    private func sortRank(for status: VisibilityState) -> Int {
        switch status {
        case .hidden:
            0
        case .visible:
            1
        case .missing:
            2
        }
    }

    private func persistHistory() {
        try? historyStore.save(historyRecords)
    }
}
