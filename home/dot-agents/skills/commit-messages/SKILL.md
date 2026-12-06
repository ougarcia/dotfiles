---
name: commit-messages
description: Write a commit message for the reviewer.
disable-model-invocation: true
---

# Commit Messages

Load the `/human-communication` skill and write the message with it: the reader
is the reviewer, the artifact is the diff. Then apply the commit format below.

## Subject

Imperative, one line, no trailing period. The "name it at its layer" habit
lands here first — the subject is the change named in its own vocabulary.

## Body

Optional. Add one only when the *why* isn't obvious from the subject. Keep it
to the reviewer's altitude — what and why — and out of the diff.
