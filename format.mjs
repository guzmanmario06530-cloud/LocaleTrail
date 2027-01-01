import { TYPES } from "./review.mjs";
import { projectSummary, coverage } from "./project.mjs";

export function oneLine(value) {
  return String(value).replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g,
    char => "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"));
}

function cell(value) {
  return "<code>" + oneLine(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replace(/[|@*_\x60~[\]()!\\]/g, c => "&#" + c.charCodeAt(0) + ";") + "</code>";
}

function describe(row) {
  const notes = [];
  if (row.kind === "variables" && row.missing?.length) notes.push("missing " + row.missing.join(", "));
  if (row.kind === "variables" && row.unexpected?.length) notes.push("unexpected " + row.unexpected.join(", "));
  if (row.sourceProblem) notes.push("source " + row.sourceProblem);
  if (row.targetProblem) notes.push("translation " + row.targetProblem);
  return [TYPES[row.kind].title, ...notes].join(" · ");
}

function header(report) {
  const { covered, total, counts, suppressed } = report;
  const percent = total ? coverage(covered, total) : "n/a";
  return covered + "/" + total + " present (" + percent + ") · " +
    counts.error + (counts.error === 1 ? " error · " : " errors · ") + counts.review + " to review · " + counts.gap + " missing · " +
    counts.extra + " extra" + (suppressed ? " · " + suppressed + " existing hidden" : "");
}

export function projectMarkdown(reports, limit = 15) {
  const overview = projectSummary(reports);
  const source = reports[0].source;
  const lines = [
    "### LocaleTrail · " + cell(source) + " · " + reports.length + (reports.length === 1 ? " locale" : " locales"),
    "", header(overview), ""
  ];
  if (reports[0].newOnly) lines.push("Only new findings are shown. Coverage includes all keys.", "");
  lines.push("| File | Present | Coverage | Errors | Review | Missing | Extra |", "| --- | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const { target, total, covered, counts } of overview.files) {
    lines.push("| " + [cell(target), covered + "/" + total, coverage(covered, total), counts.error,
      counts.review, counts.gap, counts.extra].join(" | ") + " |");
  }
  if (overview.shared.length) {
    lines.push("", "#### Shared findings", "", "| Key | Finding | Affected files |", "| --- | --- | --- |");
    for (const issue of overview.shared.slice(0, limit)) {
      const links = issue.indices.slice(0, 6).map(i => cell(reports[i].target)).join(", ");
      const count = issue.indices.length;
      lines.push("| " + cell(issue.key) + " | " + TYPES[issue.kind].title + " | " + links +
        (count > 6 ? " and " + (count - 6) + " more" : "") + " |");
    }
    if (overview.shared.length > limit) lines.push("", "Showing " + limit + " of " + overview.shared.length + " shared findings.");
  }
  return lines.join("\n") + "\n";
}

export function formatReports(reports, format, limit = 100) {
  if (format === "summary") return projectMarkdown(reports, limit);
  if (format === "json") {
    const summary = reports.length > 1 ? projectSummary(reports) : undefined;
    return JSON.stringify({ format: "localetrail/report-1", reports, summary }, null, 2) + "\n";
  }
  const md = format === "markdown";
  const lines = [];
  if (md && reports.length > 1) lines.push(projectMarkdown(reports, limit));
  for (const report of reports) {
    const name = report.source + " → " + report.target;
    const table = report.findings.slice(0, limit);
    lines.push(md ? "### LocaleTrail · " + cell(name) : "LocaleTrail · " + oneLine(name), "");
    lines.push(header(report), "");
    if (md && table.length) lines.push("| Status | Key | Finding |", "| --- | --- | --- |");
    for (const row of table) {
      const status = (report.baseline && row.isNew ? "new " : "") + row.level;
      lines.push(md ? "| " + status + " | " + cell(row.key) + " | " + cell(describe(row)) + " |"
        : "  " + status.padEnd(11) + " " + oneLine(row.key) + " · " + oneLine(describe(row)));
    }
    const hidden = report.findings.length - table.length;
    if (hidden) lines.push("", "… " + hidden + " more. Use --format json for the complete list.");
    lines.push("");
  }
  return lines.join("\n").trimEnd() + "\n";
}
