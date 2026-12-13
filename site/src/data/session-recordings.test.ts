import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { FLOW_SITE_CONTENT_DIRECTORY } from "./flow-site-content-directory.ts";
import { readSessionRecordings } from "./session-recordings.ts";

const directory = join(FLOW_SITE_CONTENT_DIRECTORY, "sessions", "check");
const index = join(directory, "recording-index.json");
const chapters = [
  {
    id: "01",
    title: "Open the table",
    expectation: "The table loads.",
    startSeconds: 0,
    endSeconds: 8.2,
  },
  {
    id: "02",
    title: "Check the site",
    expectation: "No reports.",
    startSeconds: 8.2,
    endSeconds: 19.12,
  },
];

await test("an unindexed session never looks for recordings", () => {
  const reads: string[] = [];
  const recordings = readSessionRecordings("check", (file) => {
    reads.push(file);
    return undefined;
  });
  assert.deepEqual(recordings, []);
  assert.deepEqual(reads, [index]);
});

await test("only indexed recordings load, in review order, with padded still ids and decimal times", () => {
  const files = new Map([
    [
      index,
      JSON.stringify([
        { name: "studio-before", title: "Studio" },
        { name: "app", title: "Portal" },
      ]),
    ],
    [join(directory, "recordings", "studio-before", "chapters.json"), JSON.stringify(chapters)],
    [join(directory, "recordings", "app", "chapters.json"), JSON.stringify(chapters.slice(0, 1))],
  ]);
  const recordings = readSessionRecordings("check", (file) => files.get(file));
  assert.deepEqual(
    recordings.map((recording) => recording.title),
    ["Studio", "Portal"],
  );
  assert.equal(recordings[0].video, "/sessions/check/recordings/studio-before/flow.mp4");
  assert.equal(
    recordings[0].chapters[1].still,
    "/sessions/check/recordings/studio-before/step-pictures/02.jpg",
  );
  assert.equal(recordings[0].chapters[1].expectation, "No reports.");
  assert.equal(recordings[0].chapters[1].startSeconds, 8.2);
  assert.equal(recordings[0].duration, 19.12);
  assert.equal(recordings[1].duration, 8.2);
});

await test("a recording name cannot escape its session", () => {
  const reads: string[] = [];
  assert.throws(() =>
    readSessionRecordings("check", (file) => {
      reads.push(file);
      return JSON.stringify([{ name: "../another", title: "Other" }]);
    }),
  );
  assert.deepEqual(reads, [index]);
});

await test("indexed recordings need a nonempty chronological timeline", () => {
  for (const timeline of [[], chapters.toReversed(), [{ ...chapters[0], endSeconds: 0 }]]) {
    assert.throws(() =>
      readSessionRecordings("check", (file) =>
        JSON.stringify(file === index ? [{ name: "studio", title: "Studio" }] : timeline),
      ),
    );
  }
});
