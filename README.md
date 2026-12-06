# Dotfiles

For Apple Silicon macOS and Ubuntu.

```sh
script="$(curl -fsSL https://raw.githubusercontent.com/ougarcia/dotfiles/HEAD/bootstrap)" && /bin/bash -c "$script"
```

Run `make` from `~/dotfiles` to apply packages, symlinks, and toolchains. Open a
new Zsh session afterward.

```sh
make ssh   # optional SSH key setup
make test  # isolated smoke tests
```

New SSH keys have no passphrase. Bootstrap sets origin to SSH; register your
public key with GitHub before using that remote.

Toolchain versions live in `home/dot-config/mise/config.toml`; edit them and run
`make tools` to apply.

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
