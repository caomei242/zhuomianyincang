import SwiftUI
import UniformTypeIdentifiers

struct ContentView: View {
    @State private var viewModel = DropZoneViewModel()
    private let accentOrange = Color(red: 0.98, green: 0.39, blue: 0.10)
    private let accentGold = Color(red: 1.0, green: 0.76, blue: 0.25)
    private let surfaceTint = Color(red: 0.97, green: 0.95, blue: 0.91)

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                header
                dropZone
                resultsSection
                historySection
            }
            .padding(24)
        }
        .frame(minWidth: 620, minHeight: 760)
        .background(
            LinearGradient(
                colors: [Color.white, surfaceTint],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
        )
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("桌面文件隐藏器")
                .font(.system(size: 28, weight: .semibold))

            Text(viewModel.desktopHint)
                .font(.callout)
                .foregroundStyle(.secondary)
        }
    }

    private var dropZone: some View {
        VStack(spacing: 12) {
            ZStack {
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .fill(
                        LinearGradient(
                            colors: [accentGold.opacity(0.95), accentOrange.opacity(0.95)],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        )
                    )
                    .frame(width: 72, height: 60)
                    .shadow(color: accentOrange.opacity(0.2), radius: 16, y: 8)

                Image(systemName: "doc.fill")
                    .font(.system(size: 28, weight: .semibold))
                    .foregroundStyle(.white)
                    .offset(x: 4, y: -3)

                Image(systemName: "square.fill")
                    .font(.system(size: 14, weight: .bold))
                    .foregroundStyle(Color(red: 0.35, green: 0.62, blue: 1.0))
                    .offset(x: -22, y: 18)
            }

            Text("把文件或文件夹拖到这里")
                .font(.title3.weight(.semibold))

            Text("可见项目会被隐藏，已隐藏项目会恢复显示。")
                .font(.callout)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity, minHeight: 220)
        .background(dropZoneBackground)
        .overlay(dropZoneBorder)
        .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
        .onDrop(of: [UTType.fileURL], isTargeted: $viewModel.isDropTargeted, perform: handleDrop(providers:))
    }

    private var dropZoneBackground: some View {
        RoundedRectangle(cornerRadius: 24, style: .continuous)
            .fill(
                LinearGradient(
                    colors: viewModel.isDropTargeted
                        ? [accentGold.opacity(0.24), accentOrange.opacity(0.16)]
                        : [Color.white, surfaceTint.opacity(0.9)],
                    startPoint: .topLeading,
                    endPoint: .bottomTrailing
                )
            )
    }

    private var dropZoneBorder: some View {
        RoundedRectangle(cornerRadius: 24, style: .continuous)
            .strokeBorder(
                viewModel.isDropTargeted ? accentOrange : accentGold.opacity(0.8),
                style: StrokeStyle(lineWidth: 2, dash: [10, 8])
            )
    }

    private var resultsSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("最近一次处理")
                .font(.headline)

            Text(viewModel.summaryMessage)
                .font(.callout)
                .foregroundStyle(.secondary)

            if viewModel.hasResults {
                ScrollView {
                    LazyVStack(spacing: 10) {
                        ForEach(viewModel.results) { result in
                            ResultRow(result: result)
                        }
                    }
                }
                .frame(maxHeight: 220)
            } else {
                Text("还没有处理任何项目。")
                    .font(.callout)
                    .foregroundStyle(.secondary)
            }
        }
    }

    private var historySection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("历史记录")
                .font(.headline)

            Text("会自动保留每个文件或文件夹的最新状态，仍然隐藏的项目会排在前面。")
                .font(.callout)
                .foregroundStyle(.secondary)

            if viewModel.historyRecords.isEmpty {
                Text("还没有历史记录。先拖入一个文件试试。")
                    .font(.callout)
                    .foregroundStyle(.secondary)
            } else {
                TextField("搜索隐藏文件名或路径", text: $viewModel.searchText)
                    .textFieldStyle(.roundedBorder)

                if viewModel.filteredHistoryRecords.isEmpty {
                    Text("没有找到匹配的历史记录。")
                        .font(.callout)
                        .foregroundStyle(.secondary)
                }

                LazyVStack(spacing: 10) {
                    ForEach(viewModel.filteredHistoryRecords) { record in
                        HistoryRow(record: record, onRestore: { viewModel.restore(record) })
                    }
                }
            }
        }
    }

    private func handleDrop(providers: [NSItemProvider]) -> Bool {
        guard !providers.isEmpty else {
            return false
        }

        Task { @MainActor in
            let urls = await NSItemProvider.loadFileURLs(from: providers)
            viewModel.handleDroppedFiles(urls)
        }

        return true
    }
}

private struct ResultRow: View {
    let result: ToggleResult

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: iconName)
                .foregroundStyle(iconColor)
                .frame(width: 18)

            VStack(alignment: .leading, spacing: 4) {
                Text(result.url.lastPathComponent)
                    .lineLimit(1)

                Text(secondaryLine)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .textSelection(.enabled)
            }

            Spacer(minLength: 0)
        }
        .padding(12)
        .background(Color.secondary.opacity(0.08), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }

    private var iconName: String {
        if result.isSuccess {
            return result.action == .hidden ? "eye.slash.fill" : "eye.fill"
        }

        return "exclamationmark.triangle.fill"
    }

    private var iconColor: Color {
        if result.isSuccess {
            return result.action == .hidden ? .orange : .green
        }

        return .red
    }

    private var secondaryLine: String {
        if result.isSuccess {
            return result.action == .hidden ? "已在原路径隐藏。" : "已在原路径恢复显示。"
        }

        return result.failureReason?.message ?? "这个项目暂时无法更新。"
    }
}

private struct HistoryRow: View {
    let record: HistoryRecord
    let onRestore: () -> Void

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: statusIconName)
                .foregroundStyle(statusColor)
                .frame(width: 18)

            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(record.fileName)
                        .lineLimit(1)

                    Text(statusLabel)
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(statusColor)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3)
                        .background(statusColor.opacity(0.12), in: Capsule())
                }

                Text(record.filePath)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .textSelection(.enabled)
                    .lineLimit(2)

                Text("最近更新于 \(record.lastUpdatedAt.formatted(date: .abbreviated, time: .shortened))")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            Spacer(minLength: 0)

            actionButton
        }
        .padding(12)
        .background(Color.secondary.opacity(0.08), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }

    @ViewBuilder
    private var actionButton: some View {
        switch record.lastKnownStatus {
        case .hidden:
            Button("恢复") {
                onRestore()
            }
            .buttonStyle(.borderedProminent)
            .tint(.orange)
        case .visible:
            Text("已恢复")
                .font(.caption.weight(.semibold))
                .foregroundStyle(.secondary)
        case .missing:
            Text("文件不存在")
                .font(.caption.weight(.semibold))
                .foregroundStyle(.secondary)
        }
    }

    private var statusLabel: String {
        switch record.lastKnownStatus {
        case .hidden:
            "已隐藏"
        case .visible:
            "已显示"
        case .missing:
            "已丢失"
        }
    }

    private var statusIconName: String {
        switch record.lastKnownStatus {
        case .hidden:
            "eye.slash.fill"
        case .visible:
            "clock.arrow.circlepath"
        case .missing:
            "exclamationmark.triangle.fill"
        }
    }

    private var statusColor: Color {
        switch record.lastKnownStatus {
        case .hidden:
            .orange
        case .visible:
            .green
        case .missing:
            .red
        }
    }
}
