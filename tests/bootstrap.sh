#!/usr/bin/env bash
set -euo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd)"
root="$(mktemp -d "${TMPDIR:-/tmp}/dotfiles-bootstrap.XXXXXX")"
trap 'rm -rf "$root"' EXIT
home="$root/home with spaces"
mkdir -p "$root/bin" "$home"

# Stub only the downloads and handoff. Never install into the real HOME.
cat > "$root/bin/curl" <<'SH'
#!/bin/sh
[ "$*" = '-fsSL https://mise.run' ] || exit 99
[ "${FAIL_DOWNLOAD:-0}" = 0 ] || exit 22
echo download >> "$TEST_ROOT/downloads"
cat "$TEST_ROOT/installer"
SH
cat > "$root/installer" <<'SH'
set -eu
[ "$MISE_VERSION" = v2026.12.4 ]
[ "$MISE_INSTALL_PATH" = "$HOME/.local/bin/mise" ]
mkdir -p "$HOME/.local/bin"
cp "$TEST_ROOT/mise" "$MISE_INSTALL_PATH"
SH
cat > "$root/mise" <<'SH'
#!/bin/sh
set -eu
[ . -ef "$HOME" ]
[ "$XDG_CONFIG_HOME" = "$HOME/.config" ]
[ "${PATH%%:*}" = "$HOME/.local/bin" ]
printf '%s\n' "$@" > "$TEST_ROOT/args"
SH
chmod +x "$root/bin/curl" "$root/mise"

run_bootstrap() {
    env -i HOME="$home" PATH="$root/bin:/usr/bin:/bin" \
        TEST_ROOT="$root" FAIL_DOWNLOAD="${FAIL_DOWNLOAD:-0}" \
        bash "$repo/bootstrap" "$@"
}

printf '%s\n' bootstrap --from https://github.com/ougarcia/dotfiles.git \
    --from-dir "$home/dotfiles" --config-dir home/dot-config/mise \
    --dry-run --skip user > "$root/expected"
run_bootstrap --dry-run --skip user
cmp "$root/args" "$root/expected"

# Reruns reuse mise, preserving a version the user may have upgraded.
run_bootstrap --dry-run --skip user
cmp "$root/args" "$root/expected"
test "$(wc -l < "$root/downloads" | tr -d ' ')" = 1

# A failed download must not execute an empty installer and report success.
rm "$home/.local/bin/mise" "$root/args"
if FAIL_DOWNLOAD=1 run_bootstrap; then
    echo 'Bootstrap accepted a failed mise download.' >&2
    exit 1
fi
test ! -e "$root/args"
echo 'Bootstrap handoff tests passed.'
