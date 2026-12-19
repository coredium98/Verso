import AppKit
import Foundation
import Testing
import VersoSystem
import WebKit

private final class RealWebNavigationWaiter: NSObject, WKNavigationDelegate {
    private var continuation: CheckedContinuation<Void, Never>?

    @MainActor
    func loadAndWait(webView: WKWebView, html: String) async {
        await withCheckedContinuation { (cont: CheckedContinuation<Void, Never>) in
            self.continuation = cont
            webView.navigationDelegate = self
            webView.loadHTMLString(html, baseURL: URL(string: "https://verso.local/"))
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        continuation?.resume()
        continuation = nil
    }
}

@Suite("Real AppKit VersoWindow & VersoWebView Chrome Surface Tests")
struct WindowSurfaceTests {
    @MainActor
    @Test("Real VersoWindow moves its actual frame on titlebar & chrome drags via window.sendEvent while protecting resize edges and traffic lights")
    func realVersoWindowMovesOnTitlebarAndChromeDrags() async {
        let initialRect = NSRect(x: 120, y: 90, width: 880, height: 580)
        let webView = VersoWebView(frame: NSRect(origin: .zero, size: initialRect.size), configuration: WKWebViewConfiguration())
        webView.autoresizingMask = [.width, .height]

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
        window.contentView = webView
        window.setFrame(initialRect, display: true)

        #expect(window.titleVisibility == .hidden)
        #expect(window.titlebarAppearsTransparent == true)
        #expect(window.isMovable == true)
        #expect(window.styleMask.contains(.resizable))
        #expect(webView.acceptsFirstMouse(for: nil) == true)

        let waiter = RealWebNavigationWaiter()
        await waiter.loadAndWait(
            webView: webView,
            html: "<!doctype html><html><body><header data-window-drag=\"true\">Verso</header></body></html>"
        )

        let startOrigin = window.frame.origin

        // 1. Top 5pt resize border (fromTop = 2pt -> y = 578) -> MUST NOT move window
        let topResizeDown = NSEvent.mouseEvent(
            with: .leftMouseDown,
            location: NSPoint(x: 500, y: 578),
            modifierFlags: [],
            timestamp: 1.0,
            windowNumber: window.windowNumber,
            context: nil,
            eventNumber: 1,
            clickCount: 1,
            pressure: 1.0
        )!
        let topResizeDrag = NSEvent.mouseEvent(
            with: .leftMouseDragged,
            location: NSPoint(x: 540, y: 540),
            modifierFlags: [],
            timestamp: 1.02,
            windowNumber: window.windowNumber,
            context: nil,
            eventNumber: 1,
            clickCount: 0,
            pressure: 1.0
        )!
        let topResizeUp = NSEvent.mouseEvent(
            with: .leftMouseUp,
            location: NSPoint(x: 540, y: 540),
            modifierFlags: [],
            timestamp: 1.04,
            windowNumber: window.windowNumber,
            context: nil,
            eventNumber: 1,
            clickCount: 1,
            pressure: 0.0
        )!
        window.sendEvent(topResizeDown)
        #expect(window.lastLeftMouseDownEvent != nil)
        window.sendEvent(topResizeDrag)
        window.sendEvent(topResizeUp)
        #expect(window.frame.origin == startOrigin)

        // 2. Traffic-light buttons region (x = 38, fromTop = 16pt -> y = 564) -> MUST NOT drag window
        let trafficDown = NSEvent.mouseEvent(
            with: .leftMouseDown,
            location: NSPoint(x: 38, y: 564),
            modifierFlags: [],
            timestamp: 2.0,
            windowNumber: window.windowNumber,
            context: nil,
            eventNumber: 2,
            clickCount: 1,
            pressure: 1.0
        )!
        let trafficDrag = NSEvent.mouseEvent(
            with: .leftMouseDragged,
            location: NSPoint(x: 98, y: 524),
            modifierFlags: [],
            timestamp: 2.02,
            windowNumber: window.windowNumber,
            context: nil,
            eventNumber: 2,
            clickCount: 0,
            pressure: 1.0
        )!
        let trafficUp = NSEvent.mouseEvent(
            with: .leftMouseUp,
            location: NSPoint(x: 98, y: 524),
            modifierFlags: [],
            timestamp: 2.04,
            windowNumber: window.windowNumber,
            context: nil,
            eventNumber: 2,
            clickCount: 1,
            pressure: 0.0
        )!
        window.sendEvent(trafficDown)
        window.sendEvent(trafficDrag)
        window.sendEvent(trafficUp)
        #expect(window.frame.origin == startOrigin)

        // 3. Top dark titlebar strip (x = 320, fromTop = 16pt -> y = 564) -> ACTUALLY MOVES window.frame.origin!
        let titlebarDown = NSEvent.mouseEvent(
            with: .leftMouseDown,
            location: NSPoint(x: 320, y: 564),
            modifierFlags: [],
            timestamp: 3.0,
            windowNumber: window.windowNumber,
            context: nil,
            eventNumber: 3,
            clickCount: 1,
            pressure: 1.0
        )!
        let titlebarDrag = NSEvent.mouseEvent(
            with: .leftMouseDragged,
            location: NSPoint(x: 395, y: 534),
            modifierFlags: [],
            timestamp: 3.02,
            windowNumber: window.windowNumber,
            context: nil,
            eventNumber: 3,
            clickCount: 0,
            pressure: 1.0
        )!
        let titlebarUp = NSEvent.mouseEvent(
            with: .leftMouseUp,
            location: NSPoint(x: 395, y: 534),
            modifierFlags: [],
            timestamp: 3.04,
            windowNumber: window.windowNumber,
            context: nil,
            eventNumber: 3,
            clickCount: 1,
            pressure: 0.0
        )!
        window.sendEvent(titlebarDown)
        window.sendEvent(titlebarDrag)
        window.sendEvent(titlebarUp)

        let afterTitlebarOrigin = window.frame.origin
        #expect(afterTitlebarOrigin.x == startOrigin.x + 75)
        #expect(afterTitlebarOrigin.y == startOrigin.y - 30)

        // 4. Deeper toolbar / sidebar chrome drag below 34pt (x = 460, fromTop = 56pt -> y = 524)
        let toolbarDown = NSEvent.mouseEvent(
            with: .leftMouseDown,
            location: NSPoint(x: 460, y: 524),
            modifierFlags: [],
            timestamp: 4.0,
            windowNumber: window.windowNumber,
            context: nil,
            eventNumber: 4,
            clickCount: 1,
            pressure: 1.0
        )!
        window.sendEvent(toolbarDown)
        #expect(window.beginChromeDrag() == true)

        let toolbarDrag = NSEvent.mouseEvent(
            with: .leftMouseDragged,
            location: NSPoint(x: 420, y: 544),
            modifierFlags: [],
            timestamp: 4.02,
            windowNumber: window.windowNumber,
            context: nil,
            eventNumber: 4,
            clickCount: 0,
            pressure: 1.0
        )!
        let toolbarUp = NSEvent.mouseEvent(
            with: .leftMouseUp,
            location: NSPoint(x: 420, y: 544),
            modifierFlags: [],
            timestamp: 4.04,
            windowNumber: window.windowNumber,
            context: nil,
            eventNumber: 4,
            clickCount: 1,
            pressure: 0.0
        )!
        window.sendEvent(toolbarDrag)
        window.sendEvent(toolbarUp)

        #expect(window.frame.origin.x == afterTitlebarOrigin.x - 40)
        #expect(window.frame.origin.y == afterTitlebarOrigin.y + 20)

        window.close()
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
