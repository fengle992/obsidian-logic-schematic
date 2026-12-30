const assert = require("node:assert/strict");
const route = require("./grouped-routes");
for (const dir of ["TB", "BT", "LR", "RL"]) {
  const sign = ["BT", "RL"].includes(dir) ? -1 : 1;
  const xy = (x, y) =>
    ["LR", "RL"].includes(dir) ? { x: y * sign, y: x } : { x, y: y * sign };
  const boxes = [0, 120, 240, 480, 600].map((x, i) => ({
    ...xy(x, i < 3 ? 0 : 240),
    width: 100,
    height: 100,
  }));
  const edges = [
    [0, 3],
    [1, 4],
  ];
  const paths = edges.map(([a, b]) => ({
    points: [
      xy(a * 120 + 50, 10),
      xy(-500, 90),
      xy(b * 120 + 120, 150),
      xy(b * 120 + 120, 190),
    ],
  }));
  route(
    { node: (i) => boxes[i], edge: (i) => paths[i] },
    { dir, nodes: boxes.map((_, id) => ({ id, group: "g" })), edges },
  );
  for (let i = 0; i < 2; i++) {
    assert.equal(paths[i].points.length, 4);
    assert.deepEqual(paths[i].points.at(-1), xy(480 + 120 * i, 190));
    assert.ok(
      paths[i].points.every(
        (p) => (["LR", "RL"].includes(dir) ? p.y : p.x) >= 0,
      ),
    );
    assert.deepEqual(paths[i].points[0], xy(i * 120, 50));
    assert.deepEqual(
      paths[i].points[1],
      xy(i * 120, i ? 50 + 280 / 3 : 50 + 140 / 3),
    );
  }
}
