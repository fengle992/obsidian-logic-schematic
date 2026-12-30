const assert = require("node:assert/strict");
const http = require("node:http");
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const {
  StreamableHTTPClientTransport,
} = require("@modelcontextprotocol/sdk/client/streamableHttp.js");
const { httpService } = require("./mcp-http");
const settingsPath = require.resolve("./settings");
require.cache[settingsPath] = {
  loaded: true,
  exports: {
    destination: () => {
      throw Error("Unexpected write");
    },
  },
};
const { dispatch } = require("./mcp-graph");
async function test() {
  const reserve = http.createServer();
  await new Promise((resolve) => reserve.listen(0, "127.0.0.1", resolve));
  const port = reserve.address().port;
  let stored;
  const p = {
    manifest: { version: "1.0.0" },
    settings: { mcpMode: "read", mcpHttpEnabled: true, mcpHttpPort: port },
    mcp: { running: true },
    app: {
      secretStorage: {
        getSecret: () => stored,
        setSecret: (_, key) => {
          stored = key;
        },
      },
      workspace: { getActiveFile: () => null },
      vault: { getFiles: () => [] },
    },
  };
  const svc = httpService(p, (name, args, valid) => {
    assert(valid());
    return dispatch(p, name, args, require("./domains").base);
  });
  const client = new Client({ name: "local-check", version: "1" });
  try {
    await svc.sync();
    assert.equal(svc.error, "EADDRINUSE");
    await new Promise((resolve) => reserve.close(resolve));
    await svc.sync();
    assert(svc.running);
    const { url, headers } = svc.config().mcpServers["logic-schematic-http"];
    const status = async (h) =>
      (await fetch(url, { method: "POST", headers: h })).status;
    assert.equal(await status({}), 401);
    for (const [authorization, expected] of [
      ["", "Missing Bearer token"],
      ["Bearer wrong", "Invalid Bearer token"],
    ]) {
      const r = await fetch(url, {
        method: "POST",
        headers: { Authorization: authorization },
      });
      assert.equal(r.status, 401);
      assert.equal(await r.text(), expected);
    }
    assert.equal(
      await status({ ...headers, Origin: "https://example.org" }),
      403,
    );
    const { parseAccess } = require("./mcp-access");
    assert.throws(() => parseAccess({ allowedHosts: "*.example.org" }));
    assert.throws(() =>
      parseAccess({ allowedOrigins: "https://client.example.org/path" }),
    );
    const proxy = (extra = {}, method = "POST") =>
      new Promise((resolve, reject) => {
        const req = http.request(
          url,
          {
            agent: false,
            method,
            headers: {
              ...headers,
              Host: "mcp.example.org",
              Accept: "application/json, text/event-stream",
              "Content-Type": "application/json",
              ...extra,
            },
          },
          (res) => {
            res.resume();
            resolve(res.statusCode);
          },
        );
        req.on("error", reject);
        req.end(
          method === "POST"
            ? JSON.stringify({
                jsonrpc: "2.0",
                id: 1,
                method: "tools/list",
                params: {},
              })
            : undefined,
        );
      });
    assert.equal(await proxy(), 403);
    p.settings.allowedHosts = ["mcp.example.org"];
    p.settings.allowedOrigins = ["https://client.example.org"];
    await svc.sync();
    const Origin = "https://client.example.org";
    assert.equal(await proxy(), 200);
    assert.equal(await proxy({ Origin }), 200);
    assert.equal(
      await proxy(
        { Origin, "Access-Control-Request-Method": "POST" },
        "OPTIONS",
      ),
      204,
    );
    assert.equal(await proxy({ Origin: "https://evil.example.org" }), 403);
    assert.equal(
      await proxy({
        Host: "evil.example.org",
        "X-Forwarded-Host": "mcp.example.org",
      }),
      403,
    );
    assert.equal(await proxy({ Authorization: "" }), 401);
    await client.connect(
      new StreamableHTTPClientTransport(new URL(url), {
        requestInit: { headers },
      }),
    );
    const catalog = (await client.listTools()).tools;
    assert.equal(catalog.length, 8);
    assert.match(client.getInstructions(), /simulate_graph/);
    assert.match(catalog.find(t => t.name === "simulate_graph").description, /downstream output/);
    const { prompts } = await client.listPrompts();
    assert.equal(prompts.length, 2);
    for (const {name} of prompts) {
      const result = await client.getPrompt({name});
      assert.match(result.messages[0].content.text, /Logic Schematic/);
    }
    await assert.rejects(client.getPrompt({name:"missing"}), /Unknown prompt/);
    assert.equal(
      (await client.callTool({ name: "list_graphs", arguments: {} }))
        .structuredContent.mode,
      "read",
    );
    const denied = await client.callTool({
      name: "create_graph",
      arguments: { name: "blocked" },
    });
    assert(denied.isError);
    assert.equal(denied.structuredContent.error.code, "ACCESS_DENIED");
    const bad = await client.callTool({
      name: "create_graph",
      arguments: {
        name: "test",
        preview: true,
        addNodes: [{ id: "x", title: "X", confidence: 2 }],
      },
    });
    assert.equal(bad.structuredContent.error.nodeId, "x");
    assert.equal(bad.structuredContent.error.field, "confidence");
    const invalid = await client.callTool({
      name: "create_graph",
      arguments: {
        name: "test",
        preview: true,
        addNodes: [{ id: "x", title: "X", gate: "MIN" }],
      },
    });
    assert.equal(invalid.structuredContent.error.code, "INVALID_NODE_GATE");
    assert.match(denied.content[0].text, /Editing disabled/);
    svc.rotate();
    assert.equal(await status(headers), 401);
    const next = svc.config();
    await svc.sync();
    assert.deepEqual(svc.config(), next);
    p.settings.mcpMode = "off";
    await svc.sync();
    assert(!svc.running);
    assert.throws(() => svc.config());
    console.log(
      "HTTP MCP: port conflicts, auth, origin, discovery, read-only enforcement, token rotation, restart and shutdown passed",
    );
  } finally {
    if (reserve.listening) reserve.close();
    svc.stop();
    await client.close();
  }
}
test().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
