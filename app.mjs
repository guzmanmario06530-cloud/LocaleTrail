import { readCatalog, decodeBytes, displayPath, MAX_BYTES } from "../lib/catalog.mjs";
import { review, LEVELS, summarize, normalizeOptions } from "../lib/review.mjs";
import { compareMessages } from "../lib/messages.mjs";
import { createPatch, applyPatch } from "../lib/patch.mjs";
import { labels } from "./language.mjs";

import { $, tag, button, icon, tip, iconButton } from "./elements.mjs";
import { overview } from "./overview.mjs";
import { coverage, selectFindings, linkBaselines, targetOptions } from "../lib/project.mjs";
import { projectMarkdown } from "../lib/format.mjs";

const payload = JSON.parse($("payload").textContent);
const t = key => labels[key];
const kindLabel = key => t(({ empty: "emptyValue", extra: "extraValue" })[key] ?? key);
const unpack = record => record ? readCatalog(record.text, record.label) : null;
let context, report, byPath, active, isDemo, newOnly, level, showingSaved, maxRows;
let visible = [], pending = [], savedRows = [];
let toastTimer, files = [], current, changes, drafts, marked;
const selectedFiles = new Map();
const saved = path => changes.has(path) || marked.has(path);
const dirty = () => files.some(file => file.drafts.size || (file.changes.size && !file.exported));
const currentValue = row => changes.get(row.path) ?? row.translation ?? "";
function toast(message) {
  clearTimeout(toastTimer);
  $("notice").textContent = message;
  $("notice").classList.add("on");
  toastTimer = setTimeout(() => $("notice").classList.remove("on"), 2400);
}

function showPanel(project) {
  $("projectView").hidden = !project;
  $("editorView").hidden = project;
  $("showProject").setAttribute("aria-pressed", String(project));
  $("showEditor").setAttribute("aria-pressed", String(!project));
  document.title = "LocaleTrail · " + (project ? "Release overview" : t("title"));
}

// Keep drafts and saved edits independently for each language. Nothing is persisted.
function chooseLocale(index, path = null) {
  if (current) current.active = active;
  current = files[index];
  ({ context, report, changes, drafts, marked } = current);
  byPath = new Map(report.findings.map(row => [row.path, row]));
  active = path ?? current.active;
  showingSaved = saved(active);
  level = null;
  newOnly = $("freshOnly").checked;
  maxRows = 100;
  $("query").value = "";
  $("sourceName").textContent = context.source.label;
  $("targetName").textContent = context.target.label;
  $("baseLabel").hidden = !report.baseline;
  $("demo").hidden = !isDemo;
  $("queueList").scrollTop = 0;
  showPanel(false);
  render(true);
  window.scrollTo(0, 0);
}

function pendingReports() {
  return files.map(state => {
    const base = state.report;
    const findings = base.findings.filter(row => !state.changes.has(row.path) && !state.marked.has(row.path));
    let covered = base.covered;
    for (const row of base.findings) {
      if (state.changes.has(row.path) && (row.translation === null || (!row.translation.trim() && row.source?.trim()))) covered++;
    }
    return selectFindings({ ...base, covered, findings }, $("freshOnly").checked);
  });
}

function releaseView() {
  if (current) current.active = active;
  showPanel(true);
  overview(files, pendingReports(), isDemo, chooseLocale);
  window.scrollTo(0, 0);
}

function startProject(catalogs, demo = false, onlyNew = false) {
  const next = catalogs.map(data => ({
    context: data, report: review(data), drafts: new Map(), changes: new Map(), marked: new Set(),
    exported: false, active: null
  }));
  files = next;
  current = null;
  isDemo = demo;
  $("fileSearch").value = "";
  $("sortFiles").value = "errors";
  $("freshOnly").checked = onlyNew;
  if (files.length > 1) releaseView();
  else chooseLocale(0);
}

function translate() {
  document.title = "LocaleTrail · " + t("title");
  document.querySelectorAll("[data-i]").forEach(node => { node.textContent = t(node.dataset.i); });
  document.querySelectorAll("[data-tip]").forEach(node => tip(node, t(node.dataset.tip)));
  $("query").placeholder = t("filterSearch");
  $("query").setAttribute("aria-label", t("filterSearch"));
}

function narrow() {
  const query = $("query").value.trim().toLowerCase();
  visible = (showingSaved ? savedRows : pending).filter(row => {
    if (!showingSaved && ((level && row.level !== level) || (newOnly && !row.isNew))) return false;
    return !query || [row.key, row.path, row.source, row.previousSource, currentValue(row)]
      .some(field => field?.toLowerCase().includes(query));
  });
  const position = visible.findIndex(row => row.path === active);
  if (position === -1) active = visible[0]?.path ?? null;
  maxRows = Math.max(maxRows, position + 1);
}
function switchTab(toSaved, selection = null) {
  showingSaved = toSaved;
  level = selection;
  active = null; maxRows = 100;
  $("query").value = "";
  $("queueList").scrollTop = 0;
  render();
}
function resetFilters() {
  newOnly = false;
  switchTab(false);
}

function metrics() {
  const counts = summarize(pending);
  const links = $("metrics");
  links.replaceChildren();
  let filled = report.covered;
  for (const path of changes.keys()) {
    const row = byPath.get(path);
    if (row.translation === null || (!row.translation.trim() && row.source?.trim())) filled++;
  }
  const cover = tag("div", "coverage");
  const line = tag("div", "coverage-line");
  line.append(tag("span", "", t("coverage")), tag("strong", "", coverage(filled, report.total)));
  const progress = tag("progress");
  progress.max = report.total || 1;
  progress.value = filled;
  tip(progress, filled + " " + t("countWord") + " " + report.total);
  cover.append(line, progress);
  links.append(cover);
  for (const key of LEVELS) {
    const item = button(null, "metric " + key, () => {
      newOnly = false;
      switchTab(false, level === key && !showingSaved ? null : key);
    });
    item.setAttribute("aria-pressed", String(level === key && !showingSaved));
    const badge = tag("span", "symbol");
    badge.append(icon(key));
    const caption = tag("span", "metric-text");
    caption.append(tag("strong", "", counts[key]), tag("span", "", t(key)));
    item.append(badge, caption);
    links.append(item);
  }
  $("pendingCount").textContent = pending.length;
  $("savedCount").textContent = savedRows.length;
  $("savedBadge").hidden = !changes.size;
  $("savedBadge").textContent = changes.size;
  $("pending").setAttribute("aria-pressed", String(!showingSaved));
  $("saved").setAttribute("aria-pressed", String(showingSaved));
}

function goTo(path, mobile = false) {
  active = path;
  render(true);
  if (mobile && matchMedia("(max-width: 760px)").matches) {
    $("detail").scrollIntoView({ block: "start" });
    $("detail").focus({ preventScroll: true });
  }
}
function step(n) {
  if (visible.length < 2) return;
  const index = visible.findIndex(row => row.path === active);
  goTo(visible[(index + n + visible.length) % visible.length].path);
}
function drawList(scroll) {
  const list = $("queueList");
  const offset = list.scrollTop;
  const entries = document.createDocumentFragment();
  $("filterTags").replaceChildren();
  $("filter").hidden = showingSaved;
  $("filter").classList.toggle("filtered", Boolean(newOnly || level));
  if (!showingSaved) {
    for (const key of [level, newOnly ? "newOnly" : null].filter(Boolean)) {
      const chip = button(t(key), "filter-tag", () => {
        if (key === "newOnly") newOnly = false;
        else level = null;
        render();
      }, "close");
      $("filterTags").append(chip);
    }
  }
  for (const row of visible.slice(0, maxRows)) {
    const inDraft = drafts.has(row.path);
    const item = button(null, "entry " + (showingSaved ? "done" : row.level), () => goTo(row.path, true));
    item.setAttribute("aria-current", row.path === active ? "true" : "false");
    const title = tag("bdi", "entry-title", row.key);
    title.title = row.key;
    const sub = tag("span", "entry-type");
    const label = showingSaved ? t(marked.has(row.path) ? "marked" : "saved") : kindLabel(row.kind);
    sub.append(icon(showingSaved ? "done" : row.level), tag("span", "", label));
    if (inDraft) sub.append(tag("span", "mini", t("draft")));
    item.append(title, sub, icon("forward"));
    entries.append(item);
  }
  if (visible.length > maxRows) {
    entries.append(button(t("more"), "plain more", () => { maxRows += 100; drawList(false); }));
  }
  if (!visible.length) entries.append(tag("div", "no-entries", t("none")));
  list.replaceChildren(entries);
  list.scrollTop = offset;
  if (scroll) {
    const selected = list.querySelector('[aria-current="true"]');
    if (!selected) return;
    const outer = list.getBoundingClientRect(), inner = selected.getBoundingClientRect();
    if (inner.top < outer.top) list.scrollTop -= outer.top - inner.top;
    if (inner.bottom > outer.bottom) list.scrollTop += inner.bottom - outer.bottom;
  }
}
function render(scroll = false) {
  pending = report.findings.filter(row => !saved(row.path));
  savedRows = report.findings.filter(row => saved(row.path));
  narrow(); metrics(); drawList(scroll); detail();
}

function emptyPanel() {
  const panel = tag("div", "empty-panel");
  const noSaved = showingSaved && !savedRows.length;
  const noIssues = !showingSaved && !pending.length;
  const heading = noSaved ? "noEdits" : noIssues ? "empty" : "none";
  panel.append(icon(noIssues ? "done" : "search"), tag("h2", "", t(heading)), tag("p", "muted", t(heading + "Text")));
  if (noIssues) panel.append(button(t("export"), "button primary", exportDialog, "download"));
  else panel.append(button(t(showingSaved ? "back" : "clear"), "button", resetFilters));
  return panel;
}
function highlight(value) {
  const box = tag("bdi", "source-string");
  const pattern = /\{\{[^{}]+\}\}|[$%]?\{[\p{L}\d_.:-]+\}/gu;
  let pos = 0;
  for (const match of value.matchAll(pattern)) {
    box.append(value.slice(pos, match.index), tag("mark", "", match[0]));
    pos = match.index + match[0].length;
  }
  box.append(value.slice(pos));
  return box;
}
async function copyPath(row) {
  try {
    await navigator.clipboard.writeText(row.path);
    toast(t("copied"));
  } catch {
    window.prompt(t("copy"), row.path);
  }
}
function sourcePanel(row) {
  const block = tag("div", "block");
  const label = tag("div", "field-label");
  label.append(tag("strong", "", t("source")), tag("bdi", "filename", context.source.label));
  block.append(label);
  if (row.sourcePath && row.path !== row.sourcePath) {
    block.append(tag("p", "tiny muted", t("original") + " · " + displayPath(row.sourcePath)));
  }
  const value = tag("div", "reference");
  if (row.sourceChanged) {
    const before = tag("div", "before");
    before.append(tag("span", "", t("previousValue")), tag("bdi", "", row.previousSource));
    value.append(before);
  }
  if (row.source !== null) value.append(highlight(row.source));
  else value.append(tag("span", "muted", t("noSource")));
  block.append(value);
  return block;
}
function finish(row, message) {
  const index = visible.findIndex(r => r.path === row.path);
  const next = visible[index + 1] ?? visible[index - 1];
  drafts.delete(row.path);
  active = next?.path ?? null;
  render(true);
  toast(t(message));
}
function restore(row) {
  if (changes.delete(row.path)) current.exported = false;
  marked.delete(row.path);
  finish(row, "undone");
}
function detailsHeader(row) {
  const head = tag("div", "detail-head");
  const left = tag("div", "path-box");
  left.append(tag("h2", "path", row.key), iconButton("copy", t("copy"), () => copyPath(row)));
  const nav = tag("div", "nav");
  const prev = iconButton("back", t("previous"), () => step(-1));
  const next = iconButton("forward", t("next"), () => step(1));
  prev.disabled = next.disabled = visible.length < 2;
  const index = visible.findIndex(r => r.path === row.path);
  nav.append(tag("span", "", (index + 1) + " " + t("countWord") + " " + visible.length), prev, next);
  head.append(left, nav);
  return head;
}
function detail() {
  const panel = $("detail");
  const row = byPath.get(active);
  panel.replaceChildren();
  if (!row) { panel.append(emptyPanel()); return; }
  const body = tag("div", "detail-body");
  body.append(sourcePanel(row));
  const translation = tag("div", "block");
  const label = tag("div", "field-label");
  const targetLabel = tag("label");
  targetLabel.htmlFor = "translation";
  targetLabel.append(tag("strong", "", t("target")));
  label.append(targetLabel, tag("bdi", "filename", context.target.label));
  const status = button(t("discardDraft"), "plain draft-indicator", () => {
    drafts.delete(row.path);
    render();
  }, "undo");
  label.append(status);
  const input = tag("textarea");
  input.id = "translation";
  input.dir = "auto";
  input.rows = 3;
  input.placeholder = t("typeText");
  input.spellcheck = true;
  input.value = drafts.get(row.path) ?? currentValue(row);
  input.setAttribute("aria-describedby", "diagnosis");
  const editable = !["extra", "structure"].includes(row.kind) && !row.sourceProblem;
  input.readOnly = !editable;
  if (row.kind === "structure") input.placeholder = t("readOnly");
  translation.append(label, input);
  if (showingSaved && changes.has(row.path) && row.translation !== null) {
    const original = tag("details", "original");
    original.append(tag("summary", "", t("originalTranslation")), tag("bdi", "", row.translation));
    translation.append(original);
  }
  const notes = tag("div", "notes");
  notes.id = "diagnosis"; notes.setAttribute("aria-live", "polite");
  body.append(translation, notes);
  const foot = tag("div", "detail-foot");
  const left = tag("div", "left-actions");
  const right = tag("div", "right-actions");
  const skip = button(t("skip"), "button subtle", () => step(1));
  skip.disabled = visible.length < 2;
  const commit = button(t(showingSaved ? "saveChanges" : "save"), "button primary", () => {
    if (commit.disabled || !editable) return;
    if (input.value === (row.translation ?? "")) { restore(row); return; }
    changes.set(row.path, input.value);
    marked.delete(row.path);
    current.exported = false;
    finish(row, "savedToast");
  });
  commit.id = "save";
  if (!showingSaved) commit.append(icon("right"));
  const acknowledge = button(t("mark"), "button", () => {
    marked.add(row.path);
    finish(row, "reviewed");
  }, "ok");
  acknowledge.title = t("reviewedTip");
  if (showingSaved) left.append(button(t(marked.has(row.path) ? "unmark" : "undo"), "button subtle", () => restore(row), "undo"));
  else if (row.kind === "stale" || row.kind === "extra") left.append(acknowledge);
  else if (editable) {
    const keys = tag("span", "hotkey");
    keys.append(tag("kbd", "", /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl"), tag("kbd", "", "Enter"));
    left.append(keys);
  }
  if (!showingSaved) right.append(skip);
  if (editable) right.append(commit);
  foot.append(left, right);
  panel.append(detailsHeader(row), body, foot);

  function note(level, message) {
    const n = tag("div", "hint " + level);
    n.append(icon(level), tag("span", "", message));
    notes.append(n);
    return n;
  }
  function feedback() {
    notes.replaceChildren();
    status.hidden = !drafts.has(row.path);
    acknowledge.disabled = drafts.has(row.path);
    const changed = drafts.has(row.path);
    commit.disabled = true;
    if (row.kind === "structure") { note("error", t("structureHint")); return; }
    if (row.kind === "extra") { note("extra", t("extraHint")); return; }
    const match = compareMessages(row.source, input.value, report.options.syntax);
    const blank = row.source.trim() && !input.value.trim();
    const problem = match.sourceProblem || match.targetProblem;
    const valid = !problem && !match.missing.length && !match.unexpected.length && !blank;
    commit.disabled = !changed || !valid;
    input.setAttribute("aria-invalid", String(!valid));
    if (problem) {
      note("error", t(match.sourceProblem ? "sourceHint" : "messageHint") + " " + problem);
      return;
    }
    if (blank && !match.missing.length) note(row.kind === "missing" ? "gap" : "error",
      t(row.kind === "missing" ? "missingText" : "emptyHint"));
    if (match.missing.length) {
      const n = note("error", t("missingVar"));
      for (const name of match.missing) {
        const insert = button(name, "var-token", () => {
          input.setRangeText(name, input.selectionStart, input.selectionEnd, "end");
          input.focus();
          input.dispatchEvent(new Event("input"));
        }, "plus");
        n.append(tip(insert, name + " · " + t("insert")));
      }
    }
    if (match.unexpected.length) {
      const n = note("error", t("unexpectedVar"));
      for (const name of match.unexpected) n.append(tag("code", "", name));
    }
    if (row.kind === "stale" && !changed && !showingSaved) note("review", t("staleHint"));
    else if (showingSaved && !changed) note("done", t(marked.has(row.path) ? "reviewedTip" : "savedToast"));
    else if (valid && changed) note("done", t("variableOK"));
  }

  input.addEventListener("input", () => {
    const wasDraft = drafts.has(row.path);
    if (input.value === currentValue(row)) drafts.delete(row.path);
    else drafts.set(row.path, input.value);
    feedback();
    if (drafts.has(row.path) !== wasDraft) drawList(false);
  });
  const point = Math.max(0, input.value.length - (/[.?!]$/.test(input.value) ? 1 : 0));
  input.setSelectionRange(point, point);
  feedback();
}

function buildSlots() {
  selectedFiles.clear();
  $("currentFiles").replaceChildren();
  $("pastFiles").replaceChildren();
  for (const name of ["source", "target", "previousSource", "previousTarget"]) {
    const wrap = tag("label", "file-field");
    const slot = tag("span", "drop");
    const input = tag("input");
    input.type = "file";
    input.multiple = name === "target" || name === "previousTarget";
    input.id = name + "File";
    input.accept = ".json,application/json";
    input.setAttribute("aria-label", t(name));
    const prompt = input.multiple ? "Choose files" : t("select");
    const text = tag("bdi", "", prompt);
    slot.append(icon("upload"), text, input);
    wrap.append(tag("span", "", t(name)), slot);
    function choose(files) {
      $("openError").textContent = "";
      if (!files.length || (!input.multiple && files.length !== 1) || Array.from(files).some(file => file.size > MAX_BYTES)) {
        $("openError").textContent = t(files.length && (input.multiple || files.length === 1) ? "tooLarge" : "drop");
        selectedFiles.delete(name);
        slot.classList.remove("chosen");
        text.textContent = prompt;
        return;
      }
      selectedFiles.set(name, Array.from(files));
      text.textContent = files.length > 1 ? files.length + " files selected" : files[0].name;
      slot.classList.add("chosen");
    }
    input.onchange = () => choose(input.files);
    slot.ondragover = event => { event.preventDefault(); slot.classList.add("drag"); };
    slot.ondragleave = () => slot.classList.remove("drag");
    slot.ondrop = event => {
      event.preventDefault();
      slot.classList.remove("drag");
      choose(event.dataTransfer.files);
    };
    $(name.startsWith("previous") ? "pastFiles" : "currentFiles").append(wrap);
  }
}
function openDialog() {
  buildSlots();
  $("usePrevious").checked = false;
  $("pastFiles").hidden = true;
  $("pairingHelp").hidden = true;
  $("syntax").value = files[0].report.options.syntax;
  $("locale").value = files[0].report.options.pluralLocale ? "auto" : "";
  $("locale").disabled = $("syntax").value === "icu";
  $("openError").textContent = "";
  $("openDialog").showModal();
}
async function compareFiles() {
  const baseline = $("usePrevious").checked;
  const input = Object.fromEntries(selectedFiles);
  if (!input.source || !input.target || (baseline && (!input.previousSource || !input.previousTarget))) {
    $("openError").textContent = t("chooseBoth");
    return;
  }
  if (dirty() && !confirm(t("discard"))) return;
  $("compare").disabled = true;
  try {
    const syntax = $("syntax").value;
    const settings = { syntax, pluralLocale: syntax === "icu" ? null : $("locale").value.trim() || null };
    const previous = baseline ? input.previousTarget : null;
    const targets = input.target;
    const all = [input.source[0], ...targets, ...(baseline ? [input.previousSource[0], ...previous] : [])];
    if (all.reduce((total, file) => total + file.size, 0) > 64 * 1024 * 1024) {
      throw new Error("Open at most 64 MiB per batch. For larger sets, use the CLI.");
    }
    if (new Set(targets.map(file => file.name)).size !== targets.length) {
      throw new Error("Use unique filenames for translations.");
    }
    const refs = linkBaselines(targets.map(file => ({ label: file.name })),
      previous?.map(file => ({ label: file.name, file })));
    async function read(file) {
      return readCatalog(decodeBytes(new Uint8Array(await file.arrayBuffer())), file.name);
    }
    const source = await read(input.source[0]);
    const previousSource = baseline ? await read(input.previousSource[0]) : null;
    const catalogs = [];
    for (const [index, file] of targets.entries()) {
      if (!$("openDialog").open) return;
      catalogs.push({
        source, target: await read(file), previousSource,
        previousTarget: refs[index] ? await read(refs[index].file) : null,
        options: targetOptions(settings, file.name, targets.length)
      });
    }
    if (!$("openDialog").open) return;
    startProject(catalogs);
    $("openDialog").close();
  } catch (error) {
    $("openError").textContent = t("readError") + " " + error.message;
  } finally { $("compare").disabled = false; }
}

function download(name, text, mime = "application/json;charset=utf-8") {
  const blob = new Blob([text], { type: mime });
  const a = tag("a");
  a.download = name;
  a.href = URL.createObjectURL(blob);
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
function outputName() {
  return context.target.label.replace(/\.json$/i, "").replace(/[/\\:*?"<>|\x00-\x1f]/g, "_") || "translation";
}
function withSavedEdits() {
  const patch = createPatch(context, changes);
  const output = changes.size ? applyPatch(context.source, context.target, patch) : context.target.text;
  return { patch, output };
}
function goToDraft(parent) {
  return button(t("goDraft"), "button", () => {
    const path = drafts.keys().next().value;
    parent.close();
    newOnly = false;
    switchTab(saved(path));
    goTo(path, true);
    $("translation")?.focus();
  }, "edit");
}

function patchDialog() {
  const dialog = $("patchDialog");
  const field = $("patchFile");
  const merge = $("merge");
  $("patchName").textContent = t("selectPatch");
  $("patchPair").textContent = context.source.label + " → " + context.target.label;
  $("preview").hidden = true;
  $("patchRows").replaceChildren();
  $("patchError").replaceChildren();
  field.value = "";
  field.setAttribute("aria-label", t("selectPatch"));
  merge.disabled = true;
  merge.onclick = null;
  $("patchDrop").hidden = Boolean(drafts.size);
  if (drafts.size) $("patchError").append(t("draftNote") + " ", goToDraft(dialog));
  dialog.showModal();
}
function previewRows(edits) {
  const panel = $("patchRows");
  panel.replaceChildren();
  let end = 0;
  function show() {
    panel.querySelector(".more")?.remove();
    const start = end;
    end = Math.min(end + 20, edits.length);
    for (const edit of edits.slice(start, end)) {
      const row = tag("div", "proposed");
      row.append(tag("code", "", displayPath(edit.path)), tag("bdi", "", edit.source),
        tag("bdi", "", "− " + (edit.before ?? "∅")), tag("bdi", "", "+ " + edit.after));
      panel.append(row);
    }
    if (end < edits.length) panel.append(button(t("more"), "plain more", show));
  }
  show();
}
async function inspectPatch() {
  const file = $("patchFile").files[0];
  const merge = $("merge");
  merge.disabled = true;
  merge.onclick = null;
  $("preview").hidden = true;
  $("patchError").textContent = "";
  $("patchName").textContent = file?.name ?? t("selectPatch");
  if (!file) return;
  try {
    if (file.size > 32 * 1024 * 1024) throw new Error(t("patchLimit"));
    const bytes = await file.arrayBuffer();
    if (file !== $("patchFile").files[0] || !$("patchDialog").open) return;
    const patch = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    const { output } = withSavedEdits();
    const result = applyPatch(context.source, readCatalog(output, context.target.label), patch);
    const incoming = normalizeOptions(patch.options);
    if (incoming.syntax !== report.options.syntax || incoming.pluralLocale !== report.options.pluralLocale) {
      throw new Error(t("patchOptions"));
    }
    previewRows(patch.edits);
    $("previewCount").textContent = t("patchCount") + " · " + patch.edits.length;
    $("preview").hidden = false;
    merge.disabled = false;
    merge.onclick = () => {
      download(outputName() + ".merged.json", result);
      $("patchDialog").close();
    };
  } catch (error) {
    $("patchError").textContent = t("patchFailure") + " " + error.message;
  }
}

function downloadChoice(key) {
  try {
    const stem = outputName();
    const { patch, output } = withSavedEdits();
    if (key === "patch") download(stem + ".ltpatch.json", JSON.stringify(patch, null, 2) + "\n");
    if (key === "full") download(stem + ".reviewed.json", output);
    if (key === "report") {
      const current = review({ ...context, target: readCatalog(output, context.target.label) });
      download(stem + ".findings.json", JSON.stringify({ format: "localetrail/report-1", reports: [current] }, null, 2) + "\n");
    } else current.exported = true;
    $("exportDialog").close();
  } catch (error) { $("downloadError").textContent = error.message; }
}
function exportDialog() {
  $("exportTip").textContent = t(drafts.size ? "draftNote" : changes.size ? "exportTip" : "exportEmpty");
  $("downloads").replaceChildren();
  $("downloadError").textContent = "";
  if (drafts.size) $("downloads").append(goToDraft($("exportDialog")));
  for (const [key, symbol] of [["patch", "branch"], ["full", "braces"], ["report", "file"]]) {
    const choice = button(null, "choice", () => downloadChoice(key), symbol);
    choice.id = "download-" + key;
    choice.disabled = (key === "patch" && !changes.size) || Boolean(drafts.size);
    const copy = tag("span", "choice-copy");
    copy.append(tag("strong", "", t(key)), tag("small", "", t(key + "Hint")));
    choice.append(copy, icon("download"));
    $("downloads").append(choice);
  }
  $("exportDialog").showModal();
}
function filterDialog() {
  $("levels").replaceChildren();
  for (const value of ["all", ...LEVELS]) {
    const item = tag("label", "option");
    const input = tag("input");
    input.type = "radio";
    input.value = value;
    input.name = "level";
    input.checked = (level || "all") === value;
    item.append(input, tag("span", "", t(value)));
    $("levels").append(item);
  }
  $("newWrap").hidden = !report.baseline;
  $("newOnly").checked = newOnly;
  $("filterDialog").showModal();
}

document.querySelectorAll("[data-icon]").forEach(node => node.replaceWith(icon(node.dataset.icon)));
document.querySelectorAll("[data-close]").forEach(node => { node.onclick = () => node.closest("dialog").close(); });
$("help").onclick = $("guide").onclick = () => $("helpDialog").showModal();
$("pending").onclick = () => switchTab(false);
$("saved").onclick = () => switchTab(true);
$("open").onclick = $("openProject").onclick = openDialog;
$("showProject").onclick = $("freshOnly").onchange = releaseView;
$("showEditor").onclick = () => {
  if (!$("editorView").hidden) return;
  chooseLocale(current ? files.indexOf(current) : 0);
};
$("exportSummary").onclick = () => {
  const summary = projectMarkdown(pendingReports(), 100);
  const local = files.some(state => state.changes.size || state.marked.size || state.drafts.size);
  const note = local ? "\nThis review reflects in-tab saves and review marks. Drafts are excluded.\n" : "";
  download("localetrail-summary.md", summary + note, "text/markdown;charset=utf-8");
};
$("reviewPatch").onclick = patchDialog;
$("patchFile").onchange = inspectPatch;
$("export").onclick = exportDialog;
$("usePrevious").onchange = () => { $("pastFiles").hidden = $("pairingHelp").hidden = !$("usePrevious").checked; };
$("syntax").onchange = () => { $("locale").disabled = $("syntax").value === "icu"; };
$("compare").onclick = compareFiles;
$("filter").onclick = filterDialog;
$("clear").onclick = () => { $("filterDialog").close(); resetFilters(); };
$("apply").onclick = () => {
  const value = $("levels").querySelector("input:checked").value;
  level = value === "all" ? null : value;
  newOnly = $("newOnly").checked;
  $("filterDialog").close();
  active = null;
  maxRows = 100;
  render(true);
};
$("query").oninput = () => { maxRows = 100; active = null; $("queueList").scrollTop = 0; render(); };

document.addEventListener("keydown", event => {
  if (document.querySelector("dialog[open]") || event.isComposing) return;
  if (event.key === "/" && !event.target.matches("input,textarea,select") && !event.metaKey && !event.ctrlKey) {
    event.preventDefault();
    const search = $($("projectView").hidden ? "query" : "fileSearch");
    search.focus(); search.select();
  }
  if (!$("projectView").hidden) return;
  if (event.altKey && ["ArrowRight", "ArrowLeft"].includes(event.key)) {
    event.preventDefault();
    step(event.key === "ArrowRight" ? 1 : -1);
  }
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && $("save")) {
    event.preventDefault(); $("save").click();
  }
});
window.addEventListener("beforeunload", event => {
  if (dirty()) { event.preventDefault(); event.returnValue = true; }
});
window.addEventListener("dragover", event => event.preventDefault());
window.addEventListener("drop", event => event.preventDefault());

translate();
const commonSource = unpack(payload.source), commonPrevious = unpack(payload.previousSource);
startProject([payload, ...payload.others].map(item => ({
  source: commonSource, target: unpack(item.target),
  previousSource: commonPrevious, previousTarget: unpack(item.previousTarget),
  options: item.options
})), payload.demo, payload.newOnly);
