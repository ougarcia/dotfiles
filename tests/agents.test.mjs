import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const load = (path) => JSON.parse(readFileSync(join(repo, path), "utf8"));

test("Pi config keeps Sol, pinned packages, and portable MCP commands", () => {
  const settings = load("home/dot-pi/agent/settings.json");
  assert.equal(settings.defaultProvider, "openai");
  assert.equal(settings.defaultModel, "gpt-6.1-sol");
  assert.equal(settings.defaultThinkingLevel, "high");
  assert.deepEqual(settings.enabledModels, ["openai/gpt-6.1-sol"]);
  assert.equal(settings.subagents, undefined);
  for (const source of settings.packages) assert.match(source, /^npm:.+@\d+\.\d+\.\d+$/);
  const { mcpServers } = load("home/dot-pi/agent/mcp.json");
  assert.equal(mcpServers.browse.command, "~/.local/bin/browse");
  assert.equal(mcpServers.sentry, undefined);
  for (const server of Object.values(mcpServers)) {
    assert.equal(server.headers, undefined);
    assert.equal(server.env, undefined);
  }
  assert.deepEqual(readdirSync(join(repo, "home/dot-pi/agent")).sort(),
    ["agents", "extensions", "mcp.json", "settings.json"]);
});
