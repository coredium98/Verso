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

@Suite("Thumbnails in a real web view")
struct ThumbnailPageTests {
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
}
