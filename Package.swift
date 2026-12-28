// swift-tools-version: 6.0

import PackageDescription

// The shared Rust core is built by scripts/build-core.sh (`make core`) before the Swift targets.
let rustLibraryDirectory = "\(Context.packageDirectory)/target/release"

let package = Package(
    name: "Verso",
    platforms: [
        .macOS(.v14)
    ],
    products: [
        .library(name: "VersoMetadata", targets: ["VersoMetadata"]),
        .library(name: "VersoSystem", targets: ["VersoSystem"]),
        .executable(name: "Verso", targets: ["VersoApp"])
    ],
    targets: [
        .systemLibrary(
            name: "CVersoCore",
            path: "crates/verso-ffi/include"
        ),
        .target(
            name: "VersoMetadata",
            dependencies: ["CVersoCore"],
            path: "apps/desktop-macos/Sources/VersoMetadata",
            linkerSettings: [.unsafeFlags(["-L\(rustLibraryDirectory)"])]
        ),
        .target(
            name: "VersoSystem",
            dependencies: ["VersoMetadata"],
            path: "apps/desktop-macos/Sources/VersoSystem"
        ),
        .executableTarget(
            name: "VersoApp",
            dependencies: [
                "VersoMetadata",
                "VersoSystem"
            ],
            path: "apps/desktop-macos/Sources/VersoApp"
        ),
        .testTarget(
            name: "VersoCoreTests",
            dependencies: [
                "VersoApp",
                "VersoMetadata",
                "VersoSystem"
            ],
            path: "apps/desktop-macos/Tests/VersoCoreTests"
        )
    ]
)
