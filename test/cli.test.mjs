import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, mkdirSync, symlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createPatch, readCatalog } from "../lib/index.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const cli = join(root, "bin", "localetrail.mjs");
const current = ["check", "examples/current/en.json", "examples/current/en-GB.json"];
const before = ["--before-source", "examples/before/en.json", "--before-target", "examples/before/en-GB.json"];
function run(args, cwd = root) {
  const result = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", cwd, windowsHide: true });
  assert.ifError(result.error);
  return { code: result.status, out: result.stdout, err: result.stderr };
}
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "localetrail-test-"));
  t.after(() => {
    if (dirname(resolve(dir)) !== resolve(tmpdir()) || !dir.startsWith(join(tmpdir(), "localetrail-test-"))) {
      throw new Error("Unexpected test directory.");
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  return dir;
}

test("CLI exposes help, package version and exit code description", () => {
  const result = run(["--help"]);
  assert.equal(result.code, 0);
  assert.match(result.out, /Exit codes/);
  const pkg = JSON.parse(readFileSync(join(root, "package.json")));
  assert.equal(run(["--version"]).out.trim(), pkg.version);
});
test("default report can fail with a useful diagnostic and no stack trace", () => {
  const r = run(current);
  assert.equal(r.code, 1);
  assert.match(r.out, /missing \{time\}/);
  assert.match(r.out, /22\/25 present/);
  assert.equal(r.err, "");
});
test("explicit prior files, new-only gate and JSON agree with the demo", () => {
  const r = run([...current, ...before, "--new-only", "--format", "json", "--fail-on", "never"]);
  assert.equal(r.code, 0, r.err);
  const [report] = JSON.parse(r.out).reports;
  assert.equal(report.suppressed, 1);
  assert.deepEqual(report.counts, { error: 2, review: 2, gap: 1, extra: 1 });
  assert.equal(report.findings[0].path, "/shifts/reminder");
});
test("a passing check and multi-target output", () => {
  const r = run(["check", current[1], current[1], current[1], "--format", "json", "--fail-on", "any"]);
  assert.equal(r.code, 0, r.err);
  assert.equal(JSON.parse(r.out).reports.length, 2);
});
test("Markdown can be truncated without hiding gate failures", () => {
  const result = run([...current, "--format", "markdown", "--limit", "1"]);
  assert.equal(result.code, 1);
  assert.match(result.out, /### LocaleTrail/);
  assert.match(result.out, /4 more/);
  assert.doesNotMatch(result.out, /Your shift,/);
});
test("Markdown protects table delimiters and labels without emitting translation strings", t => {
  const dir = fixture(t);
  writeFileSync(join(dir, "en.json"), JSON.stringify({ "a|@name</code>\n[]": "secret string" }));
  writeFileSync(join(dir, "en-GB.json"), "{}");
  const result = run(["check", "en.json", "en-GB.json", "--format", "markdown"], dir);
  assert.equal(result.code, 0);
  assert.match(result.out, /&#124;&#64;name&lt;\/code&gt;/);
  assert.doesNotMatch(result.out, /secret string/);
});
test("self-contained HTML encodes source before interpolation and can be reloaded", t => {
  const dir = fixture(t);
  const tricky = { title: "</script><p>$& @@STYLE@@\u2028", path: "a" };
  writeFileSync(join(dir, "src.json"), JSON.stringify(tricky));
  writeFileSync(join(dir, "tr.json"), "{}");
  const result = run(["check", "src.json", "tr.json", "--format", "html"], dir);
  assert.equal(result.code, 0, result.err);
  assert.doesNotMatch(result.out, /<\/script><p>/);
  assert.match(result.out, /connect-src 'none'/);
  assert.match(result.out, /data:font\/woff2;base64,/);
  assert.match(result.out, /MIT License/);
  assert.match(result.out, /SIL OPEN FONT LICENSE/);
  const data = result.out.match(/id="payload">([^\n]+?)<\/script>/)[1];
  assert.deepEqual(JSON.parse(JSON.parse(data).source.text), tricky);
  assert.doesNotMatch(result.out, /<script src=/);
});
test("Git comparison works from a subdirectory, hides old failures, and detects a new one", t => {
  const dir = fixture(t);
  const git = (...args) => execFileSync("git", args, { cwd: dir, windowsHide: true, stdio: "pipe" });
  git("init", "--quiet");
  const sub = join(dir, "test files");
  mkdirSync(sub);
  const src = join(sub, "en.json"), target = join(sub, "ja.json");
  writeFileSync(src, '{"old":"{n}","changed":"old"}');
  writeFileSync(target, '{"old":"still broken","changed":"はい"}');
  git("add", "--", "test files");
  git("-c", "user.name=Local test fixture", "-c", "user.email=fixture@example.invalid",
    "-c", "commit.gpgsign=false", "commit", "-qm", "Base for comparison test");
  writeFileSync(src, '{"old":"{n}","changed":"new"}');
  const args = ["check", "en.json", "ja.json", "--base", "HEAD", "--new-only"];
  const first = run(args, sub);
  assert.equal(first.code, 0, first.err);
  assert.match(first.out, /Source changed/);
  assert.doesNotMatch(first.out, /Variable mismatch/);
  assert.equal(run([...args, "--fail-on", "review"], sub).code, 1);
  writeFileSync(src, '{"old":"{n}","changed":"new {extra}"}');
  assert.equal(run(args, sub).code, 1);
  assert.equal(run([...args, "--base", "not-a-ref"], sub).code, 2);
});
test("Git comparison resolves alternate checkout paths and rejects files outside the checkout", t => {
  const dir = fixture(t);
  const repo = join(dir, "full checkout name");
  const alias = join(dir, "alias");
  mkdirSync(repo);
  const git = (...args) => execFileSync("git", args, { cwd: repo, windowsHide: true, stdio: "pipe" });
  git("init", "--quiet");
  writeFileSync(join(repo, "en.json"), '{"label":"First"}');
  writeFileSync(join(repo, "fr.json"), '{"label":"Original"}');
  git("add", "--", "en.json", "fr.json");
  git("-c", "user.name=Local test fixture", "-c", "user.email=fixture@example.invalid",
    "-c", "commit.gpgsign=false", "commit", "-qm", "Base for alternate path test");
  symlinkSync(repo, alias, process.platform === "win32" ? "junction" : "dir");
  writeFileSync(join(repo, "en.json"), '{"label":"Second"}');
  const check = target => run(["check", "en.json", target, "--base", "HEAD", "--new-only"], repo);
  const result = check(join(alias, "fr.json"));
  assert.equal(result.code, 0, result.err);
  assert.match(result.out, /Source changed/);
  const outside = join(dir, "outside.json");
  writeFileSync(outside, "{}");
  const rejected = check(outside);
  assert.equal(rejected.code, 2);
  assert.match(rejected.err, /outside this Git checkout/);
});
test("refuse overlapping writes even for an input file", t => {
  const dir = fixture(t);
  writeFileSync(join(dir, "a.json"), "{}");
  const r = run(["check", "a.json", "a.json", "-o", "a.json"], dir);
  assert.equal(r.code, 2);
  assert.match(r.err, /EEXIST/);
  assert.equal(readFileSync(join(dir, "a.json"), "utf8"), "{}");
});
test("apply is atomic on conflict, writes a new file, and leaves inputs alone", t => {
  const dir = fixture(t);
  const source = '{"count":"{n} items"}', target = '{"count":"items"}';
  const p = createPatch({ source: readCatalog(source), target: readCatalog(target) }, new Map([["/count", "{n} items added"]]));
  writeFileSync(join(dir, "a.json"), source);
  writeFileSync(join(dir, "b.json"), target);
  writeFileSync(join(dir, "edit.json"), JSON.stringify(p));
  const args = ["apply", "a.json", "b.json", "edit.json", "--output", "new.json"];
  const r = run(args, dir);
  assert.equal(r.code, 0, r.err);
  assert.equal(readFileSync(join(dir, "new.json"), "utf8"), '{"count":"{n} items added"}');
  assert.equal(readFileSync(join(dir, "b.json"), "utf8"), target);
  writeFileSync(join(dir, "b.json"), "{}");
  const next = run([...args.slice(0, -1), "conflict.json"], dir);
  assert.equal(next.code, 2);
  assert.match(next.err, /Translation changed/);
  assert.equal(existsSync(join(dir, "conflict.json")), false);
});
for (const flags of [
  ["--unknown"], ["--fail-on", "typo"], ["--syntax", "typo"], ["--format", "typo"],
  ["--before-source", "only"], ["--base", "HEAD", ...before], ["--new-only"],
  ["--limit", "-1"], [current[2], "--format", "html"], ["--plural-locale", "pl", "--syntax", "icu"]
]) test("exit 2 for invalid flags " + flags.join(" "), () => {
  const r = run([...current, ...flags]);
  assert.equal(r.code, 2);
  assert.equal(r.out, "");
  assert.match(r.err, /^LocaleTrail: /);
});
const batch = ["check", "examples/current/en.json", "examples/current",
  "--before-source", "examples/before/en.json", "--before-target", "examples/before"];
test("directory review uses the correct previous file and gates the entire batch", () => {
  const full = run([...batch, "--format", "json"]);
  assert.equal(full.code, 1, full.err);
  const { summary, reports } = JSON.parse(full.out);
  assert.equal(reports.length, 5);
  assert.equal(summary.total, 125);
  assert.equal(summary.covered, 120);
  assert.equal(summary.shared.length, 6);
  assert.equal(summary.withErrors, 2);
  assert.deepEqual(summary.counts, { error: 4, review: 5, gap: 4, extra: 2 });
  const fresh = run([...batch, "--new-only", "--format", "summary", "--limit", "1", "--fail-on", "never"]);
  assert.equal(fresh.code, 0, fresh.err);
  assert.match(fresh.out, /120\/125 present \(96%\)/);
  assert.match(fresh.out, /2 existing hidden/);
  assert.match(fresh.out, /Showing 1 of 5 shared findings/);
  assert.doesNotMatch(fresh.out, /Your shift,/);
});
test("folder scan skips the source, hidden files, nested files and generated downloads", t => {
  const dir = fixture(t);
  mkdirSync(join(dir, "nested"));
  writeFileSync(join(dir, "en.json"), '{"count_one":"one","count_other":"many"}');
  for (const name of ["bad.ltpatch.json", "bad.findings.json", "bad.reviewed.json", "bad.merged.json",
    "note.txt", ".metadata.json", "nested/bad.json"]) writeFileSync(join(dir, name), "invalid");
  const check = () => run(["check", "en.json", ".", "--format", "json", "--plural-locale", "auto"], dir);
  assert.match(check().err, /No target/);
  writeFileSync(join(dir, "ja.json"), "{}");
  writeFileSync(join(dir, "pl.JSON"), "{}");
  const r = check();
  assert.equal(r.code, 0, r.err);
  const json = JSON.parse(r.out);
  assert.deepEqual(json.reports.map(item => [item.target, item.total]), [["ja.json", 1], ["pl.JSON", 4]]);
  assert.equal(json.summary.total, 5);
  writeFileSync(join(dir, "custom.json"), "{}");
  assert.match(check().err, /Cannot infer/);
});
test("incomplete baselines cannot produce a partial HTML report", t => {
  const dir = fixture(t);
  const result = run(["check", current[1], "examples/current", "--before-source", before[1],
    "--before-target", dir, "--format", "html", "-o", join(dir, "output.html")]);
  assert.equal(result.code, 2);
  assert.equal(result.out, "");
  assert.equal(existsSync(join(dir, "output.html")), false);
  assert.equal(run([...current, "examples/current/en-CA.json", ...before]).code, 2);
  assert.equal(run(["check", current[1], "examples/current", "--plural-locale", "pl"]).code, 2);
});
test("combined CLI HTML carries a new-only flag and a shared source", () => {
  const result = run([...batch, "--new-only", "--format", "html"]);
  assert.equal(result.code, 1, result.err);
  const payload = JSON.parse(result.out.match(/id="payload">([^\n]+?)<\/script>/)[1]);
  assert.equal(payload.others.length, 4);
  assert.equal(payload.newOnly, true);
  assert.ok(payload.others.every(item => item.previousTarget.label === item.target.label));
  assert.equal(payload.source.label, "en.json");
});
