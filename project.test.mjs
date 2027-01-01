import test from "node:test";
import assert from "node:assert/strict";
import { readCatalog, review, projectSummary, selectFindings, targetOptions, linkBaselines } from "../lib/index.mjs";
import { coverage } from "../lib/project.mjs";
import { projectMarkdown, formatReports } from "../lib/format.mjs";
import { renderPage } from "../lib/html.mjs";

const catalog = (data, name = "source.json") => readCatalog(JSON.stringify(data), name);
const pair = (source, values, name) => review({ source, target: catalog(values, name) });
const file = label => ({ label });
test("missing and broken placeholders on the same path remain distinct groups", () => {
  const source = catalog({ a: "{time}", b: "Place", "a.b": "Name" });
  const result = projectSummary([
    pair(source, { a: "When" }, "b.json"),
    pair(source, { a: "Time" }, "a.json"),
    pair(source, {}, "c.json"),
    pair(source, {}, "d.json")
  ]);
  assert.equal(result.total, 12);
  assert.equal(result.covered, 2);
  assert.deepEqual(result.counts, { error: 2, review: 0, gap: 10, extra: 0 });
  assert.equal(result.withErrors, 2);
  assert.equal(result.files[0].target, "a.json");
  assert.equal(result.files[0].index, 1);
  assert.deepEqual(result.shared.map(g => [g.kind, g.path, g.indices]), [
    ["variables", "/a", [0, 1]], ["missing", "/a.b", [0, 1, 2, 3]],
    ["missing", "/b", [0, 1, 2, 3]], ["missing", "/a", [2, 3]]
  ]);
});
test("new-only summaries preserve absolute coverage and exclude resolved history", () => {
  const source = catalog({ old: "Old", fresh: "New" });
  const previousSource = catalog({ old: "Old" });
  const reports = ["fr", "it"].map(lang => review({
    source, target: catalog({}, lang + ".json"), previousSource, previousTarget: catalog({})
  }));
  const filtered = reports.map(result => selectFindings(result, true));
  const result = projectSummary(filtered);
  assert.equal(result.suppressed, 2);
  assert.equal(result.total, 4);
  assert.equal(result.counts.gap, 2);
  assert.equal(result.shared[0].path, "/fresh");
  assert.equal(reports[0].findings.length, 2);
  assert.deepEqual(JSON.parse(formatReports(filtered, "json")).summary, result);
  assert.equal("summary" in JSON.parse(formatReports([reports[0]], "json")), false);
});
test("coverage cannot round a partial catalog to zero or complete", () => {
  for (const [a, b, text] of [[0, 0, "—"], [0, 4, "0%"], [1, 3, "33.3%"], [1, 5000, "<0.1%"],
    [9999, 10000, ">99.9%"], [12, 12, "100%"], [1, 1000, "0.1%"]]) assert.equal(coverage(a, b), text);
});
test("auto plural rules canonicalize locale filenames per target", () => {
  const auto = { pluralLocale: "auto" };
  assert.deepEqual(targetOptions(auto, "pt_br.JSON", 2), { pluralLocale: "pt-BR", syntax: "braces" });
  assert.equal(targetOptions(auto, "pl.json", 2).pluralLocale, "pl");
  assert.equal(auto.pluralLocale, "auto");
  assert.throws(() => targetOptions(auto, "translation.json"), /Cannot infer/);
  assert.throws(() => targetOptions(auto, "en.prod.json"), /Cannot infer/);
  assert.throws(() => targetOptions({ pluralLocale: "pl" }, "pl.json", 2), /multiple targets/);
  assert.throws(() => targetOptions({ ...auto, syntax: "icu" }, "en.json"), /braces/);
  assert.equal(targetOptions({}, "custom.json", 2).pluralLocale, null);
});
test("matching baselines respects name, order, a single rename and absent history", () => {
  const files = [file("en-GB.json"), file("en-NZ.json")];
  const old = files.map(f => ({ ...f, version: 1 }));
  assert.deepEqual(linkBaselines(files, [...old].reverse()), old);
  assert.deepEqual(linkBaselines(files), [null, null]);
  assert.deepEqual(linkBaselines([file("new")], [file("old")]), [file("old")]);
  assert.throws(() => linkBaselines(files, [old[0]]), /same set/);
  assert.throws(() => linkBaselines(files, [old[0], old[0]]), /Duplicate/);
  assert.throws(() => linkBaselines(files, [old[0], file("it.json")]), /en-NZ/);
});
test("the summary escapes file and key names and never includes user text", () => {
  const source = catalog({ "a|@example": "Hidden text {name}", z: "Private" }, "a</code>.json");
  const reports = Array.from({ length: 8 }, (_, i) => pair(source, {}, i + "<b>.json"));
  const md = projectMarkdown(reports, 1);
  assert.doesNotMatch(md, /Hidden text|Private|@example|<b>|a<\/code>/);
  assert.match(md, /&#124;&#64;example/);
  assert.match(md, /&lt;b&gt;/);
  assert.match(md, /and 2 more/);
  assert.match(md, /Showing 1 of 2 shared findings/);
  assert.equal(formatReports(reports, "summary", 1), md);
});
test("combined HTML embeds one common source, rejects mismatches and escapes every target", () => {
  const source = catalog({ important: "Just once" });
  const target = catalog({}, "fr.json");
  const second = catalog({ "</script>": "</script>" }, "es.json");
  assert.throws(() => renderPage([]), /No targets/);
  assert.throws(() => renderPage([{ source, target }, { source: target, target: second }]), /share/);
  const html = renderPage([{ source, target }, { source, target: second }]);
  assert.equal(html.split("Just once").length, 2);
  const data = JSON.parse(html.match(/id="payload">([^\n]+?)<\/script>/)[1]);
  assert.equal(data.others.length, 1);
  assert.equal(data.others[0].target.text, second.text);
});
