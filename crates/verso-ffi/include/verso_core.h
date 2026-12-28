#ifndef VERSO_CORE_H
#define VERSO_CORE_H

// C interface of the shared Rust core. All strings are UTF-8 JSON.

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

typedef struct VersoCore VersoCore;

/// Creates the core. `config` is {"undoDirectory": path, "exiftoolDirectories": [path]}.
/// Returns NULL when the configuration is invalid.
VersoCore *_Nullable verso_core_create(const char *_Nonnull config);

/// Runs one command and blocks until it is done. Safe to call from any thread.
/// Returns {"ok": result} or {"error": message}. Release it with verso_string_free.
char *_Nonnull verso_core_call(const VersoCore *_Nonnull core,
                               const char *_Nonnull command,
                               const char *_Nonnull payload);

void verso_string_free(char *_Nullable text);

void verso_core_destroy(VersoCore *_Nullable core);

// Large arrays of numbers do not go through JSON.

/// Groups look-alike photos. `groups` receives the group of each photo (UINT32_MAX when alone) and
/// `distances` the distance between the two closest photos of that group. All arrays hold `count`
/// values. Returns false when nothing was written.
bool verso_group_similar_hashes(const uint64_t *_Nonnull hashes, size_t count,
                                uint32_t max_distance,
                                uint32_t *_Nonnull groups,
                                uint32_t *_Nonnull distances);

/// Groups the faces that look like the same person. `embeddings` holds `count * dimension` values,
/// `photos` the photo number of each face, and `groups` receives the group of each face.
/// Returns false when nothing was written.
bool verso_cluster_faces(const float *_Nonnull embeddings, size_t dimension,
                         const uint32_t *_Nonnull photos, size_t count,
                         float minimum_average, float minimum_similarity,
                         uint32_t *_Nonnull groups);

#endif
