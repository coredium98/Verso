#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CACHE_DIR="${ROOT_DIR}/.cache/models"
COMPILED_DIR="${CACHE_DIR}/FaceEmbedding.mlmodelc"
ARCHIVE_NAME="FaceEmbeddingANEInt8.mlpackage.tar.gz"
ARCHIVE_PATH="${CACHE_DIR}/${ARCHIVE_NAME}"
ARCHIVE_URL="https://huggingface.co/RuiSumida/ArcFace-R100-CoreML/resolve/main/FaceEmbeddingANEInt8.mlpackage.tar.gz"
EXPECTED_SHA256="951906c5693027e62281b13d9237baa847d3c04ae383edb42b138ac9909b368e"

if [[ "${VERSO_SKIP_MODEL_FETCH:-0}" == "1" ]]; then
    echo "Skipping CoreML model fetch (VERSO_SKIP_MODEL_FETCH=1)."
    exit 0
fi

if [[ -d "${COMPILED_DIR}" && -f "${COMPILED_DIR}/coremldata.bin" ]]; then
    exit 0
fi

mkdir -p "${CACHE_DIR}"

if [[ ! -f "${ARCHIVE_PATH}" ]]; then
    echo "Downloading on-device ArcFace ANE INT8 model (Apache 2.0)..."
    curl -fL -o "${ARCHIVE_PATH}.part" "${ARCHIVE_URL}"
    mv "${ARCHIVE_PATH}.part" "${ARCHIVE_PATH}"
fi

ACTUAL_SHA256="$(shasum -a 256 "${ARCHIVE_PATH}" | awk '{print $1}')"
if [[ "${ACTUAL_SHA256}" != "${EXPECTED_SHA256}" ]]; then
    echo "ERROR: SHA-256 mismatch for ${ARCHIVE_NAME} (expected ${EXPECTED_SHA256}, got ${ACTUAL_SHA256})" >&2
    rm -f "${ARCHIVE_PATH}"
    exit 1
fi

rm -rf "${CACHE_DIR}/FaceEmbedding.mlpackage" "${COMPILED_DIR}"
tar -xzf "${ARCHIVE_PATH}" -C "${CACHE_DIR}"
xcrun coremlcompiler compile "${CACHE_DIR}/FaceEmbedding.mlpackage" "${CACHE_DIR}" >/dev/null
echo "Compiled local Apple Neural Engine model at ${COMPILED_DIR}"
