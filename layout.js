const dagre = require("@dagrejs/dagre");
const opposite = { LR: "RL", RL: "LR", TB: "BT", BT: "TB" };
function layout(g, d, previous, increment) {
  if (require("./compact-inputs")(g, d)) return;
  if (d.nodes.some(n => n.group) && !["IN","OUT"].includes(d.dir))
    g.graph().ranksep = Math.max(g.graph().ranksep || 0, 144);
  const backs = d.edges.filter((e) => e[2]?.back);
  const forward = { ...d, edges: d.edges.filter((e) => !e[2]?.back) };
  forwardLayout(g, forward, previous, increment);
  require("./crossings").improve(g, forward, forwardLayout);
  require("./hierarchy")(g, forward);
  require("./trim-detours")(g, forward);
  require("./grouped-routes")(g, forward);
  const horizontal = ["LR", "RL"].includes(d.dir);
  backs.forEach(([a, b], i) => {
    const start = g.node(a),
      end = g.node(b),
      offset = 22 + i * 24;
    let points;
    if (horizontal) {
      const y = g.graph().height + offset;
      points = [
        { x: start.x, y: start.y + start.height / 2 },
        { x: start.x, y },
        { x: (start.x + end.x) / 2, y },
        { x: end.x, y },
        { x: end.x, y: end.y + end.height / 2 },
      ];
    } else {
      const x = g.graph().width + offset;
      points = [
        { x: start.x + start.width / 2, y: start.y },
        { x, y: start.y },
        { x, y: (start.y + end.y) / 2 },
        { x, y: end.y },
        { x: end.x + end.width / 2, y: end.y },
      ];
    }
    g.setEdge(a, b, { points });
  });
  if (backs.length)
    g.graph()[horizontal ? "height" : "width"] += backs.length * 24 + 32;
}
function forwardLayout(g, d, previous, increment) {
  if (!d.nodes.length) return;
  if (increment && require("./incremental")(g, d, previous)) return;
  const radial = ["OUT", "IN"].includes(d.dir);
  const flip = radial ? d.dir === "IN" : d.bias === "start";
  const dir = radial ? "TB" : d.dir || "TB";
  g.graph().rankdir = flip ? opposite[dir] : dir;
  if (d.bias === "start" || d.bias === "end") g.graph().ranker = "longest-path";
  for (const [a, b] of d.edges) g.setEdge(flip ? b : a, flip ? a : b);
  const opts = {};
  if (increment && previous && !d.nodes.some((n) => n.group)) {
    const axis = ["TB", "BT"].includes(dir) ? "left" : "top";
    opts.customOrder = (graph, normal) => {
      normal(graph);
      const layers = new Map();
      for (const id of graph.nodes()) {
        const pos = parseFloat(previous.get(id)?.style[axis]);
        if (!Number.isFinite(pos)) continue;
        const item = graph.node(id);
        if (!layers.has(item.rank)) layers.set(item.rank, []);
        layers.get(item.rank).push({ item, pos });
      }
      for (const layer of layers.values()) {
        const slots = layer.map((x) => x.item.order).sort((a, b) => a - b);
        layer
          .sort((a, b) => a.pos - b.pos)
          .forEach((x, i) => (x.item.order = slots[i]));
      }
    };
  }
  dagre.layout(g, opts);
  if (flip)
    for (const [a, b] of d.edges) {
      const edge = g.edge(b, a);
      edge.points.reverse();
      g.removeEdge(b, a);
      g.setEdge(a, b, edge);
    }
  if (radial) rings(g, d);
}
function rings(g, d) {
  const layers = new Map(),
    nodes = d.nodes.map((n) => g.node(n.id));
  for (const n of nodes) {
    const k = n.y;
    if (!layers.has(k)) layers.set(k, []);
    layers.get(k).push(n);
  }
  const rows = [...layers.keys()].sort((a, b) =>
    d.dir === "IN" ? b - a : a - b,
  );
  let r = 0,
    last = 0;
  rows.forEach((k, i) => {
    const row = layers.get(k).sort((a, b) => a.x - b.x),
      count = row.length;
    const radius = Math.max(
      ...row.map((n) => Math.hypot(n.width, n.height) / 2),
    );
    r = Math.max(
      i ? r + last + radius + (d.gap || 68) : 0,
      count > 1 ? (radius + 18) / Math.sin(Math.PI / count) : 0,
    );
    last = radius;
    row.forEach((n, j) => {
      const theta = (2 * Math.PI * j) / count - Math.PI / 2;
      n.x = r * Math.cos(theta);
      n.y = r * Math.sin(theta);
    });
  });
  const pad = 56,
    x = Math.min(...nodes.map((n) => n.x - n.width / 2)) - pad,
    y = Math.min(...nodes.map((n) => n.y - n.height / 2)) - pad;
  nodes.forEach((n) => {
    n.x -= x;
    n.y -= y;
  });
  g.graph().width = Math.max(...nodes.map((n) => n.x + n.width / 2)) + pad;
  g.graph().height = Math.max(...nodes.map((n) => n.y + n.height / 2)) + pad;
  for (const key of g.nodes()) {
    const children = g.children(key).map((id) => g.node(id));
    if (!children.length) continue;
    const l = Math.min(...children.map((n) => n.x - n.width / 2)) - 12,
      t = Math.min(...children.map((n) => n.y - n.height / 2)) - 28;
    const w = Math.max(...children.map((n) => n.x + n.width / 2)) + 12 - l,
      h = Math.max(...children.map((n) => n.y + n.height / 2)) + 12 - t;
    Object.assign(g.node(key), {
      x: l + w / 2,
      y: t + h / 2,
      width: w,
      height: h,
    });
  }
  function border(a, b) {
    const dx = b.x - a.x,
      dy = b.y - a.y,
      t = 0.5 / Math.max(Math.abs(dx) / a.width, Math.abs(dy) / a.height);
    return { x: a.x + dx * t, y: a.y + dy * t };
  }
  for (const [a, b] of d.edges) {
    const from = border(g.node(a), g.node(b)),
      to = border(g.node(b), g.node(a));
    g.edge(a, b).points = [
      from,
      { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
      to,
    ];
  }
}
module.exports = layout;
