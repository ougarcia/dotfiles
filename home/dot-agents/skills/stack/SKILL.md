---
name: stack
description: Create and update GitHub stacked PRs from jj revisions using `gh stack link`. Use when the user wants to stack a PR on another, open a stacked PR on a jj revision, grow an existing stack, or mentions "gh stack" / "stacked PRs".
---

# Stacked PRs with jj

A **stack** is a linear chain of jj revisions, each carrying a bookmark; GitHub learns the chain from one command. Each link is an ordinary branch-backed PR whose base is the branch below it, so branch protections and merges work per PR.

**`gh stack link` is the only gh-stack command to use here.** Every other subcommand (`checkout`, `rebase`, `sync`, `up`/`down`, `submit`) drives local git branch state and collides with jj. `link` touches GitHub only — it's built for external branch tools (jj, Sapling, git-town) and keeps no local tracking state. Reach for the others only if the user has abandoned jj for this repo.

`link` takes branches/PRs **bottom-to-top**, auto-pushes each branch, reuses any open PR on a branch, creates a PR for branches without one (chaining each base to the branch below), and links them into a stack.

## Steps

1. **Map the stack.** Run `jj log` and identify the revisions to stack, bottom (closest to trunk) to top. Confirm the chain and the trunk base (usually `main`) with the user. Done when you have an ordered list of revisions and know which already have PRs.

2. **Prepare every revision.** `link` needs each revision to have a bookmark (its head branch) and a description (its PR title). For each revision in the chain that lacks either:
   ```bash
   jj describe <rev> -m "PR title"          # skip if already described
   jj bookmark create <name> -r <rev>       # skip if it already has a bookmark
   ```
   Done when every revision in the chain has both a bookmark and a description.

3. **Link the stack.** Pass bookmarks bottom-to-top:
   ```bash
   gh stack link <bottom-branch> <next> ... <top-branch>
   ```
   Add `--base <trunk>` if the bottom does not target `main`. Add `--open` to mark PRs ready for review (default is draft). Done when the command reports the stack created/updated.

4. **Verify.** Run `gh stack view` and confirm the chain, bases, and PR numbers match the intended order. Done when the displayed stack matches the map from step 1.

## Growing an existing stack

To append to a stack that already exists on GitHub, pass its **stack number** (from the GitHub stack UI / `gh stack view`) as the first argument, then only the new branches:
```bash
gh stack link <stack-number> <new-branch> ...
```
Args already in the stack are skipped; the rest are appended to the top.

## Updating after edits

Editing any revision in the chain (amend, `jj describe`, rebase) leaves its bookmark attached and auto-rebases descendants. Re-run the same `gh stack link ...` to re-push every branch and update the PRs. Nothing else is needed to sync.

## Gotchas

- **Bottom-to-top ordering is load-bearing** — reversing it chains the bases backwards.
- **A described revision becomes the PR title/body** — an undescribed revision yields an empty-titled PR.
- **The Preview must be enabled** for the repo's org (Team/Enterprise). If `link` reports the stack feature is unavailable, fall back to plain per-PR bases (`gh pr create --base <parent-branch>`).
