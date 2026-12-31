#!/bin/bash
# Build the native catalog with Xcode 26+ or the same light artwork with Command Line Tools.
set -euo pipefail
app_dir="$(cd "$(dirname "$0")" && pwd -P)"
out="$(cd "$1" && pwd -P)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

major="$(/usr/bin/xcrun xcodebuild -version 2>/dev/null | /usr/bin/awk '/^Xcode / {print int($2)}')" || major=0
if [[ "$major" -ge 26 ]]; then
  /usr/bin/xcrun actool "$app_dir/AppIcon.icon" --platform macosx --target-device mac \
    --minimum-deployment-target 11.0 --app-icon AppIcon --standalone-icon-behavior all \
    --output-format human-readable-text --output-partial-info-plist "$work/Info.plist" \
    --warnings --notices --compile "$work"
  cp "$work/Assets.car" "$work/AppIcon.icns" "$out/"
else
  # The standalone tools do not include the Icon Composer compiler.
  png="$app_dir/Icon.png"
  setdir="$work/AppIcon.iconset"
  mkdir "$setdir"
  for size in 16 32 128 256 512; do
    dest="$setdir/icon_${size}x${size}"
    /usr/bin/sips -z "$size" "$size" "$png" --out "$dest.png" >/dev/null
    /usr/bin/sips -z "$((size * 2))" "$((size * 2))" "$png" --out "$dest@2x.png" >/dev/null
  done
  /usr/bin/iconutil -c icns "$setdir" -o "$out/AppIcon.icns"
fi
