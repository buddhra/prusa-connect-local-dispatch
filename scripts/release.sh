#!/bin/sh
# Checks both halves of the module, builds them and packs the release archive
# the server installs:
#
#   release/dispatch-<version>.tar.gz
#   release/dispatch-<version>.tar.gz.sha256
#
# The archive holds module.yaml at its root, one binary for each platform the
# manifest lists, and the bundle under ui/. That is the layout
# `prusa-connect module add -from` and `POST /api/v1/modules` take.
set -e

HERE=$(cd "$(dirname "$0")/.." && pwd)
VERSION=$(sed -n 's/^version:[ 	]*//p' "$HERE/module.yaml" | head -1)
OUT=$HERE/release
STAGE=$OUT/stage
ARCHIVE=dispatch-$VERSION.tar.gz

CI=true
export CI

echo "1. the process: vet and test"
cd "$HERE"
test -z "$(gofmt -l ./*.go)" || { echo "FAIL  gofmt would change: $(gofmt -l ./*.go)"; exit 1; }
go vet .
go test .

echo "2. the page: lint, type-check, test and build"
cd "$HERE/ui"
pnpm install --frozen-lockfile
pnpm run check
pnpm run build

if [ ! -f dist/module.yaml ] || [ ! -f dist/ui/index.js ]; then
	echo "FAIL  ui/dist is missing module.yaml or ui/index.js"
	exit 1
fi

echo "3. the binaries"
rm -rf "$OUT"
mkdir -p "$STAGE"
cp -R dist/. "$STAGE"/
cp "$HERE/LICENSE" "$STAGE/LICENSE"
# The binaries and the bundle hold code of Prusa Connect, which stays under
# its own licence. Its text goes in beside this module's.
cp "$HERE/.prusa-connect/LICENSE" "$STAGE/LICENSE.prusa-connect"
cd "$HERE"
for platform in linux_amd64 linux_arm64; do
	CGO_ENABLED=0 GOOS=${platform%%_*} GOARCH=${platform#*_} \
		go build -trimpath -ldflags='-s -w' -o "$STAGE/dispatch_$platform" .
	chmod +x "$STAGE/dispatch_$platform"
done

echo "4. the archive"
# The files are named one by one: the server refuses an archive that holds
# an entry for the directory itself, `./`. Fixed owners and times, so the
# same source packs to the same bytes.
(cd "$STAGE" && find . -type f | sed 's|^\./||' | LC_ALL=C sort > "$OUT/files.txt")
tar --owner=0 --group=0 --numeric-owner --mtime='2026-01-01 00:00:00Z' \
	-C "$STAGE" -czf "$OUT/$ARCHIVE" -T "$OUT/files.txt"
rm "$OUT/files.txt"
(cd "$OUT" && sha256sum "$ARCHIVE" > "$ARCHIVE.sha256")

echo "OK    $OUT/$ARCHIVE"
cat "$OUT/$ARCHIVE.sha256"
