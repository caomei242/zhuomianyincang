import Foundation

enum ToggleAction: String, Codable, Equatable {
    case hidden
    case restored
    case none
}

enum ToggleFailureReason: Equatable {
    case fileNotFound
    case permissionDenied
    case readOnlyVolume
    case unsupported
    case systemFailure(String)

    static func from(error: NSError) -> ToggleFailureReason {
        if error.domain == NSCocoaErrorDomain {
            switch error.code {
            case CocoaError.fileNoSuchFile.rawValue:
                return .fileNotFound
            case CocoaError.fileReadNoPermission.rawValue, CocoaError.fileWriteNoPermission.rawValue:
                return .permissionDenied
            case CocoaError.fileWriteVolumeReadOnly.rawValue:
                return .readOnlyVolume
            case CocoaError.fileWriteUnsupportedScheme.rawValue:
                return .unsupported
            default:
                break
            }
        }

        return .systemFailure(error.localizedDescription)
    }

    var message: String {
        switch self {
        case .fileNotFound:
            "这个项目已经不在原来的位置了。"
        case .permissionDenied:
            "macOS 不允许修改这个项目的隐藏状态。"
        case .readOnlyVolume:
            "这个项目位于只读位置，不能直接隐藏。请先把它复制到桌面、下载目录或应用程序文件夹后再试。"
        case .unsupported:
            "这个项目暂时不支持切换隐藏状态。"
        case let .systemFailure(description):
            description
        }
    }
}

struct ToggleResult: Identifiable, Equatable {
    let url: URL
    let action: ToggleAction
    let isSuccess: Bool
    let failureReason: ToggleFailureReason?

    var id: String {
        "\(url.path)-\(action.rawValue)-\(isSuccess)"
    }
}

struct ToggleSummary: Equatable {
    let hiddenCount: Int
    let restoredCount: Int
    let failedCount: Int

    init(results: [ToggleResult]) {
        hiddenCount = results.filter { $0.isSuccess && $0.action == .hidden }.count
        restoredCount = results.filter { $0.isSuccess && $0.action == .restored }.count
        failedCount = results.filter { !$0.isSuccess }.count
    }

    var message: String {
        "已隐藏 \(hiddenCount) 项，已恢复 \(restoredCount) 项，失败 \(failedCount) 项"
    }
}
