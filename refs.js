const { tr } = require("./i18n");
function parseRef(raw) {
  const s = (raw || "").trim().replace(/^\[\[/, "").replace(/\]\]$/, "");
  const sep = s.indexOf("|"),
    target = (sep < 0 ? s : s.slice(0, sep)).trim(),
    alias = sep < 0 ? "" : s.slice(sep + 1).trim();
  if (!target) return raw?.trim() ? null : { target: "", alias: "", wiki: "" };
  if (/[\[\]\r\n]/.test(s) || target.startsWith("#")) return null;
  return {
    target,
    alias,
    wiki: "[[" + target + (alias ? "|" + alias : "") + "]]",
  };
}
function refField(p, v, value, save, caption = "引用笔记") {
  const initial = parseRef(value)?.wiki || value || "";
  const root = p.createDiv("obl-ref");
  const label = root.createEl("label", { text: tr(caption) });
  const input = label.createEl("input", {
    placeholder: tr("[[笔记名称]]"),
    attr: {
      autocomplete: "off",
      role: "combobox",
      "aria-autocomplete": "list",
      "aria-expanded": "false",
    },
  });
  input.value = initial;
  const list = root.createDiv({
    cls: "obl-suggestions",
    attr: { role: "listbox", id: "obl-" + crypto.randomUUID() },
  });
  input.setAttribute("aria-controls", list.id);
  let choices = [],
    index = -1,
    settled = false;
  const hide = () => {
    list.empty();
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    choices = [];
    index = -1;
  };
  hide();
  const commit = () => {
    if (settled) return;
    const ref = parseRef(input.value);
    if (!ref) {
      input.setCustomValidity(tr("请输入一条有效的笔记引用"));
      input.reportValidity();
      return;
    }
    input.value = ref.wiki;
    hide();
    if (save && ref.wiki !== initial) {
      settled = true;
      save(ref.wiki);
    }
  };
  function pick(i) {
    if (!choices[i]) return;
    input.value = choices[i].wiki;
    input.setCustomValidity("");
    commit();
  }
  function mark(i) {
    index = i;
    Array.from(list.children).forEach((el, j) =>
      el.setAttribute("aria-selected", String(i === j)),
    );
    const el = list.children[i];
    if (el) {
      input.setAttribute("aria-activedescendant", el.id);
      el.scrollIntoView({ block: "nearest" });
    }
  }
  function suggest() {
    hide();
    input.setCustomValidity("");
    const raw = input.value.trim();
    if (raw === "[" || raw.includes("|") || raw.endsWith("]]")) return;
    choices = findChoices(v, raw);
    choices = choices.slice(0, 20);
    if (!choices.length) return;
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
    choices.forEach(({ text, extra }, i) => {
      const el = list.createDiv({
        attr: { role: "option", id: list.id + "-" + i },
      });
      el.createDiv({ text });
      if (extra) el.createEl("small", { text: extra });
      el.onmousedown = (e) => e.preventDefault();
      el.onclick = (e) => {
        e.preventDefault();
        pick(i);
      };
    });
  }
  input.oninput = suggest;
  input.onfocus = () => {
    if (!input.value) suggest();
  };
  input.onchange = () => {
    if (save && input.isConnected) commit();
  };
  input.onblur = () => {
    hide();
    if (save && input.isConnected) commit();
  };
  input.onkeydown = (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (!["ArrowDown", "ArrowUp", "Enter", "Escape", "Tab"].includes(e.key))
      return;
    if (e.key === "Tab" && index < 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") {
      input.value = initial;
      input.setCustomValidity("");
      hide();
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!choices.length) suggest();
      if (choices.length)
        mark(
          index < 0
            ? e.key === "ArrowDown"
              ? 0
              : choices.length - 1
            : (index + (e.key === "ArrowDown" ? 1 : -1) + choices.length) %
                choices.length,
        );
      return;
    }
    if (index >= 0) pick(index);
    else if (
      choices.length &&
      input.value.startsWith("[[") &&
      !input.value.endsWith("]]")
    )
      pick(0);
    else commit();
  };
  return {
    input,
    read: () => parseRef(input.value),
    open: () => {
      input.focus();
      input.select();
      if (!input.value) input.value = "[[";
      suggest();
    },
  };
}
function findChoices(v, raw) {
  const choices = [];
  const q = raw.replace(/^\[\[/, "").toLowerCase(),
    pos = q.indexOf("#"),
    cache = v.app.metadataCache,
    source = v.file.path;
  const add = (target, text, extra = "") =>
    choices.push({ wiki: "[[" + target + "]]", text, extra });
  if (pos >= 0) {
    const path = raw.replace(/^\[\[/, "").slice(0, pos),
      file = cache.getFirstLinkpathDest(path, source);
    if (file) {
      const meta = cache.getFileCache(file),
        key = q.slice(pos + 1);
      const items = key.startsWith("^")
        ? Object.keys(meta?.blocks || {}).map((id) => "^" + id)
        : (meta?.headings || []).map((h) => h.heading);
      for (const text of items)
        if (text.toLowerCase().includes(key)) add(path + "#" + text, text);
    }
  } else {
    const files = v.app.vault
      .getMarkdownFiles()
      .filter((f) => f.path.toLowerCase().includes(q));
    files.sort(
      (a, b) =>
        Number(b.basename.toLowerCase().startsWith(q)) -
          Number(a.basename.toLowerCase().startsWith(q)) ||
        a.path.localeCompare(b.path),
    );
    for (const file of files.slice(0, 20))
      add(
        cache.fileToLinktext(file, source, true),
        file.basename,
        file.parent?.isRoot() ? "" : file.parent?.path,
      );
  }
  return choices.slice(0, 20);
}
function titleRefs(text) {
  const result = [];
  for (const m of text.matchAll(/\[\[([^\[\]\r\n]+)\]\]/g)) {
    const ref = parseRef(m[0]);
    if (ref?.target)
      result.push({ ...ref, start: m.index, end: m.index + m[0].length });
  }
  return result;
}
function renderTitle(view, el, n) {
  const text = n.title;
  let pos = 0;
  if (n.symbol) el.append(n.symbol + " ");
  if (view.titleLinks)
    for (const link of titleRefs(text)) {
      el.append(text.slice(pos, link.start));
      const a = el.createEl("a", {
        cls: "obl-title-link",
        text: link.alias || link.target,
        attr: { href: "#", title: link.wiki },
      });
      a.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        view.app.workspace.openLinkText(link.target, view.file.path, true);
      };
      a.onpointerdown = a.ondblclick = (e) => e.stopPropagation();
      pos = link.end;
    }
  el.append(text.slice(pos));
}
function titleSuggest(input, v) {
  if (!v.titleLinks) return;
  const menu = input.ownerDocument.createElement("div");
  menu.className = "obl-suggestions obl-title-options";
  menu.setAttribute("role", "listbox");
  menu.id = "obl-title-" + crypto.randomUUID();
  input.setAttribute("aria-controls", menu.id);
  input.setAttribute("aria-autocomplete", "list");
  if (input.closest("label")) input.closest("label").after(menu);
  else input.after(menu);
  let choices = [],
    idx = 0;
  function hide() {
    menu.hidden = true;
    menu.empty();
    choices = [];
    idx = 0;
    input.removeAttribute("aria-activedescendant");
  }
  hide();
  function token() {
    const pos = input.selectionStart,
      head = input.value.slice(0, pos),
      start = head.lastIndexOf("[[");
    if (start < 0 || input.selectionEnd !== pos) return;
    const raw = head.slice(start);
    if (/[\[\]\r\n|]/.test(raw.slice(2))) return;
    const suffix = input.value.slice(pos),
      end = suffix.match(/^[^\[\]\r\n|]*(\|[^\[\]\r\n]*)?\]\]/);
    return {
      start,
      raw,
      end: pos + (end?.[0].length || 0),
      alias: end?.[1] || "",
    };
  }
  function pick(i) {
    const part = token(),
      item = choices[i];
    if (!part || !item) return hide();
    const text = item.wiki.slice(0, -2) + part.alias + "]]";
    input.setRangeText(text, part.start, part.end, "end");
    hide();
    input.focus();
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
  function mark() {
    Array.from(menu.children).forEach((el, j) =>
      el.setAttribute("aria-selected", String(idx === j)),
    );
    const el = menu.children[idx];
    if (!el) return;
    input.setAttribute("aria-activedescendant", el.id);
    if (el.offsetTop < menu.scrollTop) menu.scrollTop = el.offsetTop;
    else if (
      el.offsetTop + el.offsetHeight >
      menu.scrollTop + menu.clientHeight
    )
      menu.scrollTop = el.offsetTop + el.offsetHeight - menu.clientHeight;
  }
  function suggest() {
    hide();
    const part = token();
    if (!part) return;
    choices = findChoices(v, part.raw);
    if (!choices.length) return;
    menu.hidden = false;
    choices.forEach(({ text, extra }, i) => {
      const option = menu.createDiv({
        attr: { id: menu.id + "-" + i, role: "option" },
      });
      option.createDiv({ text });
      if (extra) option.createEl("small", { text: extra });
      option.onpointerdown = (e) => {
        e.preventDefault();
        e.stopPropagation();
      };
      option.onmousedown = (e) => e.preventDefault();
      option.onclick = (e) => {
        e.stopPropagation();
        pick(i);
      };
    });
    menu.scrollTop = 0;
    mark();
  }
  input.addEventListener("input", suggest);
  input.addEventListener("click", suggest);
  input.addEventListener("blur", hide);
  input.addEventListener(
    "keydown",
    (e) => {
      if (e.isComposing || e.keyCode === 229 || !choices.length) return;
      if (
        !["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(e.key) ||
        e.shiftKey
      )
        return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "Escape") return hide();
      if (e.key === "Enter" || e.key === "Tab") return pick(idx);
      idx =
        (idx + (e.key === "ArrowDown" ? 1 : -1) + choices.length) %
        choices.length;
      mark();
    },
    true,
  );
  input.addEventListener("keyup", (e) => {
    if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) suggest();
  });
  menu.onwheel = (e) => e.stopPropagation();
  return menu;
}

module.exports = { parseRef, refField, titleRefs, titleSuggest, renderTitle };
