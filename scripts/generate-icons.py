#!/usr/bin/env python3
"""Generate strict-square SkyCode app icons (.png, .icns, .ico) from pure geometric drawing.

Works with only the Python standard library + optional Pillow, or macOS `sips` / `iconutil`.
"""
import os
import struct
import subprocess
import sys
import tempfile
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "packages" / "desktop" / "apps" / "desktop" / "assets"

BG = (11, 14, 20, 255)        # #0B0E14
SURFACE = (17, 22, 34, 255)   # #111622
BORDER = (30, 41, 59, 255)    # #1E293B
SKY = (56, 189, 248, 255)     # #38BDF8
SKY_DEEP = (14, 165, 233, 255)  # #0EA5E9
WHITE = (229, 231, 235, 255)  # #E5E7EB


def render_rgba(size: int) -> bytearray:
    buf = bytearray(size * size * 4)

    def fill_rect(x0, y0, x1, y1, color):
        ix0, iy0 = max(0, int(round(x0 * size / 512))), max(0, int(round(y0 * size / 512)))
        ix1, iy1 = min(size, int(round(x1 * size / 512))), min(size, int(round(y1 * size / 512)))
        r, g, b, a = color
        for y in range(iy0, iy1):
            row = y * size * 4
            for x in range(ix0, ix1):
                i = row + x * 4
                buf[i] = r
                buf[i + 1] = g
                buf[i + 2] = b
                buf[i + 3] = a

    fill_rect(0, 0, 512, 512, BG)
    fill_rect(16, 16, 496, 496, BORDER)
    fill_rect(24, 24, 488, 488, BG)
    fill_rect(64, 64, 448, 448, SKY)
    fill_rect(76, 76, 436, 436, SURFACE)
    # Geometric "S"
    fill_rect(136, 168, 240, 200, SKY)
    fill_rect(136, 168, 168, 272, SKY)
    fill_rect(136, 240, 240, 272, SKY)
    fill_rect(208, 240, 240, 344, SKY)
    fill_rect(136, 312, 240, 344, SKY)
    # Geometric "C"
    fill_rect(272, 168, 376, 200, WHITE)
    fill_rect(272, 168, 304, 344, WHITE)
    fill_rect(272, 312, 376, 344, WHITE)
    # Sky-blue cursor block
    fill_rect(336, 232, 376, 280, SKY_DEEP)
    return buf


def write_png(path: Path, size: int, rgba: bytearray):
    def chunk(ctype: bytes, data: bytes) -> bytes:
        c = ctype + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)

    raw = bytearray()
    stride = size * 4
    for y in range(size):
        raw.append(0)
        raw.extend(rgba[y * stride : (y + 1) * stride])
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")
    path.write_bytes(png)


def write_ico(path: Path, sizes=(16, 32, 48, 64, 128, 256)):
    images = []
    for s in sizes:
        buf = render_rgba(s)
        with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tf:
            tp = Path(tf.name)
        write_png(tp, s, buf)
        images.append((s, tp.read_bytes()))
        tp.unlink(missing_ok=True)
    header = struct.pack("<HHH", 0, 1, len(images))
    offset = 6 + 16 * len(images)
    entries = bytearray()
    payload = bytearray()
    for s, data in images:
        dim = 0 if s >= 256 else s
        entries.extend(struct.pack("<BBBBHHII", dim, dim, 0, 0, 1, 32, len(data), offset))
        payload.extend(data)
        offset += len(data)
    path.write_bytes(header + bytes(entries) + bytes(payload))


def write_icns_mac(path: Path):
    with tempfile.TemporaryDirectory() as td:
        iconset = Path(td) / "SkyCode.iconset"
        iconset.mkdir()
        specs = [
            ("icon_16x16.png", 16),
            ("icon_16x16@2x.png", 32),
            ("icon_32x32.png", 32),
            ("icon_32x32@2x.png", 64),
            ("icon_128x128.png", 128),
            ("icon_128x128@2x.png", 256),
            ("icon_256x256.png", 256),
            ("icon_256x256@2x.png", 512),
            ("icon_512x512.png", 512),
            ("icon_512x512@2x.png", 1024),
        ]
        for name, sz in specs:
            write_png(iconset / name, sz, render_rgba(sz))
        subprocess.run(["iconutil", "-c", "icns", str(iconset), "-o", str(path)], check=True)


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    icon_dir = OUT_DIR / "icon"
    icon_dir.mkdir(parents=True, exist_ok=True)
    for sz in (32, 64, 128, 256, 512):
        write_png(icon_dir / f"icon-{sz}.png", sz, render_rgba(sz))
    write_png(icon_dir / "icon.png", 512, render_rgba(512))
    write_ico(OUT_DIR / "icon.ico")
    if sys.platform == "darwin":
        write_icns_mac(OUT_DIR / "icon.icns")
    # Update prod/dev icon directories as well so all build channels display SkyCode branding.
    for sub in ("icon-prod", "icon-dev"):
        sub_dir = OUT_DIR / sub
        if sub_dir.is_dir():
            for png in sub_dir.glob("*.png"):
                sz = 512
                for token in png.stem.replace("x", "-").split("-"):
                    if token.isdigit():
                        sz = max(16, min(1024, int(token)))
                        break
                write_png(png, sz, render_rgba(sz))
            if (sub_dir / "icon.ico").exists():
                write_ico(sub_dir / "icon.ico")
            if sys.platform == "darwin" and (sub_dir / "icon.icns").exists():
                write_icns_mac(sub_dir / "icon.icns")
    print(f"Generated SkyCode icons under {OUT_DIR}")


if __name__ == "__main__":
    main()
