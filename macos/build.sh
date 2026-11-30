#!/bin/bash
set -euo pipefail
project_dir="$(cd "$(dirname "$0")/.." && pwd)"
staging_dir="$(mktemp -d /private/tmp/hold-to-think-build.XXXXXX)"
trap 'rm -rf "$staging_dir"' EXIT
app_dir="$staging_dir/Hold to Think.app"
mkdir -p "$project_dir/dist"
mkdir -p "$app_dir/Contents/MacOS" "$app_dir/Contents/Resources/editor"
cp "$project_dir"/extension/{index.html,settings.css,settings.js,core.js,charge.js,usage.js,usage-settings.js} "$app_dir/Contents/Resources/editor/"
cp "$project_dir/LICENSE" "$app_dir/Contents/Resources/LICENSE"
cat > "$app_dir/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>HoldToThink</string>
<key>CFBundleIdentifier</key><string>dev.holdtothink.settings</string>
<key>CFBundleName</key><string>Hold to Think</string>
<key>CFBundleShortVersionString</key><string>0.4.1</string>
<key>CFBundleVersion</key><string>18</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>NSHighResolutionCapable</key><true/>
<key>LSMinimumSystemVersion</key><string>13.0</string>
</dict></plist>
PLIST
xcrun swiftc -module-cache-path "$staging_dir/module-cache" "$project_dir/macos/main.swift" -o "$app_dir/Contents/MacOS/HoldToThink" -framework Cocoa -framework WebKit -framework UniformTypeIdentifiers
codesign --force --sign - "$app_dir"
codesign --verify --deep --strict "$app_dir"
ditto -c -k --keepParent "$app_dir" "$staging_dir/Hold-to-Think-macOS.zip"
mv -f "$staging_dir/Hold-to-Think-macOS.zip" "$project_dir/dist/Hold-to-Think-macOS.zip"
printf '%s\n' "$project_dir/dist/Hold-to-Think-macOS.zip"
