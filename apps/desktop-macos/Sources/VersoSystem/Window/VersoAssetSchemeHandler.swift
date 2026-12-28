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
