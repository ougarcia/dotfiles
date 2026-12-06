# Dotfiles

For single-user Apple Silicon macOS and Ubuntu machines. Run as your normal
user with sudo access, not as root:

```sh
script="$(curl -fsSL https://raw.githubusercontent.com/ougarcia/dotfiles/HEAD/bootstrap)" && /bin/bash -c "$script"
```

The entrypoint installs OS prerequisites, retains the Homebrew CLI, installs a
standalone mise (initially pinned to 2026.12.4), and clones this repository into
`~/dotfiles`. Mise then installs packages and toolchains, deploys dotfiles, and
sets the login shell to the installed Zsh. Start a new login session afterward
and run `mise doctor`.

macOS Command Line Tools, sudo, app sign-ins, and privacy permissions may require
interaction. Bootstrap prints a checklist of the remaining manual steps.

## Apply and maintain

Run setup commands from `~/dotfiles` so another project's mise configuration
does not become part of your machine setup:

```sh
cd ~/dotfiles
mise bootstrap --dry-run  # preview before applying
mise bootstrap           # install missing packages/tools and apply config
mise bootstrap status    # inspect the current state
mise bootstrap --update  # fast-forward the checkout and apply its configuration
mise bootstrap --upgrade # explicitly upgrade packages/tools within their pins
mise self-update         # explicitly update the standalone mise executable
mise run test            # isolated smoke tests; no host packages or shell changes
mise run ssh             # optional SSH key setup
```

The global config directory `~/.config/mise` links to
`~/dotfiles/home/dot-config/mise`. Package declarations and toolchain versions
live in its `config.toml`. Use `mise bootstrap packages apply` for just packages,
`mise dot apply` for dotfiles, or `mise install` for just toolchains. The `home`
group preserves the `home/dot-*` layout and links files individually.

The supported config location is `~/.config`; shell startup and the entrypoint
set `XDG_CONFIG_HOME` accordingly. Keep machine-specific values in
`~/.config/mise/config.local.toml` (or `conf.d/*.local.toml`), `~/.zshrc.local`, and
Git's existing local includes. `*.local.toml` files are ignored by Git. There is
no dotfile history watcher or background synchronization.

New SSH keys have no passphrase. Existing keys are preserved. New clones keep an
HTTPS origin; register your public key before switching a remote to SSH.

## Homebrew compatibility and recovery

Mise's `brew:` and `brew-cask:` backends install packages themselves; they do not
run `brew`. Homebrew remains available for troubleshooting, unsupported packages,
and ad hoc installs. An existing Homebrew-installed cask stays Homebrew-owned:
update those apps with `brew upgrade --cask`, not `mise bootstrap --upgrade`.

Mise's cask backend is not a complete Homebrew replacement. If an app uses an
unsupported installer step, install it with `brew install --cask <name>` and
rerun mise bootstrap; mise recognizes that Homebrew owns it. Fresh macOS cask
installation still needs validation on a disposable Mac.

Bootstrap stops on conflicting dotfiles; it never passes blanket force or prune
flags. Review `mise dot diff` and move conflicting files to a backup before
applying. No packages are automatically removed. A failed bootstrap keeps its
earlier changes: fix the reported problem and rerun it.

## Migrating an existing Stow setup

Pull this revision, then rerun `bash bootstrap` from `~/dotfiles`. Existing Stow
file links can be reused without unstowing. If `~/.config/mise` is a real
directory containing this repository's stowed `config.toml`, the entrypoint:

1. Checks for unknown files and conflicting local overrides, stopping without
   moving anything when either needs review.
2. Moves the old directory into a timestamped backup under
   `~/.local/state/dotfiles/backups/`.
3. Copies regular `*.local.toml` overrides into the new, Git-ignored locations.
4. Lets mise link the config directory and apply the rest of the setup.

An unrelated mise config or a directory symlink pointing elsewhere is never
silently replaced. Back it up and merge it manually first. To restore the old
config arrangement, remove only the new `~/.config/mise` symlink and move the
backed-up `mise` directory back there. This restores configuration links, not
package versions or the login shell.

An old Homebrew-installed mise is not automatically uninstalled. After checking
`whence -p mise` in a fresh Zsh session points to `~/.local/bin/mise`, you can remove
the old formula with `brew uninstall mise`. The old Stow package can likewise be
removed manually once you no longer need it.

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
