// Optional, explicitly networked replay. Never executed by the editor or CLI.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { deepStrictEqual } from "node:assert";
import { decodeBytes, readCatalog, review, projectSummary, selectFindings, targetOptions } from "../lib/index.mjs";

const projects = [
  {
    repo: "louislam/uptime-kuma", locales: ["de-DE", "fr-FR", "it-IT", "ja", "pt-BR"], options: {},
    before: ["2.4.0", "9f3b837c8c7f359ec1acee80b3c0430451986a03", "src/lang"],
    after: ["2.5.14", "5cd15a390ba4d13e40f6d12a24ac7cc04fbaced0", "src/lang"]
  },
  {
    repo: "immich-app/immich", locales: ["de", "es", "fr", "it", "ja"], options: { syntax: "icu" },
    before: ["v3.4.0", "0715bcf8dab4b91118d6184479e2be2767ef8294", "i18n"],
    after: ["v4.0.1", "276e3c4d6ad2090ae82fbd530a3cef6912ecae1a", "i18n"]
  },
  {
    repo: "usememos/memos", locales: ["de", "es", "fr", "it", "ja", "pt-BR"], options: { pluralLocale: "auto" },
    before: ["26.10.0", "651657e7211901393e2501ae7e3e202c8e56f73a", "web/src/locales"],
    after: ["26.11.3", "09a874553a767d0b627c430b896809cf4cf8c3e6", "web/src/locales"]
  },
  {
    repo: "excalidraw/excalidraw", locales: ["de-DE", "es-ES", "fr-FR", "it-IT", "ja-JP", "pt-BR"], options: {},
    before: ["v0.17.3", "81046ccd6b5d7e81786df6e7c253be4b143fa3fd", "src/locales"],
    after: ["v0.18.1", "a2ec2889babf7d2295469c6d90ebe77fae57df84", "packages/excalidraw/locales"]
  }
];
const [mode, folder] = process.argv.slice(2);
if (mode !== "--fetch" && !(mode === "--local" && folder)) {
  console.error("Use --fetch to read 52 public locale files, or --local DIRECTORY for existing copies.");
  process.exit(2);
}

async function obtain(repo, [tag, hash, path], lang) {
  const name = repo.split("/")[1] + "_" + tag + "_" + lang + ".json";
  const url = "https://raw.githubusercontent.com/" + repo + "/" + hash + "/" + path + "/" + lang + ".json";
  let bytes;
  if (mode === "--fetch") {
    const response = await fetch(url, { signal: AbortSignal.timeout(30000), redirect: "error" });
    if (!response.ok) throw new Error("HTTP " + response.status + " for " + url);
    bytes = new Uint8Array(await response.arrayBuffer());
  } else bytes = await readFile(join(folder, name));
  return {
    file: readCatalog(decodeBytes(bytes), lang + ".json"),
    input: { name, url, sha256: createHash("sha256").update(bytes).digest("hex") }
  };
}

const results = [];
for (const { repo, locales, options, before, after } of projects) {
  const versions = [];
  for (const version of [before, after]) {
    const current = [];
    // A small fixed pool limits network load on projects with many locales.
    const languages = ["en", ...locales];
    for (let i = 0; i < languages.length; i += 4) {
      current.push(...await Promise.all(languages.slice(i, i + 4).map(lang => obtain(repo, version, lang))));
    }
    versions.push(current);
  }
  const [[oldSource, ...oldTargets], [currentSource, ...targets]] = versions;
  const reports = targets.map((item, index) => review({
    previousSource: oldSource.file, previousTarget: oldTargets[index].file,
    source: currentSource.file, target: item.file,
    options: targetOptions(options, item.file.label, targets.length)
  }));
  const all = projectSummary(reports);
  const fresh = projectSummary(reports.map(report => selectFindings(report, true)));
  results.push({
    repo, locales, versions: [before[0], after[0]], options,
    rawSourceKeys: currentSource.file.values.size, expected: all.total, present: all.covered,
    all: all.counts, introduced: fresh.counts, existingHidden: fresh.suppressed,
    sharedFindings: fresh.shared.length, perLocale: fresh.files.map(({ index, ...counts }) => counts),
    inputs: versions.flat().map(item => item.input)
  });
}
if (process.argv.includes("--print")) console.log(JSON.stringify(results, null, 2));
else {
  const path = new URL("../docs/replay.json", import.meta.url);
  deepStrictEqual(results, JSON.parse(await readFile(path, "utf8")));
  console.table(results.map(r => ({ repo: r.repo, items: r.expected, ...r.introduced, existingHidden: r.existingHidden })));
  const total = results.reduce((sum, item) => sum + item.inputs.length, 0);
  console.log("Matched all " + total + " input digests and the recorded counts. The table shows new findings.");
}
