const assert = require("node:assert/strict");
async function exercise(call) {
  const name = "MCP-test-" + Date.now();
  const args = {
    name,
    graph: { entityOperator: "AVG", direction: "TB" },
    addNodes: [
      { id: "a", title: "A", confidence: 0.8 },
      { id: "b", title: "B", confidence: 0.4 },
      { id: "j", kind: 9, junctor: true, gate: "MIN" },
      { id: "p1", title: "Result" },
    ],
    setEdges: [
      { from: "a", to: "j" },
      { from: "b", to: "j" },
      { from: "j", to: "p1" },
    ],
  };
  await assert.rejects(
    call("create_graph", {
      ...args,
      preview: true,
      addNodes: args.addNodes.map((n) =>
        n.id === "p1" ? { ...n, confidence: 0.5 } : n,
      ),
    }),
    /p1 field confidence.*incoming edges.*Omit confidence/,
  );
  await assert.rejects(
    call("create_graph", {
      ...args,
      preview: true,
      addNodes: [{ id: "x", title: "X", gate: "MIN" }],
    }),
    /x field gate=MIN.*entityOperator/,
  );
  const { path, revision } = await call("create_graph", args);
  assert(path.endsWith(name + ".shclogic"));
  const key = { path, revision };
  const { graph } = await call("read_graph", { path });
  assert(!("dir" in graph || "defaultGate" in graph));
  assert(!("conf" in graph.nodes[0] || "on" in graph.nodes[0]));
  assert.equal(graph.entityOperator, "AVG");
  assert.equal(graph.direction, "TB");
  assert.equal(graph.nodes[2].gate, "MIN");
  const n = graph.nodes[3];
  assert.equal(n.source, "computed");
  assert.equal(n.confidence, 0.4);
  assert(!("conf" in n || "on" in n));
  assert(!(await call("read_graph", { path, summary: true })).classes);
  const scores = await call("read_graph", { path, mode: "scores" });
  assert.equal(scores.scores[3].source, "computed");
  assert.equal(scores.scores[0].source, "manual");
  const preview = await call("edit_graph", {
    ...key,
    preview: true,
    updateNodes: [{ id: "b", confidence: 1 / 3 }],
  });
  assert.equal(preview.scores[3].value, 0.333333);
  assert.equal(preview.graph.nodes[3].confidence, 0.333333);
  assert(!scores.graph && scores.scores.length === 4);
  const rename = { ...key, newName: name + "-renamed" };
  assert.equal((await call("rename_graph", rename)).saved, false);
  await assert.rejects(
    call("rename_graph", { ...rename, newName: "../bad" }),
    /Invalid/,
  );
  await assert.rejects(
    call("delete_graph", { ...key, preview: false }),
    /Confirmation/,
  );
  const renamed = await call("rename_graph", {
    ...rename,
    preview: false,
    confirm: path,
  });
  assert(renamed.saved);
  const target = { path: renamed.newPath, revision };
  assert.equal((await call("delete_graph", target)).saved, false);
  assert(
    (
      await call("delete_graph", {
        ...target,
        preview: false,
        confirm: target.path,
      })
    ).saved,
  );
  await assert.rejects(call("read_graph", { path: target.path }), /not found/);
  console.log(
    "MCP graph lifecycle, operators, diagnostics and read modes passed",
  );
}
module.exports = exercise;
if (require.main === module) {
  require.cache[require.resolve("./settings")] = {
    loaded: true,
    exports: { destination: async () => "" },
  };
  const { dispatch } = require("./mcp-graph"),
    { base } = require("./domains");
  const files = new Map();
  const vault = {
    getFiles: () => [...files.values()],
    getAvailablePath: (s, e) => s + "." + e,
    create: async (path, text) =>
      files.set(path, {
        path,
        text,
        extension: "shclogic",
        stat: { mtime: 0 },
      }),
    read: async (f) => f.text,
    cachedRead: async (f) => f.text,
    adapter: { exists: async (path) => files.has(path) },
    getAbstractFileByPath: (path) => files.get(path),
    trash: async (f, system) => {
      assert.equal(system, false);
      files.delete(f.path);
    },
  };
  const p = {
    settings: { mcpMode: "edit", titleLinks: true },
    mcp: { running: true },
    app: {
      vault,
      workspace: { getLeavesOfType: () => [], getActiveFile: () => null },
      fileManager: {
        renameFile: async (f, path) => {
          files.delete(f.path);
          f.path = path;
          files.set(path, f);
        },
      },
    },
  };
  const call = (name, args) => dispatch(p, name, args, base);
  async function protections() {
    const { path, revision } = await call("create_graph", { name: "Original" });
    const key = { path, revision };
    const commit = { ...key, preview: false, confirm: path };
    const other = await call("create_graph", { name: "Other" });
    await assert.rejects(
      call("rename_graph", { ...commit, newName: "Other" }),
      /already exists/,
    );
    await assert.rejects(
      call("delete_graph", {
        ...commit,
        revision: other.revision.replace(/^./, revision[0] === "a" ? "b" : "a"),
      }),
      /Revision conflict/,
    );
    files.get(other.path).text = JSON.stringify({
      nodes: [{ graphInput: { path } }],
    });
    assert.deepEqual((await call("delete_graph", key)).references, [
      other.path,
    ]);
    await assert.rejects(
      call("delete_graph", commit),
      /Dependent graph inputs/,
    );
    p.settings.mcpMode = "read";
    assert.equal((await call("delete_graph", key)).saved, false);
    await assert.rejects(call("delete_graph", commit), /Editing disabled/);
    assert.equal(files.size, 2);
    console.log(
      "MCP revision, overwrite, graph references and read-only checks passed",
    );
  }
  exercise(call)
    .then(protections)
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    });
}
