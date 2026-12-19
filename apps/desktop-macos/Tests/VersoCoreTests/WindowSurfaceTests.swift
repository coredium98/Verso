import AppKit
import Foundation
import ImageIO
import Testing
import VersoMetadata
import VersoSystem
import WebKit

private final class RealWebNavigationWaiter: NSObject, WKNavigationDelegate {
    private var continuation: CheckedContinuation<Void, Never>?

    @MainActor
    func loadAndWait(webView: WKWebView, url: URL) async {
        await withCheckedContinuation { (cont: CheckedContinuation<Void, Never>) in
            self.continuation = cont
            webView.navigationDelegate = self
            webView.load(URLRequest(url: url))
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        continuation?.resume()
        continuation = nil
    }
}

@Suite("Real AppKit Window Hit-Testing & WKWebView TIFF Thumbnail Tests")
struct WindowSurfaceTests {
    @MainActor
    @Test("Real NSWindow + TitlebarHostContainerView hit-tests top 36pt to native movable view while preserving NSThemeFrame resize edges, traffic lights, and deeper chrome drag")
    func realAppKitHitTestingAndChromeDrag() throws {
        let initialRect = NSRect(x: 120, y: 90, width: 1160, height: 760)
        let container = TitlebarHostContainerView(frame: NSRect(origin: .zero, size: initialRect.size))
        container.autoresizingMask = [.width, .height]

        let webView = VersoWebView(
            frame: NSRect(origin: .zero, size: initialRect.size),
            configuration: WKWebViewConfiguration()
        )
        webView.autoresizingMask = [.width, .height]
        container.addSubview(webView)

        let window = VersoWindow(
            contentRect: initialRect,
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        WindowSurfaceBehavior.configureManagedWindow(
            window,
            minSize: NSSize(width: 860, height: 580)
        )
        window.contentView = container
        window.setFrame(initialRect, display: true)

        #expect(window.titleVisibility == .hidden)
        #expect(window.titlebarAppearsTransparent == true)
        #expect(window.isMovableByWindowBackground == true)

        let themeFrame = container.superview!

        // 1. Outer top & bottom resize borders hit NSThemeFrame directly
        let topResizeHit = themeFrame.hitTest(NSPoint(x: 500, y: 759.5))
        #expect(topResizeHit === themeFrame)
        let bottomResizeHit = themeFrame.hitTest(NSPoint(x: 500, y: 0.5))
        #expect(bottomResizeHit === themeFrame)

        // 2. Traffic-light widgets (close, minimize, zoom) retain native hit-testing across macOS versions
        for kind: NSWindow.ButtonType in [.closeButton, .miniaturizeButton, .zoomButton] {
            let button = try #require(window.standardWindowButton(kind))
            let buttonCenterInTheme = button.convert(
                NSPoint(x: button.bounds.midX, y: button.bounds.midY),
                to: themeFrame.superview
            )
            let widgetHit = themeFrame.hitTest(buttonCenterInTheme)
            #expect(widgetHit === button)
        }

        // 3. Entire top 36pt titlebar strip across sidebar, main pane, and inspector hit-tests to TitlebarHostContainerView with mouseDownCanMoveWindow == true
        for x in [140.0, 500.0, 1020.0] {
            for fromTop in [3.0, 18.0, 35.0] {
                let hit = themeFrame.hitTest(NSPoint(x: x, y: 760.0 - fromTop))
                #expect(hit === container)
                #expect(hit?.mouseDownCanMoveWindow == true)
            }
        }

        // 4. Below 36pt, hit-testing delegates directly to VersoWebView for interactive buttons/inputs
        let toolbarWebHit = themeFrame.hitTest(NSPoint(x: 500, y: 705))
        #expect(toolbarWebHit === webView)

        // 5. Deeper web chrome drag (below 36pt) moves window.frame.origin cleanly via VersoWindow
        let startOrigin = window.frame.origin
        let toolbarDown = NSEvent.mouseEvent(
            with: .leftMouseDown,
            location: NSPoint(x: 460, y: 700),
            modifierFlags: [],
            timestamp: 1.0,
            windowNumber: window.windowNumber,
            context: nil,
            eventNumber: 1,
            clickCount: 1,
            pressure: 1.0
        )!
        window.sendEvent(toolbarDown)
        #expect(window.beginChromeDrag() == true)

        let toolbarDrag = NSEvent.mouseEvent(
            with: .leftMouseDragged,
            location: NSPoint(x: 510, y: 675),
            modifierFlags: [],
            timestamp: 1.02,
            windowNumber: window.windowNumber,
            context: nil,
            eventNumber: 1,
            clickCount: 0,
            pressure: 1.0
        )!
        let toolbarUp = NSEvent.mouseEvent(
            with: .leftMouseUp,
            location: NSPoint(x: 510, y: 675),
            modifierFlags: [],
            timestamp: 1.04,
            windowNumber: window.windowNumber,
            context: nil,
            eventNumber: 1,
            clickCount: 1,
            pressure: 0.0
        )!
        window.sendEvent(toolbarDrag)
        window.sendEvent(toolbarUp)

        #expect(window.frame.origin.x == startOrigin.x + 50)
        #expect(window.frame.origin.y == startOrigin.y - 25)

        window.close()
    }

    @MainActor
    @Test("Real WKWebView renders verso://thumb JPEG thumbnails for .tif files inside folders with spaces and accents")
    func realWebViewLoadsTiffThumbnailWithSpacesInPath() async throws {
        let tempRoot = FileManager.default.temporaryDirectory
            .appendingPathComponent("verso-real-tiff-\(UUID().uuidString)", isDirectory: true)
        let webRoot = tempRoot.appendingPathComponent("web", isDirectory: true)
        let cacheRoot = tempRoot.appendingPathComponent("cache", isDirectory: true)
        let albumDir = tempRoot
            .appendingPathComponent("1 - Personnel/Numerisation photo/1980s/1980 - Vacance detox", isDirectory: true)
        try FileManager.default.createDirectory(at: webRoot, withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: cacheRoot, withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: albumDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempRoot) }

        // Write a real 120x90 TIFF image to disk inside a path with spaces
        let tiffURL = albumDir.appendingPathComponent("Vacance - 1985 - 001.tif")
        let colorSpace = CGColorSpaceCreateDeviceRGB()
        let ctx = CGContext(
            data: nil,
            width: 120,
            height: 90,
            bitsPerComponent: 8,
            bytesPerRow: 120 * 4,
            space: colorSpace,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        )!
        ctx.setFillColor(red: 0.82, green: 0.24, blue: 0.48, alpha: 1.0)
        ctx.fill(CGRect(x: 0, y: 0, width: 120, height: 90))
        let cgImg = ctx.makeImage()!
        let dest = CGImageDestinationCreateWithURL(tiffURL as CFURL, "public.tiff" as CFString, 1, nil)!
        CGImageDestinationAddImage(dest, cgImg, nil)
        #expect(CGImageDestinationFinalize(dest))

        // Encode using RFC 3986 percent-encoding (%20) matching buildThumbUrl() in TypeScript
        var allowed = CharacterSet.urlQueryAllowed
        allowed.remove(charactersIn: "+&=?#")
        let encodedPath = tiffURL.path.addingPercentEncoding(withAllowedCharacters: allowed)!
        let indexHTML = """
        <!doctype html>
        <html><body>
          <img id="t" src="verso://thumb?path=\(encodedPath)&size=360&mtime=1700000000" />
        </body></html>
        """
        try Data(indexHTML.utf8).write(to: webRoot.appendingPathComponent("index.html"))

        let thumbService = ThumbnailService(diskCacheDirectory: cacheRoot)
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(
            VersoAssetSchemeHandler(rootDirectory: webRoot, thumbnailService: thumbService),
            forURLScheme: "verso"
        )
        let webView = VersoWebView(frame: NSRect(x: 0, y: 0, width: 400, height: 300), configuration: config)

        let waiter = RealWebNavigationWaiter()
        await waiter.loadAndWait(webView: webView, url: URL(string: "verso://app/index.html")!)

        // Poll up to 2s for async detached thumbnail decode to finish inside WKWebView
        var naturalWidth = 0
        for _ in 0..<40 {
            if let w = try? await webView.evaluateJavaScript("document.getElementById('t').naturalWidth") as? Int,
               w > 0 {
                naturalWidth = w
                break
            }
            try await Task.sleep(nanoseconds: 50_000_000)
        }

        #expect(naturalWidth > 0)
    }

    @Test("Honors macOS AppleActionOnDoubleClick preference (Zoom/Fill, Minimize, None)")
    func titlebarDoubleClickPreferenceMapping() {
        #expect(WindowSurfaceBehavior.resolveDoubleClickAction(applePreference: nil) == .zoom)
        #expect(WindowSurfaceBehavior.resolveDoubleClickAction(applePreference: "Maximize") == .zoom)
        #expect(WindowSurfaceBehavior.resolveDoubleClickAction(applePreference: "Fill") == .zoom)
        #expect(WindowSurfaceBehavior.resolveDoubleClickAction(applePreference: "Minimize") == .minimize)
        #expect(WindowSurfaceBehavior.resolveDoubleClickAction(applePreference: "None") == .none)
    }
}
