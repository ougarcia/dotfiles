import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import extension from "../index.ts";
import { effectiveRunState, focusRun, inboxDir, launchRun, readMetadata, requireRexContext, runIsAlive, stopRun, updateMetadata, writeMetadata, type RunMetadata } from "../shared.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
let dir: string;
let originalEnv: NodeJS.ProcessEnv;
let metadata: RunMetadata;
const readState = () => JSON.parse(readFileSync(process.env.FAKE_REX_STATE!, "utf8"));
const saveState = (state: any) => writeFileSync(process.env.FAKE_REX_STATE!, JSON.stringify(state));
function cli(...args: string[]) {
  return spawnSync(process.execPath, [join(root, "subagent.ts"), ...args], { encoding: "utf8", env: process.env });
}
let parents: ReturnType<typeof mockPi>[];
function mockPi() {
  const handlers: Record<string, Function> = {};
  const commands: Record<string, any> = {};
  const messages: { message: any; options: any }[] = [];
  const entries: any[] = [];
  const pi = {
    setSessionName() {},
    sendMessage(message: any, options: any) {
      messages.push({ message, options });
      entries.push({ type: "custom_message", ...message });
    },
    on: (name: string, handler: Function) => { handlers[name] = handler; },
    registerCommand: (name: string, command: any) => { commands[name] = command; },
  };
  extension(pi as any);
  const parent = { handlers, commands, messages, entries };
  parents.push(parent);
  return parent;
}
const context = (entries: any[] = []) => ({
  hasUI: false,
  sessionManager: { getSessionId: () => "parent-pi", getEntries: () => entries },
  ui: { setWidget() {}, notify() {} },
});

beforeEach(() => {
  parents = [];
  originalEnv = { ...process.env };
  delete process.env.PI_SUBAGENT_RUN_DIR;
  dir = mkdtempSync(join(tmpdir(), "pi-subagent-test-"));
  process.env.REX_BIN_DIR = dir;
  delete process.env.REX_SESSION;
  process.env.REX_BLOCK = "block:parent";
  process.env.PI_CODING_AGENT_DIR = join(dir, "agent");
  process.env.PI_SESSION_ID = "parent-pi";
  process.env.PI_PROVIDER = "test-provider";
  process.env.PI_MODEL = "test-model";
  process.env.PI_REASONING_LEVEL = "low";
  process.env.FAKE_REX_STATE = join(dir, "rex.json");
  copyFileSync(join(root, "test/fake-rex.mjs"), join(dir, "rex"));
  chmodSync(join(dir, "rex"), 0o700);
  saveState({ calls: [], blocks: {} });
  const runDir = join(process.env.PI_CODING_AGENT_DIR, "subagents", "abcdef");
  mkdirSync(inboxDir(runDir), { recursive: true });
  metadata = {
    version: 2, handle: "abcdef", name: "test worker", parentSessionId: "parent-pi",
    rexSessionId: "session:parent", runDir, sessionFile: join(runDir, "session.jsonl"),
    cwd: dir, provider: "test-provider", model: "test-model", thinking: "low",
    state: "starting", hasStarted: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  };
  writeFileSync(metadata.sessionFile, "");
  writeMetadata(metadata);
});
afterEach(async () => {
  for (const parent of parents) await parent.handlers.session_shutdown?.({ reason: "reload" }, context());
  for (const key of Object.keys(process.env)) if (!(key in originalEnv)) delete process.env[key];
  Object.assign(process.env, originalEnv);
  rmSync(dir, { recursive: true, force: true });
});

test("launch creates a minimized floating block in the parent's tab without splitting or taking focus", () => {
  launchRun(metadata, ["a task"]);
  const state = readState();
  assert.deepEqual(state.calls[0], ["block", "inspect", "block:parent", "--json"]);
  assert.deepEqual(state.calls[1].slice(0, 5), ["api", "call", "-s", "session:parent", "session.describe_block"]);
  assert.equal(JSON.parse(state.calls[1][5]).block_id, "block:parent");
  const input = JSON.parse(state.calls[2][5]);
  assert.equal(input.window_id, "window:parent");
  assert.equal(input.focus, false);
  assert.equal(input.layout.block.options.shell, "none");
  assert.equal(Object.values(state.layers)[0].state, "minimized");
  assert(!state.calls.some((args: string[]) => args[0] === "split"));
  assert.equal(readMetadata(metadata.runDir)?.rexBlockId, metadata.rexBlockId);
});

test("launch preserves exact arguments, PATH, agent directory, and the child's concurrent metadata update", () => {
  const prompt = "quotes ' \" ; $(touch NEVER)\nnext line";
  metadata.launchArgs = ["--no-extensions", "--extension", "/a path/index.ts"];
  launchRun(metadata, [prompt]);
  const args = JSON.parse(readState().calls[2][5]).layout.block.options.command;
  assert.equal(args.at(-1), prompt);
  assert(args.includes(`PATH=${process.env.PATH}`));
  assert(args.includes(`PI_CODING_AGENT_DIR=${process.env.PI_CODING_AGENT_DIR}`));
  assert(!args.some((arg: string) => arg.startsWith("REX_BLOCK=")));
  assert(args.includes("/a path/index.ts"));
  assert.equal(readMetadata(metadata.runDir)?.state, "busy");
  assert.equal(readMetadata(metadata.runDir)?.hasStarted, true);
});

test("spawn requires a Rex block even when REX_SESSION is set", () => {
  process.env.REX_SESSION = "session:parent";
  delete process.env.REX_BLOCK;
  assert.throws(requireRexContext, /inside a Rex terminal/);
  assert.equal(readState().calls.length, 0);
});

test("parent session is resolved from REX_BLOCK without REX_SESSION", () => {
  assert.deepEqual(requireRexContext(), { sessionId: "session:parent", blockId: "block:parent" });
});

test("a stale REX_SESSION never overrides the block's actual session", () => {
  process.env.REX_SESSION = "session:stale";
  launchRun(metadata);
  assert.equal(metadata.rexSessionId, "session:parent");
  assert(!readState().calls.some((args: string[]) => args.includes("session:stale")));
});

test("a missing parent block is rejected before creating a child", () => {
  process.env.REX_BLOCK = "block:missing";
  assert.throws(() => launchRun(metadata), /not found/);
  assert.deepEqual(readState().blocks, {});
});

test("invalid session resolution is rejected before creating a child", () => {
  for (const inspectResponse of [{}, { session_id: null }, { session_id: "" }, { session_id: "block:parent" }]) {
    saveState({ ...readState(), inspectResponse });
    assert.throws(() => launchRun(metadata), /parent pane's session ID/);
    assert.deepEqual(readState().blocks, {});
  }
});

test("liveness checks the process, not the continued existence of its pane", () => {
  launchRun(metadata);
  assert.equal(runIsAlive(metadata), true);
  const state = readState();
  state.blocks[metadata.rexBlockId!].alive = false;
  saveState(state);
  metadata.state = "idle";
  assert.equal(effectiveRunState(metadata), "exited");
});

test("manual pane closure counts as exited", () => {
  launchRun(metadata);
  const state = readState();
  delete state.blocks[metadata.rexBlockId!];
  saveState(state);
  assert.equal(runIsAlive(metadata), false);
});

test("server failures are not classified as child exits", () => {
  launchRun(metadata);
  saveState({ ...readState(), error: "server unavailable" });
  assert.throws(() => runIsAlive(metadata), /server unavailable/);
});

test("stop closes only the child block and is idempotent", () => {
  launchRun(metadata);
  stopRun(metadata);
  stopRun(metadata);
  assert(readState().calls.filter((args: string[]) => args[0] === "block" && args[1] === "close")
    .every((args: string[]) => args.at(-1) === metadata.rexBlockId));
  assert(!readState().calls.some((args: string[]) => args.includes("kill") || args.includes("session.close")));
});

test("stop refuses to close the parent pane", () => {
  metadata.rexBlockId = process.env.REX_BLOCK;
  assert.throws(() => stopRun(metadata), /parent pane/);
  assert.equal(readState().calls.length, 0);
});

test("focus restores the minimized child in its existing session", () => {
  launchRun(metadata);
  focusRun(metadata);
  assert.deepEqual(readState().calls.at(-1), ["focus", "-s", "session:parent", metadata.rexBlockId]);
  assert.equal(Object.values(readState().layers)[0].state, "normal");
});

test("failed minimization closes the child instead of leaving a visible worker", () => {
  saveState({ ...readState(), failMethod: "session.set_layer_state" });
  assert.throws(() => launchRun(metadata), /failed session.set_layer_state/);
  assert.deepEqual(readState().blocks, {});
  assert.deepEqual(readState().layers, {});
});

test("a detached parent is rejected before creating a child", () => {
  saveState({ ...readState(), parentDetached: true });
  assert.throws(() => launchRun(metadata), /not attached to a tab/);
  assert.deepEqual(readState().blocks, {});
});

test("CLI spawn/send/follow-up/wait/rename/stop retain the existing protocol", () => {
  const spawned = cli("spawn", "--name", "cli worker", "--prompt", "test task");
  assert.equal(spawned.status, 0, spawned.stderr);
  const handle = spawned.stdout.match(/\(([a-f0-9]+)\)/)![1];
  const runDir = join(process.env.PI_CODING_AGENT_DIR!, "subagents", handle);
  const run = readMetadata(runDir)!;
  assert.equal(run.rexSessionId, "session:parent");
  assert.equal(run.model, "test-model");
  assert.equal(cli("send", handle, "steer me").status, 0);
  assert.equal(cli("send", handle, "--follow-up", "next task").status, 0);
  const messages = readdirSync(inboxDir(runDir)).map(file => JSON.parse(readFileSync(join(inboxDir(runDir), file), "utf8")));
  assert(messages.some(message => message.delivery === "auto" && message.message === "steer me"));
  assert(messages.some(message => message.delivery === "followUp" && message.message === "next task"));
  rmSync(inboxDir(runDir), { recursive: true });
  updateMetadata(runDir, { state: "idle", hasStarted: true, completedResultId: "cli-result" });
  writeFileSync(run.sessionFile, JSON.stringify({ type: "message", id: "reply", parentId: null,
    message: { role: "assistant", content: [{ type: "text", text: "test result" }], stopReason: "stop" } }) + "\n");
  const waited = cli("wait", handle, "--timeout", "1");
  assert.equal(waited.status, 0, waited.stderr);
  assert.match(waited.stdout, /test result/);
  assert.equal(cli("rename", handle, "renamed worker").status, 0);
  assert.match(cli("status", handle).stdout, /renamed worker/);
  const stopped = cli("stop", handle);
  assert.equal(stopped.status, 0, stopped.stderr);
  assert.match(stopped.stdout, /Transcript retained/);
  assert.equal(existsSync(run.sessionFile), true);
  assert(readMetadata(runDir)?.stoppedAt);
  assert(!cli("list").stdout.includes(handle));
  assert(cli("list", "--all").stdout.includes(handle));
  assert.match(cli("wait", handle, "--timeout", "1").stdout, /test result/);
  assert.match(cli("status", handle).stdout, /Transcript:/);
  // Purging an already-stopped run must work even when Rex is unavailable.
  saveState({ ...readState(), error: "server unavailable" });
  assert.equal(cli("stop", handle, "--purge").status, 0);
  assert.equal(existsSync(runDir), false);
});

test("failed launch removes the CLI run metadata", () => {
  saveState({ ...readState(), error: "launch failed" });
  const result = cli("spawn", "--prompt", "test");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /launch failed/);
  assert.deepEqual(readdirSync(join(process.env.PI_CODING_AGENT_DIR!, "subagents")), ["abcdef"]);
});

test("nested CLI delegation stays disabled", () => {
  process.env.PI_SUBAGENT_RUN_DIR = metadata.runDir;
  assert.match(cli("spawn", "--prompt", "test").stderr, /Nested subagents are disabled/);
});

test("parent reload keeps children running", async () => {
  launchRun(metadata);
  const { handlers } = mockPi();
  await handlers.session_shutdown({ reason: "reload" }, context());
  assert.equal(runIsAlive(metadata), true);
  assert.equal(readMetadata(metadata.runDir)?.suspended, undefined);
});

test("parent quit suspends children; resume minimizes them in the current parent's tab", async () => {
  launchRun(metadata);
  const { handlers } = mockPi();
  await handlers.session_shutdown({ reason: "quit" }, context());
  assert.equal(runIsAlive(metadata), false);
  assert.equal(readMetadata(metadata.runDir)?.suspended, true);
  assert.equal(existsSync(metadata.sessionFile), true);
  process.env.REX_SESSION = "session:stale";
  process.env.REX_BLOCK = "block:resumed-parent";
  await handlers.session_start({}, context());
  const resumed = readMetadata(metadata.runDir)!;
  assert.equal(resumed.rexSessionId, "session:resumed-parent");
  assert.notEqual(resumed.rexBlockId, metadata.rexBlockId);
  assert.equal(runIsAlive(resumed), true);
  const launch = readState().calls.filter((args: string[]) => args[4] === "session.new_layer").at(-1);
  const input = JSON.parse(launch[5]);
  assert.equal(input.window_id, "window:resumed-parent");
  assert(!input.layout.block.options.command.some((arg: string) => arg.startsWith("Task:")));
  assert.equal(Object.values(readState().layers)[0].state, "minimized");
});

test("/subagent focuses the selection without suspending the parent TUI", async () => {
  launchRun(metadata);
  const { commands } = mockPi();
  const ctx = { ...context(), ui: { notify() {}, select: async (_title: string, labels: string[]) => labels[0] } };
  await commands.subagent.handler("", ctx);
  assert.deepEqual(readState().calls.at(-1), ["focus", "-s", metadata.rexSessionId, metadata.rexBlockId]);
});
