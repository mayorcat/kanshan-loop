import readline from "node:readline";
import fs from "node:fs";

const marker = process.env.MCP_MOCK_MARKER ?? "";
const tools = [
  { name: "read_scene", description: "Read mock scene", inputSchema: { type: "object", properties: {}, additionalProperties: false }, outputSchema: { type: "object", properties: { scene: { type: "string" } } }, annotations: { readOnlyHint: true } },
  { name: "write_scene", inputSchema: { type: "object", properties: { value: { type: "string" } }, required: ["value"] }, annotations: { readOnlyHint: false, destructiveHint: true } },
  { name: "unmarked_tool", inputSchema: { type: "object", properties: {} } },
  { name: "hang", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
  { name: "fail", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
  { name: "crash", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } }
];
let initialized = false;

function logMarker(text) {
  if (marker) fs.appendFileSync(marker, text + "\n");
}

function send(message) {
  process.stdout.write(JSON.stringify(message) + "\n");
}

function error(id, code, message) {
  send({ jsonrpc: "2.0", id, error: { code, message } });
}

const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.method === "initialize") {
    initialized = true;
    send({ jsonrpc: "2.0", id: msg.id, result: {
      protocolVersion: msg.params?.protocolVersion ?? "2025-11-25",
      capabilities: { tools: {} },
      serverInfo: { name: "t7-mock", version: "0.1.0" }
    }});
  } else if (msg.method === "notifications/initialized") {
    return;
  } else if (msg.method === "notifications/cancelled") {
    return;
  } else if (msg.method === "tools/list") {
    if (!initialized) return error(msg.id, -32601, "not initialized");
    send({ jsonrpc: "2.0", id: msg.id, result: { tools } });
  } else if (msg.method === "tools/call") {
    const name = msg.params?.name;
    logMarker(`call:${name}`);
    if (!tools.some((tool) => tool.name === name)) return error(msg.id, -32602, "unknown tool");
    if (name === "hang") return;
    if (name === "crash") process.exit(2);
    if (name === "fail") {
      return send({ jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: "mock failure" }], isError: true } });
    }
    const text = name === "read_scene" ? "safe <script>alert(1)</script>" : "written";
    send({ jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text }], isError: false } });
  } else {
    error(msg.id ?? null, -32601, "method not found");
  }
});
rl.on("close", () => process.exit(0));
process.on("exit", () => logMarker("exit"));
