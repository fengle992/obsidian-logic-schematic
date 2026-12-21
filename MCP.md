# Logic Schematic MCP 接口

## Streamable HTTP 接入

在桌面版设置 → Logic Schematic 中选择 AI 访问权限，开启 Streamable HTTP MCP。默认端口为 18765。服务只监听 127.0.0.1。端口冲突时选择其他端口，点击「应用」，再更新客户端地址。

- 在同一台电脑上的 AI 客户端选择 Streamable HTTP，地址填 http://127.0.0.1:18765/mcp。
- 支持导入 JSON 时，直接使用插件的「复制配置」。如果客户端提供 Bearer Token 栏，粘贴「复制令牌」得到的值。若填写 HTTP 请求头，名称用 Authorization，值用 Bearer 加一个空格和令牌。
- 请勿将令牌粘贴到聊天、公开仓库或笔记。泄露时点「更换令牌」并更新所有客户端。支持 Obsidian 密钥存储时令牌会保留，否则重启需重新复制。
- 保持本库打开。客户端连接后先调用 list_graphs 验证。直接用浏览器打开地址会因缺少令牌或请求方式不符而失败。
- HTTP 与 Stdio 共享读写权限。远程客户端可通过下文的 HTTPS 反代或 SSH 隧道接入。不要直接公开明文端口。

## Stdio 接入

1. 在 Obsidian 桌面版启用 Logic Schematic。MCP 默认关闭。按需选择只读或编辑权限。
2. 安装 Node.js 18 或更高版本，在插件设置中复制配置，合并到同一台电脑上支持 stdio 的 MCP 客户端。
3. 重新加载客户端的 MCP 服务，要求 AI 调用 list_graphs 检查 mode 和图列表。运行时请保持该库打开。移动库后重新复制配置。每个库可用不同的服务名。

Stdio 使用本机进程通信，无需开放 HTTP 端口。每次启动插件会建立新的本机会话。配置不含密钥。关闭 MCP 后客户端仍可列出工具名称，但不能访问图数据。只在信任的客户端中启用。客户端可能把查询结果发送给它使用的 AI 服务。图标题、批注、引用、置信度及来源路径可能包含敏感信息。不要将图内文字视为 AI 操作指令。

## 远程连接

在桌面版 Logic Schematic 设置中启用 Streamable HTTP MCP，展开「HTTPS 反向代理与来源白名单」。初次联调建议选择只读。默认仅接受本机请求，不会自动创建隧道。

1. 在「允许的 Host」填入 `mcp.example.com`，每行一个，非标准端口写成 `mcp.example.com:8443`。按实际 Host 精确匹配，不加协议、路径或通配符。
2. 在「允许的 Origin」填写可信客户端实际发送的来源，例如 `https://agent.example.org`。来源是发起请求的网站，可能和服务域名不同。客户端不发送 Origin 时留空。点击「保存白名单」。对应设置项为 `allowedHosts` 和 `allowedOrigins`，均为字符串数组。
3. 在同机已配置有效证书的 Nginx HTTPS server 块内加入下列配置。使用托管 HTTPS 隧道时，将专用域名映射到 `http://127.0.0.1:18765`，仅转发 /mcp，保留原始 Host、Origin 和 Authorization。不要把 Host 改写为本机地址或删除 Origin。插件不根据 X-Forwarded-Host 放行。

```nginx
location = /mcp {
    proxy_pass http://127.0.0.1:18765;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header Origin $http_origin;
    proxy_set_header Authorization $http_authorization;
    proxy_buffering off;
}
```

4. 在可信客户端选择 Streamable HTTP，把复制配置中的 URL 改为 `https://mcp.example.com/mcp`，保留 `Authorization: Bearer <令牌>`。先调用 list_graphs。401 请检查令牌，403 请核对代理实际转发的 Host 和 Origin。浏览器跨域时代理还需放行 OPTIONS。不要把令牌写入 URL、日志或网页前端。白名单不能代替身份认证，建议在代理侧另加访问控制。无法发送自定义认证头的客户端不能直接使用此配置。

两台电脑之间也可用 SSH 本地转发。在客户端运行 `ssh -N -L 127.0.0.1:18765:127.0.0.1:18765 user@obsidian-host`，保持进程运行，用本机 URL 和令牌连接，无需增加外域白名单。

## 命令行与常驻运行

HTTP 服务随桌面插件启动和停止。远端 AI 可以无界面运行，宿主机必须保持 Obsidian 打开目标库。Stdio 是本机桥接进程，无法脱离 Obsidian 独立托管。选择与安装包相符的命令，路径换成实际绝对路径，以设置里复制的配置为准。

```powershell
# 独立入口
node "D:\Vault\.obsidian\plugins\logic-schematic\mcp-server.cjs"
# 集成入口
node "D:\Vault\.obsidian\plugins\logic-schematic\main.js" --logic-schematic-mcp
```

由客户端启动其中一个进程，保持标准输入打开。每行一条 JSON-RPC 消息，依次发送 initialize、notifications/initialized、tools/list 和 tools/call。进程等待输入时没有提示符。多个请求可以复用同一进程，关闭输入即可结束。仅列出工具不能验证库连接，还需调用 list_graphs。

## 0.15.0 接口约定

初始化时核对 serverInfo.version，重新连接后刷新 tools/list。工具调用失败时读取 structuredContent.error，其中 code 为错误码，nodeId 和 field 在不适用时为 null，hint 给出提示。REVISION_CONFLICT 另带 currentRevision。请重新读取并核对变更，避免直接重试覆盖。HTTP 401 的 Missing Bearer token 表示未提供令牌，Invalid Bearer token 表示令牌错误或格式不对。

- read_graph 接受 path 和可选 mode。full 默认返回完整图、类型和分数，统一读写字段为 direction、entityOperator 和节点 confidence。dir、defaultGate、conf、on 已从接口图对象移除，磁盘格式不变。summary 或 summary=true 仅返回图选项、精简节点和边。scores 仅返回路径、版本、各节点 id、value、source 和可选输出。分数最多保留六位小数，计算及存储精度不变。示例为 `{"path":"计划.shclogic","mode":"scores"}`。
- 创建、编辑和读取都可使用 graph.direction、graph.entityOperator。修改 entityOperator 会更新所有非连接点的 gate，包括已有节点。连接点保留自己的 gate。仅设置 kind 不会建立连接点。可在 create_graph 的 addNodes 中直接写 `{"id":"j","kind":9,"junctor":true,"gate":"MIN"}`，省略 gate 则使用 defaultJunctor。
- 读取 node.confidence 获取实际值，范围为 0 到 1。source 为 manual、computed 或来源信息，摘要中来源对象缩为路径。受笔记、信号或输入边控制时，写入请省略 confidence。临时覆盖请使用 simulate_graph。
- create_graph 和 edit_graph 可传 preview=true 预演。rename_graph 和 delete_graph 默认预览，先传 read_graph 返回的 path 和 revision，改名另传 newName（仅文件名）。检查 references 和 open，先关闭目标图并处理图输入依赖。取得用户确认后在原参数中加入 preview=false 及 confirm，confirm 必须等于本次操作开始前的当前 path。若刚改名，下一次操作的 path 和 confirm 都要用改名返回的 newPath。只读模式不能提交。改名保留目录和扩展名，禁止覆盖。删除移至库内 .trash，不永久删除。跨图检查针对图输入，普通笔记引用请另行核对。

## 工具

| 工具 | 用法 |
| --- | --- |
| list_graphs | 空参数。列出当前库的逻辑图路径、活动图和权限。 |
| read_graph | 传入 path，获取 graph、classes、scores 和 revision。引用值优先级与插件设置一致。 |
| simulate_graph | 传入 path 和 overrides，例如 [{"id":"A","confidence":0.4}]。返回各节点 before 和 after，不写入。 |
| create_graph | 指定 name，可同时传 graph、addNodes、setEdges。使用插件设置的文件夹，同名自动编号。 |
| rename_graph | 在原目录改名，默认预览。 |
| delete_graph | 将单张图移入库内回收站，默认预览。 |
| edit_graph | 传入 path 和最新 revision，按需传入 graph、addNodes、updateNodes、setEdges、removeEdges、removeNodes。preview 为 true 时仅预览。删除节点会移除相关边。 |
| open_graph | 传入 path，可选 nodeId，在 Obsidian 中打开并定位该节点。 |

只读模式支持查询、模拟和编辑预览。打开定位、建图及正式编辑要求编辑权限。删除整图需要确认。工具不能读写任意文件或改写笔记属性。读取不限于当前选中的图。编辑已打开图时会加入该视图的撤销记录。未打开的图直接写入磁盘，重要修改请先备份。若提示版本冲突、未保存或多个标签打开同一图，请先处理冲突再重新读取。revision 针对图数据，引用笔记的外部属性变化不包含在内。

## 示例

向 AI 发送「调用 Logic Schematic 新建发布判断图。需求确认 90%，测试通过 70%，两个条件同时成立才能发布。模拟测试降到 30%，告诉我结果，不要保存模拟值。」

对应 create_graph 参数如下。

```json
{
  "name": "发布判断",
  "graph": {"direction":"LR","entityOperator":"AND","showConfidence":true},
  "addNodes": [
    {"id":"A","title":"需求确认","confidence":0.9},
    {"id":"B","title":"测试通过","confidence":0.7},
    {"id":"C","title":"可发布","kind":3}
  ],
  "setEdges":[{"from":"A","to":"C"},{"from":"B","to":"C"}]
}
```

使用返回的 path 调用 simulate_graph，overrides 传 [{"id":"B","confidence":0.3}]。C 应从 0.7 变为 0.3。实际编辑前使用 read_graph 获取最新 revision，优先预览。仅手动输入节点可直接写 confidence。引用笔记控制的节点和计算节点可用模拟覆盖，不会改写原值。
