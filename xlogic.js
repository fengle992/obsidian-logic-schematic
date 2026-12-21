const { tr } = require("./i18n");
const { classify, evaluate } = require("./logic");
const operators = {
  FuzzyAnd: "AND",
  FuzzyOr: "OR",
  FuzzyXor: "XOR",
  FuzzyExclusiveOr: "XOR",
  Sum: "SUM",
  SumProbabilities: "PROB",
  Product: "PRODUCT",
  Proportion: "VOTE",
  Complement: "COMP",
  Distributor: "DIST",
  Average: "AVG",
  Min: "MIN",
  Max: "MAX",
  Minimum: "MIN",
  Maximum: "MAX",
  Reciprocal: "RECIP",
  Negate: "NEG",
};
function parse(xml, types) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error(tr("不支持外部实体或 DTD"));
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const root = doc.documentElement,
    g = root.querySelector("decisionGraph logicGraph graph");
  if (root.tagName !== "flyingLogic" || !g || doc.querySelector("parsererror"))
    throw Error(tr("无法识别 Flying Logic 图文件"));
  const prop = (el, key) =>
    el.querySelector('attributes > attribute[key="' + key + '"]');
  const str = (el, key) => prop(el, key)?.textContent?.trim() || "";
  const attr = (el, key) => el?.getAttribute(key) || "";
  const op = (el, fallback) => {
    const key = attr(el, "class")
      .split(".")
      .pop()
      .replace(/VertexOperator$/, "");
    if (key && !operators[key]) throw Error(tr("未支持的运算符 ") + key);
    return operators[key] || fallback;
  };
  const settings = root.querySelector("displaySettings"),
    info = root.querySelector("documentInfo"),
    mapping = new Map();
  const d = {
    version: 2,
    types,
    defaultGate: op(root.querySelector("entityOperator"), "OR"),
    defaultJunctor: op(root.querySelector("defaultJunctorOperator"), "AND"),
    nodes: [],
    edges: [],
    meta: {
      title: attr(info, "title"),
      author: attr(info, "author"),
      description: attr(info, "comments"),
    },
    bias: ({start:"start",end:"end",balance:"balance"})[attr(settings,"bias").split(".").pop()] || "balance",
    dir:
      {
        bottomToTop: "BT",
        leftToRight: "LR",
        rightToLeft: "RL",
        topToBottom: "TB",
        innerToOuter: "OUT",
        outerToInner: "IN",
      }[attr(settings, "orientation").split(".").pop()] || "TB",
    display: {
      confidence: attr(settings, "confidenceVisible") === "true",
      weights: attr(settings, "edgeWeightsVisible") === "true",
      numbers: attr(settings, "noteNumbersVisible") === "true",
    },
  };
  for (const domain of root.querySelectorAll("domains > domain"))
    for (const cls of domain.querySelectorAll("entityClass")) {
      const c = cls.querySelector("colorRGB");
      const color = c
        ? "#" +
          ["red", "green", "blue"]
            .map((k) =>
              Math.min(255, Math.max(0, Math.round(+attr(c, k) * 255)))
                .toString(16)
                .padStart(2, "0"),
            )
            .join("")
        : "#7897ba";
      mapping.set(
        str(cls, "uuid"),
        types.push({
          domain: str(domain, "name") || tr("导入"),
          name: str(cls, "name") || tr("实体"),
          color,
        }) - 1,
      );
    }
  const groups = new Map();
  for (const el of g.querySelectorAll("vertices > vertex")) {
    const id = attr(el, "eid"),
      title = str(el, "title"),
      junctor = str(el, "type") === "junctor";
    if (el.hasAttribute("grouped")) {
      groups.set(id, {
        name: title || tr("分组 ") + id,
        members: attr(el, "grouped").split(/\s+/),
      });
      continue;
    }
    const cls = prop(el, "entityClass")?.querySelector("entityClass"),
      key = attr(cls, "uuid");
    if (cls && !mapping.has(key)) {
      const i = require("./domains").catalog.findIndex(
        (t) => t.en === attr(cls, "name"),
      );
      if (i >= 0) mapping.set(key, i);
    }
    if (cls && !mapping.has(key))
      mapping.set(
        key,
        types.push({
          domain: tr("原版内置"),
          name: attr(cls, "name") || tr("实体"),
          color: "#75a6d8",
        }) - 1,
      );
    const conf = prop(el, "confidence"),
      num = attr(conf, "class") === "java.lang.Double",
      value = num
        ? Number(conf.textContent)
        : Number(
            conf?.querySelector("fuzzyBoolean")?.getAttribute("true") ?? 0.5,
          );
    d.nodes.push({
      id,
      title: title || (junctor ? tr("连接点") : tr("实体 ") + id),
      kind: mapping.get(key) ?? 0,
      junctor,
      gate: op(
        prop(el, "forwardOperator"),
        junctor ? d.defaultJunctor : d.defaultGate,
      ),
      conf: value,
      numeric: num,
      on: value > 0.5,
      note: "",
      comment: str(el, "note"),
    });
  }
  const byId = new Map(d.nodes.map((n) => [n.id, n]));
  for (const [id, group] of groups)
    for (const member of group.members)
      if (byId.has(member)) byId.get(member).group = group.name;
  for (const e of g.querySelectorAll("edges > edge"))
    d.edges.push([
      attr(e, "source"),
      attr(e, "target"),
      {
        weight: Number(str(e, "weight") || 1),
        comment: str(e, "note"),
        back: str(e, "backEdge") === "true",
      },
    ]);
  classify(d);
  evaluate(d);
  return d;
}
module.exports = parse;
