// swift-tools-version: 6.3
// The swift-tools-version declares the minimum version of Swift required to build this package.

import PackageDescription

let package = Package(
    name: "DesktopFileHider",
    platforms: [
        .macOS(.v14),
    ],
    products: [
        .executable(
            name: "DesktopFileHider",
            targets: ["DesktopFileHider"]
        ),
    ],
    targets: [
        .executableTarget(
            name: "DesktopFileHider"
        ),
        .testTarget(
            name: "DesktopFileHiderTests",
            dependencies: ["DesktopFileHider"]
        ),
    ],
    swiftLanguageModes: [.v6]
)
