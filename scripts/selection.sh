#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p build
headers=$(node -p 'require("node:path").resolve(process.execPath, "../../include/node")')
xcrun clang++ -std=c++17 -fobjc-arc -fblocks -bundle -undefined dynamic_lookup -framework AppKit -framework ApplicationServices -I "$headers" native/Selection.mm -o build/selection.node
