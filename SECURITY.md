# Security Policy

## Local-First Privacy Guarantee

Verso is designed as a 100% local desktop application:

- Zero telemetry, analytics, crash reporting, or cloud sync.
- File renaming and metadata writes are atomic (write to temporary sibling file, then atomic replace) and preserve original image pixel streams without re-encoding.
- The only optional network request is OpenStreetMap Nominatim geocoding when the user actively types a place or landmark name in the Studio location search bar. Offline local city lookup works with zero network traffic.

## Reporting a Vulnerability

If you discover a security issue (such as path traversal, unsafe symlink handling, or unintended file overwrite), please open a private security advisory on GitHub rather than a public issue.
