const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const dir = path.resolve(__dirname, "dist/logic-schematic");
for (const file of ["main.js"]) {
  const js = fs.readFileSync(path.join(dir, file), "utf8");
  assert.doesNotMatch(
    js,
    /sourceMappingURL=|\bdebugger;|console\.(debug|log|trace|info)\(/,
  );
  assert(!fs.existsSync(path.join(dir, file + ".map")));
}
const Module = require("node:module");
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "obsidian") return new Proxy({}, { get: () => class {} });
  return load.call(this, name, ...args);
};
try {
  assert.equal(
    typeof require(path.join(dir, "main.js")).prototype.onload,
    "function",
  );
} finally {
  Module._load = load;
}
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const {
  StdioClientTransport,
} = require("@modelcontextprotocol/sdk/client/stdio.js");
async function smoke() {
  const client = new Client({ name: "release-test", version: "1" });
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [path.join(dir, "main.js"), "--logic-schematic-mcp"],
      }),
    );
    assert.deepEqual(
      (await client.listTools()).tools.map((t) => t.name).sort(),
      [
        "create_graph",
        "delete_graph",
        "edit_graph",
        "list_graphs",
        "open_graph",
        "read_graph",
        "rename_graph",
        "simulate_graph",
      ],
    );
    console.log("Release bundle and MCP handshake passed");
  } finally {
    await client.close();
  }
}
smoke().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
