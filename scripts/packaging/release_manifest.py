#!/usr/bin/env python3
"""Write the GitHub Releases latest.json alongside SkyCode packages."""

import hashlib
import json
from pathlib import Path
import sys

directory = Path(sys.argv[1])
version = sys.argv[2]
targets = {
    "macos-x64.zip": ["darwin-x86_64"],
    "macos-arm64.zip": ["darwin-aarch64"],
    "macos-x64.dmg": ["macos-x64-dmg"],
    "macos-arm64.dmg": ["macos-arm64-dmg"],
    "windows-x64.zip": ["windows-x86_64", "windows-x64"],
    "linux-amd64.AppImage": ["linux-x64-appimage", "linux-x86_64"],
    "linux-amd64.deb": ["linux-x64-deb", "linux-x86_64-deb"],
}
platforms = {}
for suffix, names in targets.items():
    artifact = directory / f"SkyCode-{version}-{suffix}"
    if not artifact.is_file():
        continue
    with artifact.open("rb") as stream:
        checksum = hashlib.file_digest(stream, "sha256").hexdigest()
    for name in names:
        platforms[name] = {"url": artifact.name, "size": artifact.stat().st_size, "sha256": checksum}
if not platforms:
    raise SystemExit("No SkyCode packages found")
(directory / "latest.json").write_text(json.dumps({"version": version, "platforms": platforms}, indent=2) + "\n")
