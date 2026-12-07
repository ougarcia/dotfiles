#!/usr/bin/env bash
set -euo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd)"
root="$(mktemp -d "${TMPDIR:-/tmp}/dotfiles-docker.XXXXXX")"
trap 'rm -rf "$root"' EXIT
mise_bin="$(command -v mise)"
mkdir -p "$root/home/.config/mise" "$root/home/dotfiles" "$root/bin"
config="$root/home/.config/mise/config.toml"
cp "$repo/home/dot-config/mise/config.toml" "$config"

isolated_mise() (
    cd "$root"
    env -i HOME="$root/home" XDG_CONFIG_HOME="$root/home/.config" \
        PATH=/usr/bin:/bin DO_NOT_TRACK=1 "$mise_bin" "$@"
)

config_value() {
    isolated_mise config get --file "$config" "$1"
}

isolated_mise tasks validate

test "$(config_value bootstrap.apt.sources.docker.uris)" = https://download.docker.com/linux/ubuntu
test "$(config_value bootstrap.apt.sources.docker.components)" = stable
test "$(config_value bootstrap.apt.sources.docker.key)" = https://download.docker.com/linux/ubuntu/gpg
test "$(config_value bootstrap.apt.sources.docker.fingerprint)" = '9DC8 5822 9FC7 DD38 854A E2D8 8D81 803C 0EBF CD88'
for package in docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin; do
    test "$(config_value "bootstrap.packages.\"apt:$package\"")" = latest
done
for package in docker.io docker-compose-v2 docker-buildx; do
    if config_value "bootstrap.packages.\"apt:$package\"" > /dev/null 2>&1; then
        echo "Conflicting Ubuntu package declared: $package" >&2
        exit 1
    fi
done
test "$(config_value bootstrap.services.docker.scope)" = system
test "$(config_value bootstrap.services.docker.state)" = running
test "$(config_value bootstrap.services.docker.enabled)" = true
test "$(config_value 'bootstrap.packages."brew-cask:orbstack".os')" = macos

cat > "$root/bin/uname" <<'SH'
#!/bin/sh
[ "$*" = -s ] || exit 99
printf '%s\n' "$TEST_OS"
SH
cat > "$root/bin/sudo" <<'SH'
#!/bin/sh
printf '%s\n' "$0 $*" >> "$TEST_ROOT/commands"
exit 99
SH
chmod +x "$root/bin/uname" "$root/bin/sudo"
for command in docker systemctl usermod; do
    ln -s sudo "$root/bin/$command"
done
for os in Linux Darwin; do
    env -i HOME="$root/home" PATH="$root/bin:/usr/bin:/bin" \
        TEST_OS="$os" TEST_ROOT="$root" \
        bash "$repo/scripts/next-steps" > "$root/$os"
    grep -Fq 'docker info; docker compose version; docker buildx version' "$root/$os"
done
grep -Fq 'sudo usermod -aG docker "$(id -un)"' "$root/Linux"
grep -Fq 'root-equivalent access' "$root/Linux"
grep -Fq 'Log out completely and sign back in' "$root/Linux"
grep -Fq 'Open OrbStack once' "$root/Darwin"
grep -Fq 'Existing Homebrew-owned casks' "$root/Darwin"
if grep -Fq OrbStack "$root/Linux" || grep -Fq usermod "$root/Darwin"; then
    echo 'Docker next steps include instructions for the wrong platform.' >&2
    exit 1
fi
test ! -e "$root/commands"
echo 'Docker configuration and next-step tests passed.'
