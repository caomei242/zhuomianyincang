import Foundation

enum VisibilityState: String, Codable, Equatable {
    case hidden
    case visible
    case missing
}

struct HistoryRecord: Codable, Identifiable, Equatable {
    let filePath: String
    var fileName: String
    var lastAction: ToggleAction
    var lastUpdatedAt: Date
    var lastKnownStatus: VisibilityState

    var id: String {
        filePath
    }

    var url: URL {
        URL(fileURLWithPath: filePath)
    }
}
