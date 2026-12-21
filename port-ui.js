const { Notice } = require("obsidian");
const { getLanguage } = require("./i18n");
const ports = require("./ports");
const { hub } = require("./signal-hub");
const t = (zh, en) => (getLanguage() === "en" ? en : zh);
function summary(s) {
  return s.confidence == null
    ? t("未知 · ?", "Unknown · ?")
    : (s.state ? "ON" : "OFF") +
        " · " +
        Number((s.confidence * 100).toFixed(2)) +
        "%";
}
function panel(v, p, n, input, select, button) {
  const h = hub(v.app),
    path = v.file.path,
    key = ports.id(path, n.id);
  const patch = (changes) =>
    v.commit((d) =>
      Object.assign(
        d.nodes.find((a) => a.id === n.id),
        changes,
      ),
    );
  if (ports.input(v.d, n)) {
    const ref = n.graphInput || {},
      paths = [...h.graphs.keys()]
        .filter(
          (k) =>
            k !== path &&
            h.graphs.get(k).nodes.some((x) => ports.output(h.graphs.get(k), x)),
        )
        .sort();
    const choices = [
      ["", t("选择逻辑图", "Choose a graph")],
      ...paths.map((k) => [k, k]),
    ];
    if (ref.path && !paths.includes(ref.path))
      choices.push([ref.path, "? " + ref.path]);
    const save = (changes) => patch({ graphInput: { ...ref, ...changes } });
    const outputs = (k) => {
      const d = h.graphs.get(k);
      return d?.nodes.filter((x) => ports.output(d, x)) || [];
    };
    select(p, t("来源图", "Source graph"), choices, ref.path || "", (k) =>
      save({ path: k, node: outputs(k)[0]?.id || "" }),
    );
    const items = outputs(ref.path).map((x) => [
      x.id,
      x.title + " · " + x.id.slice(0, 6),
    ]);
    if (ref.node && !items.some(([id]) => id === ref.node))
      items.push([ref.node, "? " + ref.node.slice(0, 6)]);
    select(
      p,
      t("来源输出端", "Source output"),
      [["", t("选择输出端", "Choose output")], ...items],
      ref.node || "",
      (node) => save({ node }),
    );
    select(
      p,
      t("接收信号", "Receive"),
      [
        ["confidence", t("置信度", "Confidence")],
        ["state", t("状态 ON/OFF", "State ON/OFF")],
      ],
      ref.mode || "confidence",
      (mode) => save({ mode }),
    );
    const r = v.noteScores.get(n.id);
    p.createDiv({
      cls: "obl-info",
      text:
        r.error === "cycle"
          ? t("图之间存在循环引用", "Circular graph reference")
          : r.error
            ? t("请选择有效的输出端", "Choose a valid output")
            : r.value === null
              ? t("无信号", "No signal")
              : Number((r.value * 100).toFixed(2)) + "%",
    });
    button(p, t("刷新来源", "Refresh sources"), () => v.render(false));
    return;
  }
  const value = v.portScores?.get(n.id);
  p.createEl("strong", { text: summary(ports.sample(value, n)) });
  const threshold = input(
    p,
    t("高于此值时 ON（%）", "ON above (%)"),
    +(100 * (n.threshold ?? 0.5)).toFixed(4),
    (v) =>
      patch({ threshold: Math.max(0, Math.min(100, Number(v) || 0)) / 100 }),
    "number",
  );
  threshold.min = 0;
  threshold.max = 100;
  threshold.step = "any";
  if (!v.d.edges.some((e) => e[1] === n.id && !e[2]?.back))
    p.createDiv({
      cls: "obl-muted",
      text: t("连接上游节点后输出信号", "Connect an upstream node"),
    });
  p.createEl("strong", { text: "WebSocket" });
  const b = h.bindings[key];
  const endpoint = input(
    p,
    t("接收端地址", "Receiver URL"),
    b?.url || "",
    () => {},
  );
  endpoint.placeholder = "wss://example.com/signals";
  const channel = input(
    p,
    t("通道", "Channel"),
    b?.channel || n.id.slice(0, 8),
    () => {},
  );
  p.createDiv({
    cls: "obl-info",
    text: t(
      "仅发送通道、置信度、状态、阈值和时间。ws 明文仅用于可信局域网。",
      "Sends channel, confidence, state, threshold and time. Use ws only on a trusted LAN.",
    ),
  });
  const status = p.createDiv({ cls: "obl-info" });
  const refresh = () => {
    const c = h.sockets.get(key);
    status.setText(
      !h.bindings[key]
        ? t("未启用", "Disabled")
        : c?.ws?.readyState === 1
          ? t("已连接", "Connected")
          : t("等待连接 / 自动重试", "Waiting / reconnecting"),
    );
  };
  refresh();
  button(
    p,
    b ? t("更新连接", "Reconnect") : t("启用发送", "Enable output"),
    () => {
      try {
        const url = new URL(endpoint.value.trim());
        if (
          !["ws:", "wss:"].includes(url.protocol) ||
          url.username ||
          url.password ||
          url.hash ||
          !channel.value.trim()
        )
          throw Error();
        h.bind(key, url.href, channel.value.trim());
        v.side();
      } catch {
        new Notice(
          t(
            "请检查 WebSocket 地址和通道",
            "Check the WebSocket URL and channel",
          ),
        );
      }
    },
  );
  if (b) {
    button(p, t("停止发送", "Disable output"), () => {
      h.bind(key, null);
      v.side();
    });
    button(p, t("检查连接", "Check connection"), refresh);
  }
  const log = p.createEl("details");
  log.createEl("summary", {
    text: t("变化记录 · 最近 100 条", "History · Last 100 changes"),
  });
  const list = log.createDiv();
  const render = () => {
    list.empty();
    for (const row of h.history(key))
      list.createDiv({
        cls: "obl-info",
        text: new Date(row.time).toLocaleString() + " · " + summary(row),
      });
  };
  log.ontoggle = render;
  button(log, t("复制记录 JSON", "Copy history JSON"), async () => {
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(h.history(key), null, 2),
      );
      new Notice(t("记录已复制", "History copied"));
    } catch {
      new Notice(t("无法访问剪贴板", "Clipboard unavailable"));
    }
  });
  button(log, t("刷新记录", "Refresh history"), render);
}
module.exports = { summary, panel };
