const { instructions, tips, examples } = require("./mcp-workflow");
const { Server } = require("@modelcontextprotocol/sdk/server/index.js");
const {
  ListPromptsRequestSchema, GetPromptRequestSchema, McpError, ErrorCode,
  CallToolRequestSchema,
  ListToolsRequestSchema,
} = require("@modelcontextprotocol/sdk/types.js");
const { z } = require("zod");
const tools = require("./mcp-tools");
const catalog = Object.entries(tools).map(
  ([name, [description, schema, write]]) => ({
    name,
    description: tips[name] ? description + " " + tips[name] : description,
    inputSchema: z.toJSONSchema(schema, { target: "draft-7", io: "input" }),
    annotations: {
      readOnlyHint: !write,
      destructiveHint: ["edit_graph", "delete_graph", "rename_graph"].includes(
        name,
      ),
      openWorldHint: false,
    },
  }),
);
function failure(code, field, hint, nodeId = null, currentRevision) {
  const error = {
    code,
    nodeId,
    field,
    hint,
    ...(currentRevision ? { currentRevision } : {}),
  };
  return {
    isError: true,
    structuredContent: { error },
    content: [{ type: "text", text: hint }],
  };
}
function diagnostic(err) {
  const message = err.message || "MCP request failed";
  if (err.currentRevision)
    return failure(
      "REVISION_CONFLICT",
      "revision",
      message,
      null,
      err.currentRevision,
    );
  if (["ENOENT", "ECONNREFUSED", "EPIPE"].includes(err.code))
    return failure(
      "VAULT_OFFLINE",
      null,
      "Open the correct Obsidian vault and enable Logic Schematic MCP in settings.",
    );
  const node = /^Node (\S+) field (\w+)/.exec(message);
  if (node)
    return failure(
      "INVALID_NODE_" + node[2].toUpperCase(),
      node[2],
      message,
      node[1],
    );
  const rules = [
    [/^Editing disabled|^MCP disabled/, "ACCESS_DENIED", "mcpMode"],
    [/^Graph not found/, "GRAPH_NOT_FOUND", "path"],
    [/^Confirmation required/, "CONFIRMATION_REQUIRED", "confirm"],
    [/^Dependent graph inputs/, "GRAPH_REFERENCED", "path"],
    [
      /^Graph is open|^Graph is being edited|^Graph has unsaved/,
      "GRAPH_BUSY",
      "path",
    ],
    [/newName/, "INVALID_NAME", "newName"],
    [/^Invalid graph name/, "INVALID_NAME", "name"],
    [/^Edge /, "INVALID_EDGE", "removeEdges"],
  ];
  const [, code, field] = rules.find(([pattern]) => pattern.test(message)) || [
    null,
    "TOOL_ERROR",
    null,
  ];
  return failure(code, field, message);
}
module.exports = function makeServer(request, version) {
  const server = new Server(
    { name: "logic-schematic", title: "Logic Schematic", version },
    { instructions, capabilities: { tools: {}, prompts: {} } },
  );
  const prompts = [
    { name: "analyze-graph", description: "Analyze the active graph and simulate bottlenecks without saving." },
    { name: "analyze-graph-zh", description: "分析当前图的瓶颈并模拟改善，不修改原图。" }
  ];
  server.setRequestHandler(ListPromptsRequestSchema, async () => ({ prompts }));
  server.setRequestHandler(GetPromptRequestSchema, async ({ params }) => {
    if (!prompts.some(p => p.name === params.name))
      throw new McpError(ErrorCode.InvalidParams, "Unknown prompt");
    const example = examples[params.name.endsWith("-zh") ? "zh" : "en"];
    return { messages: [{ role: "user", content: { type: "text", text: example } }] };
  });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: catalog,
  }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const { name, arguments: args = {} } = params;
    if (!Object.hasOwn(tools, name))
      return failure(
        "UNKNOWN_TOOL",
        "name",
        "Unknown tool. Refresh tools/list.",
      );
    const parsed = tools[name][1].safeParse(args);
    if (!parsed.success) {
      const issue = parsed.error.issues[0],
        [group, index] = issue.path;
      const id = ["addNodes", "updateNodes", "overrides"].includes(group)
        ? args[group]?.[index]?.id
        : null;
      const field = issue.keys?.[0] || issue.path.at(-1) || null;
      return failure(
        "INVALID_ARGUMENT",
        field,
        (typeof id === "string" ? "Node " + id + " " : "") +
          (issue.path.join(".") || "arguments") +
          ": " +
          issue.message,
        typeof id === "string" ? id : null,
      );
    }
    try {
      const result = await request(name, parsed.data);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              result,
              null,
              name === "read_graph" ? 2 : undefined,
            ),
          },
        ],
        structuredContent: result,
      };
    } catch (err) {
      return diagnostic(err);
    }
  });
  return server;
};
