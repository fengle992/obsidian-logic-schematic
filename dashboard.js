const { ItemView, Modal, setIcon, Notice } = require("obsidian");
const { getLanguage } = require("./i18n");
const { isGraph, graphName } = require("./graph-files");
const type = "logic-schematic-dashboard";
const t = (zh, en) => (getLanguage() === "en" ? en : zh);
const title = () => t("总控台", "Dashboard");
const pinKey = "logic-schematic:dashboard-pins";
const percent = (v) => (Number.isFinite(v) ? +(v * 100).toFixed(2) + "%" : "—");
const status = (v) =>
  v.state === true ? "on" : v.state === false ? "off" : "unknown";
const labels = () => ({
  all: t("全部输出", "All outputs"),
  on: t("开启", "On"),
  off: t("关闭", "Off"),
  unknown: t("未知", "Unknown"),
  graphs: t("逻辑图", "Graphs"),
  pins: t("已置顶", "Pinned"),
});
function button(p, icon, name, action, text = false) {
  const b = p.createEl("button", {
    attr: { type: "button", "aria-label": name, title: name },
  });
  if (icon) setIcon(b, icon);
  if (text) b.createSpan({ text: name });
  b.onclick = action;
  return b;
}
function history(view, row) {
  const modal = new Modal(view.app);
  modal.setTitle(row.title);
  const p = modal.contentEl;
  p.createEl("p", { text: row.path });
  p.createEl("h4", { text: t("变化记录 · 最近 100 条", "Changes · Last 100") });
  const table = p.createEl("table", { cls: "lsd-log" });
  const head = table.createEl("thead").createEl("tr");
  for (const name of [
    t("时间", "Time"),
    t("置信度", "Confidence"),
    t("阈值", "Threshold"),
    t("状态", "State"),
  ])
    head.createEl("th", { text: name });
  const body = table.createEl("tbody");
  const log = view.hub.history(row.key);
  if (!log.length)
    p.createEl("p", { text: t("暂无变化记录", "No history yet") });
  for (const entry of log) {
    const tr = body.createEl("tr");
    for (const text of [
      new Date(entry.time).toLocaleString(),
      percent(entry.confidence),
      percent(entry.threshold),
      labels()[status(entry)],
    ])
      tr.createEl("td", { text });
  }
  modal.open();
}
class Dashboard extends ItemView {
  constructor(leaf, plugin, create) {
    super(leaf);
    this.plugin = plugin;
    this.create = create;
    this.hub = plugin.signalHub;
    this.filter = "all";
    this.query = "";
    this.pins = new Set(this.app.loadLocalStorage(pinKey) || []);
  }
  getViewType() {
    return type;
  }
  getDisplayText() {
    return "Logic Schematic · " + title();
  }
  getIcon() {
    return "layout-dashboard";
  }
  async onOpen() {
    this.contentEl.addClass("lsd-root");
    this.panel = new (require("./control-panel").Panel)(this, button);
    this.build();
    const refresh = () => {
      clearTimeout(this.delay);
      this.delay = setTimeout(() => this.draw(), 80);
    };
    (this.hub.dashboardListeners ??= new Set()).add(refresh);
    this.register(() => {
      (this.hub.dashboardListeners ??= new Set()).delete(refresh);
      clearTimeout(this.delay);
    });
    for (const event of ["create", "delete", "rename"])
      this.registerEvent(
        this.app.vault.on(event, (file, old) => {
          if (!isGraph(file) && !old?.endsWith?.(".shclogic")) return;
          if (event === "rename" || event === "delete") {
            const path = event === "delete" ? file.path : old;
            if (event === "rename" && isGraph(file))
              this.panel.rename(path, file.path);
            for (const key of [...this.pins]) {
              const [source, id] = JSON.parse(key);
              if (source === path) {
                this.pins.delete(key);
                if (event === "rename" && isGraph(file))
                  this.pins.add(JSON.stringify([file.path, id]));
              }
            }
            this.app.saveLocalStorage(pinKey, [...this.pins]);
          }
          refresh();
        }),
      );
    this.app.workspace.onLayoutReady(() => {
      if (!this.hub.closed && this.contentEl.isConnected) refresh();
    });
  }
  build() {
    this.contentEl.empty();
    const wrap = this.contentEl.createDiv("lsd-wrap");
    const header = wrap.createDiv("lsd-head"),
      intro = header.createDiv();
    intro.createDiv({ cls: "lsd-brand", text: "LOGIC SCHEMATIC" });
    intro.createEl("h1", { text: title() });
    const actions = header.createDiv("lsd-actions");
    button(actions, "refresh-cw", t("重新计算", "Recalculate"), () => {
      if (this.hub.ready) this.hub.update();
      this.draw();
    });
    button(
      actions,
      "plus",
      t("新建逻辑图", "New graph"),
      this.create,
      true,
    ).addClass("mod-cta");
    this.stats = wrap.createDiv("lsd-stats");
    this.panel.mount(wrap, actions);
    this.outputs = wrap.createDiv();
    const bar = this.outputs.createDiv("lsd-bar");
    this.caption = bar.createEl("h3");
    const controls = bar.createDiv("lsd-actions");
    this.pinButton = button(
      controls,
      "pin",
      t("只看置顶", "Pinned only"),
      () => {
        this.filter = this.filter === "pins" ? "all" : "pins";
        this.draw();
      },
    );
    const search = controls.createEl("input", {
      type: "search",
      placeholder: t("搜索图名或输出端", "Search graphs and outputs"),
    });
    search.setAttribute("aria-label", search.placeholder);
    search.value = this.query;
    search.oninput = () => {
      this.query = search.value;
      this.draw();
    };
    this.grid = this.outputs.createDiv("lsd-grid");
    this.tip = this.outputs.createDiv("lsd-tip");
    this.draw();
  }
  async go(path, id) {
    this.contentEl.removeClass("lsc-focus");
    const f = this.app.vault.getAbstractFileByPath(path);
    if (!isGraph(f)) return new Notice(t("未找到逻辑图", "Graph not found"));
    const ws = this.app.workspace;
    const leaf =
      ws
        .getLeavesOfType("logic-schematic")
        .find((l) => l.view.file?.path === path) || ws.getLeaf("tab");
    await leaf.openFile(f);
    await ws.revealLeaf(leaf);
    ws.setActiveLeaf(leaf, { focus: true });
    if (id && leaf.view.cards?.has(id)) {
      leaf.view.focusNode(id);
      leaf.view.side?.();
    }
    return leaf.view;
  }
  draw() {
    const files = this.app.vault.getFiles().filter(isGraph);
    const paths = new Set(files.map((f) => f.path));
    const rows = [],
      counts = new Map();
    for (const [key, value] of this.hub.results) {
      const [path, id] = JSON.parse(key);
      if (!paths.has(path)) continue;
      counts.set(path, (counts.get(path) || 0) + 1);
      rows.push({
        ...value,
        title: value.title || id,
        path,
        id,
        key,
        kind: status(value),
      });
    }
    const l = labels(),
      filter = this.filter;
    const stats = {
      graphs: files.length,
      all: rows.length,
      on: 0,
      off: 0,
      unknown: 0,
    };
    for (const r of rows) stats[r.kind]++;
    if (
      !this.statButtons ||
      this.statButtons.graphs.parentElement !== this.stats
    ) {
      this.statButtons = {};
      for (const [key, icon] of Object.entries({
        graphs: "workflow",
        all: "radio",
        on: "circle-check",
        off: "circle-minus",
        unknown: "circle-help",
      })) {
        const b = button(
          this.stats,
          icon,
          l[key],
          () => {
            this.panel.tab = "outputs";
            this.filter = key;
            this.draw();
          },
          true,
        );
        b.dataset.kind = key;
        b.createEl("strong");
        this.statButtons[key] = b;
      }
    }
    for (const [key, b] of Object.entries(this.statButtons)) {
      b.setAttribute(
        "aria-pressed",
        String(this.panel.tab === "outputs" && filter === key),
      );
      b.querySelector("strong").textContent = stats[key];
      b.setAttribute("aria-label", l[key] + " " + stats[key]);
    }
    const scrolls = [...this.panel.area.querySelectorAll(".lsc-body")].map(
      (el) => el.scrollTop,
    );
    this.panel.render(rows);
    if (this.panel.lastTab === this.panel.tab)
      this.panel.area
        .querySelectorAll(".lsc-body")
        .forEach((el, i) => (el.scrollTop = scrolls[i] || 0));
    this.panel.lastTab = this.panel.tab;
    this.outputs.hidden = this.panel.tab !== "outputs";
    if (this.outputs.hidden) return;
    this.pinButton.setAttribute("aria-pressed", String(filter === "pins"));
    const q = this.query.trim().toLowerCase(),
      graphs = filter === "graphs";
    const items = (
      graphs
        ? files.map((f) => ({ path: f.path, title: f.basename }))
        : rows.filter(
            (r) =>
              filter === "all" ||
              filter === r.kind ||
              (filter === "pins" && this.pins.has(r.key)),
          )
    )
      .filter((r) => (r.path + " " + r.title).toLowerCase().includes(q))
      .sort(
        (a, b) =>
          Number(this.pins.has(b.key)) - Number(this.pins.has(a.key)) ||
          a.path.localeCompare(b.path, undefined, { numeric: true }),
      );
    this.caption.setText(l[filter] + " · " + items.length);
    const focused = this.grid.contains(this.grid.ownerDocument.activeElement)
      ? this.grid.ownerDocument.activeElement
      : null;
    const focusKey = focused?.closest(".lsd-card")?.dataset.key;
    this.grid.empty();
    if (!items.length)
      this.grid.createDiv({
        cls: "lsd-empty",
        text: !this.hub.ready
          ? t("正在读取逻辑图…", "Loading graphs…")
          : q
            ? t(
                "没有匹配项，请尝试其他关键词。",
                "No matches. Try another search.",
              )
            : filter === "pins"
              ? t(
                  "点击输出卡片的图钉，把它放到这里。",
                  "Pin an output to see it here.",
                )
              : !rows.length && !graphs
                ? t(
                    "打开逻辑图，选择「信号端口 → 输出端」，连接一个上游节点。",
                    "Open a graph, add Signal Ports → Output and connect an input.",
                  )
                : t("此分类下暂无项目", "Nothing in this category yet"),
      });
    for (const row of items) {
      const card = this.grid.createDiv("lsd-card");
      card.dataset.key = row.key || row.path;
      card.dataset.kind = row.kind || "graphs";
      const top = card.createDiv("lsd-line");
      const open = button(
        top,
        null,
        row.title,
        () => this.go(row.path, row.id),
        true,
      );
      open.addClass("lsd-name");
      open.title = row.path;
      if (graphs) {
        button(top, "arrow-up-right", t("打开图", "Open graph"), () =>
          this.go(row.path),
        );
        card.createDiv({ cls: "lsd-path", text: row.path });
        card.createDiv({
          cls: "lsd-count",
          text: l.all + " · " + (counts.get(row.path) || 0),
        });
        continue;
      }
      const pinned = this.pins.has(row.key);
      const pin = button(
        top,
        "pin",
        pinned ? t("取消置顶", "Unpin") : t("置顶", "Pin"),
        () => {
          if (pinned) this.pins.delete(row.key);
          else this.pins.add(row.key);
          this.app.saveLocalStorage(pinKey, [...this.pins]);
          this.draw();
        },
      );
      pin.setAttribute("aria-pressed", String(pinned));
      card.createDiv({
        cls: "lsd-path",
        text: graphName(row.path),
        attr: { title: row.path },
      });
      const line = card.createDiv("lsd-line lsd-value");
      line.createEl("strong", { text: percent(row.confidence) });
      line.createSpan({
        cls: "lsd-state",
        text:
          row.error === "cycle"
            ? t("循环引用", "Cycle")
            : row.error
              ? t("计算异常", "Invalid")
              : l[row.kind],
      });
      const track = card.createDiv("lsd-track");
      if (row.confidence != null)
        track.createDiv().style.width = row.confidence * 100 + "%";
      track.createEl("i").style.left = row.threshold * 100 + "%";
      const bottom = card.createDiv("lsd-line lsd-bottom");
      bottom.createSpan({
        text: t("开启阈值 > ", "On above ") + percent(row.threshold),
      });
      button(bottom, "git-branch", t("分析与推演", "Analyze"), () =>
        this.panel.analyze(row.key),
      );
      button(
        bottom,
        "history",
        t("记录", "History"),
        () => history(this, row),
        true,
      );
      if (focusKey === row.key && focused)
        card
          .querySelectorAll("button")
          [
            focused.classList.contains("lsd-name")
              ? 0
              : focused.hasAttribute("aria-pressed")
                ? 1
                : 2
          ]?.focus({ preventScroll: true });
    }
    this.tip.setText(
      graphs
        ? t(
            "包含当前库的所有 .shclogic 文件。",
            "All .shclogic files in this vault.",
          )
        : t(
            "点击输出名称定位节点。竖线表示阈值，未知表示当前没有有效数值。",
            "Select an output to locate its node. The tick marks its threshold. Unknown means no valid value.",
          ),
    );
  }
}
function install(plugin, create) {
  plugin.registerView(type, (leaf) => new Dashboard(leaf, plugin, create));
  const open = async () => {
    const ws = plugin.app.workspace;
    let leaf = ws.getLeavesOfType(type)[0];
    if (!leaf) {
      leaf = ws.getLeaf("tab");
      await leaf.setViewState({ type, active: true });
    }
    await ws.revealLeaf(leaf);
    ws.setActiveLeaf(leaf, { focus: true });
  };
  plugin.openDashboard = open;
  plugin.dashboardRibbon = plugin.addRibbonIcon(
    "layout-dashboard",
    "Logic Schematic · " + title(),
    open,
  );
  plugin.addCommand({ id: "dashboard", name: title(), callback: open });
}
function relabel(plugin) {
  const picker=plugin.app.commands.commands[plugin.manifest.id+":templates"];
  if(picker)picker.name="Logic Schematic: "+require("./graph-templates").title();
  plugin.dashboardRibbon?.setAttribute(
    "aria-label",
    "Logic Schematic · " + title(),
  );
  const cmd = plugin.app.commands.commands[plugin.manifest.id + ":dashboard"];
  if (cmd) cmd.name = "Logic Schematic: " + title();
  for (const leaf of plugin.app.workspace.getLeavesOfType(type))
    leaf.view.build?.();
}
module.exports = { install, relabel, title };
