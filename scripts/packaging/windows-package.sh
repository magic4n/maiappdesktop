#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
desktop="${1:?Set desktop executable}"
engine="${2:?Set engine executable}"
prefix="${3:?Set output prefix}"
assets="$root/packages/desktop/apps/desktop/assets"
temporary="$(mktemp -d)"
trap 'rm -rf "$temporary"' EXIT
payload="$temporary/payload"

[[ -s "$desktop" && -s "$engine" ]] || { echo "Missing Windows binaries" >&2; exit 1; }
mkdir -p "$payload"
cp "$desktop" "$payload/skycode.exe"
cp "$engine" "$payload/skycode-engine.exe"
cp "$root/LICENSE" "$root/packages/desktop/THIRD_PARTY_NOTICES.md" "$payload/"
cp -R "$root/packages/komputer" "$payload/komputer"

if command -v cygpath >/dev/null; then
  makensis "-DOUTPUT=$(cygpath -w "$prefix.exe")" "-DPAYLOAD=$(cygpath -w "$payload")" "-DICON=$(cygpath -w "$assets/icon.ico")" "$(cygpath -w "$root/scripts/packaging/windows.nsi")"
else
  makensis "-DOUTPUT=$prefix.exe" "-DPAYLOAD=$payload" "-DICON=$assets/icon.ico" "$root/scripts/packaging/windows.nsi"
fi
[[ -s "$prefix.exe" ]] || { echo "NSIS did not produce the installer" >&2; exit 1; }
(cd "$payload" && zip -q -r "$prefix.zip" skycode.exe skycode-engine.exe LICENSE THIRD_PARTY_NOTICES.md komputer)
