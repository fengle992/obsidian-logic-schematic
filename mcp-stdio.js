const {
  StdioServerTransport,
} = require("@modelcontextprotocol/sdk/server/stdio.js");
const net = require("net"),
  fs = require("fs");
const { endpoint, address } = require("./mcp-address");
function request(name, args) {
  return new Promise((resolve, reject) => {
    const { token } = JSON.parse(fs.readFileSync(endpoint(__dirname), "utf8"));
    if (!/^[a-f0-9]{64}$/.test(token))
      throw Error("Invalid Logic Schematic session");
    const client = net.createConnection(address(token));
    let data = "";
    client.setEncoding("utf8");
    client.setTimeout(30000, () =>
      client.destroy(Error("Logic Schematic timeout")),
    );
    client.on("error", reject);
    client.on("connect", () =>
      client.write(JSON.stringify({ token, name, args }) + "\n"),
    );
    client.on("data", (chunk) => {
      data += chunk;
      if (data.length > 16000000) client.destroy(Error("Result too large"));
    });
    client.on("end", () => {
      try {
        const response = JSON.parse(data);
        if (response.error) throw Object.assign(Error(response.error), {currentRevision: response.currentRevision});
        resolve(response.result);
      } catch (err) {
        reject(err);
      }
    });
  });
}
const server = require("./mcp-server")(request, require("./manifest.json").version);
server.connect(new StdioServerTransport()).catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
