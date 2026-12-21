const domains = [
  "通用",
  "基于效果的计划",
  "冲突解决",
  "前提树",
  "基于证据的分析",
  "数据输入",
  "数据输出",
  "AI",
];
// The first nine indices are part of the original file format.
const catalog = [
  [0, "条件", "Condition", "4887c7"],
  [1, "行动", "Action", "d7aa33"],
  [0, "结果", "Result", "168b86"],
  [1, "目标", "Goal", "35bb51"],
  [0, "障碍", "Obstacle", "d15b59"],
  [1, "中间效果", "Intermediate Effect", "84ce81"],
  [1, "前提条件", "Precondition", "9292ed"],
  [1, "不希望的效果", "Undesirable Effect", "e57b77"],
  [1, "希望的效果", "Desirable Effect", "62b86a"],
  [0, "实体", "Entity", "779aca"],
  [0, "注释", "Note", "dfbc61"],
  [2, "共同目标", "Common Objective", "3bb977"],
  [2, "需求", "Need", "80cda9"],
  [2, "诉求", "Want", "779ce1"],
  [2, "冲突", "Conflict", "e16a65"],
  [2, "解决方案", "Solution", "dbb44c"],
  [3, "最终目标", "Objective", "39b976"],
  [3, "克服障碍", "Overcome", "e18767"],
  [3, "里程碑", "Milestone", "8598dc"],
  [4, "命题", "Proposition", "728fd7"],
  [4, "指标", "Indicator", "42b5a7"],
  [4, "事件", "Event", "d9aa43"],
  [4, "知识", "Knowledge", "a78bdf"],
  [5, "Dataview 输入", "Dataview Input", "008e98"],
  [5, "图输入", "Graph Input", "2480b3"],
  [6, "输出端", "Signal Output", "d67f20"],
  [5, "定时器", "Timer", "ae64db"],
  [5, "触发器", "Trigger", "db6843"],
  [7, "AI 角色", "AI Role", "7961d5"],
].map(([group, name, en, color]) => ({
  domain: domains[group],
  name,
  en,
  color: "#" + color,
}));
const systemNames = new Set([
  "AI Role",
  "Dataview Input",
  "Graph Input",
  "Timer",
  "Trigger",
  "Signal Output",
]);
function isSystem(type) {
  return systemNames.has(type?.builtin);
}
function templateDomains(types) {
  const names = new Set(types.filter((t) => !isSystem(t)).map((t) => t.domain));
  return [...new Set([...domains.slice(0, 5), ...names])].filter((name) =>
    names.has(name),
  );
}
function base(types) {
  if (!types)
    return catalog.map(({ en, ...t }, i) =>
      i < 9 ? t : { ...t, builtin: en },
    );
  const result = types.slice();
  for (const { en, ...t } of catalog.slice(9))
    if (
      !types.some(
        (c) =>
          c.builtin === en ||
          (!systemNames.has(en) &&
            !c.builtin &&
            c.domain === t.domain &&
            c.name === t.name),
      )
    )
      result.push({ ...t, builtin: en });
  return result;
}
function builtin(t, i) {
  return i < 9 ? catalog[i] : catalog.find((c) => c.en === t.builtin);
}
module.exports = { isSystem, templateDomains, base, domains, catalog, builtin };
