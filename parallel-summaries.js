/**
 * A two-sided planar embedding of K(n,2) with attached input trees.
 * Each tree owns a strip. The two sets of summary edges occupy disjoint
 * half-planes, with ordered entry ports at both ends of the strip stack.
 */
module.exports = function parallelSummaries({
  branches,
  parents,
  chains,
  loose,
  get,
  gap,
  sep,
  paths,
}) {
  const rows = branches.map((id) => ({
    root: get(id),
    inputs: parents.get(id).map(get),
  }));
  const space = Math.min(20, sep),
    band = Math.max(46, gap * 0.62);
  let end = 0,
    half = 0;
  for (const { root, inputs } of rows) {
    // Stagger unusually wide banks. The rear row uses gaps in the front
    // row, so every leaf keeps a separate, ordered path to its root.
    const stagger = inputs.length >= 7;
    const cell = Math.max(...inputs.map((b) => b.w)) + space;
    const span = !inputs.length
      ? 0
      : stagger
        ? (cell * (inputs.length + 1)) / 2
        : inputs.reduce((w, b) => w + b.w + space, -space);
    half = Math.max(half, span / 2, root.w / 2);
    const rowHeight = Math.max(0, ...inputs.map((b) => b.h));
    const baseline = end + rowHeight + (stagger ? rowHeight + 20 : 0);
    const top =
      baseline +
      (inputs.length ? Math.max(band, Math.min(108, span * 0.088)) : 0);
    root.u = top + root.h / 2;
    root.v = 0;
    let v = -span / 2;
    inputs.forEach((b, i) => {
      b.v = stagger ? ((i - (inputs.length - 1) / 2) * cell) / 2 : v + b.w / 2;
      const rear = stagger && i % 2 === 0;
      b.u = baseline - b.h / 2 - (rear ? rowHeight + 20 : 0);
      v += b.w + space;
      const port = ((i + 0.5) / inputs.length - 0.5) * root.w * 0.78;
      const bend = baseline + 9;
      paths.push([
        b.id,
        root.id,
        [
          [b.u + b.h / 2, b.v],
          [bend, b.v],
          [(bend + top - 14) / 2, (b.v + port) / 2],
          [top - 14, port],
          [top, port],
        ],
      ]);
    });
    end = top + root.h + sep;
  }
  end -= sep;
  const first = rows[0].root.u,
    last = rows.at(-1).root.u,
    center = (first + last) / 2;
  const fan = Math.max(135, Math.min(245, (last - first) * 0.18));
  if (chains.some((chain) => get(chain[0]).h / 2 > center)) return null;
  const limits = [];
  for (const [k, chain] of chains.entries()) {
    const sign = k ? 1 : -1;
    const head = get(chain[0]);
    const edge = half + space + fan;
    head.v = sign * (edge + head.w / 2);
    head.u = center;
    end = Math.max(end, center + head.h / 2);
    for (const [i, { root }] of rows.entries()) {
      const delta = ((i + 0.5) / rows.length - 0.5) * head.h * 0.82;
      const port = center + delta;
      const inset = head.junctor
        ? (head.w / 2) * (1 - Math.sqrt(1 - ((2 * delta) / head.h) ** 2))
        : 0;
      const start = (sign * root.w) / 2;
      const turn = rows[i].inputs.length
        ? [root.u, sign * (half + space)]
        : [(root.u + port) / 2, (start + sign * edge) / 2];
      paths.push([
        root.id,
        head.id,
        [
          [root.u, start],
          turn,
          [port, sign * (edge - 15)],
          [port, sign * (edge + inset)],
        ],
      ]);
    }
    const tail = chain.slice(1).map(get);
    const tailWidth = Math.max(0, ...tail.map((b) => b.w));
    const lane = edge + Math.max(head.w, tailWidth) / 2 + 10;
    let previous = head;
    for (const b of tail) {
      b.v = sign * lane;
      b.u = previous.u + previous.h / 2 + band + b.h / 2;
      const from = previous.u + previous.h / 2,
        to = b.u - b.h / 2;
      paths.push([
        previous.id,
        b.id,
        [
          [from, previous.v],
          [(from + to) / 2, (previous.v + b.v) / 2],
          [to, b.v],
        ],
      ]);
      end = Math.max(end, b.u + b.h / 2);
      previous = b;
    }
    limits.push(Math.max(edge + head.w, lane + tailWidth / 2));
  }
  // Detached notes use an empty corner outside the input strips.
  for (const [i, id] of loose.entries()) {
    const b = get(id),
      k = i ? 0 : 1;
    b.u = b.h / 2;
    const available =
      center - Math.max(...chains[k].map((id) => get(id).h)) / 2 - sep;
    if (b.h > available) b.u = end + sep + b.h / 2;
    const offset = half + space + fan + sep;
    limits[k] = Math.max(limits[k], offset + b.w);
    b.v = (k ? 1 : -1) * (limits[k] - b.w / 2);
    end = Math.max(end, b.u + b.h / 2);
  }
  for (const { inputs, root } of rows)
    for (const b of [...inputs, root]) b.v += limits[0];
  for (const id of [...chains.flat(), ...loose]) get(id).v += limits[0];
  for (const [, , pts] of paths) for (const pt of pts) pt[1] += limits[0];
  return { width: limits[0] + limits[1], end };
};
