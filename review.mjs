import { conflicts, displayPath } from "./catalog.mjs";
import { compareMessages, inspectMessage } from "./messages.mjs";

export const TYPES = {
  structure: { level: "error", title: "Incompatible structure" },
  syntax: { level: "error", title: "Message syntax" },
  variables: { level: "error", title: "Variable mismatch" },
  empty: { level: "error", title: "Empty translation" },
  stale: { level: "review", title: "Source changed" },
  missing: { level: "gap", title: "Missing translation" },
  extra: { level: "extra", title: "Only in translation" }
};
export const LEVELS = ["error", "review", "gap", "extra"];
export const POLICIES = ["error", "review", "any", "never"];

export function normalizeOptions({ syntax = "braces", pluralLocale = null } = {}) {
  if (!["braces", "icu"].includes(syntax)) throw new Error("Syntax must be braces or icu.");
  if (pluralLocale !== null) {
    if (syntax === "icu") throw new Error("Use i18next suffixes only in braces mode.");
    if (typeof pluralLocale !== "string" || !Intl.PluralRules.supportedLocalesOf([pluralLocale]).length) {
      throw new Error("Unknown plural locale. Use a language tag such as pl or pt-BR.");
    }
    pluralLocale = Intl.getCanonicalLocales(pluralLocale)[0];
  }
  return { syntax, pluralLocale };
}

// Each expected translation has a reference source. For extra plural forms use _other.
// An isolated "something_other" may be an ordinary key, so require a sibling.
export function expectedPaths(source, target, pluralLocale) {
  const expected = new Map([...source.values.keys()].map(path => [path, path]));
  if (!pluralLocale) return expected;
  const forms = ["zero", "one", "two", "few", "many", "other"];
  const cardinal = new Intl.PluralRules(pluralLocale).resolvedOptions().pluralCategories;
  const ordinal = new Intl.PluralRules(pluralLocale, { type: "ordinal" }).resolvedOptions().pluralCategories;
  for (const path of source.values.keys()) {
    if (!path.endsWith("_other")) continue;
    const prefix = path.slice(0, -5);
    if (!forms.some(f => f !== "other" && source.values.has(prefix + f))) continue;
    const categories = prefix.endsWith("_ordinal_") ? ordinal : cardinal;
    for (const form of forms) {
      const key = prefix + form;
      if (categories.includes(form) || target.values.has(key)) {
        expected.set(key, source.values.has(key) ? key : path);
      } else expected.delete(key);
    }
  }
  return expected;
}

function classify(source, target, expected, path, syntax) {
  if (!expected.has(path)) return target.values.has(path) ? { kind: "extra" } : null;
  const original = source.values.get(expected.get(path));
  if (conflicts(target, path)) return { kind: "structure" };
  if (!target.values.has(path)) {
    const { problem } = inspectMessage(original, syntax);
    return problem ? { kind: "syntax", sourceProblem: problem } : { kind: "missing" };
  }
  const translation = target.values.get(path);
  const comparison = compareMessages(original, translation, syntax);
  if (comparison.sourceProblem || comparison.targetProblem) return { kind: "syntax", ...comparison };
  if (!translation.trim() && original.trim()) return { kind: "empty" };
  if (comparison.missing.length || comparison.unexpected.length) return { kind: "variables", ...comparison };
  return null;
}

function fingerprint(issue) {
  if (!issue) return null;
  return JSON.stringify([issue.kind, issue.missing, issue.unexpected, issue.sourceProblem, issue.targetProblem]);
}

export function summarize(findings) {
  const counts = { error: 0, review: 0, gap: 0, extra: 0 };
  for (const row of findings) counts[row.level]++;
  return counts;
}

export function shouldFail(findings, policy = "error") {
  if (!POLICIES.includes(policy)) throw new Error("Unknown fail policy: " + policy);
  if (policy === "never") return false;
  return findings.some(row => policy === "any" || row.level === "error" ||
    (policy === "review" && row.level === "review"));
}

export function review({ source, target, previousSource, previousTarget, options = {} }) {
  const { syntax, pluralLocale } = normalizeOptions(options);
  if (!!previousSource !== !!previousTarget) throw new Error("Provide both previous catalogs or neither.");
  const baseline = Boolean(previousSource);
  const expected = expectedPaths(source, target, pluralLocale);
  const prior = baseline ? expectedPaths(previousSource, previousTarget, pluralLocale) : null;
  const paths = new Set([...expected.keys(), ...target.values.keys()]);
  const findings = [];
  let covered = 0;
  for (const path of paths) {
    const sourcePath = expected.get(path) ?? null;
    const value = target.values.get(path);
    const reference = source.values.get(sourcePath);
    if (sourcePath && value !== undefined && (value.trim() || !reference.trim())) covered++;
    const oldReference = previousSource?.values.get(prior?.get(path));
    const oldTranslation = previousTarget?.values.get(path);
    const sourceChanged = reference !== undefined && oldReference !== undefined && reference !== oldReference;
    const translationUnchanged = value !== undefined && value === oldTranslation;
    let issue = classify(source, target, expected, path, syntax);
    if (!issue && sourceChanged && translationUnchanged) issue = { kind: "stale" };
    if (!issue) continue;
    const old = prior && classify(previousSource, previousTarget, prior, path, syntax);
    findings.push({
      path, sourcePath, key: displayPath(path), level: TYPES[issue.kind].level, ...issue,
      isNew: !baseline || fingerprint(old) !== fingerprint(issue),
      sourceChanged, translationUnchanged,
      source: reference ?? null, translation: value ?? null,
      previousSource: oldReference ?? null, previousTranslation: oldTranslation ?? null
    });
  }
  const priority = Object.keys(TYPES);
  findings.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) ||
    (Number(b.isNew) - Number(a.isNew)) || priority.indexOf(a.kind) - priority.indexOf(b.kind) ||
    (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return {
    source: source.label, target: target.label, baseline,
    options: { syntax, pluralLocale }, total: expected.size, covered,
    counts: summarize(findings), findings
  };
}
