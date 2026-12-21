const crypto = require("crypto"),
  path = require("path"),
  os = require("os");
const hash = (text) => crypto.createHash("sha256").update(text).digest("hex");
function endpoint(dir) {
  let key = path.resolve(dir).replaceAll("\\", "/");
  if (process.platform === "win32") key = key.toLowerCase();
  return path.join(
    os.homedir(),
    ".logic-schematic-mcp",
    hash(key).slice(0, 32) + ".json",
  );
}
function address(token) {
  const name = "logic-schematic-" + hash(token).slice(0, 40);
  return process.platform === "win32"
    ? "\\\\.\\pipe\\" + name
    : path.join(os.tmpdir(), name + ".sock");
}
module.exports = { endpoint, address, hash };
