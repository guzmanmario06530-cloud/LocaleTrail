#!/usr/bin/env node
import { parseArgs } from "node:util";
import { readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, relative, sep, join } from "node:path";
import { execFileSync } from "node:child_process";
import { MAX_BYTES, decodeBytes, readCatalog } from "../lib/catalog.mjs";
import { review, shouldFail, POLICIES } from "../lib/review.mjs";
import { selectFindings, targetOptions } from "../lib/project.mjs";
import { applyPatch } from "../lib/patch.mjs";
import { formatReports, oneLine } from "../lib/format.mjs";
import { renderPage } from "../lib/html.mjs";

const version = JSON.parse(readFileSync(new URL("../package.json", import.meta.url))).version;
const help = [
  "LocaleTrail " + version + " · Review JSON translations locally",
  "",
  "  localetrail check SOURCE TARGET [TARGET ...] [options]",
  "  localetrail check SOURCE DIRECTORY [options]",
  "  localetrail apply SOURCE TARGET PATCH [-o NEW_FILE]",
  "",
  "  --base REV              Compare both paths with an existing local Git revision",
  "  --before-source FILE    Older original, paired with --before-target FILE",
  "  --before-target PATH    Older file or folder of same-named translations",
  "  --new-only              Only report and gate new findings (needs a baseline)",
  "  --syntax MODE           braces (default) or icu",
  "  --plural-locale TAG     i18next locale or auto to infer from filenames",
  "  --format FORMAT         text, markdown, summary, json, html",
  "  --fail-on LEVEL         error (default), review, any, never",
  "  --limit N               Rows per target in text or Markdown (default 100)",
  "  -o, --output FILE       Create a new file instead of writing to stdout",
  "  -h, --help              Show help",
  "  -v, --version           Show version",
  "",
  "Exit codes: 0 pass, 1 policy failed (report still produced), 2 invalid input.",
  "JSON and HTML reports contain translation text. Only share with intended reviewers."
].join("\n");

function load(path, maxBytes = MAX_BYTES) {
  const stat = statSync(path);
  if (!stat.isFile() || stat.size > maxBytes) throw new Error("Expected a file of at most " + (maxBytes / 1048576) + " MiB: " + path);
  const bytes = readFileSync(path);
  if (maxBytes === MAX_BYTES) return decodeBytes(bytes);
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

function git(args, cwd = process.cwd()) {
  return execFileSync("git", args, {
    cwd, maxBuffer: MAX_BYTES, windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_NO_LAZY_FETCH: "1" }
  });
}

function readRevision(ref) {
  let root, revision;
  try {
    // Git and Node can spell the same directory differently, especially
    // when the Windows temp directory contains an 8.3 name such as RUNNER~1.
    root = realpathSync.native(git(["rev-parse", "--show-toplevel"]).toString().trimEnd());
    revision = git(["rev-parse", "--verify", "--end-of-options", ref + "^{commit}"]).toString().trim();
  } catch {
    throw new Error("Cannot resolve Git revision " + ref + ". Check the checkout and fetch history.");
  }
  return path => {
    const rel = relative(root, realpathSync.native(path));
    if (rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel)) {
      throw new Error("File outside this Git checkout: " + path);
    }
    const id = revision + ":" + rel.split(sep).join("/");
    let bytes;
    try { bytes = git(["cat-file", "blob", id], root); }
    catch { throw new Error("Cannot read " + path + " at " + ref + ". Both files must exist at the base revision and fit in 8 MiB."); }
    return readCatalog(decodeBytes(bytes), ref + ":" + basename(path));
  };
}

function write(result, out) {
  if (out === undefined) process.stdout.write(result);
  else writeFileSync(out, result, { flag: "wx" });
}

function open(path) {
  return readCatalog(load(path), basename(path));
}

function findTargets(src, inputs) {
  const paths = [];
  const source = realpathSync.native(src);
  for (const input of inputs) {
    if (!statSync(input).isDirectory()) {
      paths.push(input);
      continue;
    }
    const files = readdirSync(input, { withFileTypes: true })
      .filter(entry => entry.isFile() && !entry.name.startsWith(".") && /\.json$/i.test(entry.name) &&
        !/\.(?:ltpatch|reviewed|merged|findings)\.json$/i.test(entry.name))
      .map(entry => join(input, entry.name))
      .filter(path => realpathSync.native(path) !== source)
      .sort();
    if (!files.length) throw new Error("No target JSON files in " + input);
    paths.push(...files);
  }
  return paths;
}

function run(argv) {
  const string = { type: "string" };
  const shared = {
    help: { type: "boolean", short: "h" }, version: { type: "boolean", short: "v" },
    output: { type: "string", short: "o" }
  };
  const checking = {
    base: string, "before-source": string, "before-target": string,
    "new-only": { type: "boolean", default: false },
    syntax: string, "plural-locale": string, format: string, "fail-on": string, limit: string
  };
  const { values: flags, positionals: [command, ...args] } = parseArgs({
    args: argv, options: argv[0] === "apply" ? shared : { ...shared, ...checking },
    allowPositionals: true, strict: true
  });
  if (flags.version) { console.log(version); return 0; }
  if (flags.help || !argv.length) { console.log(help); return 0; }
  if (Object.entries(flags).some(([, val]) => val === "")) throw new Error("Empty option value.");
  if (command === "apply") {
    if (args.length !== 3) throw new Error("Usage: localetrail apply SOURCE TARGET PATCH [-o NEW_FILE]");
    const [source, target, patch] = args;
    const parsed = JSON.parse(load(patch, 32 * 1024 * 1024));
    write(applyPatch(open(source), open(target), parsed), flags.output);
    return 0;
  }
  if (command !== "check" || args.length < 2) throw new Error("Usage: localetrail check SOURCE TARGET [options]. See --help.");
  const [src, ...inputs] = args;
  const targets = findTargets(src, inputs);
  const format = flags.format ?? "text";
  const policy = flags["fail-on"] ?? "error";
  const newOnly = flags["new-only"];
  const beforeSource = flags["before-source"], beforeTarget = flags["before-target"];
  if (!["text", "markdown", "summary", "json", "html"].includes(format)) throw new Error("Unexpected report format.");
  if (!POLICIES.includes(policy)) throw new Error("Unexpected --fail-on value.");
  if (Boolean(beforeSource) !== Boolean(beforeTarget)) throw new Error("Supply both --before-source and --before-target.");
  if (flags.base && beforeSource) throw new Error("Choose either --base or the two --before files.");
  if (newOnly && !(flags.base || beforeSource)) throw new Error("--new-only requires a baseline.");
  const previousDirectory = beforeTarget && statSync(beforeTarget).isDirectory();
  if (beforeTarget && !previousDirectory && targets.length > 1) throw new Error("Multiple targets need a previous directory.");
  if ((format === "html" || previousDirectory) && new Set(targets.map(f => basename(f))).size !== targets.length) {
    throw new Error("Use unique target filenames for a shared review.");
  }
  const limit = Number(flags.limit ?? 100);
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error("--limit must be a positive integer.");
  const settings = { syntax: flags.syntax, pluralLocale: flags["plural-locale"] };
  const fromGit = flags.base ? readRevision(flags.base) : null;
  const source = open(src);
  const previousSource = fromGit ? fromGit(src) : beforeSource ? open(beforeSource) : null;
  const reports = [];
  const contexts = [];
  for (const file of targets) {
    const options = targetOptions(settings, basename(file), targets.length);
    const target = open(file);
    const prior = previousDirectory ? join(beforeTarget, basename(file)) : beforeTarget;
    const previousTarget = fromGit ? fromGit(file) : prior ? open(prior) : null;
    const context = { source, target, previousSource, previousTarget, options };
    const report = selectFindings(review(context), newOnly);
    reports.push(report);
    if (format === "html") contexts.push(context);
  }
  write(contexts.length ? renderPage(contexts, { newOnly }) : formatReports(reports, format, limit), flags.output);
  return reports.some(r => shouldFail(r.findings, policy)) ? 1 : 0;
}

try { process.exitCode = run(process.argv.slice(2)); }
catch (error) {
  console.error("LocaleTrail: " + oneLine(error.message));
  process.exitCode = 2;
}
