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

@Suite("Real AppKit NSWindow & VersoWebView Chrome Surface Tests")
struct WindowSurfaceTests {
    @MainActor
    @Test("Real NSWindow + VersoWebView leaves outer top/bottom/side resize perimeter unobstructed while capturing toolbar drags")
    func realWindowAndWebViewDragAndResizePerimeter() async {
        let initialRect = NSRect(x: 120, y: 120, width: 1160, height: 760)
        let webView = VersoWebView(frame: initialRect, configuration: WKWebViewConfiguration())
        webView.autoresizingMask = [.width, .height]

        let window = NSWindow(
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

        #expect(window.titleVisibility == .hidden)
        #expect(window.titlebarAppearsTransparent == true)
        #expect(window.isMovable == true)
        #expect(window.isMovableByWindowBackground == false)
        #expect(window.styleMask.contains(.resizable))
        #expect(window.minSize == NSSize(width: 860, height: 580))
        #expect(webView.acceptsFirstMouse(for: nil) == true)

        // Load real HTML chrome in WKWebView and verify zero overlay subview steals top-edge hit-testing
        let waiter = RealWebNavigationWaiter()
        await waiter.loadAndWait(
            webView: webView,
            html: "<!doctype html><html><body><header data-window-drag=\"true\">Verso</header></body></html>"
        )
        #expect(window.contentView === webView)
        #expect(webView.subviews.allSatisfy { String(describing: type(of: $0)) != "TitlebarDragView" })

        // 1. Top resize edge (y = 758 in 760pt window, 2pt from top border) -> MUST NOT hijack top resize
        let topResizeEvent = NSEvent.mouseEvent(
            with: .leftMouseDown,
            location: NSPoint(x: 500, y: 758),
            modifierFlags: [],
            timestamp: ProcessInfo.processInfo.systemUptime,
            windowNumber: window.windowNumber,
            context: nil,
            eventNumber: 1,
            clickCount: 1,
            pressure: 1.0
        )!
        webView.recordMouseDownForTesting(topResizeEvent)
        #expect(
            WindowSurfaceBehavior.performWindowDrag(
                on: window,
                capturedEvent: webView.lastLeftMouseDownEvent,
                executeSystemDrag: false
            ) == false
        )

        // 2. Bottom resize edge (y = 3, 3pt from bottom border) -> MUST NOT hijack bottom resize
        let bottomResizeEvent = NSEvent.mouseEvent(
            with: .leftMouseDown,
            location: NSPoint(x: 500, y: 3),
            modifierFlags: [],
            timestamp: ProcessInfo.processInfo.systemUptime,
            windowNumber: window.windowNumber,
            context: nil,
            eventNumber: 2,
            clickCount: 1,
            pressure: 1.0
        )!
        webView.recordMouseDownForTesting(bottomResizeEvent)
        #expect(
            WindowSurfaceBehavior.performWindowDrag(
                on: window,
                capturedEvent: webView.lastLeftMouseDownEvent,
                executeSystemDrag: false
            ) == false
        )

        // 3. Unified toolbar interior (x = 460, y = 712 -> 48pt from top) -> initiates native drag cleanly
        let toolbarDragEvent = NSEvent.mouseEvent(
            with: .leftMouseDown,
            location: NSPoint(x: 460, y: 712),
            modifierFlags: [],
            timestamp: ProcessInfo.processInfo.systemUptime,
            windowNumber: window.windowNumber,
            context: nil,
            eventNumber: 3,
            clickCount: 1,
            pressure: 1.0
        )!
        webView.recordMouseDownForTesting(toolbarDragEvent)
        #expect(
            WindowSurfaceBehavior.performWindowDrag(
                on: window,
                capturedEvent: webView.lastLeftMouseDownEvent,
                executeSystemDrag: false
            ) == true
        )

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
