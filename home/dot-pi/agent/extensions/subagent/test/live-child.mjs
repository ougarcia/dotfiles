// A model-free child exercising the real extension's inbox and lifecycle handlers.
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import extension from '../index.ts';
const handlers = {};
let busy = false;
let parentId = null;
const ctx = {
  isIdle: () => !busy,
  sessionManager: {
    getSessionId: () => 'live-child',
    getSessionFile: () => process.argv[process.argv.indexOf('--session') + 1],
  },
};
const pi = {
  on(name, handler) { handlers[name] = handler; },
  registerCommand() {},
  setSessionName() {},
  sendUserMessage(message, options) {
    appendFileSync(join(process.env.PI_SUBAGENT_RUN_DIR, 'received.jsonl'), JSON.stringify({ message, options }) + '\n');
    run(message);
  },
};
extension(pi);
handlers.session_start({}, ctx);
writeFileSync(join(process.env.PI_SUBAGENT_RUN_DIR, 'environment.json'), JSON.stringify({
  cwd: process.cwd(), argv: process.argv.slice(2), rexSession: process.env.REX_SESSION,
  rexBlock: process.env.REX_BLOCK, agentDir: process.env.PI_CODING_AGENT_DIR,
}));
function run(prompt) {
  busy = true;
  handlers.agent_start({}, ctx);
  if (prompt === 'exit-with-error') process.exit(7);
  setTimeout(() => {
    const id = randomUUID();
    appendFileSync(ctx.sessionManager.getSessionFile(), JSON.stringify({ type: 'message', id, parentId,
      message: { role: 'assistant', content: [{ type: 'text', text: `result: ${prompt}` }], stopReason: 'stop' } }) + '\n');
    parentId = id;
    busy = false;
    handlers.agent_settled({}, ctx);
  }, prompt.includes('slow-task') ? 1000 : 50);
}
const initial = process.argv.find(arg => arg.startsWith('Task:\n'));
if (initial) run(initial.slice(6));
const keepAlive = setInterval(() => {}, 1000);
for (const signal of ['SIGHUP', 'SIGTERM', 'SIGINT']) process.on(signal, () => {
  handlers.session_shutdown({ reason: 'quit' });
  clearInterval(keepAlive);
  process.exit(0);
});
