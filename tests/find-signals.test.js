const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { findSignals, compilePatterns, signalText } = require("../src/app");

const table = compilePatterns(JSON.parse(fs.readFileSync(path.join(__dirname, "..", "src", "patterns.json"), "utf8")));

describe("findSignals", () => {
  it("matches the undefined-property pattern", () => {
    const found = findSignals("TypeError: Cannot read properties of undefined", table);
    assert.equal(found.length, 1);
    assert.equal(found[0].key, "undefined-property");
  });

  it("returns nothing when the error is not in the table", () => {
    assert.deepEqual(findSignals("something broke in a way I have never seen before", table), []);
    assert.equal(signalText([]), "sin coincidencias exactas");
  });

  it("names the signals it found", () => {
    const found = findSignals("TypeError: Cannot read properties of undefined", table);
    assert.equal(signalText(found), "1 señal encontrada: Valor undefined usado como objeto");
  });
});

describe("patterns.json", () => {
  it("every pattern has what the app needs and its regexes compile", () => {
    assert.equal(table.length, 12);
    for (const pattern of table) {
      assert.ok(pattern.key, "key");
      assert.ok(pattern.title, "title");
      assert.ok(pattern.cause, "cause");
      assert.ok(pattern.fix, "fix");
      assert.ok(pattern.tests.length > 0, "at least one test");
      for (const test of pattern.tests) assert.ok(test instanceof RegExp);
    }
  });
});
