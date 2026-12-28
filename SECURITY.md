# Security Policy

## Local-First Privacy Guarantee

Verso works on the computer of the person. Photos, and what Verso finds in them, are never sent anywhere:

- Zero telemetry, analytics, crash reporting, or cloud sync.
- File renaming and metadata writes are atomic (write to temporary sibling file, then atomic replace) and preserve original image pixel streams without re-encoding.
- Verso makes two kinds of network requests, and neither contains a photo or its metadata:
  - The text typed in the place search goes to OpenStreetMap Nominatim. The offline list of cities works without it.
  - The update check asks the GitHub API for the latest version, when the app opens and on request. The automatic check can be turned off in the settings.

## Reporting a Vulnerability

If you discover a security issue (such as path traversal, unsafe symlink handling, or unintended file overwrite), please open a private security advisory on GitHub rather than a public issue.
