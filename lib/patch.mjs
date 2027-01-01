import { conflicts, parts, writeChanges } from "./catalog.mjs";
import { compareMessages } from "./messages.mjs";
import { expectedPaths, normalizeOptions } from "./review.mjs";

export const PATCH_VERSION = "localetrail/1";

export function checkEdit(sourceText, after, syntax) {
  if (typeof sourceText !== "string" || typeof after !== "string") {
    throw new Error("Edits require string values.");
  }
  if (sourceText.trim() && !after.trim()) throw new Error("Empty translation.");
  const match = compareMessages(sourceText, after, syntax);
  if (match.sourceProblem) throw new Error("Source: " + match.sourceProblem);
  if (match.targetProblem) throw new Error("Translation: " + match.targetProblem);
  if (match.missing.length) throw new Error("Missing: " + match.missing.join(", "));
  if (match.unexpected.length) throw new Error("Unexpected: " + match.unexpected.join(", "));
}

export function createPatch({ source, target, options = {} }, changes) {
  const settings = normalizeOptions(options);
  const expected = expectedPaths(source, target, settings.pluralLocale);
  const edits = [];
  for (const [path, after] of changes) {
    const sourcePath = expected.get(path);
    if (!sourcePath || conflicts(target, path)) throw new Error("Cannot edit " + path);
    if (after === target.values.get(path)) continue;
    const original = source.values.get(sourcePath);
    checkEdit(original, after, settings.syntax);
    edits.push({ path, sourcePath, source: original, before: target.values.get(path) ?? null, after });
  }
  return { format: PATCH_VERSION, options: settings, edits };
}

export function applyPatch(source, target, patch) {
  if (patch?.format !== PATCH_VERSION || !Array.isArray(patch.edits) || !patch.edits.length ||
      patch.edits.length > 60000 || !patch.options || !Object.hasOwn(patch.options, "syntax") ||
      !Object.hasOwn(patch.options, "pluralLocale")) {
    throw new Error("Expected a non-empty LocaleTrail v1 patch with options.");
  }
  const options = normalizeOptions(patch.options);
  const expected = expectedPaths(source, target, options.pluralLocale);
  const changes = new Map();
  for (const edit of patch.edits) {
    if (!edit || typeof edit.path !== "string") throw new Error("Invalid patch entry.");
    const { path, sourcePath, before, after } = edit;
    parts(path);
    if (changes.has(path)) throw new Error("Repeated edit at " + path);
    if (typeof sourcePath !== "string" || expected.get(path) !== sourcePath ||
        source.values.get(sourcePath) !== edit.source) {
      throw new Error("Source changed or unknown key at " + path + ". Reopen the current catalogs.");
    }
    if ((target.values.get(path) ?? null) !== before || conflicts(target, path)) {
      throw new Error("Translation changed at " + path + ". Merge this edit by hand.");
    }
    try { checkEdit(edit.source, after, options.syntax); }
    catch (error) { throw new Error(path + ": " + error.message); }
    changes.set(path, after);
  }
  // No write is attempted until every precondition has passed.
  return writeChanges(target, changes);
}
