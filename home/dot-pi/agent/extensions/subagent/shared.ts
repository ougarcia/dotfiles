import { spawnSync } from "node:child_process";
import {
	accessSync,
	constants,
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export type RunState = "starting" | "busy" | "idle" | "exited" | "error";

export interface RunMetadata {
	version: 2;
	handle: string;
	name?: string;
	parentSessionId?: string;
	parentSessionFile?: string;
	childSessionId?: string;
	rexSessionId: string;
	rexBlockId?: string;
	runDir: string;
	sessionFile: string;
	cwd: string;
	provider: string;
	model: string;
	thinking: string;
	/** Extra pi CLI flags (tools, isolation) reused when the run is relaunched. */
	launchArgs?: string[];
	/** Set by the parent when it stops the child on quit or session switch; the child is relaunched on resume. */
	suspended?: boolean;
	/** Explicitly stopped runs are retained for inspection and never relaunched. */
	stoppedAt?: string;
	/** Identifies the latest settled turn; cleared when another turn starts. */
	completedResultId?: string;
	state: RunState;
	hasStarted: boolean;
	createdAt: string;
	updatedAt: string;
	error?: string;
}

export interface InboxMessage {
	message: string;
	delivery: "auto" | "followUp";
}

interface SessionEntry {
	type: string;
	id: string;
	parentId: string | null;
	message?: unknown;
}

interface AssistantMessage {
	role: "assistant";
	content?: unknown;
	stopReason?: string;
	errorMessage?: string;
}

interface AssistantEntry extends SessionEntry {
	type: "message";
	message: AssistantMessage;
}

export function getAgentDir(): string {
	return process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent");
}

export function getRunsDir(): string {
	return join(getAgentDir(), "subagents");
}

export function metadataPath(runDir: string): string {
	return join(runDir, "metadata.json");
}

export function inboxDir(runDir: string): string {
	return join(runDir, "inbox");
}

export function isValidRunName(value: unknown): value is string {
	return (
		typeof value === "string" &&
		value.length > 0 &&
		value.length <= 64 &&
		value.trim() === value &&
		!/[\u0000-\u001f\u007f]/.test(value)
	);
}

export function runDisplayName(metadata: RunMetadata): string {
	return metadata.name ? `${metadata.name} (${metadata.handle})` : metadata.handle;
}

export function readMetadata(runDir: string): RunMetadata | undefined {
	try {
		const value: unknown = JSON.parse(readFileSync(metadataPath(runDir), "utf8"));
		if (typeof value !== "object" || value === null) return undefined;
		const metadata = value as Partial<RunMetadata>;
		if (
			metadata.version !== 2 ||
			typeof metadata.handle !== "string" ||
			(metadata.name !== undefined && !isValidRunName(metadata.name)) ||
			typeof metadata.rexSessionId !== "string" ||
			(metadata.rexBlockId !== undefined && typeof metadata.rexBlockId !== "string") ||
			typeof metadata.sessionFile !== "string" ||
			typeof metadata.runDir !== "string"
		) {
			return undefined;
		}
		return metadata as RunMetadata;
	} catch {
		return undefined;
	}
}

export function writeMetadata(metadata: RunMetadata): void {
	mkdirSync(dirname(metadataPath(metadata.runDir)), { recursive: true, mode: 0o700 });
	const target = metadataPath(metadata.runDir);
	const temporary = `${target}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
	writeFileSync(temporary, `${JSON.stringify(metadata, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
	renameSync(temporary, target);
}

export function updateMetadata(runDir: string, patch: Partial<RunMetadata>): RunMetadata | undefined {
	const current = readMetadata(runDir);
	if (!current) return undefined;
	const next: RunMetadata = {
		...current,
		...patch,
		version: 2,
		handle: current.handle,
		runDir: current.runDir,
		updatedAt: new Date().toISOString(),
	};
	writeMetadata(next);
	return next;
}

export async function waitForRunShutdown(runDir: string, timeoutMs = 2000): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		const metadata = readMetadata(runDir);
		if (!metadata || metadata.state === "exited") return;
		await new Promise<void>((resolveDelay) => setTimeout(resolveDelay, 50));
	}
}

export function removeRunDir(runDir: string): void {
	rmSync(runDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
}

function rex(args: string[]): string {
	const binary = process.env.REX_BIN_DIR ? join(process.env.REX_BIN_DIR, "rex") : "rex";
	const result = spawnSync(binary, args, { encoding: "utf8", timeout: 15000 });
	if (result.error) throw result.error;
	if (result.status !== 0) throw new Error(result.stderr.trim() || `rex ${args[0]} failed`);
	return result.stdout;
}

function rexApi(sessionId: string, method: string, args: object): any {
	return JSON.parse(rex(["api", "call", "-s", sessionId, method, JSON.stringify(args)]));
}

function missingBlock(error: unknown): boolean {
	return error instanceof Error && /(?:block|session|target).*not found|no such (?:block|session)/i.test(error.message);
}

export function requireRexContext(): { sessionId: string; blockId: string } {
	const blockId = process.env.REX_BLOCK;
	if (!blockId) throw new Error("Run subagent inside a Rex terminal (REX_BLOCK is required)");
	// Blocks keep their IDs when moved between sessions; an inherited REX_SESSION can be stale.
	const parent = JSON.parse(rex(["block", "inspect", blockId, "--json"]));
	const sessionId = parent?.session_id;
	if (typeof sessionId !== "string" || !sessionId.startsWith("session:")) {
		throw new Error("Rex did not return the parent pane's session ID");
	}
	return { sessionId, blockId };
}

export function runIsAlive(metadata: RunMetadata): boolean {
	if (!metadata.rexBlockId) return false;
	try {
		const processInfo = JSON.parse(rex([
			"block", "call", "-s", metadata.rexSessionId, "-b", metadata.rexBlockId, "process",
		]));
		if (!processInfo || typeof processInfo !== "object" || !("last_exit" in processInfo)) {
			throw new Error("Invalid Rex process response");
		}
		return Boolean(processInfo.child || processInfo.foreground);
	} catch (error) {
		if (missingBlock(error)) return false;
		throw error; // A server failure is not evidence that the child exited.
	}
}

export function stopRun(metadata: RunMetadata): void {
	if (!metadata.rexBlockId) return;
	if (metadata.rexBlockId === process.env.REX_BLOCK) throw new Error("Refusing to close the parent pane");
	try {
		rex(["block", "close", "-s", metadata.rexSessionId, metadata.rexBlockId]);
	} catch (error) {
		if (!missingBlock(error)) throw error;
	}
}

export function focusRun(metadata: RunMetadata): void {
	if (!metadata.rexBlockId) throw new Error("Subagent has no Rex pane");
	rex(["focus", "-s", metadata.rexSessionId, metadata.rexBlockId]);
}

export function runLocation(metadata: RunMetadata): string {
	return metadata.rexBlockId ? `rex focus -s ${metadata.rexSessionId} ${metadata.rexBlockId}` : "(not launched)";
}

/** Start a minimized child in the parent's tab. Initial args are only passed on first spawn. */
export function launchRun(metadata: RunMetadata, initialArgs: string[] = []): void {
	let launcher = "pi";
	const testLauncher = join(metadata.cwd, "pi-test.sh");
	try {
		accessSync(testLauncher, constants.X_OK);
		launcher = testLauncher;
	} catch {
		// Use the installed pi executable.
	}

	const { sessionId, blockId } = requireRexContext();
	const env = [
		`PI_SUBAGENT_RUN_DIR=${metadata.runDir}`,
		`PATH=${process.env.PATH ?? ""}`,
		...(process.env.PI_CODING_AGENT_DIR ? [`PI_CODING_AGENT_DIR=${process.env.PI_CODING_AGENT_DIR}`] : []),
	];
	const parent = rexApi(sessionId, "session.describe_block", { block_id: blockId });
	const windowId = parent.block?.window_id;
	if (typeof windowId !== "string") throw new Error("The parent Rex pane is not attached to a tab");
	const created = rexApi(sessionId, "session.new_layer", {
		window_id: windowId,
		bounds: [0.1, 0.1, 0.8, 0.8],
		focus: false,
		layout: { block: {
			flavor: "com.superlogical.terminal.shell",
			label: `subagent ${metadata.name ?? metadata.handle}`,
			options: {
				shell: "none",
				cwd: metadata.cwd,
				size: { columns: 120, rows: 40 },
				exit: { on_completion: false },
				command: [
					"env", ...env, launcher,
					"--session", metadata.sessionFile,
					"--provider", metadata.provider,
					"--model", metadata.model,
					"--thinking", metadata.thinking,
					...(metadata.launchArgs ?? []), ...initialArgs,
				],
			},
		} },
	});
	const childBlockId = created.block_ids?.[0];
	if (typeof childBlockId !== "string" || !childBlockId.startsWith("block:") || childBlockId === blockId) {
		throw new Error("Rex did not return a child block ID; inspect the session before retrying");
	}
	metadata.rexSessionId = sessionId;
	metadata.rexBlockId = childBlockId;
	try {
		// Merge into the latest record: the child may already have updated its state.
		if (!updateMetadata(metadata.runDir, { rexSessionId: sessionId, rexBlockId: childBlockId })) {
			throw new Error("Subagent metadata disappeared during launch");
		}
		if (typeof created.layer_id !== "string") throw new Error("Rex did not return a floating layer ID");
		rexApi(sessionId, "session.set_layer_state", { layer_id: created.layer_id, state: "minimized" });
	} catch (error) {
		// Don't leave a visible child behind when minimization fails.
		try {
			stopRun(metadata);
		} catch (cleanupError) {
			throw new AggregateError([error, cleanupError], "Child setup and cleanup failed; inspect the Rex session");
		}
		throw error;
	}
}

export function effectiveRunState(metadata: RunMetadata): RunState {
	if (
		(metadata.state === "starting" || metadata.state === "busy" || metadata.state === "idle") &&
		!runIsAlive(metadata)
	) {
		return "exited";
	}
	return metadata.state;
}

export function listRuns(parentSessionId?: string): RunMetadata[] {
	const root = getRunsDir();
	if (!existsSync(root)) return [];
	const runs: RunMetadata[] = [];
	for (const entry of readdirSync(root, { withFileTypes: true })) {
		if (!entry.isDirectory()) continue;
		const metadata = readMetadata(join(root, entry.name));
		if (!metadata) continue;
		if (parentSessionId && metadata.parentSessionId !== parentSessionId) continue;
		runs.push(metadata);
	}
	return runs.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function isSessionEntry(value: unknown): value is SessionEntry {
	if (typeof value !== "object" || value === null) return false;
	const entry = value as Record<string, unknown>;
	return (
		typeof entry.type === "string" &&
		typeof entry.id === "string" &&
		(entry.parentId === null || typeof entry.parentId === "string")
	);
}

function activeBranch(entries: SessionEntry[]): SessionEntry[] {
	const byId = new Map(entries.map((entry) => [entry.id, entry]));
	const branch: SessionEntry[] = [];
	const seen = new Set<string>();
	let current = entries.at(-1);
	while (current && !seen.has(current.id)) {
		branch.push(current);
		seen.add(current.id);
		current = current.parentId === null ? undefined : byId.get(current.parentId);
	}
	return branch.reverse();
}

function isAssistantEntry(entry: SessionEntry): entry is AssistantEntry {
	if (entry.type !== "message" || typeof entry.message !== "object" || entry.message === null) return false;
	return (entry.message as Record<string, unknown>).role === "assistant";
}

export function readLatestAssistant(sessionFile: string): AssistantMessage | undefined {
	let content: string;
	try {
		content = readFileSync(sessionFile, "utf8");
	} catch {
		return undefined;
	}
	const entries: SessionEntry[] = [];
	for (const line of content.split("\n")) {
		if (!line.trim()) continue;
		try {
			const value: unknown = JSON.parse(line);
			if (isSessionEntry(value)) entries.push(value);
		} catch {
			// The final JSONL record may still be in the process of being appended.
		}
	}
	return activeBranch(entries).findLast(isAssistantEntry)?.message;
}

export function assistantText(message: AssistantMessage): string {
	if (!Array.isArray(message.content)) return message.errorMessage ?? "(no response text)";
	const parts: string[] = [];
	for (const item of message.content) {
		if (typeof item !== "object" || item === null) continue;
		const block = item as Record<string, unknown>;
		if (block.type === "text" && typeof block.text === "string") parts.push(block.text);
	}
	return parts.join("\n").trim() || message.errorMessage || "(no response text)";
}
