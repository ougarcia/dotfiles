export type JjWorkingCopy = {
  changeId: string;
  description: string | null;
  isEmpty: boolean;
  hasConflicts: boolean;
  changedFiles: number;
};

export type JjBookmark = {
  commitId: string;
  names: string;
};

export type JjContext = JjWorkingCopy & {
  nearestBookmark: string | null;
  bookmarkDistance: number | null;
};

const MAX_DESCRIPTION_LENGTH = 36;

export function parseJjWorkingCopy(commandOutput: string): JjWorkingCopy | null {
  const [changeId, description, empty, conflict, changedFiles] = commandOutput
    .trimEnd()
    .split("\0", 5);
  const parsedChangedFiles = Number.parseInt(changedFiles ?? "", 10);

  if (!changeId || !Number.isInteger(parsedChangedFiles) || parsedChangedFiles < 0) {
    return null;
  }

  return {
    changeId,
    description: description?.trim() || null,
    isEmpty: empty?.trim() === "true",
    hasConflicts: conflict?.trim() === "true",
    changedFiles: parsedChangedFiles,
  };
}

export function parseNearestJjBookmark(commandOutput: string): JjBookmark | null {
  for (const row of commandOutput.trimEnd().split("\n")) {
    const [commitId, names] = row.split("\0", 2);
    const normalizedNames = names?.trim();
    if (/^[0-9a-f]+$/i.test(commitId ?? "") && normalizedNames) {
      return {
        commitId,
        names: normalizedNames,
      };
    }
  }

  return null;
}

export function countMeaningfulChangesSinceBookmark(
  commandOutput: string,
  workingCopyIsEmpty: boolean,
): number {
  const revisions = commandOutput
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line === "true" || line === "false");
  const emptyWorkingCopyOffset = workingCopyIsEmpty && revisions.length > 0 ? 1 : 0;
  return Math.max(0, revisions.length - emptyWorkingCopyOffset);
}

export function createJjContext(
  workingCopy: JjWorkingCopy,
  bookmark: JjBookmark | null,
  bookmarkDistance: number | null,
): JjContext {
  return {
    ...workingCopy,
    nearestBookmark: bookmark?.names ?? null,
    bookmarkDistance: bookmark ? bookmarkDistance : null,
  };
}

export function formatJjContext(context: JjContext): string {
  const location = formatLocation(context);
  if (context.hasConflicts) {
    return `${location} · conflict`;
  }

  const details: string[] = [];
  if (context.description) {
    details.push(truncate(context.description, MAX_DESCRIPTION_LENGTH));
  }
  if (context.changedFiles > 0) {
    details.push(`${context.changedFiles} ${context.changedFiles === 1 ? "file" : "files"}`);
  }

  return details.length > 0 ? `${location} · ${details.join(" · ")}` : location;
}

function formatLocation(context: JjContext): string {
  if (!context.nearestBookmark) {
    return context.changeId;
  }

  const distance = context.bookmarkDistance ?? 0;
  return distance > 0
    ? `${context.nearestBookmark} +${distance}`
    : context.nearestBookmark;
}

function truncate(value: string, maximumLength: number): string {
  if (value.length <= maximumLength) {
    return value;
  }

  return `${value.slice(0, maximumLength - 1).trimEnd()}…`;
}
