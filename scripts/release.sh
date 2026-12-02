#!/bin/sh
# Checks the module, builds the bundle and packs the release archive the
# server installs:
#
#   release/dispatch-<version>.tar.gz
#   release/dispatch-<version>.tar.gz.sha256
#
# The archive holds module.yaml at its root and the bundle under ui/, which is
# the layout `prusa-connect module add -from` and `POST /api/v1/modules` take.
set -e

HERE=$(cd "$(dirname "$0")/.." && pwd)
VERSION=$(sed -n 's/^version:[ 	]*//p' "$HERE/module.yaml" | head -1)
OUT=$HERE/release
ARCHIVE=dispatch-$VERSION.tar.gz

CI=true
export CI

cd "$HERE/ui"
pnpm install --frozen-lockfile
pnpm run check
pnpm run build

if [ ! -f dist/module.yaml ] || [ ! -f dist/ui/index.js ]; then
	echo "FAIL  ui/dist is missing module.yaml or ui/index.js"
	exit 1
fi

rm -rf "$OUT"
mkdir -p "$OUT"
# Sorted names and fixed owners and times, so the same source packs to the
# same bytes and the digest can be checked by building again.
# The files are named one by one: the server refuses an archive that holds
# an entry for the directory itself, `./`.
(cd dist && find . -type f | sed 's|^\./||' | LC_ALL=C sort > "$OUT/files.txt")
tar --owner=0 --group=0 --numeric-owner --mtime='2026-01-01 00:00:00Z' \
	-C dist -czf "$OUT/$ARCHIVE" -T "$OUT/files.txt"
rm "$OUT/files.txt"
(cd "$OUT" && sha256sum "$ARCHIVE" > "$ARCHIVE.sha256")

echo "OK    $OUT/$ARCHIVE"
cat "$OUT/$ARCHIVE.sha256"
