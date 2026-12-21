const http = require("node:http");
const crypto = require("node:crypto");
const {
  WebStandardStreamableHTTPServerTransport,
} = require("@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js");
const makeServer = require("./mcp-server");
const { parseAccess, allowRequest } = require("./mcp-access");
const host = "127.0.0.1";
const limit = 1024 * 1024;
const secretId = "logic-schematic-http-token";
function validPort(port) {
  return Number.isInteger(port) && port >= 1024 && port <= 65535;
}
function httpService(plugin, invoke) {
  let listener,
    token,
    error,
    generation = 0;
  const secret = plugin.app.secretStorage;
  const url = () =>
    "http://" + host + ":" + plugin.settings.mcpHttpPort + "/mcp";
  function rotate() {
    const key = crypto.randomBytes(32).toString("hex");
    secret?.setSecret(secretId, key);
    token = key;
    generation++;
  }
  function stop() {
    generation++;
    const old = listener;
    listener = null;
    old?.close();
    old?.closeAllConnections?.();
  }
  async function handle(req, res, srv, port, access) {
    const fail = (code, message) => {
      res.writeHead(code, {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(message);
    };
    if (
      listener !== srv ||
      plugin.settings.mcpMode === "off" ||
      !plugin.settings.mcpHttpEnabled
    )
      return fail(503, "Disabled");
    if (req.url !== "/mcp") return fail(404, "Not found");
    const authority = host + ":" + port;
    if (!allowRequest(req, res, port, access))
      return fail(403, "Invalid host or origin");
    if (
      req.method === "OPTIONS" &&
      req.headers.origin &&
      req.headers["access-control-request-method"] === "POST"
    ) {
      res.writeHead(204, {
        "Access-Control-Allow-Methods": "POST",
        "Access-Control-Allow-Headers":
          "Authorization, Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id, Last-Event-ID",
        "Access-Control-Max-Age": "300",
      });
      return res.end();
    }
    const auth = Buffer.from(req.headers.authorization || "");
    const expected = Buffer.from("Bearer " + token);
    if (
      auth.length !== expected.length ||
      !crypto.timingSafeEqual(auth, expected)
    ) {
      res.setHeader("WWW-Authenticate", 'Bearer realm="Logic Schematic"');
      return fail(
        401,
        auth.length ? "Invalid Bearer token" : "Missing Bearer token",
      );
    }
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return fail(405, "Use POST");
    }
    if (
      req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !==
      "application/json"
    )
      return fail(415, "Expected JSON");
    const epoch = generation;
    if (Number(req.headers["content-length"]) > limit)
      return fail(413, "Request too large");
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > limit) return fail(413, "Request too large");
      chunks.push(chunk);
    }
    const headers = new Headers();
    for (const k of [
      "accept",
      "content-type",
      "mcp-protocol-version",
      "mcp-session-id",
    ])
      if (req.headers[k]) headers.set(k, req.headers[k]);
    const request = new Request("http://" + authority + "/mcp", {
      method: "POST",
      headers,
      body: Buffer.concat(chunks),
    });
    const server = makeServer(
      (name, args) =>
        invoke(
          name,
          args,
          () => epoch === generation && listener === srv && !res.destroyed,
        ),
      plugin.manifest.version,
    );
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
      maxRequestBodySize: limit,
    });
    try {
      await server.connect(transport);
      const response = await transport.handleRequest(request);
      res.statusCode = response.status;
      response.headers.forEach((value, key) => res.setHeader(key, value));
      res.setHeader("Cache-Control", "no-store");
      res.end(Buffer.from(await response.arrayBuffer()));
    } finally {
      await server.close();
    }
  }
  async function sync() {
    stop();
    error = null;
    const { mcpHttpEnabled, mcpMode, mcpHttpPort: port } = plugin.settings;
    if (mcpHttpEnabled !== true || !["read", "edit"].includes(mcpMode)) return;
    if (!validPort(port)) {
      error = "Invalid port";
      return;
    }
    try {
      const access = parseAccess(plugin.settings);
      token = secret?.getSecret(secretId) || token;
      if (!/^[a-f0-9]{64}$/.test(token || "")) rotate();
      const srv = (listener = http.createServer(
        { requestTimeout: 15000, headersTimeout: 10000 },
        (req, res) => {
          handle(req, res, srv, port, access).catch(() => {
            if (!res.headersSent) res.writeHead(500);
            res.end();
          });
        },
      ));
      srv.maxConnections = 32;
      await new Promise((resolve) => {
        srv.on("error", (e) => {
          if (listener === srv) {
            error = e.code || e.message;
            stop();
          }
          resolve();
        });
        srv.listen(port, host, resolve);
      });
    } catch (e) {
      error = e.message;
      stop();
    }
  }
  return {
    sync,
    stop,
    rotate,
    url,
    get error() {
      return error;
    },
    get running() {
      return !!listener?.listening;
    },
    get persistent() {
      return !!secret;
    },
    config() {
      if (!listener?.listening) throw Error("HTTP MCP offline");
      return {
        mcpServers: {
          "logic-schematic-http": {
            type: "http",
            url: url(),
            headers: { Authorization: "Bearer " + token },
          },
        },
      };
    },
  };
}
module.exports = { httpService, validPort };
