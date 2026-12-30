#!/usr/bin/env bash
# Locates a Blender 4.2+ binary, or installs the pinned Blender 4.5 LTS into
# ~/.cache/shinkai/blender (Linux x64 and macOS). Prints the executable path.
set -euo pipefail
VERSION="${SHINKAI_BLENDER_VERSION:-4.5.18}"
DIR="$HOME/.cache/shinkai/blender"
LINUX="$DIR/blender-$VERSION-linux-x64/blender"
MAC="$DIR/blender-$VERSION-macos-arm64/Blender.app/Contents/MacOS/blender"
MAC_INTEL="$DIR/blender-$VERSION-macos-x64/Blender.app/Contents/MacOS/blender"
for c in "$LINUX" "$MAC" "$MAC_INTEL"; do [ -x "$c" ] && { echo "$c"; exit 0; }; done
if command -v blender >/dev/null 2>&1; then
  v="$(blender --version 2>/dev/null | head -n 1 | awk '{print $2}')"
  major="${v%%.*}"; rest="${v#*.}"; minor="${rest%%.*}"
  if [ "${major:-0}" -gt 4 ] || { [ "${major:-0}" -eq 4 ] && [ "${minor:-0}" -ge 2 ]; }; then echo blender; exit 0; fi
fi
base="https://download.blender.org/release/Blender${VERSION%.*}"
mkdir -p "$DIR"
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64)
    curl -fsSL --retry 3 "$base/blender-$VERSION-linux-x64.tar.xz" | tar -xJ -C "$DIR"
    echo "$LINUX" ;;
  Darwin-arm64)
    curl -fsSL --retry 3 -o /tmp/shinkai-blender.dmg "$base/blender-$VERSION-macos-arm64.dmg"
    hdiutil attach -nobrowse -quiet -mountpoint /tmp/shinkai-blender-mnt /tmp/shinkai-blender.dmg
    cp -R /tmp/shinkai-blender-mnt/Blender.app "$DIR/blender-$VERSION-macos-arm64/"
    hdiutil detach -quiet /tmp/shinkai-blender-mnt
    echo "$MAC" ;;
  Darwin-x86_64)
    curl -fsSL --retry 3 -o /tmp/shinkai-blender.dmg "$base/blender-$VERSION-macos-x64.dmg"
    hdiutil attach -nobrowse -quiet -mountpoint /tmp/shinkai-blender-mnt /tmp/shinkai-blender.dmg
    cp -R /tmp/shinkai-blender-mnt/Blender.app "$DIR/blender-$VERSION-macos-x64/"
    hdiutil detach -quiet /tmp/shinkai-blender-mnt
    echo "$MAC_INTEL" ;;
  *) echo "No Blender build for $(uname -s)-$(uname -m)" >&2; exit 1 ;;
esac
