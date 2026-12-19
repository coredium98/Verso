// swift-tools-version: 6.0

import PackageDescription

let package = Package(
    name: "Verso",
    platforms: [
        .macOS(.v14)
    ],
    products: [
        .library(name: "VersoCore", targets: ["VersoCore"]),
        .library(name: "VersoMetadata", targets: ["VersoMetadata"]),
        .library(name: "VersoSystem", targets: ["VersoSystem"]),
        .executable(name: "Verso", targets: ["VersoApp"])
    ],
    targets: [
        .target(
            name: "VersoCore",
            path: "apps/desktop-macos/Sources/VersoCore"
        ),
        .target(
            name: "VersoMetadata",
            dependencies: ["VersoCore"],
            path: "apps/desktop-macos/Sources/VersoMetadata"
        ),
        .target(
            name: "VersoSystem",
            dependencies: ["VersoCore", "VersoMetadata"],
            path: "apps/desktop-macos/Sources/VersoSystem"
        ),
        .executableTarget(
            name: "VersoApp",
            dependencies: [
                "VersoCore",
                "VersoMetadata",
                "VersoSystem"
            ],
            path: "apps/desktop-macos/Sources/VersoApp"
        ),
        .testTarget(
            name: "VersoCoreTests",
            dependencies: [
                "VersoCore",
                "VersoMetadata",
                "VersoSystem"
            ],
            path: "apps/desktop-macos/Tests/VersoCoreTests"
        )
    ]
)
