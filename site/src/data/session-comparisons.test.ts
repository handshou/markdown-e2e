import assert from "node:assert/strict";
import { test } from "node:test";
import { readSessionComparisons } from "./session-comparisons.ts";

const match = { line: "2", input: "A,4", expected: "4 units", produced: "4 units" };
const mismatch = { line: "9", input: "B,3", expected: "3 units", produced: "Missing" };
const sample = { title: "Cart", evidence: "Offline", rows: [match] };

await test("sessions without comparisons render no panel", () => {
  assert.deepEqual(
    readSessionComparisons("shop", () => undefined),
    [],
  );
});

await test("mismatches sort first, retaining line numbers and stable matches", () => {
  const result = readSessionComparisons("shop", () =>
    JSON.stringify([sample, { ...sample, title: "Stock", rows: [match, mismatch] }]),
  );
  assert.deepEqual(
    result.map((item) => [item.title, item.differences]),
    [
      ["Stock", 1],
      ["Cart", 0],
    ],
  );
  assert.deepEqual(
    result[0]?.rows.map((row) => [row.line, row.differs]),
    [
      ["9", true],
      ["2", false],
    ],
  );
});

await test("preserves meaningful whitespace and empty cells", () => {
  const rows = [{ ...match, input: "", expected: "", produced: " " }];
  assert.equal(
    readSessionComparisons("shop", () => JSON.stringify([{ ...sample, rows }]))[0]?.differences,
    1,
  );
});

await test("rejects missing observations, empty cases and unsafe links", () => {
  for (const invalid of [
    { rows: [] },
    { rows: [{ ...match, produced: undefined }] },
    { source: "file:///example.csv" },
    { rows: [{ ...match, source: "data:text/plain,test" }] },
  ]) {
    assert.throws(() =>
      readSessionComparisons("shop", () => JSON.stringify([{ ...sample, ...invalid }])),
    );
  }
});
