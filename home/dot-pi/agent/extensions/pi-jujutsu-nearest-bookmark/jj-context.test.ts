import assert from "node:assert/strict";
import test from "node:test";
import {
  countMeaningfulChangesSinceBookmark,
  createJjContext,
  formatJjContext,
  parseJjWorkingCopy,
  parseNearestJjBookmark,
  type JjWorkingCopy,
} from "./jj-context.ts";

const cleanWorkingCopy: JjWorkingCopy = {
  changeId: "ppytzpls",
  description: null,
  isEmpty: true,
  hasConflicts: false,
  changedFiles: 0,
};

test("parses working-copy context", () => {
  assert.deepEqual(
    parseJjWorkingCopy("ppytzpls\0add login endpoint\0false\0true\0" + "3\n"),
    {
      changeId: "ppytzpls",
      description: "add login endpoint",
      isEmpty: false,
      hasConflicts: true,
      changedFiles: 3,
    },
  );
});

test("rejects malformed working-copy context", () => {
  assert.equal(parseJjWorkingCopy("ppytzpls\0missing fields"), null);
});

test("selects the first ancestor row that has a bookmark", () => {
  const output = [
    "1111111111111111111111111111111111111111\0",
    "2222222222222222222222222222222222222222\0oz/test",
    "3333333333333333333333333333333333333333\0main",
  ].join("\n");

  assert.deepEqual(parseNearestJjBookmark(output), {
    commitId: "2222222222222222222222222222222222222222",
    names: "oz/test",
  });
});

test("counts changes while excluding an empty working copy", () => {
  assert.equal(countMeaningfulChangesSinceBookmark("true\nfalse\nfalse\n", true), 2);
  assert.equal(countMeaningfulChangesSinceBookmark("false\nfalse\n", false), 2);
  assert.equal(countMeaningfulChangesSinceBookmark("true\n", true), 0);
});

test("formats bookmark, distance, description, and changed files", () => {
  const context = createJjContext(
    {
      ...cleanWorkingCopy,
      description: "add login endpoint",
      isEmpty: false,
      changedFiles: 3,
    },
    {
      commitId: "2222222222222222222222222222222222222222",
      names: "oz/test",
    },
    2,
  );

  assert.equal(formatJjContext(context), "oz/test +2 · add login endpoint · 3 files");
});

test("omits zero distance and uses singular file wording", () => {
  const context = createJjContext(
    { ...cleanWorkingCopy, changedFiles: 1 },
    {
      commitId: "2222222222222222222222222222222222222222",
      names: "main",
    },
    0,
  );

  assert.equal(formatJjContext(context), "main · 1 file");
});

test("gives conflicts priority over description and file count", () => {
  const context = createJjContext(
    {
      ...cleanWorkingCopy,
      description: "merge feature",
      hasConflicts: true,
      changedFiles: 4,
    },
    {
      commitId: "2222222222222222222222222222222222222222",
      names: "main",
    },
    1,
  );

  assert.equal(formatJjContext(context), "main +1 · conflict");
});

test("falls back to the change ID when no bookmark exists", () => {
  assert.equal(
    formatJjContext(createJjContext(cleanWorkingCopy, null, null)),
    "ppytzpls",
  );
});

test("truncates long descriptions before they crowd out footer context", () => {
  const context = createJjContext(
    {
      ...cleanWorkingCopy,
      description: "implement a very long description that cannot fit comfortably",
    },
    null,
    null,
  );

  assert.equal(
    formatJjContext(context),
    "ppytzpls · implement a very long description t…",
  );
});
