#!/usr/bin/env bash
set -euo pipefail
umask 022

# Run after setup. All test configs, installations, and SSH keys use a temporary HOME.
if [[ "${1:-}" != --isolated ]]; then
    repo="$(cd "$(dirname "$0")/.." && pwd)"
    brew_prefix="$(brew --prefix)"
    mise_dir="$(dirname "$(command -v mise)")"
    test_root="$(mktemp -d "${TMPDIR:-/tmp}/dotfiles-smoke.XXXXXX")"
    trap 'rm -rf "$test_root"' EXIT
    mkdir -p "$test_root/home"
    env -i HOME="$test_root/home" \
        PATH="$mise_dir:$brew_prefix/bin:$brew_prefix/sbin:/usr/bin:/bin:/usr/sbin:/sbin" \
        TERM=xterm-256color MISE_YES=1 DO_NOT_TRACK=1 \
        HOMEBREW_NO_ANALYTICS=1 HOMEBREW_NO_AUTO_UPDATE=1 \
        DOTFILES_REPO="$repo" DOTFILES_TEST_ROOT="$test_root" \
        bash "$repo/tests/smoke.sh" --isolated
    exit
fi

export XDG_CONFIG_HOME="$HOME/.config"
repo="$DOTFILES_REPO"
root="$DOTFILES_TEST_ROOT"

# Make and Zsh must use the config location managed by Stow.
make_config_home="$(
    printf 'print-config-home:\n\t@printenv XDG_CONFIG_HOME\n' |
        XDG_CONFIG_HOME="$root/custom-config" make -s -C "$repo" -f Makefile -f - print-config-home
)"
test "$make_config_home" = "$HOME/.config"

# Test the links without running Brew against the host installation.
stow --dotfiles --no-folding --dir="$repo" --target="$HOME" home
stow --dotfiles --no-folding --dir="$repo" --target="$HOME" home
test -L "$HOME/.zshrc"
test -L "$HOME/.config/mise/config.toml"
test -L "$HOME/.config/nvim/init.lua"
if git config --file "$repo/home/dot-config/git/config" --get alias.wt; then
    echo 'The removed git wt alias is still present.' >&2
    exit 1
fi

mkdir -p "$root/outside" "$root/project" "$root/nvmrc" "$root/pnpm"
cd "$root/outside"
mise install
mise install
EXPECTED_NODE="$(mise exec -- node --version)"
EXPECTED_PNPM="$(mise exec -- pnpm --version)"
EXPECTED_GO="$(mise exec -- go version)"
EXPECTED_RUST="$(mise exec -- rustc --version)"
EXPECTED_CARGO="$(mise exec -- cargo --version)"
export EXPECTED_NODE EXPECTED_PNPM EXPECTED_GO EXPECTED_RUST EXPECTED_CARGO
DEFAULT_PNPM_HOME="$(mise exec -- printenv PNPM_HOME)"
test "$(PNPM_HOME= mise exec -- printenv PNPM_HOME)" = "$DEFAULT_PNPM_HOME"
test "$(PNPM_HOME="$root/custom-pnpm" mise exec -- printenv PNPM_HOME)" = "$root/custom-pnpm"
if [[ "$(uname -s)" = Linux ]]; then
    test "$(MISE_DATA_DIR="$HOME/.local/share/mise" XDG_DATA_HOME="$root/custom-data" mise exec -- printenv PNPM_HOME)" = "$root/custom-data/pnpm"
fi
mise exec -- uv --version
mise exec -- ruff --version
printf 'print("portable")\n' > example.py
mise exec -- ruff check example.py
printf 'package main\nfunc main() { println("portable") }\n' > main.go
mise exec -- go run main.go
printf 'fn main() { println!("portable"); }\n' > main.rs
mise exec -- rustc main.rs -o rust-smoke
./rust-smoke

# Check project selection without downloading a second Go/Rust toolchain.
mkdir -p "$root/go-version" "$root/rust-toolchain"
printf '1.24.0\n' > "$root/go-version/.go-version"
printf '[toolchain]\nchannel = "1.93.0"\n' > "$root/rust-toolchain/rust-toolchain.toml"
cd "$root/go-version"
mise trust
test "$(mise current go)" = 1.24.0
cd "$root/rust-toolchain"
mise trust
test "$(mise current rust)" = 1.93.0

# Select versions different from the global defaults.
project_node=22
[[ "$EXPECTED_NODE" != v22.* ]] || project_node=24
export PROJECT_NODE="$project_node"
project_pnpm=10.0.0
[[ "$EXPECTED_PNPM" != "$project_pnpm" ]] || project_pnpm=9.15.0
export PROJECT_PNPM="$project_pnpm"
printf '[tools]\nnode = "%s"\n' "$project_node" > "$root/project/mise.toml"
printf '%s\n' "$project_node" > "$root/nvmrc/.nvmrc"
printf '{"private":true,"packageManager":"pnpm@%s"}\n' "$project_pnpm" > "$root/pnpm/package.json"
for project in project nvmrc pnpm; do
    cd "$root/$project"
    mise trust
    mise install
done

# Exercise shell initialization and the single local-config hook.
printf 'export DOTFILES_LOCAL_LOADED=1\n' > "$HOME/.zshrc.local"
mkdir -p "$HOME/.local/bin"
printf 'export DOTFILES_LEGACY_LOADED=1\n' > "$HOME/.local/bin/.zshrc"
cd "$root/outside"
echo 'Checking Zsh startup and project version switching...'
if ! XDG_CONFIG_HOME="$root/custom-config" zsh -ic '
    set -ex
    [[ "$XDG_CONFIG_HOME" = "$HOME/.config" ]]
    [[ "$(node --version)" = "$EXPECTED_NODE" ]]
    [[ "$(pnpm --version)" = "$EXPECTED_PNPM" ]]
    [[ "$(command -v node)" = "$HOME"/.local/share/mise/* ]]
    [[ "$(command -v pnpm)" = "$HOME"/.local/share/mise/* ]]
    [[ "$(go version)" = "$EXPECTED_GO" ]]
    [[ "$(rustc --version)" = "$EXPECTED_RUST" ]]
    [[ "$(cargo --version)" = "$EXPECTED_CARGO" ]]
    [[ "$(command -v go)" = "$HOME"/.local/share/mise/* ]]
    [[ "$(command -v rustc)" = "$HOME"/* ]]
    [[ "$(command -v cargo)" = "$HOME"/* ]]
    [[ "$(command -v stow)" = "$HOMEBREW_PREFIX/bin/stow" ]]
    (( $+functions[zinit] ))
    (( ! $+functions[_direnv_hook] ))
    [[ "$DOTFILES_LOCAL_LOADED" = 1 ]]
    [[ -z "${DOTFILES_LEGACY_LOADED:-}" ]]
    case "$OSTYPE" in
        darwin*) [[ "$PNPM_HOME" = "$HOME/Library/pnpm" ]] ;;
        *) [[ "$PNPM_HOME" = "$HOME/.local/share/pnpm" ]] ;;
    esac
    [[ ":$PATH:" = *":$PNPM_HOME/bin:"* ]]
    mkdir -p "$PNPM_HOME/bin"
    printf "%s\n" "#!/bin/sh" "echo pnpm-global" > "$PNPM_HOME/bin/dotfiles-pnpm-global"
    chmod +x "$PNPM_HOME/bin/dotfiles-pnpm-global"
    [[ "$(dotfiles-pnpm-global)" = pnpm-global ]]
    cd "$DOTFILES_TEST_ROOT/project"
    [[ "$(node -p '\''process.versions.node.split(".")[0]'\'')" = "$PROJECT_NODE" ]]
    cd "$DOTFILES_TEST_ROOT/nvmrc"
    [[ "$(node -p '\''process.versions.node.split(".")[0]'\'')" = "$PROJECT_NODE" ]]
    cd "$DOTFILES_TEST_ROOT/pnpm"
    [[ "$(pnpm --version)" = "$PROJECT_PNPM" ]]
    cd "$DOTFILES_TEST_ROOT/outside"
    [[ "$(node --version)" = "$EXPECTED_NODE" ]]
    [[ "$(pnpm --version)" = "$EXPECTED_PNPM" ]]
' > "$root/zsh.log" 2>&1; then
    cat "$root/zsh.log" >&2
    exit 1
fi

# Never touch the real SSH agent or clipboard, even on macOS.
mkdir -p "$root/bin"
printf '#!/bin/sh\nexit 2\n' > "$root/bin/ssh-add"
printf '#!/bin/sh\nexit 1\n' > "$root/bin/pbcopy"
chmod +x "$root/bin/ssh-add" "$root/bin/pbcopy"
make -C "$repo" ssh PATH="$root/bin:$PATH"
before="$(cksum "$HOME/.ssh/id_ed25519" "$HOME/.ssh/id_ed25519.pub")"
make -C "$repo" ssh PATH="$root/bin:$PATH"
test "$before" = "$(cksum "$HOME/.ssh/id_ed25519" "$HOME/.ssh/id_ed25519.pub")"

nvim --clean --headless '+lua assert(vim.fn.has("nvim-0.12") == 1); assert(vim.pack ~= nil)' +qa
echo 'Dotfiles smoke tests passed.'
