const dagre = require("@dagrejs/dagre"),
  assert = require("node:assert/strict"),
  layout = require("./layout");
const { crossings, clear } = require("./crossings");
for (const dir of ["TB", "BT", "LR", "RL"]) {
  const ids = ["min", "avg", "out", "ref", "note", "goal"],
    edges = [
      ["min", "out"],
      ["avg", "ref"],
      ["out", "goal"],
    ];
  for (let i = 0; i < 5; i++) {
    const parent = "p" + i;
    ids.push(parent);
    edges.push([parent, "min"], [parent, "avg"]);
    for (let j = 0; j < [8, 5, 4, 5, 5][i]; j++) {
      const leaf = parent + "_" + j;
      ids.push(leaf);
      edges.push([leaf, parent]);
    }
  }
  const graph = { dir, nodes: ids.map((id) => ({ id })), edges };
  let prev;
  for (let step = 0; step < 4; step++) {
    graph.display = { twoSided: step >= 2 };
    if (step === 2) prev = null;
    const g = new dagre.graphlib.Graph({ compound: true })
      .setGraph({
        ranksep: dir.includes("L") ? 120 : 74,
        nodesep: 34,
        marginx: 60,
        marginy: 36,
      })
      .setDefaultEdgeLabel(() => ({}));
    ids.forEach((id, i) =>
      g.setNode(
        id,
        i < 2
          ? { width: 48, height: 48 }
          : { width: 202, height: id === "note" ? 310 : 82 + 15 * (i % 4) },
      ),
    );
    layout(g, graph, prev, !!prev);
    assert(g.graph().compact);
    for (const [a, b] of edges) {
      const line = g.edge(a, b);
      line.points = require("./edge-shape")
        .rounded(line.points)
        .split(" ")
        .map((pt) => {
          const [x, y] = pt.split(",").map(Number);
          return { x, y };
        });
    }
    if (step >= 2) assert.equal(crossings(g, edges), 0);
    else {
      assert(crossings(g, edges) <= 6);
      const axis = dir.includes("L") ? "x" : "y",
        sign = ["BT", "RL"].includes(dir) ? -1 : 1;
      for (const [a, b] of edges)
        assert((g.node(b)[axis] - g.node(a)[axis]) * sign > 0);
      assert((g.node("avg")[axis] - g.node("min")[axis]) * sign > 0);
    }
    assert.equal(
      crossings(
        g,
        edges.filter(([a]) => a.includes("_")),
      ),
      0,
    );
    for (const id of ids)
      for (const other of ids) {
        const a = g.node(id),
          b = g.node(other);
        if (a !== b)
          assert(
            Math.abs(a.x - b.x) >= (a.width + b.width) / 2 ||
              Math.abs(a.y - b.y) >= (a.height + b.height) / 2,
          );
      }
    for (const [a, b] of edges) {
      const pts = g.edge(a, b).points;
      const length = pts
        .slice(1)
        .reduce((s, p, i) => s + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);
      const direct = Math.hypot(
        pts.at(-1).x - pts[0].x,
        pts.at(-1).y - pts[0].y,
      );
      assert(length < direct * 1.5, dir + " excessive detour");
    }
    prev = new Map(ids.map((id) => [id, g.node(id)]));
    prev.routes = new Map();
    for (const [a, b] of edges) {
      const pts = g.edge(a, b).points;
      assert(clear(g, pts, a, b), dir + " blocked " + a + " " + b);
      assert(
        pts.every(
          (p) =>
            p.x >= 0 &&
            p.x <= g.graph().width &&
            p.y >= 0 &&
            p.y <= g.graph().height,
        ),
      );
      prev.routes.set(JSON.stringify([a, b]), pts);
    }
  }
}
console.log(
  "Shared inputs: four directions, variable card sizes, incremental rerender and bounds passed",
);
for (const dir of ["TB", "BT", "LR", "RL"]) {
  const ids = ["a", "b", "c", "d"],
    edges = [
      ["a", "d"],
      ["b", "c"],
    ];
  const g = new dagre.graphlib.Graph({ compound: true })
    .setGraph({ ranksep: 68, nodesep: 34, marginx: 60, marginy: 36 })
    .setDefaultEdgeLabel(() => ({}));
  const prev = new Map();
  ids.forEach((id, i) => {
    const box = { width: 100, height: 48 };
    g.setNode(id, box);
    const u = (["BT", "RL"].includes(dir) ? -1 : 1) * Math.floor(i / 2) * 300,
      v = (i % 2) * 250;
    prev.set(id, {
      ...box,
      ...(["TB", "BT"].includes(dir) ? { x: v, y: u } : { x: u, y: v }),
    });
  });
  layout(g, { dir, nodes: ids.map((id) => ({ id })), edges }, prev, true);
  assert.equal(crossings(g, edges), 0);
}
console.log("Reordered crossed incremental branches in four directions");
for (const dir of ["TB", "BT", "LR", "RL"]) {
  const ids = ["a", "b", "c", "d", "e", "min", "avg"];
  const edges = ids.slice(0, 5).flatMap((a) => [
    [a, "min"],
    [a, "avg"],
  ]);
  const g = new dagre.graphlib.Graph({ compound: true })
    .setGraph({ ranksep: 68, nodesep: 34, marginx: 60, marginy: 36 })
    .setDefaultEdgeLabel(() => ({}));
  ids.forEach((id) => g.setNode(id, { width: 120, height: 64 }));
  layout(g, { dir, nodes: ids.map((id) => ({ id })), edges });
  assert(crossings(g, edges) <= 4);
  for (const [a, b] of edges) assert(clear(g, g.edge(a, b).points, a, b));
}
console.log("Staggered routing passed for bare shared inputs");
