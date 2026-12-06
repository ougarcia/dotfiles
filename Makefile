.PHONY: bundle stow init tools ssh test

export XDG_CONFIG_HOME := $(HOME)/.config

# Bootstrap commands
init: bundle stow tools
	@echo "✅ Environment setup complete"

stow: | $(HOMEBREW_PREFIX)/bin/stow
	stow --dotfiles --no-folding --target="$(HOME)" home

bundle: | $(HOMEBREW_PREFIX)/bin/brew
	brew bundle install --no-upgrade

tools: stow | $(HOMEBREW_PREFIX)/bin/mise
	mise install

ssh:
	mkdir -p "$(HOME)/.ssh"
	chmod 700 "$(HOME)/.ssh"
	@if [ ! -e "$(HOME)/.ssh/id_ed25519" ]; then \
		ssh-keygen -t ed25519 -f "$(HOME)/.ssh/id_ed25519" -N ""; \
	fi
	@ssh-add "$(HOME)/.ssh/id_ed25519" || \
		printf '%s\n' 'Could not add the key to an SSH agent. Start one and run make ssh again if needed.'
	@printf '\nPublic key to register with GitHub:\n'
	@cat "$(HOME)/.ssh/id_ed25519.pub"
	@if command -v pbcopy >/dev/null 2>&1 && pbcopy < "$(HOME)/.ssh/id_ed25519.pub"; then \
		echo 'Copied to the clipboard.'; \
	elif [ -n "$${WAYLAND_DISPLAY:-}" ] && command -v wl-copy >/dev/null 2>&1 && wl-copy < "$(HOME)/.ssh/id_ed25519.pub"; then \
		echo 'Copied to the clipboard.'; \
	elif [ -n "$${DISPLAY:-}" ] && command -v xclip >/dev/null 2>&1 && xclip -selection clipboard < "$(HOME)/.ssh/id_ed25519.pub"; then \
		echo 'Copied to the clipboard.'; \
	else \
		echo 'No usable clipboard found; copy the public key printed above.'; \
	fi

# Binary files we need
$(HOMEBREW_PREFIX)/bin/stow $(HOMEBREW_PREFIX)/bin/mise: bundle

$(HOMEBREW_PREFIX)/bin/brew:
	installer="$$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)" && \
		/bin/bash -c "$$installer"

test:
	bash tests/smoke.sh
