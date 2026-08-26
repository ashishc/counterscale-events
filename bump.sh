#!/bin/sh
# Small janky utility for bumping package versions across the monorepo.
#
# `npm pkg set` is still used to edit the version fields -- it only rewrites
# package.json and is agnostic to which package manager installs things, so it
# works fine alongside Yarn. Everything else goes through Yarn.

# get version from 1st argument
VERSION=$1

# error if no version
if [ -z "$VERSION" ]; then
    echo "Usage: bump.sh <version>"
    exit 1
fi

echo "Building ..."
yarn turbo build

for d in packages/*; do
    echo "Bumping $d to version $VERSION"
    npm pkg set -w $d version=$VERSION
done

echo ""
echo "Running yarn install to update lockfile"
yarn install

echo ""
echo "Next steps ..."
echo ""
echo "$ git diff  # Review changes"
echo "$ git commit -am \"$VERSION\""
echo "$ git tag v$VERSION"
echo "$ yarn workspaces foreach --all --no-private npm publish --tolerate-republish"
