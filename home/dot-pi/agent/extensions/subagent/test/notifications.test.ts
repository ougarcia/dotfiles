import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import extension from "../index.ts";
import { readMetadata, updateMetadata, writeMetadata, type RunMetadata } from "../shared.ts";

let dir: string;
let env: NodeJS.ProcessEnv;
let run: RunMetadata;
let runtimes: ReturnType<typeof runtime>[];
function runtime(entries: any[] = [], hasUI = false) {
  const handlers: Record<string, Function> = {};
  const messages: { message: any; options: any }[] = [];
  const toasts: string[] = [];
  const pi = {
    on(name: string, fn: Function) { handlers[name] = fn; },
    registerCommand() {},
    setSessionName() {},
    sendMessage(message: any, options: any) {
      messages.push({ message, options });
      entries.push({ type: "custom_message", ...message });
    },
  };
  extension(pi as any);
  const ctx = {
    hasUI,
    isIdle: () => false, // Completion must not steer or wake a busy parent.
    sessionManager: { getSessionId: () => "parent", getSessionFile: () => run.sessionFile, getEntries: () => entries },
    ui: { setWidget() {}, theme: { fg: (_color: string, text: string) => text }, notify: (text: string) => toasts.push(text) },
  };
  const result = { handlers, messages, entries, ctx, toasts };
  runtimes.push(result);
  return result;
}
function cli(...args: string[]) {
  return spawnSync(process.execPath, [resolve(import.meta.dirname, "../subagent.ts"), ...args], { encoding: "utf8" });
}
function complete(id: string, stopReason = "stop") {
  updateMetadata(run.runDir, { state: "idle", hasStarted: true, completedResultId: id });
  writeFileSync(run.sessionFile, JSON.stringify({ type: "message", id, parentId: null,
    message: { role: "assistant", stopReason, content: [{ type: "text", text: "saved result" }] } }) + "\n");
}
beforeEach(() => {
  env = { ...process.env };
  delete process.env.PI_SUBAGENT_RUN_DIR;
  dir = mkdtempSync(join(tmpdir(), "pi-subagent-notifications-"));
  process.env.PI_CODING_AGENT_DIR = dir;
  process.env.PI_SESSION_ID = "parent";
  runtimes = [];
  const runDir = join(dir, "subagents", "abcdef");
  mkdirSync(runDir, { recursive: true });
  run = {
    version: 2, handle: "abcdef", name: "review", parentSessionId: "parent", rexSessionId: "session:parent",
    runDir, sessionFile: join(runDir, "session.jsonl"), cwd: dir, provider: "test", model: "test", thinking: "low",
    state: "starting", hasStarted: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  };
  writeMetadata(run);
  writeFileSync(run.sessionFile, "");
});
afterEach(async () => {
  for (const rt of runtimes) await rt.handlers.session_shutdown?.({ reason: "reload" }, rt.ctx);
  for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key];
  Object.assign(process.env, env);
  rmSync(dir, { recursive: true, force: true });
});

test("completion polling notifies a headless/busy parent without wait or an automatic turn", async () => {
  const parent = runtime();
  await parent.handlers.session_start({}, parent.ctx);
  assert.equal(parent.messages.length, 0);
  complete("first");
  await new Promise(resolveDelay => setTimeout(resolveDelay, 1150));
  assert.equal(parent.messages.length, 1);
  assert.equal(parent.messages[0].options.triggerTurn, false);
  assert.equal(parent.messages[0].options.deliverAs, undefined);
  assert.match(parent.messages[0].message.content, /review \(abcdef\) finished/);
  assert.match(parent.messages[0].message.content, /subagent wait abcdef/);
  assert.equal(parent.messages[0].message.display, true);
});

test("delivered completions deduplicate across reload, but subsequent results notify again", async () => {
  complete("first");
  const parent = runtime();
  await parent.handlers.session_start({}, parent.ctx);
  assert.equal(parent.messages.length, 1);
  await parent.handlers.session_shutdown({ reason: "reload" }, parent.ctx);
  const reloaded = runtime(parent.entries);
  await reloaded.handlers.session_start({}, reloaded.ctx);
  assert.equal(reloaded.messages.length, 0);
  complete("second");
  await new Promise(resolveDelay => setTimeout(resolveDelay, 1150));
  assert.equal(reloaded.messages.length, 1);
  assert.equal(reloaded.messages[0].message.details.resultId, "second");
});

test("notifications are scoped to the active parent session", async () => {
  complete("first");
  updateMetadata(run.runDir, { parentSessionId: "another-parent" });
  const parent = runtime();
  await parent.handlers.session_start({}, parent.ctx);
  assert.equal(parent.messages.length, 0);
});

test("an archived completion still notifies if the pane was stopped before the parent checked", async () => {
  complete("first");
  updateMetadata(run.runDir, { state: "exited", stoppedAt: new Date().toISOString() });
  const parent = runtime([], true);
  await parent.handlers.session_start({}, parent.ctx);
  assert.equal(parent.messages.length, 1);
  assert.equal(parent.toasts.length, 1);
});

test("a queued new assignment suppresses stale completion notifications", async () => {
  complete("first");
  const inbox = join(run.runDir, "inbox");
  mkdirSync(inbox);
  writeFileSync(join(inbox, "pending.json"), JSON.stringify({ message: "next task", delivery: "auto" }));
  const parent = runtime();
  await parent.handlers.session_start({}, parent.ctx);
  assert.equal(parent.messages.length, 0);
});

test("failed/aborted results are not advertised as success", async () => {
  complete("first", "error");
  const parent = runtime();
  await parent.handlers.session_start({}, parent.ctx);
  assert.match(parent.messages[0].message.content, /failed/);
});

test("retained archives survive parent shutdown and are never automatically relaunched", async () => {
  complete("first");
  updateMetadata(run.runDir, { state: "exited", stoppedAt: new Date().toISOString(), suspended: true });
  const parent = runtime();
  await parent.handlers.session_start({}, parent.ctx);
  await parent.handlers.session_shutdown({ reason: "quit" }, parent.ctx);
  assert.equal(existsSync(run.sessionFile), true);
  assert.equal(readMetadata(run.runDir)?.state, "exited");
});

test("parent shutdown retains history for a child that exited on its own", async () => {
  complete("first");
  const parent = runtime();
  await parent.handlers.session_shutdown({ reason: "quit" }, parent.ctx);
  assert.equal(readMetadata(run.runDir)?.state, "exited");
  assert.equal(existsSync(run.sessionFile), true);
});

test("stopping an interrupted turn keeps its transcript but never presents an old result as completed", () => {
  complete("previous-turn");
  updateMetadata(run.runDir, { state: "busy", completedResultId: undefined });
  const stopped = cli("stop", run.handle);
  assert.equal(stopped.status, 0, stopped.stderr);
  assert.equal(existsSync(run.sessionFile), true);
  const waited = cli("wait", run.handle, "--timeout", "1");
  assert.equal(waited.status, 1);
  assert.match(waited.stderr, /exited before finishing; transcript retained/);
});

test("the child stamps settled turns and clears the completion marker when more work starts", async () => {
  process.env.PI_SUBAGENT_RUN_DIR = run.runDir;
  const child = runtime();
  await child.handlers.session_start({}, child.ctx);
  await child.handlers.agent_start({}, child.ctx);
  const idle = { ...child.ctx, isIdle: () => true };
  await child.handlers.agent_settled({}, idle);
  const firstId = readMetadata(run.runDir)?.completedResultId;
  assert.equal(typeof firstId, "string");
  await child.handlers.agent_start({}, child.ctx);
  assert.equal(readMetadata(run.runDir)?.completedResultId, undefined);
  await child.handlers.agent_settled({}, idle);
  assert.notEqual(readMetadata(run.runDir)?.completedResultId, firstId);
});
