// Place shared collectors on successive ranks. The long links pass on either
// side of the first collector in input order, then fan into the second one.
module.exports = function forwardSummaries({
  branches,
  chains,
  get,
  width,
  end,
  gap,
  sep,
  paths,
}) {
  const [main, other] = chains;
  const a = get(main[0]),
    b = get(other[0]),
    count = branches.length;
  const spans = chains.map((chain) =>
    Math.max(...chain.map((id) => get(id).w)),
  );
  const pitch = Math.max(
    (spans[0] + spans[1]) / 2 + sep,
    Math.min(width * 0.14, 300),
  );
  const center = width / 2;
  const first = end + Math.max(gap * 1.25, Math.min(300, width * 0.125));
  const band = Math.max(gap, Math.min(230, width * 0.09));
  const height = Math.max(b.h, main[1] ? get(main[1]).h : 0);
  const second = first + a.h + band + height / 2;
  const split = Math.floor(count / 2);
  a.v = center - pitch / 2;
  a.u = first + a.h / 2;
  b.v = center + pitch / 2;
  b.u = second;
  const mid = a.u;
  for (const [i, id] of branches.entries()) {
    const n = get(id),
      side = i < split ? -1 : 1,
      offset = Math.min(16, n.w * 0.19);
    const u = n.u + n.h / 2;
    const pin = (target) => {
      const dv =
        (i - (count - 1) / 2) * Math.min(22, (target.w * 0.82) / count);
      const radius = target.junctor
        ? Math.sqrt(1 - ((2 * dv) / target.w) ** 2)
        : 1;
      return [target.u - (target.h / 2) * radius, target.v + dv];
    };
    const [au, av] = pin(a),
      [bu, bv] = pin(b);
    const start = n.v - side * offset;
    paths.push([
      id,
      a.id,
      [
        [u, start],
        [u + 12, start],
        [(u + au) / 2, (start + av) / 2],
        [au - 13, av],
        [au, av],
      ],
    ]);
    const rank = side < 0 ? split - 1 - i : i - split;
    const x =
      a.v +
      side *
        (a.w / 2 +
          sep +
          rank * Math.max(26, Math.min(80, (width / count) * 0.23)));
    if (x < 0 || x > width) return null;
    const out = n.v + side * offset;
    paths.push([
      id,
      b.id,
      [
        [u, out],
        [u + 12, out],
        [first - 16, x],
        [mid, x],
        [first + a.h + 16, x],
        [bu - 13, bv],
        [bu, bv],
      ],
    ]);
  }
  let bottom = second + height / 2;
  for (const chain of chains) {
    for (let i = 1; i < chain.length; i++) {
      const prev = get(chain[i - 1]),
        n = get(chain[i]);
      n.v = prev.v;
      const from = prev.u + prev.h / 2;
      n.u = chain === main && i === 1 ? second : from + gap * 0.72 + n.h / 2;
      const to = n.u - n.h / 2;
      paths.push([
        prev.id,
        n.id,
        [
          [from, n.v],
          [(from + to) / 2, n.v],
          [to, n.v],
        ],
      ]);
      bottom = Math.max(bottom, n.u + n.h / 2);
    }
  }
  return {
    end: bottom,
    summaryStart: first,
    free: center - pitch / 2 - Math.max(...spans) / 2 - sep,
  };
};
