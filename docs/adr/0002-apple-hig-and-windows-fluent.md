# ADR 0002: Apple macOS HIG and Windows 11 Fluent Design Parity

## Status

Accepted. On the Mac, native screens replace the web ones one at a time: see [ADR 0004](0004-native-mac-interface.md).

## Context

Verso serves both technical users managing large media folders and non-technical users (including seniors organizing decades of scanned paper photos) on macOS and Windows 11. The interface must feel native on each operating system rather than forcing macOS chrome onto Windows or vice versa.

## Decision

1. **Appearance & Accessibility**: Provide Light and Dark semantic color tokens and high contrast overrides in `apps/web/src/styles/tokens.css`. Each app gives its web view the appearance that the person chose, so every value is written once. Windows keeps the rose accent. A Mac uses the accent color of the person and neutral backgrounds; the lightness of the accent is limited so that text stays readable (WCAG AA).
2. **Platform Adaptation (`data-platform`)**:
   - **macOS (Apple HIG)**: `SF Pro` / `SF Mono` typography, a native `NSToolbar`, sidebar, menu bar and sheets around the shared photo views, `6px`/`10px`/`12px` radii, and `⌘` shortcuts owned by the menus.
   - **Windows 11 (Fluent 2)**: `Segoe UI Variable` / `Cascadia Code` typography, `0px` leading inset (native right-side caption controls), Fluent `4px`/`8px` radii, `Ctrl` shortcuts, and consistent `CommandBar` / `NavigationView` structure.
3. **Non-Destructive Clarity**: Destructive actions never receive primary button styling; batch metadata fields left blank never overwrite existing values; every rename and metadata batch supports 1-click Undo.
