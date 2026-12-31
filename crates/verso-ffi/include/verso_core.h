#ifndef VERSO_CORE_H
#define VERSO_CORE_H

// C interface of the shared Rust core. All strings are UTF-8 JSON.

typedef struct VersoCore VersoCore;

/// Creates the core. `config` is {"undoDirectory": path, "indexFile": path,
/// "exiftoolDirectories": [path]}.
/// Returns NULL when the configuration is invalid.
VersoCore *_Nullable verso_core_create(const char *_Nonnull config);

/// Runs one command and blocks until it is done. Safe to call from any thread.
/// Returns {"ok": result} or {"error": message}. Release it with verso_string_free.
char *_Nonnull verso_core_call(const VersoCore *_Nonnull core,
                               const char *_Nonnull command,
                               const char *_Nonnull payload);

/// 1 for a photo, 2 for a video and 0 for anything else.
int verso_media_kind(const char *_Nonnull filename);

/// What the lines of text read on a photo say: {"dateIso", "dateRaw", "story"}, each one possibly
/// null. `lines` is a JSON list of texts. Release the answer with verso_string_free.
char *_Nonnull verso_read_photo_text(const char *_Nonnull lines);

void verso_string_free(char *_Nullable text);

void verso_core_destroy(VersoCore *_Nullable core);

#endif
