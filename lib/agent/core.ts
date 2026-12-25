// 代理人核心：OpenRouter client（移植自 golden4／spotter）＋工具迴圈＋NDJSON 串流。
// 三個參賽模組（T-AS、T-Meeting、T-Vote）放的是同一份檔案；要改就三邊一起改。
// 只在 server 端用。這裡不 import 任何東西，測試才能直接載入。

const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const CALL_TIMEOUT_MS = 45_000;

export const MODELS = {
  /** 規劃與呼叫工具。要吃圖片（收據照片）。 */
  agent: process.env.AGENT_MODEL || "anthropic/claude-haiku-5.5",
  /** 獨立複查，刻意用不同家的模型。 */
  reviewer: process.env.AGENT_REVIEWER_MODEL || "google/gemini-3.7-flash",
} as const;

export type ContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };

export type ChatMessage =
  | { role: "system" | "user"; content: string | ContentPart[] }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export type JsonSchema = Record<string, unknown>;

export interface ChatRequest {
  model: string;
  messages: ChatMessage[];
  max_tokens: number;
  tools?: { type: "function"; function: { name: string; description: string; parameters: JsonSchema } }[];
  tool_choice?: "auto";
  response_format?: { type: "json_schema"; json_schema: { name: string; strict: true; schema: JsonSchema } };
  signal?: AbortSignal;
}

export interface ChatResult {
  content: string | null;
  toolCalls: ToolCall[];
  cost: number;
}

export type ChatFn = (req: ChatRequest) => Promise<ChatResult>;

/** 訊息可以直接給使用者看的錯誤。其他例外一律顯示通用訊息。 */
export class AgentError extends Error {}
class RetryableError extends Error {}

async function callOnce({ signal, ...body }: ChatRequest, key: string): Promise<ChatResult> {
  const timeout = AbortSignal.timeout(CALL_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(ENDPOINT, {
      method: "POST",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        ...body,
        // 只走不拿資料去訓練的供應商；學生資料不能外流。
        provider: { data_collection: "deny", require_parameters: true },
        usage: { include: true },
      }),
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new RetryableError(`連線失敗：${(e as Error).message}`);
  }
  if (!res.ok) {
    const msg = `OpenRouter ${res.status}: ${(await res.text()).slice(0, 300)}`;
    if (res.status === 429 || res.status >= 500) throw new RetryableError(msg);
    throw new Error(msg);
  }
  const json = (await res.json()) as {
    choices?: { finish_reason?: string; message?: { content?: string | null; tool_calls?: ToolCall[] } }[];
    usage?: { cost?: number };
  };
  const choice = json.choices?.[0];
  if (!choice?.message) throw new RetryableError("回應沒有內容");
  if (choice.finish_reason === "length") throw new RetryableError("輸出超過 max_tokens 被截斷");
  return {
    content: choice.message.content ?? null,
    toolCalls: choice.message.tool_calls ?? [],
    cost: json.usage?.cost ?? 0,
  };
}

/** 呼叫一次模型；限流、伺服器錯、斷線最多試 3 次。 */
export const chat: ChatFn = async (req) => {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new AgentError("還沒設定 AI 金鑰（OPENROUTER_API_KEY），請聯絡管理員。");
  for (let i = 1; ; i++) {
    try {
      return await callOnce(req, key);
    } catch (e) {
      if (!(e instanceof RetryableError) || i >= 3 || req.signal?.aborted) throw e;
      await new Promise((r) => setTimeout(r, 600 * 2 ** (i - 1)));
    }
  }
};

export type StepStatus = "running" | "done" | "rejected";

export type AgentEvent<R> =
  | { type: "step"; id: string; label: string; status: StepStatus; detail?: string }
  | { type: "result"; result: R; stats: AgentStats }
  | { type: "error"; message: string };

export interface AgentStats {
  ms: number;
  calls: number;
  /** 被程式驗證退回、代理人自己重做的次數 */
  rejections: number;
  costUsd: number;
}

export type Emit<R> = (e: AgentEvent<R>) => void;

export interface ToolOutcome<R> {
  /** 回給模型看的內容 */
  content: unknown;
  /** 給使用者看的一行說明 */
  detail?: string;
  /** 沒通過程式驗證：模型會看到 content 並重做 */
  rejected?: boolean;
  /** 有值＝任務完成，迴圈結束 */
  finish?: R;
  /** 工具自己又呼叫模型時的費用（美元） */
  costUsd?: number;
}

export interface AgentTool<R> {
  name: string;
  description: string;
  parameters: JsonSchema;
  label: string;
  run(args: Record<string, unknown>): ToolOutcome<R> | Promise<ToolOutcome<R>>;
}

const MAX_STEPS = 10;

function parseArgs(raw: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(raw || "{}");
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * 代理人迴圈：模型決定下一個工具 → 程式執行並驗證 → 結果回給模型，直到某個工具回 finish。
 * 沒有任何工具會寫入資料庫；寫入一律由使用者按確認後走既有的 server action。
 */
export async function runAgent<R>(opts: {
  system: string;
  user: string | ContentPart[];
  tools: AgentTool<R>[];
  emit: Emit<R>;
  signal?: AbortSignal;
  chatFn?: ChatFn;
}): Promise<{ result: R; stats: AgentStats }> {
  const { tools, emit, signal } = opts;
  const chatFn = opts.chatFn ?? chat;
  const started = Date.now();
  const stats: AgentStats = { ms: 0, calls: 0, rejections: 0, costUsd: 0 };
  const messages: ChatMessage[] = [
    { role: "system", content: opts.system },
    { role: "user", content: opts.user },
  ];
  const toolDefs = tools.map(({ name, description, parameters }) => ({
    type: "function" as const,
    function: { name, description, parameters },
  }));

  async function runTool(call: ToolCall): Promise<ToolOutcome<R>> {
    const tool = tools.find((t) => t.name === call.function.name);
    if (!tool) return { content: { error: `沒有 ${call.function.name} 這個工具` }, rejected: true };
    const args = parseArgs(call.function.arguments);
    emit({ type: "step", id: call.id, label: tool.label, status: "running" });
    const out = args ? await tool.run(args) : { content: { error: "參數不是合法的 JSON 物件" }, rejected: true };
    emit({ type: "step", id: call.id, label: tool.label, status: out.rejected ? "rejected" : "done", detail: out.detail });
    return out;
  }

  for (let step = 0; step < MAX_STEPS; step++) {
    signal?.throwIfAborted();
    const thinking = `think-${step}`;
    emit({ type: "step", id: thinking, label: "思考下一步", status: "running" });
    const res = await chatFn({
      model: MODELS.agent,
      messages,
      tools: toolDefs,
      tool_choice: "auto", // 供應商不支援 "required"；沒用工具時下面會提醒它
      max_tokens: 4000,
      signal,
    });
    emit({ type: "step", id: thinking, label: "思考下一步", status: "done" });
    stats.calls++;
    stats.costUsd += res.cost;
    messages.push({ role: "assistant", content: res.content, ...(res.toolCalls.length ? { tool_calls: res.toolCalls } : {}) });
    if (res.toolCalls.length === 0) {
      messages.push({ role: "user", content: "請用工具完成任務，不要只用文字回答。" });
      continue;
    }
    for (const call of res.toolCalls) {
      const out = await runTool(call);
      if (out.rejected) stats.rejections++;
      if (out.costUsd !== undefined) {
        stats.calls++;
        stats.costUsd += out.costUsd;
      }
      if (out.finish !== undefined) {
        stats.ms = Date.now() - started;
        return { result: out.finish, stats };
      }
      messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(out.content) });
    }
  }
  throw new AgentError("代理人試了很多次還是沒有可靠的結果，請把內容寫得更具體再試一次。");
}

/** 把代理人過程以 NDJSON 逐行送到前端。前端中斷連線時 signal 會一起中止模型呼叫。 */
export function agentResponse<R>(
  request: Request,
  work: (emit: Emit<R>, signal: AbortSignal) => Promise<{ result: R; stats: AgentStats }>,
): Response {
  const encoder = new TextEncoder();
  const abort = new AbortController();
  request.signal.addEventListener("abort", () => abort.abort());
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit: Emit<R> = (e) => {
        if (!abort.signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify(e)}\n`));
      };
      try {
        const { result, stats } = await work(emit, abort.signal);
        emit({ type: "result", result, stats });
      } catch (e) {
        if (!abort.signal.aborted && !(e instanceof AgentError)) {
          // 只記錯誤本身，不記使用者輸入（投票傾向、個資都可能在裡面）。
          console.error("[agent] failed:", (e as Error).message);
        }
        emit({ type: "error", message: e instanceof AgentError ? e.message : "AI 服務暫時沒有回應，請稍後再試。" });
      }
      if (!abort.signal.aborted) controller.close();
    },
    cancel() {
      abort.abort();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
  });
}

/**
 * 讀 JSON body。要求 Content-Type 是 JSON：跨站表單送不出這個型別，順便擋 CSRF。
 * 逐塊累計大小，超過上限就停，不先整包讀進記憶體。
 */
export async function readJsonBody(request: Request, maxBytes: number): Promise<Record<string, unknown> | null> {
  if (!request.headers.get("content-type")?.startsWith("application/json") || !request.body) return null;
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > maxBytes) return null;
    text += decoder.decode(chunk, { stream: true });
  }
  return parseArgs(text + decoder.decode());
}

export const str = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
export const list = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => typeof x === "object" && x !== null) : [];
