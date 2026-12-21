const { parseRef, titleRefs } = require("./refs");
function confidence(value) {
  if (typeof value !== "string" && typeof value !== "number") return;
  const match = String(value)
    .trim()
    .match(/^([+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*([%％]?)$/i);
  if (!match) return;
  const n = Number(match[1]);
  if (!Number.isFinite(n) || n > 100) return;
  return match[2] || n > 1 ? n / 100 : n;
}
function fromProperties(props) {
  if (!props) return;
  for (const key of ["CL", "置信度"]) {
    const value = confidence(props[key]);
    if (value !== undefined) return { key, value };
  }
}
function resolveNotes(cache, source, d, titleLinks = false) {
  const refs = new Map();
  for (const n of d.nodes) {
    if (n.junctor || require("./ai-role").is(d,n)) continue;
    const targets = titleLinks ? titleRefs(n.title) : [];
    targets.push(parseRef(n.note));
    for (const ref of targets) {
      const path = ref?.target.split("#")[0];
      if (!path) continue;
      const file = cache.getFirstLinkpathDest(path, source);
      if (!file || file.extension !== "md") continue;
      const result = fromProperties(cache.getFileCache(file)?.frontmatter);
      if (result) {
        refs.set(n.id, { ...result, path: file.path });
        break;
      }
    }
  }
  return refs;
}
module.exports = { confidence, fromProperties, resolveNotes };

