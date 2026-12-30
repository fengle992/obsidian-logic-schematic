const { extension, extensions, graphName } = require("./graph-files");
const { addPie, shortcut } = require("./spinner");
const ai = require("./ai-role");
const trigger = require("./trigger");
const clock = require("./timer");
const ports = require("./ports"),
  portUI = require("./port-ui");
const dvInput = require("./dataview-input");
const { parseRef, refField, titleSuggest, renderTitle } = require("./refs");
const { tr, setLanguage, getLanguage } = require("./i18n");
const { defaults, SettingsTab, destination } = require("./settings");
const { Plugin, TextFileView, Modal, Notice, setIcon, TFolder } = require("obsidian");
const dagre = require("@dagrejs/dagre");
const type = "logic-schematic",
  uid = () => crypto.randomUUID();
function nextLabel(d) {
  const used = new Set(d.nodes.filter((n) => !n.junctor).map((n) => n.title));
  let index =
    Number.isSafeInteger(d.nextLabelIndex) && d.nextLabelIndex > 0
      ? d.nextLabelIndex
      : 1;
  let title;
  do {
    title = "";
    for (let i = index++; i > 0; i = Math.floor((i - 1) / 26))
      title = String.fromCharCode(65 + ((i - 1) % 26)) + title;
  } while (used.has(title));
  return { title, index };
}
function node(title, kind = 0) {
  return { id: uid(), title, kind, on: true, gate: "AND", note: "" };
}
function encode(d) {
  return JSON.stringify(d, null, 2);
}
const { evaluate, classify, ops: rawOps } = require("./logic");
const { explain, describeSelection } = require("./operator-help");
function operatorButton(parent, gate, action) {
  const b = button(parent, gate, action);
  b.removeAttribute("title");
  b.setAttribute("aria-label",explain(gate));
  b.setAttribute("data-tooltip-position","top");
  return b;
}
const translatedOps = () =>
  rawOps.map(([key, label]) => {
    const text = tr(label);
    return [key, text.startsWith(key + " · ") ? text : key + " · " + text];
  });
function button(p, label, fn, icon) {
  const b = p.createEl("button", { attr: { "aria-label": label } });
  b.title = label;
  if (icon) setIcon(b, icon);
  else b.setText(label);
  b.onclick = fn;
  return b;
}
function titleLinkButton(parent, view, input, apply) {
  if (!view.titleLinks) return;
  const label = tr("在标题中插入笔记链接");
  const link = button(parent, label, () => {
    const start = input.selectionStart, end = input.selectionEnd;
    const original = input.value;
    const change = input.onchange;
    let pending = false, chosen = false;
    // A modal steals focus. Avoid rebuilding the panel before the user picks a note.
    if (change) input.onchange = () => { pending = true; };
    const picker = new (class extends require("obsidian").FuzzySuggestModal {
      getItems() { return view.app.vault.getMarkdownFiles(); }
      getItemText(file) { return file.path.replace(/\.md$/i, ""); }
      onClose() {
        super.onClose();
        input.onchange = change;
        setTimeout(() => {
          if (!chosen && pending && input.isConnected) change.call(input);
        }, 0);
      }
      onChooseItem(file) {
        chosen = true;
        if (!input.isConnected || input.value !== original) return;
        const target = view.app.metadataCache.fileToLinktext(file, view.file?.path || "", true);
        const selected = original.slice(start, end);
        const alias = selected && !/[\[\]|\r\n]/.test(selected) ? "|" + selected : "";
        input.setRangeText("[[" + target + alias + "]]", start, end, "end");
        apply?.(input.value);
        if (input.isConnected) input.focus();
      }
    })(view.app);
    picker.setPlaceholder(label);
    picker.open();
  }, "link");
  link.onmousedown = (e) => e.preventDefault();
}
class Editor extends Modal {
  constructor(view, n, from) {
    super(view.app);
    this.v = view;
    this.n = { ...n };
    this.from = from;
    this.original = view.d;
  }
  onOpen() {
    const p = this.contentEl,
      n = this.n,
      v = this.v,
      exists = v.d.nodes.some((x) => x.id === n.id);
    p.addClass("obl-editor");
    p.createEl("h3", { text: exists ? tr("编辑节点") : tr("添加节点") });
    const title = p.createEl("textarea", {
      placeholder: tr("用一句话描述条件或结果"),
    });
    title.value = n.title;
    titleSuggest(title, v);
    titleLinkButton(p, v, title);
    const field = (label, options, val) => {
      p.createEl("label", { text: label });
      const s = p.createEl("select");
      options.forEach(([value, text]) =>
        s.createEl("option", { text, value: String(value) }),
      );
      s.value = String(val);
      return s;
    };
    const types = base(v.d.types),
      system = isSystem(types[n.kind]);
    const kind = field(
      tr("节点类型"),
      system
        ? [[n.kind, classLabel(types[n.kind], n.kind)]]
        : templateChoices(types),
      n.kind,
    );
    if (n.junctor || system) kind.disabled = true;
    const gate = field(tr("多个前提如何生效"), translatedOps(), n.gate);
    if (!system) describeSelection(gate);
    if (v.d.version >= 2 && !n.junctor) gate.disabled = true;
    const note = n.note ? refField(p, v, n.note, undefined, "已有引用") : null;
    const save = () => {
      const reference = note ? note.read() : { wiki: "" };
      if (!reference) return new Notice(tr("请输入一条有效的笔记引用"));
      if (!title.value.trim()) return new Notice(tr("请填写节点内容"));
      if (v.d !== this.original) return new Notice(tr("图已变化，请重新编辑"));
      Object.assign(n, {
        title: title.value.trim(),
        kind: Number(kind.value),
        gate: gate.value,
        note: reference.wiki,
      });
      v.selected = n.id;
      v.multi = [];
      v.edge = null;
      v.commit((d) => {
        if (exists)
          Object.assign(
            d.nodes.find((x) => x.id === n.id),
            n,
          );
        else {
          d.nodes.push(n);
          if (this.split) {
            const [a, b, m] = this.split;
            d.edges = d.edges.filter((e) => e[0] !== a || e[1] !== b);
            d.edges.push([a, n.id], [n.id, b, m || {}]);
          } else if (this.from)
            d.edges.push(v.reverse ? [n.id, this.from] : [this.from, n.id]);
        }
      }, true);
      this.close();
    };
    button(p, tr("保存"), save).addClass("mod-cta");
    title.onkeydown = (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        save();
      }
    };
    title.focus();
    title.select();
  }
}
class Logic extends TextFileView {
  exportBytes(format) {
    return require("./export-graph").render(this, format);
  }
  getViewType() {
    return type;
  }
  getViewData() {
    return this.raw;
  }
  clear() {
    clearTimeout(this.clockTick);
    this.cancelPie?.();
    this.stageObserver?.disconnect();
    this.layoutSnapshot = null;
    this.raw = "";
    this.d = null;
    this.contentEl.empty();
  }
  setViewData(data) {
    this.multi = [];
    this.edge = null;
    this.kind = 3;
    this.dragKind = null;
    this.closed ??=
      this.contentEl.clientWidth > 0 && this.contentEl.clientWidth < 640;
    this.flags ??= {};
    this.openPanels ??= new Set([1, 6]);
    this.raw = data;
    this.past = [];
    this.future = [];
    this.selected = this.from = null;
    try {
      this.d = JSON.parse(data);
      this.flags = { ...this.d.display };
      if (this.d.types?.[9] && !this.d.types[9].builtin) this.kind = 9;
      evaluate(this.d);
    } catch (e) {
      this.d = null;
      this.contentEl.setText(tr("无法读取逻辑图，原文件已保留。") + e.message);
      return;
    }
    this.render(true);
  }
  commit(fn, fit = false) {
    const next = structuredClone(this.d);
    next.types = base(next.types);
    fn(next);
    try {
      classify(next);
      evaluate(next);
    } catch (e) {
      new Notice(e.message);
      return;
    }
    this.past.push(this.d);
    if (this.past.length > 100) this.past.shift();
    this.future = [];
    this.apply(next, fit);
  }
  apply(next, fit) {
    this.d = next;
    this.multi = this.multi.filter((id) => next.nodes.some((n) => n.id === id));
    if (!next.nodes.some((n) => n.id === this.selected)) this.selected = null;
    if (
      this.edge &&
      !next.edges.some((e) => e[0] === this.edge[0] && e[1] === this.edge[1])
    )
      this.edge = null;
    this.flags = { ...next.display };
    this.raw = encode(next);
    this.from = null;
    this.requestSave();
    this.render(fit);
  }
  history(a, b) {
    if (a.length) {
      b.push(this.d);
      this.apply(a.pop(), true);
    }
  }
  connect(id) {
    const a = this.from;
    this.from = null;
    if (a === id) return this.render();
    if (this.d.edges.some(([x, y]) => x === a && y === id)) {
      new Notice(tr("已有此连接"));
      return this.render();
    }
    this.commit((d) => d.edges.push([a, id]), true);
    if (this.stage?.isConnected) this.highlight();
  }
  highlight() {
    this.cards.forEach((el, id) => {
      el.toggleClass("chosen", this.ids().includes(id));
      el.toggleClass("source", id === this.from);
    });
    this.status.setText(
      this.from
        ? tr("点击结果节点完成连线 · Esc 取消")
        : tr("Tab 编辑 · 拖入类型创建 · 滚轮缩放"),
    );
    this.actions.empty();
    this.side();
    if (this.viewport?.isConnected && this.z) this.transform();
    this.edgeEls.forEach(([el, a, b]) =>
      el.toggleClass("picked", this.edge?.[0] === a && this.edge?.[1] === b),
    );
    const n = this.d.nodes.find((x) => x.id === this.selected);
    if (!n) return;
    const bar = this.actions;
    button(
      bar,
      tr("添加后果"),
      () => this.add(false, { reverse: false }),
      "list-plus",
    );
    button(
      bar,
      tr("从此节点连线"),
      () => {
        this.from = n.id;
        if (this.contentEl.clientWidth < 640) this.closed = true;
        this.highlight();
      },
      "link",
    );
    button(bar, tr("编辑"), () => new Editor(this, n).open(), "pencil");
    button(bar, tr("删除节点"), () => this.remove(), "trash-2");
  }
  transform() {
    if (this.viewport?.isConnected)
      for (const [k, v] of Object.entries({
        x: -this.x / this.z,
        y: -this.y / this.z,
        width: this.stage.clientWidth / this.z,
        height: this.stage.clientHeight / this.z,
      }))
        this.viewport.setAttribute(k, v);
    this.world.style.transform =
      "translate(" + this.x + "px," + this.y + "px) scale(" + this.z + ")";
    this.percent.setText(Math.round(this.z * 100) + "%");
  }
  fit() {
    this.autoFit = true;
    const s = this.stage;
    if (!s?.clientWidth) return;
    this.z = Math.min(
      1.15,
      (s.clientWidth - 32) / this.w,
      (s.clientHeight - 32) / this.h,
    );
    this.z = Math.max(0.05, this.z);
    this.x = (s.clientWidth - this.w * this.z) / 2;
    this.y = (s.clientHeight - this.h * this.z) / 2;
    this.transform();
  }
  zoom(k, x = this.stage.clientWidth / 2, y = this.stage.clientHeight / 2) {
    this.autoFit = false;
    const z = Math.min(3, Math.max(0.05, this.z * k));
    this.x = x - ((x - this.x) * z) / this.z;
    this.y = y - ((y - this.y) * z) / this.z;
    this.z = z;
    this.transform();
  }
  refreshReferences() {
    if (
      !this.d ||
      !this.stage?.isConnected ||
      !this.d.nodes.some(
        (n) =>
          clock.isTimer(this.d, n) ||
          ports.input(this.d, n) ||
          dvInput.isInput(this.d, n) ||
          n.note ||
          (this.titleLinks && n.title.includes("[[")),
      )
    )
      return;
    const next = dvInput.resolve(
      this.app,
      this.file?.path || "",
      this.d,
      this.titleLinks,
    );
    if (next.pendingReads) evaluate(this.d, next);
    if (
      JSON.stringify([...next]) === JSON.stringify([...(this.noteScores || [])])
    )
      return;
    const focused = this.contentEl.ownerDocument.activeElement;
    if (
      focused?.matches("input,textarea,select") &&
      this.contentEl.contains(focused)
    ) {
      focused.addEventListener(
        "blur",
        () => setTimeout(() => this.refreshReferences(), 0),
        { once: true },
      );
      return;
    }
    this.render(this.autoFit);
  }
  render(fit = false) {
    this.cancelPie?.();
    this.pies = new Map();
    this.noteScores = dvInput.resolve(
      this.app,
      this.file?.path || "",
      this.d,
      this.titleLinks,
    );
    const p = this.contentEl,
      d = this.d,
      { values, inputs, scores, numbers, timers, controls } = evaluate(
        d,
        this.noteScores,
      );
    this.timerStates = timers;
    this.portScores = scores;
    p.empty();
    p.addClass("obl");
    p.toggleClass("obl-en", getLanguage() === "en");
    if (!this.embedded) {
      p.tabIndex = 0;
      p.onkeydown = (e) => {
        if (e.target.matches("input,textarea,select")) {
          e.stopPropagation();
          return;
        }
        if (shortcut(this, e)) return;
        if (e.key === "Tab" && this.selected) {
          e.preventDefault();
          e.stopPropagation();
          this.inline(this.selected);
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "e") {
          e.preventDefault();
          e.stopPropagation();
          if (e.shiftKey) {
            this.reverse = !this.reverse;
            this.render();
            p.focus();
          } else this.add();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && !e.altKey) {
          const key = e.key.toLowerCase(),
            label = {
              c: tr("复制"),
              x: tr("剪切"),
              v: tr("粘贴"),
              y: tr("重做"),
              g: tr("新建分组"),
              i: tr("在线上插入实体"),
            }[key];
          if (label || key === "f" || key === "a") {
            e.preventDefault();
            e.stopPropagation();
            if (label) {
              Array.from(p.querySelectorAll(".obl-top button"))
                .find((b) => b.title === label)
                ?.click();
              p.focus();
            } else if (key === "f") {
              this.query.focus();
              this.query.select();
            } else {
              this.multi = d.nodes.map((n) => n.id);
              this.selected = this.multi[0];
              this.edge = null;
              this.highlight();
            }
            return;
          }
        }
        if (e.key === "Delete") this.remove();
        if (e.key === "Escape") {
          this.from = null;
          this.highlight();
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
          e.preventDefault();
          e.stopPropagation();
          e.shiftKey
            ? this.history(this.future, this.past)
            : this.history(this.past, this.future);
        }
      };
      const top = p.createDiv("obl-top");

      toolsBar(this, top);
      const templates = require("./graph-templates");
      const picker = button(top, templates.title(), () => templates.open(this.aiPlugin, this), "layout-template");
      picker.createSpan({ text: templates.title() });
      picker.addClass("obl-signal-ports");
      button(
        top,
        tr("设置"),
        () => {
          this.app.setting.open();
          this.app.setting.openTabById(this.aiPlugin?.manifest?.id ?? type);
        },
        "settings",
      );
      const exportButton = button(
        top,
        tr("导出"),
        () => require("./export-graph").menu(this, exportButton),
        "download",
      );
      exportButton.createSpan({ text: tr("导出") + " ▾" });
      exportButton.addClass("obl-signal-ports");
    }
    const wrap = p.createDiv("obl-wrap");
    if (!this.embedded) this.inspector = wrap.createDiv("obl-side");
    this.edgeEls = [];
    const s = (this.stage = wrap.createDiv("obl-stage")),
      world = (this.world = s.createDiv("obl-world"));
    if (d.meta?.header) s.createDiv({ cls: "obl-header", text: d.meta.header });
    if (d.meta?.footer) s.createDiv({ cls: "obl-footer", text: d.meta.footer });
    const g = new dagre.graphlib.Graph({ compound: true })
      .setGraph({
        rankdir: d.dir || "TB",
        nodesep: 34,
        ranksep: Math.max(d.gap || 68, ["LR", "RL"].includes(d.dir) ? 120 : 74),
        ranker: d.rank || "network-simplex",
        marginx: 60,
        marginy: 36,
      })
      .setDefaultEdgeLabel(() => ({}));
    const layoutKey = JSON.stringify([
      this.file?.path,
      d.dir,
      d.bias,
      d.rank,
      d.gap,
      d.nodes.some((n) => n.group),
    ]);
    const previous = this.layoutKey === layoutKey ? this.layoutSnapshot : null;
    this.cards = new Map();
    this.cardSizes = new Map();
    const order = d.nodes,
      cardTypes = base(d.types);
    const groups = new Map();
    let num = 0;
    for (const n of order) {
      const card = world.createDiv("obl-card k" + n.kind),
        id = n.id,
        ins = inputs.get(id);
      this.cards.set(id, card);
      const row = card.createDiv("obl-row");
      const cls = cardTypes[n.kind];
      card.style.setProperty("--k", cls.color);
      row.createSpan({ text: classLabel(cls, n.kind) });
      if (
        !ai.is(d,n) && !trigger.is(d, n) &&
        !clock.isTimer(d, n) &&
        !ports.input(d, n) &&
        !ports.output(d, n) &&
        !dvInput.isInput(d, n) &&
        n.initialLabel &&
        n.title === n.initialLabel &&
        !n.junctor
      ) {
        card.addClass("obl-letter");
        card.title = classLabel(cls, n.kind) + tr(" · 双击编辑标题");
      }
      if (
        this.showNodeOperators !== false &&
        ins.length > 1 && !ai.is(d,n) &&
        !trigger.is(d, n)
      )
        operatorButton(row, n.gate, () => {
          this.selected = id;
          this.multi = [];
          this.edge = null;
          this.highlight();
          this.show(4);
        });
      const value = scores.get(id);
      const title = card.createDiv({
        cls: "obl-title",
      });
      renderTitle(this, title, n);
      Object.assign(title.style, {
        fontWeight: n.bold ? "700" : "",
        fontStyle: n.italic ? "italic" : "",
        textDecoration: [
          n.underline ? "underline" : "",
          n.strike ? "line-through" : "",
        ].join(" "),
        fontSize: (n.size || 15) + "px",
        color: n.ink || "",
      });
      const f = this.flags,
        info = [
          f.ids ? "ID " + id.slice(0, 8) : "",
          n.comment && f.numbers ? tr("批注 #") + ++num : "",
        ].filter(Boolean);
      if (info.length)
        card.createDiv({ cls: "obl-info", text: info.join(" · ") });
      if(ai.is(d,n)){
        card.addClass("obl-ai-role");
        const r=n.ai?.result;
        const label=r?(value==null?ai.t("输入已变 · 需重跑","Outdated · rerun"):ai.t("已完成","Complete")+" · "+Math.round(value*100)+"%"):ai.t("待运行","Ready");
        const badge=card.createDiv({cls:"obl-ai-status",text:label});
        badge.toggleClass("is-done",value!=null);
        if(r?.text)card.createDiv({cls:"obl-ai-snippet",text:String(r.text).slice(0,100)});
        if(!this.embedded){
          badge.onclick=e=>{e.stopPropagation();this.selected=id;this.multi=[];this.edge=null;this.highlight();this.show(5)};

        }
      }
      const isPort =
        trigger.is(d, n) ||
        clock.isTimer(d, n) ||
        ports.output(d, n) ||
        ports.input(d, n);
      if (isPort) {
        const ref = this.noteScores.get(id);
        const text = trigger.is(d, n)
          ? trigger.summary(n, value)
          : clock.isTimer(d, n)
            ? clock.summary(clock.effectiveState(n, timers.get(id)))
            : ports.output(d, n)
              ? portUI.summary(ports.sample(value, n))
              : (ref?.key || "?") +
                " · " +
                (value == null
                  ? "?"
                  : n.graphInput?.mode === "state"
                    ? value
                      ? "ON"
                      : "OFF"
                    : Number((value * 100).toFixed(2)) + "%");
        const badge = card.createDiv({ cls: "obl-info obl-port", text });
        if (!this.embedded) {
          badge.style.cursor = "pointer";
          badge.onclick = (e) => {
            e.stopPropagation();
            this.selected = id;
            this.edge = null;
            this.multi = [];
            this.highlight();
            this.show(5);
          };
        }
      }
      if (dvInput.isInput(d, n)) {
        const result = this.noteScores.get(id);
        const badge = card.createDiv({
          cls: "obl-info obl-signal",
          text: dvInput.summary({ ...result, value }),
        });
        badge.title = result.error || result.path;
        if (!this.embedded) {
          badge.style.cursor = "pointer";
          badge.onclick = (e) => {
            e.stopPropagation();
            this.selected = id;
            this.edge = null;
            this.multi = [];
            this.highlight();
            this.show(5);
          };
        }
      }
      if (controls.has(id) && !clock.isTimer(d, n))
        card.createDiv({
          cls: "obl-info",
          text:
            tr("触发器") +
            " · " +
            (controls.get(id).some((k) => scores.get(k) === 0)
              ? "OFF"
              : controls.get(id).some((k) => scores.get(k) === null)
                ? "?"
                : "ON"),
        });
      if ((f.confidence || ai.is(d,n) || isPort || dvInput.isInput(d, n)) && !n.junctor)
        addPie(
          this,
          card,
          id,
          value,
          numbers.has(id),
          ai.is(d,n) || isPort || ins.length > 0,
          this.noteScores.get(id),
        );
      if (n.comment) {
        card.title = n.comment;
        card.createDiv({ cls: "obl-info", text: n.comment });
      }
      if (f.project) {
        card.createDiv({
          cls: "obl-info",
          text: [
            n.owner || tr("待分配"),
            n.start,
            n.due,
            (n.progress || 0) + "%",
          ]
            .filter(Boolean)
            .join(" · "),
        });
        card.createEl("progress", {
          attr: { max: 100, value: n.progress || 0 },
        });
      }
      if (n.group) {
        const key = "group-" + n.group;
        if (!groups.has(key)) {
          g.setNode(key, { label: n.group });
          groups.set(key, n.group);
        }
        g.setParent(id, key);
      }
      const ref = parseRef(n.note);
      if (ref?.target) {
        const link = button(card, "↗ " + (ref.alias || ref.target), () =>
          this.app.workspace.openLinkText(ref.target, this.file.path, true),
        );
        link.addClass("obl-note");
        link.title = ref.wiki;
        link.setAttribute("aria-label", ref.wiki);
      }
      card.onclick = (e) => {
        if (e.target.closest("button")) return;
        p.focus();
        if (this.from) return this.connect(id);
        this.edge = null;

        this.multi =
          e.ctrlKey || e.metaKey || e.shiftKey
            ? [...new Set([...this.ids(), id])]
            : [];
        this.selected = id;
        this.highlight();
        if(ai.is(d,n)&&!this.embedded&&!this.multi.length&&!this.openPanels.has(5))this.show(5);
      };
      card.ondblclick = (e) => {
        if (ai.is(d,n)) return require("./ai-ui").open(this,n);
        if (!e.target.closest("button,textarea")) this.inline(id);
      };
      if (n.junctor) {
        card.empty();
        card.addClass("obl-junction");
        if (n.gate.length > 3) card.addClass("obl-long-gate");
        card.removeAttribute("title");
        operatorButton(card, n.gate, () => {
          this.selected = id;
          this.edge = null;
          this.multi = [];
          this.highlight();
          this.show(5);
        });
      }
      card.oncontextmenu = (e) => {
        if (!e.target.closest("textarea,input")) this.popup(e, id, null);
      };
      this.dropTarget(card, { target: id });
      this.wire(card, { target: id });
      const width = card.offsetWidth,
        height = card.offsetHeight;
      this.cardSizes.set(card, { width, height });
      g.setNode(id, {
        width: width || (n.junctor ? 48 : 202),
        height: height || (n.junctor ? 48 : 90),
      });
    }
    require("./layout")(g, d, previous, this.flags.increment);
    if (s.clientWidth && s.clientHeight) {
      this.layoutKey = layoutKey;
      this.layoutSnapshot = new Map(
        order.map(({ id }) => {
          const { x, y, width, height } = g.node(id);
          return [
            id,
            {
              x,
              y,
              width,
              height,
              style: { left: x - width / 2, top: y - height / 2 },
            },
          ];
        }),
      );
    }
    if (s.clientWidth && s.clientHeight)
      this.layoutSnapshot.routes = new Map(
        d.edges
          .filter((e) => !e[2]?.back)
          .map(([a, b]) => [JSON.stringify([a, b]), g.edge(a, b).points]),
      );
    if (g.graph().incremental && this.z && s.clientWidth) {
      fit = false;
      this.autoFit = false;
      this.x -= g.graph().dx * this.z;
      this.y -= g.graph().dy * this.z;
      const added =
        order.find((n) => !previous.has(n.id) && n.id === this.selected) ??
        order.find((n) => !previous.has(n.id));
      if (added) {
        const n = g.node(added.id);
        const reveal = (offset, center, size, limit) => {
          const pad = Math.min(limit / 2, (size * this.z) / 2 + 20);
          return (
            Math.min(limit - pad, Math.max(pad, offset + center * this.z)) -
            center * this.z
          );
        };
        this.x = reveal(this.x, n.x, n.width, s.clientWidth);
        this.y = reveal(this.y, n.y, n.height, s.clientHeight);
      }
    }
    this.dropTarget(s, {});
    s.oncontextmenu = (e) => {
      if (!e.target.closest("textarea,input")) this.popup(e, null, null);
    };
    s.ondblclick = (e) => {
      if (e.target === s || e.target === world || e.target.tagName === "svg")
        this.add(false, { target: null, edge: null });
    };
    for (const [key, label] of groups) {
      const box = g.node(key),
        el = world.createDiv({ cls: "obl-group", text: label });
      this.dropTarget(el, { group: label });
      el.oncontextmenu = (e) => this.popup(e, null, null, label);
      Object.assign(el.style, {
        left: box.x - box.width / 2 + "px",
        top: box.y - box.height / 2 + "px",
        width: box.width + "px",
        height: box.height + "px",
      });
    }
    this.w = g.graph().width || 200;
    this.h = g.graph().height || 100;
    world.style.width = this.w + "px";
    world.style.height = this.h + "px";
    for (const [id, el] of this.cards) {
      const n = g.node(id);
      this.zones(world, { target: id }, n.x, n.y, n.width, n.height);
      el.style.left = n.x - n.width / 2 + "px";
      el.style.top = n.y - n.height / 2 + "px";
    }
    const svg = world.createSvg("svg", {
      attr: { width: this.w, height: this.h },
    });
    for (const [a, b, meta] of d.edges) {
      const pts = g.edge(a, b).points,
        end = pts.at(-1),
        prev = pts.at(-2),
        angle = (Math.atan2(end.y - prev.y, end.x - prev.x) * 180) / Math.PI;
      const color = meta?.back
        ? "#d37c25"
        : meta?.weight < 0
          ? "#cd5656"
          : values.get(a)
            ? "#299987"
            : "var(--obl-edge, var(--text-faint))";
      const points = require("./edge-shape").rounded(pts);
      const arrowSize = require("./edge-shape").arrow(g.node(b),inputs.get(b).length,d.dir);
      const line = svg.createSvg("polyline", {
        attr: {
          points,
          stroke: color,
          "stroke-width": meta?.back ? 4 : 2,
          fill: "none",
          "stroke-dasharray": meta?.back || values.get(a) ? "none" : "5 4",
        },
      });
      const arrow = svg.createSvg("path", {
        attr: {
          d: arrowSize,
          fill: color,
          transform:
            "translate(" + end.x + " " + end.y + ") rotate(" + angle + ")",
        },
      });
      const hit = line.cloneNode();
      hit.setAttribute("stroke", "transparent");
      hit.setAttribute("stroke-width", groups.size ? 7 : 16);
      hit.removeAttribute("stroke-dasharray");
      hit.style.cursor = "pointer";
      hit.createSvg("title", {
        text: tr("拖动端点改接 · 拖动中段创建分支 · 点击编辑"),
      });
      svg.appendChild(hit);
      this.edgeEls.push([line, a, b, arrow, meta]);
      const choose = () => {
        this.edge = [a, b, meta];
        this.selected = this.from = null;
        this.multi = [];
        this.highlight();
        this.show(5);
      };
      hit.onmouseenter = () => {
        for (const [wire, , , tip] of this.edgeEls) {
          wire.style.opacity = tip.style.opacity = wire === line ? "1" : "0.16";
        }
        line.style.strokeWidth = "4";
        for (const id of [a,b]) this.cards.get(id)?.addClass("obl-traced");
      };
      hit.onmouseleave = () => {
        for (const [wire, , , tip] of this.edgeEls) {
          wire.style.opacity = tip.style.opacity = "";
        }
        line.style.strokeWidth = "";
        for (const id of [a,b]) this.cards.get(id)?.removeClass("obl-traced");
      };
      hit.onclick = choose;
      const edge = [a, b, meta];
      this.dropTarget(hit, { edge });
      this.wire(hit, { edge });
      hit.oncontextmenu = (e) => this.popup(e, null, edge);
      const m = pts[Math.floor(pts.length / 2)];
      this.zones(world, { edge }, m.x, m.y, 48, 28);
      const label = [
        meta?.back ? tr("↩ 回边") : "",
        this.flags.weights ? "× " + (meta?.weight ?? 1) : "",
        this.flags.annotations ? meta?.comment : "",
      ]
        .filter(Boolean)
        .join(" · ");
      if (label) {
        const tag = button(world, label, choose);
        tag.addClass("obl-tag");
        tag.oncontextmenu = hit.oncontextmenu;
        tag.style.left = m.x + "px";
        tag.style.top = m.y + "px";
      }
    }
    clock.watch(this);
    if (this.embedded) return;
    if (!d.nodes.length)
      button(s, tr("＋ 新建实体"), () => this.add()).addClass("obl-empty");
    s.onwheel = (e) => {
      e.preventDefault();
      const r = s.getBoundingClientRect();
      this.zoom(
        Math.exp(-e.deltaY * 0.0015),
        e.clientX - r.left,
        e.clientY - r.top,
      );
    };
    s.onpointerdown = (e) => {
      if (e.target.closest(".obl-card,button,polyline")) return;
      p.focus();
      this.multi = [];
      this.edge = null;
      this.selected = this.from = null;
      this.highlight();
      if (!s.isConnected || !e.buttons) return;
      try {
        s.setPointerCapture(e.pointerId);
      } catch (error) {
        if (["InvalidStateError", "NotFoundError"].includes(error.name)) return;
        throw error;
      }
      const x = e.clientX - this.x,
        y = e.clientY - this.y;
      s.onpointermove = (t) => {
        this.autoFit = false;
        this.x = t.clientX - x;
        this.y = t.clientY - y;
        this.transform();
      };
      s.onlostpointercapture = () => (s.onpointermove = null);
    };
    const bottom = p.createDiv("obl-bottom");
    this.actions = bottom.createDiv("obl-actions");
    this.status = bottom.createSpan();
    button(bottom, tr("缩小"), () => this.zoom(0.83), "minus");
    this.percent = button(bottom, "100%", () => this.fit());
    button(bottom, tr("放大"), () => this.zoom(1.2), "plus");
    button(bottom, tr("适应窗口"), () => this.fit(), "maximize");
    this.highlight();
    this.stageObserver?.disconnect();
    const Observer = p.ownerDocument.defaultView.ResizeObserver;
    const statusBar = p.ownerDocument.querySelector(".status-bar");
    const adjustBottom = () => {
      if (!statusBar) return;
      const bar = statusBar.getBoundingClientRect(),
        panel = p.getBoundingClientRect();
      const overlap =
        bar.left < panel.right &&
        bar.right > panel.left &&
        bar.bottom >= panel.bottom
          ? Math.max(0, panel.bottom - bar.top)
          : 0;
      bottom.style.marginBottom = Math.max(0, Math.ceil(overlap) - 3) + "px";
    };
    adjustBottom();
    this.stageObserver = new Observer((entries) => {
      if (
        this.stage !== s ||
        !s.isConnected ||
        !s.clientWidth ||
        !s.clientHeight
      )
        return;
      adjustBottom();
      if (
        entries.some(
          ({ target }) =>
            target === s || (target !== statusBar && this.sizeChanged(target)),
        )
      )
        this.onResize();
    });
    if (statusBar) this.stageObserver.observe(statusBar);
    this.stageObserver.observe(s);
    for (const card of this.cards.values())
      this.stageObserver.observe(card, { box: "border-box" });
    if (fit)
      setTimeout(() => {
        if (this.stage === s && this.autoFit && s.isConnected) this.onResize();
      }, 80);
    this.search(false);
    if (fit || !this.z) {
      this.fit();
      requestAnimationFrame(() => {
        if (this.stage === s && this.autoFit && s.isConnected) this.fit();
      });
    } else this.transform();
  }
  sizeChanged(card) {
    const size = this.cardSizes?.get(card);
    return (
      size &&
      card.offsetWidth > 0 &&
      card.offsetHeight > 0 &&
      (size.width !== card.offsetWidth || size.height !== card.offsetHeight)
    );
  }
  onResize() {
    const s = this.stage;
    if (!s?.isConnected || !s.clientWidth || !s.clientHeight || !this.d) return;
    if (
      !this.cancelPie &&
      !s.querySelector(".obl-inline") &&
      Array.from(this.cards.values()).some((card) => this.sizeChanged(card))
    ) {
      this.render(this.autoFit || !this.z);
      return;
    }
    if (this.autoFit || !this.z) this.fit();
  }
}
let clip;
const {
  base,
  domains,
  builtin,
  isSystem,
  templateDomains,
} = require("./domains");
const classLabel = (c, i) => {
  const t = builtin(c, i);
  if (c.builtin === "AI Role" && ["AI 角色", "AI Role", "AI 智能体"].includes(c.name)) return getLanguage() === "en" ? "AI Agent" : "AI 智能体";
  return t?.name === c.name && getLanguage() === "en" ? t.en : c.name;
};
const panels = [
  "文档",
  "领域",
  "导航",
  "布局",
  "运算符",
  "元素",
  "文本",
  "属性",
  "信号端口",
];
function input(p, label, value, fn, type = "text") {
  const l = p.createEl("label", { text: label }),
    i = l.createEl(type === "area" ? "textarea" : "input");
  if (type !== "area") i.type = type;
  i.value = value ?? "";
  i.onchange = () => fn(i.value);
  return i;
}
function select(p, label, items, val, fn) {
  const s = p.createEl("label", { text: label }).createEl("select");
  items.forEach(([value, text]) =>
    s.createEl("option", { value: String(value), text }),
  );
  s.value = String(val);
  if (rawOps.every(([op]) => items.some(([key]) => key === op)))
    describeSelection(s);
  s.onchange = () => fn(s.value);
  return s;
}
const systemTools = [
  ["Dataview 输入", "database", dvInput.type],
  ["图输入", "import", ports.IN],
  ["触发器", "zap", trigger.type],
  ["定时器", "timer", clock.type],
  ["输出端", "monitor", ports.OUT],
];
function addSystemNode(v, type) {
  const kind = base(v.d.types).findIndex((t) => t.builtin === type);
  const selected = v.d.nodes.find((n) => n.id === v.selected);
  const canConnect =
    selected &&
    !v.edge &&
    (type === ports.OUT || type === trigger.type || trigger.is(v.d, selected)
      ? type === trigger.type || !ports.output(v.d, selected)
      : !clock.isTimer(v.d, selected) &&
        !ports.input(v.d, selected) &&
        !dvInput.isInput(v.d, selected));
  v.add(false, {
    kind,
    target: canConnect ? selected.id : null,
    edge: null,
    reverse: type !== ports.OUT,
  });
}
function templateChoices(types) {
  return types.flatMap((t, j) => (isSystem(t) ? [] : [[j, classLabel(t, j)]]));
}
function toolsBar(v, p) {
  const b = (text, icon, fn, active = false) => {
    const el = button(p, text, fn, icon);
    el.title = text;
    el.toggleClass("active", active);
    return el;
  };
  const sep = () => p.createDiv("obl-sep");
  b(
    tr("显示或隐藏侧栏"),
    "panel-left",
    () => {
      v.closed = !v.closed;
      v.render(true);
    },
    !v.closed,
  );
  sep();
  b(require("./dashboard").title(), "layout-dashboard", () => v.openDashboard());
  b(tr("撤销"), "undo-2", () => v.history(v.past, v.future)).disabled =
    !v.past.length;
  b(tr("重做"), "redo-2", () => v.history(v.future, v.past)).disabled =
    !v.future.length;
  sep();
  const copy = () => {
    const nodes = v.d.nodes.filter((n) => v.ids().includes(n.id));
    if (!nodes.length) return false;
    clip = structuredClone({
      nodes,
      edges: v.d.edges.filter(
        ([a, b]) => v.ids().includes(a) && v.ids().includes(b),
      ),
      types: base(v.d.types),
    });
    return true;
  };
  b(tr("剪切"), "scissors", () => {
    if (copy()) v.remove();
  });
  b(tr("复制"), "copy", () => {
    if (copy()) new Notice(tr("已复制到逻辑图剪贴板"));
  });
  b(tr("粘贴"), "clipboard", () => {
    if (!clip) return new Notice(tr("请先复制节点"));
    v.commit((d) => {
      const map = new Map();
      d.types ??= base();
      for (const n of clip.nodes) {
        const id = uid(),
          c = clip.types[n.kind];
        map.set(n.id, id);
        let kind = d.types.findIndex((t) =>
          isSystem(c)
            ? t.builtin === c.builtin
            : !isSystem(t) && t.name === c.name && t.domain === c.domain,
        );
        if (kind < 0) kind = d.types.push({ ...c }) - 1;
        d.nodes.push({
          ...structuredClone(n),
          id,
          kind,
          group: null,
          gate: d.version >= 2 && !n.junctor ? d.defaultGate : n.gate,
        });
      }
      d.edges.push(
        ...clip.edges.map(([a, b, m]) => [
          map.get(a),
          map.get(b),
          structuredClone(m || {}),
        ]),
      );
      v.multi = [...map.values()];
      v.selected = v.multi[0];
      v.edge = null;
    }, true);
  });
  b(tr("删除"), "trash-2", () => v.remove());
  sep();
  b(tr("新建实体"), "plus-circle", () => v.add());
  const portButton = b(tr("信号端口"), "arrow-right-left", () => {
    const { Menu } = require("obsidian");
    const menu = new Menu();
    for (const [name, icon, type] of systemTools)
      menu.addItem((item) =>
        item
          .setTitle(tr(name))
          .setIcon(icon)
          .onClick(() => addSystemNode(v, type)),
      );
    const rect = portButton.getBoundingClientRect();
    portButton.setAttribute("aria-expanded", "true");
    menu.onHide(() => portButton.setAttribute("aria-expanded", "false"));
    menu.showAtPosition({ x: rect.left, y: rect.bottom + 3 });
  });
  portButton.addClass("obl-signal-ports");
  portButton.setAttribute("aria-haspopup", "menu");
  portButton.setAttribute("aria-expanded", "false");
  portButton.createSpan({ text: tr("信号端口") + " ▾" });
  const aiButton = b(ai.t("AI 智能体","AI Agents"),"bot",()=>require("./ai-ui").menu(v,aiButton));
  aiButton.addClass("obl-signal-ports");
  aiButton.createSpan({text:ai.t("AI 智能体","AI Agents")+" ▾"});
  b(tr("在线上插入实体"), "between-horizontal-start", () => v.add(true));
  b(
    tr("新实体作为后果（关闭则作为前因）"),
    "arrow-right-from-line",
    () => {
      v.reverse = !v.reverse;
      v.render();
    },
    !v.reverse,
  );
  b(tr("新建分组"), "folder-plus", () => {
    if (!v.ids().length) return new Notice(tr("请先选择节点，按 Ctrl 可多选"));
    let num = 1;
    while (v.d.nodes.some((n) => n.group === tr("分组 ") + num)) num++;
    const group = tr("分组 ") + num;
    v.change({ group });
    v.show(5);
  });
  sep();
  const flags = [
    ["confidence", tr("置信度"), "pie-chart"],
    ["weights", tr("连线权重"), "scale"],
    ["annotations", tr("连线批注"), "message-square"],
    ["numbers", tr("批注编号"), "hash"],
    ["ids", tr("实体 ID"), "fingerprint"],
    ["increment", tr("增量布局"), "list-ordered"],
    ["project", tr("项目管理"), "calendar-days"],
  ];
  for (const [k, t, i] of flags)
    b(
      t,
      i,
      () => {
        v.flags[k] = !v.flags[k];
        if (k === "project" && v.flags[k]) {
          v.openPanels.add(5);
          v.closed = false;
        }
        v.commit((d) => (d.display = { ...v.flags }), true);
      },
      v.flags[k],
    );
  sep();
  b(tr("查找下一个"), "search", () => v.search(true));
  const q = (v.query = p.createEl("input", {
    placeholder: tr("查找节点…"),
    attr: { type: "search" },
  }));
  q.value = v.term || "";
  q.oninput = () => {
    v.term = q.value;
    v.search(false);
  };
  q.onkeydown = (e) => {
    if (e.key === "Enter") v.search(true);
  };
  v.count = p.createSpan("obl-count");
}
Object.assign(Logic.prototype, {
  ids() {
    return this.multi?.length
      ? this.multi
      : this.selected
        ? [this.selected]
        : [];
  },
  change(patch) {
    const ids = this.ids();
    this.commit(
      (d) =>
        d.nodes.forEach((n) => {
          if (
            ids.includes(n.id) &&
            !(
              patch.kind !== undefined &&
              (isSystem(d.types[n.kind]) || isSystem(d.types[patch.kind]))
            )
          )
            Object.assign(n, patch);
        }),
      true,
    );
  },
  remove() {
    const ids = this.ids(),
      edge = this.edge;
    if (!ids.length && !edge) return;
    this.commit((d) => {
      d.nodes = d.nodes.filter((n) => !ids.includes(n.id));
      d.edges = d.edges.filter(
        ([a, b]) =>
          !ids.includes(a) &&
          !ids.includes(b) &&
          !(edge && a === edge[0] && b === edge[1]),
      );
    }, true);
    this.multi = [];
    this.selected = this.edge = null;
    this.highlight();
  },
  add(insert = false, options = {}) {
    const {
      target = this.selected,
      edge = this.edge,
      reverse = this.reverse,
      kind = this.kind,
      group,
    } = options;
    if (insert && !edge) return new Notice(tr("请先点击一条连线"));
    const types = base(this.d.types),
      k = types[kind] ? kind : 0,
      label = nextLabel(this.d),
      n = node(label.title, k);
    const signal = types[k].builtin === dvInput.type,
      isTrigger = types[k].builtin === trigger.type,
      timer = types[k].builtin === clock.type,
      graphInput = types[k].builtin === ports.IN,
      output = types[k].builtin === ports.OUT;
    if (isTrigger) n.trigger = trigger.config(n);
    if (timer) n.timer = clock.config(n);
    if (graphInput) n.graphInput = { mode: "confidence" };
    if (output) n.threshold = 0.5;
    if ((timer || graphInput || output) && edge)
      return new Notice(
        tr(output ? "输出端只能接收连接" : "采集节点只允许输出连接"),
      );
    if (signal) {
      n.dataview = dvInput.settings(n);
      if (edge) return new Notice(tr("采集节点只允许输出连接"));
    }
    n.initialLabel = label.title;
    n.gate = this.d.defaultGate || "AND";
    if (this.d.version >= 2) {
      n.conf = 0.5;
      n.on = false;
    }
    const byId = (id) => this.d.nodes.find((x) => x.id === id);
    n.group = group || byId(target)?.group || null;
    if (edge && byId(edge[0])?.group === byId(edge[1])?.group)
      n.group = byId(edge[0])?.group || null;
    this.commit((d) => {
      d.nextLabelIndex = label.index;
      d.nodes.push(n);
      let parent = target;
      if (edge) {
        const [a, b, meta] = edge;
        d.edges = d.edges.filter((e) => e[0] !== a || e[1] !== b);
        const mid = insert
          ? n
          : {
              ...node(tr("连接点")),
              junctor: true,
              gate: d.defaultJunctor || "AND",
              group: n.group,
            };
        if (!insert) d.nodes.push(mid);
        d.edges.push([a, mid.id], [mid.id, b, meta || {}]);
        parent = insert ? null : mid.id;
      }
      if (parent)
        d.edges.push(
          (
            isTrigger
              ? clock.isTimer(d, byId(parent)) || ports.output(d, byId(parent))
              : !trigger.is(d, byId(parent)) &&
                (signal || timer || graphInput || (!output && reverse))
          )
            ? [n.id, parent]
            : [parent, n.id],
        );
      this.selected = n.id;
      this.multi = [];
      this.edge = null;
    }, true);
    this.contentEl.focus({ preventScroll: true });
    if (isTrigger || signal || timer || graphInput || output) {
      this.show(5);
    } else if (this.d.autoEdit) this.inline(n.id);
  },
  inline(id) {
    const n = this.d.nodes.find((m) => m.id === id),
      card = this.cards.get(id);
    if (!n || !card || n.junctor || card.querySelector("textarea")) return;
    const title = card.querySelector(".obl-title"),
      editor = card.createEl("textarea", { cls: "obl-inline" });
    editor.value = n.title;
    title.hidden = true;
    title.after(editor);
    const suggestions = titleSuggest(editor, this);
    if (this.z < 0.8) this.focusNode(id);
    let done = false;
    const finish = (cancel, tab = false) => {
      if (done) return;
      done = true;
      const value = editor.value.trim();
      suggestions?.remove();
      editor.remove();
      title.hidden = false;
      if (!cancel && value && value !== n.title)
        this.commit(
          (d) => (d.nodes.find((m) => m.id === id).title = value),
          true,
        );
      if (tab) {
        this.show(6);
        this.sections[6]?.querySelectorAll("textarea")[1]?.focus();
      }
    };
    editor.onblur = () => finish(false);
    editor.onkeydown = (e) => {
      e.stopPropagation();
      if (e.isComposing || e.keyCode === 229) return;
      if (
        e.key === "Escape" ||
        e.key === "Tab" ||
        (e.key === "Enter" && !e.shiftKey)
      ) {
        e.preventDefault();
        finish(e.key === "Escape", e.key === "Tab");
        if (e.key !== "Tab") this.contentEl.focus();
      }
    };
    editor.onclick = editor.ondblclick = (e) => e.stopPropagation();
    editor.focus();
    editor.select();
  },
  insertOperator(edge, gate) {
    const [a, b] = edge;
    const index = this.d.edges.findIndex(([x, y]) => x === a && y === b);
    if (index < 0) return new Notice(tr("图已变化，请重新编辑"));
    const j = { ...node(tr("连接点")), junctor: true, gate };
    const group = this.d.nodes.find((n) => n.id === a)?.group;
    if (group && this.d.nodes.find((n) => n.id === b)?.group === group)
      j.group = group;
    this.commit((d) => {
      const meta = d.edges[index][2] || {};
      d.nodes.push(j);
      d.edges.splice(index, 1, [a, j.id], [j.id, b, meta]);
      this.selected = j.id;
      this.multi = [];
      this.edge = null;
    }, true);
    this.contentEl.focus({ preventScroll: true });
  },
  popup(e, target, edge, group) {
    e.preventDefault();
    e.stopPropagation();
    const { Menu } = require("obsidian"),
      menu = new Menu();
    const types = base(this.d.types);
    const list = (title, fn) =>
      menu.addItem((item) => {
        item.setTitle(title);
        const sub = item.setSubmenu();
        templateChoices(types).forEach(([k, label]) =>
          sub.addItem((child) => child.setTitle(label).onClick(() => fn(k))),
        );
      });
    const junction =
      target && this.d.nodes.find((n) => n.id === target && n.junctor);
    if (edge || junction) {
      menu.addItem((item) => {
        item.setTitle(edge ? tr("插入运算符") : tr("更改运算符"));
        const sub = item.setSubmenu();
        for (const [gate, label] of translatedOps())
          sub.addItem((child) => {
            child.setTitle(label).onClick(() => {
              if (edge) this.insertOperator(edge, gate);
              else
                this.commit((d) => {
                  d.nodes.find((n) => n.id === target).gate = gate;
                }, true);
            });
            if (junction?.gate === gate) child.setChecked(true);
          });
      });
      menu.addSeparator();
    }
    list(tr("新建实体"), (kind) =>
      this.add(false, { target, edge, kind, group }),
    );
    if (edge)
      list(tr("在线上插入实体"), (kind) =>
        this.add(true, { target: null, edge, kind }),
      );
    if (
      target &&
      !junction &&
      !isSystem(types[this.d.nodes.find((n) => n.id === target)?.kind])
    )
      list(tr("更改类型"), (kind) =>
        this.commit(
          (d) => (d.nodes.find((m) => m.id === target).kind = kind),
          true,
        ),
      );
    menu.showAtMouseEvent(e);
  },
  reconnect(edge, index, id) {
    if (edge[index] === id) return;
    if (edge[1 - index] === id) return new Notice(tr("连线两端不能是同一节点"));
    const j = this.d.edges.findIndex(
      ([a, b]) => a === edge[0] && b === edge[1],
    );
    if (j < 0) return;
    const next = [...this.d.edges[j]];
    next[index] = id;
    if (this.d.edges.some(([a, b]) => a === next[0] && b === next[1]))
      return new Notice(tr("已有此连接"));
    this.edge = next;
    this.selected = null;
    this.multi = [];
    this.commit((x) => {
      x.edges[j] = next.slice(0, 2).concat({ ...next[2], back: false });
    }, true);
  },
  connectParts(from, to) {
    if (
      !from ||
      !to ||
      (from.target && from.target === to.target) ||
      (from.edge &&
        to.edge &&
        from.edge[0] === to.edge[0] &&
        from.edge[1] === to.edge[1])
    )
      return;
    if (
      from.edge?.slice(0, 2).includes(to.target) ||
      to.edge?.slice(0, 2).includes(from.target)
    )
      return new Notice(tr("该节点已经在这条连线上"));
    this.commit((d) => {
      const resolve = (part) => {
        if (part.target) return part.target;
        const [a, b, m] = part.edge;
        const j = {
          ...node(tr("连接点")),
          junctor: true,
          gate: d.defaultJunctor || "AND",
        };
        d.nodes.push(j);
        d.edges = d.edges.filter((e) => e[0] !== a || e[1] !== b);
        d.edges.push([a, j.id], [j.id, b, m || {}]);
        return j.id;
      };
      const a = resolve(from),
        b = resolve(to);
      if (!d.edges.some((e) => e[0] === a && e[1] === b)) d.edges.push([a, b]);
    }, true);
  },
  wire(el, part) {
    el.onpointerdown = (e) => {
      if (
        e.button !== 0 ||
        e.target.closest("button,textarea,input") ||
        this.dragKind != null
      )
        return;
      e.stopPropagation();
      const doc = el.ownerDocument,
        stage = this.stage,
        rect = stage.getBoundingClientRect();
      let preview,
        hover,
        endIndex = -1,
        anchor = { x: e.clientX, y: e.clientY };
      if (part.edge) {
        const points = el.points,
          ctm = el.getScreenCTM();
        const ends = [
          points.getItem(0),
          points.getItem(points.numberOfItems - 1),
        ].map((p) => new DOMPoint(p.x, p.y).matrixTransform(ctm));
        const dist = ends.map((p) =>
          Math.hypot(p.x - e.clientX, p.y - e.clientY),
        );
        if (
          Math.min(...dist) < Math.min(17, el.getTotalLength() * this.z * 0.24)
        ) {
          endIndex = dist[0] < dist[1] ? 0 : 1;
          anchor = ends[1 - endIndex];
        }
      }
      let canceled = false;
      const cancel = (t) => {
        if (t.key === "Escape") {
          canceled = true;
          end(t);
        }
      };
      doc.addEventListener("keydown", cancel, true);
      const move = (t) => {
        if (
          !preview &&
          Math.hypot(t.clientX - e.clientX, t.clientY - e.clientY) < 5
        )
          return;
        if (!preview) {
          preview = stage.createSvg("svg", { attr: { class: "obl-wire" } });
          preview.createSvg("line", {
            attr: {
              x1: anchor.x - rect.left,
              y1: anchor.y - rect.top,
              stroke: "var(--interactive-accent)",
              "stroke-width": 2,
              "stroke-dasharray": "6 3",
            },
          });
        }
        preview.firstChild.setAttribute("x2", t.clientX - rect.left);
        preview.firstChild.setAttribute("y2", t.clientY - rect.top);
        hover?.classList.remove("obl-target");
        hover = doc
          .elementFromPoint(t.clientX, t.clientY)
          ?.closest(".obl-card,polyline[data-wire]");
        if (hover && stage.contains(hover)) hover.classList.add("obl-target");
      };
      const end = (t) => {
        doc.removeEventListener("keydown", cancel, true);
        doc.removeEventListener("pointermove", move, true);
        doc.removeEventListener("pointerup", end, true);
        doc.removeEventListener("pointercancel", end, true);
        hover?.classList.remove("obl-target");
        preview?.remove();
        if (
          preview &&
          t.type === "pointerup" &&
          hover &&
          stage.contains(hover) &&
          this.stage === stage
        ) {
          if (canceled) return;
          if (endIndex >= 0 && hover.oblPart.target)
            this.reconnect(part.edge, endIndex, hover.oblPart.target);
          else this.connectParts(part, hover.oblPart);
        }
      };
      doc.addEventListener("pointermove", move, true);
      doc.addEventListener("pointerup", end, true);
      doc.addEventListener("pointercancel", end, true);
    };
    el.dataset.wire = "1";
    el.oblPart = part;
  },
  dragClass(item, j) {
    item.draggable = true;
    item.ondragstart = (e) => {
      this.dragKind = j;
      e.dataTransfer.setData("application/x-obl-kind", String(j));
      e.dataTransfer.effectAllowed = "copy";
      this.stage.addClass("obl-drag");
    };
    item.ondragend = () => {
      this.dragKind = null;
      this.stage.removeClass("obl-drag");
      this.stage
        .querySelectorAll(".obl-over")
        .forEach((el) => el.classList.remove("obl-over"));
    };
  },
  dropTarget(el, options, insert = false) {
    el.ondragover = (e) => {
      if (this.dragKind == null) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "copy";
      el.classList.add("obl-over");
    };
    el.ondragleave = () => el.classList.remove("obl-over");
    el.ondrop = (e) => {
      if (this.dragKind == null) return;
      e.preventDefault();
      e.stopPropagation();
      const kind = this.dragKind;
      this.dragKind = null;
      this.add(insert, { target: null, edge: null, ...options, kind });
    };
  },
  zones(world, options, x, y, w, h) {
    const dir = this.d.dir,
      vertical = !["LR", "RL"].includes(dir),
      flipped = ["BT", "RL", "IN"].includes(dir);
    const edge = !!options.edge;
    for (const sign of [-1, 1, 0]) {
      if (!sign && !edge) continue;
      const reverse = flipped ? sign > 0 : sign < 0;
      const z = world.createDiv({
        cls: "obl-zone",
        text: !sign ? tr("插入") : reverse ? tr("前因") : tr("后果"),
      });
      const horizontal = edge ? vertical : !vertical;
      const offset = edge ? (vertical ? 84 : 48) : 0;
      z.style.left =
        x +
        (vertical ? offset : 0) +
        (horizontal ? sign * (w / 2 + 29) : 0) +
        "px";
      z.style.top =
        y +
        (vertical ? 0 : offset) +
        (!horizontal ? sign * (h / 2 + 15) : 0) +
        "px";
      this.dropTarget(z, { ...options, reverse }, !sign);
    }
  },
  show(i) {
    this.closed = false;
    this.openPanels.add(i);
    this.side();
    this.fit();
    this.sections[i]?.scrollIntoView({ block: "nearest" });
  },
  focusNode(id) {
    this.autoFit = false;
    this.selected = id;
    this.multi = [];
    this.edge = null;
    this.highlight();
    const c = this.cards.get(id);
    if (!c) return;
    this.z = Math.max(0.85, this.z);
    this.x =
      this.stage.clientWidth / 2 - (c.offsetLeft + c.offsetWidth / 2) * this.z;
    this.y =
      this.stage.clientHeight / 2 - (c.offsetTop + c.offsetHeight / 2) * this.z;
    this.transform();
  },
  search(next) {
    const q = this.query.value.trim().toLowerCase(),
      hits = [];
    for (const n of this.d.nodes) {
      const hit =
        !!q &&
        [n.title, n.note, n.comment, n.id].join(" ").toLowerCase().includes(q);
      this.cards.get(n.id).toggleClass("match", hit);
      if (hit) hits.push(n.id);
    }
    this.count.setText(q ? String(hits.length) : "");
    if (hits.length && next)
      this.focusNode(hits[(hits.indexOf(this.selected) + 1) % hits.length]);
  },
  side() {
    const box = this.inspector,
      scroll = box.querySelector(".obl-panels")?.scrollTop || 0;
    box.empty();
    box.hidden = this.closed;
    this.sections = [];
    if (this.closed) return;
    const rail = box.createDiv("obl-rail"),
      body = box.createDiv("obl-panels");
    const icons = ["file-text", "layers", "compass", "layout-dashboard", "calculator", "box", "type", "sliders-horizontal", "cable"];
    const groups = { 0: ["图表", "Graph"], 4: ["节点", "Nodes"], 8: ["信号", "Signals"] };
    let tools;
    panels.forEach((title, i) => {
      if (groups[i]) {
        const label = ai.t(...groups[i]);
        const section = rail.createDiv({ cls: "obl-rail-section", attr: { role: "group", "aria-label": label } });
        section.createSpan({ cls: "obl-rail-group", text: label, attr: { "aria-hidden": "true" } });
        tools = section.createDiv("obl-rail-tools");
      }
      const t = tr(title);
      const active = this.openPanels.has(i);
      const tab = button(tools, t, () => {
        if (active) this.openPanels.delete(i);
        else this.openPanels.add(i);
        this.side();
        this.fit();
        this.sections[i]?.scrollIntoView({ block: "nearest" });
      }, icons[i]);
      tab.createSpan({ text: t });
      tab.setAttribute("aria-expanded", String(active));
      tab.dataset.panel = String(i + 1);
      tab.toggleClass("active", active);
      if (!active) return;
      const section = (this.sections[i] = body.createDiv("obl-section")),
        h = section.createDiv("obl-heading");
      section.dataset.panel = tab.dataset.panel;
      setIcon(h.createSpan({ cls: "obl-panel-symbol" }), icons[i]);
      h.createSpan({ cls: "obl-panel-title", text: t });
      button(h, tr("收起"), () => tab.click(), "x");
      this.panel(section, i);
    });
    body.hidden = !this.openPanels.size;
    body.scrollTop = scroll;
  },
  panel(p, i) {
    const d = this.d,
      n = d.nodes.find((n) => n.id === this.selected),
      types = base(d.types),
      set = (k, value) => this.commit((x) => (x[k] = value), true);
    const edit = (key, value) => this.change({ [key]: value });
    const row = () => p.createDiv("obl-line");
    const field = (label, key, type = "text") =>
      input(p, label, n[key], (v) => edit(key, v), type);
    if (i === 0) {
      select(
        p,
        tr("创建后编辑标题"),
        [
          [0, tr("按 Tab 编辑")],
          [1, tr("自动进入编辑")],
        ],
        d.autoEdit ? 1 : 0,
        (v) => set("autoEdit", v === "1"),
      );
      p.createEl("strong", { text: this.file?.basename || tr("逻辑图") });
      p.createDiv({
        text:
          d.nodes.length + tr(" 个实体 · ") + d.edges.length + tr(" 条连线"),
      });
      for (const [key, label] of [
        ["title", tr("主题")],
        ["author", tr("作者")],
        ["header", tr("页眉")],
        ["footer", tr("页脚")],
        ["description", tr("描述")],
      ])
        input(
          p,
          label,
          d.meta?.[key],
          (value) => set("meta", { ...d.meta, [key]: value }),
          key === "description" ? "area" : "text",
        );
    } else if (i === 8) {
      const list = p.createDiv("obl-system-tools");
      for (const [name, icon, type] of systemTools) {
        const j = types.findIndex((t) => t.builtin === type);
        if (j < 0) continue;
        const item = button(
          list,
          tr(name),
          () => addSystemNode(this, type),
          icon,
        );
        item.addClass("obl-system-tool");
        item.createSpan({ text: tr(name) });
        this.dragClass(item, j);
      }
    } else if (i === 1) {
      if (!types[this.kind] || isSystem(types[this.kind])) this.kind = 3;
      const cur = types[this.kind],
        changeType = (patch) =>
          set(
            "types",
            types.map((t, j) => (j === this.kind ? { ...t, ...patch } : t)),
          );
      for (const domain of templateDomains(types)) {
        const tree = p.createEl("details");
        tree.open = domain === cur.domain;
        tree.addClass("obl-template");
        const summary = tree.createEl("summary", {
          text: domains.includes(domain) ? tr(domain) : domain,
        });
        const count = types.filter(t => !isSystem(t) && t.domain === domain).length;
        summary.createSpan({ cls: "obl-template-count", text: String(count) });
        types.forEach((t, j) => {
          if (isSystem(t) || t.domain !== domain) return;
          const item = button(tree, classLabel(t, j), () => {
            this.kind = j;
            this.inspector
              .querySelectorAll(".obl-type")
              .forEach((el) => el.toggleClass("active", el === item));
          });
          item.addClass("obl-type");
          item.toggleClass("active", j === this.kind);
          const sw = item.createSpan();
          sw.style.background = t.color;
          item.prepend(sw);
          this.dragClass(item, j);
          item.ondblclick = (e) => {
            this.kind = j;
            if (e.altKey) {
              if (this.selected) this.change({ kind: j });
              return;
            }
            if (e.shiftKey) {
              this.multi = this.d.nodes
                .filter((m) => !m.junctor && m.kind === j)
                .map((m) => m.id);
              this.selected = this.multi[0];
              this.edge = null;
              this.highlight();
              return;
            }
            this.add();
          };
        });
      }
      const r = row();
      button(
        r,
        tr("新建领域"),
        () => {
          this.kind = types.length;
          set("types", [
            ...types,
            {
              domain: tr("新领域 ") + types.length,
              name: tr("新类型"),
              color: "#589bd4",
            },
          ]);
        },
        "folder-plus",
      );
      button(
        r,
        tr("新建类型"),
        () => {
          this.kind = types.length;
          set("types", [
            ...types,
            { ...cur, builtin: undefined, name: tr("新类型 ") + types.length },
          ]);
        },
        "plus",
      );
      button(
        r,
        tr("复制类型"),
        () => {
          this.kind = types.length;
          set("types", [
            ...types,
            { ...cur, builtin: undefined, name: cur.name + tr(" 副本") },
          ]);
        },
        "copy",
      );
      button(
        r,
        tr("编辑类型"),
        () => {
          this.editType = !this.editType;
          this.side();
        },
        "settings",
      );
      button(
        r,
        tr("删除自定义类型"),
        () => {
          const j = this.kind;
          if (builtin(types[j], j) || d.nodes.some((x) => x.kind === j))
            return new Notice(tr("内置或正在使用的类型无法删除"));
          this.kind = 0;
          this.commit((x) => {
            x.types.splice(j, 1);
            x.nodes.forEach((m) => {
              if (m.kind > j) m.kind--;
            });
          });
        },
        "trash-2",
      );
      if (this.editType) {
        input(p, tr("领域"), cur.domain, (v) => {
          if (v.trim())
            set(
              "types",
              types.map((t) =>
                !isSystem(t) && t.domain === cur.domain
                  ? { ...t, domain: v }
                  : t,
              ),
            );
        });
        input(
          p,
          tr("类型"),
          cur.name,
          (v) => v.trim() && changeType({ name: v }),
        );
        input(
          p,
          tr("颜色"),
          cur.color,
          (v) => changeType({ color: v }),
          "color",
        );
      }
    } else if (i === 2) {
      const map = (this.map = p.createSvg("svg", {
        attr: { viewBox: "0 0 " + this.w + " " + this.h, class: "obl-map" },
      }));
      for (const [id, c] of this.cards)
        map.createSvg("rect", {
          attr: {
            x: c.offsetLeft,
            y: c.offsetTop,
            width: c.offsetWidth,
            height: c.offsetHeight,
            rx: 8,
            fill: id === this.selected ? "#e98444" : "#609dba",
          },
        });
      this.viewport = map.createSvg("rect", {
        attr: { fill: "none", stroke: "#e45c55", "stroke-width": 4 },
      });
      map.onclick = (e) => {
        const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(
          map.getScreenCTM().inverse(),
        );
        this.x = this.stage.clientWidth / 2 - pt.x * this.z;
        this.y = this.stage.clientHeight / 2 - pt.y * this.z;
        this.transform();
      };
      button(p, tr("适应窗口"), () => this.fit());
      d.nodes.forEach((m) =>
        button(p, m.title, () => this.focusNode(m.id)).addClass("obl-jump"),
      );
    } else if (i === 3) {
      button(p, tr("重新自动布局"), () => {
        this.flags.increment = false;
        this.commit((x) => (x.display = { ...this.flags }), true);
      });
      select(
        p,
        tr("布局偏向"),
        [
          ["balance", tr("平衡")],
          ["start", tr("靠近起点")],
          ["end", tr("靠近终点")],
        ],
        d.bias || "balance",
        (v) => set("bias", v),
      );
      select(
        p,
        tr("共享输入的两个汇总点"),
        [
          ["forward", tr("顺向分层（允许局部交叉）")],
          ["sides", tr("两侧分流（减少交叉）")],
        ],
        this.flags.twoSided ? "sides" : "forward",
        (v) => this.commit((x) => {
          x.display = { ...this.flags, twoSided: v === "sides" };
        }, true),
      );
      select(
        p,
        tr("排版方式"),
        [
          ["full", tr("全图自动布局")],
          ["inc", tr("增量自动布局")],
        ],
        this.flags.increment ? "inc" : "full",
        (v) => {
          this.flags.increment = v === "inc";
          this.commit((x) => (x.display = { ...this.flags }), true);
        },
      );
      select(
        p,
        tr("流向"),
        [
          ["TB", tr("从上到下")],
          ["BT", tr("从下到上")],
          ["LR", tr("从左到右")],
          ["RL", tr("从右到左")],
          ["OUT", tr("从内向外")],
          ["IN", tr("从外向内")],
        ],
        d.dir,
        (v) => set("dir", v),
      );
      select(
        p,
        tr("布局算法"),
        [
          ["network-simplex", tr("平衡")],
          ["longest-path", tr("最长路径")],
          ["tight-tree", tr("紧凑树")],
        ],
        d.rank || "network-simplex",
        (v) => set("rank", v),
      );
      input(
        p,
        tr("层间距"),
        d.gap || 68,
        (v) => set("gap", Math.max(40, Math.min(300, +v))),
        "number",
      );
    } else if (i === 4) {
      select(
        p,
        tr("实体运算符（整张图）"),
        translatedOps(),
        d.defaultGate || "AND",
        (v) =>
          this.commit((x) => {
            x.defaultGate = v;
            x.nodes.forEach((m) => {
              if (!m.junctor) m.gate = v;
            });
          }, true),
      );
      select(
        p,
        tr("新连接点默认值"),
        translatedOps(),
        d.defaultJunctor || "AND",
        (v) => set("defaultJunctor", v),
      );
      if (n && (n.junctor || d.version < 2))
        select(p, tr("所选元素"), translatedOps(), n.gate, (v) =>
          this.commit(
            (x) => (x.nodes.find((m) => m.id === n.id).gate = v),
            true,
          ),
        );
    } else if (this.edge && i === 5) {
      const j = d.edges.findIndex(
        ([a, b]) => a === this.edge[0] && b === this.edge[1],
      );
      if (j < 0) return;
      const choices = d.nodes.map((m) => [
        m.id,
        m.junctor ? tr("连接点 ") + m.id.slice(0, 5) : m.title,
      ]);
      select(p, tr("起点"), choices, d.edges[j][0], (id) =>
        this.reconnect(d.edges[j], 0, id),
      );
      select(p, tr("终点"), choices, d.edges[j][1], (id) =>
        this.reconnect(d.edges[j], 1, id),
      );
      const meta = d.edges[j][2] || {},
        patch = (obj) =>
          this.commit((x) => (x.edges[j][2] = { ...meta, ...obj }));
      input(
        p,
        tr("权重（−1 至 1）"),
        meta.weight ?? 1,
        (v) => patch({ weight: Math.max(-1, Math.min(1, +v)) }),
        "number",
      ).step = ".1";
      input(
        p,
        tr("连线批注"),
        meta.comment,
        (v) => patch({ comment: v }),
        "area",
      );
      select(
        p,
        tr("插入运算符"),
        [["", tr("选择运算符…")], ...translatedOps()],
        "",
        (gate) => {
          if (gate) this.insertOperator(d.edges[j], gate);
        },
      );
      button(p, tr("插入实体"), () => this.add(true));
      if (meta.back) p.createDiv({ text: tr("回边仅用于显示，不参与推演。") });
      button(p, tr("反转连线"), () => {
        const [a, b] = d.edges[j];
        if (d.edges.some((e) => e[0] === b && e[1] === a))
          return new Notice(tr("已存在反向连接"));
        this.edge = [b, a];
        this.commit((x) => {
          const [a, b, m] = x.edges[j];
          x.edges[j] = [b, a, { ...m, back: false }];
        }, true);
      });
      button(p, tr("断开连接"), () => this.remove());
    } else if (!n) {
      p.createDiv({ cls: "obl-muted", text: tr("请在画布上选择节点") });
    } else if (i === 5) {
      if (n.junctor) {
        select(p, tr("连接点运算符"), translatedOps(), n.gate, (v) =>
          this.commit(
            (x) => (x.nodes.find((m) => m.id === n.id).gate = v),
            true,
          ),
        );
        return;
      }
      if (ai.is(d,n)) return require("./ai-ui").panel(this,p,n);
      if (isSystem(types[n.kind]))
        p.createDiv({
          cls: "obl-info",
          text: tr("信号端口") + " · " + classLabel(types[n.kind], n.kind),
        });
      else
        select(p, tr("实体类型"), templateChoices(types), n.kind, (v) =>
          edit("kind", +v),
        );
      if (trigger.is(d, n)) {
        trigger.panel(this, p, n, input, select);
        return;
      }
      if (clock.isTimer(d, n)) {
        clock.panel(this, p, n, input, select, button);
        return;
      }
      if (ports.input(d, n) || ports.output(d, n)) {
        portUI.panel(this, p, n, input, select, button);
        return;
      }
      if (dvInput.isInput(d, n)) {
        dvInput.panel(this, p, n, input, select, button);
        return;
      }
      field(tr("符号"), "symbol");
      field(tr("分组（清空移出）"), "group");
      const external = this.noteScores?.get(n.id);
      if (external) {
        p.createDiv({
          cls: "obl-info",
          text:
            tr("取自笔记") +
            " · " +
            external.path +
            " · " +
            external.key +
            " = " +
            Number((external.value * 100).toFixed(4)) +
            "%",
        });
      } else if (
        n.numeric &&
        !d.edges.some((e) => e[1] === n.id && !e[2]?.back)
      )
        input(
          p,
          tr("数值"),
          n.conf,
          (v) => edit("conf", Number(v)),
          "number",
        ).step = "any";
      else if (!d.edges.some((e) => e[1] === n.id && !e[2]?.back))
        input(
          p,
          tr("置信度 0–1"),
          n.conf ?? +n.on,
          (v) =>
            this.change({ conf: Math.max(0, Math.min(1, +v)), on: +v >= 0.5 }),
          "number",
        ).step = ".05";
      if (this.flags.project) {
        field(tr("负责人"), "owner");
        field(tr("开始"), "start", "date");
        field(tr("截止"), "due", "date");
        input(
          p,
          tr("完成度 %"),
          n.progress || 0,
          (v) => edit("progress", Math.max(0, Math.min(100, +v))),
          "number",
        );
      }
    } else if (i === 6) {
      const titleInput = input(
        p,
        tr("标题"),
        n.title,
        (v) => v.trim() && edit("title", v),
        "area",
      );
      titleSuggest(titleInput, this);
      titleInput.addEventListener("keydown", (e) => {
        if (
          e.key === "Enter" &&
          !e.shiftKey &&
          !e.isComposing &&
          e.keyCode !== 229
        ) {
          e.preventDefault();
          titleInput.blur();
        }
      });
      field(tr("批注"), "comment", "area");
      if (n.note) refField(p, this, n.note, (value) => edit("note", value), "已有引用");
      const r = row();
      for (const [k, icon] of [
        ["bold", "bold"],
        ["italic", "italic"],
        ["underline", "underline"],
        ["strike", "strikethrough"],
      ])
        button(r, k, () => edit(k, !n[k]), icon).toggleClass("active", !!n[k]);
      titleLinkButton(r, this, titleInput, (value) => edit("title", value));
      const r2 = row();
      button(r2, "A+", () => edit("size", Math.min(36, (n.size || 15) + 1)));
      button(r2, "A−", () => edit("size", Math.max(10, (n.size || 15) - 1)));
      input(
        p,
        tr("文字颜色"),
        n.ink || "#333333",
        (v) => edit("ink", v),
        "color",
      );
    } else {
      const attrs = n.attrs || [];
      attrs.forEach(([k, v], j) => {
        const update = (idx, value) => {
          const a = structuredClone(attrs);
          a[j][idx] = value;
          edit("attrs", a);
        };
        input(p, tr("名称"), k, (t) => update(0, t));
        input(p, tr("值"), v, (t) => update(1, t));
        button(
          p,
          tr("删除属性"),
          () =>
            edit(
              "attrs",
              attrs.filter((_, a) => a !== j),
            ),
          "trash-2",
        );
      });
      button(p, tr("＋ 添加属性"), () => edit("attrs", [...attrs, ["", ""]]));
    }
  },
});

module.exports = class extends Plugin {
  applyCanvasStyle(view) {
    view.aiPlugin = this;
    view.titleLinks = this.settings.titleLinks;
    view.showNodeOperators = this.settings.showNodeOperators;
    view.pieMode = this.settings.pieMode;
    view.contentEl.dataset.oblBackground = this.settings.background;
    view.contentEl.dataset.oblColor = this.settings.backgroundColor;
  }
  rememberDestination() {
    const { location, folder } = this.settings;
    try {
      this.app.saveLocalStorage?.(this.manifest.id + ":destination", { location, folder });
    } catch {
      // The plugin settings file remains authoritative if local storage is unavailable.
    }
  }
  async updateSettings(patch) {
    const previous = this.settings.language;
    this.settings = { ...this.settings, ...patch };
    if ("location" in patch || "folder" in patch) this.rememberDestination();
    const snapshot = { ...this.settings };
    this.pending = (this.pending || Promise.resolve())
      .then(() => this.saveData(snapshot))
      .then(() => true)
      .catch((e) => {
        new Notice(tr("设置保存失败") + " " + e.message);
        return false;
      });
    if ("mcpMode" in patch && this.mcp) {
      if (this.settings.mcpMode === "off") this.mcp.stop();
      else this.mcp.start();
    }
    if (
      this.mcp &&
      [
        "mcpMode",
        "mcpHttpEnabled",
        "mcpHttpPort",
        "allowedHosts",
        "allowedOrigins",
      ].some((k) => k in patch)
    )
      await this.mcp.web.sync();
    if ("titleLinks" in patch) this.signalHub.schedule();
    if ("showNodeOperators" in patch) {
      for (const embed of this.graphEmbeds || []) embed.schedule();
    }
    if ("titleLinks" in patch || "showNodeOperators" in patch)
      for (const { view } of this.app.workspace.getLeavesOfType(type)) {
        if (view instanceof Logic) {
          this.applyCanvasStyle(view);
          if (view.d) view.render(view.autoFit);
        }
      }
    if (patch.pieMode)
      for (const { view } of this.app.workspace.getLeavesOfType(type)) {
        if (view instanceof Logic) {
          view.pieMode = this.settings.pieMode;
          if (view.d && view.flags.confidence) view.render(view.autoFit);
        }
      }
    if (patch.background || patch.backgroundColor)
      for (const { view } of this.app.workspace.getLeavesOfType(type)) {
        if (view instanceof Logic) this.applyCanvasStyle(view);
      }
    if (previous !== this.settings.language) {
      setLanguage(this.settings.language);
      require("./dashboard").relabel(this);
      for (const leaf of this.app.workspace.getLeavesOfType(type)) {
        const v = leaf.view;
        if (v instanceof Logic && v.d) v.render(v.autoFit);
      }
      this.ribbon?.setAttribute("aria-label", tr("新建逻辑图"));
      const cmd = this.app.commands.commands[this.manifest.id + ":create"];
      if (cmd) cmd.name = this.manifest.name + ": " + tr("新建逻辑图");
    }
    return await this.pending;
  }
  async createGraph(name, d, targetFolder) {
    const vault = this.app.vault;
    const folder = targetFolder
      ? (targetFolder.isRoot() ? "" : targetFolder.path + "/")
      : await destination(this.app, this.settings);
    const path = vault.getAvailablePath(folder + graphName(name), extension);
    const f = await vault.create(path, encode(d));
    await this.app.workspace.getLeaf("tab").openFile(f);
    return f;
  }
  evaluateGraph(d, source = "") {
    return evaluate(
      d,
      dvInput.resolve(this.app, source, d, this.settings.titleLinks),
    );
  }
  async onload() {
    const saved = (await this.loadData()) || {};
    let backup;
    try {
      backup = this.app.loadLocalStorage?.(this.manifest.id + ":destination");
    } catch {
      // Older hosts may not provide vault-local storage.
    }
    this.settings = { ...defaults, ...saved };
    if (!("location" in saved) && ["custom", "active", "root"].includes(backup?.location))
      this.settings.location = backup.location;
    if (!("folder" in saved) && typeof backup?.folder === "string" && backup.folder.trim())
      this.settings.folder = backup.folder;
    if (!["root", "active", "custom"].includes(this.settings.location))
      this.settings.location = "root";
    this.rememberDestination();
    if (!["zh", "en"].includes(this.settings.language))
      this.settings.language = "zh";
    setLanguage(this.settings.language);
    if (!["off", "read", "edit"].includes(this.settings.mcpMode))
      this.settings.mcpMode = "off";
    if (require("obsidian").Platform.isDesktopApp) {
      this.mcp = require("./mcp-bridge")(this, base);
      this.register(() => this.mcp.stop());
      this.mcp.start();
    }
    this.signalHub = new (require("./signal-hub").Hub)(this);
    this.addSettingTab(new SettingsTab(this));
    let timer;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        for (const { view } of this.app.workspace.getLeavesOfType(type))
          if (view instanceof Logic) view.refreshReferences();
      }, 100);
    };
    this.register(() => clearTimeout(timer));
    for (const event of [
      "changed",
      "deleted",
      "resolved",
      "dataview:metadata-change",
      "dataview:index-ready",
    ])
      this.registerEvent(this.app.metadataCache.on(event, refresh));
    this.registerEvent(this.app.vault.on("rename", refresh));
    this.registerEvent(this.app.workspace.on("active-leaf-change", refresh));
    this.registerView(type, (l) => {
      const view = new Logic(l);
      view.openDashboard = () => this.openDashboard();
      this.applyCanvasStyle(view);
      return view;
    });
    this.registerExtensions(extensions, type);
    require("./embed")(this, Logic);
    const createIn = async (targetFolder) => {
      try {
        return await this.createGraph(tr("逻辑图"), {
          version: 2,
          defaultGate: "OR",
          defaultJunctor: "AND",
          dir: "TB",
          nodes: [],
          edges: [],
        }, targetFolder);
      } catch (e) {
        new Notice(tr("无法创建逻辑图。") + e.message);
      }
    };
    const create = () => createIn();
    require("./dashboard").install(this, create);
    this.addCommand({
      id: "templates",
      name: require("./graph-templates").title(),
      callback: () => require("./graph-templates").open(this, this.app.workspace.getActiveViewOfType(Logic)),
    });
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (!(file instanceof TFolder)) return;
        menu.addItem((item) =>
          item.setTitle(tr("新建 Logic Schematic 图"))
            .setIcon("workflow")
            .setSection("action")
            .onClick(() => createIn(file)),
        );
      }),
    );
    this.ribbon = this.addRibbonIcon("workflow", tr("新建逻辑图"), create);
    this.addCommand({ id: "create", name: tr("新建逻辑图"), callback: create });
  }
};
