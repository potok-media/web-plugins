#!/bin/sh
set -eu
cd "$(dirname "$0")"

# Stage only public files; never copy server configs or development assets.
mkdir -p dist
cp plugins.json blacklist.json dist/
for name in shikimori-plugin torrents-plugin online-balancers/plugin; do
  sh online-balancers/bundle-plugin.sh "$name" "dist/$name"
done
mkdir -p dist/light-themes-plugin
cp light-themes-plugin/index.js light-themes-plugin/manifest.json dist/light-themes-plugin/
