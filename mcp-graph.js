const { isSystem } = require("./domains");
const { extension, isGraph, graphName } = require("./graph-files");
const tools = require("./mcp-tools");
const { classify, evaluate } = require("./logic");
const { resolve } = require("./dataview-input");
const { parseRef } = require("./refs");
const { destination } = require("./settings");
const { hash } = require("./mcp-address");
function applyBatch(d, args) {
  const opts = args.graph || {};
  if (opts.direction) d.dir = opts.direction;
  if (opts.entityOperator) {
    d.defaultGate = opts.entityOperator;
    for (const n of d.nodes) if (!n.junctor) n.gate = d.defaultGate;
  }
  if (opts.defaultJunctor) d.defaultJunctor = opts.defaultJunctor;
  if (opts.showConfidence !== undefined)
    d.display = { ...d.display, confidence: opts.showConfidence };
  const index = new Map(d.nodes.map((n) => [n.id, n]));
  function requireNode(id) {
    const n = index.get(id);
    if (!n)
      throw Error(
        "Node " +
          id +
          " field id: unknown. Use an ID from read_graph or addNodes.",
      );
    return n;
  }
  function edgeIndex(e) {
    return d.edges.findIndex(([a, b]) => a === e.from && b === e.to);
  }
  for (const e of args.removeEdges || []) {
    const i = edgeIndex(e);
    if (i < 0)
      throw Error(
        "Edge " +
          e.from +
          " -> " +
          e.to +
          " field removeEdges: no such edge. Check read_graph.",
      );
    d.edges.splice(i, 1);
  }
  const removed = new Set(args.removeNodes);
  for (const id of removed) {
    requireNode(id);
    index.delete(id);
  }
  d.nodes = d.nodes.filter((n) => !removed.has(n.id));
  d.edges = d.edges.filter(([a, b]) => !removed.has(a) && !removed.has(b));
  const explicit = new Set();
  function assign(n, patch) {
    const { confidence, gate, ...props } = patch;
    if (props.note && !parseRef(props.note)?.target)
      throw Error(
        "Node " +
          patch.id +
          " field note: use a single [[Note]] link or clear the field.",
      );
    Object.assign(n, props);
    if (
      gate &&
      !n.junctor &&
      d.version >= 2 &&
      gate !== (d.defaultGate || "AND")
    )
      throw Error(
        "Node " +
          n.id +
          " field gate=" +
          gate +
          ": ordinary node uses graph.entityOperator=" +
          (d.defaultGate || "AND") +
          ". Omit gate, change graph.entityOperator for all entities, or create a junctor with junctor=true.",
      );
    if (gate) n.gate = gate;
    if (confidence !== undefined) {
      n.conf = confidence;
      n.on = confidence > 0.5;
      explicit.add(n.id);
    }
  }
  for (const patch of args.addNodes || []) {
    if (
      index.has(patch.id) ||
      removed.has(patch.id) ||
      patch.id.startsWith("group-")
    )
      throw Error(
        "Node " +
          patch.id +
          " field id: duplicate or reserved. Use a new unique ID without the group- prefix.",
      );
    if (!patch.junctor && patch.title === undefined)
      throw Error(
        "Node " +
          patch.id +
          " field title: provide a title for an ordinary node.",
      );
    const n = {
      title: patch.gate || d.defaultJunctor || "AND",
      kind: 0,
      note: "",
      conf: 0.5,
      on: false,
      gate: patch.junctor ? d.defaultJunctor || "AND" : d.defaultGate || "AND",
    };
    assign(n, patch);
    index.set(n.id, n);
    d.nodes.push(n);
  }
  for (const patch of args.updateNodes || []) {
    const n = requireNode(patch.id);
    if (
      patch.kind !== undefined &&
      patch.kind !== n.kind &&
      (isSystem(d.types?.[n.kind]) || isSystem(d.types?.[patch.kind]))
    )
      throw Error(
        "Node " +
          n.id +
          " field kind: cannot convert a signal port. Create a new node instead.",
      );
    assign(n, patch);
  }
  for (const e of args.setEdges || []) {
    requireNode(e.from);
    requireNode(e.to);
    const i = edgeIndex(e),
      { from, to, ...props } = e;
    if (i < 0) d.edges.push([from, to, props]);
    else d.edges[i][2] = { ...d.edges[i][2], ...props };
  }
  classify(d);
  return explicit;
}
const rounded = (value) =>
  typeof value === "number" ? Number(value.toFixed(6)) : value;
function conflict(currentRevision) {
  return Object.assign(
    Error(
      "Revision conflict. Read graph again. Current revision: " +
        currentRevision,
    ),
    { currentRevision },
  );
}
function canonical(d, scores, options) {
  const { dir, defaultGate, ...rest } = d;
  return {
    ...rest,
    ...options,
    nodes: d.nodes.map(({ conf, on, ...node }, i) => ({
      ...node,
      confidence: scores[i].value,
      source: scores[i].source,
    })),
  };
}
function inspect(p, d, path) {
  const notes = resolve(p.app, path, d, p.settings.titleLinks);
  const state = evaluate(d, notes);
  const scores = d.nodes.map((n) => ({
    id: n.id,
    value: rounded(state.scores.get(n.id)),
    ...(require("./ports").output(d, n)
      ? { output: require("./ports").sample(state.scores.get(n.id), n) }
      : {}),
    source: require("./ai-role").is(d,n) ? "ai" :
      (state.timers.has(n.id)
        ? {
            path: "Timer",
            value: rounded(state.scores.get(n.id)),
            level: state.timers.get(n.id).level,
          }
        : notes.get(n.id)) ||
      (state.inputs.get(n.id).length ||
      state.controls.has(n.id) ||
      require("./trigger").is(d, n)
        ? "computed"
        : "manual"),
  }));
  return { notes, state, scores };
}
const revision = (d) => hash(JSON.stringify(d));
function viewFor(p, path) {
  return p.app.workspace
    .getLeavesOfType("logic-schematic")
    .map((l) => l.view)
    .filter((v) => v.file?.path === path && v.d);
}
function fileFor(vault, path) {
  const file = vault.getFiles().find((f) => isGraph(f) && f.path === path);
  if (!file) throw Error("Graph not found. Use list_graphs for an exact path.");
  return file;
}
function checkWrite(p) {
  if (p.settings.mcpMode !== "edit" || !p.mcp?.running)
    throw Error("Editing disabled in Logic Schematic settings");
}
async function manageGraph(p, name, a, file, rev) {
  const { vault, fileManager } = p.app;
  const path = a.path,
    rename = name === "rename_graph";
  if (a.revision !== rev) throw conflict(rev);
  let newPath;
  if (rename) {
    const stem = graphName(a.newName);
    if (
      !stem ||
      stem !== stem.trim() ||
      /^[.]|[. ]$|[<>:"\/\\|?*\x00-\x1f]|^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(
        stem,
      )
    )
      throw Error(
        "Invalid newName. Supply a plain filename without folders or trailing dots.",
      );
    newPath =
      path.slice(0, path.lastIndexOf("/") + 1) + stem + "." + file.extension;
    if (
      newPath.toLowerCase() === path.toLowerCase() ||
      vault.getAbstractFileByPath(newPath) ||
      (await vault.adapter.exists(newPath))
    )
      throw Error(
        "newName already exists or is unchanged. Choose another name.",
      );
  }
  const references = [];
  for (const other of vault
    .getFiles()
    .filter((f) => isGraph(f) && f !== file)) {
    const graphs = viewFor(p, other.path).map((v) => v.d);
    try {
      graphs.push(JSON.parse(await vault.cachedRead(other)));
    } catch {
      throw Error(
        "Cannot verify graph references in " +
          other.path +
          ". Repair this file first.",
      );
    }
    if (graphs.some((g) => g.nodes?.some((n) => n.graphInput?.path === path)))
      references.push(other.path);
  }
  const open = viewFor(p, path).length > 0;
  const details = {
    path,
    revision: rev,
    ...(rename ? { newPath } : { trash: ".trash" }),
    references,
    open,
  };
  if (a.preview !== false)
    return {
      ...details,
      saved: false,
      confirmation:
        "Close the graph and resolve dependent graph inputs first. After approval set preview=false and confirm to the current path immediately before this operation. After rename use newPath.",
    };
  if (a.confirm !== path)
    throw Error(
      "Confirmation required: set confirm to the current path immediately before this operation. After rename use newPath.",
    );
  if (references.length)
    throw Error(
      "Dependent graph inputs: " +
        references.join(", ") +
        ". Repoint them before continuing.",
    );
  if (file.path !== path || vault.getAbstractFileByPath(path) !== file)
    throw Error("Graph not found. Refresh list_graphs.");
  const current = revision(JSON.parse(await vault.read(file)));
  if (current !== rev) throw conflict(current);
  if (viewFor(p, path).length)
    throw Error(
      "Graph is open. Save and close it before renaming or deleting.",
    );
  checkWrite(p);
  if (rename) await fileManager.renameFile(file, newPath);
  else await vault.trash(file, false);
  return { ...details, saved: true };
}
async function dispatch(p, name, raw, base) {
  if (!Object.hasOwn(tools, name) || p.settings.mcpMode === "off")
    throw Error("MCP disabled or unknown tool");
  const [, schema, write] = tools[name],
    a = schema.parse(raw);
  if (
    write &&
    !a.preview &&
    !(
      ["rename_graph", "delete_graph"].includes(name) && a.preview === undefined
    )
  )
    checkWrite(p);
  const { vault, workspace } = p.app;
  if (name === "list_graphs") {
    const active = workspace.getActiveFile();
    return {
      mode: p.settings.mcpMode,
      active: isGraph(active) ? active.path : null,
      graphs: vault
        .getFiles()
        .filter((f) => isGraph(f))
        .map((f) => ({ path: f.path, modified: f.stat.mtime })),
    };
  }
  const creating = name === "create_graph";
  let file,
    d,
    path,
    views = [];
  if (creating) {
    if (/^\.|\.$|^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(a.name))
      throw Error("Invalid graph name");
    d = {
      version: 2,
      dir: "TB",
      defaultGate: "OR",
      defaultJunctor: "AND",
      nodes: [],
      edges: [],
    };
    path = graphName(a.name) + "." + extension;
  } else {
    file = fileFor(vault, a.path);
    path = file.path;
    views = viewFor(p, path);
    d = views[0]?.d || JSON.parse(await vault.read(file));
  }
  if (name === "open_graph") {
    if (a.nodeId && !d.nodes.some((n) => n.id === a.nodeId))
      throw Error(
        "Node " +
          a.nodeId +
          " field nodeId: unknown. Use an ID from read_graph.",
      );
    const leaf = views[0]?.leaf || workspace.getLeaf("tab");
    if (!views.length) await leaf.openFile(file);
    await workspace.revealLeaf(leaf);
    if (a.nodeId) leaf.view.focusNode(a.nodeId);
    return { path, selected: a.nodeId || null };
  }
  const rev = revision(d);
  if (name === "read_graph") {
    const { scores } = inspect(p, d, path);
    const mode = a.mode ?? (a.summary ? "summary" : "full");
    const result = { path, revision: rev };
    if (mode === "scores")
      return {
        ...result,
        scores: scores.map(({ id, value, output, source }) => ({
          source:
            typeof source === "string" ? source : source.path || "external",
          id,
          value,
          ...(output ? { output } : {}),
        })),
      };
    const options = {
      direction: d.dir || "TB",
      entityOperator: d.defaultGate || (d.version >= 2 ? "AND" : "OR"),
      defaultJunctor: d.defaultJunctor || "AND",
      showConfidence: !!d.display?.confidence,
    };
    if (mode === "summary") {
      const nodes = d.nodes.map((n, i) => {
        const { value, source } = scores[i];

        return {
          id: n.id,
          title: n.title,
          kind: n.kind,
          ...(n.junctor ? { junctor: true } : {}),
          gate: n.gate,
          confidence: value,
          source: typeof source === "string" ? source : source.path,
        };
      });
      return {
        ...result,
        graph: {
          ...options,
          nodes,
          edges: d.edges.map(([from, to, m]) => [
            from,
            to,
            ...(m?.back || m?.weight !== undefined
              ? [{ weight: m.weight, back: m.back }]
              : []),
          ]),
        },
      };
    }
    return {
      ...result,
      graph: canonical(d, scores, options),
      classes: base(d.types),
      scores,
    };
  }
  if (name === "rename_graph" || name === "delete_graph")
    return manageGraph(p, name, a, file, rev);
  if (name === "simulate_graph") {
    const { notes, state } = inspect(p, d, path);
    for (const { id, confidence } of a.overrides) {
      if (!state.scores.has(id))
        throw Error(
          "Node " +
            id +
            " field id: unknown. Use an ID from read_graph or addNodes.",
        );
      notes.set(id, { value: confidence });
    }
    const result = evaluate(d, notes);
    return {
      path,
      revision: rev,
      saved: false,
      scores: d.nodes.map(({ id }) => ({
        id,
        before: rounded(state.scores.get(id)),
        after: rounded(result.scores.get(id)),
      })),
    };
  }
  if (!creating && a.revision !== rev) throw conflict(rev);
  const next = structuredClone(d);
  next.types = base(next.types);
  const explicit = applyBatch(next, a);
  if (creating) {
    evaluate(next);
    const folder = await destination(p.app, p.settings);
    path = vault.getAvailablePath(folder + graphName(a.name), extension);
  }
  const { scores } = inspect(p, next, path);
  for (const s of scores)
    if (explicit.has(s.id) && s.source !== "manual") {
      const node = next.nodes.find((n) => n.id === s.id);
      const reason = isSystem(next.types[node.kind])
        ? "a signal port"
        : typeof s.source === "object"
          ? "a linked note"
          : "incoming edges";
      throw Error(
        "Node " +
          s.id +
          " field confidence is controlled by " +
          reason +
          ". Omit confidence and change the source, or use simulate_graph.",
      );
    }
  const summary = {
    path,
    revision: revision(next),
    nodes: next.nodes.length,
    edges: next.edges.length,
    scores,
    backEdges: next.edges.filter((e) => e[2]?.back).map((e) => e.slice(0, 2)),
  };
  if (a.preview)
    return {
      ...summary,
      saved: false,
      graph: canonical(next, scores, {
        direction: next.dir || "TB",
        entityOperator: next.defaultGate || (next.version >= 2 ? "AND" : "OR"),
        showConfidence: !!next.display?.confidence,
      }),
    };
  checkWrite(p);
  const content = JSON.stringify(next, null, 2);
  if (creating) await vault.create(path, content);
  else {
    const checkViews = () => {
      checkWrite(p);
      if (
        file.path !== path ||
        viewFor(p, path).some(
          (v) =>
            revision(v.d) !== rev ||
            v.cancelPie ||
            v.contentEl.querySelector("textarea:focus,input:focus"),
        )
      )
        throw Error("Graph is being edited. Read graph again.");
    };
    checkViews();
    if (views.length > 1)
      throw Error(
        "Graph is open in multiple tabs. Close duplicate tabs before editing.",
      );
    if (views.length) {
      const v = views[0];
      const disk = await vault.read(file);
      checkViews();
      if (revision(JSON.parse(disk)) !== rev || v.file !== file)
        throw Error("Graph has unsaved changes. Retry after saving.");
      v.commit((x) => {
        for (const k of Object.keys(x)) delete x[k];
        Object.assign(x, next);
      }, true);
      await v.save();
    } else
      await vault.process(file, (old) => {
        checkViews();
        const current = revision(JSON.parse(old));
        if (current !== rev || viewFor(p, path).length) throw conflict(current);
        return content;
      });
  }
  if (
    revision(JSON.parse(await vault.read(fileFor(vault, path)))) !==
    summary.revision
  )
    throw Error("File changed during save. Read it again before retrying.");
  return { ...summary, saved: true };
}
module.exports = { dispatch, applyBatch };
