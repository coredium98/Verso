import AppKit
import Foundation
import UniformTypeIdentifiers
import VersoMetadata
import WebKit

/// Serves static frontend assets over `verso://app/...` and bounded, disk-cached thumbnails over `verso://thumb?...`.
@MainActor
public final class VersoAssetSchemeHandler: NSObject, WKURLSchemeHandler {
    private let rootDirectory: URL
    private let thumbnailService: ThumbnailService
    private var activeTasks: [ObjectIdentifier: any WKURLSchemeTask] = [:]
    private var runningJobs: [ObjectIdentifier: Task<Void, Never>] = [:]

    public init(rootDirectory: URL, thumbnailService: ThumbnailService = .shared) {
        self.rootDirectory = rootDirectory.standardizedFileURL
        self.thumbnailService = thumbnailService
        super.init()
    }

    public func webView(_ webView: WKWebView, start urlSchemeTask: any WKURLSchemeTask) {
        guard let requestURL = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(URLError(.badURL))
            return
        }

        if requestURL.host == "thumb" {
            let comps = URLComponents(url: requestURL, resolvingAgainstBaseURL: false)
            let requestedSize = comps?.queryItems?.first(where: { $0.name == "size" })?.value.flatMap(Int.init) ?? 320
            let mtimeHint = comps?.queryItems?.first(where: { $0.name == "mtime" })?.value.flatMap(Int64.init) ?? 0
            let cropParam = comps?.queryItems?.first(where: { $0.name == "crop" })?.value
            guard var filePath = comps?.queryItems?.first(where: { $0.name == "path" })?.value,
                  !filePath.isEmpty else {
                urlSchemeTask.didFailWithError(URLError(.fileDoesNotExist))
                return
            }

            // Defense-in-depth: if any caller serialized spaces as `+` instead of `%20`, recover the real path safely.
            if !FileManager.default.fileExists(atPath: filePath), filePath.contains("+") {
                let spaceCandidate = filePath.replacingOccurrences(of: "+", with: " ")
                if FileManager.default.fileExists(atPath: spaceCandidate) {
                    filePath = spaceCandidate
                }
            }

            if let cached = thumbnailService.cachedInMemory(
                filePath: filePath,
                mtimeHint: mtimeHint,
                requestedSize: requestedSize,
                cropParam: cropParam
            ) {
                Self.finishJPEG(task: urlSchemeTask, requestURL: requestURL, data: cached, immutable: mtimeHint > 0)
                return
            }

            let taskID = ObjectIdentifier(urlSchemeTask as AnyObject)
            activeTasks[taskID] = urlSchemeTask
            let service = thumbnailService

            let job = Task.detached(priority: .utility) {
                let thumbData = await service.thumbnailJPEG(
                    forFilePath: filePath,
                    mtimeHint: mtimeHint,
                    requestedSize: requestedSize,
                    cropParam: cropParam
                )
                await MainActor.run { [weak self] in
                    guard let self else { return }
                    self.runningJobs.removeValue(forKey: taskID)
                    guard let task = self.activeTasks.removeValue(forKey: taskID) else {
                        return
                    }
                    guard let thumbData else {
                        task.didFailWithError(URLError(.fileDoesNotExist))
                        return
                    }
                    Self.finishJPEG(task: task, requestURL: requestURL, data: thumbData, immutable: mtimeHint > 0)
                }
            }
            runningJobs[taskID] = job
            return
        }

        var relativePath = requestURL.path
        if relativePath.isEmpty || relativePath == "/" {
            relativePath = "/index.html"
        }
        let trimmed = relativePath.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let candidateURL = rootDirectory.appendingPathComponent(trimmed).standardizedFileURL

        guard candidateURL.path.hasPrefix(rootDirectory.path),
              let data = try? Data(contentsOf: candidateURL) else {
            urlSchemeTask.didFailWithError(URLError(.fileDoesNotExist))
            return
        }

        let mimeType = Self.mimeType(forExtension: candidateURL.pathExtension)
        let response = URLResponse(
            url: requestURL,
            mimeType: mimeType,
            expectedContentLength: data.count,
            textEncodingName: "utf-8"
        )
        urlSchemeTask.didReceive(response)
        urlSchemeTask.didReceive(data)
        urlSchemeTask.didFinish()
    }

    public func webView(_ webView: WKWebView, stop urlSchemeTask: any WKURLSchemeTask) {
        let taskID = ObjectIdentifier(urlSchemeTask as AnyObject)
        activeTasks.removeValue(forKey: taskID)
        runningJobs.removeValue(forKey: taskID)?.cancel()
    }

    private static func finishJPEG(
        task: any WKURLSchemeTask,
        requestURL: URL,
        data: Data,
        immutable: Bool
    ) {
        let headers: [String: String] = immutable
            ? [
                "Content-Type": "image/jpeg",
                "Content-Length": "\(data.count)",
                "Cache-Control": "public, max-age=31536000, immutable",
            ]
            : [
                "Content-Type": "image/jpeg",
                "Content-Length": "\(data.count)",
            ]
        if let httpResponse = HTTPURLResponse(
            url: requestURL,
            statusCode: 200,
            httpVersion: "HTTP/1.1",
            headerFields: headers
        ) {
            task.didReceive(httpResponse)
        } else {
            task.didReceive(URLResponse(url: requestURL, mimeType: "image/jpeg", expectedContentLength: data.count, textEncodingName: nil))
        }
        task.didReceive(data)
        task.didFinish()
    }

    private static func mimeType(forExtension ext: String) -> String {
        switch ext.lowercased() {
        case "html": return "text/html"
        case "js", "mjs": return "text/javascript"
        case "css": return "text/css"
        case "json": return "application/json"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "woff2": return "font/woff2"
        default:
            if let utType = UTType(filenameExtension: ext), let mime = utType.preferredMIMEType {
                return mime
            }
            return "application/octet-stream"
        }
    }
}

/// Resolution of macOS System Settings -> Desktop & Dock -> "Double-click a window's title bar to".
public enum TitlebarDoubleClickAction: String, Sendable, Equatable {
    case zoom
    case minimize
    case none
}

/// WKWebView subclass enabling single-gesture interaction when Verso is an unfocused background window.
@MainActor
public final class VersoWebView: WKWebView {
    public override func acceptsFirstMouse(for event: NSEvent?) -> Bool {
        true
    }
}

/// Native AppKit content container view wrapping `WKWebView`.
/// Claims hit-testing for the top `36pt` titlebar inset (`mouseDownCanMoveWindow = true`) so AppKit's
/// native WindowServer mover drags the window with zero dead zone while leaving `NSThemeFrame` resize
/// edges and the 3 traffic-light buttons 100% native.
@MainActor
open class TitlebarHostContainerView: NSView {
    open override var mouseDownCanMoveWindow: Bool {
        true
    }

    open override func acceptsFirstMouse(for event: NSEvent?) -> Bool {
        true
    }

    open override func hitTest(_ point: NSPoint) -> NSView? {
        guard let win = window, !win.styleMask.contains(.fullScreen) else {
            return super.hitTest(point)
        }
        let local = convert(point, from: superview)
        guard bounds.contains(local) else {
            return nil
        }
        let fromTop = bounds.height - local.y
        if fromTop <= WindowSurfaceBehavior.nativeTitlebarStripHeightPt {
            return self
        }
        return super.hitTest(point)
    }

    open override func mouseDown(with event: NSEvent) {
        if event.clickCount == 2, let win = window {
            WindowSurfaceBehavior.performTitlebarDoubleClick(on: win)
            return
        }
        super.mouseDown(with: event)
    }
}

/// NSWindow subclass that records real mouse-down events without interfering with `super.sendEvent`
/// so deeper WebKit chrome surfaces (`.pane-topbar`, `.sidebar`, `.right-rail`) can initiate drags too.
@MainActor
public final class VersoWindow: NSWindow {
    public private(set) var lastLeftMouseDownEvent: NSEvent?
    private var dragAnchorInWindow: NSPoint = .zero
    private var isWebChromeDragActive = false

    public override func sendEvent(_ event: NSEvent) {
        switch event.type {
        case .leftMouseDown:
            lastLeftMouseDownEvent = event
            dragAnchorInWindow = event.locationInWindow
            isWebChromeDragActive = false

        case .leftMouseDragged:
            if isWebChromeDragActive && !styleMask.contains(.fullScreen) {
                let deltaX = event.locationInWindow.x - dragAnchorInWindow.x
                let deltaY = event.locationInWindow.y - dragAnchorInWindow.y
                var nextOrigin = NSPoint(
                    x: frame.origin.x + deltaX,
                    y: frame.origin.y + deltaY
                )
                if let visible = screen?.visibleFrame, visible.height >= frame.height {
                    let maxTopY = visible.maxY - frame.height
                    if nextOrigin.y > maxTopY {
                        nextOrigin.y = maxTopY
                    }
                }
                setFrameOrigin(nextOrigin)
                return
            }

        case .leftMouseUp:
            isWebChromeDragActive = false

        default:
            break
        }

        super.sendEvent(event)
    }

    @discardableResult
    public func beginChromeDrag() -> Bool {
        guard !styleMask.contains(.fullScreen),
              let downEvent = lastLeftMouseDownEvent else {
            return false
        }
        guard WindowSurfaceBehavior.isPointInsideDraggableInterior(
            pointInWindow: downEvent.locationInWindow,
            windowSize: frame.size
        ) else {
            return false
        }
        dragAnchorInWindow = downEvent.locationInWindow
        isWebChromeDragActive = true
        return true
    }
}

/// Apple macOS Human Interface Guidelines window & chrome surface behavior helper.
@MainActor
public enum WindowSurfaceBehavior {
    public static let resizePerimeterPt: CGFloat = 5
    public static let nativeTitlebarStripHeightPt: CGFloat = 36

    public static func configureManagedWindow(_ window: NSWindow, minSize: NSSize) {
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.isMovable = true
        window.isMovableByWindowBackground = true
        window.isReleasedWhenClosed = false
        window.collectionBehavior.insert(.fullScreenPrimary)
        window.minSize = minSize
    }

    public static func isPointInsideDraggableInterior(
        pointInWindow: NSPoint,
        windowSize: NSSize,
        borderPt: CGFloat = resizePerimeterPt
    ) -> Bool {
        guard windowSize.width > borderPt * 2, windowSize.height > borderPt * 2 else {
            return false
        }
        return pointInWindow.x > borderPt
            && pointInWindow.x < (windowSize.width - borderPt)
            && pointInWindow.y > borderPt
            && pointInWindow.y < (windowSize.height - borderPt)
    }

    public nonisolated static func resolveDoubleClickAction(
        applePreference: String?
    ) -> TitlebarDoubleClickAction {
        guard let raw = applePreference?.trimmingCharacters(in: .whitespacesAndNewlines),
              !raw.isEmpty else {
            return .zoom
        }
        switch raw.lowercased() {
        case "none", "false", "0":
            return .none
        case "minimize":
            return .minimize
        default:
            return .zoom
        }
    }

    @discardableResult
    public static func performTitlebarDoubleClick(
        on window: NSWindow,
        applePreference: String? = UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick")
    ) -> TitlebarDoubleClickAction {
        guard !window.styleMask.contains(.fullScreen) else {
            return .none
        }
        let action = resolveDoubleClickAction(applePreference: applePreference)
        switch action {
        case .zoom:
            window.performZoom(nil)
        case .minimize:
            window.performMiniaturize(nil)
        case .none:
            break
        }
        return action
    }
}
