#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p out
xcrun swiftc -parse-as-library -target "$(uname -m)-apple-macos14.0" -D DESKTOP widget/Daily.swift widget/Card.swift widget/Desktop.swift -o out/LingoraCard
