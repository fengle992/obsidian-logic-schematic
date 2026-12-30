const assert = require("node:assert/strict");
const { Monitor, manual, simulate, date } = require("./monitor");
const { evaluate } = require("./logic");
const ports = require("./ports");
const d = {
  version: 2,
  types: [{}, { builtin: ports.OUT }],
  nodes: ["a", "b", "out"].map((id, i) => ({
    id,
    title: id,
    kind: i === 2 ? 1 : 0,
    conf: [0.8, 0.4, 0][i],
    gate: "AVG",
  })),
  edges: [
    ["a", "out"],
    ["b", "out", { weight: 0.5 }],
  ],
};
const refs = new Map([["a", { value: 0.8 }]]);
const s = { d, refs, ...evaluate(d, refs) };
assert(!manual(s, d.nodes[0]));
assert(manual(s, d.nodes[1]));
assert(!manual(s, d.nodes[2]));
assert.equal(simulate(s, [["a", 1]]).get("out"), 0.725);
assert.equal(s.scores.get("out"), 0.625);
assert.equal(refs.get("a").value, 0.8);
const db = new Map(),
  path = "test.shclogic",
  key = ports.id(path, "out");
const app = {
  loadLocalStorage: (k) => db.get(k),
  saveLocalStorage: (k, v) => db.set(k, v),
};
const h = {
  samples: new Map([[path, s]]),
  results: new Map([
    [key, { state: true, confidence: 0.625, threshold: 0.5, title: "out" }],
  ]),
  app,
  plugin: { registerInterval: clearInterval },
};
const mon = new Monitor(h),
  now = Date.now();
mon.record(now);
mon.record(now);
assert.equal(db.get("ls-days:" + key).length, 1);
s.scores.set("out", 0.75);
mon.record(now);
assert.deepEqual(db.get("ls-days:" + key), [{ day: date(now), value: 0.75 }]);
assert.equal(mon.log.length, 1);
for (let i = 1; i <= 35; i++) mon.record(now + i * 86400000);
assert.equal(db.get("ls-days:" + key).length, 31);
app.vault = {
  getAbstractFileByPath: (p) => !p.endsWith(".md"),
  create: async (path, md) => {
    assert(md.includes("62.5%"));
    return { path };
  },
};
mon.report(true).then((file) => {
  assert(file.path.endsWith(".md"));
  console.log(
    "Dashboard simulation, controls, trend retention, events and snapshot passed",
  );
});
