To bootstrap:

```sh
script="$(curl -fsSL https://raw.githubusercontent.com/ougarcia/dotfiles/HEAD/bootstrap)" && /bin/bash -c "$script"
```

Run `make` from `~/dotfiles` to reapply packages and symlinks. SSH setup is optional:

```sh
make ssh
```

This preserves an existing Ed25519 key or creates one without a passphrase, adds
it to the macOS SSH agent, and copies the public key to the clipboard. Bootstrap
switches this repository's remote to SSH; add the public key to GitHub before
using that remote if it is not already registered.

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
