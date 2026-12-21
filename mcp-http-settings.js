const { Setting, Notice } = require("obsidian");
const { getLanguage } = require("./i18n");
const { validPort } = require("./mcp-http");
module.exports = function httpSettings(tab, c, p) {
  const t = (zh, en) => (getLanguage() === "en" ? en : zh);
  const web = p.mcp.web;
  const apply = async (patch) => {
    await p.updateSettings(patch);
    tab.display();
  };
  const copy = async (value) => {
    try {
      await navigator.clipboard.writeText(value);
      new Notice(t("已复制，请勿分享令牌", "Copied. Keep your token private."));
    } catch {
      new Notice(t("复制失败", "Copy failed"));
    }
  };
  new Setting(c)
    .setName("Streamable HTTP MCP")
    .setDesc(
      t(
        "仅监听本机 127.0.0.1，与 Stdio 共用上方权限。关闭 AI 访问后两个服务都会停止。",
        "Localhost only. Shares the permissions above with Stdio. Turning off AI access stops both services.",
      ),
    )
    .addToggle((b) =>
      b
        .setValue(p.settings.mcpHttpEnabled)
        .onChange((mcpHttpEnabled) => apply({ mcpHttpEnabled })),
    );
  if (!p.settings.mcpHttpEnabled) return;
  let field;
  new Setting(c)
    .setName(t("HTTP 端口", "HTTP port"))
    .setDesc("1024–65535")
    .addText((x) => {
      field = x;
      x.inputEl.type = "number";
      x.inputEl.min = "1024";
      x.inputEl.max = "65535";
      x.inputEl.style.width = "92px";
      x.setValue(String(p.settings.mcpHttpPort));
    })
    .addButton((b) =>
      b.setButtonText(t("应用", "Apply")).onClick(() => {
        const port = Number(field.getValue());
        if (!validPort(port))
          return new Notice(
            t(
              "请输入 1024 至 65535 的整数",
              "Enter an integer from 1024 to 65535",
            ),
          );
        return apply({ mcpHttpPort: port });
      }),
    );
  const advanced = c.createEl("details");
  advanced.createEl("summary", {
    text: t("HTTPS 反向代理与来源白名单", "HTTPS proxy and origin allowlists"),
  });
  let hosts, origins;
  new Setting(advanced)
    .setName(t("允许的 Host", "Allowed hosts"))
    .setDesc(
      t(
        "填反代域名，非标准端口须保留。每行一项，留空只允许本机。",
        "Exact proxy hosts, including nonstandard ports. One per line. Blank allows local only.",
      ),
    )
    .addTextArea((x) => {
      hosts = x;
      x.setPlaceholder("mcp.example.com").setValue(
        p.settings.allowedHosts.join("\n"),
      );
    });
  new Setting(advanced)
    .setName(t("允许的 Origin", "Allowed origins"))
    .setDesc(
      t(
        "仅用于可信浏览器客户端，填写完整 HTTPS 来源。无 Origin 的服务端客户端可留空。",
        "Trusted browser clients only. Enter exact HTTPS origins. Leave blank for server clients without Origin.",
      ),
    )
    .addTextArea((x) => {
      origins = x;
      x.setPlaceholder("https://agent.example.com").setValue(
        p.settings.allowedOrigins.join("\n"),
      );
    });
  new Setting(advanced)
    .setDesc(
      t(
        "需自行配置 HTTPS 反代。不会开启公网监听，禁止通配符。",
        "Configure a separate HTTPS proxy. No public listener or wildcards.",
      ),
    )
    .addButton((b) =>
      b.setButtonText(t("保存白名单", "Save allowlists")).onClick(async () => {
        try {
          await apply(
            require("./mcp-access").parseAccess({
              allowedHosts: hosts.getValue(),
              allowedOrigins: origins.getValue(),
            }),
          );
        } catch (e) {
          new Notice(e.message);
        }
      }),
    );
  const info = new Setting(c)
    .setName(
      web.running
        ? t("HTTP 服务运行中", "HTTP server running")
        : t("HTTP 服务未运行", "HTTP server stopped"),
    )
    .setDesc(
      web.error === "EADDRINUSE"
        ? t("端口已占用，请更换端口。", "Port in use. Choose a different port.")
        : web.error ||
            (web.running
              ? web.url()
              : t("请先开启上方 AI 访问权限。", "Enable AI access above.")),
    );
  if (!web.running) return;
  info.addButton((b) =>
    b.setButtonText(t("复制地址", "Copy URL")).onClick(() => copy(web.url())),
  );
  const config = () => web.config().mcpServers["logic-schematic-http"];
  new Setting(c)
    .setName(t("HTTP 连接配置", "HTTP connection"))
    .setDesc(
      t(
        "配置含 Bearer 令牌，只粘贴到可信客户端的连接设置。",
        "Includes a bearer token. Paste only into a trusted client’s connection settings.",
      ),
    )
    .addButton((b) =>
      b
        .setButtonText(t("复制配置", "Copy config"))
        .onClick(() => copy(JSON.stringify(web.config(), null, 2))),
    )
    .addButton((b) =>
      b
        .setButtonText(t("复制令牌", "Copy token"))
        .onClick(() => copy(config().headers.Authorization.slice(7))),
    );
  new Setting(c)
    .setName(t("访问令牌", "Access token"))
    .setDesc(
      (web.persistent
        ? t("使用 Obsidian 密钥存储。", "Stored in Obsidian secret storage.")
        : t(
            "当前版本重启后需重新复制令牌。",
            "Copy a new token after restarting.",
          )) +
        t(
          " 更换后旧令牌立即失效。",
          " Rotation invalidates the old token immediately.",
        ),
    )
    .addButton((b) =>
      b.setButtonText(t("更换令牌", "Rotate token")).onClick(() => {
        try {
          web.rotate();
          new Notice(
            t(
              "令牌已更换，请更新客户端配置",
              "Token rotated. Update your client configuration.",
            ),
          );
        } catch (e) {
          new Notice(e.message);
        }
      }),
    );
};
