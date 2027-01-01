import test from "node:test";
import assert from "node:assert/strict";
import { readCatalog, writeChanges, decodeBytes, parts, displayPath, childPath } from "../lib/index.mjs";
import { conflicts, MAX_BYTES } from "../lib/catalog.mjs";

test("token spans point to the original quoted value, including escapes", () => {
  const c = readCatalog(' { "a" : { "b"  : "\\u00c1\\n\\"B" } } \n');
  const loc = c.spans.get("/a/b");
  assert.equal(c.text.slice(loc.start, loc.end), '"\\u00c1\\n\\"B"');
  assert.equal(c.values.get("/a/b"), 'Á\n"B');
});
test("JSON Pointer is reversible for dots, slashes, empty keys and tildes", () => {
  const path = ["page.title", "~1", "", "/"].reduce(childPath, "");
  assert.equal(path, "/page.title/~01//~1");
  assert.deepEqual(parts(path), ["page.title", "~1", "", "/"]);
  assert.equal(displayPath("/a.b"), '"a.b"');
  assert.notEqual(displayPath("/a.b"), displayPath("/a/b"));
  assert.throws(() => parts("/bad~2"), /Pointer/);
  assert.throws(() => parts("no-leading-slash"), /Pointer/);
});
test("byte decoder rejects invalid UTF-8 and preserves the UTF-8 BOM", () => {
  assert.throws(() => decodeBytes(new Uint8Array([0xc3, 0x28])), /encod|UTF|valid/i);
  const bytes = Buffer.from("\uFEFF{}");
  assert.equal(decodeBytes(bytes), "\uFEFF{}");
});
test("catalog size, entry count and nesting depth are bounded", () => {
  assert.throws(() => decodeBytes(new Uint8Array(MAX_BYTES + 1)), /8 MiB/);
  assert.throws(() => readCatalog("é".repeat(MAX_BYTES / 2 + 1)), /8 MiB/);
  assert.throws(() => readCatalog('{"x":'.repeat(65) + "{}" + "}".repeat(65)), /64 levels/);
  const big = Object.fromEntries(Array.from({ length: 60001 }, (_, i) => [i, "x"]));
  assert.throws(() => readCatalog(JSON.stringify(big)), /too large/);
});
test("duplicate keys are checked after JSON decoding and point at the second key", () => {
  assert.throws(() => readCatalog('{\r\n  "a": "x",\r\n  "\\u0061": "y"\r\n}', "dupe.json"),
    /dupe.json:3:3 Duplicate key/);
  assert.throws(() => readCatalog('{"inner":{"same":{},"same":"no"}}'), /Duplicate/);
});
for (const item of ["null", "false", "42", "[]", '""', '{"q":null}', '{"a":[1]}', '{"a":true}',
  '{"q":"a",}', '{"q" "x"}', '{"x":"bad\\q"}', '{"key":"a\nb"}', '{"two":"quotes"', '{}{}']) {
  test("reject invalid catalog " + JSON.stringify(item), () => assert.throws(() => readCatalog(item)));
}
test("a replacement leaves the BOM, CRLF, unusual whitespace and escaped keys byte identical", () => {
  const input = '\uFEFF{\r\n\t"\\u0061":"X", \r\n\t"b" : "not touched" \r\n}\r\n';
  const after = writeChanges(readCatalog(input), new Map([["/a", 'Hello, "Á"\n中国']]));
  assert.equal(after, input.replace('"X"', JSON.stringify('Hello, "Á"\n中国')));
});
test("identical edits do not normalize Unicode escapes", () => {
  const raw = '{"x":"\\u0061"}';
  assert.equal(writeChanges(readCatalog(raw), new Map([["/x", "a"]])), raw);
});
test("new leaves use the current document layout and preserve closing whitespace", () => {
  const input = '{\r\n\t"x": "one"\r\n}\r\n';
  const output = writeChanges(readCatalog(input), new Map([["/x", "two"], ["/new/a", "A"], ["/new/b", "B"]]));
  assert.equal(output, '{\r\n\t"x": "two",\r\n\t"new": {\r\n\t\t"a": "A",\r\n\t\t"b": "B"\r\n\t}\r\n}\r\n');
});
test("insertions into a nested empty object and after that object are both applied", () => {
  const input = '{"x":{"y":{}}}';
  assert.equal(writeChanges(readCatalog(input), new Map([["/x/y/z", "A"], ["/x/b", "B"], ["/c", "C"]])),
    '{"x":{"y":{"z":"A"},"b":"B"},"c":"C"}');
});
test("prototype-like keys are data and can also be added under new groups", () => {
  const edits = new Map([["/__proto__/hello", "hi"], ["/a/constructor/prototype/toString", "ok"], ["/a/__proto__/x", "!"]]);
  const result = readCatalog(writeChanges(readCatalog("{}"), edits));
  assert.deepEqual(result.values, edits);
  assert.equal(Object.prototype.hello, undefined);
});
test("shape conflicts are reported in either direction and overlapping insertions fail", () => {
  const catalog = readCatalog('{"x":{"y":"A"}}');
  assert.ok(conflicts(catalog, "/x"));
  assert.ok(conflicts(catalog, "/x/y/z"));
  assert.ok(!conflicts(catalog, "/other"));
  assert.throws(() => writeChanges(catalog, new Map([["/x", "A"]])), /structure/);
  assert.throws(() => writeChanges(catalog, new Map([["/n/a", "A"], ["/n", "B"]])), /Conflicting/);
  assert.throws(() => writeChanges(catalog, new Map([["/n", "B"], ["/n/a", "A"]])), /Conflicting/);
});
test("deterministic round trips retain all other values across diverse JSON layouts", () => {
  const samples = ["", "a.b", "hello / world", "tab\t", "𝄞", "~0~1", "__proto__", "x\"", "🇨🇿", "RTL مرحبا", "😀", "a\nb"];
  for (const [i, key] of samples.entries()) {
    for (const indent of [0, 2, "\t"]) {
      const file = JSON.stringify({ [key]: { [key]: "A", keep: "B" }, untouched: "OK" }, null, indent);
      const c = readCatalog(file);
      const group = childPath("", key);
      const edits = new Map([[childPath(group, key), samples.at(i - 1)], [childPath(group, "new"), key]]);
      const result = readCatalog(writeChanges(c, edits));
      assert.deepEqual(result.values, new Map([...c.values, ...edits]));
    }
  }
});
