const assert = require("node:assert/strict"),
  http = require("node:http");
const ai = require("./ai-role"),
  client = require("./ai-client"),
  { evaluate } = require("./logic"),
  types = require("./domains").base();
const kind = types.findIndex((x) => x.builtin === ai.type);
const d = {
  version: 2,
  types,
  nodes: ai
    .roles()
    .slice(0, 5)
    .map(([role, instruction], i) => ({
      id: String(i),
      title: role,
      kind,
      ai: { role, instruction, task: "test" },
    })),
  edges: [
    ["0", "1"],
    ["0", "2"],
    ["0", "3"],
    ["1", "4"],
    ["2", "4"],
    ["3", "4"],
    ["4", "out"],
  ],
};
d.nodes.push({ id: "out", kind: 0, title: "out", gate: "AND" });
async function test() {
  const ids = ai.plan(d, "4", true);
  assert.equal(ids.length, 5);
  assert.equal(evaluate(d).scores.get("out"), null);
  await assert.rejects(ai.run(d, ["4"], new Map(), () => assert.fail()));
  let active = 0,
    peak = 0,
    calls = 0;
  const run = async (ctx) => {
    calls++;
    active++;
    peak = Math.max(peak, active);
    if (ctx.role === d.nodes[4].title)
      assert.deepEqual(
        ctx.inputs.map((x) => x.answer),
        d.nodes.slice(1, 4).map((n) => n.title),
      );
    await new Promise((resolve) => setTimeout(resolve, 5));
    active--;
    return JSON.stringify({ text: ctx.role, confidence: 0.72 });
  };
  for (let i = 0; i < 2; i++) {
    const results = await ai.run(d, ids, new Map(), run);
    for (const [id, r] of results) d.nodes[+id].ai.result = r;
    assert.equal(evaluate(d).scores.get("out"), 0.72);
  }
  assert.equal(peak, 3);
  assert.equal(calls, 10);
  d.nodes[0].ai.task = "changed";
  assert.equal(evaluate(d).scores.get("out"), null);
  assert.throws(() => ai.parseAnswer('{"text":"x","confidence":9}'));
  for (const [name, { url }] of Object.entries(client.presets)) {
    assert.equal(client.providerFor(url), name);
    assert.equal(client.providerFor(url + "/chat/completions"), name);
    assert.equal(client.providerFor(url + ".invalid"), "custom");
  }
  assert.notEqual(
    client.secretId(client.endpoint(client.presets.OpenAI.url)),
    client.secretId(client.endpoint(client.presets.DeepSeek.url)),
  );
  assert.throws(() => client.endpoint("http://example.org"));
  assert.throws(() => client.endpoint("https://user:password@example.org"));
  const srv = http.createServer((req, res) => {
    assert.equal(req.url, "/v1/chat/completions");
    assert.equal(req.headers.authorization, "Bearer test");
    req.resume();
    req.on("end", () =>
      res.end(
        JSON.stringify({
          choices: [
            { message: { content: '{"text":"ok","confidence":0.81}' } },
          ],
        }),
      ),
    );
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  try {
    const cfg = {
      aiModel: "local",
      aiUrl: "http://127.0.0.1:" + srv.address().port + "/v1",
    };
    const raw = await client.ask(cfg, "test", { task: "test" });
    assert.equal(ai.parseAnswer(raw).confidence, 0.81);
    const cancel = new AbortController();
    cancel.abort();
    await assert.rejects(client.ask(cfg, "test", {}, cancel.signal), {
      name: "AbortError",
    });
  } finally {
    srv.close();
  }
  console.log(
    "AI team, parallel runs, stale results, confidence, local API and cancellation passed",
  );
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
