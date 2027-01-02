import AppKit
import Foundation
import Testing
@testable import VersoMetadata
@testable import VersoApp

/// The native Organization screen on a real folder. The shared core names, counts and undoes.
@Suite("Organization of a folder", .serialized)
@MainActor
struct OrganizeTests {
    private func showOrganization(of archive: Archive) async throws -> OrganizeModel {
        archive.controller.selectTab(.organize)
        let organize = archive.controller.organize
        try await until { organize.folder != nil }
        // The table takes the place of the spinner, also when the folders were known before the screen opened.
        try await until { find(NSTableView.self, in: self.screen(of: archive)) != nil }
        return organize
    }

    private func screen(of archive: Archive) -> NSView? {
        let content = archive.controller.window?.contentViewController?.children.first { $0 is MainContentController }
        return (content as? MainContentController)?.organize.view
    }

    private func subfolder(_ organize: OrganizeModel, _ path: String) -> NamingRules.Subfolder? {
        organize.all.first { $0.relativePath == path }
    }

    @Test("Lists the subfolders in a native table, with their panel, and finds one")
    func listsSubfolders() async throws {
        try await withArchive(["B/a.jpg", "C/Lake-1.jpg", "C/Lake-2.jpg", "C/Deep/d.jpg"]) { archive in
            let controller = archive.controller
            let organize = try await showOrganization(of: archive)
            let split = try #require(controller.window?.contentViewController as? NSSplitViewController)
            #expect(controller.model.screen == .organize)
            #expect(split.splitViewItems.last?.isCollapsed == !controller.model.showsInspector)
            #expect(archive.browser.selection.isEmpty && !controller.canRun(.trash))
            #expect(organize.shown.map(\.relativePath) == ["B", "C", "C/Deep"])
            #expect(subfolder(organize, "C")?.effectivePrefix == "Lake")
            #expect(subfolder(organize, "C")?.nextSequencePreview == "Lake-3")
            try await until { find(NSTableView.self, in: controller.window?.contentView?.superview) != nil }

            // Nothing gets a number before the person asks.
            let lake = try #require(subfolder(organize, "C"))
            #expect(organize.nextName(in: lake) == nil)
            organize.change { $0.isEnabled = true }
            #expect(organize.nextName(in: lake) == "Lake-3")

            organize.search = "lak"
            #expect(organize.shown.map(\.relativePath) == ["C"])
            organize.search = ""
            organize.change("B") { $0.isPaused = true }
            organize.filter = .paused
            #expect(organize.shown.map(\.relativePath) == ["B"])

            // The sidebar keeps one subfolder, and the panel describes it.
            controller.selectFolder("\(archive.ruleID)/B")
            organize.filter = .all
            #expect(organize.shown.map(\.relativePath) == ["B"])
            #expect(organize.subfolder?.relativePath == "B")
        }
    }

    @Test("A choice shows at once, and the core keeps it")
    func savesSettings() async throws {
        try await withArchive(["B/a.jpg"]) { archive in
            let organize = try await showOrganization(of: archive)
            organize.change("B") { $0.customPrefix = "Chalet" }
            organize.change("B") { $0.counterScopeOverride = .perFolder }
            organize.change { ($0.separator, $0.zeroPadDigits) = ("_", 3) }
            #expect(subfolder(organize, "B")?.own.counterScopeOverride == .perFolder)
            #expect(organize.folder?.settings.zeroPadDigits == 3)
            try await until { subfolder(organize, "B")?.nextSequencePreview == "Chalet_001" }
            #expect(subfolder(organize, "B")?.own == .init(customPrefix: "Chalet", counterScopeOverride: .perFolder))

            organize.change("B") { $0.customPrefix = "B" }
            try await until { subfolder(organize, "B")?.effectivePrefix == "B" }
            #expect(subfolder(organize, "B")?.own.customPrefix == "", "The name of the folder is the automatic one")
            organize.reset("B")
            try await until { subfolder(organize, "B")?.own.isDefault == true }

            organize.change { $0.targetMode = .directFolder }
            organize.name(try #require(organize.folder), "Rome")
            try await until { organize.folder?.directNextSequencePreview == "Rome_001" }
            #expect(organize.subfolder == nil)
        }
    }

    @Test("Opens the photos without a number, and comes back")
    func opensUnnumbered() async throws {
        try await withArchive(["B/B-1.jpg", "B/old.jpg", "B/Deep/other.jpg", "top.jpg"]) { archive in
            let controller = archive.controller
            let organize = try await showOrganization(of: archive)
            let item = try #require(controller.model.folders.first)
            #expect(!item.numbersNewPhotos && subfolder(organize, "B")?.unnumberedFileCount == 0)
            controller.run(.numberNew, on: item)
            try await until { subfolder(organize, "B")?.unnumberedFileCount == 1 }
            controller.open(.unnumbered("B"))
            #expect(controller.model.screen == .photos && controller.canGoBack)
            try await until { archive.names == ["old.jpg"] }
            #expect(controller.window?.title == "B · Without a Number")
            controller.goBack()
            #expect(controller.model.screen == .organize)

            organize.change { $0.targetMode = .directFolder }
            try await until { organize.folder?.directUnnumberedCount == 1 }
            controller.open(.unnumbered(""))
            try await until { archive.names == ["top.jpg"] }
            controller.selectTab(.organize)
            #expect(controller.model.openPart == nil)
        }
    }

    @Test("Each renamed photo can take its name back, and the list can be cleared")
    func undoesOneName() async throws {
        try await withArchive(["B/a.jpg", "B/b.jpg"]) { archive in
            let controller = archive.controller
            let organize = try await showOrganization(of: archive)
            await archive.daemon.folders.change(
                "executeNumberExisting", ["ruleID": archive.ruleID, "relativeSubfolderPath": "B"]
            )
            try await until { organize.activity.count == 2 }
            let latest = try #require(organize.activity.first { $0.originalFilename == "a.jpg" })
            #expect(latest.name == "B-1.jpg")
            #expect(latest.date.map(Calendar.current.isDateInToday) == true)
            #expect(!controller.canQuickLook)
            (controller.model.showsInspector, organize.part, organize.selectedActivity) = (true, .activity, latest.id)
            #expect(controller.canQuickLook)

            organize.undo(latest)
            try await until { organize.activity.map(\.originalFilename) == ["b.jpg"] }
            #expect(FileManager.default.fileExists(atPath: archive.path("B/a.jpg")))
            organize.clearActivity()
            try await until { organize.activity.isEmpty }
            #expect(FileManager.default.fileExists(atPath: archive.path("B/B-2.jpg")))
        }
    }

    @Test("A new subfolder is made from any screen, and chosen in the table")
    func createsSubfolder() async throws {
        try await withArchive(["B/a.jpg"]) { archive in
            let controller = archive.controller
            try await until { controller.canCreateSubfolder }
            controller.askForSubfolder()
            let content = try #require(controller.window?.contentViewController?.children.first { $0 is MainContentController })
            #expect(content.presentedViewControllers?.count == 1)
            let organize = try await showOrganization(of: archive)
            organize.createSubfolder(" Winter 1972 ")
            try await until { organize.subfolder?.relativePath == "Winter 1972" }
            var isFolder: ObjCBool = false
            #expect(FileManager.default.fileExists(atPath: archive.path("Winter 1972"), isDirectory: &isFolder) && isFolder.boolValue)
        }
    }
}
