import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

const source = path => readFileSync(new URL(path, import.meta.url), "utf8");

test("the desktop registers the commands used by the wiki clients", () => {
  const clients = readdirSync(new URL(".", import.meta.url)).filter(name => name.endsWith("-client.ts"));
  const invoked = new Set(clients.flatMap(name =>
    Array.from(source(name).matchAll(/\binvoke(?:<[^;]*?>)?\(\s*"(\w+)"/g), match => match[1])
  ));
  for (const command of ["search_directory", "gateway_send", "gateway_key_save", "gateway_control", "vault_run_undo", "new_window"]) {
    assert.ok(invoked.has(command), command);
  }
  assert.equal(invoked.has("agent_prompt"), false);
  const handlers = source("../../../src-tauri/src/lib.rs")
    .replaceAll("#[cfg(debug_assertions)]", "")
    .match(/generate_handler!\[([\s\S]*?)\]/)[1];
  const registered = handlers.split(",").map(entry => entry.trim().split("::").at(-1)).filter(Boolean);
  assert.deepEqual(new Set(registered), invoked);
});

test("ce-wiki has its own desktop identity and matching package versions", () => {
  const config = JSON.parse(source("../../../src-tauri/tauri.conf.json"));
  assert.equal(config.productName, "ce-wiki");
  assert.equal(config.identifier, "com.ce.wiki");
  assert.equal(config.app.windows[0].title, config.productName);
  for (const path of ["../../package.json", "../../../package.json"]) {
    assert.equal(JSON.parse(source(path)).version, config.version);
  }
});
