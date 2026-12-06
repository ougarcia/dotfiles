---
name: human-communication
description: Write prose a human will read — commit messages, PR and issue descriptions, review notes, ticket writeups, status updates, explanations. Use when composing any message for a human reader, or when another skill needs to write for a human.
---

# Human Communication

Three habits carry a message to a human reader; the rest the model already does. Write for the **reader**, name the thing at its own **layer**, and don't **perform** the point.

## Write for the reader

The reader can already see the artifact — the diff, the code, the data, the screen. They read your message to learn what they are looking at and why. So the artifact carries the *how*; the message carries *what* changed and *why*. Prose that walks through the renamed function, the stripped prefix, the removed guard is narrating the artifact back to someone who is already looking at it. Cut it.

Lead with the problem, then the new behaviour, pitched at the level the reader reasons about rather than the code. A concrete example earns its place when it is phrased as behaviour.

## Name it at its layer

Describe the thing in the vocabulary of the layer it lives in. A term can be real, established, even correct elsewhere, and still be wrong here because it belongs to a neighbouring layer — most often the layer that *motivated* the work rather than the one the work *lives in*. Using it leaks that layer into a message that sits above or beside it.

Example — a change to the edit agent, which works on the core document model:

- Leaks the ingest layer: `Make run-in clauses editable`. "Run-in" is a DOCX ingest concept; the core model never carries it, and the change keys off `section_label`.
- Names its own layer: `Make section-opening paragraphs editable`. The core model's own word for the thing the code reasons about.

The run-in clause survives as the *motivating example* in the body; it is not the thing the subject names.

## Don't perform the point

State it once, plainly, then stop. A contrast — "X, not Y", an em-dash fragment tacked on the end — earns its place only when the reader would otherwise pick the wrong one of the two. `names its own layer, not the neighbouring one that motivated it` separates two things the reader would confuse, so it stays. `ruled out, not sampled` only restates "ruled out" with more drama, so cut the second half. The tell is a negative clause carrying no information the positive clause did not.

The rule of three and the escalating triple are the same reflex. When a triple is padding, keep the one term that does the work.
