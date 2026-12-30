const { getLanguage } = require("./i18n");
const type = "AI Role";
const is = (d, n) => d.types?.[n?.kind]?.builtin === type;
const t = (zh, en) => (getLanguage() === "en" ? en : zh);
function roles() {
  return [
    [
      t("主持人", "Facilitator"),
      t(
        "梳理任务、目标、约束和待核实的问题，给出可供讨论的初步判断。",
        "Frame the task, goals, constraints and unknowns. Give a preliminary assessment.",
      ),
    ],
    [
      t("分析师", "Analyst"),
      t(
        "从证据出发，区分事实与假设，解释判断依据。",
        "Assess evidence. Separate facts from assumptions and explain your reasoning.",
      ),
    ],
    [
      t("风险审查员", "Risk reviewer"),
      t(
        "寻找反例、风险与遗漏，提出验证方法。",
        "Find counterexamples, risks and omissions. Suggest checks.",
      ),
    ],
    [
      t("执行顾问", "Planner"),
      t(
        "评估可行性、资源与实施顺序，给出具体行动。",
        "Assess feasibility, resources and sequence. Propose concrete actions.",
      ),
    ],
    [
      t("决策人", "Decision maker"),
      t(
        "综合各方意见，列出分歧，给出结论、理由和下一步。",
        "Synthesize all opinions. Explain disagreements, the decision and the next step.",
      ),
    ],
    [t("自定义智能体", "Custom agent"), ""],
  ];
}
function context(n, entries) {
  return {
    role: n.ai?.role || n.title,
    instructions: n.ai?.instruction || "",
    task: n.ai?.task || "",
    title: n.title,
    inputs: entries.map(([a, value, weight]) => ({
      title: a.title,
      value,
      weight,
      ...(a.ai?.result && value != null
        ? { role: a.ai.role, answer: a.ai.result.text }
        : {}),
    })),
  };
}
function signature(ctx) {
  return require("crypto")
    .createHash("sha256")
    .update(JSON.stringify(ctx))
    .digest("hex");
}
function value(n, entries) {
  const r = n.ai?.result;
  if (
    !r ||
    !Number.isFinite(r.confidence) ||
    r.confidence < 0 ||
    r.confidence > 1 ||
    entries.some(([, v]) => v == null)
  )
    return null;
  return signature(context(n, entries)) === r.signature ? r.confidence : null;
}
function plan(d, id, all) {
  const index = new Map(d.nodes.map((n) => [n.id, n])),
    seen = new Set(),
    batch = [];
  function walk(key) {
    if (seen.has(key)) return;
    seen.add(key);
    if (all)
      for (const [a, b, m] of d.edges) if (b === key && !m?.back) walk(a);
    if (is(d, index.get(key))) batch.push(key);
  }
  walk(id);
  return batch;
}
function parseAnswer(raw) {
  let r;
  try {
    r = JSON.parse(
      raw
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, ""),
    );
  } catch {}
  if (
    !r ||
    typeof r.text !== "string" ||
    !r.text.trim() ||
    r.text.length > 12000 ||
    !Number.isFinite(r.confidence) ||
    r.confidence < 0 ||
    r.confidence > 1
  )
    throw Error(
      t(
        "模型需要返回 text 和 0 到 1 的 confidence。",
        "Expected text and confidence between 0 and 1.",
      ),
    );
  return { text: r.text.trim(), confidence: r.confidence };
}
async function run(d, ids, refs, ask, progress = () => {}) {
  const { evaluate } = require("./logic"),
    work = structuredClone(d);
  const index = new Map(work.nodes.map((n) => [n.id, n])),
    pending = new Set(ids);
  for (const id of pending) delete index.get(id).ai.result;
  while (pending.size) {
    const { scores, inputs } = evaluate(work, refs);
    const ready = [...pending].filter((id) =>
      inputs.get(id).every(([a]) => scores.get(a) != null),
    );
    if (!ready.length)
      throw Error(
        t(
          "有输入尚无结果，请先运行上游智能体或检查信号。",
          "An input is unavailable. Run upstream agents or check signals first.",
        ),
      );
    await Promise.all(
      ready.slice(0, 3).map(async (id) => {
        const n = index.get(id),
          ctx = context(
            n,
            inputs.get(id).map(([a, w]) => [index.get(a), scores.get(a), w]),
          );
        if (!ctx.task.trim() && !ctx.inputs.length)
          throw Error(
            t(
              "请先填写任务或连接上游节点。",
              "Enter a task or connect an input.",
            ),
          );
        progress(n);
        let tokens;
        const result = parseAnswer(
          await ask(ctx, (count) => {
            tokens = count;
          }),
        );
        if (tokens != null) result.tokens = tokens;
        n.ai.result = {
          ...result,
          signature: signature(ctx),
          time: new Date().toISOString(),
        };
        pending.delete(id);
        progress(n, result);
      }),
    );
  }
  return ids.map((id) => [id, index.get(id).ai.result]);
}
module.exports = { type, is, t, roles, context, value, plan, parseAnswer, run };
