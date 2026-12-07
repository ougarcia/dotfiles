import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import extension from "../index.ts";
import { focusRun, readMetadata, requireRexContext, runIsAlive, type RunMetadata } from "../shared.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const oldEnv = { ...process.env };
let dir: string;
let session: string;
let parentBlock: string;
function rex(...args: string[]) {
  const result = spawnSync("rex", args, { encoding: "utf8", timeout: 15000 });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}
async function cli(...args: string[]) {
  // Async so the model-free child can keep processing while the CLI waits.
  const { spawn } = await import("node:child_process");
  return new Promise<string>((resolveOutput, reject) => {
    const child = spawn(process.execPath, [join(root, "subagent.ts"), ...args], { env: process.env });
    let stdout = "", stderr = "";
    child.stdout.on("data", data => stdout += data);
    child.stderr.on("data", data => stderr += data);
    child.on("error", reject);
    child.on("close", code => code === 0 ? resolveOutput(stdout) : reject(new Error(stderr || stdout)));
  });
}
async function eventually(check: () => boolean, timeout = 10000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (check()) return;
    await new Promise(resolveDelay => setTimeout(resolveDelay, 50));
  }
  assert.fail("Timed out waiting for live child");
}
async function spawnWorker(task = "hello"): Promise<RunMetadata> {
  const result = await cli("spawn", "--name", "live-test", "--prompt", task);
  const handle = result.match(/\(([a-f0-9]+)\)/)![1];
  const runDir = join(process.env.PI_CODING_AGENT_DIR!, "subagents", handle);
  await eventually(() => existsSync(join(runDir, "environment.json")));
  return readMetadata(runDir)!;
}
function parentRuntime(entries: any[] = []) {
  const handlers: Record<string, Function> = {};
  const messages: { message: any; options: any }[] = [];
  extension({
    on(name: string, handler: Function) { handlers[name] = handler; },
    registerCommand() {},
    sendMessage(message: any, options: any) {
      messages.push({ message, options });
      entries.push({ type: "custom_message", ...message });
    },
  } as any);
  const ctx = { hasUI: false, sessionManager: { getSessionId: () => "live-parent", getEntries: () => entries }, ui: { setWidget() {} } };
  return { handlers, messages, entries, ctx };
}

before(() => {
  dir = mkdtempSync(join(tmpdir(), "pi-subagent-live-"));
  process.env.PI_CODING_AGENT_DIR = join(dir, "agent");
  process.env.PI_SESSION_ID = "live-parent";
  process.env.PI_PROVIDER = "test-provider";
  process.env.PI_MODEL = "test-model";
  process.env.PI_REASONING_LEVEL = "low";
  delete process.env.PI_SUBAGENT_RUN_DIR;
  writeFileSync(join(dir, "pi-test.sh"), `#!/bin/sh\nexec '${process.execPath}' '${join(root, "test/live-child.mjs")}' "$@"\n`, { mode: 0o700 });
  const created = JSON.parse(rex("new", "pi-subagent-live-test", "--window", "Parent", "--json", "--shell=none", "--", "/bin/sleep", "600"));
  session = created.session_id;
  parentBlock = created.initial_windows[0].block_ids[0];
  delete process.env.REX_SESSION;
  process.env.REX_BLOCK = parentBlock;
  process.chdir(dir);
});
after(() => {
  if (session) rex("kill", session); // Only the disposable session created by this suite.
  process.chdir(root);
  for (const key of Object.keys(process.env)) if (!(key in oldEnv)) delete process.env[key];
  Object.assign(process.env, oldEnv);
  if (dir) rmSync(dir, { recursive: true, force: true });
});

test("real Rex: minimized same-tab launch, unchanged layout, restore, results and follow-up", async () => {
  const worker = await spawnWorker("hello 'quotes'\nsecond line");
  assert.equal(worker.rexSessionId, session);
  const env = JSON.parse(readFileSync(join(worker.runDir, "environment.json"), "utf8"));
  assert.equal(env.rexBlock, worker.rexBlockId);
  // Rex supplies the block identity; it need not export REX_SESSION to children.
  const childLocation = JSON.parse(rex("block", "inspect", env.rexBlock, "--json"));
  assert.equal(childLocation.session_id, session);
  assert.equal(realpathSync(env.cwd), realpathSync(dir));
  assert.equal(env.agentDir, process.env.PI_CODING_AGENT_DIR);
  assert(env.argv.includes("hello 'quotes'\nsecond line") || env.argv.includes("Task:\nhello 'quotes'\nsecond line"));
  const layout = JSON.parse(rex("session", "inspect", session, "--json"));
  assert.equal(layout.windows[0].focused_block_id, parentBlock);
  const layers = layout.windows[0].layers;
  assert.equal(layers.find((layer: any) => layer.kind === "tiled").layout.block_id, parentBlock);
  const floating = layers.find((layer: any) => layer.blocks.some((block: any) => block.block_id === worker.rexBlockId));
  assert.equal(floating.kind, "floating");
  assert.equal(floating.state, "minimized");
  assert.match(await cli("wait", worker.handle, "--timeout", "10"), /result: hello 'quotes'/);
  focusRun(worker);
  const restored = JSON.parse(rex("session", "inspect", session, "--json")).windows[0];
  assert.equal(restored.focused_block_id, worker.rexBlockId);
  assert.notEqual(restored.layers.find((layer: any) => layer.layer_id === floating.layer_id).state, "minimized");
  await cli("send", worker.handle, "--follow-up", "another task");
  assert.match(await cli("wait", worker.handle, "--timeout", "10"), /result: another task/);
  await cli("stop", worker.handle);
  assert.equal(runIsAlive(worker), false);
  rex("block", "call", "-s", session, "-b", parentBlock, "process");
});

test("real Rex: a stale REX_SESSION does not override the parent block's session", () => {
  process.env.REX_SESSION = "session:stale";
  try {
    assert.deepEqual(requireRexContext(), { sessionId: session, blockId: parentBlock });
  } finally {
    delete process.env.REX_SESSION;
  }
});

test("real Rex: uses the parent's tab even when another tab is active", async () => {
  const other = JSON.parse(rex("window", "new", "-s", session, "Other", "--shell=none", "--json", "--", "/bin/sleep", "120"));
  try {
    const worker = await spawnWorker();
    const view = JSON.parse(rex("session", "inspect", session, "--json"));
    const parentWindow = view.windows.find((window: any) => window.layers.some((layer: any) => layer.blocks.some((block: any) => block.block_id === parentBlock)));
    assert(parentWindow.layers.some((layer: any) => layer.state === "minimized" && layer.blocks.some((block: any) => block.block_id === worker.rexBlockId)));
    assert.equal(view.active_window_id, other.window_id);
    await cli("stop", worker.handle);
  } finally {
    rex("window", "close", "-s", session, other.window_id);
    rex("focus", "-s", session, parentBlock);
  }
});

test("real Rex: steering a busy child uses the inbox", async () => {
  const worker = await spawnWorker("slow-task");
  await cli("send", worker.handle, "focus here");
  await eventually(() => existsSync(join(worker.runDir, "received.jsonl")));
  const received = JSON.parse(readFileSync(join(worker.runDir, "received.jsonl"), "utf8").trim().split("\n")[0]);
  assert.equal(received.options.deliverAs, "steer");
  await cli("stop", worker.handle);
});

test("real Rex: exited process is not alive even when its pane is retained", async () => {
  const worker = await spawnWorker("exit-with-error");
  await eventually(() => !runIsAlive(worker));
  rex("block", "inspect", "-s", session, worker.rexBlockId!, "--json");
  await assert.rejects(cli("wait", worker.handle, "--timeout", "1"), /exited before finishing/);
  await cli("stop", worker.handle);
});

test("real Rex: manual close is detected and stopping it is harmless", async () => {
  const worker = await spawnWorker();
  rex("block", "close", "-s", session, worker.rexBlockId!);
  await eventually(() => !runIsAlive(worker));
  await cli("stop", worker.handle);
});

test("real Rex: reload preserves child; parent quit/resume preserves transcript and relaunches idle", async () => {
  const worker = await spawnWorker();
  await cli("wait", worker.handle, "--timeout", "10");
  const { handlers, ctx } = parentRuntime();
  await handlers.session_shutdown({ reason: "reload" }, ctx);
  assert.equal(runIsAlive(worker), true);
  await handlers.session_shutdown({ reason: "quit" }, ctx);
  assert.equal(runIsAlive(worker), false);
  assert.equal(existsSync(worker.sessionFile), true);
  await handlers.session_start({}, ctx);
  await eventually(() => readMetadata(worker.runDir)?.state === "idle");
  const resumed = readMetadata(worker.runDir)!;
  assert.notEqual(resumed.rexBlockId, worker.rexBlockId);
  assert.equal(resumed.rexSessionId, session);
  assert.equal(runIsAlive(resumed), true);
  const view = JSON.parse(rex("session", "inspect", session, "--json"));
  assert(view.windows[0].layers.some((layer: any) => layer.state === "minimized" && layer.blocks.some((block: any) => block.block_id === resumed.rexBlockId)));
  await cli("send", resumed.handle, "after resume");
  assert.match(await cli("wait", resumed.handle, "--timeout", "10"), /result: after resume/);
  await cli("stop", resumed.handle);
  await handlers.session_shutdown({ reason: "reload" }, ctx);
});

test("real Rex: automatic completion notification, retained result after stop, and explicit purge", async () => {
  const parent = parentRuntime();
  await parent.handlers.session_start({}, parent.ctx);
  try {
    const worker = await spawnWorker("slow-task completes without parent wait");
    await eventually(() => parent.messages.some(item => item.message.details.handle === worker.handle));
    const notices = parent.messages.filter(item => item.message.details.handle === worker.handle);
    assert.equal(notices.length, 1);
    assert.equal(notices[0].options.triggerTurn, false);
    await cli("stop", worker.handle);
    assert.equal(runIsAlive(worker), false);
    assert.equal(existsSync(worker.sessionFile), true);
    assert.match(await cli("wait", worker.handle, "--timeout", "1"), /result: slow-task/);
    await parent.handlers.session_shutdown({ reason: "reload" }, parent.ctx);
    const reloaded = parentRuntime(parent.entries);
    await reloaded.handlers.session_start({}, reloaded.ctx);
    assert(!reloaded.messages.some(item => item.message.details.handle === worker.handle));
    await reloaded.handlers.session_shutdown({ reason: "quit" }, reloaded.ctx);
    assert.equal(existsSync(worker.sessionFile), true);
    await cli("stop", worker.handle, "--purge");
    assert.equal(existsSync(worker.runDir), false);
  } finally {
    await parent.handlers.session_shutdown({ reason: "reload" }, parent.ctx);
  }
});
