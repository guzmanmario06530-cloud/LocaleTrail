import { appendFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { oneLine } from "../lib/format.mjs";

const input = key => (process.env["INPUT_" + key] ?? "").trim();
function localPath(root, file) {
  if (!file) throw new Error("Specify source and target.");
  const path = realpathSync(resolve(root, file));
  const rel = relative(root, path);
  if (!rel || isAbsolute(rel) || rel === ".." || rel.startsWith(".." + sep)) {
    throw new Error("Source and target must be inside the checked-out workspace.");
  }
  return rel;
}

function run() {
  const root = realpathSync(process.env.GITHUB_WORKSPACE || process.cwd());
  const source = localPath(root, input("SOURCE")), target = localPath(root, input("TARGET"));
  const cli = fileURLToPath(new URL("../bin/localetrail.mjs", import.meta.url));
  const format = statSync(resolve(root, target)).isDirectory() ? "summary" : "markdown";
  const args = [cli, "check", "--format=" + format, "--limit=50"];
  for (const [option, key] of [["base", "BASE"], ["fail-on", "FAIL_ON"], ["syntax", "SYNTAX"], ["plural-locale", "PLURAL_LOCALE"]]) {
    if (input(key)) args.push("--" + option + "=" + input(key));
  }
  const onlyNew = input("NEW_ONLY").toLowerCase() || "false";
  if (!["true", "false"].includes(onlyNew)) throw new Error("new_only must be true or false.");
  if (onlyNew === "true") args.push("--new-only");
  args.push("--", source, target);
  const check = spawnSync(process.execPath, args, {
    cwd: root, encoding: "utf8", windowsHide: true, maxBuffer: 8 * 1024 * 1024
  });
  if (check.error) throw check.error;
  if (![0, 1].includes(check.status) || !check.stdout) throw new Error(check.stderr.trim() || "No report produced.");
  let summary = check.stdout;
  if (Buffer.byteLength(summary) > 900000) {
    summary = summary.split("\n").slice(0, 4).join("\n") + "\nThe table is too large for the job summary. Review locally.\n";
  }
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  console.log("LocaleTrail · " + summary.split("\n")[2]);
  return check.status;
}

let code = 2;
try { code = run(); }
catch (error) { console.error("LocaleTrail action: " + oneLine(error.message)); }
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, "result=" + ["pass", "fail", "invalid"][code] + "\n");
process.exitCode = code;
