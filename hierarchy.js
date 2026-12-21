// Refine a layered DAG without changing its ranks or the order within a rank.
// Each long edge reserves a narrow slot in every layer it passes through.
const { crossings, clear } = require("./crossings");
function pack(row, spacing) {
  const pools = [];
  let offset = 0;
  for (const n of row) {
    offset += n.w / 2;
    n.offset = offset;
    const pool = {
      sum: (n.aim - offset) * n.weight,
      weight: n.weight,
      items: [n],
    };
    while (pools.length) {
      const last = pools.at(-1);
      if (last.sum / last.weight <= pool.sum / pool.weight) break;
      pools.pop();
      pool.sum += last.sum;
      pool.weight += last.weight;
      pool.items.unshift(...last.items);
    }
    pools.push(pool);
    offset += n.w / 2 + spacing;
  }
  for (const pool of pools)
    for (const n of pool.items) n.v = n.offset + pool.sum / pool.weight;
}
module.exports = function refine(g, d) {
  const cfg = g.graph();
  if (
    cfg.incremental ||
    d.nodes.length > 220 ||
    d.edges.length > 240 ||
    !d.edges.length ||
    d.nodes.some((n) => n.group) ||
    ["IN", "OUT"].includes(d.dir)
  )
    return;
  const h = ["LR", "RL"].includes(d.dir),
    sign = ["BT", "RL"].includes(d.dir) ? -1 : 1;
  const u = (p) => sign * (h ? p.x : p.y),
    v = (p) => (h ? p.y : p.x);
  const nodes = new Map(),
    layers = new Map();
  for (const { id, junctor } of d.nodes) {
    const b = g.node(id);
    const n = {
      id,
      junctor,
      v: v(b),
      w: h ? b.height : b.width,
      height: h ? b.width : b.height,
      ins: [],
      outs: [],
    };
    nodes.set(id, n);
    if (!layers.has(u(b))) layers.set(u(b), []);
    layers.get(u(b)).push(n);
  }
  const levels = [...layers.keys()].sort((a, b) => a - b),
    rows = levels.map((key) => layers.get(key));
  rows.forEach((row, r) => row.forEach((n) => (n.r = r)));
  const routes = [];
  for (const [a, b] of d.edges) {
    const start = nodes.get(a),
      end = nodes.get(b),
      old = g.edge(a, b).points;
    if (end.r <= start.r) return;
    const chain = [start];
    for (let r = start.r + 1; r < end.r; r++) {
      const level = levels[r],
        i = old.findIndex((p) => u(p) >= level);
      if (i < 1) return;
      const l = old[i - 1],
        p = old[i];
      const slot = {
        r,
        v: v(l) + ((v(p) - v(l)) * (level - u(l))) / (u(p) - u(l)),
        w: 12,
        height: 0,
        ins: [],
        outs: [],
      };
      rows[r].push(slot);
      chain.push(slot);
    }
    chain.push(end);
    for (let i = 1; i < chain.length; i++) {
      chain[i - 1].outs.push(chain[i]);
      chain[i].ins.push(chain[i - 1]);
    }
    routes.push({ a, b, chain, old });
  }
  if (![...nodes.values()].some((n) => n.ins.length > 1 || n.outs.length > 1))
    return;
  // Dagre may reflect a whole tree. Choose the orientation most consistent
  // with the incoming edge sequence, without permuting connected branches.
  let preference = 0;
  for (const node of nodes.values()) {
    const list = node.ins.length > 1 ? node.ins : node.outs;
    for (let i = 1; i < list.length; i++)
      for (let j = 0; j < i; j++)
        preference += Math.sign(list[i].v - list[j].v);
  }
  if (preference < 0) for (const row of rows) for (const n of row) n.v = -n.v;
  const sep = cfg.nodesep ?? 34;
  for (const row of rows) row.sort((a, b) => a.v - b.v);
  // Alternate passes. A node with one parent should stay close to it,
  // while a collector belongs near the middle of its own children.
  for (let pass = 0; pass < 24; pass++) {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[pass % 2 ? rows.length - i - 1 : i];
      for (const n of row) {
        let sum = n.v * 0.08,
          weight = 0.08;
        for (const group of [n.ins, n.outs]) {
          if (!group.length) continue;
          const k =
            group.length === 1
              ? group[0].ins.length + group[0].outs.length <= 2
                ? 5
                : 1
              : group === n.ins
                ? 5
                : 2;
          sum += (k * group.reduce((s, m) => s + m.v, 0)) / group.length;
          weight += k;
        }
        n.weight = weight;
        n.aim = sum / weight;
      }
      pack(row, sep);
    }
  }
  // Snap unbranched runs, including the final conclusion, to one axis.
  for (const row of rows)
    for (const [i, n] of row.entries()) {
      if (n.ins.length !== 1 || n.ins[0].outs.length !== 1) continue;
      const anchor = n.ins[0].v,
        l = row[i - 1],
        r = row[i + 1];
      if (
        (!l || anchor - l.v >= (n.w + l.w) / 2 + sep) &&
        (!r || r.v - anchor >= (n.w + r.w) / 2 + sep)
      )
        n.v = anchor;
    }
  const pos = new Map(),
    before = crossings(g, d.edges);
  let min = Infinity,
    max = -Infinity,
    depth = 0;
  const gap = cfg.ranksep ?? 68;
  rows.forEach((row, r) => {
    const height = Math.max(...row.map((n) => n.height));
    if (r) {
      let spread = 0;
      for (const n of row)
        for (const m of n.ins) spread = Math.max(spread, Math.abs(n.v - m.v));
      depth += Math.max(
        gap * 0.56,
        Math.min(gap * 3.2, gap * 0.52 + spread * 0.27),
      );
    }
    for (const n of row) {
      min = Math.min(min, n.v - n.w / 2);
      max = Math.max(max, n.v + n.w / 2);
      n.u = depth + height / 2;
      for (const list of [n.ins, n.outs]) list.sort((a, b) => a.v - b.v);
    }
    depth += height;
  });
  const mx = cfg.marginx ?? 0,
    my = cfg.marginy ?? 0;
  const xy = (a, b) => {
    const t = sign === 1 ? a : depth - a;
    return { x: mx + (h ? t : b - min), y: my + (h ? b - min : t) };
  };
  for (const n of nodes.values()) {
    const box = g.node(n.id);
    pos.set(n.id, { x: box.x, y: box.y });
    Object.assign(box, xy(n.u, n.v));
  }
  function port(n, next, side) {
    const list = side === 1 ? n.outs : n.ins;
    const delta =
      (list.indexOf(next) - (list.length - 1) / 2) *
      Math.min(34, (n.w * 0.94) / list.length);
    const edge = n.junctor
      ? Math.sqrt(Math.max(0, 1 - ((2 * delta) / n.w) ** 2))
      : 1;
    return [n.u + ((side * n.height) / 2) * edge, n.v + delta];
  }
  for (const { a, b, chain } of routes) {
    const [su, sv] = port(chain[0], chain[1], 1),
      [tu, tv] = port(chain.at(-1), chain.at(-2), -1);
    const stem = Math.min(12, (tu - su) / 4);
    const pts = [xy(su, sv), xy(su + stem, sv)];
    for (const n of chain.slice(1, -1)) {
      const hh = Math.max(...rows[n.r].map((m) => m.height)) / 2;
      pts.push(xy(n.u - hh - 6, n.v), xy(n.u + hh + 6, n.v));
    }
    if (chain.length === 2) pts.push(xy((su + tu) / 2, (sv + tv) / 2));
    pts.push(xy(tu - stem, tv), xy(tu, tv));
    g.edge(a, b).points = pts;
  }
  if (
    crossings(g, d.edges) > before ||
    routes.some(({ a, b }) => !clear(g, g.edge(a, b).points, a, b))
  ) {
    for (const [id, p] of pos) Object.assign(g.node(id), p);
    for (const { a, b, old } of routes) g.edge(a, b).points = old;
    return;
  }
  cfg.width = (h ? depth : max - min) + 2 * mx;
  cfg.height = (h ? max - min : depth) + 2 * my;
  cfg.refined = true;
};
