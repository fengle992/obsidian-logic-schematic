const ai = require("./ai-role");
const trigger = require("./trigger");
const clock = require("./timer");
const ports = require("./ports");
const { isInput } = require("./dataview-input");
const { tr } = require("./i18n");
const ops = Object.entries({
  AND: "与 · 最小值",
  OR: "或 · 最大值",
  XOR: "异或 · 恰有一个",
  VOTE: "加权投票",
  SUM: "求和",
  PROB: "独立概率之和",
  PRODUCT: "乘积",
  RECIP: "倒数",
  NEG: "取负",
  COMP: "补数",
  MIN: "最小值",
  MAX: "最大值",
  AVG: "平均值",
  DIST: "分配器",
});
function classify(d) {
  const out = new Map(d.nodes.map((n) => [n.id, []])),
    seen = new Set();
  for (const e of [...d.edges].sort(
    (a, b) => Number(!!a[2]?.back) - Number(!!b[2]?.back),
  )) {
    const [a, b] = e,
      k = JSON.stringify([a, b]);
    if (!out.has(a) || !out.has(b) || a === b) throw Error(tr("无效连接"));
    if (seen.has(k)) throw Error(tr("已存在相同的连接"));
    seen.add(k);
    const queue = [b],
      visited = new Set();
    while (queue.length) {
      const x = queue.pop();
      if (visited.has(x)) continue;
      visited.add(x);
      if (x === a) break;
      queue.push(...out.get(x));
    }
    if (visited.has(a)) {
      e[2] ??= {};
      e[2].back = true;
    } else {
      out.get(a).push(b);
      if (e[2]) delete e[2].back;
    }
  }
}
function evaluate(d, overrides = new Map()) {
  const timers = new Map(),
    controls = new Map();
  const inputs = new Map(d.nodes.map((n) => [n.id, []])),
    index = new Map(d.nodes.map((n) => [n.id, n])),
    scores = new Map(),
    values = new Map(),
    numbers = new Set(),
    pending = new Set();
  if (inputs.size !== d.nodes.length) throw Error(tr("重复节点"));
  for (const [a, b, m] of d.edges) {
    if (!inputs.has(a) || !inputs.has(b)) throw Error(tr("连接无效"));
    if (ports.output(d, index.get(a))) throw Error(tr("输出端只能接收连接"));
    const target = index.get(b),
      driver = trigger.is(d, index.get(a));
    if (m?.back && (driver || trigger.is(d, target)))
      throw Error(tr("触发器控制线不能形成回路"));
    if (
      clock.isTimer(d, target) ||
      ports.input(d, target) ||
      isInput(d, target) ||
      (ports.output(d, target) && driver)
    ) {
      if (!driver) throw Error(tr("请通过触发器控制此端口"));
      if (!controls.has(b)) controls.set(b, []);
      controls.get(b).push(a);
      continue;
    }
    if (!m?.back) inputs.get(b).push([a, m?.weight ?? 1]);
  }
  function visit(id) {
    if (scores.has(id)) return scores.get(id);
    if (pending.has(id)) throw Error(tr("回路缺少回边"));
    pending.add(id);
    const n = index.get(id),
      ins = inputs.get(id),
      gate = n.gate || "OR";
    function signal(value) {
      scores.set(id, value);
      values.set(id, value !== null && value > 0.5);
      pending.delete(id);
      return value;
    }
    const drivers = controls.get(id);
    if (drivers) {
      const levels = drivers.map(visit);
      const level = levels.includes(0) ? 0 : levels.includes(null) ? null : 1;
      if (clock.isTimer(d, n)) {
        const now = overrides.now ?? Date.now();
        const timer = trigger.drive(
          n,
          level,
          overrides.get(id)?.runtime,
          now,
          drivers,
        );
        timers.set(id, timer);
        return signal(clock.effectiveState(n, timer, now).value);
      }
      if (level !== 1) return signal(level);
      if (overrides.pendingReads?.has(id) && overrides.get(id)?.waiting) {
        overrides.set(id, overrides.pendingReads.get(id)());
      }
      if (ports.output(d, n) && !ins.length) return signal(1);
    }
    if (ai.is(d, n) && !overrides.has(id))
      return signal(ai.value(n, ins.map(([a,w]) => [index.get(a),visit(a),w])));
    if (clock.isTimer(d, n) && !overrides.has(id)) {
      const value = clock.state(n).value;
      scores.set(id, value);
      values.set(id, !!value);
      pending.delete(id);
      return value;
    }
    if (overrides.has(id) || isInput(d, n) || ports.input(d, n)) {
      const value = overrides.get(id)?.value ?? null;
      scores.set(id, value);
      values.set(id, d.version >= 2 ? value > 0.5 : value >= 0.5);
      pending.delete(id);
      return value;
    }
    const v = ins.map(([a, w]) => {
      const val = visit(a);
      return val === null
        ? null
        : numbers.has(a)
          ? val * w
          : 0.5 + (val - 0.5) * w;
    });
    if (trigger.is(d, n)) return signal(trigger.test(n, v));
    const sum = v.reduce((x, y) => x + y, 0),
      den = ins.reduce((s, [, w]) => s + Math.abs(w), 0);
    let r = n.conf ?? Number(n.on);
    if (v.includes(null)) r = null;
    else if (v.length)
      switch (gate) {
        case "AND":
        case "MIN":
          r = Math.min(...v);
          break;
        case "OR":
        case "MAX":
          r = Math.max(...v);
          break;
        case "XOR": {
          const sorted = [...v].sort((a, b) => b - a);
          r = Math.min(sorted[0], 1 - (sorted[1] ?? 0));
          break;
        }
        case "VOTE":
          r = den ? 0.5 + (sum - v.length / 2) / den : 0.5;
          break;
        case "PRODUCT":
          r = v.reduce((a, b) => a * b, 1);
          break;
        case "PROB":
          r = 1 - v.reduce((a, b) => a * (1 - b), 1);
          break;
        case "RECIP":
          r = sum === 0 ? null : 1 / sum;
          break;
        case "NEG":
          r = -sum;
          break;
        case "COMP":
          r = 1 - sum;
          break;
        case "AVG":
          r = sum / v.length;
          break;
        case "SUM":
        case "DIST":
          r = sum;
          break;
        default:
          throw Error(tr("未知运算符 ") + gate);
      }
    if (!Number.isFinite(r)) r = null;
    if (ports.output(d, n)) {
      r = ins.length ? ports.sample(r, n).confidence : null;
      scores.set(id, r);
      values.set(id, ports.sample(r, n).state === true);
      pending.delete(id);
      return r;
    }
    if (r !== null && ["AND", "OR", "XOR", "VOTE"].includes(gate) && v.length)
      r = Math.max(0, Math.min(1, r));
    else if (
      n.numeric ||
      r < 0 ||
      r > 1 ||
      ["NEG", "RECIP"].includes(gate) ||
      ins.some(([a]) => numbers.has(a))
    )
      numbers.add(id);
    scores.set(id, r);
    values.set(id, r !== null && (d.version >= 2 ? r > 0.5 : r >= 0.5));
    pending.delete(id);
    return r;
  }
  d.nodes.forEach((n) => {
    if (
      typeof n.title !== "string" ||
      !Number.isInteger(n.kind) ||
      n.kind < 0 ||
      n.kind >= (d.types?.length ?? 9)
    )
      throw Error(tr("节点格式错误"));
    if (
      n.junctor &&
      (ai.is(d, n) || trigger.is(d, n) ||
        clock.isTimer(d, n) ||
        isInput(d, n) ||
        ports.input(d, n) ||
        ports.output(d, n))
    )
      throw Error(tr("节点格式错误"));
    visit(n.id);
  });
  return { inputs, scores, values, numbers, timers, controls };
}
module.exports = { ops, classify, evaluate };
