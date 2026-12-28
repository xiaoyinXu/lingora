#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p build
if [ ! -x build/LingoraOCR ] || [ native/ImageText.swift -nt build/LingoraOCR ] || [ "$0" -nt build/LingoraOCR ]; then
  xcrun swiftc -target "$(uname -m)-apple-macos14.0" native/ImageText.swift -o build/LingoraOCR
fi
