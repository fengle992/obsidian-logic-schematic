const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const {
  StdioClientTransport,
} = require("@modelcontextprotocol/sdk/client/stdio.js");
const assert = require("node:assert/strict");
const config = require("./mcp-config.json").mcpServers["logic-schematic"];
async function run() {
  const c = new Client({ name: "logic-schematic-smoke", version: "1.0.0" });
  try {
    await c.connect(new StdioClientTransport(config));
    const names = (await c.listTools()).tools.map((t) => t.name);
    console.log("tools", names);
    const call = async (name, args = {}, error = false) => {
      const res = await c.callTool({ name, arguments: args });
      if (error) {
        assert(res.isError);
        return res.content[0].text;
      }
      if (res.isError) throw Error(res.content[0].text);
      return res.structuredContent;
    };
    const list = await call("list_graphs");
    console.log("mode", list.mode, "count", list.graphs.length);
    const name = "OBLogic-MCP-test-" + Date.now();
    if (process.argv.includes("--read")) {
      assert.equal(list.mode, "read");
      assert.match(await call("create_graph", { name }, true), /disabled/);
      return;
    }
    if (process.argv.includes("--list")) return;
    assert.equal(list.mode, "edit");
    const created = await call("create_graph", {
      name,
      graph: { showConfidence: true },
      addNodes: [
        { id: "A", title: "条件", confidence: 0.8 },
        { id: "B", title: "结果" },
      ],
      setEdges: [{ from: "A", to: "B" }],
    });
    const { path, revision } = created;
    console.log("created", path);
    let g = await call("read_graph", { path });
    assert.equal(g.scores[1].value, 0.8);
    const scenario = await call("simulate_graph", {
      path,
      overrides: [{ id: "A", confidence: 0.25 }],
    });
    assert.equal(scenario.scores[1].after, 0.25);
    const batch = {
      path,
      revision,
      updateNodes: [{ id: "A", confidence: 0.5 }],
      addNodes: [{ id: "C", title: "测试目标", kind: 3 }],
      setEdges: [{ from: "B", to: "C" }],
    };
    assert.equal(
      (await call("edit_graph", { ...batch, preview: true })).saved,
      false,
    );
    assert.equal((await call("read_graph", { path })).revision, revision);
    const changed = await call("edit_graph", batch);
    assert.equal(changed.scores[2].value, 0.5);
    assert.match(await call("edit_graph", batch, true), /conflict/);
    assert.match(
      await call("read_graph", { path: "../outside.md" }, true),
      /not found/,
    );
    assert.match(
      await call(
        "edit_graph",
        {
          path,
          revision: changed.revision,
          updateNodes: [{ id: "B", confidence: 0.65 }],
        },
        true,
      ),
      /controlled/,
    );
    await call("open_graph", { path, nodeId: "A" });
    const saved = await call("edit_graph", {
      path,
      revision: changed.revision,
      updateNodes: [{ id: "A", confidence: 0.9 }],
      removeNodes: ["C"],
    });
    assert.equal(saved.nodes, 2);
    assert.equal(saved.scores[1].value, 0.9);
    g = await call("read_graph", { path });
    assert.equal(g.revision, saved.revision);
    console.log(
      "PASS simulate, preview, closed/open edits, focus, removal, stale revision & scope checks",
    );
  } finally {
    await c.close();
  }
}
run().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
