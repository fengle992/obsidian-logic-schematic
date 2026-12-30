# Logic Schematic

在 Obsidian 中构建可执行的逻辑图，辅助决策。把笔记属性和任务进度作为输入，观察结论的置信度如何变化，也可以请 AI 智能体分析依据。

[官网与交互演示](https://logicschematic.com/) · [下载最新版本](https://github.com/fengle992/obsidian-logic-schematic/releases/latest) · [反馈问题](https://github.com/fengle992/obsidian-logic-schematic/issues)

Map causal relationships, use note properties and task completion as inputs, and simulate confidence across connected diagrams. Desktop only. No account or payment required.

## 0.18.0 快速上手

新建空图，在顶部点击「模板选择」→「项目交付」。把「文档齐全」从 60% 调到 90%，交付准备度会从 60% 变为 80%。已有内容的图会保留，模板将在新图中打开。

在标题中输入 [[ 或点击链条按钮插入笔记链接。先选中文字再选笔记，可以把选中的文字用作链接别名。旧节点单独保存的笔记仍可在「已有引用」中编辑或清空。

Start with **Templates → Project delivery** on a blank canvas. Raise Documentation from 60% to 90% and watch Readiness rise from 60% to 80%. Applying a template to a populated graph opens a new graph. Type [[ in a title or use the link button to choose a note. Select text first to use it as the link alias. Existing references remain editable.

## 安装

需要 Obsidian 桌面版 1.5.0 或以上版本。在[社区插件市场](https://community.obsidian.md/plugins/logic-schematic)安装并启用 Logic Schematic，或按照以下步骤手动安装。

1. 在 Releases 的 Assets 中下载 Logic Schematic.zip。请勿选择 GitHub 自动生成的 Source code 压缩包。
2. 解压后将整个 logic-schematic 文件夹放进目标笔记库的 .obsidian/plugins/ 目录。确认文件路径为 .obsidian/plugins/logic-schematic/manifest.json。
3. 重新加载 Obsidian，在设置的第三方插件列表中启用 Logic Schematic。
4. 打开命令面板，执行「Logic Schematic: 新建逻辑图」。在领域面板双击节点类型，创建第一张图。

右键点击文件夹，选择「新建 Logic Schematic 图」可在该文件夹中创建图。工具栏和命令面板使用设置中的默认目录。插件仅支持 `.shclogic`。目录选项和路径在当前库的本地存储中另存一份，供设置缺失时恢复。

## 功能

- 从基础逻辑、成果规划、冲突分析、依赖分析和证据推理五组模板中选择节点，使用自动布局或增量布局整理图表。
- 在节点标题中使用 [[笔记名]]，从笔记属性 CL 或置信度读取数值。
- 使用 AND、OR 等运算符推演条件变化。支持中英文界面。
- 可选的桌面端 MCP 接口支持查询、模拟和编辑。默认关闭，详见 [MCP 使用说明](MCP.md)。

- 在笔记中嵌入逻辑图，例如 ![[逻辑图.shclogic]]。桌面端可导出 PDF、PNG 和 JPG。
- [信号端口](SIGNALS.md)支持 Dataview 输入、图输入、触发器、定时器和输出端。使用 Dataview 查询需要另行安装并启用 Dataview。
- WebSocket 发送默认关闭。启用后，插件向你指定的设备发送通道、置信度、状态、阈值和时间。导出文件会写入你选择的位置。

## English

Right-click a folder and select **New Logic Schematic graph** to create a graph there. Toolbar and command palette actions use the configured folder. Only `.shclogic` files are supported. The destination mode and path are also stored locally per vault to recover missing settings.

Build executable logic graphs for decision support in Obsidian. Connect note properties and task progress, simulate confidence changes, and ask AI agents to assess the evidence.

Install and enable Logic Schematic from the [community directory](https://community.obsidian.md/plugins/logic-schematic). For manual installation, download Logic Schematic.zip under [Release assets](https://github.com/fengle992/obsidian-logic-schematic/releases/latest). Extract the logic-schematic folder into your vault’s .obsidian/plugins/ directory, reload Obsidian and enable Logic Schematic in Community plugins. The optional desktop MCP integration is off by default.

Optional WebSocket output sends signal values and timestamps to an endpoint you configure. Desktop export writes PDF, PNG or JPG to a location you choose.

## 发布说明

本仓库提供完整源码、安装包、文档和问题反馈。第三方组件的许可说明见安装包中的 THIRD-PARTY-NOTICES.txt。

免费安装和使用，未经许可禁止再分发。Free to install and use. Redistribution requires permission. [License](LICENSE)

## Build and review

Use Node.js 22 or later and run `npm ci`, `npm test`, then `npm run build`. The desktop plugin and optional local MCP server share one entry point. Copy main.js, manifest.json and styles.css from dist/logic-schematic into the plugin folder.

## Data access

The plugin reads vault notes and indexes locally. Dataview is optional for advanced queries. WebSocket output is off by default. Enabling it sends channel, confidence, state, threshold and timestamp to your configured device. Export writes only to the selected destination. Optional local MCP uses a named pipe or Unix socket and a per-session credential under ~/.logic-schematic-mcp outside the vault. Trusted clients can read graph data and optionally edit graphs. Clients may send that data to their AI provider. See [MCP](MCP.md) and [Signals](SIGNALS.md).

MCP 默认关闭。开启后会在用户主目录的 .logic-schematic-mcp 文件夹保存本机会话凭据。

Optional Streamable HTTP MCP is disabled by default and listens only on 127.0.0.1. It requires a bearer token, shares the Stdio permission setting, and uses Obsidian secret storage when available. For remote access, use SSH forwarding or a trusted HTTPS proxy with explicit Host and Origin allowlists. See [MCP setup](MCP.md).

AI Agents are optional. Running an agent sends the agent instructions, task and connected inputs to the OpenAI-compatible endpoint you configure. Review inputs before running. Your provider may charge for usage.

AI 智能体为可选功能。运行时会将智能体指令、任务和相连的输入发送至你配置的兼容接口。请先检查输入内容，服务商可能按用量收费。
