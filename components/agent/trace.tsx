"use client";
// 代理人做了什麼：每一步的名稱、結果，以及被程式退回重做的紀錄。三個參賽模組共用同一份。
import { Check, Loader2, RotateCcw } from "lucide-react";
import { Button, cn } from "tpass-ui";
import type { AgentStats, StepStatus } from "@/lib/agent/core";
import type { Step } from "./use-agent";

const ICON: Record<StepStatus, React.ReactNode> = {
  running: <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />,
  done: <Check className="h-4 w-4 text-tone-green-text" aria-hidden />,
  rejected: <RotateCcw className="h-4 w-4 text-tone-orange-text" aria-hidden />,
};
const STATUS_TEXT: Record<StepStatus, string> = { running: "進行中", done: "完成", rejected: "被程式退回，重做" };

export function AgentTrace({
  steps,
  running,
  stats,
  error,
  onStop,
}: {
  steps: Step[];
  running: boolean;
  stats: AgentStats | null;
  error: string | null;
  onStop: () => void;
}) {
  if (!running && steps.length === 0 && !error) return null;
  return (
    <div className="rounded-xl border-2 border-foreground/30 bg-secondary p-3" aria-live="polite">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-extrabold">代理人做了什麼</p>
        {running && (
          <Button type="button" size="sm" onClick={onStop}>
            停止
          </Button>
        )}
      </div>
      <ol className="mt-2 space-y-1.5">
        {steps.map((s) => (
          <li key={s.id} className="flex items-start gap-2 text-sm">
            <span className="mt-0.5 shrink-0">{ICON[s.status]}</span>
            <span className="min-w-0 break-words">
              <b>{s.label}</b>
              <span className="sr-only">（{STATUS_TEXT[s.status]}）</span>
              {s.detail && <span className={cn("ml-1.5", s.status === "rejected" && "text-tone-orange-text")}>{s.detail}</span>}
            </span>
          </li>
        ))}
      </ol>
      {stats && (
        <p className="mt-2 text-xs text-muted-foreground tabular-nums">
          {(stats.ms / 1000).toFixed(1)} 秒・呼叫模型 {stats.calls} 次・程式退回 {stats.rejections} 次・約 US${stats.costUsd.toFixed(4)}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm font-bold text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
