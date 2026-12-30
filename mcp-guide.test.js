const assert = require("node:assert/strict");
const { promptFor } = require("./mcp-guide");
const plugin = {
  app: { vault: { adapter: { getBasePath: () => "C:/My Vault/笔记" } } },
  manifest: { dir: ".obsidian/plugins/logic-schematic" },
};
// Isolate the config builder from the Obsidian graph runtime.
require.cache[require.resolve("./mcp-graph")] = { loaded: true, exports: { dispatch() {} } };
const config = require("./mcp-bridge")(plugin).config();
const server = config.mcpServers["logic-schematic"];
const expected = structuredClone(config);
server.env = { TOKEN: "never-include" };
for (const lang of ["zh", "en"]) {
  const text = promptFor(config, lang);
  assert.match(text, /list_graphs/);
  assert.ok(!text.includes("never-include"));
  assert.deepEqual(
    JSON.parse(text.slice(text.lastIndexOf("\n{") + 1)),
    expected,
  );
}
console.log("MCP setup prompt passed");
