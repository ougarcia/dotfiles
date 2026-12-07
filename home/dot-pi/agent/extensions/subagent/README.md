# Pi Subagent

Observable, persistent Pi subagents for independent reviews, investigations, and delegated implementation.

This is a Rex port of [badlogic/pi-subagent](https://github.com/badlogic/pi-subagent). Each subagent starts as a **minimized floating block in its parent's Rex tab**, with a dedicated Pi JSONL transcript. The parent can inspect status, wait for durable results, steer active work, queue follow-ups, or focus the child TUI. New children do not take focus or change the parent's split layout. Messaging and results still use the original inbox/transcript protocol.

## Requirements

- Pi
- Node.js 22.19 or newer
- Rex, running the parent Pi inside a Rex terminal (`REX_BLOCK`)
- The `rex` CLI, either on `PATH` or in `REX_BIN_DIR`

## Install

The source of truth is `~/dotfiles/home/dot-pi/agent/extensions/subagent`. Apply the dotfiles from the repo root:

```sh
cd ~/dotfiles
mise dot apply
```

Mise symlinks the extension files into `~/.pi/agent/extensions/subagent/` and the CLI wrapper into `~/.local/bin/subagent`. No separate extension checkout or npm install is needed. If an older installation points to `~/code/pi-subagent`, remove that extension symlink before applying; keep any separate checkout until its changes are preserved.

Run `/reload` in an existing Pi session. The extension contributes its bundled skill automatically.

## Usage

Spawn with a descriptive name using the parent session's provider, model, and thinking level:

```sh
subagent spawn --name review --prompt "Review the current diff independently"
```

Names appear in the parent UI. Generated handles remain the stable identifiers used by management commands.

Override the model configuration when needed:

```sh
subagent spawn \
  --provider openai-codex \
  --model gpt-5.4-mini \
  --thinking low \
  --prompt "Find the relevant implementation"
```

Provide multiple prompt fragments and files:

```sh
subagent spawn \
  --file /tmp/spec.md \
  --prompt "Implement this specification" \
  --prompt "Run the targeted tests"
```

Restrict tools for a read-only investigation:

```sh
subagent spawn --tools read,grep,find,ls --prompt "Investigate the failure"
```

Manage a run by its generated handle:

```sh
subagent status a1b2c3
subagent rename a1b2c3 "error handling review"
subagent send a1b2c3 "Focus on error handling"
subagent send a1b2c3 --follow-up "Then summarize"
subagent wait a1b2c3
subagent stop a1b2c3          # close the pane, retain history
subagent list
subagent list --all          # include stopped/exited runs
subagent wait a1b2c3         # a completed result remains readable after stop
subagent stop a1b2c3 --purge # explicitly delete transcript and metadata
```

Use `/subagent` to select, restore, and focus an active child's Rex block. The parent TUI keeps running. You can also open it from Rex's minimized-block UI and minimize it again when finished. The status widget shows active names (or handles for unnamed runs) and their current state.

## Completion notifications and retained history

The parent checks for completed turns once per second and posts a visible `subagent_completed` message with the handle and result-retrieval command. In the TUI it also shows a notification. You can keep working instead of blocking on `subagent wait`.

These notifications **do not start a model turn or steer active work**. Pi defers them safely while the parent is streaming. Delivered notifications are remembered from the parent's transcript, so `/reload` does not repeat them. A subsequent completed assignment can notify again.

`subagent stop HANDLE` closes the child's pane but preserves its transcript and metadata. `status` prints the transcript path; `list --all` includes archived runs. `wait HANDLE` can still retrieve a completed final response after stopping. If a new turn was interrupted, `wait` reports that interruption instead of returning an earlier result; its transcript remains available for inspection. Retained history is not automatically relaunched or expired.

Use `subagent stop HANDLE --purge` only when you explicitly want to delete that history. Parent shutdown also retains histories of children that already exited.

## Isolation

Optional spawn flags:

- `--tools <names>`: comma-separated tool allowlist
- `--no-extensions`: disable extension discovery while retaining the control bridge
- `--no-skills`: disable skills
- `--no-prompt-templates`: disable prompt templates
- `--no-context-files`: ignore repository instruction files

Nested subagents are disabled. Child sessions do not receive the subagent skill. Children survive `/reload`. When their spawning Pi session quits or is replaced, running children are suspended: their panes close, but transcript and metadata are kept. Resuming that parent session inside Rex relaunches them minimized in its current tab, idle with their full history. `subagent stop` closes only the child's pane and archives its run; only `stop --purge` deletes its history.

The parent session is resolved from `REX_BLOCK` through the Rex CLI on each launch, including resume. `REX_SESSION` is not required or trusted because it can be absent or stale after moving a pane.

Children receive the parent's PATH and `PI_CODING_AGENT_DIR`; other environment comes from Rex's server. Each block directly runs Pi, without typing a command into a shell. Rex creates the floating layer and minimizes it in two API calls, so it may appear briefly; the tiled layout never changes. Exited panes are kept open for inspection; liveness checks the process, not pane existence.

Run metadata uses version 2. Existing version-1 tmux runs are not migrated or managed by this port; stop them with the original version before switching.

## Tests

```sh
npm test             # isolated CLI, hosting, and lifecycle tests with a fake Rex
npm run test:live    # opt-in tests against a real Rex server
```

The live suite creates and cleans up its own temporary Rex session. It does not invoke a model or alter your existing workspace.
