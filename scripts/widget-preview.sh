#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p out
xcrun swiftc -parse-as-library -target "$(uname -m)-apple-macos14.0" -D PREVIEW widget/Daily.swift widget/Card.swift widget/Preview.swift -o out/widget-preview
out/widget-preview "$@"
