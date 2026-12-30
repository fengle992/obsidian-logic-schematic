const assert = require("node:assert/strict");
const { library, build, snapshot, title } = require("./graph-templates");
const { setLanguage } = require("./i18n");
const { evaluate } = require("./logic");

for (const lang of ["zh", "en"]) {
  setLanguage(lang);
  assert.equal(title(), lang === "en" ? "Templates" : "模板选择");
  const items = library();
  assert.equal(items.length, 6);
  assert.equal(new Set(items.map(c => c.name)).size, 6);
  for (const [index, item] of items.entries()) {
    const graph = build(item);
    const ids = new Set(graph.nodes.map(n => n.id));
    assert.equal(ids.size, item.labels.length);
    assert.ok(build(item).nodes.every(n => !ids.has(n.id)));
    assert.equal(graph.edges.length, ids.size - 1);
    for (const [a,b] of graph.edges) assert.ok(ids.has(a) && ids.has(b) && a !== b);
    const output = graph.nodes.at(-1).id;
    const score = () => evaluate(graph).scores.get(output);
    assert.ok(Math.abs(score() - [0.6, 0.6, 0.8, 0.6, 2 / 3, 1][index]) < 1e-9, item.name);
    if (item.join) {
      Object.assign(graph.nodes[4], { conf: 0, on: false });
      assert.equal(score(), 0);
    }
  }
}
const original = { nodes: [{ timer: { start: 1, elapsed: 42 }, ai: { result: "private" }, note: "ref" }] };
const before = structuredClone(original);
assert.deepEqual(snapshot(original).nodes[0], { timer: { start: null, elapsed: 0 }, ai: {}, note: "ref" });
assert.deepEqual(original, before);
console.log("Template tests passed");
