const assert = require("node:assert/strict");
const { ops, evaluate, classify } = require("./logic");
const graph = {
  version: 2,
  nodes: ["a", "b", "c"].map((id, i) => ({
    id,
    kind: 0,
    title: id,
    conf: [0.8, 0.4, 0.5][i],
  })),
  edges: [
    ["a", "c"],
    ["b", "c"],
  ],
};
const expected = {
  AND: 0.4,
  OR: 0.8,
  XOR: 0.6,
  VOTE: 0.6,
  SUM: 1.2,
  PROB: 0.88,
  PRODUCT: 0.32,
  RECIP: 1 / 1.2,
  NEG: -1.2,
  COMP: -0.2,
  MIN: 0.4,
  MAX: 0.8,
  AVG: 0.6,
  DIST: 1.2,
};
for (const [gate] of ops) {
  graph.nodes[2].gate = gate;
  assert(
    Math.abs(evaluate(graph).scores.get("c") - expected[gate]) < 1e-10,
    gate,
  );
}
graph.nodes[2].gate = "OR";
graph.edges.push(["c", "a"]);
classify(graph);
assert.equal(graph.edges[2][2].back, true);
assert.equal(evaluate(graph).scores.get("c"), 0.8);
graph.edges.splice(0, 1);
classify(graph);
assert(!graph.edges[1][2].back);
graph.edges[0][2] = { weight: -1 };
assert.equal(evaluate(graph).scores.get("c"), 0.6);
graph.edges.push(["b", "c"]);
assert.throws(() => classify(graph));
console.log("14 operators, back edges, negative weights and duplicates passed");
const {
  confidence,
  fromProperties,
  resolveNotes,
} = require("./note-confidence");
for (const [input, result] of [
  [0, 0],
  [1, 1],
  [0.8, 0.8],
  [80, 0.8],
  ["80%", 0.8],
  ["1%", 0.01],
  ["0", 0],
  ["", undefined],
  [false, undefined],
  [-1, undefined],
  [101, undefined],
  [null, undefined],
])
  assert.equal(confidence(input), result);
assert.equal(fromProperties({ CL: 0, 置信度: 75 }).value, 0);
assert.equal(fromProperties({ CL: "bad", 置信度: 75 }).value, 0.75);
const sample = {
  version: 2,
  nodes: ["a", "b", "c"].map((id) => ({
    id,
    kind: 0,
    title: id,
    gate: "OR",
    conf: 0.2,
    note: id === "b" ? "[[Sample#Part|Alias]]" : "",
  })),
  edges: [
    ["a", "b"],
    ["b", "c"],
  ],
};
const cache = {
  getFirstLinkpathDest: (path) =>
    path === "Sample" ? { extension: "md", path: "Sample.md" } : null,
  getFileCache: () => ({ frontmatter: { CL: 0.8 } }),
};
assert.equal(
  evaluate(sample, resolveNotes(cache, "graph.shclogic", sample)).scores.get(
    "c",
  ),
  0.8,
);
assert.equal(evaluate(sample).scores.get("c"), 0.2);
assert.equal(sample.nodes[1].conf, 0.2);
console.log("Note confidence, precedence, propagation and fallback passed");
const { titleRefs } = require("./refs");
const mixed = "复盘 [[A#标题|说明]] 与 [[B]]";
assert.deepEqual(
  titleRefs(mixed).map((r) => [r.target, r.alias]),
  [
    ["A#标题", "说明"],
    ["B", ""],
  ],
);
const testGraph = { nodes: [{ id: "n", title: mixed }], edges: [] };
const testCache = {
  getFirstLinkpathDest: (path) => ({ extension: "md", path }),
  getFileCache: (f) => ({
    frontmatter: { CL: { A: 0, B: 0.45, C: 0.9 }[f.path] },
  }),
};
assert.equal(resolveNotes(testCache, "", testGraph, false).size, 0);
assert.equal(resolveNotes(testCache, "", testGraph, true).get("n").value, 0);
testGraph.nodes[0].note = "[[C]]";
assert.equal(resolveNotes(testCache, "", testGraph, true).get("n").value, 0);
assert.equal(resolveNotes(testCache, "", testGraph, false).get("n").value, 0.9);
testGraph.nodes[0].title = "[[Missing]] [[B]]";
assert.equal(resolveNotes(testCache, "", testGraph, true).get("n").value, 0.45);
testGraph.nodes[0].title = "[[Missing]]";
assert.equal(resolveNotes(testCache, "", testGraph, true).get("n").value, 0.9);
console.log("Title references and confidence priority passed");

{
  const { base, domains, builtin } = require("./domains");
  const legacy = base().slice(0, 9);
  legacy.push({ name: "Legacy", domain: "User", color: "#abcdef" });
  const types = base(legacy);
  assert.equal(types[9].name, "Legacy");
  assert.equal(builtin(types[9], 9), undefined);
  assert.deepEqual(base(types), types);
  assert.deepEqual(
    domains.map((d) => base().filter((t) => t.domain === d).length),
    [6, 7, 6, 5, 6, 4, 1, 1],
  );
  const saved = base().slice(0, 29);
  saved[3] = { ...saved[3], domain: "基于效果的计划", color: "#224466" };
  saved.push({ name: "自定义", domain: "私有", color: "#abcdef" });
  const upgraded = base(saved);
  assert.equal(upgraded[3].domain, "成果规划");
  assert.equal(upgraded[3].color, "#224466");
  assert.equal(saved[3].domain, "基于效果的计划");
  assert.deepEqual(upgraded[29], saved[29]);
  assert.deepEqual(base(upgraded), upgraded);
  assert.equal(legacy.length, 10);
  for (const [i, t] of base().entries()) assert(builtin(t, i).en);
  console.log("Domain catalog and custom type compatibility passed");
}

{
  const dv = require("./dataview-input"),
    types = require("./domains").base(),
    kind = types.findIndex((t) => t.builtin === dv.type);
  const n = {
    id: "dv",
    kind,
    title: "Signal",
    dataview: { source: '#team and "Work"', operator: "AVG" },
  };
  const app = {
    plugins: {
      plugins: {
        dataview: {
          api: {
            pages(source, origin) {
              assert.equal(source, n.dataview.source);
              assert.equal(origin, "test.shclogic");
              return [
                { CL: "40%", done: true },
                { 置信度: 80, done: false },
                { CL: "invalid" },
              ];
            },
          },
        },
      },
    },
    metadataCache: {},
  };
  const d = {
    version: 2,
    types,
    nodes: [n, { id: "r", kind: 0, title: "Output" }],
    edges: [["dv", "r"]],
  };
  const notes = dv.resolve(app, "test.shclogic", d, false);
  assert.equal(notes.get("dv").valid, 2);
  assert.equal(notes.get("dv").total, 3);
  assert(Math.abs(evaluate(d, notes).scores.get("r") - 0.6) < 1e-9);
  assert.equal(evaluate(d).scores.get("r"), null);
  assert.throws(() => evaluate({ ...d, edges: [["r", "dv"]] }));
  n.dataview.field = "done";
  assert.equal(dv.collect(app, "test.shclogic", n).value, 0.5);
  const expected = {
    AVG: 0.6,
    AND: 0.4,
    MIN: 0.4,
    MAX: 0.8,
    OR: 0.8,
    SUM: 1,
    PROB: 0.88,
    PRODUCT: 0.32,
    COUNT: 0.2,
    RATIO: 0.5,
  };
  for (const operator of dv.operators)
    assert(
      Math.abs(
        dv.aggregate([0.4, 0.8], { operator, target: 10, threshold: 0.6 }) -
          expected[operator],
      ) < 1e-8,
    );
  const native = {
    vault: {
      getMarkdownFiles: () => [{ path: "Work/A.md" }, { path: "Home/B.md" }],
    },
    metadataCache: {
      getFileCache: (f) => ({ frontmatter: { CL: "50%", tags: ["team"] } }),
    },
  };
  assert.equal(dv.collect(native, "", n).value, null);
  n.dataview = { source: '"Work"' };
  assert.equal(dv.collect(native, "", n).valid, 1);
  n.dataview.source = "#team";
  assert.equal(dv.collect(native, "", n).valid, 2);
  console.log(
    "Dataview source adapter, native sources, 10 aggregations and signal propagation passed",
  );
}

{
  const ports = require("./ports"),
    types = require("./domains").base();
  const out = {
    id: "out",
    title: "Status",
    kind: types.findIndex((t) => t.builtin === ports.OUT),
  };
  const normal = { id: "n", title: "Input", kind: 0, conf: 0.8 };
  const link = (path) => ({
    ...normal,
    kind: types.findIndex((t) => t.builtin === ports.IN),
    graphInput: { path, node: "out" },
  });
  const graph = (n, o = out) => ({
    version: 2,
    types,
    nodes: [n, o],
    edges: [["n", "out"]],
  });
  const run = (entries) =>
    ports.compute(new Map(entries), () => new Map(), evaluate);
  const get = (s, key) => s.get(ports.id(key, "out"));
  let r = run([
    ["c", graph(link("b"))],
    ["b", graph(link("a"))],
    ["a", graph(normal)],
  ]);
  assert.equal(get(r, "c").confidence, 0.8);
  assert.equal(get(r, "c").state, true);
  assert.equal(ports.sample(0.5, out).state, false);
  assert.equal(ports.sample(null, out).state, null);
  assert.equal(ports.sample(1.2, out).confidence, 1);
  const n = link("a");
  n.graphInput.mode = "state";
  assert.equal(
    get(
      run([
        ["b", graph(n)],
        ["a", graph(normal, { ...out, threshold: 0.9 })],
      ]),
      "b",
    ).confidence,
    0,
  );
  assert.equal(get(run([["b", graph(n)]]), "b").confidence, null);
  r = run([
    ["a", graph(link("b"))],
    ["b", graph(link("a"))],
    ["d", graph(normal)],
  ]);
  assert.equal(get(r, "a").error, "cycle");
  assert.equal(get(r, "b").confidence, null);
  assert.equal(get(r, "d").confidence, 0.8);
  assert.equal(
    evaluate({ ...graph(normal), edges: [] }).scores.get("out"),
    null,
  );
  assert.throws(() => evaluate({ ...graph(normal), edges: [["out", "n"]] }));
  console.log(
    "Output thresholds, cross-graph chains, cycles and missing sources passed",
  );
}

{
  const clock = require("./timer"),
    types = require("./domains").base();
  const n = {
    id: "t",
    title: "T",
    kind: types.findIndex((x) => x.builtin === clock.type),
    timer: { mode: "delay", delay: 2, on: 1, start: 1000 },
  };
  const d = {
    version: 2,
    types,
    nodes: [n, { id: "b", title: "B", kind: 0 }],
    edges: [["t", "b"]],
  };
  const read = (now) =>
    evaluate(
      d,
      require("./dataview-input").resolve(
        { metadataCache: {} },
        "",
        d,
        false,
        true,
        now,
      ),
    ).scores.get("b");
  assert.equal(read(2999), 0);
  assert.equal(read(3000), 1);
  assert.equal(read(8000), 1);
  n.timer = clock.command(n, "pause", 1700);
  assert.equal(clock.state(n, 9500).elapsed, 700);
  assert.equal(clock.state(n, 9500).next, null);
  n.timer = clock.command(n, "start", 9500);
  assert.equal(clock.state(n, 9500).next, 10800);
  n.timer = clock.command(n, "reset", 9600);
  assert.equal(read(999999), 0);
  n.timer = { mode: "pulse", delay: 2, on: 1, start: 1000 };
  assert.deepEqual(
    [2999, 3000, 3999, 4000, 6000, 7000].map(read),
    [0, 1, 1, 0, 1, 0],
  );
  assert.throws(() => evaluate({ ...d, edges: [["b", "t"]] }));
  console.log(
    "Timer boundaries, pause/resume, reset and pulse propagation passed",
  );
}

{
  const types = require("./domains").base(),
    trigger = require("./trigger"),
    dv = require("./dataview-input");
  const node = (id, type) => ({
    id,
    title: id,
    kind: types.findIndex((t) => t.builtin === type),
  });
  const a = { id: "a", kind: 0, title: "A", conf: 0.8 },
    g = node("g", "Trigger"),
    t = node("t", "Timer"),
    o = node("o", "Signal Output"),
    i = node("i", "Dataview Input");
  t.timer = { mode: "delay", delay: 2 };
  const d = {
    types,
    nodes: [a, g, t, o, i],
    edges: [
      ["a", "g"],
      ["g", "t"],
      ["t", "o"],
      ["g", "i"],
    ],
  };
  let reads = 0,
    rt;
  const app = {
    metadataCache: {},
    plugins: {
      plugins: {
        dataview: {
          api: {
            pages() {
              reads++;
              return [{ CL: 75 }];
            },
          },
        },
      },
    },
  };
  function step(now, confidence) {
    a.conf = confidence;
    const refs = dv.resolve(app, "", d, false, true, now);
    refs.get("t").runtime = rt;
    const result = evaluate(d, refs);
    rt = result.timers.get("t");
    return ["g", "t", "o", "i"].map((id) => result.scores.get(id));
  }
  assert.deepEqual(step(0, 0.7), [0, 0, 0, 0]);
  assert.equal(reads, 0);
  assert.deepEqual(step(100, 0.8), [1, 0, 0, 0.75]);
  assert.equal(reads, 1);
  assert.equal(step(2000, 0.9)[1], 0);
  assert.equal(step(2100, 0.85)[2], 1);
  assert.equal(step(2200, 0.3)[2], 0);
  assert.equal(step(2300, 0.9)[2], 0);
  t.timer.release = "keep";
  step(3000, 0.9);
  step(3050, 0.2);
  assert.equal(step(5000, 0.2)[2], 1);
  d.edges = [
    ["a", "g"],
    ["g", "o"],
    ["a", "o"],
  ];
  assert.equal(step(6000, 0.7)[2], 0);
  assert.equal(step(7000, 0.9)[2], 0.9);
  assert.equal(trigger.test(g, [0.9, null]), null);
  assert.equal(
    trigger.test(
      { trigger: { combine: "OR", op: "lte", threshold: 0.2 } },
      [0.2, 0.6],
    ),
    1,
  );
  console.log(
    "Trigger threshold, conditional collection, timer transitions and output gating passed",
  );
}

{
  const { base, isSystem, templateDomains } = require("./domains");
  const types = base();
  assert.equal(types.filter(isSystem).length, 6);
  assert.equal(templateDomains(types).length, 5);
  assert(
    !templateDomains(
      types.map((t) => (isSystem(t) ? { ...t, domain: "renamed" } : t)),
    ).includes("renamed"),
  );
  assert(
    templateDomains([...types, { domain: "custom", name: "user" }]).includes(
      "custom",
    ),
  );
}

{
  const { collect } = require("./dataview-input");
  const n = { dataview: { operator: "TASKS", source: "[[Tasks]]" } };
  const listItems = [
    {},
    ...["x", " ", " ", " ", " "].map((task) => ({ task })),
  ];
  const app = {
    metadataCache: {
      getFirstLinkpathDest: () => ({ extension: "md" }),
      getFileCache: () => ({ listItems }),
    },
  };
  const value = () => collect(app, "graph.shclogic", n).value;
  assert.equal(value(), 0.2);
  listItems[2].task = "X";
  assert.equal(value(), 0.4);
  listItems.splice(1, 2);
  assert.equal(value(), 0);
  listItems.length = 0;
  assert.equal(value(), null);
  console.log("Task completion, unchecked and empty notes passed");
}

{
  const {extensions, isGraph} = require("./graph-files");
  assert.deepEqual(extensions, ["shclogic"]);
  assert(isGraph({extension:"shclogic"}));
  for (const extension of ["oblogic", "xlogic"]) assert(!isGraph({extension}));
}
