import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

function callServer(requests) {
  const child = spawnSync(process.execPath, [fileURLToPath(new URL("./dev-server.mjs", import.meta.url))], {
    cwd: new URL("../src-tauri/", import.meta.url),
    input: requests.map(request => JSON.stringify({ jsonrpc: "2.0", ...request }) + "\n").join(""),
    encoding: "utf8",
    timeout: 30000,
    maxBuffer: 32 * 1024 * 1024,
  });
  assert.equal(child.status, 0, child.error?.message ?? child.stderr);
  return child.stdout.trim().split("\n").map(line => JSON.parse(line));
}

test("dev MCP initializes and lists feedback tools from a nested workspace", () => {
  const requests = [
    { id: 1, method: "initialize", params: { protocolVersion: "2025-06-18",
      capabilities: {}, clientInfo: { name: "test", version: "1" } } },
    { method: "notifications/initialized" },
    { id: 2, method: "tools/list" },
    { id: 3, method: "ping" },
  ];
  const replies = callServer(requests);
  assert.deepEqual(replies.map(reply => reply.id), [1, 2, 3]);
  assert.equal(replies[0].result.serverInfo.name, "ce-wiki");
  const names = replies[1].result.tools.map(tool => tool.name);
  for (const name of ["app_status", "workspace", "ui_tree", "console", "screenshot"]) {
    assert.ok(names.includes(name), name);
  }
  assert.deepEqual(replies[2].result, {});
});

test("the live debug bridge protects feedback and returns wiki snapshots", {
  skip: process.env.CE_WIKI_TEST_LIVE !== "1",
}, async () => {
  const url = "http://127.0.0.1:1436/feedback";
  for (const token of ["", "Bearer invalid"]) {
    const response = await fetch(url, { headers: { Authorization: token }, redirect: "error" });
    assert.equal(response.status, 401);
  }
  const tools = ["app_status", "workspace", "ui_tree", "console"];
  if (process.platform === "win32") tools.push("screenshot");
  const replies = callServer(tools.map((name, id) => ({
    id, method: "tools/call", params: { name, arguments: { idPrefix: "wiki-" } },
  })));
  const content = replies.map(({ result }, i) => {
    assert.ok(!result.isError, tools[i] + " failed: " + (result.isError ? result.content[0].text : ""));
    return result.content[0];
  });
  const [status, workspace, tree, messages] = content.slice(0, 4).map(item => JSON.parse(item.text));
  assert.equal(status.running && status.ready, true);
  assert.ok(status.snapshotAgeMs != null && status.snapshotAgeMs < 2000);
  assert.ok(Array.isArray(workspace.openPaths));
  assert.ok(tree.count > 0 && tree.nodes.every(node => node.id.startsWith("wiki-")));
  assert.ok(Array.isArray(messages));
  if (process.platform === "win32") {
    const png = Buffer.from(content[4].data, "base64");
    assert.equal(content[4].mimeType, "image/png");
    assert.equal(png.toString("ascii", 1, 4), "PNG");
    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);
    assert.ok(width >= 400 && height >= 300, `Unexpected capture size ${width} x ${height}`);
  }
});
