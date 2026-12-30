const { endpoint, address } = require("./mcp-address");
const { dispatch } = require("./mcp-graph");
const path = require("path"),
  fs = require("fs"),
  net = require("net"),
  crypto = require("crypto");
function bridge(p, base) {
  const dir = path.join(p.app.vault.adapter.getBasePath(), p.manifest.dir);
  const session = endpoint(dir);
  let server,
    token,
    queue = Promise.resolve(),
    clients = new Set();
  function invoke(name, args, valid) {
    const job = queue.then(() => {
      if (!valid() || !server?.listening) throw Error("MCP connection closed");
      p.signalHub?.monitor?.event("MCP · " + name);
      return dispatch(p, name, args, base);
    });
    queue = job.catch(() => {});
    return job;
  }
  const web = require("./mcp-http").httpService(p, invoke);
  function stop() {
    web.stop();
    if (server) {
      server.close();
      server = null;
    }
    for (const c of clients) c.destroy();
    clients.clear();
    try {
      if (token && JSON.parse(fs.readFileSync(session, "utf8")).token === token)
        fs.unlinkSync(session);
    } catch {}
    token = null;
  }
  function start() {
    if (server || p.settings.mcpMode === "off") return;
    const key = crypto.randomBytes(32).toString("hex");
    token = key;
    const srv = (server = net.createServer((c) => {
      clients.add(c);
      c.on("close", () => clients.delete(c));
      c.on("error", () => c.destroy());
      c.setTimeout(30000, () => c.destroy());
      c.setEncoding("utf8");
      let text = "";
      c.on("data", (chunk) => {
        text += chunk;
        if (text.length > 1024 * 1024) return c.destroy();
        if (!text.includes("\n")) return;
        c.pause();
        let msg;
        try {
          msg = JSON.parse(text);
        } catch {
          return c.destroy();
        }
        if (msg.token !== key || key !== token) return c.destroy();
        void (async () => {
          if (c.destroyed || token !== key) return;
          try {
            const result = await invoke(
              msg.name,
              msg.args,
              () => !c.destroyed && token === key,
            );
            c.end(JSON.stringify({ result }));
          } catch (e) {
            c.end(
              JSON.stringify({
                error: e.message.slice(0, 1600),
                currentRevision: e.currentRevision,
              }),
            );
          }
        })().catch(() => c.destroy());
      });
    }));
    srv.on("error", (e) => {
      if (server === srv) {
        stop();
        p.mcpError = e.message;
      }
    });
    srv.listen(address(key), () => {
      if (server !== srv) return;
      try {
        fs.mkdirSync(path.dirname(session), { recursive: true, mode: 0o700 });
        fs.writeFileSync(session, JSON.stringify({ token: key }), {
          mode: 0o600,
        });
        p.mcpError = null;
      } catch (e) {
        stop();
        p.mcpError = e.message;
      }
    });
  }
  return {
    start,
    stop,
    web,
    get running() {
      return Boolean(server?.listening);
    },
    config() {
      return {
        mcpServers: {
          "logic-schematic": {
            command: "node",
            args: [path.join(dir, "main.js"), "--logic-schematic-mcp"],
          },
        },
      };
    },
  };
}
module.exports = bridge;
