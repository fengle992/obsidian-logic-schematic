const { PluginSettingTab, Setting, TFolder, Notice } = require("obsidian");
const { tr } = require("./i18n");
const defaults = {
  mcpMode: "off",
  mcpHttpEnabled: false,
  mcpHttpPort: 18765,
  allowedHosts: [],
  allowedOrigins: [],
  showNodeOperators: true,
  titleLinks: true,
  pieMode: "symbol",
  background: "dots",
  backgroundColor: "white",
  language: "zh",
  location: "root",
  folder: "Logic Schematic",
};
function clean(value) {
  const path = value.trim().replace(/\\/g, "/").replace(/\/+$/, "");
  if (
    !path ||
    path
      .split("/")
      .some(
        (s) =>
          !s ||
          s.trim() !== s ||
          s.startsWith(".") ||
          s.endsWith(".") ||
          /[<>:"|?*\x00-\x1f]/.test(s) ||
          /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(s),
      )
  )
    throw Error(tr("请输入有效的库内相对路径"));
  return path;
}
function check(vault, folder) {
  let path = "";
  for (const name of clean(folder).split("/")) {
    path = path ? path + "/" + name : name;
    const item = vault.getAbstractFileByPath(path);
    if (item && !(item instanceof TFolder))
      throw Error(tr("路径被文件占用") + " · " + path);
  }
  return path;
}
async function destination(app, settings) {
  const { vault, workspace } = app;
  if (settings.location === "root") return "";
  if (settings.location === "active") {
    const parent = workspace.getActiveFile()?.parent;
    return !parent || parent.isRoot() ? "" : parent.path + "/";
  }
  const folder = check(vault, settings.folder);
  let path = "";
  for (const part of folder.split("/")) {
    path = path ? path + "/" + part : part;
    if (!vault.getAbstractFileByPath(path)) {
      try {
        await vault.createFolder(path);
      } catch (e) {
        if (!(vault.getAbstractFileByPath(path) instanceof TFolder)) throw e;
      }
    }
  }
  return folder + "/";
}
class SettingsTab extends PluginSettingTab {
  constructor(plugin) {
    super(plugin.app, plugin);
    this.plugin = plugin;
  }
  display() {
    const p = this.plugin,
      c = this.containerEl;
    c.empty();
    c.addClass("obl-settings");
    c.createEl("h2", { text: "Logic Schematic" });
    if (p.mcp) {
      new Setting(c)
        .setName(tr("AI 访问权限（MCP）"))
        .setDesc(
          tr(
            "仅连接本机。开启后，已配置的 AI 客户端可以访问本库所有逻辑图。编辑权限允许修改节点和连线。",
          ),
        )
        .addDropdown((d) =>
          d
            .addOptions({
              off: tr("关闭"),
              read: tr("只读与模拟推演"),
              edit: tr("查询、推演和编辑"),
            })
            .setValue(p.settings.mcpMode)
            .onChange(async (mcpMode) => {
              await p.updateSettings({ mcpMode });
              this.display();
            }),
        );
      new Setting(c)
        .setName(tr("通用 MCP 配置") + " (Stdio)")
        .setDesc(p.mcpError || tr("需要 Node.js 18+，使用时请保持本库打开。"))
        .addButton((b) =>
          b.setButtonText(tr("复制配置")).onClick(async () => {
            await navigator.clipboard.writeText(
              JSON.stringify(p.mcp.config(), null, 2),
            );
            new Notice(tr("已复制 MCP 配置"));
          }),
        );
      require("./mcp-http-settings")(this, c, p);
    }
    require("./ai-ui").settings(p,c);
    new Setting(c)
      .setName(tr("标题引用笔记"))
      .setDesc(
        tr(
          "在节点标题输入 [[ 搜索笔记。置信度按标题中的引用顺序读取，均无有效值时再读取独立引用。",
        ),
      )
      .addToggle((t) =>
        t
          .setValue(p.settings.titleLinks)
          .onChange((titleLinks) => p.updateSettings({ titleLinks })),
      );
    new Setting(c)
      .setName(tr("显示节点内运算符"))
      .setDesc(
        tr(
          "在有多个输入的节点内显示 AND、OR 等标签。关闭后不影响计算或独立运算符节点。",
        ),
      )
      .addToggle((t) =>
        t
          .setValue(p.settings.showNodeOperators)
          .onChange((showNodeOperators) =>
            p.updateSettings({ showNodeOperators }),
          ),
      );
    new Setting(c)
      .setName(tr("界面语言"))
      .setDesc("简体中文 / English")
      .addDropdown((d) =>
        d
          .addOptions({ zh: "简体中文", en: "English" })
          .setValue(p.settings.language)
          .onChange(async (v) => {
            await p.updateSettings({ language: v });
            this.display();
          }),
      );
    new Setting(c)
      .setName(tr("置信度饼图"))
      .setDesc(tr("通过画布顶部的置信度按钮显示或隐藏。"))
      .addDropdown((d) =>
        d
          .addOptions({
            shade: tr("仅填色"),
            number: tr("数字 0–100"),
            symbol: tr("符号 F / T"),
          })
          .setValue(p.settings.pieMode)
          .onChange((v) => p.updateSettings({ pieMode: v })),
      );
    new Setting(c).setName(tr("画布背景")).addDropdown((d) =>
      d
        .addOptions({ dots: tr("点阵"), grid: tr("方格"), blank: tr("空白") })
        .setValue(p.settings.background)
        .onChange((v) => p.updateSettings({ background: v })),
    );
    new Setting(c).setName(tr("背景颜色")).addDropdown((d) =>
      d
        .addOptions({ white: tr("白色"), black: tr("黑色") })
        .setValue(p.settings.backgroundColor)
        .onChange((v) => p.updateSettings({ backgroundColor: v })),
    );
    new Setting(c)
      .setName(tr("新建文件位置"))
      .setDesc(
        tr(
          "新建逻辑图和导入副本都使用此位置。没有打开文件时，当前文件选项使用库根目录。",
        ),
      )
      .addDropdown((d) =>
        d
          .addOptions({
            root: tr("库根目录"),
            active: tr("当前文件所在文件夹"),
            custom: tr("指定文件夹"),
          })
          .setValue(p.settings.location)
          .onChange(async (v) => {
            await p.updateSettings({ location: v });
            this.display();
          }),
      );
    if (p.settings.location === "custom") {
      const folders = c.createEl("datalist", { attr: { id: "obl-folders" } });
      for (const folder of this.app.vault
        .getAllFolders()
        .sort((a, b) => a.path.localeCompare(b.path)))
        if (!folder.isRoot())
          folders.createEl("option", { value: folder.path });
      const setting = new Setting(c)
        .setName(tr("文件夹路径"))
        .setDesc(tr("使用库内相对路径。首次保存时自动创建缺少的文件夹。"));
      const feedback = c.createDiv({ attr: { "aria-live": "polite" } });
      setting.addText((t) => {
        t.setValue(p.settings.folder);
        t.inputEl.setAttribute("list", "obl-folders");
        t.inputEl.placeholder = "Projects/Logic";
        const change = async (value) => {
          try {
            const folder = check(this.app.vault, value);
            feedback.setText("");
            const saved = await p.updateSettings({ folder });
            if (saved && t.getValue() === value) {
              feedback.style.color = "var(--text-muted)";
              feedback.setText(tr("已保存") + " · " + folder + "/");
            }
          } catch (e) {
            feedback.style.color = "var(--text-error)";
            feedback.setText(e.message);
          }
        };
        t.onChange((value) => {
          try {
            check(this.app.vault, value);
            feedback.setText("");
          } catch (e) {
            feedback.style.color = "var(--text-error)";
            feedback.setText(e.message);
          }
        });
        t.inputEl.addEventListener("change", () => change(t.getValue()));
        t.inputEl.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            t.inputEl.blur();
          }
        });
      });
    }
    c.createEl("p", {
      cls: "setting-item-description",
      text: tr("更改立即生效，不会移动已有文件。"),
    });
  }
}
module.exports = { defaults, SettingsTab, destination, clean };
