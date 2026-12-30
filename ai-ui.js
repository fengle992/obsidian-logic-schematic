const { Modal, Menu, Setting, Notice } = require("obsidian");
const { t, roles, is, type, run, plan } = require("./ai-role");
const {
  endpoint,
  secretId,
  ask,
  presets,
  providerFor,
} = require("./ai-client");
const { base } = require("./domains");
function action(p, text, fn, primary = false) {
  const b = p.createEl("button", { text });
  b.onclick = fn;
  if (primary) b.addClass("mod-cta");
  return b;
}
function area(p, label, value, rows = 3) {
  const l = p.createEl("label", { text: label }),
    el = l.createEl(rows === 1 ? "input" : "textarea");
  el.value = value;
  el.rows = rows;
  el.style.width = "100%";
  el.style.display = "block";
  el.style.marginBottom = "12px";
  return el;
}
function settings(p, c) {
  const storage = p.app.secretStorage;
  const section = c.createEl("details");
  section.createEl("summary", {
    text: t("AI 智能体 · 模型与密钥", "AI Agents · Model and API key"),
  });
  section.createEl("p", {
    text: t(
      "支持 Chat Completions 兼容接口。仅手动运行时发送智能体、任务、直接上游的标题、数值、权重和智能体回答。结果保存在逻辑图中。",
      "Chat Completions compatible. Manual runs send agent instructions, task, direct input titles, values, weights and agent responses. Results are stored in the graph.",
    ),
  });
  const initial = providerFor(p.settings.aiUrl);
  const profiles = { ...p.settings.aiProfiles };
  if (p.settings.aiUrl)
    profiles[initial] = { url: p.settings.aiUrl, model: p.settings.aiModel };
  let current = initial;
  const provider = section
    .createEl("label", { text: t("模型服务", "Provider") })
    .createEl("select");
  provider.style.display = "block";
  provider.style.width = "100%";
  provider.style.marginBottom = "12px";
  provider.createEl("option", {
    value: "custom",
    text: t("自定义 · OpenAI 兼容", "Custom · OpenAI compatible"),
  });
  for (const name of Object.keys(presets))
    provider.createEl("option", { value: name, text: name });
  provider.value = initial;
  const url = area(
    section,
    t("服务地址", "Base URL"),
    p.settings.aiUrl || "",
    1,
  );
  url.placeholder = "http://127.0.0.1:11434/v1";
  const model = area(
    section,
    t("模型名称", "Model ID"),
    p.settings.aiModel || "",
    1,
  );
  const token = area(
    section,
    t("API 密钥（本地模型可留空）", "API key (optional for local models)"),
    "",
    1,
  );
  token.type = "password";
  token.autocomplete = "off";
  const status = section.createDiv({ cls: "setting-item-description" });
  function state() {
    try {
      const id = secretId(endpoint(url.value));
      status.setText(
        storage?.getSecret(id)
          ? t(
              "此地址已有密钥，留空保留。",
              "Key saved for this URL. Leave blank to keep it.",
            )
          : t("此地址未保存密钥。", "No key saved for this URL."),
      );
    } catch {
      status.setText(t("尚未配置服务。", "Service not configured."));
    }
  }
  state();
  url.readOnly = current !== "custom";
  provider.onchange = () => {
    profiles[current] = { url: url.value.trim(), model: model.value.trim() };
    current = provider.value;
    url.value = presets[current]?.url || profiles[current]?.url || "";
    model.value = profiles[current]?.model || presets[current]?.model || "";
    url.readOnly = current !== "custom";
    token.value = "";
    state();
  };
  url.oninput = () => {
    token.value = "";
    state();
  };
  new Setting(section)
    .setDesc(
      t(
        "仅发送一条测试消息，可能产生费用，不包含笔记内容。",
        "Sends one test message without notes. API charges may apply.",
      ),
    )
    .addButton((b) =>
      b.setButtonText(t("测试连接", "Test connection")).onClick(async () => {
        b.setDisabled(true);
        try {
          const u = endpoint(url.value);
          if (!model.value.trim())
            throw Error(t("请输入模型名称", "Enter a model ID"));
          const key = token.value.trim() || storage?.getSecret(secretId(u));
          if (providerFor(url.value) !== "custom" && !key)
            throw Error(t("请先填写 API 密钥", "Enter an API key first"));
          const reply = await ask(
            { aiUrl: url.value, aiModel: model.value.trim() },
            key,
            { task: 'Reply with JSON only: {"text":"OK","confidence":1}' },
          );
          require("./ai-role").parseAnswer(reply);
          new Notice(
            t("连接成功，返回格式有效", "Connected. Valid agent response."),
          );
        } catch (e) {
          new Notice(e.message);
        } finally {
          b.setDisabled(false);
        }
      }),
    );
  new Setting(section)
    .addButton((b) =>
      b
        .setButtonText(t("清除此地址的密钥", "Clear key for URL"))
        .onClick(() => {
          try {
            storage?.setSecret(secretId(endpoint(url.value)), "");
            token.value = "";
            state();
          } catch (e) {
            new Notice(e.message);
          }
        }),
    )
    .addButton((b) =>
      b
        .setButtonText(t("保存 AI 设置", "Save AI settings"))
        .setCta()
        .onClick(async () => {
          try {
            const u = endpoint(url.value);
            if (!model.value.trim())
              throw Error(t("请输入模型名称", "Enter a model ID"));
            if (token.value.trim()) {
              if (!storage)
                throw Error(
                  t(
                    "当前版本无安全密钥存储，请升级 Obsidian。",
                    "Upgrade Obsidian for secure secret storage.",
                  ),
                );
              storage.setSecret(secretId(u), token.value.trim());
              token.value = "";
            }
            if (
              await p.updateSettings({
                aiProfiles: {
                  ...p.settings.aiProfiles,
                  [current]: {
                    url: url.value.trim(),
                    model: model.value.trim(),
                  },
                },
                aiUrl: url.value.trim(),
                aiModel: model.value.trim(),
              })
            )
              new Notice(t("AI 设置已保存", "AI settings saved"));
            state();
          } catch (e) {
            new Notice(e.message);
          }
        }),
    );
}
function configure(v) {
  const m = new Modal(v.app);
  m.titleEl.setText(t("AI 模型设置", "AI model settings"));
  settings(v.aiPlugin, m.contentEl);
  m.contentEl.querySelector("details").open = true;
  m.open();
}
function open(v, n, team = false, preset = 1) {
  const original = v.d,
    m = new Modal(v.app),
    p = m.contentEl;
  m.titleEl.setText(
    n
      ? t("编辑 AI 智能体", "Edit AI Agent")
      : team
        ? t("多人协作", "Team workflow")
        : t("新建 AI 智能体", "New AI Agent"),
  );
  const list = roles();
  let role, ins;
  if (team) {
    p.createDiv({
      text: t(
        "主持人提出初步判断 → 分析师、风险审查员、执行顾问分别评估 → 决策人汇总。",
        "Facilitator → Analyst, Risk reviewer and Planner → Decision maker",
      ),
    });
  } else {
    const s = p.createEl("select");
    list.forEach(([label], i) =>
      s.createEl("option", { value: String(i), text: label }),
    );
    s.value = String(
      n
        ? Math.max(
            0,
            list.findIndex(([r]) => r === n.ai?.role),
          )
        : preset,
    );
    if (n && !list.some(([r]) => r === n.ai?.role)) s.value = "5";
    s.style.display = "block";
    s.style.marginBottom = "12px";
    role = area(
      p,
      t("智能体名称", "Agent name"),
      n?.ai?.role || list[preset][0],
      1,
    );
    ins = area(
      p,
      t("智能体职责", "Instructions"),
      n?.ai?.instruction ?? list[preset][1],
    );
    s.onchange = () => {
      role.value = list[s.value][0];
      ins.value = list[s.value][1];
    };
  }
  const task = area(
    p,
    t("任务或待判断的问题", "Task or proposition"),
    n?.ai?.task || "",
    4,
  );
  task.placeholder = t(
    "例如：结合上游证据，判断本周能否发布。",
    "Example: Can we ship this week given the upstream evidence?",
  );
  const parent =
    !n &&
    !v.edge &&
    original.nodes.find(
      (a) => a.id === v.selected && !require("./ports").output(original, a),
    );
  if (parent)
    p.createEl("p", {
      text: t("接收上游输入：", "Input from ") + parent.title,
    });
  action(
    p,
    n
      ? t("保存", "Save")
      : team
        ? t("创建 5 个智能体", "Create 5 agents")
        : t("创建智能体", "Create agent"),
    () => {
      if (v.d !== original)
        return new Notice(
          t("图已更改，请重新打开。", "Graph changed. Reopen this dialog."),
        );
      if (!team && !role.value.trim())
        return new Notice(t("请填写智能体名称", "Enter an agent name"));
      if (team && !task.value.trim())
        return new Notice(t("请先填写任务", "Enter a task"));
      const taskText = task.value.trim();
      let selected;
      v.commit((d) => {
        const kind = base(d.types).findIndex((x) => x.builtin === type);
        function create([name, instruction]) {
          const id = crypto.randomUUID();
          d.nodes.push({
            id,
            kind,
            title: name,
            gate: d.defaultGate || "OR",
            note: "",
            ai: { role: name, instruction, task: taskText },
          });
          return id;
        }
        if (n) {
          const x = d.nodes.find((x) => x.id === n.id);
          if (x.title === x.ai?.role) x.title = role.value.trim();
          x.ai = {
            ...x.ai,
            role: role.value.trim(),
            instruction: ins.value.trim(),
            task: taskText,
          };
          selected = n.id;
        } else if (team) {
          const [lead, ...rest] = list.slice(0, 5).map(create);
          selected = rest.pop();
          for (const id of rest) d.edges.push([lead, id], [id, selected]);
          if (parent) d.edges.push([parent.id, lead]);
        } else {
          selected = create([role.value.trim(), ins.value.trim()]);
          if (parent) d.edges.push([parent.id, selected]);
        }
        v.selected = selected;
        v.multi = [];
        v.edge = null;
      }, true);
      m.close();
      v.show(5);
    },
    true,
  );
  m.open();
}
function menu(v, b) {
  const m = new Menu();
  const add = (label, icon, fn) =>
    m.addItem((item) => item.setTitle(label).setIcon(icon).onClick(fn));
  add(t("新建 AI 智能体", "New AI Agent"), "bot", () => open(v));
  add(t("多人协作 · 一键创建", "Create team workflow"), "network", () =>
    open(v, null, true),
  );
  m.addSeparator();
  add(t("模型设置", "Model settings"), "settings", () => configure(v));
  const r = b.getBoundingClientRect();
  m.showAtPosition({ x: r.left, y: r.bottom + 3 });
}
function execute(v, n, all) {
  const plugin = v.aiPlugin,
    cfg = { ...plugin.settings },
    d = v.d;
  if (!cfg.aiUrl || !cfg.aiModel) return configure(v);
  const ids = plan(d, n.id, all),
    nodes = ids.map((id) => d.nodes.find((x) => x.id === id));
  if (nodes.some((x) => !x.ai))
    return new Notice(t("请先配置智能体", "Configure each agent first"));
  const m = new Modal(v.app),
    p = m.contentEl;
  m.titleEl.setText(t("确认运行", "Confirm run") + " · " + ids.length);
  p.createEl("p", { text: cfg.aiModel + " · " + endpoint(cfg.aiUrl).href });
  p.createEl("p", {
    text: t(
      "将发送以下智能体的职责、任务及直接上游的标题、数值、权重和智能体回答。可能产生模型费用。不会读取笔记正文。",
      "Sends instructions, tasks, direct input titles, values, weights and agent responses. Charges may apply. Note bodies are excluded.",
    ),
  });
  const rows = new Map();
  for (const x of nodes) {
    const row = p.createEl("details");
    const label = row.createEl("summary", { text: x.ai.role });
    rows.set(x.id, label);
    row.createEl("p", {
      text: [
        x.ai.instruction,
        x.ai.task,
        ...d.edges
          .filter((e) => e[1] === x.id && !e[2]?.back)
          .map((e) => d.nodes.find((z) => z.id === e[0]).title),
      ].join(" · "),
    });
  }
  const controller = new AbortController();
  m.onClose = () => controller.abort();
  const status = p.createEl("p");
  const start = action(
    p,
    t("确认发送并运行", "Send and run"),
    async () => {
      if (v.d !== d) return m.close();
      start.disabled = true;
      const hub = plugin.signalHub,
        keys = ids.map((id) => require("./ports").id(v.file.path, id));
      hub.runningAI ??= new Set();
      for (const key of keys) hub.runningAI.add(key);
      hub.monitor.event(
        t("启动智能体", "Agents started") + " · " + ids.length,
        v.file.path,
        n.id,
      );
      status.setText(
        t("运行中，关闭窗口可取消。", "Running. Close to cancel."),
      );
      try {
        const token = v.app.secretStorage?.getSecret(
          secretId(endpoint(cfg.aiUrl)),
        );
        const results = await run(
          d,
          ids,
          v.noteScores,
          (ctx, usage) => ask(cfg, token, ctx, controller.signal, usage),
          (node, result) =>
            rows.get(node.id).setText((result ? "✓ " : "… ") + node.ai.role),
        );
        if (controller.signal.aborted) return;
        if (v.d !== d)
          throw Error(
            t(
              "运行期间图已改变，未写入结果。",
              "Graph changed. Results were not saved.",
            ),
          );
        v.commit((next) => {
          for (const [id, result] of results)
            next.nodes.find((x) => x.id === id).ai.result = {
              ...result,
              model: cfg.aiModel,
            };
        }, true);
        m.close();
        v.show(5);
        report(
          v,
          v.d.nodes.find((x) => x.id === n.id),
        );
      } catch (e) {
        if (!controller.signal.aborted) {
          controller.abort();
          status.setText(e.message);
        }
      } finally {
        for (const key of keys) hub.runningAI.delete(key);
        for (const f of hub.dashboardListeners || []) f();
      }
    },
    true,
  );
  m.open();
}
function report(v, n) {
  const m = new Modal(v.app);
  m.titleEl.setText(t("智能体记录", "Agent history") + " · " + n.title);
  const scores = require("./logic").evaluate(v.d, v.noteScores).scores;
  for (const id of plan(v.d, n.id, true)) {
    const x = v.d.nodes.find((x) => x.id === id),
      r = x.ai?.result;
    if (!r) continue;
    const block = m.contentEl.createDiv({ cls: "obl-ai-report" });
    block.createEl("strong", {
      text:
        x.ai.role +
        " · " +
        (scores.get(id) == null
          ? t("已过期", "Outdated")
          : Math.round(r.confidence * 100) + "%"),
    });
    block.createDiv({
      cls: "setting-item-description",
      text: r.model + " · " + new Date(r.time).toLocaleString(),
    });
    block.createEl("p", { text: r.text }).style.whiteSpace = "pre-wrap";
  }
  m.open();
}
function panel(v, p, n) {
  const r = n.ai?.result;
  p.createEl("strong", { text: n.ai?.role || n.title });
  p.createEl("p", {
    text: n.ai?.task || t("使用上游输入", "Uses connected inputs"),
  });
  const box = p.createDiv({ cls: "obl-ai-actions" });
  action(box, t("编辑智能体", "Edit agent"), () => open(v, n));
  action(box, t("运行此智能体", "Run agent"), () => execute(v, n, false));
  if (plan(v.d, n.id, true).length > 1)
    action(
      box,
      t("运行协作流程", "Run workflow"),
      () => execute(v, n, true),
      true,
    );
  if (r) {
    action(box, t("查看智能体记录", "View responses"), () => report(v, n));
    p.createEl("p", { text: r.text }).style.whiteSpace = "pre-wrap";
  }
  action(box, t("模型设置", "Model settings"), () => configure(v));
}
module.exports = { menu, open, panel, settings, execute };
