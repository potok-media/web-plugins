#!/bin/sh
set -eu

src=$1
out=$2
mkdir -p "$out"
entry=$(node -p 'JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).entrypoint' "$src/manifest.json")
test "$entry" = index.js
npx --yes esbuild@0.28.1 "$src/$entry" --bundle --format=esm --platform=neutral \
  --external:potok-sdk --minify-whitespace --outfile="$out/$entry"
cp "$src/manifest.json" "$out/manifest.json"
mkdir -p "$out/logos"
cp "$src"/logos/*.png "$out/logos/"
