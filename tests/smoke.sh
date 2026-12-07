#!/usr/bin/env bash
set -euo pipefail
umask 022

# Run after setup. All test configs, installations, and SSH keys use a temporary HOME.
if [[ "${1:-}" != --isolated ]]; then
    if [[ "$EUID" = 0 ]]; then
        echo "Run smoke tests as a normal user, not root." >&2
        exit 1
    fi
    repo="$(cd "$(dirname "$0")/.." && pwd)"
    case "$(uname -s)" in
        Darwin) brew_prefix=/opt/homebrew ;;
        Linux) brew_prefix=/home/linuxbrew/.linuxbrew ;;
    esac
    mise_bin="$(command -v mise)"
    mise_dir="$(dirname "$mise_bin")"
    test_root="$(mktemp -d "${TMPDIR:-/tmp}/dotfiles-smoke.XXXXXX")"
    trap 'rm -rf "$test_root"' EXIT
    mkdir -p "$test_root/bin" "$test_root/home/.local/bin" "$test_root/home/dotfiles"
    # Native bootstrap may otherwise write a system-wide last-applied record.
    printf '#!/bin/sh\nexit 1\n' > "$test_root/bin/sudo"
    chmod +x "$test_root/bin/sudo"
    ln -s "$mise_bin" "$test_root/home/.local/bin/mise"
    # Copy uncommitted changes too; never deploy links back into the real checkout.
    cp -R "$repo/home" "$repo/scripts" "$repo/tests" "$repo/bootstrap" "$repo/.gitignore" "$test_root/home/dotfiles/"
    # Test the shared setup, not this host's private overrides or exclusions.
    find "$test_root/home/dotfiles/home/dot-config/mise" \
        \( -type f -o -type l \) -name '*.local.toml' -delete
    repo="$test_root/home/dotfiles"
    env -i HOME="$test_root/home" \
        PATH="$test_root/bin:$mise_dir:$brew_prefix/bin:$brew_prefix/sbin:/usr/bin:/bin:/usr/sbin:/sbin" \
        TERM=xterm-256color MISE_YES=1 DO_NOT_TRACK=1 GIT_CONFIG_NOSYSTEM=1 \
        HOMEBREW_NO_ANALYTICS=1 HOMEBREW_NO_AUTO_UPDATE=1 \
        DOTFILES_REPO="$repo" DOTFILES_TEST_ROOT="$test_root" \
        bash "$repo/tests/smoke.sh" --isolated
    exit
fi

export XDG_CONFIG_HOME="$HOME/.config"
repo="$DOTFILES_REPO"
root="$DOTFILES_TEST_ROOT"

git -C "$repo" init -q
git -C "$repo" add .
git -C "$repo" -c user.name=Smoke -c user.email=smoke@example.invalid commit -qm 'Smoke snapshot'
git -C "$repo" remote add origin "$repo"
bash "$repo/tests/bootstrap.sh"
bash "$repo/tests/docker.sh"

# An existing Stow-style file link is accepted without force. Only dotfiles are
# applied: tests must never install host packages or change the real login shell.
ln -s dotfiles/home/dot-zshrc "$HOME/.zshrc"
cd "$root"
mise bootstrap --from "$repo" --from-dir "$repo" \
    --config-dir home/dot-config/mise --only dotfiles,mise-shell-activate --yes
mise bootstrap --only dotfiles,mise-shell-activate --yes
mise dot status --missing
test -L "$HOME/.zshrc"
test -L "$HOME/.zshenv"
test -L "$HOME/.p10k.zsh"
test -L "$HOME/.config/mise"
test -f "$HOME/.config/mise/config.toml"
test -L "$HOME/.config/nvim/init.lua"
test -L "$HOME/.config/rex/init.lua"
test -L "$HOME/.pi/agent/settings.json"
test -L "$HOME/.pi/agent/mcp.json"
test -L "$HOME/.pi/agent/extensions/subagent/index.ts"
test -L "$HOME/.agents/skills/rex/SKILL.md"
test -x "$HOME/.local/bin/subagent"
test ! -e "$HOME/.pi/agent/auth.json"
test ! -e "$HOME/.pi/agent/mcp-auth.json"
git -C "$repo" diff --exit-code
if git config --file "$repo/home/dot-config/git/config" --get alias.wt; then
    echo 'The removed git wt alias is still present.' >&2
    exit 1
fi

mkdir -p "$root/outside" "$root/project" "$root/nvmrc" "$root/pnpm"
cd "$root/outside"
mise install
mise install
mise exec -- pi --version
mise exec -- node --test "$repo/tests/agents.test.mjs" \
    "$repo/home/dot-pi/agent/extensions/pi-jujutsu-nearest-bookmark/jj-context.test.ts" \
    "$repo"/home/dot-pi/agent/extensions/subagent/test/*.test.ts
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

# OrbStack's executable path comes from mise; its completions belong to Zsh.
mkdir -p "$HOME/.orbstack/bin" "$HOME/.orbstack/shell/completions/zsh"
printf '#!/bin/sh\necho orbstack-cli\n' > "$HOME/.orbstack/bin/dotfiles-orbstack"
chmod +x "$HOME/.orbstack/bin/dotfiles-orbstack"
printf '#compdef dotfiles-orbstack\n' > "$HOME/.orbstack/shell/completions/zsh/_dotfiles_orbstack"
test "$(mise exec -- dotfiles-orbstack)" = orbstack-cli

# Exercise shell initialization and the single local-config hook.
mkdir -p "$root/shadow-bin"
printf '#!/bin/sh\necho shadow-node\n' > "$root/shadow-bin/node"
chmod +x "$root/shadow-bin/node"
printf 'export DOTFILES_LOCAL_LOADED=1\nexport PATH="%s:$PATH"\n' "$root/shadow-bin" > "$HOME/.zshrc.local"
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
    [[ "$(whence -p mise)" = "$HOME/.local/bin/mise" ]]
    (( $+functions[zinit] ))
    [[ "$(dotfiles-orbstack)" = orbstack-cli ]]
    [[ "${_comps[dotfiles-orbstack]:-}" = _dotfiles_orbstack ]]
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

# Login shells get shims even without interactive activation.
zsh -lc '[[ "$(node --version)" = "$EXPECTED_NODE" ]] && [[ "$(pnpm --version)" = "$EXPECTED_PNPM" ]]'

# Never touch the real SSH agent or clipboard, even on macOS.
mkdir -p "$root/bin"
printf '#!/bin/sh\nexit 2\n' > "$root/bin/ssh-add"
printf '#!/bin/sh\nexit 1\n' > "$root/bin/pbcopy"
chmod +x "$root/bin/ssh-add" "$root/bin/pbcopy"
PATH="$root/bin:$PATH" mise run ssh
before="$(cksum "$HOME/.ssh/id_ed25519" "$HOME/.ssh/id_ed25519.pub")"
PATH="$root/bin:$PATH" mise run ssh
test "$before" = "$(cksum "$HOME/.ssh/id_ed25519" "$HOME/.ssh/id_ed25519.pub")"

nvim --clean --headless '+lua assert(vim.fn.has("nvim-0.12") == 1); assert(vim.pack ~= nil)' +qa
echo 'Dotfiles smoke tests passed.'
