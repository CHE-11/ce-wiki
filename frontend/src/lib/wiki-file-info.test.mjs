import assert from "node:assert/strict";
import test from "node:test";
import { fileStats, selectionStats } from "./wiki-file-info.ts";

test("file info counts prose separately from Markdown, wiki and plain references", () => {
  const text = "Deal deal!\r\n\r\nSee [report](https://example.com) and [[Work Note|notes]].\n" +
    "https://example.com, ![[logo.png]] logo.png";
  const stats = fileStats(text, true);
  assert.equal(stats.characters, text.length);
  assert.equal(stats.words, 6);
  assert.equal(stats.paragraphs, 2);
  assert.equal(stats.sentences, 2);
  assert.deepEqual(stats.frequency, [["deal", 2], ["see", 1], ["report", 1], ["and", 1], ["notes", 1]]);
  assert.deepEqual(stats.mentions, [["https://example.com", 2], ["logo.png", 2], ["Work Note", 1]]);
  const included = fileStats(text, false);
  assert.ok(included.words > stats.words);
  assert.deepEqual(included.mentions, stats.mentions);
  assert.equal(selectionStats(text, false).words, included.words);
});

test("selected words, empty notes, Unicode and estimated pages", () => {
  assert.deepEqual(selectionStats("🌙 café", true), { characters: 6, words: 1 });
  assert.equal(selectionStats("one/two test.pdf", true).words, 2);
  assert.equal(fileStats(" ", true).paragraphs, 0);
  assert.deepEqual(fileStats("", true).frequency, []);
  assert.equal(fileStats("word ".repeat(287), true).pages, "0.96");
});
