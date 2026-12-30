// Compound Dagre routes can leave a card sideways through its neighbours.
// Route the outer segments in the free strip beyond the entire rank.
module.exports = function groupedRoutes(g, d) {
  if (!d.nodes.some((n) => n.group) || ["IN", "OUT"].includes(d.dir)) return;
  const h = ["LR", "RL"].includes(d.dir),
    sign = ["BT", "RL"].includes(d.dir) ? -1 : 1;
  const u = (p) => sign * (h ? p.x : p.y),
    v = (p) => (h ? p.y : p.x);
  const xy = (a, b) => (h ? { x: sign * a, y: b } : { x: b, y: sign * a });
  const rows = new Map(),
    ports = new Map(),
    tasks = [];
  for (const n of d.nodes) {
    const box = g.node(n.id),
      depth = (h ? box.width : box.height) / 2;
    const key = u(box);
    rows.set(key, Math.max(rows.get(key) || 0, depth));
    ports.set(n.id, { box, depth, n, ins: [], outs: [] });
  }
  const ranks = [...rows.keys()].sort((a, b) => a - b);
  const index = new Map(ranks.map((r, i) => [r, i]));
  for (const [a, b] of d.edges) {
    const edge = g.edge(a, b),
      p = edge.points;
    const source = ports.get(a).box,
      target = ports.get(b).box;
    const adjacent =
      index.get(u(target)) === index.get(u(source)) + 1 &&
      u(target) - rows.get(u(target)) - u(source) - rows.get(u(source)) >= 24;
    if (!adjacent && p.length < 3) continue;
    let first;
    for (const side of [1, -1]) {
      const port = ports.get(side === 1 ? a : b),
        next = adjacent
          ? side === 1
            ? target
            : source
          : side === 1
            ? p[1]
            : p.at(-2);
      const row = u(port.box),
        limit = row + side * rows.get(row);
      if (side * (u(next) - limit) < 8) continue;
      const list = side === 1 ? port.outs : port.ins;
      const t = { port, edge, side, next, limit, list };
      if (adjacent) {
        if (side === 1) first = t;
        else first.destination = t;
      }
      list.push(t);
      if (!adjacent || side === 1) tasks.push(t);
    }
  }
  for (const port of ports.values())
    for (const list of [port.ins, port.outs]) {
      list.sort((a, b) => v(a.next) - v(b.next));
      const width = h ? port.box.height : port.box.width;
      list.forEach((t, i) => {
        const delta =
          (i - (list.length - 1) / 2) *
          Math.min(30, (width * 0.8) / list.length);
        t.x = v(port.box) + delta;
        const factor = port.n.junctor
          ? Math.sqrt(1 - ((2 * delta) / width) ** 2)
          : 1;
        t.start = xy(u(port.box) + t.side * port.depth * factor, t.x);
      });
    }
  // Between consecutive ranks there is no intervening card. Discard all
  // compound-group waypoints and use the actual ports for both ends.
  for (const t of tasks)
    if (t.destination) t.next = xy(t.destination.limit, t.destination.x);
  const strips = new Map();
  // Longer spans leave the source rank sooner, nested routes get separate lanes.
  tasks.sort((a, b) => Math.abs(v(b.next) - b.x) - Math.abs(v(a.next) - a.x));
  for (const t of tasks) {
    const { edge, side, next, limit, x, start } = t;
    const end = v(next);
    if (Math.abs(end - x) > 3) {
      const key = (t.destination ? "direct" : side) + ":" + limit;
      if (!strips.has(key)) strips.set(key, []);
      const lanes = strips.get(key);
      const low = Math.min(x, end),
        high = Math.max(x, end);
      let i = lanes.findIndex((l) =>
        l.every(([a, b]) => high + 6 < a || low > b + 6),
      );
      if (i < 0) {
        i = lanes.length;
        lanes.push([]);
      }
      lanes[i].push([low, high]);
      t.lane = i;
      t.lanes = lanes;
    }
  }
  for (const {
    edge,
    side,
    next,
    limit,
    x,
    start,
    lane,
    lanes,
    destination,
  } of tasks) {
    const path = [start];
    if (lanes) {
      const y = limit + ((u(next) - limit) * (lane + 1)) / (lanes.length + 1);
      path.push(xy(y, x), xy(y, v(next)));
    }
    if (destination) {
      if (!lanes)
        path.push(xy((limit + destination.limit) / 2, (x + destination.x) / 2));
      edge.points = [...path, destination.start];
    } else if (side === 1) edge.points.splice(0, 1, ...path);
    else edge.points.splice(-1, 1, ...path.reverse());
  }
};
