# Contributing to Verso

Thank you for contributing to Verso. This repository is public and designed around strict local-first privacy, deterministic file operations, and clean cross-platform engineering.

## Development Workflow

1. Create a feature branch from `main` (never commit directly to `main`).
2. Run the full verification suite before opening a pull request:

   ```bash
   make check
   ```

   This runs Prettier formatting checks, ESLint, TypeScript typechecking, Vitest unit tests, and Swift unit tests.

3. For Rust / Tauri cross-platform changes (`src-tauri/`):

   ```bash
   cargo test --manifest-path src-tauri/Cargo.toml
   ```

4. Keep pull requests focused, small, and backed by unit tests for any core file-system, naming, date-parsing, or metadata logic.

## Privacy and Repository Hygiene

- Never commit personal file paths, sample personal photos, API keys, or email addresses.
- All file renaming, watching, metadata reading/writing, and face detection must remain 100% local.
- External network requests are strictly opt-in (such as OpenStreetMap Nominatim place search when the user types in the Studio location bar).
