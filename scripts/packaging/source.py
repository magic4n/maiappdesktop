#!/usr/bin/env python3
"""Create the source ZIP consumed by the Colab build notebook."""

import os
from pathlib import Path
import sys
import zipfile

root = Path(__file__).resolve().parents[2]
output = Path(sys.argv[1] if len(sys.argv) > 1 else root / "artifacts/skycode-source.zip").resolve()
output.parent.mkdir(parents=True, exist_ok=True)
excluded = {
    ".git", "node_modules", "target", "dist", "dist-node", "ts-dist", ".turbo",
    ".cache", ".codex", ".worktrees", "__pycache__", "artifacts", "generated_images",
    "legal-drafts-private", "logs", ".venv", ".idea", ".vscode",
}
with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=3) as archive:
    for directory, directories, files in os.walk(root):
        directories[:] = sorted(name for name in directories if name not in excluded)
        for name in sorted(files):
            path = Path(directory) / name
            if name.startswith(".env") or name == ".DS_Store" or name.endswith((".pyc", ".tsbuildinfo")):
                continue
            if path == output or (path.is_symlink() and (not path.exists() or not path.resolve().is_relative_to(root))):
                continue
            archive.write(path, Path("skycode") / path.relative_to(root))
print(output)
