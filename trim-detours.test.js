const assert = require("node:assert/strict");
const trim = require("./trim-detours");
for (const dir of ["TB", "BT", "LR", "RL"]) {
  const sign = ["BT", "RL"].includes(dir) ? -1 : 1;
  const point = (x, y) =>
    ["LR", "RL"].includes(dir) ? { x: y * sign, y: x } : { x, y: y * sign };
  const source = { ...point(183, 103), width: 92, height: 92 };
  const edge = {
    points: [
      point(141, 149),
      point(68, 193),
      point(462, 220),
      point(462, 248),
      point(510, 283),
    ],
  };
  const g = { nodes: () => ["a", "b"], node: () => source, edge: () => edge };
  const d = { dir, edges: [["a", "b"]] };
  trim(g, d);
  assert.deepEqual(edge.points[1], point(141, 193));
  assert.deepEqual(edge.points.at(-1), point(510, 283));
  edge.points[1] = point(68, 193);
  g.nodes = () => ["a", "b", "block"];
  g.node = (id) =>
    id === "block" ? { ...point(141, 172), width: 8, height: 8 } : source;
  trim(g, d);
  assert.deepEqual(edge.points[1], point(68, 193));
}
console.log("Four directions and blocked detours passed");
