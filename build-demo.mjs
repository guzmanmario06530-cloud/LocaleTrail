import { readFileSync, writeFileSync } from "node:fs";
import { readCatalog } from "../lib/catalog.mjs";
import { renderPage } from "../lib/html.mjs";

function example(version, file) {
  const path = new URL("../examples/" + version + "/" + file, import.meta.url);
  return readCatalog(readFileSync(path, "utf8").replace(/\r\n/g, "\n"), file);
}

const source = example("current", "en.json");
const previousSource = example("before", "en.json");
const locales = ["en-GB", "en-CA", "en-AU", "en-IE", "en-NZ"];
const html = renderPage(locales.map(locale => ({
  source, previousSource, target: example("current", locale + ".json"),
  previousTarget: example("before", locale + ".json")
})), { demo: true });
const out = new URL("../docs/index.html", import.meta.url);

if (process.argv.includes("--check")) {
  if (readFileSync(out, "utf8").replace(/\r\n/g, "\n") !== html) {
    throw new Error("Stale demo. Run node scripts/build-demo.mjs");
  }
  console.log("The offline demo matches the source.");
} else {
  writeFileSync(out, html);
  console.log("Built docs/index.html (" + Buffer.byteLength(html) + " bytes).");
}
