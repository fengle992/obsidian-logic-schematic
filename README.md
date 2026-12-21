# Logic Schematic

在 Obsidian 中连接笔记、绘制因果图，改变前提并观察结论的置信度。

[官网与交互演示](https://logicschematic.com/) · [下载最新版本](https://github.com/fengle992/obsidian-logic-schematic/releases/latest) · [反馈问题](https://github.com/fengle992/obsidian-logic-schematic/issues)

Map causal relationships, use note properties and task completion as inputs, and simulate confidence across connected diagrams. Desktop only. No account or payment required.

## 安装与升级

1. 在 Releases 的 Assets 中下载 Logic Schematic.zip。请勿选择 GitHub 自动生成的 Source code 压缩包。
2. 解压后将整个 logic-schematic 文件夹放进目标笔记库的 .obsidian/plugins/ 目录。确认文件路径为 .obsidian/plugins/logic-schematic/manifest.json。
3. 重新加载 Obsidian，在设置的第三方插件列表中启用 Logic Schematic。
4. 打开命令面板，执行「Logic Schematic: 新建逻辑图」。在领域面板双击节点类型，创建第一张图。

升级前请备份笔记库，停用插件后覆盖同名运行文件，保留原有 data.json 和逻辑图。需要 Obsidian 1.5.0 或以上版本。

## 从 ob-logic 迁移

This is the official continuation of [Logic Schematic](https://github.com/fengle992/logic-schematic) by the same author, fengle992. The former community entry (ob-logic) was archived to migrate to the logic-schematic ID. Only this entry is maintained for new installations.

请先备份笔记库并停用旧版。完全退出 Obsidian 后，将旧插件目录 ob-logic 中的 data.json 复制到新目录 logic-schematic，再启用新版。不要同时启用两个版本。逻辑图和笔记无需转换。请重新复制 MCP 配置并检查快捷键。

Disable the old ob-logic plugin before enabling logic-schematic. Back up the vault, quit Obsidian and copy data.json from the old plugin directory to the new one. Keep your graph files. Refresh MCP settings and check your hotkeys.

## 功能

- 使用五种领域模板、自动布局和增量布局组织节点。
- 在节点标题中使用 [[笔记名]]，从笔记属性 CL 或置信度读取数值。
- 使用 AND、OR 等运算符推演条件变化。支持中英文界面。
- 可选的桌面端 MCP 接口支持查询、模拟和编辑。默认关闭，详见 [MCP 使用说明](MCP.md)。

- 在笔记中嵌入逻辑图，例如 ![[逻辑图.shclogic]]。桌面端可导出 PDF、PNG 和 JPG。
- [信号端口](SIGNALS.md)支持 Dataview 输入、图输入、触发器、定时器和输出端。使用 Dataview 查询需要另行安装并启用 Dataview。
- WebSocket 发送默认关闭。启用后，插件向你指定的设备发送通道、置信度、状态、阈值和时间。导出文件会写入你选择的位置。

## English

Logic Schematic is a visual reasoning plugin for Obsidian. Connect notes, map dependencies, and explore how changes affect a conclusion.

Download Logic Schematic.zip under [Release assets](https://github.com/fengle992/obsidian-logic-schematic/releases/latest). Extract the logic-schematic folder into your vault’s .obsidian/plugins/ directory, reload Obsidian and enable Logic Schematic in Community plugins. Keep data.json when upgrading. The optional desktop MCP integration is off by default.

Optional WebSocket output sends signal values and timestamps to an endpoint you configure. Desktop export writes PDF, PNG or JPG to a location you choose.

## 发布说明

本仓库提供完整源码、安装包、文档和问题反馈。第三方组件的许可说明见安装包中的 THIRD-PARTY-NOTICES.txt。

免费安装和使用，未经许可禁止再分发。Free to install and use. Redistribution requires permission. [License](LICENSE)

## Build and review

Use Node.js 22 or later and run `npm ci`, `npm test`, then `npm run build`. The desktop plugin and optional local MCP server share one entry point. Copy main.js, manifest.json and styles.css from dist/logic-schematic into the plugin folder. After upgrading from 0.12, copy the new MCP configuration from settings.

## Data access

The plugin reads vault notes and indexes locally. Dataview is optional for advanced queries. WebSocket output is off by default. Enabling it sends channel, confidence, state, threshold and timestamp to your configured device. Export writes only to the selected destination. Optional local MCP uses a named pipe or Unix socket and a per-session credential under ~/.logic-schematic-mcp outside the vault. Trusted clients can read graph data and optionally edit graphs. Clients may send that data to their AI provider. See [MCP](MCP.md) and [Signals](SIGNALS.md).

MCP 默认关闭。开启后会在用户主目录的 .logic-schematic-mcp 文件夹保存本机会话凭据。升级后请从设置重新复制 MCP 配置。

Optional Streamable HTTP MCP is disabled by default and listens only on 127.0.0.1. It requires a bearer token, shares the Stdio permission setting, and uses Obsidian secret storage when available. For remote access, use SSH forwarding or a trusted HTTPS proxy with explicit Host and Origin allowlists. See [MCP setup](MCP.md).

AI roles are optional. Running a role sends the role instructions, task and connected inputs to the OpenAI-compatible endpoint you configure. Review inputs before running. Your provider may charge for usage.

AI 角色为可选功能。运行时会将角色指令、任务和相连的输入发送至你配置的兼容接口。请先检查输入内容，服务商可能按用量收费。
