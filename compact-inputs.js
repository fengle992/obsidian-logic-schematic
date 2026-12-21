/** Compact a wide bank of independent input trees feeding common summaries.
 * Work along the flow axis u and the transverse axis v, then rotate once.
 * Reject unfamiliar topologies so complex graphs keep their normal layout.
 */
module.exports = function compact(g, d) {
  if (
    d.nodes.length < 4 ||
    d.nodes.some((n) => n.group) ||
    d.edges.some((e) => e[2]?.back) ||
    ["IN", "OUT"].includes(d.dir)
  )
    return false;
  const ids = d.nodes.map((n) => n.id),
    parents = new Map(ids.map((id) => [id, []])),
    kids = new Map(ids.map((id) => [id, []]));
  for (const [a, b] of d.edges) {
    parents.get(b).push(a);
    kids.get(a).push(b);
  }
  const sources = ids.filter(
    (id) => !parents.get(id).length && kids.get(id).length,
  );
  const simple =
    sources.length >= 2 && sources.every((id) => kids.get(id).length === 2);
  const branches = simple
    ? sources
    : ids.filter(
        (id) =>
          parents.get(id).length &&
          parents
            .get(id)
            .every((a) => !parents.get(a).length && kids.get(a).length === 1),
      );
  if (!branches.length || branches.length > 12) return false;
  const leaves = branches.flatMap((id) => parents.get(id));
  if (
    (!simple && (leaves.length < 10 || leaves.length < 2 * branches.length)) ||
    branches.some((id) => parents.get(id).length > 16)
  )
    return false;
  const heads = kids.get(branches[0]);
  if (
    heads.length > 2 ||
    branches.some(
      (id) =>
        kids.get(id).length !== heads.length ||
        !heads.every((h) => kids.get(id).includes(h)),
    )
  )
    return false;
  const seen = new Set([...branches, ...leaves]),
    chains = [];
  for (const head of heads) {
    if (parents.get(head).length !== branches.length) return false;
    const chain = [];
    for (let id = head; id !== undefined; id = kids.get(id)[0]) {
      if (
        seen.has(id) ||
        kids.get(id).length > 1 ||
        (id !== head && parents.get(id).length !== 1)
      )
        return false;
      seen.add(id);
      chain.push(id);
    }
    chains.push(chain);
  }
  const loose = ids.filter((id) => !seen.has(id));
  if (
    loose.length > 2 ||
    loose.some((id) => kids.get(id).length || parents.get(id).length)
  )
    return false;
  const cfg = g.graph(),
    horizontal = ["LR", "RL"].includes(d.dir),
    reverse = ["BT", "RL"].includes(d.dir);
  const boxes = new Map(
    d.nodes.map(({ id, junctor }) => {
      const n = g.node(id);
      return [
        id,
        {
          id,
          junctor,
          w: horizontal ? n.height : n.width,
          h: horizontal ? n.width : n.height,
        },
      ];
    }),
  );
  const get = (id) => boxes.get(id),
    gap = cfg.ranksep ?? 68,
    sep = cfg.nodesep ?? 34;
  const rowsGap = 18,
    paths = [];
  let width, end;
  if (
    chains.length === 2 &&
    branches.length >= 2 &&
    (branches.length > 8 || d.display?.twoSided)
  ) {
    const plan = require("./parallel-summaries")({
      branches,
      parents,
      chains,
      loose,
      get,
      gap,
      sep,
      paths,
    });
    if (!plan) return false;
    ({ width, end } = plan);
  } else {
    width = 0;
    let depth = 0;
    const blocks = branches.map((id) => {
      const inputs = parents.get(id).map(get),
        rows = [];
      if (inputs.length % 2) rows.push([inputs[0]]);
      for (let i = inputs.length % 2; i < inputs.length; i += 2)
        rows.push(inputs.slice(i, i + 2));
      const channel = Math.max(56, rows.length * 18 + 12);
      const w = !inputs.length
        ? get(id).w
        : Math.max(
            get(id).w,
            2 * Math.max(...inputs.map((b) => b.w)) + channel,
          );
      const height =
        rows.reduce(
          (s, row) => s + Math.max(...row.map((b) => b.h)) + rowsGap,
          0,
        ) - rowsGap;
      depth = Math.max(depth, height);
      const v = width + w / 2;
      width += w + sep;
      return { root: get(id), rows, channel, v };
    });
    width -= sep;
    const rootH = Math.max(...branches.map((id) => get(id).h));
    const axis = depth + (simple ? 0 : gap) + rootH / 2;
    for (const { root, rows, channel, v } of blocks) {
      root.u = axis;
      root.v = v;
      let bottom = depth;
      for (let i = rows.length - 1; i >= 0; i--) {
        const row = rows[i],
          height = Math.max(...row.map((b) => b.h));
        row.forEach((b, j) => {
          if (row.length === 1) {
            b.u = bottom - height / 2;
            b.v = v;
            const start = b.u + b.h / 2,
              end = root.u - root.h / 2;
            paths.push([
              b.id,
              root.id,
              [
                [start, v],
                [(start + end) / 2, v],
                [end, v],
              ],
            ]);
            return;
          }
          const side = j ? 1 : -1;
          b.u = bottom - height / 2;
          b.v = v + (side * (channel + b.w)) / 2;
          const start = v + (side * channel) / 2;
          const lane = v + side * (5 + 8 * i);
          const port =
            v +
            side *
              Math.min(
                root.w * 0.44,
                (i + 1) * Math.min(14, (root.w * 0.43) / rows.length),
              );
          const end = root.u - root.h / 2;
          paths.push([
            b.id,
            root.id,
            [
              [b.u, start],
              [b.u, lane],
              [end - gap * 0.5, lane],
              [end - 13, port],
              [end, port],
            ],
          ]);
        });
        bottom -= height + rowsGap;
      }
    }
    end = axis + rootH / 2;
    chains.sort((a, b) => b.length - a.length);
    let free, summaryStart;
    if (chains.length === 2 && branches.length >= 2) {
      const plan = require("./forward-summaries")({
        branches,
        chains,
        get,
        width,
        end,
        gap,
        sep,
        paths,
      });
      if (!plan) return false;
      ({ end, free, summaryStart } = plan);
    } else {
      const spans = chains.map((chain) =>
        Math.max(...chain.map((id) => get(id).w)),
      );
      const pitch =
        chains.length === 2
          ? Math.max(
              (spans[0] + spans[1]) / 2 + sep,
              Math.min(width * 0.24, 500),
            )
          : 0;
      summaryStart = end + Math.max(gap, Math.min(width * 0.095, 225));
      chains.forEach((chain, k) => {
        const v = width / 2 + (k - 0.5) * pitch;
        let top = summaryStart;
        for (const [i, id] of chain.entries()) {
          const b = get(id);
          b.v = v;
          b.u = top + b.h / 2;
          if (!i) {
            branches.forEach((src, index) => {
              const a = get(src),
                sv =
                  a.v +
                  (k - 0.5) * (chains.length - 1) * Math.min(48, a.w * 0.5);
              const tv =
                v + ((index + 0.5) / branches.length - 0.5) * b.w * 0.78;
              const u = a.u + a.h / 2;
              paths.push([
                src,
                id,
                [
                  [u, sv],
                  [u + 10, sv],
                  [(u + top) / 2, (sv + tv) / 2],
                  [top - 14, tv],
                  [top, tv],
                ],
              ]);
            });
          } else {
            paths.push([
              chain[i - 1],
              id,
              [
                [top - gap, v],
                [top - gap / 2, v],
                [top, v],
              ],
            ]);
          }
          end = Math.max(end, top + b.h);
          top += b.h + gap;
        }
      });
      free = width / 2 - pitch / 2 - Math.max(0, ...spans) / 2 - sep;
    }
    for (const [i, id] of loose.entries()) {
      const b = get(id);
      if (b.w > free) return false;
      b.v = i ? width - b.w / 2 : b.w / 2;
      b.u = summaryStart + b.h / 2;
      end = Math.max(end, summaryStart + b.h);
    }
  }
  if (
    [...boxes.values()].some(
      (b) => b.v - b.w / 2 < -0.01 || b.v + b.w / 2 > width + 0.01,
    )
  )
    return false;
  const mx = cfg.marginx ?? 0,
    my = cfg.marginy ?? 0;
  const xy = (u, v) => {
    const a = reverse ? end - u : u;
    return { x: mx + (horizontal ? a : v), y: my + (horizontal ? v : a) };
  };
  for (const b of boxes.values()) Object.assign(g.node(b.id), xy(b.u, b.v));
  for (const [a, b, pts] of paths)
    g.setEdge(a, b, {
      points: pts.map((p) => xy(...p)),
    });
  cfg.width = (horizontal ? end : width) + 2 * mx;
  cfg.height = (horizontal ? width : end) + 2 * my;
  cfg.compact = true;
  return true;
};
