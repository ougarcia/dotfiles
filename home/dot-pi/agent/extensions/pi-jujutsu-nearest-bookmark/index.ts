import type {
  ExtensionAPI,
  ExtensionContext,
  ReadonlyFooterDataProvider,
} from "@earendil-works/pi-coding-agent";
import {
  countMeaningfulChangesSinceBookmark,
  createJjContext,
  formatJjContext,
  parseJjWorkingCopy,
  parseNearestJjBookmark,
  type JjContext,
} from "./jj-context.ts";

const WORKING_COPY_AND_NEAREST_BOOKMARK_REVSET = "@ | heads(::@ & bookmarks())";
const WORKING_COPY_TEMPLATE =
  'change_id.shortest(8) ++ "\\0" ++ description.first_line() ++ "\\0" ++ empty ++ "\\0" ++ conflict ++ "\\0" ++ diff.files().len() ++ "\\n"';
const NEAREST_BOOKMARK_TEMPLATE =
  'commit_id ++ "\\0" ++ bookmarks.map(|bookmark| bookmark.name()).join(", ") ++ "\\n"';
const BOOKMARK_DISTANCE_TEMPLATE = 'empty ++ "\\n"';
const JJ_COMMAND_TIMEOUT_MS = 3000;

type InstalledFooterBranchOverride = {
  remove(): void;
  requestRender(): void;
};

type JjFooterSessionState = {
  jjContext: JjContext | null;
  installedFooterBranchOverride: InstalledFooterBranchOverride | null;
};

async function resolveJjContext(
  pi: ExtensionAPI,
  cwd: string,
): Promise<JjContext | null> {
  const workingCopyResult = await pi.exec(
    "jj",
    [
      "--no-pager",
      "log",
      "--no-graph",
      "-r",
      "@",
      "-T",
      WORKING_COPY_TEMPLATE,
    ],
    { cwd, timeout: JJ_COMMAND_TIMEOUT_MS },
  );
  if (workingCopyResult.code !== 0) {
    return null;
  }

  const workingCopy = parseJjWorkingCopy(workingCopyResult.stdout);
  if (workingCopy === null) {
    return null;
  }

  const bookmarkResult = await pi.exec(
    "jj",
    [
      "--no-pager",
      "--ignore-working-copy",
      "log",
      "--no-graph",
      "-r",
      WORKING_COPY_AND_NEAREST_BOOKMARK_REVSET,
      "-T",
      NEAREST_BOOKMARK_TEMPLATE,
    ],
    { cwd, timeout: JJ_COMMAND_TIMEOUT_MS },
  );
  const bookmark = bookmarkResult.code === 0
    ? parseNearestJjBookmark(bookmarkResult.stdout)
    : null;
  if (bookmark === null) {
    return createJjContext(workingCopy, null, null);
  }

  const distanceResult = await pi.exec(
    "jj",
    [
      "--no-pager",
      "--ignore-working-copy",
      "log",
      "--no-graph",
      "-r",
      `${bookmark.commitId}::@ ~ ${bookmark.commitId}`,
      "-T",
      BOOKMARK_DISTANCE_TEMPLATE,
    ],
    { cwd, timeout: JJ_COMMAND_TIMEOUT_MS },
  );
  const bookmarkDistance = distanceResult.code === 0
    ? countMeaningfulChangesSinceBookmark(
        distanceResult.stdout,
        workingCopy.isEmpty,
      )
    : null;

  return createJjContext(workingCopy, bookmark, bookmarkDistance);
}

function selectFooterBranch(
  gitBranch: string | null,
  jjContext: JjContext | null,
): string | null {
  const gitHeadIsDetached = gitBranch === "detached" || gitBranch === null;
  if (gitHeadIsDetached && jjContext !== null) {
    return formatJjContext(jjContext);
  }

  return gitBranch;
}

function createInstalledFooterBranchOverride(
  footerData: ReadonlyFooterDataProvider,
  originalGitBranchResolver: () => string | null,
  overriddenGitBranchResolver: () => string | null,
  unsubscribeFromGitBranchChanges: () => void,
  requestFooterRender: () => void,
): InstalledFooterBranchOverride {
  return {
    requestRender: requestFooterRender,
    remove() {
      unsubscribeFromGitBranchChanges();
      if (footerData.getGitBranch === overriddenGitBranchResolver) {
        footerData.getGitBranch = originalGitBranchResolver;
      }
    },
  };
}

function installFooterBranchOverride(
  pi: ExtensionAPI,
  sessionState: JjFooterSessionState,
  ctx: ExtensionContext,
): void {
  ctx.ui.setFooter((tui, _theme, footerData) => {
    const originalGitBranchResolver = footerData.getGitBranch.bind(footerData);
    const overriddenGitBranchResolver = () =>
      selectFooterBranch(originalGitBranchResolver(), sessionState.jjContext);
    footerData.getGitBranch = overriddenGitBranchResolver;

    const unsubscribeFromGitBranchChanges = footerData.onBranchChange(() => {
      void refreshJjContext(pi, sessionState, ctx.cwd);
    });
    sessionState.installedFooterBranchOverride = createInstalledFooterBranchOverride(
      footerData,
      originalGitBranchResolver,
      overriddenGitBranchResolver,
      unsubscribeFromGitBranchChanges,
      () => tui.requestRender(),
    );

    return {
      render() {
        return [];
      },
      invalidate() {
      },
    };
  });
  ctx.ui.setFooter(undefined);
}

async function initializeJjFooterForSession(
  pi: ExtensionAPI,
  sessionState: JjFooterSessionState,
  ctx: ExtensionContext,
): Promise<void> {
  sessionState.jjContext = await resolveJjContext(pi, ctx.cwd);
  if (sessionState.jjContext === null || ctx.mode !== "tui") {
    return;
  }

  installFooterBranchOverride(pi, sessionState, ctx);
}

async function refreshJjContext(
  pi: ExtensionAPI,
  sessionState: JjFooterSessionState,
  cwd: string,
): Promise<void> {
  if (sessionState.installedFooterBranchOverride === null) {
    return;
  }

  sessionState.jjContext = await resolveJjContext(pi, cwd);
  sessionState.installedFooterBranchOverride.requestRender();
}

function removeFooterBranchOverride(sessionState: JjFooterSessionState): void {
  if (sessionState.installedFooterBranchOverride !== null) {
    sessionState.installedFooterBranchOverride.remove();
  }

  sessionState.installedFooterBranchOverride = null;
  sessionState.jjContext = null;
}

export default function (pi: ExtensionAPI): void {
  const sessionState: JjFooterSessionState = {
    jjContext: null,
    installedFooterBranchOverride: null,
  };

  pi.on("session_start", async (_event, ctx) => {
    await initializeJjFooterForSession(pi, sessionState, ctx);
  });

  pi.on("agent_end", async (_event, ctx) => {
    await refreshJjContext(pi, sessionState, ctx.cwd);
  });

  pi.on("session_shutdown", async () => {
    removeFooterBranchOverride(sessionState);
  });
}
