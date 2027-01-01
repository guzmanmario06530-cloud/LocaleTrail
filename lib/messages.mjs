// Compare the set of named variables, not their order or frequency.
const identifier = /^[\p{L}\p{N}_][\p{L}\p{N}_.:-]*$/u;

function braces(text) {
  if (/(?<!\{)\{[\w.:-]+\s*,\s*(?:plural|select|selectordinal|number|time|date)\b/.test(text)) {
    return { names: [], problem: "This looks like ICU. Choose ICU mode to check the message." };
  }
  const names = new Set();
  const pattern = /\{\{\s*(-?)\s*([\p{L}\p{N}_][\p{L}\p{N}_.:-]*)\s*(?:,[^{}]*)?\}\}|([$%]?)\{([\p{L}\p{N}_][\p{L}\p{N}_.:-]*)\}/gu;
  for (const match of text.matchAll(pattern)) {
    const [raw, unescaped, double, prefix, single] = match;
    if (double) names.add("{{" + (unescaped ? "- " : "") + double + "}}");
    else if (text[match.index - 1] !== "{" && text[match.index + raw.length] !== "}") {
      names.add(prefix + "{" + single + "}");
    }
  }
  return { names: [...names].sort(), problem: null };
}

// A small argument reader for the ICU MessageFormat 1 subset used by UI catalogs.
// It never evaluates a message. Number and date styles are opaque to the checker.
function icu(text) {
  const names = new Set();
  let i = 0;
  function fail(why) { throw new Error(why + " at character " + (i + 1)); }
  function skip() { while (i < text.length && /\s/u.test(text[i])) i++; }
  function word() {
    skip();
    const start = i;
    while (i < text.length && !/[\s{},]/u.test(text[i])) i++;
    const token = text.slice(start, i);
    skip();
    return token;
  }
  function quoted(inPlural) {
    if (text[i + 1] === "'") { i += 2; return; }
    if (!["{", "}"].includes(text[i + 1]) && !(inPlural && text[i + 1] === "#")) {
      i++;
      return;
    }
    i++;
    while (i < text.length) {
      if (text[i++] === "'") {
        if (text[i] !== "'") return;
        i++;
      }
    }
  }
  function argument(depth) {
    if (depth > 32) fail("Message nesting limit exceeded");
    i++;
    const name = word();
    if (!identifier.test(name)) fail("Expected an argument name");
    if (text[i] === "}") {
      names.add("{" + name + "}");
      i++;
      return;
    }
    if (text[i++] !== ",") fail("Expected an argument type");
    const type = word();
    // A translator can replace "{n, number}" with "{n, plural, ...}" and use #.
    // These are still the same input argument.
    names.add("{" + name + "}");
    if (["number", "time", "date"].includes(type)) {
      if (text[i] === ",") {
        i++;
        while (i < text.length && text[i] !== "}") {
          if (text[i] === "{") fail("Unexpected argument in style");
          if (text[i] === "'") quoted(false);
          else i++;
        }
      }
      if (text[i++] !== "}") fail("Expected end of formatter");
      return;
    }
    if (!["plural", "selectordinal", "select"].includes(type)) fail("Unsupported ICU argument type");
    if (text[i++] !== ",") fail("Expected cases");
    skip();
    const numeric = type !== "select";
    if (numeric && text.startsWith("offset:", i)) {
      i += 7;
      if (!/^\d+$/.test(word())) fail("Invalid offset");
    }
    const seen = new Set();
    while (i < text.length && text[i] !== "}") {
      const key = word();
      if (!key || text[i] !== "{") fail("Expected a case label and opening brace");
      if (numeric && !/^(?:zero|one|two|few|many|other|=-?\d+(?:\.\d+)?)$/.test(key)) {
        fail("Invalid plural label");
      }
      if (seen.has(key)) fail("Duplicate case");
      seen.add(key);
      i++;
      message(depth, numeric);
      skip();
    }
    if (!seen.has("other")) fail("Missing other case");
    if (text[i++] !== "}") fail("Unclosed argument");
  }
  function message(depth, inPlural) {
    while (i < text.length) {
      if (text[i] === "}") {
        if (!depth) fail("Unexpected closing brace");
        i++;
        return;
      }
      if (text[i] === "{") argument(depth + 1);
      else if (text[i] === "'") quoted(inPlural);
      else i++;
    }
    if (depth) fail("Unclosed case");
  }
  try {
    message(0, false);
    return { names: [...names].sort(), problem: null };
  } catch (error) {
    return { names: [], problem: error.message };
  }
}

export function inspectMessage(text, syntax = "braces") {
  if (syntax === "icu") return icu(text);
  if (syntax === "braces") return braces(text);
  throw new Error("Syntax must be braces or icu.");
}

export function compareMessages(source, translation, syntax = "braces") {
  const expected = inspectMessage(source, syntax);
  const actual = inspectMessage(translation, syntax);
  const reference = new Set(expected.names);
  const translated = new Set(actual.names);
  return {
    missing: expected.names.filter(name => !translated.has(name)),
    unexpected: actual.names.filter(name => !reference.has(name)),
    sourceProblem: expected.problem,
    targetProblem: actual.problem
  };
}
