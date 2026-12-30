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
    const bend = paths[i].points[1];
    const depth = sign * (["LR", "RL"].includes(dir) ? bend.x : bend.y);
    assert.ok(depth > 50 && depth < 190);
    assert.deepEqual(bend, xy(i * 120, depth));
  }
  assert.equal(
    require("./crossings").meet(paths[0].points, paths[1].points),
    false,
  );
}

{
  const points = [
    { x: 0, y: 20 },
    { x: 40, y: 60 },
    { x: 120, y: 100 },
    { x: 180, y: 150 },
    { x: 200, y: 180 },
  ];
  const edge = { points };
  const boxes = [0, 1, 2].map((i) => ({
    x: i === 1 ? 300 : i * 100,
    y: i * 100,
    width: 40,
    height: 40,
  }));
  route(
    { node: (i) => boxes[i], edge: () => edge },
    {
      dir: "TB",
      nodes: boxes.map((_, id) => ({ id, group: "g" })),
      edges: [[0, 2]],
    },
  );
  assert.ok(edge.points.some((p) => p.x === 120 && p.y === 100));
  assert.ok(
    edge.points
      .slice(1)
      .every((p, i) => p.x === edge.points[i].x || p.y === edge.points[i].y),
  );
}

for (const dir of ["BT", "TB", "LR", "RL"]) {
  const horizontal = ["LR", "RL"].includes(dir);
  const sign = ["BT", "RL"].includes(dir) ? -1 : 1;
  const boxes = [0, 310, 570, 570].map((x, i) => {
    const y = i === 3 ? 400 * sign : 0;
    return {
      ...(horizontal ? { x: y, y: x } : { x, y }),
      width: 48,
      height: 48,
    };
  });
  const paths = [{ points: [] }, { points: [] }, { points: [] }];
  route(
    { node: (i) => boxes[i], edge: (i) => paths[i] },
    {
      dir,
      nodes: boxes.map((_, id) => ({ id, group: "g", junctor: id === 3 })),
      edges: [
        [0, 3],
        [1, 3],
        [2, 3],
      ],
    },
  );
  for (const [i, p] of paths.entries())
    for (const q of paths.slice(0, i))
      assert.equal(require("./crossings").meet(p.points, q.points), false);
}

{
  // A long wire passes within three pixels of the rightmost AND port.
  const boxes = [0, 200, 400, 818, 800, 100].map((x, i) => ({
    x,
    y: i < 4 ? 400 : 0,
    width: i === 4 ? 56 : 160,
    height: 48,
  }));
  const edges = [
    [0, 4],
    [1, 4],
    [2, 4],
    [3, 5],
  ];
  const paths = edges.map(() => ({ points: [] }));
  route(
    { node: (i) => boxes[i], edge: (i) => paths[i] },
    {
      dir: "BT",
      nodes: boxes.map((_, id) => ({ id, group: "g", junctor: id === 4 })),
      edges,
    },
  );
  for (const path of paths) assert.ok(path.points.length >= 3);
  assert.equal(boxes[3].x, 818);
  assert.ok(paths[3].points[0].x - paths[2].points.at(-1).x >= 20);
}
