# ADR 0002: Apple macOS HIG and Windows 11 Fluent Design Parity

## Status

Accepted. On the Mac, native screens replace the web ones one at a time: see [ADR 0004](0004-native-mac-interface.md).

## Context

Verso serves both technical users managing large media folders and non-technical users (including seniors organizing decades of scanned paper photos) on macOS and Windows 11. The interface must feel native on each operating system rather than forcing macOS chrome onto Windows or vice versa.

## Decision

1. **Appearance & Accessibility**: Provide Light and Dark semantic color tokens and high contrast overrides in `apps/web/src/styles/tokens.css`. On Windows, the person can choose the appearance, the language and the size of the text in the settings of Verso. The Mac app has no setting for what macOS already decides: it is light or dark like the Mac, and its language is the one of the Mac, or the one chosen for Verso in System Settings (`MacLanguage.swift`). It keeps the size of the text, because macOS has no Dynamic Type and its own setting only reaches some apps. The person chooses the accent color in the settings of Verso, among the eight of macOS. Without a choice, a Mac follows its System Settings and Windows keeps the rose accent. On Windows, each color has darker values for fills and texts, so that text stays readable (WCAG AA): `contrast.test.ts` checks them all. On a Mac, AppKit has no documented way to give one app its own accent: `AccentColor.swift` writes `AppleAccentColor` in the settings of Verso only. If a later macOS ignores it, Verso follows the color of the Mac again. The logo follows the same choice while Verso is open: `NSApplication.applicationIconImage` in the Dock, and the icon of the window and of the tray on Windows. The file of the app always keeps the rose logo: a Mac app that gives itself another icon changes its own bundle, which then fails the strict check of its signature.
2. **Platform Adaptation (`data-platform`)**:
   - **macOS (Apple HIG)**: `SF Pro` / `SF Mono` typography, a native `NSToolbar`, sidebar, menu bar and sheets around the shared photo views, `6px`/`10px`/`12px` radii, and `⌘` shortcuts owned by the menus.
   - **Windows 11 (Fluent 2)**: `Segoe UI Variable` / `Cascadia Code` typography, `0px` leading inset (native right-side caption controls), Fluent `4px`/`8px` radii, `Ctrl` shortcuts, and consistent `CommandBar` / `NavigationView` structure.
3. **Non-Destructive Clarity**: Destructive actions never receive primary button styling; batch metadata fields left blank never overwrite existing values; every rename and metadata batch supports 1-click Undo.
