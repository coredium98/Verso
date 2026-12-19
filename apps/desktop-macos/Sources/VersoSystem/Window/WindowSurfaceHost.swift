import AppKit
import Foundation
import WebKit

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

/// NSWindow subclass that intercepts primary mouse gestures at the window boundary (`sendEvent`),
/// providing zero-latency native 120Hz dragging & double-click zoom on the top titlebar band while
/// preserving AppKit's outer resize borders, traffic lights, and deeper WebKit chrome drag regions.
@MainActor
public final class VersoWindow: NSWindow {
    public private(set) var lastLeftMouseDownEvent: NSEvent?
    private var dragAnchorInWindow: NSPoint = .zero
    private var isTitlebarDragArmed = false
    private var isWebChromeDragActive = false

    public override func sendEvent(_ event: NSEvent) {
        switch event.type {
        case .leftMouseDown:
            lastLeftMouseDownEvent = event
            dragAnchorInWindow = event.locationInWindow
            isWebChromeDragActive = false

            if !styleMask.contains(.fullScreen)
                && WindowSurfaceBehavior.isPointInNativeTitlebarStrip(
                    pointInWindow: event.locationInWindow,
                    windowSize: frame.size
                ) {
                if event.clickCount == 2 {
                    isTitlebarDragArmed = false
                    WindowSurfaceBehavior.performTitlebarDoubleClick(on: self)
                    return
                }
                isTitlebarDragArmed = true
                if event.cgEvent != nil {
                    performDrag(with: event)
                }
                return
            }
            isTitlebarDragArmed = false

        case .leftMouseDragged:
            if (isTitlebarDragArmed || isWebChromeDragActive) && !styleMask.contains(.fullScreen) {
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
            isTitlebarDragArmed = false
            isWebChromeDragActive = false

        default:
            break
        }

        super.sendEvent(event)
    }

    /// Invoked when the React UI detects primary `mousedown` on a `[data-window-drag="true"]` chrome surface
    /// below the top 34pt titlebar strip (e.g. unified toolbar, sidebar chrome, inspector header, empty state).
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
        if downEvent.cgEvent != nil {
            performDrag(with: downEvent)
        }
        return true
    }
}

/// Apple macOS Human Interface Guidelines window & chrome surface behavior helper.
@MainActor
public enum WindowSurfaceBehavior {
    /// Outer resize perimeter reserved strictly for AppKit edge and corner resizing.
    public static let resizePerimeterPt: CGFloat = 5
    /// Height of the top titlebar inset strip free of web controls (`--titlebar-top-inset: 36px`).
    public static let nativeTitlebarStripHeightPt: CGFloat = 34
    /// Horizontal width reserved at top-left for macOS close/minimize/zoom traffic-light widgets.
    public static let trafficLightsClearanceWidthPt: CGFloat = 78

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

    /// Returns `true` when `pointInWindow` is inside the top titlebar strip, clear of both
    /// the outer top/side resize borders and the top-left macOS traffic-light buttons.
    public static func isPointInNativeTitlebarStrip(
        pointInWindow: NSPoint,
        windowSize: NSSize
    ) -> Bool {
        guard isPointInsideDraggableInterior(pointInWindow: pointInWindow, windowSize: windowSize) else {
            return false
        }
        let fromTop = windowSize.height - pointInWindow.y
        guard fromTop <= nativeTitlebarStripHeightPt else {
            return false
        }
        if pointInWindow.x <= trafficLightsClearanceWidthPt {
            return false
        }
        return true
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
            return .zoom
        }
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
