import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, readdirSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	effectiveRunState,
	inboxDir,
	launchRun,
	listRuns,
	readMetadata,
	readLatestAssistant,
	runDisplayName,
	type InboxMessage,
	type RunMetadata,
	runIsAlive,
	stopRun,
	focusRun,
	updateMetadata,
	waitForRunShutdown,
} from "./shared.ts";

const packageDir = dirname(fileURLToPath(import.meta.url));

function isInboxMessage(value: unknown): value is InboxMessage {
	if (typeof value !== "object" || value === null) return false;
	const message = value as Record<string, unknown>;
	return typeof message.message === "string" && (message.delivery === "auto" || message.delivery === "followUp");
}

function displayState(metadata: RunMetadata): string {
	return effectiveRunState(metadata).padEnd(8);
}

export default function subagentExtension(pi: ExtensionAPI) {
	const runDir = process.env.PI_SUBAGENT_RUN_DIR;
	if (!runDir) {
		pi.on("resources_discover", () => ({ skillPaths: [join(packageDir, "skills")] }));
	}

	pi.registerCommand("subagent", {
		description: "Select and focus a subagent pane in Rex",
		handler: async (_args, ctx) => {
			const runs = listRuns(ctx.sessionManager.getSessionId()).filter((run) => effectiveRunState(run) !== "exited");
			if (runs.length === 0) {
				ctx.ui.notify("No active subagents spawned by this session", "info");
				return;
			}

			const labels = runs.map((run) =>
				`${runDisplayName(run)}  ${displayState(run)}  ${run.provider}/${run.model}  ${run.thinking}`,
			);
			const selected = await ctx.ui.select("Focus subagent", labels);
			if (selected === undefined) return;
			const run = runs[labels.indexOf(selected)];
			if (!run) return;
			try {
				focusRun(run);
			} catch (error) {
				ctx.ui.notify(error instanceof Error ? error.message : String(error), "error");
			}
		},
	});

	if (!runDir) {
		let widgetTimer: ReturnType<typeof setInterval> | undefined;
		let widgetContext: ExtensionContext | undefined;
		const notifiedResults = new Set<string>();

		const refreshWidget = (): void => {
			if (!widgetContext) return;
			const runs = listRuns(widgetContext.sessionManager.getSessionId());
			for (const run of runs) {
				if (!run.completedResultId || run.suspended || (run.state !== "idle" && run.state !== "exited")) continue;
				const inbox = inboxDir(run.runDir);
				if (existsSync(inbox) && readdirSync(inbox).some((file) => file.endsWith(".json"))) continue;
				const key = `${run.handle}:${run.completedResultId}`;
				if (notifiedResults.has(key)) continue;
				const response = readLatestAssistant(run.sessionFile);
				const outcome = !response ? "finished without an assistant response"
					: response.stopReason === "error" ? "failed"
					: response?.stopReason === "aborted" ? "was interrupted" : "finished";
				pi.sendMessage({
					customType: "subagent_completed",
					content: `Subagent ${runDisplayName(run)} ${outcome}. Read its result with \`subagent wait ${run.handle}\`.\nTranscript: ${run.sessionFile}`,
					display: true,
					details: { handle: run.handle, resultId: run.completedResultId },
				}, { triggerTurn: false });
				notifiedResults.add(key);
				if (widgetContext.hasUI) widgetContext.ui.notify(`Subagent ${run.name ?? run.handle} ${outcome}`, "info");
			}
			if (!widgetContext.hasUI) return;
			const activeRuns = runs
				.map((run) => ({ run, state: effectiveRunState(run) }))
				.filter(({ state }) => state !== "exited");
			if (activeRuns.length === 0) {
				widgetContext.ui.setWidget("subagents", undefined);
				return;
			}

			const visible = activeRuns.slice(0, 5).map(({ run, state }) => {
				const color =
					state === "busy" ? "warning" : state === "idle" ? "success" : state === "error" ? "error" : "muted";
				return widgetContext!.ui.theme.fg(color, `${run.name ?? run.handle}:${state}`);
			});
			if (activeRuns.length > visible.length) {
				visible.push(widgetContext.ui.theme.fg("muted", `+${activeRuns.length - visible.length}`));
			}
			widgetContext.ui.setWidget(
				"subagents",
				[widgetContext.ui.theme.fg("dim", "subagents: ") + visible.join(widgetContext.ui.theme.fg("dim", " | "))],
				{ placement: "belowEditor" },
			);
		};

		pi.on("session_start", (_event, ctx) => {
			notifiedResults.clear();
			// Delivered messages are the durable acknowledgements; queued messages are not.
			for (const entry of ctx.sessionManager.getEntries()) {
				if (entry.type !== "custom_message" || entry.customType !== "subagent_completed") continue;
				const details = entry.details as { handle?: unknown; resultId?: unknown } | undefined;
				if (typeof details?.handle === "string" && typeof details.resultId === "string") {
					notifiedResults.add(`${details.handle}:${details.resultId}`);
				}
			}
			// Relaunch children that were suspended when this session was last quit or switched away from.
			for (const run of listRuns(ctx.sessionManager.getSessionId())) {
				if (run.stoppedAt || !run.suspended || runIsAlive(run)) continue;
				if (!existsSync(run.sessionFile)) {
					updateMetadata(run.runDir, { state: "error", error: "Child transcript is missing" });
					continue;
				}
				const starting = updateMetadata(run.runDir, { state: "starting", error: undefined }) ?? run;
				try {
					launchRun(starting);
				} catch (error) {
					const message = error instanceof Error ? error.message : String(error);
					updateMetadata(run.runDir, { state: "error", error: message });
					if (ctx.hasUI) ctx.ui.notify(`Could not resume subagent ${runDisplayName(run)}: ${message}`, "error");
				}
			}

			widgetContext = ctx;
			refreshWidget();
			widgetTimer = setInterval(() => {
				try {
					refreshWidget();
				} catch {
					// Keep the last status during a Rex outage.
				}
			}, 1000);
			widgetTimer.unref();
		});

		pi.on("session_shutdown", async (event, ctx) => {
			if (widgetTimer) clearInterval(widgetTimer);
			widgetTimer = undefined;
			widgetContext = undefined;
			ctx.ui.setWidget("subagents", undefined);
			if (event.reason === "reload") return;
			// Suspend running children: stop the process but keep transcript and metadata so resuming this
			// session relaunches them. Exited/stopped children keep their audit history.
			for (const run of listRuns(ctx.sessionManager.getSessionId())) {
				if (run.stoppedAt) continue;
				if (!runIsAlive(run)) {
					if (!run.suspended) updateMetadata(run.runDir, { state: "exited" });
					continue;
				}
				updateMetadata(run.runDir, { suspended: true });
				stopRun(run);
				await waitForRunShutdown(run.runDir);
			}
		});
		return;
	}

	let currentContext: ExtensionContext | undefined;
	let timer: ReturnType<typeof setInterval> | undefined;
	let processing = false;
	let sessionName: string | undefined;

	const syncSessionName = (): void => {
		const metadata = readMetadata(runDir);
		if (!metadata) return;
		const next = `subagent ${metadata.name ?? metadata.handle}`;
		if (next === sessionName) return;
		pi.setSessionName(next);
		sessionName = next;
	};

	const processInbox = async (): Promise<void> => {
		if (processing || !currentContext) return;
		syncSessionName();
		const queueDir = inboxDir(runDir);
		if (!existsSync(queueDir)) return;
		processing = true;
		try {
			for (const name of readdirSync(queueDir)
				.filter((entry) => entry.endsWith(".json"))
				.sort()) {
				const path = join(queueDir, name);
				let payload: InboxMessage;
				try {
					const value: unknown = JSON.parse(readFileSync(path, "utf8"));
					if (!isInboxMessage(value)) throw new Error("Invalid inbox message");
					payload = value;
				} catch (error) {
					unlinkSync(path);
					updateMetadata(runDir, {
						state: "error",
						error: error instanceof Error ? error.message : String(error),
					});
					continue;
				}

				updateMetadata(runDir, { state: "busy", completedResultId: undefined, error: undefined });
				try {
					if (currentContext.isIdle()) {
						pi.sendUserMessage(payload.message);
					} else {
						pi.sendUserMessage(payload.message, {
							deliverAs: payload.delivery === "followUp" ? "followUp" : "steer",
						});
					}
					unlinkSync(path);
				} catch (error) {
					updateMetadata(runDir, {
						state: currentContext.isIdle() ? "idle" : "busy",
						error: error instanceof Error ? error.message : String(error),
					});
					return;
				}
			}
		} finally {
			processing = false;
		}
	};

	pi.on("session_start", (_event, ctx) => {
		currentContext = ctx;
		const metadata = readMetadata(runDir);
		if (!metadata) return;
		updateMetadata(runDir, {
			childSessionId: ctx.sessionManager.getSessionId(),
			sessionFile: ctx.sessionManager.getSessionFile() ?? metadata.sessionFile,
			state: ctx.isIdle() ? "idle" : "busy",
			suspended: undefined,
			error: undefined,
		});
		syncSessionName();
		if (!timer) {
			timer = setInterval(() => void processInbox(), 250);
			timer.unref();
		}
		void processInbox();
	});

	pi.on("agent_start", (_event, ctx) => {
		currentContext = ctx;
		updateMetadata(runDir, { state: "busy", hasStarted: true, completedResultId: undefined, error: undefined });
	});

	pi.on("agent_settled", (_event, ctx) => {
		currentContext = ctx;
		if (ctx.isIdle()) updateMetadata(runDir, { state: "idle", completedResultId: randomUUID() });
	});

	pi.on("session_shutdown", (event) => {
		currentContext = undefined;
		if (timer) {
			clearInterval(timer);
			timer = undefined;
		}
		if (event.reason === "quit") updateMetadata(runDir, { state: "exited" });
	});
}
