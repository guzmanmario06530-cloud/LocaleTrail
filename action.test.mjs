import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, mkdtempSync, existsSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const action = join(root, "action", "index.mjs");
function simulate(t, inputs, workspace = root) {
  const temp = mkdtempSync(join(tmpdir(), "localetrail-action-"));
  const summary = join(temp, "summary.md"), outputs = join(temp, "outputs.txt");
  t.after(() => {
    for (const path of [summary, outputs]) if (existsSync(path)) unlinkSync(path);
    rmdirSync(temp);
  });
  const result = spawnSync(process.execPath, [action], { encoding: "utf8", windowsHide: true, env: {
    ...process.env, GITHUB_WORKSPACE: workspace, GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: outputs,
    INPUT_SOURCE: "examples/current/en.json", INPUT_TARGET: "examples/current/en-GB.json",
    INPUT_BASE: "", INPUT_NEW_ONLY: "false", INPUT_FAIL_ON: "error", INPUT_SYNTAX: "braces",
    INPUT_PLURAL_LOCALE: "", ...inputs
  }});
  assert.ifError(result.error);
  return {
    result, output: readFileSync(outputs, "utf8").trim(),
    summary: existsSync(summary) ? readFileSync(summary, "utf8") : null
  };
}
test("a failing action writes a review summary and a fail output", t => {
  const { result, output, summary } = simulate(t, {});
  assert.equal(result.status, 1, result.stderr);
  assert.equal(output, "result=fail");
  assert.match(summary, /shifts.reminder/);
  assert.doesNotMatch(summary, /Your shift,/);
});
test("nonblocking review still publishes its summary locally", t => {
  const { result, output, summary } = simulate(t, { INPUT_FAIL_ON: "never" });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(output, "result=pass");
  assert.match(summary, /2 errors/);
});
test("the directory action produces one concise release table for all targets", t => {
  const { result, output, summary } = simulate(t, { INPUT_TARGET: "examples/current" });
  assert.equal(result.status, 1, result.stderr);
  assert.equal(output, "result=fail");
  assert.match(summary, /5 locales/);
  assert.match(summary, /120\/125 present/);
  assert.match(summary, /Shared findings/);
  assert.match(summary, /en-IE.json/);
  assert.equal(summary.match(/### LocaleTrail/g).length, 1);
  assert.doesNotMatch(summary, /Your shift,/);
});
test("a configuration mistake fails without posting an incomplete report", t => {
  const { result, output, summary } = simulate(t, { INPUT_NEW_ONLY: "true" });
  assert.equal(result.status, 2);
  assert.equal(output, "result=invalid");
  assert.equal(summary, null);
});
test("paths are resolved against the checkout and must stay inside", t => {
  const { result, output } = simulate(t, {
    INPUT_SOURCE: "../../package.json", INPUT_TARGET: "en-GB.json"
  }, join(root, "examples", "current"));
  assert.equal(output, "result=invalid");
  assert.match(result.stderr, /inside the checked-out workspace/);
});
