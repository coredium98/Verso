import AppKit
import Testing
import VersoSystem
import WebKit
@testable import VersoApp

@Suite("Dialogs of the interface in real sheets")
@MainActor
struct WebSheetsTests {
    private func waitUntil(_ condition: () -> Bool) async throws {
        for _ in 0..<100 where !condition() {
            try await Task.sleep(for: .milliseconds(50))
        }
    }

    @Test("Opens with the size of its content, follows it, stacks, and closes")
    func opensAndCloses() async throws {
        let sheets = WebSheets()
        let configuration = WKWebViewConfiguration()
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = true
        configuration.userContentController.addScriptMessageHandler(
            sheets,
            contentWorld: .page,
            name: WebSheets.handlerName
        )
        let page = WKWebView(frame: NSRect(x: 0, y: 0, width: 900, height: 600), configuration: configuration)
        page.uiDelegate = sheets
        let window = NSWindow(contentRect: page.frame, styleMask: [.titled], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.contentView = page

        let open = """
        const sheet = window.open("about:blank");
        window.opened = [...(window.opened ?? []), sheet];
        await sheet.webkit.messageHandlers.sheet.postMessage({ width: 420, height: 200 });
        """
        _ = try await page.callAsyncJavaScript(open, contentWorld: .page)
        try await waitUntil { window.attachedSheet != nil }
        let sheet = try #require(window.attachedSheet)
        #expect(sheet.contentLayoutRect.size == NSSize(width: 420, height: 200))

        let grow = "await opened[0].webkit.messageHandlers.sheet.postMessage({ width: 420, height: 320 });"
        _ = try await page.callAsyncJavaScript(grow, contentWorld: .page)
        #expect(sheet.contentLayoutRect.size == NSSize(width: 420, height: 320))

        _ = try await page.callAsyncJavaScript(open, contentWorld: .page)
        try await waitUntil { sheet.attachedSheet != nil }
        #expect(window.frontmostSheet === sheet.attachedSheet)

        _ = try await page.callAsyncJavaScript("opened[1].close();", contentWorld: .page)
        try await waitUntil { sheet.attachedSheet == nil }
        #expect(window.frontmostSheet === sheet)

        sheets.closeAll()
        try await waitUntil { window.attachedSheet == nil }
        #expect(window.attachedSheet == nil)
    }

    @Test("Does not give a sheet to another address")
    func refusesOtherPages() async throws {
        let sheets = WebSheets()
        let configuration = WKWebViewConfiguration()
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = true
        let page = WKWebView(frame: NSRect(x: 0, y: 0, width: 300, height: 200), configuration: configuration)
        page.uiDelegate = sheets
        let window = NSWindow(contentRect: page.frame, styleMask: [.titled], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.contentView = page
        let isRefused = try await page.callAsyncJavaScript(
            "return window.open('data:text/html,hello') === null;",
            contentWorld: .page
        )
        #expect(isRefused as? Bool == true)
        #expect(window.attachedSheet == nil)
    }
}
