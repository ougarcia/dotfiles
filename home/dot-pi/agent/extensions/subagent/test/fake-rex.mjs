#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const file = process.env.FAKE_REX_STATE;
const state = JSON.parse(readFileSync(file, 'utf8'));
const args = process.argv.slice(2);
state.calls.push(args);
const save = () => writeFileSync(file, JSON.stringify(state));
const option = flag => args[args.indexOf(flag) + 1];
const fail = message => { save(); console.error(message); process.exit(1); };
if (state.error) fail(state.error);
if (args[0] === 'api' && args[1] === 'call') {
  const method = args[4];
  const input = JSON.parse(args[5]);
  state.layers ??= {};
  if (state.failMethod === method) fail(`failed ${method}`);
  if (method === 'session.describe_block') {
    save();
    console.log(JSON.stringify({ block: { window_id: state.parentDetached ? undefined : `window:${input.block_id.slice(6)}` } }));
  } else if (method === 'session.new_layer') {
    const id = `block:child-${state.calls.length}`;
    const layerId = `layer:child-${state.calls.length}`;
    const envArg = input.layout.block.options.command.find(arg => arg.startsWith('PI_SUBAGENT_RUN_DIR='));
    const runDir = envArg?.slice('PI_SUBAGENT_RUN_DIR='.length);
    state.blocks[id] = { alive: true, runDir, layerId };
    state.layers[layerId] = { windowId: input.window_id, state: 'normal' };
    if (runDir) {
      const path = join(runDir, 'metadata.json');
      const metadata = JSON.parse(readFileSync(path, 'utf8'));
      writeFileSync(path, JSON.stringify({ ...metadata, state: 'busy', hasStarted: true }));
    }
    save();
    console.log(JSON.stringify({ block_ids: [id], layer_id: layerId }));
  } else if (method === 'session.set_layer_state') {
    state.layers[input.layer_id].state = input.state;
    save();
    console.log(JSON.stringify({ revision: state.calls.length }));
  } else fail(`Unexpected API method: ${method}`);
} else if (args[0] === 'block' && args[1] === 'inspect') {
  const blockId = args[2];
  const sessionId = { 'block:parent': 'session:parent', 'block:resumed-parent': 'session:resumed-parent' }[blockId];
  if (!sessionId) fail(`block target ${blockId} not found`);
  save();
  console.log(JSON.stringify(state.inspectResponse ?? { session_id: sessionId }));
} else if (args[0] === 'block' && args[1] === 'call') {
  const block = state.blocks[option('-b')];
  if (!block) fail(`block target ${option('-b')} not found`);
  save();
  console.log(JSON.stringify(block.alive ? { child: { pid: 42 }, last_exit: null } : { last_exit: { exit_code: 0 } }));
} else if (args[0] === 'block' && args[1] === 'close') {
  const id = args.at(-1);
  const block = state.blocks[id];
  if (!block) fail(`block target ${id} not found`);
  if (block.runDir) {
    const path = join(block.runDir, 'metadata.json');
    const metadata = JSON.parse(readFileSync(path, 'utf8'));
    writeFileSync(path, JSON.stringify({ ...metadata, state: 'exited' }));
  }
  delete state.blocks[id];
  delete state.layers?.[block.layerId];
  save();
} else if (args[0] === 'focus') {
  const block = state.blocks[args.at(-1)];
  if (block) state.layers[block.layerId].state = 'normal';
  save();
} else fail(`Unexpected Rex command: ${args.join(' ')}`);
