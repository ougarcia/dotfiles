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
