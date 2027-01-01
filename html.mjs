import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
function pack(catalog) {
  return catalog ? { label: catalog.label, text: catalog.text } : null;
}

// Inline one dependency graph so the editor works on file:// with no local server.
// Static imports in this small, ordered graph are single-line named imports.
function bundle() {
  const sources = ["catalog.mjs", "messages.mjs", "review.mjs", "patch.mjs", "project.mjs", "format.mjs",
    "../web/language.mjs", "../web/elements.mjs", "../web/overview.mjs", "../web/app.mjs"];
  return sources.map(file => {
    const source = read(file).replace(/^import \{[^}\n]+\} from "[.]{1,2}\/[^"\n]+";$/gm, "");
    if (/^import\b/m.test(source) || /<\/script/i.test(source)) throw new Error("Cannot inline " + file);
    return source;
  }).join("\n");
}

export function renderPage(input, { newOnly = false, demo = false } = {}) {
  const [context, ...others] = Array.isArray(input) ? input : [input];
  if (!context) throw new Error("No targets for the HTML review.");
  if (others.some(item => item.source.text !== context.source.text ||
      item.previousSource?.text !== context.previousSource?.text)) {
    throw new Error("All targets must share the same source versions.");
  }
  const payload = JSON.stringify({
    source: pack(context.source), target: pack(context.target),
    previousSource: pack(context.previousSource), previousTarget: pack(context.previousTarget),
    options: context.options ?? {}, newOnly, demo,
    others: others.map(item => ({
      target: pack(item.target), previousTarget: pack(item.previousTarget), options: item.options ?? {}
    }))
  }).replaceAll("<", "\\u003c").replaceAll(">", "\\u003e").replaceAll("&", "\\u0026");
  const style = read("../web/style.css").replace(/FONT\((latin)\)/g, (_, subset) => {
    const path = new URL("../web/fonts/inter-" + subset + "-wght-normal.woff2", import.meta.url);
    return "data:font/woff2;base64," + readFileSync(path).toString("base64");
  });
  const panels = {
    STYLE: style, DATA: payload, LOGIC: bundle(),
    CODELICENSE: read("../LICENSE"), FONTLICENSE: read("../web/fonts/LICENSE")
  };
  return read("../web/template.html").replace(/@@([A-Z]+)@@/g, (match, slot) => panels[slot] ?? match);
}
