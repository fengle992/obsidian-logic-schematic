const dagre = require("@dagrejs/dagre"),
  layout = require("./layout"),
  { crossings, clear } = require("./crossings");
const links = {
  A: "B",
  B: "E C D G L F",
  E: "MIN AC",
  AC: "AF AG AD AH AE",
  AF: "MIN",
  MIN: "P",
  AH: "AI AJ",
  AJ: "AK",
  G: "X K H I J OR",
  X: "AA Z Y",
  J: "T",
  OR: "T AB M",
  T: "V U",
  V: "W",
  L: "N M O",
};
const edges = Object.entries(links).flatMap(([to, list]) =>
  list.split(" ").map((from) => [from, to]),
);
const nodes = [...new Set(edges.flat())].map((id) => ({
  id,
  junctor: ["MIN", "OR"].includes(id),
}));
function draw(dir = "BT", bias = "balance") {
  const g = new dagre.graphlib.Graph({ compound: true })
    .setGraph({ ranksep: 68, nodesep: 27, marginx: 0, marginy: 0 })
    .setDefaultEdgeLabel(() => ({}));
  for (const n of nodes)
    g.setNode(
      n.id,
      n.junctor ? { width: 22, height: 22 } : { width: 70, height: 59 },
    );
  layout(g, { dir, bias, nodes, edges });
  return g;
}
const assert = require("node:assert/strict");
const { rounded } = require("./edge-shape");
for (const dir of ["TB", "BT", "LR", "RL"]) {
  const g = draw(dir),
    axis = dir.includes("L") ? "y" : "x";
  assert(g.graph().refined);
  for (const [a, b] of edges) {
    const e = g.edge(a, b);
    const visible = rounded(e.points)
      .split(" ")
      .map((p) => {
        const [x, y] = p.split(",").map(Number);
        return { x, y };
      });
    assert(clear(g, visible, a, b));
    e.points = visible;
  }
  assert.equal(crossings(g, edges), 0);
  for (const [a, b] of [
    ["A", "B"],
    ["AJ", "AK"],
    ["V", "W"],
  ])
    assert(Math.abs(g.node(a)[axis] - g.node(b)[axis]) < 1);
  const tips = edges
    .filter((e) => e[1] === "B")
    .map(([a, b]) => g.edge(a, b).points.at(-1)[axis])
    .sort((a, b) => a - b);
  assert(tips.slice(1).every((t, i) => t - tips[i] >= 8));
}
console.log(
  "36-node hierarchy: clear paths, six separate arrowheads and straight chains passed",
);

const native = draw("BT", "end");
assert(
  native.node("E").x < native.node("G").x &&
    native.node("G").x < native.node("L").x,
);
assert(
  Math.abs(native.graph().width / native.graph().height - 1301 / 893) < 0.12,
);
assert(
  native.node("E").y - native.node("B").y >
    (native.node("B").y - native.node("A").y) * 1.9,
);
