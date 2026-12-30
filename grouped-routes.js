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
  const joins = [],
    wires = [];
  for (const [a, b] of d.edges) {
    const original = g.edge(a, b);
    const from = index.get(u(g.node(a))),
      to = index.get(u(g.node(b)));
    const middle = ranks
      .slice(from + 1, to)
      .map((row) => original.points.find((p) => Math.abs(u(p) - row) < 0.01));
    if (
      middle.length &&
      middle.every(Boolean) &&
      middle.every((p) =>
        d.nodes.every((n) => {
          const box = g.node(n.id);
          return (
            Math.abs(u(box) - u(p)) > 0.01 ||
            Math.abs(v(box) - v(p)) > (h ? box.height : box.width) / 2 + 4
          );
        }),
      )
    ) {
      const parts = [];
      let source = ports.get(a);
      for (const point of [...middle, null]) {
        const target = point
          ? {
              box: { ...point, width: 0, height: 0 },
              depth: 0,
              n: {},
              ins: [],
              outs: [],
            }
          : ports.get(b);
        if (point) ports.set(Symbol(), target);
        const edge = { points: [] };
        parts.push(edge);
        wires.push(edge);
        const destination = {
          port: target,
          side: -1,
          next: source.box,
          limit: u(target.box) - rows.get(u(target.box)),
        };
        const task = {
          edge,
          port: source,
          side: 1,
          next: target.box,
          limit: u(source.box) + rows.get(u(source.box)),
          destination,
        };
        source.outs.push(task);
        target.ins.push(destination);
        tasks.push(task);
        source = target;
      }
      joins.push(() => {
        original.points = parts.flatMap((part, i) =>
          part.points.slice(i ? 1 : 0),
        );
      });
      continue;
    }
    wires.push(original);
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
  // Reserve inner lanes first so short incoming wires turn nearest their source.
  tasks.sort((a, b) => Math.abs(v(a.next) - a.x) - Math.abs(v(b.next) - b.x));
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

  const ends = new Map(
    tasks
      .filter((t) => t.destination)
      .map((t) => [t.edge, [t.port, t.destination.port]]),
  );
  // Score the complete routes, including siblings sharing a source or target.
  const { meet } = require("./crossings");

  if (wires.length <= 400)
    for (const { edge, destination, limit, x, start } of tasks) {
      if (!destination || edge.points.length !== 4) continue;
      const end = destination.start;
      const low = Math.min(x, destination.x),
        high = Math.max(x, destination.x);
      const nearby = wires.filter(
        (w) =>
          w !== edge &&
          w.points.some((p) => v(p) >= low - 8) &&
          w.points.some((p) => v(p) <= high + 8),
      );
      function cost(path) {
        let score = 0;
        for (const w of nearby) {
          const p = w.points;
          if (meet(path, p))
            score +=
              ends.get(w)?.[1] === ends.get(edge)[1] ||
              ends.get(w)?.[0] === ends.get(edge)[0]
                ? 8
                : 1;
          for (let i = 1; i < p.length; i++) {
            if (
              Math.abs(u(p[i]) - u(p[i - 1])) > 0.1 ||
              Math.abs(u(p[i]) - u(path[1])) >= 8
            )
              continue;
            if (
              Math.min(v(p[i]), v(p[i - 1])) < high &&
              Math.max(v(p[i]), v(p[i - 1])) > low
            )
              score += 4;
          }
        }
        return score;
      }
      let best = cost(edge.points);
      if (!best) continue;
      const gap = destination.limit - limit;
      const count = Math.min(32, Math.floor(gap / 8));
      for (let i = 1; i < count && best; i++) {
        const y = limit + (gap * i) / count;
        if (y - limit < 16 || destination.limit - y < 16) continue;
        const candidate = [start, xy(y, x), xy(y, destination.x), end];
        const score = cost(candidate);
        if (score < best) {
          edge.points = candidate;
          best = score;
        }
      }
    }
  // A single-wire move can be trapped between two occupied lanes.
  // Swap the bend levels together if this removes sibling intersections.
  const bundles = new Map();
  for (const t of tasks) {
    if (!t.destination || t.edge.points.length !== 4) continue;
    const key = t.destination.port;
    if (!bundles.has(key)) bundles.set(key, []);
    bundles.get(key).push(t);
  }
  for (const bundle of bundles.values()) {
    if (bundle.length < 2 || bundle.length > 32) continue;
    const conflicts = (a, b) => (meet(a, b) ? 1 : 0);
    for (const a of bundle)
      for (const b of bundle) {
        const p = a.edge.points,
          q = b.edge.points;
        if (a === b || a.limit !== b.limit || !meet(p, q)) continue;
        const move = (r, y) => [r[0], xy(y, v(r[1])), xy(y, v(r[2])), r[3]];
        const r = move(p, u(q[1])),
          s = move(q, u(p[1]));
        if (meet(r, s)) continue;
        const rest = bundle.filter((t) => t !== a && t !== b);
        const score = (x, y) =>
          rest.reduce(
            (n, t) =>
              n + conflicts(x, t.edge.points) + conflicts(y, t.edge.points),
            0,
          );
        if (score(r, s) > score(p, q)) continue;
        if (
          wires.some(
            (w) =>
              w !== a.edge &&
              w !== b.edge &&
              conflicts(r, w.points) + conflicts(s, w.points) >
                conflicts(p, w.points) + conflicts(q, w.points),
          )
        )
          continue;
        a.edge.points = r;
        b.edge.points = s;
      }
  }
  // Slide a single outgoing port along the card face. Keep the node,
  // neighbouring ports and the rest of the route fixed.
  if (wires.length <= 400)
    for (const { port, edge, destination } of tasks) {
      if (
        !destination ||
        port.n.junctor ||
        port.outs.length !== 1 ||
        edge.points.length !== 4
      )
        continue;
      const width = h ? port.box.height : port.box.width;
      if (width < 64) continue;
      const [a, b, c, e] = edge.points;
      if (Math.abs(v(c) - v(b)) < 40) continue;
      const occupied = [];
      for (const w of wires) {
        if (w === edge) continue;
        const p = w.points;
        for (let i = 1; i < p.length; i++) {
          const left = p[i - 1],
            right = p[i];
          if (Math.abs(v(left) - v(right)) > 1) continue;
          const overlap =
            Math.min(u(b), Math.max(u(left), u(right))) -
            Math.max(u(a), Math.min(u(left), u(right)));
          if (overlap > 12) occupied.push(v(left));
        }
      }
      const free = (x) => occupied.every((other) => Math.abs(x - other) >= 20);
      if (free(v(a))) continue;
      const away =
        Math.sign(
          v(a) -
            occupied.reduce((l, r) =>
              Math.abs(l - v(a)) < Math.abs(r - v(a)) ? l : r,
            ),
        ) || 1;
      for (const delta of [12, 20, 28, 36].flatMap((n) => [
        away * n,
        -away * n,
      ])) {
        const x = v(a) + delta;
        if (
          !free(x) ||
          Math.abs(delta) > width / 2 - 14 ||
          Math.abs(x - v(c)) < 16
        )
          continue;
        const candidate = [xy(u(a), x), xy(u(b), x), c, e];
        if (
          wires.some(
            (w) =>
              w !== edge &&
              meet(candidate, w.points) &&
              !meet(edge.points, w.points),
          )
        )
          continue;
        edge.points = candidate;
        break;
      }
    }
  for (const join of joins) join();
};
