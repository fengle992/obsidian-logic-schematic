const { getLanguage } = require("./i18n");
// Examples assume ordinary confidence inputs and unit edge weights unless stated.
const help = {
  AVG: [
    "平均值",
    "把输入相加，再除以输入个数。",
    "Average",
    "Add the inputs and divide by their count.",
    "(80% + 40%) ÷ 2 = 60%",
  ],
  AND: [
    "与",
    "所有条件都要满足，取最低的置信度。",
    "All conditions",
    "The weakest condition determines the result.",
    "80%, 40% → 40%",
  ],
  OR: [
    "或",
    "满足一个条件即可，取最高的置信度。",
    "Any condition",
    "The strongest condition determines the result.",
    "80%, 40% → 80%",
  ],
  MIN: [
    "最小值",
    "取所有输入中最小的数。",
    "Minimum",
    "Use the smallest input.",
    "80%, 40% → 40%",
  ],
  MAX: [
    "最大值",
    "取所有输入中最大的数。",
    "Maximum",
    "Use the largest input.",
    "80%, 40% → 80%",
  ],
  XOR: [
    "异或",
    "只允许一个条件成立。若两项都很强，结果就会降低。",
    "Exactly one",
    "A second strong condition reduces confidence that only one holds.",
    "90%, 80% → 20%",
  ],
  VOTE: [
    "加权投票",
    "权重越大，影响越大。负权重表示反对。",
    "Weighted vote",
    "Larger weights count more. Negative weights oppose the input.",
    "80% × 2, 20% × 1 → 60%",
  ],
  SUM: [
    "求和",
    "把所有输入相加，结果可以超过 100%。",
    "Sum",
    "Add all inputs. The result can exceed 100%.",
    "80% + 40% → 120%",
  ],
  PRODUCT: [
    "乘积",
    "把所有输入相乘。",
    "Product",
    "Multiply all inputs together.",
    "80% × 40% → 32%",
  ],
  PROB: [
    "至少一项发生的概率",
    "假设各事件互相独立，计算至少发生一项的概率。",
    "At least one event",
    "Find the chance that at least one independent event happens.",
    "80%, 40% → 88%",
  ],
  COMP: [
    "补数",
    "用 1 减去输入之和。单个输入时表示相反的可能性。",
    "Complement",
    "Subtract the sum from 1. For one input this gives the opposite probability.",
    "1 − 80% → 20%",
  ],
  RECIP: [
    "倒数",
    "用 1 除以输入之和。总和为零时没有结果。",
    "Reciprocal",
    "Divide 1 by the sum. A zero sum is undefined.",
    "1 ÷ 0.5 → 2",
  ],
  NEG: [
    "取负",
    "把输入相加，再将总和的正负号反转。",
    "Negate",
    "Reverse the sign of the sum.",
    "0.8 → −0.8",
  ],
  DIST: [
    "分配器",
    "先将输入相加，再把同一结果传给每个下游节点。",
    "Distributor",
    "Send the same sum to each downstream node.",
    "20% + 40% → 60%",
  ],
};
function explain(key) {
  if (!Object.hasOwn(help, key)) return key;
  const [cn, zh, en, desc, example] = help[key];
  const english = getLanguage() === "en";
  return (
    key +
    " · " +
    (english ? en : cn) +
    "\n" +
    (english ? desc : zh) +
    "\n" +
    (english ? "Example  " : "例如  ") +
    (english ? example : example.replace(", ", "、"))
  );
}
function describeSelection(select) {
  const hint = select.parentElement.createDiv({
    cls: "setting-item-description",
  });
  hint.style.whiteSpace = "pre-line";
  hint.style.lineHeight = "1.5";
  hint.style.marginBottom = "8px";
  for (const option of select.options)
    if (option.value) option.title = explain(option.value);
  const refresh = () => {
    hint.hidden = !select.value;
    hint.textContent = select.value
      ? explain(select.value).split("\n").slice(1).join("\n")
      : "";
  };
  select.addEventListener("change", refresh);
  refresh();
}
module.exports = { explain, describeSelection };
