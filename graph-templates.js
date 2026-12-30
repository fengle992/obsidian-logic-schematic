const { getLanguage } = require("./i18n");
const { base } = require("./domains");
const ports = require("./ports");
const { evaluate } = require("./logic");
const t = (zh, en) => (getLanguage() === "en" ? en : zh);
const title = () => t("模板选择", "Templates");
const key = "logic-schematic:templates-v1";
function library() {
  return [
    [
      "clipboard-check",
      t("项目交付", "Project delivery"),
      t(
        "检查开发、测试和文档是否都已达标。",
        "Check implementation, testing and documentation.",
      ),
      "AND",
      t(
        "开发完成|测试通过|文档齐全|交付准备度",
        "Implementation|Tests|Documentation|Readiness",
      ),
      [0.95, 0.8, 0.6],
      0.75,
    ],
    [
      "book-open",
      t("学习进度", "Study progress"),
      t(
        "汇总课程、练习和复习的平均进度。",
        "Average lessons, practice and review.",
      ),
      "AVG",
      t(
        "课程学习|完成练习|知识复习|总体进度",
        "Lessons|Practice|Review|Overall progress",
      ),
      [0.9, 0.6, 0.3],
      0.7,
    ],
    [
      "route",
      t("备选方案", "Alternative plans"),
      t(
        "只要有一条路线可行，就可以推进。",
        "Proceed if at least one route is viable.",
      ),
      "OR",
      t(
        "自主完成|团队协作|外部支持|方案可行性",
        "In-house|Teamwork|External help|Feasibility",
      ),
      [0.4, 0.8, 0.55],
      0.7,
    ],
    [
      "shopping-bag",
      t("购买决策", "Purchase decision"),
      t(
        "综合需求与性价比，同时检查预算限制。",
        "Balance needs and value, subject to budget.",
      ),
      "AND",
      t(
        "使用频率|性能匹配|性价比|综合价值|预算充足|购买意愿",
        "Usage|Fit|Value for money|Overall value|Budget|Purchase readiness",
      ),
      [0.8, 0.9, 0.7, null, 0.6],
      0.7,
      "AVG",
    ],
    [
      "calendar-check",
      t("习惯打卡", "Habit tracker"),
      t(
        "用三个每日目标的完成情况计算达成率。",
        "Track the completion of three daily goals.",
      ),
      "AVG",
      t(
        "阅读|运动|写日记|今日达成率",
        "Reading|Exercise|Journaling|Daily completion",
      ),
      [1, 1, 0],
      0.8,
    ],
    [
      "git-branch",
      t("发布审核", "Release review"),
      t(
        "必须通过质量检查，并获得至少一位审核人批准。",
        "Require a quality check and at least one approval.",
      ),
      "AND",
      t(
        "审核人 A|审核人 B|审核人 C|获得批准|质量检查|允许发布",
        "Reviewer A|Reviewer B|Reviewer C|Approved|Quality check|Release",
      ),
      [0, 1, 0, null, 1],
      0.75,
      "OR",
    ],
  ].map(([icon, name, desc, gate, text, values, threshold, join]) => ({
    icon,
    name,
    desc,
    gate,
    labels: text.split("|"),
    values,
    threshold,
    join,
  }));
}
function build(c) {
  const types = base(),
    nodes = c.labels.map((title, i) => {
      const last = i === c.labels.length - 1,
        junction = !last && c.values[i] === null;
      return {
        id: crypto.randomUUID(),
        title,
        kind: last ? types.findIndex((x) => x.builtin === ports.OUT) : 0,
        gate: junction ? c.join : c.gate,
        note: "",
        ...(last
          ? { threshold: c.threshold }
          : junction
            ? { junctor: true }
            : { conf: c.values[i], on: c.values[i] > 0.5 }),
      };
    });
  const edges = nodes
    .slice(0, -1)
    .map((n, i) => [n.id, c.join && i < 3 ? nodes[3].id : nodes.at(-1).id]);
  return {
    version: 2,
    types,
    defaultGate: c.gate,
    defaultJunctor: "AND",
    dir: "TB",
    display: { confidence: true },
    nodes,
    edges,
  };
}
function snapshot(d) {
  const copy = structuredClone(d);
  for (const n of copy.nodes) {
    if (n.timer) {
      n.timer.start = null;
      n.timer.elapsed = 0;
    }
    if (n.ai) delete n.ai.result;
  }
  return copy;
}
function button(p, name, fn, icon) {
  const b = p.createEl("button", { attr: { type: "button" } });
  if (icon) require("obsidian").setIcon(b.createSpan(), icon);
  b.createSpan({ text: name });
  b.onclick = fn;
  return b;
}
function open(plugin, view) {
  const { Modal, Notice, setIcon } = require("obsidian");
  const app = plugin.app,
    m = new Modal(app),
    p = m.contentEl;
  m.modalEl.addClass("lst-modal");
  m.setTitle(title());
  const original = view?.d,
    empty = original && !original.nodes.length && !original.edges.length;
  const saved = () => app.loadLocalStorage(key) || [];
  const note = p.createDiv({
    cls: "lst-note",
    text: empty
      ? t(
          "模板将应用到这张空图，可撤销。",
          "Apply a template to this empty graph. You can undo it.",
        )
      : t(
          "选择模板后新建逻辑图，保留当前文件。",
          "Templates open in a new graph. Your current file stays unchanged.",
        ),
  });
  const tools = p.createDiv("lst-tools"),
    grid = p.createDiv("lst-grid");
  let mine = false,
    working = false;
  async function apply(c) {
    if (working) return;
    working = true;
    try {
      const graph = c.graph ? snapshot(c.graph) : build(c);
      evaluate(graph);
      if (
        empty &&
        view.d === original &&
        view.contentEl.isConnected &&
        !view.d.nodes.length &&
        !view.d.edges.length
      ) {
        view.commit((d) => {
          const meta = d.meta;
          for (const k of Object.keys(d)) delete d[k];
          Object.assign(d, graph);
          if (meta) d.meta = { ...graph.meta, ...meta };
        }, true);
        await view.save();
      } else await plugin.createGraph(c.name, graph);
      m.close();
    } catch (e) {
      new Notice(e.message);
    } finally {
      working = false;
    }
  }
  function render() {
    tools.empty();
    grid.empty();
    for (const [custom, label] of [
      [false, t("内置模板", "Built-in")],
      [true, t("我的模板", "My templates")],
    ]) {
      const b = button(tools, label, () => {
        mine = custom;
        render();
      });
      b.setAttribute("aria-pressed", String(mine === custom));
    }
    if (original?.nodes.length)
      button(
        tools,
        t("保存当前图为模板", "Save as template"),
        save,
        "plus",
      ).addClass("lst-save");
    const items = mine ? saved() : library();
    if (!items.length)
      grid.createDiv({
        cls: "lst-none",
        text: t(
          "打开一张已有节点的图，点击「保存当前图为模板」即可复用。",
          "Open a graph with nodes and choose Save as template to reuse it.",
        ),
      });
    for (const c of items) {
      const card = grid.createDiv("lst-card"),
        head = card.createDiv("lst-head");
      setIcon(head.createSpan(), c.icon || "workflow");
      head.createEl("strong", { text: c.name });
      if (mine) {
        const del = button(head, t("删除", "Delete"), () => {
          del.setText(t("确认删除", "Confirm delete"));
          del.onclick = () => {
            app.saveLocalStorage(
              key,
              saved().filter((x) => x.id !== c.id),
            );
            render();
          };
        });
        del.addClass("lst-delete");
      }
      card.createDiv({
        cls: "lst-desc",
        text:
          c.desc ||
          c.graph.nodes
            .slice(0, 4)
            .map((n) => n.title)
            .join(" · "),
      });
      const bottom = card.createDiv("lst-foot");
      bottom.createSpan({
        text:
          (c.graph?.nodes.length || c.labels.length) +
          t(" 个节点", " nodes") +
          " · " +
          (c.graph?.defaultGate ||
            [c.join, c.gate].filter(Boolean).join(" → ") ||
            "—"),
      });
      button(
        bottom,
        empty ? t("应用模板", "Apply") : t("新建图", "Create graph"),
        () => apply(c),
        "arrow-right",
      );
    }
  }
  function save() {
    const dialog = new Modal(app);
    dialog.setTitle(t("保存当前图为模板", "Save as template"));
    const field = dialog.contentEl.createEl("input", {
      type: "text",
      placeholder: t("模板名称", "Template name"),
    });
    field.value = view.file?.basename || "";
    field.style.width = "100%";
    dialog.contentEl.createEl("p", {
      text: t(
        "保存在本设备的当前库中。保留笔记和图引用，重置定时器，清除 AI 回答。",
        "Stored locally for this vault. References are retained. Timers reset and AI answers are removed.",
      ),
    });
    const confirm = button(dialog.contentEl, t("保存", "Save"), () => {
      const name = field.value.trim();
      if (!name || /[\\/:*?"<>|]/.test(name) || /^[.]+$/.test(name))
        return new Notice(t("请输入有效的文件名", "Enter a valid filename"));
      const items = saved();
      if (items.some((x) => x.name === name))
        return new Notice(t("模板名称已存在", "Template name already exists"));
      try {
        app.saveLocalStorage(key, [
          { id: crypto.randomUUID(), name, graph: snapshot(original) },
          ...items,
        ]);
        dialog.close();
        mine = true;
        render();
      } catch (e) {
        new Notice(e.message);
      }
    });
    confirm.addClass("mod-cta");
    field.onkeydown = (e) => {
      if (e.key === "Enter" && !e.isComposing) confirm.click();
    };
    dialog.open();
    field.select();
  }
  render();
  m.open();
}
module.exports = { open, title, library, build, snapshot };
