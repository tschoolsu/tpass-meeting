"use client";
// 讀代理人的 NDJSON 串流。三個參賽模組共用同一份。
import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentEvent, AgentStats, StepStatus } from "@/lib/agent/core";

export interface Step {
  id: string;
  label: string;
  status: StepStatus;
  detail?: string;
}

export interface AgentRun<R> {
  running: boolean;
  steps: Step[];
  result: R | null;
  stats: AgentStats | null;
  error: string | null;
}

const IDLE = { running: false, steps: [], result: null, stats: null, error: null };

function reduce<R>(s: AgentRun<R>, e: AgentEvent<R>): AgentRun<R> {
  if (e.type === "error") return { ...s, running: false, error: e.message };
  if (e.type === "result") return { ...s, running: false, result: e.result, stats: e.stats };
  const rest = s.steps.filter((x) => x.id !== e.id);
  // 「思考下一步」做完就收掉，只留下真的做過的事。
  if (e.id.startsWith("think-") && e.status === "done") return { ...s, steps: rest };
  const { id, label, status, detail } = e;
  const step = { id, label, status, detail };
  return { ...s, steps: s.steps.some((x) => x.id === id) ? s.steps.map((x) => (x.id === id ? step : x)) : [...s.steps, step] };
}

export function useAgent<R>(url: string) {
  const [state, setState] = useState<AgentRun<R>>(IDLE);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []);

  const start = useCallback(
    async (body: unknown) => {
      abort.current?.abort();
      const ctl = new AbortController();
      abort.current = ctl;
      setState({ ...IDLE, running: true });
      const apply = (e: AgentEvent<R>) => {
        if (!ctl.signal.aborted) setState((s) => reduce(s, e));
      };
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: ctl.signal,
        });
        if (!res.ok || !res.body) {
          const msg = (await res.json().catch(() => null)) as { error?: string } | null;
          return apply({ type: "error", message: msg?.error ?? "連線失敗，請重新整理後再試。" });
        }
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let buf = "";
        let ended = false;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          const lines = (buf + value).split("\n");
          buf = lines.pop() ?? "";
          for (const line of lines.filter(Boolean)) {
            const event = JSON.parse(line) as AgentEvent<R>;
            ended ||= event.type !== "step";
            apply(event);
          }
        }
        if (!ended) apply({ type: "error", message: "連線中斷，請再試一次。" });
      } catch {
        apply({ type: "error", message: "連線失敗，請檢查網路後再試。" });
      }
    },
    [url],
  );

  const reset = useCallback(() => {
    abort.current?.abort();
    setState(IDLE);
  }, []);

  return { ...state, start, stop: reset, reset };
}
