// JSON objects and string leaves only. Keep token spans to preserve reviewable diffs.
export const MAX_BYTES = 8 * 1024 * 1024;
const MAX_ENTRIES = 60000;
const MAX_DEPTH = 64;

export function decodeBytes(bytes) {
  if (bytes.length > MAX_BYTES) throw new Error("File exceeds 8 MiB.");
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
}

export function childPath(parent, key) {
  return parent + "/" + key.replaceAll("~", "~0").replaceAll("/", "~1");
}

export function parts(path) {
  if (typeof path !== "string" || !path.startsWith("/") || /~(?![01])/.test(path)) {
    throw new Error("Invalid JSON Pointer.");
  }
  return path.slice(1).split("/").map(s => s.replaceAll("~1", "/").replaceAll("~0", "~"));
}

export function displayPath(path) {
  return parts(path).map(k => /^[\p{L}\d_-]+$/u.test(k) ? k : JSON.stringify(k)).join(".");
}

function parentPath(path) {
  return path.slice(0, path.lastIndexOf("/"));
}

export function readCatalog(text, label = "catalog.json") {
  if (typeof text !== "string") throw new TypeError("Expected UTF-8 text.");
  if (text.length > MAX_BYTES || new TextEncoder().encode(text).length > MAX_BYTES) {
    throw new Error(label + " exceeds 8 MiB.");
  }
  const values = new Map(), boxes = new Map(), spans = new Map();
  const space = /[\x20\r\n\t]*/y;
  const quoted = /"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*"/y;
  let index = text.startsWith("\uFEFF") ? 1 : 0;
  let entries = 0, pathUnits = 0;

  function fail(reason, at = index) {
    const lines = text.slice(0, at).split(/\r\n?|\n/);
    throw new Error(label + ":" + lines.length + ":" + (lines.at(-1).length + 1) + " " + reason);
  }
  function skip() {
    space.lastIndex = index;
    index += space.exec(text)[0].length;
  }
  function token() {
    quoted.lastIndex = index;
    const match = quoted.exec(text);
    if (!match) fail("Expected a valid JSON string.");
    index = quoted.lastIndex;
    return JSON.parse(match[0]);
  }
  function object(path, depth) {
    if (depth > MAX_DEPTH) fail("Nested more than 64 levels.");
    if (text[index] !== "{") fail("Expected a JSON object.");
    const box = { start: index++, first: null, valueEnd: null, depth };
    boxes.set(path, box);
    skip();
    if (text[index] !== "}") {
      box.first = index;
      const seen = new Set();
      for (;;) {
        const pos = index;
        const key = token();
        if (seen.has(key)) fail("Duplicate key " + JSON.stringify(key.slice(0, 100)) + ".", pos);
        seen.add(key);
        const child = childPath(path, key);
        pathUnits += child.length;
        if (++entries > MAX_ENTRIES || pathUnits > 16 * MAX_BYTES) fail("Catalog is too large.");
        skip();
        if (text[index++] !== ":") fail("Expected ':' after key.", index - 1);
        skip();
        const start = index;
        if (text[index] === "{") object(child, depth + 1);
        else if (text[index] === '"') values.set(child, token());
        else fail("Expected a string or nested object. Arrays, numbers, booleans and null are unsupported.");
        spans.set(child, { start, end: index, keyStart: pos });
        box.valueEnd = index;
        skip();
        if (text[index] === "}") break;
        if (text[index++] !== ",") fail("Expected ',' or '}'.", index - 1);
        skip();
      }
    }
    box.end = ++index;
  }
  skip();
  object("", 0);
  skip();
  if (index !== text.length) fail("Unexpected content after root object.");
  return { text, label, values, boxes, spans };
}

// An object at the requested leaf, or a string in its ancestry, must be resolved by hand.
export function conflicts(catalog, path) {
  if (catalog.boxes.has(path)) return true;
  for (let p = parentPath(path); p; p = parentPath(p)) {
    if (catalog.values.has(p)) return true;
  }
  return false;
}

function formatInsert(catalog, path, tree) {
  const box = catalog.boxes.get(path);
  const { text } = catalog;
  const eol = text.match(/\r\n?|\n/)?.[0] ?? "\n";
  const indent = text.match(/(?:\r\n?|\n)([ \t]+)"/)?.[1] ?? "  ";
  const multiline = /[\n\r]/.test(text.slice(box.start, box.end)) ||
    (box.first === null && /[\r\n]/.test(text));
  const spacing = multiline || text.includes('": ') ? " " : "";
  const pad = multiline ? eol + indent.repeat(box.depth + 1) : "";
  const separator = "," + (multiline ? pad : spacing);
  const entries = [];
  for (const [k, v] of tree) {
    const raw = JSON.stringify(v, null, multiline ? indent : undefined);
    const value = multiline ? raw.replaceAll("\n", () => pad) : raw;
    entries.push(JSON.stringify(k) + ":" + spacing + value);
  }
  if (box.first !== null) {
    return { start: box.valueEnd, end: box.valueEnd, value: separator + entries.join(separator) };
  }
  const close = multiline ? eol + indent.repeat(box.depth) : "";
  return { start: box.start + 1, end: box.end - 1, value: pad + entries.join(separator) + close };
}

export function writeChanges(catalog, changes) {
  const insertions = new Map(), edits = [];
  for (const [path, value] of changes) {
    if (typeof value !== "string") throw new Error("Only string edits are supported.");
    const keys = parts(path);
    if (keys.length > MAX_DEPTH + 1 || conflicts(catalog, path)) {
      throw new Error("Incompatible structure at " + path);
    }
    if (catalog.values.has(path)) {
      if (catalog.values.get(path) !== value) {
        const { start, end } = catalog.spans.get(path);
        edits.push({ start, end, value: JSON.stringify(value) });
      }
      continue;
    }
    let ancestor = parentPath(path);
    while (!catalog.boxes.has(ancestor)) ancestor = parentPath(ancestor);
    if (!insertions.has(ancestor)) insertions.set(ancestor, new Map());
    const additions = insertions.get(ancestor);
    const remaining = keys.slice(catalog.boxes.get(ancestor).depth);
    const first = remaining.shift();
    if (remaining.length === 0) {
      if (additions.has(first)) throw new Error("Conflicting edits at " + path);
      additions.set(first, value);
      continue;
    }
    if (!additions.has(first)) additions.set(first, Object.create(null));
    let cursor = additions.get(first);
    for (const key of remaining.slice(0, -1)) {
      if (typeof cursor !== "object") throw new Error("Conflicting edits at " + path);
      cursor[key] ??= Object.create(null);
      cursor = cursor[key];
    }
    if (typeof cursor !== "object" || Object.hasOwn(cursor, remaining.at(-1))) {
      throw new Error("Conflicting edits at " + path);
    }
    cursor[remaining.at(-1)] = value;
  }
  for (const [path, entries] of insertions) edits.push(formatInsert(catalog, path, entries));
  const chunks = [];
  let pos = 0;
  for (const { start, end, value } of edits.sort((a, b) => a.start - b.start)) {
    if (start < pos) throw new Error("Overlapping edits.");
    chunks.push(catalog.text.slice(pos, start), value);
    pos = end;
  }
  chunks.push(catalog.text.slice(pos));
  const output = chunks.join("");
  if (edits.length) {
    const checked = readCatalog(output, catalog.label);
    for (const [path, value] of changes) {
      if (checked.values.get(path) !== value) throw new Error("Edit verification failed: " + path);
    }
  }
  return output;
}
