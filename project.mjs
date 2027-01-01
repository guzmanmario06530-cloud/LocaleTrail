import { LEVELS, normalizeOptions, summarize } from "./review.mjs";

export function targetOptions(settings, filename, count = 1) {
  const options = { ...settings };
  if (options.pluralLocale === "auto") {
    const inferred = filename.replace(/\.json$/i, "").replaceAll("_", "-");
    try {
      if (!/^[a-z]{2,3}(-[a-z0-9]+)*$/i.test(inferred)) throw new Error();
      options.pluralLocale = normalizeOptions({ pluralLocale: inferred }).pluralLocale;
    } catch {
      throw new Error("Cannot infer an i18next locale from " + filename + ". Use filenames like en-GB.json.");
    }
  } else if (count > 1 && options.pluralLocale) {
    throw new Error("For multiple targets, use auto for i18next suffixes or leave the locale blank.");
  }
  return normalizeOptions(options);
}

export function linkBaselines(current, previous) {
  if (!previous) return current.map(() => null);
  if (current.length === 1 && previous.length === 1) return [previous[0]];
  if (current.length !== previous.length) throw new Error("Select the same set of translation files for both versions.");
  const byName = new Map(previous.map(file => [file.label, file]));
  if (byName.size !== previous.length || new Set(current.map(file => file.label)).size !== current.length) {
    throw new Error("Duplicate translation filenames. Use one file per locale.");
  }
  return current.map(file => {
    if (!byName.has(file.label)) throw new Error("Previous translation not found for " + file.label);
    return byName.get(file.label);
  });
}

export function selectFindings(report, newOnly = false) {
  const findings = report.findings.filter(row => !newOnly || row.isNew);
  return {
    ...report, newOnly, counts: summarize(findings),
    suppressed: report.findings.length - findings.length, findings
  };
}

export function coverage(covered, total) {
  if (total === 0) return "—";
  if (covered > 0 && covered / total < 0.001) return "<0.1%";
  if (covered < total && covered / total > 0.999) return ">99.9%";
  return Number((100 * covered / total).toFixed(1)) + "%";
}

// A release is a list of findings for the same source, grouped by the exact key
// AND failure kind. Two languages can disagree on what broke at one key.
export function projectSummary(reports) {
  const totals = { total: 0, covered: 0, suppressed: 0, counts: summarize([]) };
  const perKey = new Map();
  const files = reports.map((result, index) => {
    const { target, covered, total, counts, findings } = result;
    totals.covered += covered;
    totals.total += total;
    totals.suppressed += result.suppressed ?? 0;
    for (const severity of LEVELS) totals.counts[severity] += counts[severity];
    for (const { path, key, kind, level } of findings) {
      const group = kind + ":" + path;
      if (!perKey.has(group)) perKey.set(group, { path, key, kind, level, indices: [] });
      perKey.get(group).indices.push(index);
    }
    return { index, target, total, covered, counts, issues: findings.length };
  });
  const shared = [...perKey.values()].filter(item => item.indices.length > 1);
  shared.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) ||
    b.indices.length - a.indices.length || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  files.sort((a, b) => b.counts.error - a.counts.error || b.counts.review - a.counts.review ||
    b.issues - a.issues || (a.target < b.target ? -1 : a.target > b.target ? 1 : a.index - b.index));
  return { ...totals, files, shared, withErrors: files.filter(file => file.counts.error > 0).length };
}
