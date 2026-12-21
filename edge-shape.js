// Sample short quadratic corners so the existing SVG polyline hit area,
// endpoint dragging, embeds and image export use the same visible shape.
function rounded(points) {
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1],
      b = points[i],
      c = points[i + 1];
    const ab = Math.hypot(b.x - a.x, b.y - a.y),
      bc = Math.hypot(c.x - b.x, c.y - b.y);
    const r = Math.min(12, ab * 0.36, bc * 0.36);
    if (
      r < 0.5 ||
      Math.abs((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)) < 0.01
    ) {
      out.push(b);
      continue;
    }
    for (let j = 0; j <= 5; j++) {
      const t = j / 5,
        p = ((1 - t) ** 2 * r) / ab,
        q = (t * t * r) / bc;
      out.push({
        x: b.x + p * (a.x - b.x) + q * (c.x - b.x),
        y: b.y + p * (a.y - b.y) + q * (c.y - b.y),
      });
    }
  }
  out.push(points.at(-1));
  return out.map((p) => p.x + "," + p.y).join(" ");
}
function arrow(box, count, dir) {
  const width = ["LR", "RL"].includes(dir) ? box.height : box.width;
  const half = Math.min(
    4.5,
    Math.max(1.8, (width * 0.33) / Math.max(1, count)),
  );
  const length = Math.min(10, Math.max(6, half * 2.5));
  return "M0 0 L-" + length + " -" + half + " L-" + length + " " + half + " Z";
}
module.exports = { rounded, arrow };
