const { clear, meet } = require("./crossings");

// A rank spacer can push the first bend past the side of a grouped
// card, sending the wire away from its destination before doubling back.
module.exports = function trimDetours(g, d) {
  if (["IN", "OUT"].includes(d.dir)) return;
  const horizontal = ["LR", "RL"].includes(d.dir);
  const along = horizontal ? "x" : "y";
  const across = horizontal ? "y" : "x";
  const sign = ["BT", "RL"].includes(d.dir) ? -1 : 1;
  for (const [a, b] of d.edges) {
    const edge = g.edge(a, b);
    const old = edge.points;
    if (old.length < 3) continue;
    const [start, bend, next] = old;
    const offset = bend[across] - start[across];
    const turn = next[across] - start[across];
    if (
      Math.abs(offset) < 8 ||
      offset * turn >= 0 ||
      sign * (bend[along] - start[along]) < 6 ||
      sign * (next[along] - bend[along]) < 0
    )
      continue;
    const box = g.node(a);
    const depth = horizontal ? box.width : box.height;
    if (sign * (start[along] - box[along]) < depth / 2 - 0.01) continue;
    const corner = { ...bend, [across]: start[across] };
    const path = [start, corner, ...old.slice(2)];
    if (!clear(g, path.slice(0, 3), a, b)) continue;
    // Keep the existing route if trimming would introduce a crossing.
    if (
      d.edges.some(([c, e]) => {
        if (a === c && b === e) return false;
        const other = g.edge(c, e).points;
        return meet(path, other) && !meet(old, other);
      })
    )
      continue;
    edge.points = path;
  }
};
