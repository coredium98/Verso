# Contributing to Verso

Thank you for contributing to Verso. This repository is public and designed around strict local-first privacy, deterministic file operations, and clean cross-platform engineering.

## Development Workflow

1. Create a feature branch from `main` (never commit directly to `main`).
2. Run the full verification suite before opening a pull request:

   ```bash
   make check
   ```

   This runs Prettier formatting checks, ESLint, TypeScript typechecking, Vitest unit tests, Rust tests, and Swift unit tests. It first builds the shared Rust core, which the Swift app links.

3. After a change in the shared Rust core (`crates/`), rebuild it before running Swift commands directly:

   ```bash
   make core
   ```

4. Keep pull requests focused, small, and backed by unit tests for any core file-system, naming, date-parsing, or metadata logic.

## Versioning & Automatic Releases (SemVer 2.0.0)

Verso follows **Semantic Versioning (`MAJOR.MINOR.PATCH`)** driven automatically by **Conventional Commits** on every merged pull request:

| Commit / PR Prefix                       | Bump      | Example            | When to Use                                                               |
| ---------------------------------------- | --------- | ------------------ | ------------------------------------------------------------------------- |
| `fix:`, `perf:`, `refactor:`, `docs:`    | **PATCH** | `1.1.0` -> `1.1.1` | Bug fixes, performance improvements, UI polish, documentation             |
| `feat:`                                  | **MINOR** | `1.1.0` -> `1.2.0` | New backward-compatible features (e.g., new view mode, new search filter) |
| `feat!:`, `fix!:`, or `BREAKING CHANGE:` | **MAJOR** | `1.2.0` -> `2.0.0` | Breaking architectural, file-format, or workflow changes                  |

- Before opening a feature/fix PR, synchronize all monorepo manifests (`package.json`, `apps/web/package.json`, `apps/desktop-tauri/tauri.conf.json`, the workspace `Cargo.toml`, and `apps/desktop-macos/Resources/Info.plist`) with:

  ```bash
  npm run version:bump -- minor   # or patch / major / auto
  ```

- When a version brings something that people will see, add it at the top of `news` in `crates/verso-core/src/introduction.json`, in both languages, with the new version. Both apps show it once after the update. Write one to four items, in plain words: what the person can do now, not how it works. A correction needs none.

- On every merge into `main`, `.github/workflows/auto-release.yml` reads the version in `package.json`. When it has no GitHub Release yet, the workflow publishes it, which notifies the people who use Verso. A merge without a new version publishes nothing.

## Privacy and Repository Hygiene

- Never commit personal file paths, sample personal photos, API keys, or email addresses.
- All file renaming, watching, metadata reading/writing, and face detection must remain 100% local.
- Every network request is listed in `SECURITY.md`, with what it sends. A new one needs a decision of the maintainer first.
