import { test } from "node:test";
import assert from "node:assert/strict";
import { review, shouldFail, readCatalog, createPatch, applyPatch } from "../lib/index.mjs";
import { formatReports } from "../lib/format.mjs";
import { selectFindings } from "../lib/project.mjs";

const c = v => readCatalog(JSON.stringify(v));
function analyze(next, now, earlier, old, options) {
  return review({
    source: c(next), target: c(now), previousSource: earlier && c(earlier), previousTarget: old && c(old), options
  });
}
test("a stale finding requires a changed source AND unchanged existing translation", () => {
  const r = analyze({ a: "new", b: "new", c: "new", d: "new" },
    { a: "Former", b: "Updated", c: "Present", d: "Same" },
    { a: "old", b: "old", d: "new" }, { a: "Former", b: "former", d: "Same" });
  assert.equal(r.findings.length, 1);
  assert.equal(r.findings[0].kind, "stale");
  assert.equal(r.findings[0].previousSource, "old");
  assert.equal(r.findings[0].path, "/a");
  assert.equal(r.covered, 4);
  assert.equal(r.findings[0].isNew, true);
});
test("a variable mismatch takes precedence over a stale notice", () => {
  const r = analyze({ a: "new {time}" }, { a: "Hello" }, { a: "old" }, { a: "Hello" });
  assert.equal(r.findings.length, 1);
  assert.equal(r.findings[0].kind, "variables");
  assert.ok(r.findings[0].sourceChanged);
});
test("a changed variable mismatch is a regression, not old debt", () => {
  const r = analyze({ a: "{new}", b: "{same}" }, { a: "", b: "problem" },
    { a: "{old}", b: "{same}" }, { a: "problem", b: "other text" });
  assert.equal(selectFindings(r, true).suppressed, 1);
  assert.equal(selectFindings(r, true).findings[0].kind, "empty");
  assert.ok(analyze({ a: "{new}" }, { a: "x" }, { a: "{old}" }, { a: "x" }).findings[0].isNew);
});
test("a new missing key and an old missing key can coexist", () => {
  const r = analyze({ a: "old", b: "new" }, {}, { a: "old" }, {});
  assert.equal(r.counts.gap, 2);
  assert.deepEqual(selectFindings(r, true).findings.map(row => row.path), ["/b"]);
  assert.equal(selectFindings(r, true).total, 2);
});
test("presence excludes blanks where the source has text, and excludes extras", () => {
  const r = analyze({ a: "A", b: "B", c: "{count}", d: "" }, { a: "  ", c: "C", d: "", e: "E" });
  assert.equal(r.covered, 2);
  assert.equal(r.total, 4);
  assert.deepEqual(r.counts, { error: 2, review: 0, gap: 1, extra: 1 });
});
test("an object versus a string reports a structural conflict", () => {
  const r = analyze({ a: "A", c: { b: "b" } }, { a: { x: "X" }, c: "C" });
  assert.deepEqual(r.findings.filter(row => row.kind === "structure").map(row => row.path), ["/a", "/c/b"]);
});
test("invalid source syntax is visible even when the translation is missing", () => {
  const r = analyze({ count: "{n, select, unknown {}}"}, {}, null, null, { syntax: "icu" });
  assert.equal(r.findings[0].kind, "syntax");
  assert.match(r.findings[0].sourceProblem, /other/);
});
test("a pair of empty catalogs is well-defined and has no percentages to invent", () => {
  const r = analyze({}, {});
  assert.equal(r.total, 0);
  assert.match(formatReports([selectFindings(r, false)], "text"), /0\/0 present \(n\/a\)/);
});
test("both previous catalogs are required", () => {
  assert.throws(() => analyze({}, {}, {}, null), /both previous/);
});
test("the fail policy can distinguish an error, a review and missing work", () => {
  const gaps = analyze({ text: "T" }, {}).findings;
  const stale = analyze({ k: "new" }, { k: "a" }, { k: "old" }, { k: "a" }).findings;
  const errors = analyze({ a: "A" }, { a: "" }).findings;
  assert.ok(!shouldFail(gaps));
  assert.ok(!shouldFail(gaps, "review"));
  assert.ok(shouldFail(gaps, "any"));
  assert.ok(shouldFail(stale, "review"));
  assert.ok(shouldFail(errors, "error"));
  assert.ok(!shouldFail(errors, "never"));
  assert.throws(() => shouldFail([], "other"), /policy/);
});
test("i18next projects may opt into Polish cardinal forms based on _other", () => {
  const source = { msg_one: "{{count}} letter", msg_other: "{{count}} letters" };
  const target = { ...source, msg_few: "{{count}} letters" };
  const r = analyze(source, target, null, null, { pluralLocale: "pl" });
  assert.equal(r.total, 4);
  assert.equal(r.findings[0].path, "/msg_many");
  assert.equal(r.findings[0].sourcePath, "/msg_other");
  assert.equal(analyze(source, target).counts.extra, 1);
});
test("single-form languages do not require English _one, unrelated suffixes survive", () => {
  const source = { box_one: "one", box_other: "n", useful_other: "other", ordinary_one: "one" };
  const target = { box_other: "箱", useful_other: "other", ordinary_one: "one" };
  const r = analyze(source, target, null, null, { pluralLocale: "ja" });
  assert.equal(r.total, 3);
  assert.deepEqual(r.findings, []);
});
test("explicit zero forms and target-only categories have a reference", () => {
  const r = analyze({ a_one: "{n}", a_other: "{n}" }, { a_zero: "{n}", a_one: "{n}", a_other: "{n}" },
    null, null, { pluralLocale: "en" });
  assert.equal(r.counts.extra, 0);
  assert.equal(r.covered, 3);
});
test("ordinal rules are independent of cardinal rules", () => {
  const r = analyze({ x_ordinal_one: "1st", x_ordinal_other: "4th" }, {}, null, null, { pluralLocale: "en" });
  assert.equal(r.total, 4);
});
test("invalid or incompatible modes are rejected", () => {
  assert.throws(() => analyze({}, {}, null, null, { syntax: "icu", pluralLocale: "de" }), /only in braces/);
  assert.throws(() => analyze({}, {}, null, null, { pluralLocale: "zz" }), /Unknown plural/);
});
const pair = {
  source: c({ x: "{item}", section: { label: "Label" } }),
  target: c({ x: "wrong", keep: "Unrelated" })
};
const changes = new Map([["/x", "{item}!"], ["/section/label", "Label text"]]);
test("export, JSON serialization and import preserve a checked two-key edit", () => {
  const patch = createPatch(pair, changes);
  const output = applyPatch(pair.source, pair.target, JSON.parse(JSON.stringify(patch)));
  assert.deepEqual(JSON.parse(output), { x: "{item}!", keep: "Unrelated", section: { label: "Label text" } });
  assert.equal(patch.edits[1].before, null);
});
test("an unrelated concurrent edit is retained", () => {
  const next = c({ x: "wrong", keep: "Edited elsewhere" });
  const result = applyPatch(pair.source, next, createPatch(pair, changes));
  assert.equal(JSON.parse(result).keep, "Edited elsewhere");
});
test("no partial application if another translator changed the last edited key", () => {
  const updated = c({ x: "wrong", section: { label: "Title" } });
  assert.throws(() => applyPatch(pair.source, updated, createPatch(pair, changes)), /Translation changed/);
  assert.equal(updated.values.get("/x"), "wrong");
});
test("source changes, repeated edits, dangling paths and invalid text fail closed", () => {
  const patch = createPatch(pair, changes);
  const apply = obj => applyPatch(pair.source, pair.target, obj);
  assert.throws(() => applyPatch(c({ x: "changed" }), pair.target, patch), /Source changed/);
  assert.throws(() => apply({ ...patch, edits: [...patch.edits, patch.edits[0]] }), /Repeated/);
  for (const edit of [{ path: "/unrelated" }, { after: " " }, { after: "{bogus}" }, { after: "{item} {bad}" }, { sourcePath: "/bad" }, { after: 12 }]) {
    assert.throws(() => apply({ ...patch, edits: [{ ...patch.edits[0], ...edit }] }));
  }
  assert.throws(() => apply({ ...patch, format: "later" }), /v1/);
  assert.throws(() => apply({ ...patch, edits: [] }), /non-empty/);
});
test("patch construction rejects invalid edits before writing a file", () => {
  assert.throws(() => createPatch(pair, new Map([["/keep", "x"]])), /Cannot edit/);
  assert.throws(() => createPatch(pair, new Map([["/x", "lost argument"]])), /Missing/);
  assert.equal(createPatch(pair, new Map([["/x", "wrong"]])).edits.length, 0);
});
test("an extra plural form can be added and guards its actual source reference", () => {
  const ctx = { source: c({ n_one: "one", n_other: "{{count}}" }), target: c({}), options: { pluralLocale: "pl" } };
  const patch = createPatch(ctx, new Map([["/n_many", "{{count}} letters"]]));
  assert.equal(patch.edits[0].sourcePath, "/n_other");
  assert.equal(JSON.parse(applyPatch(ctx.source, ctx.target, patch)).n_many, "{{count}} letters");
});
