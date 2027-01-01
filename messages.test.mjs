import test from "node:test";
import assert from "node:assert/strict";
import { inspectMessage, compareMessages } from "../lib/messages.mjs";
const args = (m, syntax) => inspectMessage(m, syntax).names;
const icu = text => inspectMessage(text, "icu");

test("brace styles, Unicode identifiers, dotted fields, Vue and template placeholders", () => {
  const message = 'Hello {name} and {{ first.last }}: $' + '{city}, %{price}, {0}, {dáte}';
  assert.deepEqual(args(message), ["{name}", "{{first.last}}", "$" + "{city}", "%{price}", "{0}", "{dáte}"].sort());
});
test("an i18next formatter can change without altering the input variable", () => {
  assert.deepEqual(args("{{amount, currency(USD)}}"), ["{{amount}}"]);
  assert.deepEqual(args("{{- amount, currency}}"), ["{{- amount}}"]);
});
test("i18next number and date formatters do not trigger ICU detection", () => {
  const parsed = inspectMessage("{{n, number}} · {{stamp, date}}");
  assert.equal(parsed.problem, null);
  assert.deepEqual(parsed.names, ["{{n}}", "{{stamp}}"]);
});
test("unescaping is distinct from escaped interpolation", () => {
  const result = compareMessages("{{user}}", "{{- user}}");
  assert.deepEqual(result.missing, ["{{user}}"]);
  assert.deepEqual(result.unexpected, ["{{- user}}"]);
});
test("translation can reorder or repeat its arguments", () => {
  const result = compareMessages("{a} {b}", "{b} {a} {b}");
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.unexpected, []);
});
test("a translated variable is not the same input", () => {
  const result = compareMessages("Next {date}", "Next {dáte}");
  assert.deepEqual(result.missing, ["{date}"]);
  assert.deepEqual(result.unexpected, ["{dáte}"]);
});
test("a single brace is different from i18next double braces", () => {
  assert.deepEqual(compareMessages("{{time}}", "{time}").missing, ["{{time}}"]);
  assert.deepEqual(args("{{time} and {time}}"), []);
});
test("braces mode points complex messages to ICU mode", () => {
  assert.match(inspectMessage("{n, plural, other {#}}").problem, /ICU/);
  assert.throws(() => inspectMessage("test", "unknown"), /Syntax/);
});
test("a translated ICU plural can use # and a different set of categories", () => {
  const result = compareMessages(
    "{n} {n, plural, one {box} other {boxes}}",
    "{n, plural, one {# box} few {# boxes} other {# boxes}}", "icu");
  assert.deepEqual(result, { missing: [], unexpected: [], sourceProblem: null, targetProblem: null });
});
test("ICU reads nested selectors including arguments in cases", () => {
  const result = icu("{type, select, a {{count, plural, offset:1 =1 {you} other {# and {name}}}} other {{date, date, short}}}");
  assert.equal(result.problem, null);
  assert.deepEqual(result.names, ["{count}", "{date}", "{name}", "{type}"]);
});
test("ICU counts quoted braces as text and leaves apostrophes in natural language alone", () => {
  const result = icu("L'utilisateur {name} says '{not_a_variable}' '' {time, time}");
  assert.equal(result.problem, null);
  assert.deepEqual(result.names, ["{name}", "{time}"]);
});
for (const [message, problem] of [
  ["{n, selectordinal, one {#st}}", /Missing other/],
  ["{n, plural, other {one} other {two}}", /Duplicate/],
  ["{n, plural, manyyy {no} other {yes}}", /Invalid plural/],
  ["{n, select, other {x}", /Unclosed/],
  ["{n, plural, other {x", /Unclosed/],
  ["{n, plural, offset:q other {x}}", /Invalid offset/],
  ["{x, strange}", /Unsupported/],
  ["no open }", /closing/],
  ["{}", /argument name/]
]) test("ICU diagnostics for " + message, () => assert.match(icu(message).problem, problem));
test("ICU recursion has a finite bound", () => {
  assert.match(icu("{n, select, other {".repeat(34) + "x" + "}}".repeat(34)).problem, /limit/);
});
