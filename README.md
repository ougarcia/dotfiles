# Dotfiles

One-command setup for single-user Apple Silicon macOS and Ubuntu machines.
Run as your normal user with sudo access, not as root. Requires curl:

```sh
script="$(curl -fsSL https://raw.githubusercontent.com/ougarcia/dotfiles/HEAD/bootstrap)" && /bin/bash -c "$script"
```

The script installs mise if needed, then hands off to `mise bootstrap --from`.
Mise clones this repo into `~/dotfiles`, links its global configuration, and
handles packages, toolchains, dotfiles, shell activation, and the login shell.
There is no separate installation pipeline or automatic migration logic.

Sudo, app sign-ins, and macOS permissions may require interaction. After setup,
start a new login session and run `mise doctor`.

## Configuration

`~/.config/mise` links to `~/dotfiles/home/dot-config/mise`. Its `config.toml`
declares the setup:

- `[tools]`: versioned runtimes and CLI tools, including Node, pnpm, and Pi.
- `[bootstrap.packages]`: packages through mise's apt, brew, and brew-cask managers.
- `[dotfile_groups.home]`: links files from `home/dot-*` into your home directory.
- Native bootstrap settings: macOS Command Line Tools, shell activation, and Zsh.
- The `bootstrap` task: Linux Rex installation and the remaining manual steps.

Mise installs Homebrew formulae itself; bootstrap does not install the Homebrew
CLI. An existing Homebrew installation can still manage those packages. Existing
Homebrew-owned casks remain Homebrew-owned and need `brew upgrade --cask`.
Fresh macOS cask installation still needs validation on a disposable Mac.

Machine-local settings belong in `~/.config/mise/config.local.toml`,
`~/.zshrc.local`, and Git's existing local includes. `*.local.toml` files are
Git-ignored. The supported config location is `~/.config`.

## Apply and maintain

Run from `~/dotfiles` so another project's mise configuration is not included:

```sh
cd ~/dotfiles
mise bootstrap --dry-run  # preview
mise bootstrap           # apply
mise bootstrap status    # inspect
mise bootstrap --update  # fast-forward this checkout and apply
mise bootstrap --upgrade # upgrade packages/tools within their pins
mise self-update         # update mise itself
mise run test            # isolated smoke tests; no host packages or shell changes
mise run ssh             # optional SSH key setup
```

For individual parts, use `mise bootstrap packages apply`, `mise dot apply`, or
`mise install`. Pi is installed by mise; it does not need `pnpm setup` or a
separate Homebrew Node installation.

## Existing machines

Mise stops on conflicting dotfiles or an unrelated config directory. Review the
reported paths, back up files you want to replace, then rerun. Bootstrap does not
force, prune, adopt, or back up existing files automatically.

An existing Stow directory at `~/.config/mise` must be moved aside before mise can
link this repo's configuration there. Preserve any local overrides yourself.
For live extension checkouts or machine-specific Pi configuration, use a local
dotfile-group exclusion; a local group replaces the entire group declaration.

Setup follows mise's native order: dotfiles and shell activation precede the tools
phase. A failed run keeps its earlier changes. Keep your current terminal and
working tool installations until bootstrap succeeds and a new shell can run Pi.

Credentials and sessions are not in this repo. New SSH keys created by the optional
SSH task have no passphrase; existing keys are preserved. Clones use HTTPS, so
register your public key before switching a Git remote to SSH.

## Neovim

The modular config in `home/dot-config/nvim/` follows
[nvim-lua/kickstart.nvim](https://github.com/nvim-lua/kickstart.nvim), with personal
UI, language, and completion overrides. It uses Neovim 0.12's built-in
`vim.pack` plugin manager and Blink v1. Format-on-save remains enabled.

- Inspect plugins: `:lua vim.pack.update(nil, { offline = true })`
- Update plugins: `:lua vim.pack.update()`; review, then `:write` to apply or
  `:quit` to cancel. Restart Neovim after applying updates.
- Commit `home/dot-config/nvim/nvim-pack-lock.json` with plugin updates.
- After pulling a changed lockfile on another machine, restart to install missing
  plugins, then run `:lua vim.pack.update(nil, { target = 'lockfile' })` to
  synchronize existing checkouts.

LSP shortcuts follow current Kickstart: `grd` definition, `grr` references,
`gri` implementation, `grt` type definition, `grn` rename, `gra` code action,
`gO` document symbols, and `gW` workspace symbols. Tab, Enter, and Ctrl-y accept
completion; Tab/Shift-Tab navigate snippet placeholders when the menu is closed.
