#!/usr/bin/env bash
set -euo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd)"
root="$(mktemp -d "${TMPDIR:-/tmp}/dotfiles-migration.XXXXXX")"
trap 'rm -rf "$root"' EXIT
export HOME="$root/home with spaces"
config="$HOME/.config/mise"
source="$HOME/dotfiles/home/dot-config/mise"
mkdir -p "$source" "$config/conf.d"
printf '[tools]\n' > "$source/config.toml"
ln -s ../../dotfiles/home/dot-config/mise/config.toml "$config/config.toml"
printf '[env]\nLOCAL_ONLY = "preserved"\n' > "$config/config.local.toml"
printf '[env]\nPRIVATE_ONLY = "preserved"\n' > "$config/conf.d/private.local.toml"
chmod 600 "$config/conf.d/private.local.toml"

# Unknown files and conflicting local overrides must stop before moving anything.
printf 'custom\n' > "$config/custom.toml"
if bash "$repo/scripts/prepare-mise-config"; then
    echo 'Migration accepted an unknown config file.' >&2
    exit 1
fi
test -L "$config/config.toml"
rm "$config/custom.toml"
printf 'different\n' > "$source/config.local.toml"
if bash "$repo/scripts/prepare-mise-config"; then
    echo 'Migration overwrote a conflicting local override.' >&2
    exit 1
fi
test -L "$config/config.toml"
rm "$source/config.local.toml"

bash "$repo/scripts/prepare-mise-config"
test ! -e "$config"
backup="$(find "$HOME/.local/state/dotfiles/backups" -name mise -type d)"
cmp "$source/config.local.toml" "$backup/config.local.toml"
cmp "$source/conf.d/private.local.toml" "$backup/conf.d/private.local.toml"
test "$(find "$source/conf.d/private.local.toml" -perm 0600 -print)" = "$source/conf.d/private.local.toml"
test ! -r "$config/config.toml"
mkdir -p "$(dirname "$config")"
ln -s "$source" "$config"
# Reapplying does nothing, and moving the backup back would restore Stow links.
bash "$repo/scripts/prepare-mise-config"
test -f "$config/conf.d/private.local.toml"
rm "$config"
mv "$backup" "$config"
test "$config/config.toml" -ef "$source/config.toml"

# Unrelated configurations are not silently adopted.
rm "$config/config.toml"
printf '[tools]\n' > "$config/config.toml"
if bash "$repo/scripts/prepare-mise-config"; then
    echo 'Migration accepted unrelated mise configuration.' >&2
    exit 1
fi
test -f "$config/config.toml"

# A Stow setup with no local overrides works on macOS's Bash 3.2 too.
export HOME="$root/no-local-overrides"
mkdir -p "$HOME/.config/mise" "$HOME/dotfiles/home/dot-config/mise"
printf '[tools]\n' > "$HOME/dotfiles/home/dot-config/mise/config.toml"
ln -s ../../dotfiles/home/dot-config/mise/config.toml "$HOME/.config/mise/config.toml"
bash "$repo/scripts/prepare-mise-config"
test ! -e "$HOME/.config/mise"
echo 'Config migration tests passed.'
