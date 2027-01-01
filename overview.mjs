import { $, tag, button, icon, tip } from "./elements.mjs";
import { projectSummary, coverage } from "../lib/project.mjs";
import { LEVELS, TYPES } from "../lib/review.mjs";
import { labels } from "./language.mjs";

const names = new Intl.DisplayNames(["en"], { type: "language", fallback: "none" });
function localeName(filename) {
  const name = filename.replace(/\.json$/i, "").replaceAll("_", "-");
  try { return names.of(name) || name; }
  catch { return name; }
}

function barFor(total, present) {
  const progress = tag("progress");
  progress.max = total || 1;
  progress.value = present;
  return tip(progress, present + " of " + total + " present");
}

function projectMetrics(summary) {
  const panel = $("projectMetrics");
  panel.replaceChildren();
  const cover = tag("div", "coverage");
  const count = tag("div", "coverage-line");
  count.append(tag("span", "", "Coverage"), tag("strong", "", coverage(summary.covered, summary.total)));
  cover.append(count, barFor(summary.total, summary.covered));
  panel.append(cover);
  for (const key of LEVELS) {
    const item = tag("div", "metric " + key);
    const badge = tag("span", "symbol");
    badge.append(icon(key));
    const text = tag("span", "metric-text");
    text.append(tag("strong", "", summary.counts[key]), tag("span", "", labels[key]));
    item.append(badge, text);
    panel.append(item);
  }
}

function drawLocales(files, states, choose) {
  const scope = $("matrix");
  const query = $("fileSearch").value.trim().toLowerCase();
  const rows = files.filter(({ target }) => [target, localeName(target)].some(s => s.toLowerCase().includes(query)));
  const sort = $("sortFiles").value;
  if (sort === "name") rows.sort((a, b) => localeName(a.target).localeCompare(localeName(b.target), "en"));
  if (sort === "coverage") rows.sort((a, b) => (a.covered / (a.total || 1)) - (b.covered / (b.total || 1)));
  const list = document.createDocumentFragment();
  const titles = tag("div", "locale-line headings");
  titles.setAttribute("aria-hidden", "true");
  for (const label of ["Translation", "Coverage", "Errors", "Review", "Missing", "Extra", ""]) titles.append(tag("span", "", label));
  list.append(titles);
  for (const row of rows) {
    const { target, covered, total, index, counts } = row;
    const state = states[index];
    const line = button(null, "locale-line locale-row", () => choose(index));
    const name = tag("span", "locale-name");
    name.append(tag("strong", "", localeName(target)), tag("bdi", "", target));
    if (state.drafts.size) name.append(tag("small", "draft-flag", "Draft"));
    else if (state.changes.size) name.append(tag("small", "edit-flag", state.exported ? "Exported" : "Edited"));
    const meter = tag("span", "locale-meter");
    const percent = tag("span", "", coverage(covered, total));
    percent.append(tag("span", "sr-only", " coverage"));
    const bar = barFor(total, covered);
    bar.setAttribute("aria-hidden", "true");
    meter.append(percent, bar);
    line.append(name, meter);
    for (const key of LEVELS) {
      const amount = counts[key];
      const field = tag("span", "cell-count " + key + (amount ? "" : " zero"));
      field.append(tag("span", "count-label", labels[key]), tag("strong", "", amount));
      line.append(field);
    }
    const label = "Review " + target + ", " + coverage(covered, total) + " coverage. " +
      LEVELS.map(key => labels[key] + " " + counts[key]).join(", ");
    line.title = label;
    line.append(icon("forward"));
    list.append(line);
  }
  if (!rows.length) list.append(tag("p", "no-entries", "No locales match your search."));
  scope.replaceChildren(list);
}

function drawShared(shared, states, choose) {
  const panel = $("sharedList");
  panel.replaceChildren();
  if (!shared.length) {
    const empty = tag("div", "no-shared");
    empty.append(icon("done"), tag("p", "", "No finding repeats across files."));
    panel.append(empty);
  }
  let offset = 0;
  function showNext() {
    panel.querySelector(".more")?.remove();
    const batch = shared.slice(offset, offset + 25);
    for (const group of batch) {
      const item = tag("div", "group " + group.level);
      const key = tag("code", "", group.key);
      const info = tag("div", "group-summary");
      info.append(icon(group.level), tag("span", "", TYPES[group.kind].title));
      const links = tag("div", "file-links");
      for (const index of group.indices) {
        const name = states[index].report.target;
        const link = button(name.replace(/\.json$/i, ""), "locale-link", () => choose(index, group.path));
        links.append(tip(link, "Open " + name + " · " + group.key));
      }
      item.append(info, key, links);
      panel.append(item);
    }
    offset += batch.length;
    if (offset < shared.length) panel.append(button("Show more", "plain more", showNext));
  }
  showNext();
}

export function overview(states, reports, demo, choose) {
  const summary = projectSummary(reports);
  $("projectSource").textContent = reports[0].source;
  $("fileCount").textContent = states.length + (states.length === 1 ? " locale" : " locales");
  $("projectBase").hidden = $("scope").hidden = !reports[0].baseline;
  $("projectDemo").hidden = !demo;
  $("totalLocales").textContent = states.length;
  $("totalShared").textContent = summary.shared.length;
  projectMetrics(summary);
  const refresh = () => drawLocales(summary.files, states, choose);
  $("sortFiles").onchange = $("fileSearch").oninput = refresh;
  refresh();
  drawShared(summary.shared, states, choose);
  const summaryText = summary.withErrors === 0 ? "No errors in this view." :
    "Errors affect " + summary.withErrors + " of " + states.length + " " + (states.length === 1 ? "locale." : "locales.");
  const suppressed = summary.suppressed ? " " + summary.suppressed + " existing findings hidden." : "";
  $("tableNote").textContent = summaryText + suppressed + " Select a row to open the editor.";
}
