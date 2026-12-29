import assert from "node:assert/strict";
import test from "node:test";
import { browserAddress } from "./browser-address.ts";
import { browserOpen, browserLayout, browserClose, browserReload } from "./browser-client.ts";

test("vault links allow web pages and reject the app's own origin", () => {
  assert.equal(browserAddress("https://example.com"), "https://example.com/");
  assert.equal(browserAddress("http://localhost:1435/"), null);
  assert.equal(browserAddress("http://127.0.0.1:1435/"), null);
  assert.equal(browserAddress("http://localhost:1436/"), null);
  assert.equal(browserAddress("http://127.0.0.1:1436/"), null);
  assert.equal(browserAddress("localhost:3000"), "http://localhost:3000/");
  assert.equal(browserAddress("https://tauri.localhost/"), null);
});

test("link previews send the latest bounds and stop resizing after close", async t => {
  const calls = [];
  const label = "browser-b1234567890abcdef";
  const bounds = { x: 10, y: 50, width: 640, height: 420 };
  const url = "https://example.com/";
  const previous = globalThis.window;
  t.after(() => {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  });
  globalThis.window = { __TAURI_INTERNALS__: {
    async invoke(command, args) { calls.push([command, args]); },
  } };

  await browserOpen(label, url, bounds);
  await browserLayout(label, bounds);
  await Promise.all([700, 800].map(width => browserLayout(label, { ...bounds, width })));
  await browserReload(label);
  await browserClose(label);
  await browserLayout(label, bounds);
  assert.deepEqual(calls, [
    ["browser_open", { label, url, ...bounds }],
    ["browser_surface_layout", { label, ...bounds, width: 800 }],
    ["browser_reload", { label }],
    ["browser_close", { label }],
  ]);
});
