const { isGraph } = require("./graph-files");
const ports = require("./ports");
const { evaluate } = require("./logic");
const { resolve } = require("./dataview-input");
const hubs = new WeakMap();
function hub(app) {
  return hubs.get(app);
}
class Hub {
  constructor(plugin) {
    const { app } = plugin;
    this.app = app;
    this.plugin = plugin;
    this.graphs = new Map();
    this.samples = new Map();
    this.invalid = new Set();
    this.monitor = new (require("./monitor").Monitor)(this);
    this.results = new Map();
    this.runtime = new Map(app.loadLocalStorage("ls-trigger-times") || []);
    this.listeners = new Set();
    this.sockets = new Map();
    this.versions = new Map();
    hubs.set(app, this);
    this.bindings = app.loadLocalStorage("logic-schematic-displays") || {};
    const read = (f) => {
      if (isGraph(f)) this.read(f);
    };
    const remove = (path) => {
      this.versions.delete(path);
      this.graphs.delete(path);
      this.invalid.delete(path);
      this.schedule();
    };
    for (const event of ["create", "modify"])
      plugin.registerEvent(app.vault.on(event, read));
    plugin.registerEvent(
      app.vault.on("delete", (f) => {
        if (isGraph(f)) remove(f.path);
      }),
    );
    plugin.registerEvent(
      app.vault.on("rename", (f, old) => {
        if (this.graphs.has(old)) remove(old);
        read(f);
      }),
    );
    for (const event of [
      "changed",
      "deleted",
      "resolved",
      "dataview:index-ready",
      "dataview:metadata-change",
    ])
      plugin.registerEvent(app.metadataCache.on(event, () => this.schedule()));
    plugin.register(() => {
      this.closed = true;
      clearTimeout(this.clockAlarm);
      clearTimeout(this.timer);
      for (const key of this.sockets.keys()) this.stop(key);
      hubs.delete(app);
    });
    app.workspace.onLayoutReady(async () => {
      const files = app.vault.getFiles().filter(isGraph);
      for (let i = 0; i < files.length && !this.closed; i += 12)
        await Promise.all(files.slice(i, i + 12).map((f) => this.read(f)));
      if (this.closed) return;
      this.ready = true;
      for (const fn of this.listeners) fn();
      this.schedule();
    });
  }
  async read(f) {
    const path = f.path,
      ticket = Symbol();
    this.versions.set(path, ticket);
    let d;
    try {
      d = JSON.parse(await this.app.vault.cachedRead(f));
      if (
        !Array.isArray(d?.nodes) ||
        !Array.isArray(d.edges) ||
        !d.nodes.every((n) => n && typeof n.id === "string")
      )
        d = null;
    } catch {
      d = null;
    }
    if (this.closed || this.versions.get(path) !== ticket) return;
    if (d) {
      this.graphs.set(path, d);
      this.invalid.delete(path);
    } else {
      this.graphs.delete(path);
      this.invalid.add(path);
    }
    this.schedule();
  }
  schedule() {
    clearTimeout(this.timer);
    if (this.ready && !this.closed)
      this.timer = setTimeout(() => this.update(), 150);
  }
  history(key) {
    return this.app.loadLocalStorage("ls-history:" + key) || [];
  }
  update() {
    clearTimeout(this.clockAlarm);
    const now = Date.now(),
      clock = require("./timer");
    const previous = this.runtime,
      runtime = new Map();
    let deadline = Infinity;
    for (const graph of this.graphs.values())
      for (const node of graph.nodes)
        if (
          clock.isTimer(graph, node) &&
          !require("./trigger").controlled(graph, node)
        ) {
          const next = clock.state(node, now).next;
          if (next !== null) deadline = Math.min(deadline, next);
        }

    const old = this.results;
    this.samples = new Map();
    this.results = ports.compute(
      this.graphs,
      (d, path) =>
        resolve(this.app, path, d, this.plugin.settings.titleLinks, true, now),
      (d, refs, path) => {
        const result = evaluate(d, refs);
        this.samples.set(path, { d, refs, ...result });
        for (const [nodeId, rt] of result.timers) {
          const n = d.nodes.find((n) => n.id === nodeId),
            s = clock.effectiveState(n, rt, now);
          if (s.next !== null) deadline = Math.min(deadline, s.next);
          runtime.set(ports.id(path, nodeId), { ...rt, value: s.value });
        }
        return result;
      },
    );
    this.runtime = runtime;
    const runtimeChanged =
      JSON.stringify([...previous]) !== JSON.stringify([...runtime]);
    if (runtimeChanged)
      this.app.saveLocalStorage("ls-trigger-times", [...runtime]);
    if (Number.isFinite(deadline) && !this.closed)
      this.clockAlarm = setTimeout(
        () => this.update(),
        Math.max(10, Math.min(60000, deadline - Date.now() + 2)),
      );
    for (const [key, s] of this.results) {
      const prev = old.get(key);
      if (
        prev &&
        prev.confidence === s.confidence &&
        prev.threshold === s.threshold
      )
        continue;
      const log = this.history(key),
        last = log[0];
      if (
        !last ||
        last.confidence !== s.confidence ||
        last.threshold !== s.threshold
      ) {
        const { confidence, state, threshold } = s;
        this.app.saveLocalStorage(
          "ls-history:" + key,
          [
            { time: new Date().toISOString(), confidence, state, threshold },
            ...log,
          ].slice(0, 100),
        );
      }
      if (Object.hasOwn(this.bindings, key)) this.send(key);
    }
    for (const key of this.sockets.keys())
      if (!this.results.has(key)) {
        this.send(key);
        this.bind(key, null);
      }
    this.monitor.record(now);
    for (const fn of this.dashboardListeners || []) fn();
    if (
      runtimeChanged ||
      JSON.stringify([...old]) !== JSON.stringify([...this.results])
    ) {
      for (const l of this.app.workspace.getLeavesOfType("logic-schematic"))
        l.view.refreshReferences?.();
      for (const fn of this.listeners) fn();
    }
  }
  bind(key, url, channel) {
    this.stop(key);
    if (url) this.bindings[key] = { url, channel };
    else delete this.bindings[key];
    this.app.saveLocalStorage("logic-schematic-displays", this.bindings);
    if (url) this.send(key);
  }
  stop(key) {
    const c = this.sockets.get(key);
    if (!c) return;
    this.sockets.delete(key);
    clearTimeout(c.timer);
    if (c.ws) {
      c.ws.onclose = null;
      c.ws.close();
    }
  }
  send(key) {
    const b = this.bindings[key];
    if (!b || this.closed) return;
    const c = this.sockets.get(key),
      s = this.results.get(key);
    if (c?.ws?.readyState === 1) {
      c.ws.send(
        JSON.stringify({
          type: "logic.output",
          channel: b.channel,
          confidence: s?.confidence ?? null,
          state: s?.state ?? null,
          threshold: s?.threshold ?? null,
          time: new Date().toISOString(),
        }),
      );
      return;
    }
    if (c || !s) return;
    const entry = {};
    this.sockets.set(key, entry);
    const retry = () => {
      if (this.sockets.get(key) !== entry) return;
      entry.timer = setTimeout(() => {
        this.sockets.delete(key);
        this.send(key);
      }, 5000);
    };
    try {
      const ws = (entry.ws = new WebSocket(b.url));
      ws.onopen = () => {
        if (this.sockets.get(key) === entry) this.send(key);
      };
      ws.onclose = retry;
      ws.onerror = () => {
        if (ws.readyState !== 3) ws.close();
      };
    } catch {
      retry();
    }
  }
}
module.exports = { Hub, hub };
