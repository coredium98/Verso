import AppKit
import Foundation
import WebKit

/// Resolution of macOS System Settings -> Desktop & Dock -> "Double-click a window's title bar to".
public enum TitlebarDoubleClickAction: String, Sendable, Equatable {
    case zoom
    case minimize
    case none
}

/// WKWebView subclass that records synchronous primary mouse-down NSEvents on the UI process
/// and enables single-gesture background window dragging (`acceptsFirstMouse`).
@MainActor
public final class VersoWebView: WKWebView {
    public private(set) var lastLeftMouseDownEvent: NSEvent?

    public override func acceptsFirstMouse(for event: NSEvent?) -> Bool {
        true
    }

    public override func mouseDown(with event: NSEvent) {
        lastLeftMouseDownEvent = event
        super.mouseDown(with: event)
    }

    public func recordMouseDownForTesting(_ event: NSEvent) {
        lastLeftMouseDownEvent = event
    }
}

/// Apple macOS Human Interface Guidelines window & chrome surface behavior helper.
@MainActor
public enum WindowSurfaceBehavior {
    /// Outer resize perimeter reserved strictly for AppKit edge and corner resizing.
    public static let resizePerimeterPt: CGFloat = 6

    /// Configures a unified-toolbar macOS window so custom web chrome never collides with
    /// AppKit resize borders, traffic lights, or hidden ghost title labels.
    public static func configureManagedWindow(_ window: NSWindow, minSize: NSSize) {
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.isMovable = true
        window.isMovableByWindowBackground = false
        window.collectionBehavior.insert(.fullScreenPrimary)
        window.minSize = minSize
    }

    /// Returns `true` only when `pointInWindow` lies inside the window's interior and NOT on the
    /// outer top/bottom/left/right resize borders or corners.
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

    /// Maps macOS `AppleActionOnDoubleClick` UserDefaults value to the expected window action.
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
            // Covers "Maximize" and macOS Sequoia/27 "Fill"
            return .zoom
        }
    }

    /// Initiates a native 120Hz WindowServer drag session if the window is not in Fullscreen and
    /// the pointer is not sitting on a top/bottom/left/right resize edge.
    @discardableResult
    public static func performWindowDrag(
        on window: NSWindow,
        capturedEvent: NSEvent?,
        executeSystemDrag: Bool = true
    ) -> Bool {
        guard !window.styleMask.contains(.fullScreen) else {
            return false
        }

        let resolvedEvent: NSEvent? = {
            if let captured = capturedEvent, captured.type == .leftMouseDown {
                return captured
            }
            if let current = NSApp?.currentEvent, current.type == .leftMouseDown {
                return current
            }
            let loc = window.mouseLocationOutsideOfEventStream
            return NSEvent.mouseEvent(
                with: .leftMouseDown,
                location: loc,
                modifierFlags: [],
                timestamp: ProcessInfo.processInfo.systemUptime,
                windowNumber: window.windowNumber,
                context: nil,
                eventNumber: 0,
                clickCount: 1,
                pressure: 1.0
            )
        }()

        guard let dragEvent = resolvedEvent else {
            return false
        }

        let point = dragEvent.locationInWindow
        guard isPointInsideDraggableInterior(
            pointInWindow: point,
            windowSize: window.frame.size
        ) else {
            return false
        }

        if executeSystemDrag {
            window.performDrag(with: dragEvent)
        }
        return true
    }

    /// Performs the user's preferred macOS titlebar double-click action (Zoom/Fill, Minimize, or None).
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
