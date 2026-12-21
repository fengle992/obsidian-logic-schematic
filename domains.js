const domains = [
  "基础逻辑",
  "成果规划",
  "冲突分析",
  "依赖分析",
  "证据推理",
  "数据输入",
  "数据输出",
  "AI",
];
// The first nine indices are part of the original file format.
const catalog = [
  [0, "条件", "Condition", "4878bb"],
  [1, "行动", "Action", "297aa9"],
  [0, "结果", "Result", "128579"],
  [1, "目标", "Goal", "087e71"],
  [0, "障碍", "Obstacle", "d05b50"],
  [1, "中间效果", "Intermediate Effect", "4f8c86"],
  [1, "前提条件", "Precondition", "6375b8"],
  [1, "不希望的效果", "Undesirable Effect", "c65462"],
  [1, "希望的效果", "Desirable Effect", "349668"],
  [0, "实体", "Entity", "5f7495"],
  [0, "注释", "Note", "b88831"],
  [2, "共同目标", "Common Objective", "8662ad"],
  [2, "需求", "Need", "497ca4"],
  [2, "诉求", "Want", "b77c35"],
  [2, "冲突", "Conflict", "c05266"],
  [2, "解决方案", "Solution", "198678"],
  [3, "最终目标", "Objective", "336cb0"],
  [3, "克服障碍", "Overcome", "d17b39"],
  [3, "里程碑", "Milestone", "128685"],
  [4, "命题", "Proposition", "7554ac"],
  [4, "指标", "Indicator", "137f92"],
  [4, "事件", "Event", "b47730"],
  [4, "知识", "Knowledge", "5669aa"],
  [5, "Dataview 输入", "Dataview Input", "008e98"],
  [5, "图输入", "Graph Input", "2480b3"],
  [6, "输出端", "Signal Output", "d67f20"],
  [5, "定时器", "Timer", "ae64db"],
  [5, "触发器", "Trigger", "db6843"],
  [7, "AI 智能体", "AI Role", "7961d5"],
  [0, "假设", "Assumption", "7166b3"],
  [1, "验收标准", "Success criterion", "287e72"],
  [2, "权衡", "Trade-off", "a36087"],
  [3, "资源", "Resource", "427aa5"],
  [3, "阻塞项", "Blocker", "c55c44"],
  [4, "来源笔记", "Source note", "217d92"],
  [4, "反证", "Counterevidence", "b84d68"],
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
const previousDomains = ["通用","基于效果的计划","冲突解决","前提树","基于证据的分析"];
function base(types) {
  if (!types)
    return catalog.map(({ en, ...t }, i) =>
      i < 9 ? t : { ...t, builtin: en },
    );
  const result = types.map((c, i) => {
    if (c.builtin === "AI Role" && ["AI 角色", "AI Role"].includes(c.name))
      return { ...c, name: "AI 智能体" };
    const group = previousDomains.indexOf(c.domain);
    const original = builtin(c, i);
    if (group >= 0 && original && original.domain === domains[group])
      return { ...c, domain: original.domain };
    return c;
  });
  for (const { en, ...t } of catalog.slice(9))
    if (
      !result.some(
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
