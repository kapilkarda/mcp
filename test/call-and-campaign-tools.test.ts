/** Calls the real tools through an MCP client; only the HTTP adapter to QCall is replaced. */
import { test } from "node:test";
import assert from "node:assert";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createQcallMcpServer } from "../src/create-qcall-mcp-server.js";
import { initProcessApiClient } from "../src/services/qcall-api-client.js";

const ID = "3f0b8f0e-6c1d-4c53-9a55-0d8f5a1c2b3e";

async function callTool(name: string, args: Record<string, unknown>, apiBody: unknown): Promise<string> {
  const api = initProcessApiClient({ baseURL: "https://api.invalid", apiKey: "test-key" });
  (api as any).client.defaults.adapter = async (config: any) => ({ status: 200, statusText: "OK", headers: {}, config, data: apiBody });

  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = createQcallMcpServer();
  const client = new Client({ name: "test", version: "1.0.0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  try {
    const result = (await client.callTool({ name, arguments: args })) as { content: Array<{ text: string }>; isError?: boolean };
    assert(!result.isError, result.content[0].text);
    return result.content[0].text;
  } finally {
    await client.close();
  }
}

const summary = `${"Customer asked about pricing. ".repeat(13)}END`; // just under QCall's 400 cap

test("qcall_list_calls - default table shows outcome and the full summary", async () => {
  const data = [{ call_sid: "SCL_1", call_status: "completed", outcome: "Interested", call_summary: summary }];
  const text = await callTool("qcall_list_calls", {}, { success: true, data });
  assert(text.includes("| outcome | call_summary |"));
  assert(text.includes("| Interested |"));
  assert(text.includes(summary));
});

test("qcall_list_campaign_call_logs - shows campaign name, outcome and summary", async () => {
  const data = [{ callsid: "SCL_2", campaign_name: "Diwali Offer", outcome: "Callback", call_summary: summary }];
  const text = await callTool("qcall_list_campaign_call_logs", {}, { success: true, data });
  assert(text.includes("| Diwali Offer | Callback |"));
  assert(text.includes(summary));
});

test("qcall_list_campaign_call_logs - a 100-row page keeps every call and the paging footer", async () => {
  const data = Array.from({ length: 100 }, (_, i) => ({
    callsid: `SCL_${String(i).padStart(12, "0")}`,
    phone: "+919876543210",
    first_name: "Customer",
    campaign_name: "Diwali Offer",
    call_duration_in_sec: 120,
    call_sentiment: "positive",
    outcome: "Interested in the offer ".repeat(10),
    call_summary: summary,
    created_at: "2026-12-30T10:00:00.000Z"
  }));
  const text = await callTool("qcall_list_campaign_call_logs", { perpage: 100 }, { success: true, data, totalItems: 100, totalPages: 1 });
  assert(text.includes("SCL_000000000099"));
  assert(text.includes("100 total"));
});

test("qcall_create_campaign - reply includes the new campaign id", async () => {
  const text = await callTool(
    "qcall_create_campaign",
    { campaigns_name: "Diwali Offer", assistant_id: ID, segment_id: ID, dialer_id: ID },
    { success: true, message: "CAMPAIGN_CREATED", campaign_id: "new-campaign-id" }
  );
  assert(text.includes("id `new-campaign-id`"));
});
