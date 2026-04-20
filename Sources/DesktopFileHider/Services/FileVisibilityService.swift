import Foundation

protocol FileVisibilityServing {
    func toggleVisibility(for urls: [URL]) -> [ToggleResult]
    func currentVisibilityState(for url: URL) -> VisibilityState
}

struct FileVisibilityService: FileVisibilityServing {
    func toggleVisibility(for urls: [URL]) -> [ToggleResult] {
        urls.map(toggleVisibility(for:))
    }

    func currentVisibilityState(for url: URL) -> VisibilityState {
        let resolvedURL = url.standardizedFileURL

        guard FileManager.default.fileExists(atPath: resolvedURL.path) else {
            return .missing
        }

        do {
            let isHidden = try resolvedURL.resourceValues(forKeys: [.isHiddenKey]).isHidden ?? false
            return isHidden ? .hidden : .visible
        } catch {
            return .missing
        }
    }

    private func toggleVisibility(for url: URL) -> ToggleResult {
        let resolvedURL = url.standardizedFileURL

        guard FileManager.default.fileExists(atPath: resolvedURL.path) else {
            return ToggleResult(
                url: resolvedURL,
                action: .none,
                isSuccess: false,
                failureReason: .fileNotFound
            )
        }

        do {
            let isCurrentlyHidden = try resolvedURL.resourceValues(forKeys: [.isHiddenKey]).isHidden ?? false
            let shouldHide = !isCurrentlyHidden

            var mutableURL = resolvedURL
            var resourceValues = URLResourceValues()
            resourceValues.isHidden = shouldHide
            try mutableURL.setResourceValues(resourceValues)

            return ToggleResult(
                url: resolvedURL,
                action: shouldHide ? .hidden : .restored,
                isSuccess: true,
                failureReason: nil
            )
        } catch {
            return ToggleResult(
                url: resolvedURL,
                action: .none,
                isSuccess: false,
                failureReason: mapFailureReason(for: error)
            )
        }
    }

    private func mapFailureReason(for error: Error) -> ToggleFailureReason {
        let nsError = error as NSError
        return ToggleFailureReason.from(error: nsError)
    }
}
