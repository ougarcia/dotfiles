.PHONY: bundle stow init ssh

# Bootstrap commands
init: bundle stow
	@echo "✅ Environment setup complete"

stow: | /opt/homebrew/bin/stow
	stow --dotfiles --no-folding --target="$(HOME)" home

bundle: | /opt/homebrew/bin/brew
	brew bundle install

ssh:
	mkdir -p "$(HOME)/.ssh"
	chmod 700 "$(HOME)/.ssh"
	@if [ ! -e "$(HOME)/.ssh/id_ed25519" ]; then \
		ssh-keygen -t ed25519 -f "$(HOME)/.ssh/id_ed25519" -N ""; \
	fi
	ssh-add "$(HOME)/.ssh/id_ed25519"
	pbcopy < "$(HOME)/.ssh/id_ed25519.pub"

# Binary files we need
/opt/homebrew/bin/stow: bundle

/opt/homebrew/bin/brew:
	installer="$$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)" && \
		/bin/bash -c "$$installer"
