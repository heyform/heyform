#!/usr/bin/env bash
set -euo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TLA_VERSION="1.8.0"
TLA_SHA256="649f217632db06cd5ae2f6e4fc82a0ea0872e6471f7b6b59fe19a3e02db5abdf"
CACHE_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/tlaplus"
DEFAULT_JAR="${CACHE_DIR}/tla2tools-${TLA_VERSION}.jar"
TLA2TOOLS="${TLA2TOOLS:-$DEFAULT_JAR}"
JAVA_BIN="${JAVA:-java}"

if ! command -v "$JAVA_BIN" >/dev/null 2>&1; then
  echo "Error: Java 11+ is required to run TLC (set JAVA or install openjdk)." >&2
  exit 2
fi

META_DIR="$(mktemp -d "${TMPDIR:-/tmp}/tlc-form-publish.XXXXXX")"
trap 'rm -rf "$META_DIR"' EXIT

JAR_PATH="$TLA2TOOLS"
if [ ! -f "$JAR_PATH" ]; then
  JAR_PATH="$META_DIR/tla2tools.jar"
  echo "Downloading pinned tla2tools.jar v${TLA_VERSION} to ${TLA2TOOLS}..." >&2
  curl -fsSL -o "$JAR_PATH" \
    "https://github.com/tlaplus/tlaplus/releases/download/v${TLA_VERSION}/tla2tools.jar"
fi

# Verify restored caches as well as new downloads before running Java.
if command -v sha256sum >/dev/null 2>&1; then
  ACTUAL_SHA="$(sha256sum "$JAR_PATH" | awk '{print $1}')"
else
  ACTUAL_SHA="$(shasum -a 256 "$JAR_PATH" | awk '{print $1}')"
fi
if [ "$ACTUAL_SHA" != "$TLA_SHA256" ]; then
  echo "Error: SHA-256 mismatch for tla2tools.jar (got ${ACTUAL_SHA}, expected ${TLA_SHA256})" >&2
  exit 2
fi
if [ "$JAR_PATH" != "$TLA2TOOLS" ]; then
  mkdir -p "$(dirname "$TLA2TOOLS")"
  mv "$JAR_PATH" "$TLA2TOOLS"
fi

CONFIG_NAME="${1:-FormPublishTranslations.cfg}"
cp "${SKILL_DIR}/FormPublishTranslations.tla" "${META_DIR}/FormPublishTranslations.tla"
cp "${SKILL_DIR}/${CONFIG_NAME}" "${META_DIR}/${CONFIG_NAME}"

cd "$META_DIR"
"$JAVA_BIN" -XX:+UseParallelGC -cp "$TLA2TOOLS" tlc2.TLC \
  -workers 1 \
  -metadir "${META_DIR}/states" \
  -config "${CONFIG_NAME}" \
  FormPublishTranslations.tla
