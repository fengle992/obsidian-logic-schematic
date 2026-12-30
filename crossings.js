const dagre = require("@dagrejs/dagre");
const cross = (a, b, c) =>
  (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
function intersects(a, b, c, d) {
  if (
    Math.max(a.x, b.x) < Math.min(c.x, d.x) ||
    Math.max(c.x, d.x) < Math.min(a.x, b.x) ||
    Math.max(a.y, b.y) < Math.min(c.y, d.y) ||
    Math.max(c.y, d.y) < Math.min(a.y, b.y)
  )
    return false;
  return (
    cross(a, b, c) * cross(a, b, d) <= 0 && cross(c, d, a) * cross(c, d, b) <= 0
  );
}
function meet(p, q) {
  for (let i = 1; i < p.length; i++)
    for (let j = 1; j < q.length; j++)
      if (intersects(p[i - 1], p[i], q[j - 1], q[j])) return true;
  return false;
}
function crossings(g, edges) {
  const paths = edges.map(([a, b]) => g.edge(a, b).points);
  let count = 0;
  for (let i = 0; i < edges.length; i++) {
    const [a, b] = edges[i];
    for (let j = 0; j < i; j++) {
      const [c, d] = edges[j];
      if (a !== c && a !== d && b !== c && b !== d && meet(paths[i], paths[j]))
        count++;
    }
  }
  return count;
}
function clear(g, path, a, b) {
  for (const id of g.nodes()) {
    if (id === a || id === b) continue;
    const { x, y, width, height } = g.node(id),
      w = width / 2 + 4,
      h = height / 2 + 4;
    if (
      meet(path, [
        { x: x - w, y: y - h },
        { x: x + w, y: y - h },
        { x: x + w, y: y + h },
        { x: x - w, y: y + h },
        { x: x - w, y: y - h },
      ])
    )
      return false;
  }
  return true;
}
function improve(g, d, forward) {
  if (
    !d.edges.length ||
    d.edges.length > 240 ||
    d.nodes.length > 220 ||
    d.nodes.some((n) => n.group) ||
    ["IN", "OUT"].includes(d.dir)
  )
    return;
  let best = crossings(g, d.edges);
  if (!best) return;
  // Compare alternate stable insertion orders and the incremental placement.
  const cfg = g.graph();
  if (cfg.incremental || d.nodes.length <= 90) {
    const trial = new dagre.graphlib.Graph({ compound: true })
      .setGraph({ ...cfg, incremental: false, dx: 0, dy: 0 })
      .setDefaultEdgeLabel(() => ({}));
    const nodes = cfg.incremental ? d.nodes : [...d.nodes].reverse();
    for (const { id } of nodes) {
      const { width, height } = g.node(id);
      trial.setNode(id, { width, height });
    }
    forward(
      trial,
      { ...d, edges: cfg.incremental ? d.edges : [...d.edges].reverse() },
      null,
      false,
    );
    const count = crossings(trial, d.edges);
    if (count < best) {
      for (const { id } of d.nodes) Object.assign(g.node(id), trial.node(id));
      for (const [a, b] of d.edges) g.setEdge(a, b, trial.edge(a, b));
      Object.assign(cfg, trial.graph());
      best = count;
    }
  }
}
module.exports = { improve, crossings, clear, meet };
