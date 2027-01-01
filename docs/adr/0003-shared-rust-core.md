# ADR 0003: One Shared Rust Core Behind Native Hosts

## Status

Accepted. Supersedes point 3 of [ADR 0001](0001-cross-platform-tauri-and-swift.md) and narrows point 2.

## Context

ADR 0001 planned a shared engine, but each host grew its own copy of the business logic: Swift for macOS and Rust for Windows. The two copies drifted. Exporting into the source folder was safe on macOS and destroyed originals on Windows, and lossless rotation only stayed lossless on macOS. Every new feature had to be written, tested, and debugged twice.

## Decision

1. **`crates/verso-core` owns every rule that does not depend on an operating system**: naming, planning, undo history, persisted state, the index database, clustering, metadata writing, export, and the folder-watching policy.
2. **Hosts are thin adapters.** `apps/desktop-macos` (Swift, AppKit) and `apps/desktop-tauri` (Rust, Tauri 2) own windows, menus, system dialogs, and platform services such as Vision, Contacts, Quick Look, and speech.
3. **The core never calls an operating system service directly.** It asks the host through a trait, so a missing capability is an explicit answer and never a silent stub.
4. **The Swift host reaches the core through a small C interface** that exchanges the JSON payloads already defined in `shared/schema`. Vectors, such as those of the faces, are base64 texts inside them. Results meant for the interface go through Swift without being decoded, so their fields are described only once, in Rust.
5. **ExifTool is bundled on both systems and is the only metadata writer.** Tests on Apple ImageIO showed silent failures: an existing capture date was not replaced and GPS was not written to HEIC files.
6. **The macOS code moves over one domain at a time.** The Swift copy of a domain is deleted in the same pull request that switches it to the core. No permanent duplicate is allowed.

## Adding a Feature

1. Add the command to `shared/schema/commands.json` and the TypeScript bridge when the interface of Windows uses it.
2. Implement it once in `crates/verso-core`, with its tests.
3. Touch a host only when the feature needs a system service. Add that service to the host trait and implement it on each system, or report it as unavailable.

## Consequences

- A fix or feature reaches macOS and Windows at the same time.
- Building the macOS app now requires the Rust toolchain.
- ExifTool runs through the `/usr/bin/perl` shipped with macOS. If Apple removes it, Verso will have to bundle Perl. The Windows build of ExifTool includes its own Perl.
- A metadata edit works on a copy, reads it back, records how to undo it, and only then replaces the photo.
- `Cargo.lock` is committed, so every build uses the same dependency versions.
