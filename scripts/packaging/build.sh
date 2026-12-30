#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
target="${1:?Use linux-amd64, windows-x64, macos-x64 or macos-arm64}"
destination="${2:?Set a release output directory}"
mkdir -p "$destination"
destination="$(cd "$destination" && pwd)"
version="$(cd "$root" && bun -p 'require("./packages/engine/package.json").version')"
prefix="$destination/SkyCode-$version-$target"
assets="$root/packages/desktop/apps/desktop/assets"
temporary="$(mktemp -d)"
trap 'rm -rf "$temporary"' EXIT

cargo_build=(cargo build)
case "$target" in
  linux-amd64)
    triple=x86_64-unknown-linux-gnu
    bun_target=bun-linux-x64-baseline
    ;;
  windows-x64)
    triple=x86_64-pc-windows-msvc
    bun_target=bun-windows-x64-baseline
    if [[ "$(uname -s)" != MINGW* && "$(uname -s)" != MSYS* ]]; then cargo_build=(cargo xwin build); fi
    ;;
  macos-x64)
    triple=x86_64-apple-darwin
    bun_target=bun-darwin-x64-baseline
    ;;
  macos-arm64)
    triple=aarch64-apple-darwin
    bun_target=bun-darwin-arm64
    ;;
  *) echo "Unsupported SkyCode target: $target" >&2; exit 2 ;;
esac

if [[ "$target" == macos-* && "$(uname -s)" != Darwin ]]; then
  t="${OSXCROSS_ROOT:?Set OSXCROSS_ROOT to the built osxcross toolchain}"
  export PATH="$t/bin:$PATH"
  arch="${triple%%-*}"
  compilers=("$t/bin/$arch"-apple-darwin*-clang)
  compiler="${compilers[0]}"
  if [[ ! -x "$compiler" && "$arch" == aarch64 ]]; then
    compilers=("$t/bin/arm64"-apple-darwin*-clang)
    compiler="${compilers[0]}"
  fi
  [[ -x "$compiler" ]] || { echo "Missing osxcross compiler for $triple" >&2; exit 2; }
  key="${triple//-/_}"
  upper="$(printf '%s' "$key" | tr '[:lower:]' '[:upper:]')"
  export "CARGO_TARGET_${upper}_LINKER=$compiler" "CC_${key}=$compiler" "CXX_${key}=$compiler++"
  export "AR_${key}=${compiler%-clang}-ar"
fi

extension=""
[[ "$target" != windows-* ]] || extension=.exe
engine="$temporary/skycode-engine$extension"
bun "$root/packages/engine/script/build.ts" "$bun_target" "$engine"
(
  cd "$root/packages/desktop"
  rustup target add "$triple"
  export SKYCODE_RUNE_PACKAGED=1 SKYCODE_RUNE_EMBED_I18N=1
  export SKYCODE_RUNE_WINDOW_TITLE=SkyCode SKYCODE_RUNE_BUNDLE_ID=ai.morow.skycode
  export SKYCODE_RUNE_URL_SCHEME=skycode SKYCODE_RUNE_VERSION="$version"
  "${cargo_build[@]}" --locked --target "$triple" --profile "${SKYCODE_CARGO_PROFILE:-release-thin}" --bin skycode \
    --no-default-features --features embed-plugins,browser
)
desktop="${CARGO_TARGET_DIR:-$root/packages/desktop/target}/${triple}/${SKYCODE_CARGO_PROFILE:-release-thin}/skycode$extension"
payload="$temporary/payload"

case "$target" in
  linux-amd64)
    application="$payload/usr/share/skycode"
    install -Dm755 "$desktop" "$payload/usr/bin/skycode"
    install -Dm755 "$engine" "$application/skycode-engine"
    cp -R "$root/packages/komputer" "$application/komputer"
    install -Dm644 "$assets/icon/icon-512.png" "$payload/usr/share/icons/hicolor/512x512/apps/ai.morow.skycode.png"
    install -Dm644 "$root/scripts/packaging/skycode.desktop" "$payload/usr/share/applications/ai.morow.skycode.desktop"
    install -Dm644 "$root/LICENSE" "$payload/usr/share/doc/skycode/copyright"
    install -m644 "$root/packages/desktop/THIRD_PARTY_NOTICES.md" "$payload/usr/share/doc/skycode/"
    mkdir -p "$payload/DEBIAN"
    cat > "$payload/DEBIAN/control" <<CONTROL
Package: skycode
Version: $version
Architecture: amd64
Maintainer: SkyCode
Depends: libc6, libgcc-s1, libx11-6, libxcb1, libxkbcommon0, libwayland-client0, libgl1, libvulkan1, git, ripgrep
Section: devel
Priority: optional
Description: Desktop coding agent powered by morowAI
CONTROL
    dpkg-deb --root-owner-group --build "$payload" "$prefix.deb"
    rm -r "$payload/DEBIAN"
    cp "$root/scripts/packaging/skycode.desktop" "$payload/ai.morow.skycode.desktop"
    cp "$assets/icon/icon-512.png" "$payload/ai.morow.skycode.png"
    cat > "$payload/AppRun" <<'APPRUN'
#!/bin/sh
set -eu
exec "$(dirname "$(readlink -f "$0")")/usr/bin/skycode" "$@"
APPRUN
    chmod +x "$payload/AppRun"
    if [[ "${SKYCODE_SKIP_APPIMAGE:-0}" != 1 ]]; then
      ARCH=x86_64 APPIMAGE_EXTRACT_AND_RUN=1 appimagetool "$payload" "$prefix.AppImage"
    fi
    ;;
  windows-x64)
    mkdir -p "$payload"
    cp "$desktop" "$engine" "$root/LICENSE" "$root/packages/desktop/THIRD_PARTY_NOTICES.md" "$payload/"
    cp -R "$root/packages/komputer" "$payload/komputer"
    (cd "$payload" && zip -q -r "$prefix.zip" skycode.exe skycode-engine.exe LICENSE THIRD_PARTY_NOTICES.md komputer)
    if command -v cygpath >/dev/null; then
      makensis "-DOUTPUT=$(cygpath -w "$prefix.exe")" "-DPAYLOAD=$(cygpath -w "$payload")" "-DICON=$(cygpath -w "$assets/icon.ico")" "$(cygpath -w "$root/scripts/packaging/windows.nsi")"
    else
      makensis "-DOUTPUT=$prefix.exe" "-DPAYLOAD=$payload" "-DICON=$assets/icon.ico" "$root/scripts/packaging/windows.nsi"
    fi
    ;;
  macos-*)
    app="$payload/SkyCode.app"
    mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
    install -m755 "$desktop" "$app/Contents/MacOS/skycode"
    install -m755 "$engine" "$app/Contents/Resources/skycode-engine"
    cp -R "$root/packages/komputer" "$app/Contents/Resources/komputer"
    install -m644 "$assets/icon.icns" "$root/LICENSE" "$root/packages/desktop/THIRD_PARTY_NOTICES.md" "$app/Contents/Resources/"
    python3 - "$app/Contents/Info.plist" "$version" <<'PYPLIST'
import plistlib
import sys
with open(sys.argv[1], "wb") as stream:
    plistlib.dump({
        "CFBundleIdentifier": "ai.morow.skycode",
        "CFBundleName": "SkyCode",
        "CFBundleDisplayName": "SkyCode",
        "CFBundleExecutable": "skycode",
        "CFBundlePackageType": "APPL",
        "CFBundleIconFile": "icon.icns",
        "CFBundleShortVersionString": sys.argv[2],
        "CFBundleVersion": sys.argv[2],
        "CFBundleURLTypes": [{"CFBundleURLName": "ai.morow.skycode", "CFBundleURLSchemes": ["skycode"]}],
        "LSMinimumSystemVersion": "13.0",
        "NSHighResolutionCapable": True,
    }, stream)
PYPLIST
    ln -s /Applications "$payload/Applications"
    if [[ "$(uname -s)" == Darwin ]]; then
      codesign --force --sign - "$app/Contents/Resources/skycode-engine"
      codesign --force --sign - "$app"
      hdiutil create -ov -format UDZO -volname SkyCode -srcfolder "$payload" "$prefix.dmg"
    else
      rcodesign sign "$app/Contents/Resources/skycode-engine"
      rcodesign sign "$app"
      genisoimage -quiet -D -V SkyCode -no-pad -R -apple -o "$temporary/SkyCode.iso" "$payload"
      dmg dmg "$temporary/SkyCode.iso" "$prefix.dmg"
    fi
    # Rune stages application updates from ZIP archives.
    (cd "$payload" && zip -q -r -y "$prefix.zip" SkyCode.app)
    ;;
esac
