"use strict";
/**
 * MCP Client：每個 Agent 用自己的身分（caller）連到它能用的 MCP Server，只能呼叫自己有權限的工具。
 * 連線建立一次就重複使用；同一條連線可以同時送很多個呼叫（JSON-RPC 用 id 對應）。
 * 工具回 isError 或連線失敗都丟出 McpToolError，交給呼叫的 Agent 原本的失敗處理。
 */
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { InMemoryTransport } = require("@modelcontextprotocol/sdk/inMemory.js");
const { SERVERS, VERSION } = require("./servers.js");

class McpToolError extends Error {
  constructor(server, tool, message) {
    super("MCP " + server + "/" + tool + "：" + message);
    this.name = "McpToolError";
    this.server = server;
    this.tool = tool;
  }
}

const connections = new Map();
const calls = []; // 最近的呼叫紀錄（測試與稽核用）：{ server, caller, tool }

function connect(server, caller) {
  const key = server + "|" + caller;
  if (!connections.has(key)) {
    const make = SERVERS[server];
    if (!make) throw new McpToolError(server, "-", "沒有這個 MCP Server");
    const ready = (async function () {
      const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
      await make(caller).connect(serverSide);
      const client = new Client({ name: "agent-" + caller, version: VERSION });
      await client.connect(clientSide);
      return client;
    })();
    ready.catch(function () {
      connections.delete(key); // 連不上就不要留著，下次重連
    });
    connections.set(key, ready);
  }
  return connections.get(key);
}

async function call(server, caller, tool, args) {
  let out;
  try {
    const client = await connect(server, caller);
    out = await client.callTool({ name: tool, arguments: args || {} });
  } catch (err) {
    throw new McpToolError(server, tool, (err && err.message) || String(err));
  }
  calls.push({ server: server, caller: caller, tool: tool });
  if (calls.length > 500) calls.splice(0, calls.length - 500);
  if (out.isError) throw new McpToolError(server, tool, ((out.content || [])[0] || {}).text || "工具失敗");
  return out.structuredContent ? out.structuredContent.result : null;
}

/** 給某個 Agent 用的工具箱：tools.call(name, args)。 */
function toolbox(server, caller) {
  return {
    server: server,
    caller: caller,
    call: function (name, args) {
      return call(server, caller, name, args);
    },
  };
}

async function listTools(server, caller) {
  const client = await connect(server, caller);
  return (await client.listTools()).tools;
}

module.exports = { McpToolError, call, calls, listTools, toolbox };
