const splitList = (value) =>
  Array.isArray(value)
    ? value
    : String(value || "")
        .split(/[\s,]+/)
        .filter(Boolean);
function parseAccess(settings) {
  const hosts = splitList(settings.allowedHosts).map((raw) => {
    const v = raw.trim().toLowerCase();
    if (
      !/^[a-z0-9.-]+(?::[0-9]{1,5})?$/.test(v) ||
      v
        .split(":")[0]
        .split(".")
        .some(
          (part) =>
            !part ||
            part.startsWith("-") ||
            part.endsWith("-") ||
            part.length > 63,
        ) ||
      Number(v.split(":")[1]) > 65535 ||
      v.endsWith(":0")
    )
      throw Error("Invalid allowedHosts: " + v);
    return v;
  });
  const origins = splitList(settings.allowedOrigins).map((raw) => {
    if (!/^https:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?\/?$/i.test(raw))
      throw Error("Invalid allowedOrigins: " + raw);
    const u = new URL(raw);
    if (u.port === "0") throw Error("Invalid origin port");
    return u.origin;
  });
  return {
    allowedHosts: [...new Set(hosts)],
    allowedOrigins: [...new Set(origins)],
  };
}
function allowRequest(req, res, port, access) {
  const local = ["127.0.0.1:" + port, "localhost:" + port];
  const { origin } = req.headers;
  if (
    ![...local, ...access.allowedHosts].includes(
      req.headers.host?.toLowerCase(),
    )
  )
    return false;
  if (origin !== undefined) {
    if (
      !local.some((h) => origin === "http://" + h) &&
      !access.allowedOrigins.includes(origin)
    )
      return false;
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader(
      "Access-Control-Expose-Headers",
      "MCP-Protocol-Version, Mcp-Session-Id",
    );
  }
  return true;
}
module.exports = { parseAccess, allowRequest };
