#!/bin/sh
# Puts the Prusa Connect checkout this module builds against at
# ./.prusa-connect, at the commit PRUSA_CONNECT_REF names, and builds the two
# packages the module links. The packages are not on npm yet, so the module is
# built against a checkout.
#
#   sh scripts/setup-checkout.sh                 clone it
#   CHECKOUT=/path/to/prusa-connect sh scripts/setup-checkout.sh   link one you have
set -e

HERE=$(cd "$(dirname "$0")/.." && pwd)
REF=$(cat "$HERE/PRUSA_CONNECT_REF")
REPO=${PRUSA_CONNECT_REPO:-https://github.com/prusa3d/prusa-connect.git}
DEST=$HERE/.prusa-connect

if [ -n "$CHECKOUT" ]; then
	rm -rf "$DEST"
	ln -s "$CHECKOUT" "$DEST"
elif [ ! -e "$DEST" ]; then
	git init -q "$DEST"
	git -C "$DEST" remote add origin "$REPO"
	git -C "$DEST" fetch -q --depth 1 origin "$REF"
	git -C "$DEST" checkout -q FETCH_HEAD
fi

CI=true
export CI

for package in typescript svelte; do
	if [ ! -d "$DEST/packages/$package/dist" ]; then
		echo "building packages/$package..."
		(cd "$DEST/packages/$package" && pnpm install --frozen-lockfile && pnpm run build)
	fi
done

echo "OK    .prusa-connect is ready"
