const { Modal, Notice, setIcon } = require("obsidian");
const { kind, manual, simulate, t, pct, date } = require("./monitor");
const { graphName } = require("./graph-files"),
  ports = require("./ports"),
  clock = require("./timer"),
  trigger = require("./trigger"),
  ai = require("./ai-role");
const key = "ls-boards-v1";
const list = () => ({
  watch: t("重点关注", "Watchlist"),
  alerts: t("预警中心", "Alerts"),
  trend: t("置信度趋势", "Confidence trend"),
  automation: t("定时器与触发器", "Timers & triggers"),
  activity: t("最近活动", "Activity"),
  agents: t("AI 智能体", "AI agents"),
  signals: t("信号监视器", "Signals"),
  controls: t("手动输入", "Manual inputs"),
  links: t("跨图依赖", "Graph dependencies"),
  services: t("MCP 服务", "MCP services"),
  value: t("数值卡片", "Value"),
  ring: t("环形仪表", "Gauge"),
  bar: t("进度条", "Progress"),
  lamp: t("状态灯", "Indicator"),
  text: t("文本与 AI 回答", "Text & AI response"),
  toggle: t("开关与调节", "Switch & slider"),
  timer: t("倒计时", "Countdown"),
  action: t("快捷按钮", "Quick action"),
  mini: t("迷你逻辑图", "Mini graph"),
});
const icons = {
  watch: "star",
  alerts: "bell",
  trend: "chart-no-axes-combined",
  automation: "timer",
  activity: "history",
  agents: "bot",
  signals: "radio",
  controls: "sliders-horizontal",
  links: "workflow",
  services: "server",
};
const defaults = () =>
  ["watch", "alerts", "trend", "automation", "agents", "activity"].map(
    (type) => ({ type, w: 2 }),
  );
function select(p, options, value, fn) {
  const s = p.createEl("select");
  for (const [v, label] of options)
    s.createEl("option", { value: v, text: label });
  if (value != null) s.value = value;
  s.onchange = () => fn(s.value);
  return s;
}
function muted(p, text) {
  return p.createDiv({ cls: "lsc-muted", text });
}
function dialog(app, title) {
  const m = new Modal(app);
  m.setTitle(title);
  m.contentEl.addClass("lsc-dialog");
  m.open();
  return m;
}
function label(r) {
  return r.n.title || r.n.ai?.role || r.n.id;
}
function bar(p, v) {
  const b = p.createDiv("lsc-meter");
  b.createDiv().style.width = Math.max(0, Math.min(100, v * 100)) + "%";
}
class Panel {
  constructor(v, button) {
    this.v = v;
    this.h = v.hub;
    this.app = v.app;
    this.btn = button;
    this.tab = "home";
    this.data = this.app.loadLocalStorage(key) || {
      active: 0,
      boards: [{ name: "", items: defaults() }],
    };
    this.tick = new Set();
    v.registerInterval(
      setInterval(() => {
        if (v.contentEl.isConnected) for (const f of this.tick) f();
      }, 1000),
    );
  }
  get board() {
    return this.data.boards[this.data.active];
  }
  save() {
    this.app.saveLocalStorage(key, this.data);
    this.v.draw();
  }
  rename(old, path) {
    for (const b of this.data.boards)
      for (const c of b.items)
        if (c.key) {
          const [p, id] = JSON.parse(c.key);
          if (p === old) c.key = ports.id(path, id);
        }
    this.app.saveLocalStorage(key, this.data);
  }
  mount(wrap, actions) {
    this.btn(
      actions,
      "camera",
      t("快照与每日报告", "Snapshots & daily report"),
      () => this.snapshot(),
    );
    this.btn(actions, "maximize", t("专注模式", "Focus mode"), () => {
      const el = this.v.contentEl;
      el.toggleClass("lsc-focus", !el.hasClass("lsc-focus"));
    });
    this.v.registerDomEvent(wrap.ownerDocument, "keydown", (e) => {
      if (e.key === "Escape") this.v.contentEl.removeClass("lsc-focus");
    });
    this.nav = wrap.createDiv("lsc-nav");
    this.area = wrap.createDiv("lsc-area");
  }
  snapshot() {
    const m = dialog(this.app, t("状态快照", "Status snapshots")),
      p = m.contentEl,
      mon = this.h.monitor;
    muted(
      p,
      t(
        "输出端状态保存到库内 Logic Schematic Reports 文件夹。启用后每天首次运行时生成一份。",
        "Outputs are saved to Logic Schematic Reports once per day while Obsidian is running.",
      ),
    );
    const l = p.createEl("label"),
      c = l.createEl("input", { type: "checkbox" });
    l.createSpan({
      text: t("每天自动生成 Markdown", "Daily Markdown snapshot"),
    });
    c.checked = mon.daily;
    c.onchange = () => {
      mon.daily = c.checked;
      this.app.saveLocalStorage("ls-daily", mon.daily);
      if (mon.daily && this.h.ready) mon.auto();
    };
    this.btn(
      p,
      "camera",
      t("立即生成并打开", "Save and open"),
      async () => {
        try {
          const file = await mon.report();
          m.close();
          await this.app.workspace.getLeaf("tab").openFile(file);
        } catch (e) {
          new Notice(e.message);
        }
      },
      true,
    );
  }
  index() {
    this.nodes = new Map();
    this.alerts = [];
    for (const path of this.h.invalid)
      this.alerts.push({ path, msg: t("文件格式异常", "Invalid file") });
    for (const [path, d] of this.h.graphs) {
      const s = this.h.samples.get(path);
      if (!s) {
        this.alerts.push({
          path,
          msg: t("循环引用或计算失败", "Cycle or evaluation failure"),
        });
        continue;
      }
      for (const n of d.nodes) {
        const id = n.id,
          k = ports.id(path, id),
          type = kind(d, n),
          value = s.scores.get(id),
          ref = s.refs.get(id),
          r = { path, n, s, key: k, type, value, manual: manual(s, n) };
        this.nodes.set(k, r);
        const out = this.h.results.get(k);
        let msg =
          ref?.error ||
          (out?.state === false
            ? t("未超过阈值", "Below or at threshold") +
              " " +
              pct(out.threshold)
            : out?.state === null
              ? t("输出未知", "Unknown output")
              : "");
        if (type === "node") {
          const { parseRef, titleRefs } = require("./refs");
          const targets = [
            parseRef(n.note),
            ...(this.v.plugin.settings.titleLinks ? titleRefs(n.title) : []),
          ];
          if (
            targets.some(
              (x) =>
                x?.target?.split("#")[0] &&
                !this.app.metadataCache.getFirstLinkpathDest(
                  x.target.split("#")[0],
                  path,
                ),
            )
          )
            msg = t("笔记引用失效", "Broken note link");
        }
        if (msg) this.alerts.push({ path, r, msg: String(msg) });
      }
    }
  }
  render(rows) {
    if (this.drag) return;
    this.rows = rows;
    this.tick.clear();
    this.nav.empty();
    this.area.empty();
    const tabs = {
      home: t("概览", "Overview"),
      outputs: t("输出端", "Outputs"),
      signals: t("信号与控制", "Signals"),
      automation: t("自动化", "Automation"),
      links: t("依赖关系", "Dependencies"),
      activity: t("运行日志", "Log"),
    };
    for (const [id, name] of Object.entries(tabs)) {
      const b = this.btn(
        this.nav,
        null,
        name,
        () => {
          this.tab = id;
          this.edit = false;
          if (id === "outputs") this.v.filter = "all";
          this.v.draw();
        },
        true,
      );
      b.setAttribute("aria-pressed", String(this.tab === id));
    }
    if (this.tab === "outputs") return;
    this.index();
    const home = this.tab === "home",
      toolbar = this.area.createDiv("lsc-tools");
    if (home) {
      select(
        toolbar,
        this.data.boards.map((b, i) => [
          String(i),
          b.name || t("我的仪表盘", "My dashboard"),
        ]),
        this.data.active,
        (i) => {
          this.data.active = +i;
          this.save();
        },
      );
      this.btn(toolbar, "settings-2", t("管理仪表盘", "Manage boards"), () =>
        this.manage(),
      );
      toolbar.createDiv("lsc-space");
      this.btn(
        toolbar,
        "plus",
        t("添加组件", "Add widget"),
        () => this.choose(),
        true,
      );
      this.btn(
        toolbar,
        this.edit ? "check" : "pencil",
        this.edit ? t("完成", "Done") : t("编辑布局", "Edit layout"),
        () => {
          this.edit = !this.edit;
          this.v.draw();
        },
        true,
      );
    } else toolbar.remove();
    const grid = this.area.createDiv("lsc-grid");
    const items = home
      ? this.board.items
      : {
          signals: ["signals", "controls"],
          automation: ["automation", "agents", "services"],
          links: ["links"],
          activity: ["activity"],
        }[this.tab].map((type) => ({
          type,
          w: ["links", "activity"].includes(type) ? 4 : 2,
        }));
    if (!items.length)
      muted(grid, t("点击添加组件开始布局", "Add a widget to get started"));
    items.forEach((c, i) => {
      const card = grid.createDiv("lsc-widget");
      card.style.setProperty("--span", c.w || 2);
      if (!home) card.addClass("lsc-full");
      const top = card.createDiv("lsc-top"),
        icon = top.createSpan();
      setIcon(icon, icons[c.type] || "square-activity");
      top.createEl("strong", { text: c.name || list()[c.type] });
      if (home && this.edit) this.editor(card, top, c, i);
      const body = card.createDiv("lsc-body");
      if (c.height) body.style.height = c.height + "px";
      try {
        this.widget(body, c, home);
      } catch (e) {
        muted(body, e.message);
      }
      if (!body.childElementCount) muted(body, t("暂无项目", "No items"));
    });
  }
  manage() {
    const m = dialog(this.app, t("管理仪表盘", "Manage dashboards")),
      p = m.contentEl;
    const name = p.createEl("input", {
      placeholder: t("仪表盘名称", "Board name"),
    });
    name.value = this.board.name;
    const done = () => {
      m.close();
      this.save();
    };
    this.btn(
      p,
      "plus",
      t("新建空白仪表盘", "Create blank board"),
      () => {
        if (!name.value.trim()) return name.focus();
        this.data.active =
          this.data.boards.push({ name: name.value.trim(), items: [] }) - 1;
        done();
      },
      true,
    );
    this.btn(
      p,
      "pencil",
      t("重命名当前仪表盘", "Rename current board"),
      () => {
        if (name.value.trim()) {
          this.board.name = name.value.trim();
          done();
        }
      },
      true,
    );
    if (this.data.boards.length > 1) {
      const b = this.btn(
        p,
        "trash",
        t("删除当前仪表盘", "Delete board"),
        () => {
          b.setText(t("再点一次确认删除", "Click again to delete"));
          b.onclick = () => {
            this.data.boards.splice(this.data.active, 1);
            this.data.active = 0;
            done();
          };
        },
        true,
      );
    }
  }
  choose(old) {
    const m = dialog(this.app, t("配置组件", "Configure widget")),
      p = m.contentEl;
    const c = { w: 2, ...old },
      name = p.createEl("input", {
        placeholder: t("自定义标题（可选）", "Optional title"),
      });
    name.value = c.name || "";
    const types = Object.entries(list()),
      type = select(p, types, c.type || "ring", () => populate()),
      box = p.createDiv();
    let binding;
    const populate = () => {
      box.empty();
      binding = null;
      const k = type.value;
      if (icons[k] && k !== "trend") return;
      const options = [...this.nodes.values()]
        .filter((r) =>
          k === "trend"
            ? r.type === "output"
            : k === "toggle"
              ? r.manual
              : k === "timer"
                ? r.type === "timer"
                : true,
        )
        .map((r) => [r.key, graphName(r.path) + " / " + label(r)]);
      if (k === "trend")
        options.unshift(["", t("自动选择输出", "Automatic output")]);
      binding = select(
        box,
        options,
        options.some(([id]) => id === c.key) ? c.key : null,
        () => {},
      );
      if (!options.length)
        muted(box, t("没有可绑定的节点", "No eligible nodes"));
    };
    populate();
    this.btn(
      p,
      "check",
      t("保存组件", "Save widget"),
      () => {
        if (binding && !binding.value && type.value !== "trend") return;
        Object.assign(c, {
          name: name.value.trim(),
          type: type.value,
          key: binding?.value,
        });
        if (old) Object.assign(old, c);
        else this.board.items.push(c);
        m.close();
        this.save();
      },
      true,
    ).addClass("mod-cta");
  }
  editor(card, top, c, i) {
    const a = this.board.items,
      move = (from, to) => {
        if (to < 0 || to >= a.length) return;
        a.splice(to, 0, a.splice(from, 1)[0]);
        this.drag = null;
        this.save();
      };
    const tools = card.createDiv("lsc-tools");
    top.draggable = true;
    top.addClass("lsc-grab");
    top.ondragstart = (e) => {
      this.drag = { i };
      e.dataTransfer.setData("text/plain", String(i));
    };
    top.ondragend = () => {
      this.drag = null;
      card.removeClass("lsc-over");
    };
    card.ondragover = (e) => {
      if (this.drag) {
        e.preventDefault();
        card.addClass("lsc-over");
      }
    };
    card.ondragleave = () => card.removeClass("lsc-over");
    card.ondrop = (e) => {
      if (this.drag) {
        e.preventDefault();
        move(this.drag.i, i);
      }
    };
    this.btn(tools, "arrow-left", t("前移", "Earlier"), () => move(i, i - 1));
    this.btn(tools, "arrow-right", t("后移", "Later"), () => move(i, i + 1));
    select(
      tools,
      [
        ["1", "¼"],
        ["2", "½"],
        ["3", "¾"],
        ["4", "100%"],
      ],
      c.w,
      (w) => {
        c.w = +w;
        this.save();
      },
    );
    select(
      tools,
      [
        [0, t("自动", "Auto")],
        [160, "S"],
        [280, "M"],
        [420, "L"],
      ],
      c.height || 0,
      (h) => {
        c.height = +h;
        this.save();
      },
    );
    this.btn(tools, "settings", t("配置", "Configure"), () => this.choose(c));
    this.btn(tools, "x", t("移除组件", "Remove widget"), () => {
      a.splice(i, 1);
      this.save();
    });
  }
  row(p, r, detail) {
    const line = p.createDiv("lsc-row"),
      a = line.createDiv("lsc-main");
    const b = this.btn(
      a,
      null,
      label(r),
      () => this.v.go(r.path, r.n.id),
      true,
    );
    b.title = r.path;
    muted(a, graphName(r.path));
    if (detail != null) line.createSpan({ text: detail });
    return line;
  }
  async change(r, action) {
    const v = await this.v.go(r.path, r.n.id);
    if (!v?.d) return;
    const n = v.d.nodes.find((n) => n.id === r.n.id);
    if (!n || kind(v.d, n) !== r.type)
      return new Notice(t("节点已变化", "Node has changed"));
    if (r.type === "agent") return require("./ai-ui").execute(v, n, true);
    const refs = require("./dataview-input").resolve(
      this.app,
      r.path,
      v.d,
      this.v.plugin.settings.titleLinks,
    );
    const s = { d: v.d, refs, ...require("./logic").evaluate(v.d, refs) };
    if (r.type === "timer" ? s.controls.has(n.id) : !manual(s, n))
      return new Notice(
        t("此节点由其他信号控制", "Controlled by another signal"),
      );
    v.commit((d) => {
      const x = d.nodes.find((x) => x.id === n.id);
      if (r.type === "timer") {
        x.timer = clock.command(n, action);
        if (action === "fire")
          x.timer = {
            ...clock.config(n),
            elapsed: clock.config(n).delay * 1000,
            start: Date.now(),
          };
      } else {
        x.conf = action;
        x.on = action > 0.5;
      }
    });
    await v.save();
    await this.h.read(v.file);
    this.h.update();
    await this.v.plugin.openDashboard();
  }
  control(p, r) {
    const l = this.row(p, r, pct(r.value));
    this.btn(
      l,
      r.value > 0.5 ? "toggle-right" : "toggle-left",
      t("切换 0 / 100%", "Toggle 0 / 100%"),
      () => this.change(r, r.value > 0.5 ? 0 : 1),
    );
    const slider = p.createEl("input", {
      type: "range",
      attr: { min: 0, max: 100, step: 1, "aria-label": label(r) },
    });
    slider.value = Math.round(100 * r.value);
    slider.oninput = () =>
      l.querySelector(":scope > span").setText(slider.value + "%");
    slider.onchange = () => this.change(r, +slider.value / 100);
  }
  timer(p, r) {
    const line = this.row(p, r),
      text = line.createSpan(),
      runtime = r.s.timers.get(r.n.id);
    const draw = () =>
      text.setText(clock.summary(clock.effectiveState(r.n, runtime)));
    draw();
    this.tick.add(draw);
    if (runtime) return muted(p, t("由触发器控制", "Trigger controlled"));
    const tools = p.createDiv("lsc-tools");
    const run = clock.state(r.n).status === "running";
    for (const [action, icon, name] of [
      [
        run ? "pause" : "start",
        run ? "pause" : "play",
        run ? t("暂停", "Pause") : t("启动 / 恢复", "Start / resume"),
      ],
      ["reset", "rotate-ccw", t("复位", "Reset")],
      ["fire", "zap", t("立即触发", "Fire now")],
    ])
      this.btn(tools, icon, name, () => this.change(r, action), true);
  }
  widget(p, c, home) {
    const k = c.type,
      all = [...this.nodes.values()],
      mon = this.h.monitor;
    if (k === "alerts") {
      if (!this.alerts.length) muted(p, t("未发现异常", "No issues found"));
      for (const a of this.alerts) {
        if (a.r) this.row(p, a.r, a.msg).addClass("lsc-warn");
        else
          this.btn(
            p,
            null,
            graphName(a.path) + " · " + a.msg,
            () => this.v.go(a.path),
            true,
          );
      }
    } else if (k === "watch") {
      const pins = this.rows.filter((x) => this.v.pins.has(x.key));
      if (!pins.length)
        muted(
          p,
          t(
            "暂无置顶，显示前四个输出端",
            "Pin outputs to replace this preview",
          ),
        );
      for (const out of pins.length ? pins : this.rows.slice(0, 4)) {
        const r = this.nodes.get(out.key);
        if (!r) continue;
        const line = this.row(p, r, pct(r.value));
        this.btn(line, "git-branch", t("分析与推演", "Analyze"), () =>
          this.analyze(r.key),
        );
        bar(p, r.value);
      }
    } else if (k === "trend") this.trend(p, c);
    else if (k === "activity") {
      for (const e of mon.log.slice(0, home ? 20 : 200)) {
        const line = p.createDiv("lsc-row");
        muted(line, new Date(e.time).toLocaleString());
        if (e.path)
          this.btn(
            line,
            null,
            graphName(e.path) + " · " + e.text,
            () => this.v.go(e.path, e.id),
            true,
          );
        else line.createSpan({ text: e.text });
      }
    } else if (k === "services") {
      for (const [name, on] of [
        ["MCP · stdio", this.v.plugin.mcp?.running],
        ["MCP · HTTP", this.v.plugin.mcp?.web?.running],
      ])
        p.createDiv({
          cls: "lsc-row",
          text:
            name +
            " · " +
            (on ? t("运行中", "Running") : t("已停止", "Stopped")),
        });
      muted(
        p,
        t("访问模式", "Access") + " · " + this.v.plugin.settings.mcpMode,
      );
    } else if (k === "links") {
      this.dependencyMap(p);
      for (const [path, d] of this.h.graphs)
        for (const n of d.nodes)
          if (ports.input(d, n)) {
            const ref = n.graphInput || {},
              out = this.h.results.get(ports.id(ref.path, ref.node)),
              line = p.createDiv("lsc-row");
            const a = this.btn(
              line,
              null,
              ref.path ? graphName(ref.path) : "?",
              () => this.v.go(ref.path, ref.node),
              true,
            );
            a.disabled = !ref.path;
            line.createSpan({
              text:
                "→ " +
                (out?.error ||
                  (!out ? t("引用失效", "Missing") : pct(out.confidence))) +
                " →",
            });
            this.btn(
              line,
              null,
              graphName(path) + " / " + n.title,
              () => this.v.go(path, n.id),
              true,
            );
          }
    } else if (
      k === "signals" ||
      k === "controls" ||
      k === "automation" ||
      k === "agents"
    ) {
      for (const r of all) {
        if (k === "signals" && ["data", "link", "output"].includes(r.type))
          this.row(
            p,
            r,
            {
              data: "Dataview",
              link: t("图输入", "Graph input"),
              output: t("输出", "Output"),
            }[r.type] +
              " · " +
              pct(r.value),
          );
        if (k === "controls" && r.manual) this.control(p, r);
        if (k === "automation") {
          if (r.type === "timer") this.timer(p, r);
          if (r.type === "trigger")
            this.row(p, r, trigger.summary(r.n, r.value));
        }
        if (k === "agents" && r.type === "agent") {
          const result = r.n.ai?.result;
          const l = this.row(
            p,
            r,
            this.h.runningAI?.has(r.key)
              ? t("运行中", "Running")
              : r.value == null
                ? result
                  ? t("待更新", "Stale")
                  : t("待运行", "Ready")
                : pct(r.value),
          );
          this.btn(
            l,
            "play",
            t("运行智能体及上游", "Run with upstream agents"),
            () => this.change(r),
          );
          if (result) {
            muted(
              p,
              [
                result.model,
                result.tokens != null ? result.tokens + " tokens" : "",
                new Date(result.time).toLocaleString(),
              ]
                .filter(Boolean)
                .join(" · "),
            );
            p.createEl("details")
              .createEl("summary", { text: t("查看回答", "View response") })
              .parentElement.createDiv({ text: result.text });
          }
        }
      }
    } else {
      const r = this.nodes.get(c.key);
      if (!r)
        return muted(
          p,
          t("节点不可用，请重新绑定", "Unavailable node. Edit binding."),
        );
      if (k === "toggle" && r.manual) return this.control(p, r);
      if (k === "timer" && r.type === "timer") return this.timer(p, r);
      this.row(p, r);
      if (k === "mini") return this.mini(p, r);
      if (k === "text")
        return p.createDiv({
          text:
            r.n.ai?.result?.text ||
            r.n.comment ||
            r.n.text ||
            r.n.note ||
            label(r),
        });
      if (k === "action" && r.type === "timer" && !r.s.controls.has(r.n.id))
        return this.btn(
          p,
          "zap",
          t("立即触发", "Fire now"),
          () => this.change(r, "fire"),
          true,
        );
      if (k === "action" && r.manual)
        return this.btn(
          p,
          "toggle-right",
          r.value > 0.5 ? t("关闭", "Switch off") : t("开启", "Switch on"),
          () => this.change(r, r.value > 0.5 ? 0 : 1),
          true,
        );
      if (k === "action")
        return this.btn(
          p,
          "play",
          r.type === "agent"
            ? t("运行智能体", "Run agent")
            : t("定位节点", "Locate node"),
          () =>
            r.type === "agent" ? this.change(r) : this.v.go(r.path, r.n.id),
          true,
        );
      const val = p.createDiv({
        cls: "lsc-number",
        text: r.s.numbers.has(r.n.id) ? String(r.value ?? "—") : pct(r.value),
      });
      if (k === "ring") {
        val.addClass("lsc-ring");
        val.style.setProperty(
          "--amount",
          Math.min(100, Math.max(0, r.value * 100)) + "%",
        );
      }
      if (k === "bar") bar(p, r.value);
      if (k === "lamp") {
        const state = r.value == null ? null : r.s.values.get(r.n.id);
        val.setText("● " + (state == null ? "—" : state ? "ON" : "OFF"));
        val.style.color =
          state == null
            ? "var(--text-muted)"
            : state
              ? "var(--color-green)"
              : "var(--color-orange)";
      }
    }
  }

  dependencyMap(p) {
    const dagre = require("@dagrejs/dagre"),
      g = new dagre.graphlib.Graph()
        .setGraph({
          rankdir: "LR",
          ranksep: 60,
          nodesep: 20,
          marginx: 10,
          marginy: 10,
        })
        .setDefaultEdgeLabel(() => ({}));
    for (const [path, d] of this.h.graphs)
      for (const n of d.nodes)
        if (ports.input(d, n) && n.graphInput?.path) {
          const from = n.graphInput.path;
          for (const id of [from, path])
            g.setNode(id, { width: 170, height: 42 });
          g.setEdge(from, path);
        }
    if (!g.nodeCount()) return;
    dagre.layout(g);
    const { width, height } = g.graph(),
      svg = plot(p, "0 0 " + width + " " + height);
    svg.style.maxHeight = "360px";
    const markerId = "lsc-arrow-" + Math.random().toString(36).slice(2);
    const marker = shape(shape(svg, "defs", {}), "marker", {
      id: markerId,
      markerWidth: 8,
      markerHeight: 8,
      refX: 7,
      refY: 4,
      orient: "auto",
    });
    shape(marker, "path", { d: "M0 0L8 4L0 8Z", fill: "var(--text-muted)" });
    for (const e of g.edges())
      shape(svg, "polyline", {
        points: g
          .edge(e)
          .points.map((q) => q.x + "," + q.y)
          .join(" "),
        fill: "none",
        stroke: "var(--text-muted)",
        "stroke-width": 1.5,
        "marker-end": "url(#" + markerId + ")",
      });
    for (const id of g.nodes()) {
      const { x, y } = g.node(id),
        group = shape(svg, "g", { role: "button", tabindex: 0 }),
        name = graphName(id.split("/").pop());
      shape(group, "rect", {
        x: x - 85,
        y: y - 21,
        width: 170,
        height: 42,
        rx: 9,
        fill: "var(--background-secondary)",
        stroke: this.h.samples.has(id)
          ? "var(--interactive-accent)"
          : "var(--color-orange)",
      });
      const txt = shape(group, "text", {
        x,
        y: y + 4,
        "text-anchor": "middle",
      });
      txt.style.fill = "var(--text-normal)";
      txt.textContent = name.length > 13 ? name.slice(0, 12) + "…" : name;
      shape(group, "title", {}).textContent = id;
      group.style.cursor = "pointer";
      group.onclick = () => this.v.go(id);
      group.onkeydown = (e) => {
        if (e.key === "Enter") group.onclick();
      };
    }
  }
  mini(p, r) {
    const { nodes, edges } = r.s.d;
    const dagre = require("@dagrejs/dagre"),
      g = new dagre.graphlib.Graph()
        .setGraph({ rankdir: r.s.d.dir || "TB" })
        .setDefaultEdgeLabel(() => ({}));
    for (const n of nodes) g.setNode(n.id, { width: 24, height: 24 });
    for (const [a, b] of edges) g.setEdge(a, b);
    dagre.layout(g);
    const points = nodes.map((n) => [g.node(n.id).x, g.node(n.id).y]);
    const index = new Map(nodes.map((n, i) => [n.id, i])),
      svg = plot(p, "0 0 420 190");
    const scale = (axis) => {
      const a = points.map((x) => x[axis]),
        min = Math.min(...a),
        max = Math.max(...a);
      return (v) =>
        max === min
          ? axis
            ? 95
            : 210
          : 15 + ((v - min) / (max - min)) * (axis ? 160 : 390);
    };
    const x = scale(0),
      y = scale(1),
      coords = points.map(([a, b]) => [x(a), y(b)]);
    for (const [a, b] of edges) {
      const [x1, y1] = coords[index.get(a)],
        [x2, y2] = coords[index.get(b)];
      shape(svg, "line", { x1, y1, x2, y2, stroke: "var(--text-muted)" });
    }
    nodes.forEach((n, i) => {
      const [cx, cy] = coords[i],
        dot = shape(svg, "circle", {
          cx,
          cy,
          r: n === r.n ? 7 : 4,
          fill: n === r.n ? "var(--interactive-accent)" : "var(--color-cyan)",
        });
      shape(dot, "title", {}).textContent = n.title;
      dot.onclick = () => this.v.go(r.path, n.id);
    });
  }
  trend(p, c) {
    const out = c.key
      ? this.rows.find((x) => x.key === c.key)
      : this.rows.find((x) => this.v.pins.has(x.key)) || this.rows[0];
    if (!out) return muted(p, t("没有可用输出端", "No available output"));
    const head = p.createDiv("lsc-row");
    head.createEl("strong", { text: out.title + " · " + pct(out.confidence) });
    const range = c.days || 7;
    select(
      head,
      [7, 30].map((x) => [x, x + t(" 天", " days")]),
      range,
      (x) => {
        c.days = +x;
        this.save();
      },
    );
    const records = this.app.loadLocalStorage("ls-days:" + out.key) || [],
      svg = plot(p, "0 0 440 144");
    for (const v of [0, 0.5, 1]) {
      const y = 120 - 100 * v;
      shape(svg, "line", {
        x1: 40,
        x2: 426,
        y1: y,
        y2: y,
        stroke: "var(--background-modifier-border)",
      });
      shape(svg, "text", { x: 0, y: y + 4 }).textContent = pct(v);
    }
    let prev;
    for (let i = 0; i < range; i++) {
      const d = new Date();
      d.setDate(d.getDate() - range + 1 + i);
      const day = date(d),
        rec = records.find((x) => x.day === day),
        x = 44 + (i * 366) / (range - 1);
      if (i === 0 || i === range - 1 || i === Math.floor(range / 2))
        shape(svg, "text", { x: x - 14, y: 141 }).textContent = day.slice(5);
      if (rec?.value == null) {
        prev = null;
        continue;
      }
      const y = 120 - 100 * rec.value;
      if (prev)
        shape(svg, "line", {
          x1: prev.x,
          y1: prev.y,
          x2: x,
          y2: y,
          stroke: "var(--interactive-accent)",
          "stroke-width": 2,
        });
      shape(
        shape(svg, "circle", {
          cx: x,
          cy: y,
          r: 4,
          fill: "var(--interactive-accent)",
        }),
        "title",
        {},
      ).textContent = day + " · " + pct(rec.value);
      prev = { x, y };
    }
    muted(
      p,
      graphName(out.path) +
        " · " +
        t(
          "每日末次观测，空白表示无数据",
          "Last daily reading. Gaps indicate missing data.",
        ),
    );
  }
  analyze(key) {
    this.index();
    const r = this.nodes.get(key);
    if (!r) return new Notice(t("暂时无法分析", "Analysis unavailable"));
    const { s, n } = r,
      m = dialog(this.app, label(r) + " · " + t("分析与推演", "What if")),
      p = m.contentEl;
    muted(
      p,
      t(
        "仅模拟当前图的输入，不写入文件。跨图输入按当前值处理。",
        "Local simulation only. Other graphs stay fixed. No edits are saved.",
      ),
    );
    const summary = p.createEl("h2"),
      advice = p.createDiv(),
      changes = new Map(),
      seen = new Set(),
      candidates = [];
    function visit(id) {
      if (seen.has(id)) return;
      seen.add(id);
      const inputs = [
        ...s.inputs.get(id).map((x) => x[0]),
        ...(s.controls.get(id) || []),
      ];
      if (!inputs.length || (s.refs.has(id) && !s.controls.has(id))) {
        const a = s.d.nodes.find((x) => x.id === id);
        if (
          !ai.is(s.d, a) &&
          !clock.isTimer(s.d, a) &&
          !trigger.is(s.d, a) &&
          !s.numbers.has(id) &&
          a !== n
        )
          candidates.push(a);
        return;
      }
      inputs.forEach(visit);
    }
    visit(n.id);
    const result = () => simulate(s, changes).get(n.id);
    const update = () => {
      const value = result();
      summary.setText(pct(r.value) + "  →  " + pct(value));
      advice.setText(
        value == null
          ? t(
              "请检查缺失输入、触发条件或 AI 结果",
              "Check inputs, triggers or AI results",
            )
          : value > this.h.results.get(key).threshold
            ? t("已超过开启阈值", "Above threshold")
            : t("未超过开启阈值", "At or below threshold"),
      );
    };
    update();
    const ranked = candidates
      .map((a) => {
        const trial = (v) => simulate(s, new Map([[a.id, v]])).get(n.id);
        const lo = trial(0),
          hi = trial(1);
        return { a, lo, hi, best: Math.max(lo ?? -Infinity, hi ?? -Infinity) };
      })
      .sort((a, b) => b.best - a.best);
    if (ranked.length) {
      const first = ranked[0];
      if (first.best > (r.value ?? -Infinity))
        muted(
          p,
          t("单项改善建议 · ", "Single-input suggestion · ") +
            first.a.title +
            " → " +
            (first.hi === first.best ? "100%" : "0%") +
            " · " +
            t("预计输出 ", "Projected output ") +
            pct(first.best),
        );
      muted(
        p,
        t(
          "按单独设为 0% 或 100% 后的最佳输出排序。可组合调节。",
          "Ranked by testing each input at 0% and 100%. Combine sliders to test scenarios.",
        ),
      );
    }
    for (const { a, lo, hi } of ranked) {
      const row = p.createDiv("lsc-row"),
        val = s.scores.get(a.id);
      row.createSpan({ text: a.title || a.id });
      const b = row.createEl("strong", { text: pct(val) });
      const slider = p.createEl("input", {
        type: "range",
        attr: { min: 0, max: 100, "aria-label": a.title },
      });
      slider.value = 100 * val;
      slider.oninput = () => {
        changes.set(a.id, +slider.value / 100);
        b.setText(slider.value + "%");
        update();
      };
      this.btn(row, "rotate-ccw", t("还原", "Reset"), () => {
        changes.delete(a.id);
        slider.value = 100 * val;
        b.setText(pct(val));
        update();
      });
      muted(
        p,
        t("单项测试", "Individual test") +
          " · 0% → " +
          pct(lo) +
          "  /  100% → " +
          pct(hi),
      );
    }
    for (const [id, w] of s.inputs.get(n.id)) {
      const a = this.nodes.get(ports.id(r.path, id));
      if (!a) continue;
      this.row(p, a, (a.n.gate || "") + " × " + w + " · " + pct(a.value));
    }
    this.btn(
      p,
      "sparkles",
      t("AI 分析与建议", "AI recommendations"),
      () =>
        this.suggest({
          output: label(r),
          threshold: this.h.results.get(key)?.threshold,
          current: r.value,
          scenario: result(),
          inputs: ranked.map(({ a, lo, hi }) => ({
            title: a.title,
            value: s.scores.get(a.id),
            test0: lo,
            test1: hi,
            scenario: changes.get(a.id),
          })),
        }),
      true,
    );
  }
  suggest(data) {
    const cfg = { ...this.v.plugin.settings },
      client = require("./ai-client"),
      m = dialog(this.app, t("确认 AI 分析", "Confirm AI analysis")),
      p = m.contentEl;
    if (!cfg.aiUrl || !cfg.aiModel)
      return muted(
        p,
        t(
          "请先在设置中配置 AI 服务和模型",
          "Configure an AI provider and model first",
        ),
      );
    let url;
    try {
      url = client.endpoint(cfg.aiUrl);
    } catch (e) {
      return muted(p, e.message);
    }
    muted(p, cfg.aiModel + " · " + url.href);
    muted(
      p,
      t(
        "将发送下方数据以分析制约因素并提供建议，可能产生费用。关闭可取消。",
        "Send these readings for analysis and recommendations. Charges may apply. Close to cancel.",
      ),
    );
    p.createEl("pre", { text: JSON.stringify(data, null, 2) });
    const ctl = new AbortController();
    m.onClose = () => ctl.abort();
    const b = this.btn(
      p,
      "send",
      t("确认发送", "Send"),
      async () => {
        b.disabled = true;
        const answer = p.createDiv({ text: t("分析中…", "Analyzing…") });
        try {
          const raw = await client.ask(
            cfg,
            this.app.secretStorage?.getSecret(client.secretId(url)),
            {
              role: "Decision analyst",
              task: "Explain constraints, limitations and next steps based only on the supplied scenarios.",
              inputs: [data],
            },
            ctl.signal,
          );
          answer.setText(ai.parseAnswer(raw).text);
        } catch (e) {
          answer.setText(e.message);
          b.disabled = false;
        }
      },
      true,
    );
  }
}
function shape(parent, name, attrs) {
  const s = parent.ownerDocument.createElementNS(
    "http://www.w3.org/2000/svg",
    name,
  );
  for (const [k, v] of Object.entries(attrs)) s.setAttribute(k, v);
  parent.appendChild(s);
  return s;
}
function plot(p, viewBox) {
  return shape(p, "svg", { class: "lsc-chart", viewBox });
}
module.exports = { Panel };
