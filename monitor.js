const ports = require("./ports"),
  clock = require("./timer"),
  trigger = require("./trigger"),
  ai = require("./ai-role"),
  dv = require("./dataview-input");
const { getLanguage } = require("./i18n");
const t = (zh, en) => (getLanguage() === "en" ? en : zh);
const pct = (x) => (Number.isFinite(x) ? +(100 * x).toFixed(2) + "%" : "—");
const date = (now) => {
  const d = new Date(now);
  return new Date(now - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
};
function kind(d, n) {
  return clock.isTimer(d, n)
    ? "timer"
    : trigger.is(d, n)
      ? "trigger"
      : ai.is(d, n)
        ? "agent"
        : ports.output(d, n)
          ? "output"
          : ports.input(d, n)
            ? "link"
            : dv.isInput(d, n)
              ? "data"
              : "node";
}
function manual(s, n) {
  return (
    kind(s.d, n) === "node" &&
    !n.junctor &&
    !n.numeric &&
    !s.refs.has(n.id) &&
    !s.inputs.get(n.id)?.length &&
    !s.controls.has(n.id)
  );
}
function simulate(s, overrides) {
  const refs = new Map(s.refs);
  refs.now = s.refs.now;
  refs.pendingReads = s.refs.pendingReads;
  for (const [id, value] of overrides) refs.set(id, { value });
  return require("./logic").evaluate(s.d, refs).scores;
}
class Monitor {
  constructor(h) {
    this.h = h;
    this.app = h.app;
    this.log = this.app.loadLocalStorage("ls-events") || [];
    this.last = new Map();
    this.daily = !!this.app.loadLocalStorage("ls-daily");
    this.busy = false;
    h.plugin.registerInterval(
      setInterval(() => {
        if (h.ready && !h.closed && this.day !== date(Date.now())) h.update();
      }, 60000),
    );
  }
  event(text, path, id) {
    this.log.unshift({ time: Date.now(), text, path, id });
    this.log.length = Math.min(this.log.length, 200);
    this.app.saveLocalStorage("ls-events", this.log);
    for (const f of this.h.dashboardListeners || []) f();
  }
  record(now) {
    const day = date(now),
      next = new Map(),
      events = [];
    for (const [path, s] of this.h.samples)
      for (const n of s.d.nodes) {
        const k = kind(s.d, n);
        if (k === "node" && !manual(s, n)) continue;
        const key = ports.id(path, n.id),
          val = s.scores.get(n.id),
          detail =
            k === "timer"
              ? clock.effectiveState(n, s.timers.get(n.id), now).status
              : k === "agent"
                ? n.ai?.result?.time
                : k === "output"
                  ? this.h.results.get(key)?.state
                  : null;
        const sig = JSON.stringify([val, detail]);
        next.set(key, sig);
        if (this.last.has(key) && this.last.get(key) !== sig)
          events.push({
            time: now,
            path,
            id: n.id,
            text:
              (n.title || n.id) +
              " · " +
              pct(JSON.parse(this.last.get(key))[0]) +
              " → " +
              pct(val) +
              (detail != null ? " · " + String(detail) : ""),
          });
        if (k === "output") {
          const id = "ls-days:" + key,
            days = this.app.loadLocalStorage(id) || [];
          if (days[0]?.day !== day || days[0].value !== val)
            this.app.saveLocalStorage(
              id,
              [{ day, value: val }, ...days.filter((x) => x.day !== day)].slice(
                0,
                31,
              ),
            );
        }
      }
    this.last = next;
    this.day = day;
    if (events.length) {
      this.log = [...events, ...this.log].slice(0, 200);
      this.app.saveLocalStorage("ls-events", this.log);
    }
    if (this.daily) this.auto();
  }
  async auto() {
    const day = date(Date.now());
    if (this.busy || this.app.loadLocalStorage("ls-last-day") === day) return;
    this.busy = true;
    try {
      await this.report(true);
      this.app.saveLocalStorage("ls-last-day", day);
    } catch (e) {
      this.daily = false;
      this.app.saveLocalStorage("ls-daily", false);
      new (require("obsidian").Notice)(e.message);
    } finally {
      this.busy = false;
    }
  }
  async report(auto = false) {
    const vault = this.app.vault,
      folder = "Logic Schematic Reports",
      day = date(Date.now());
    if (!vault.getAbstractFileByPath(folder)) await vault.createFolder(folder);
    const base =
      folder +
      "/" +
      day +
      (auto
        ? ""
        : "-" + new Date().toTimeString().slice(0, 8).replaceAll(":", ""));
    let path = base + ".md",
      i = 1;
    while (vault.getAbstractFileByPath(path)) path = base + "-" + i++ + ".md";
    const lines = [
      "# Logic Schematic · " + day,
      "",
      new Date().toLocaleString(),
      "",
      "| " +
        t(
          "图 | 输出端 | 置信度 | 阈值 | 状态",
          "Graph | Output | Confidence | Threshold | State",
        ) +
        " |",
      "|---|---|---:|---:|---|",
    ];
    const clean = (x) =>
      String(x ?? "")
        .replace(/[\r\n]/g, " ")
        .replace(/[\\|<>!\[\]`]/g, "\\$&");
    for (const [key, r] of this.h.results) {
      const [p, id] = JSON.parse(key);
      lines.push(
        "| " +
          [
            clean(p),
            clean(r.title || id),
            pct(r.confidence),
            pct(r.threshold),
            r.error || (r.state == null ? "—" : r.state ? "ON" : "OFF"),
          ].join(" | ") +
          " |",
      );
    }
    const file = await vault.create(path, lines.join("\n") + "\n");
    this.event(t("已生成快照", "Snapshot saved") + " · " + path);
    return file;
  }
}
module.exports = { Monitor, kind, manual, simulate, t, pct, date };
