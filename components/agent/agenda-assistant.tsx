"use client";
// 會前代理人的介面：貼訊息 → 勾選、修改草稿 → 按下加入才寫進議程。
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { Button, Input, Label, Select, Textarea } from "tpass-ui";
import type { AgendaDraft, AgendaDraftItem, MotionDraft } from "@/lib/agent/agenda-agent";
import { applyAgendaDraftAction } from "@/lib/agent/actions";
import { THRESHOLD_LABEL } from "@/lib/threshold";
import { AgentTrace } from "./trace";
import { useAgent } from "./use-agent";

export function AgendaAssistant({ meetingId }: { meetingId: number }) {
  const agent = useAgent<AgendaDraft>("/api/agent/agenda");
  const [text, setText] = useState("");
  const [added, setAdded] = useState(0);

  return (
    <section className="space-y-3 rounded-xl border-2 border-foreground bg-tone-violet-bg p-4">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setAdded(0);
          void agent.start({ meetingId, text });
        }}
      >
        <Label htmlFor="agenda-source">把群組訊息或想法貼進來，AI 幫你排議程</Label>
        <Textarea
          id="agenda-source"
          rows={4}
          maxLength={20000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="例：迎新要辦一天還是兩天？場地費好像要 3000，上次說要問的麥克風也還沒處理…"
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="primary" disabled={agent.running || text.trim().length < 10}>
            <Sparkles className="h-4 w-4" />
            {agent.running ? "整理中…" : "整理成議程"}
          </Button>
          <p className="text-xs font-medium text-muted-foreground">名單上的姓名和所有信箱會先換成代號，再傳給 AI。</p>
        </div>
      </form>
      <AgentTrace steps={agent.steps} running={agent.running} stats={agent.stats} error={agent.error} onStop={agent.stop} />
      {agent.result && (
        <DraftReview
          meetingId={meetingId}
          draft={agent.result}
          onDone={(n) => {
            agent.reset();
            setText("");
            setAdded(n);
          }}
        />
      )}
      {added > 0 && (
        <p role="status" className="text-sm font-bold text-tone-green-text">
          已加入 {added} 項議程，可以在下面繼續調整。
        </p>
      )}
    </section>
  );
}

type Row = AgendaDraftItem & { keep: boolean };

function DraftReview({ meetingId, draft, onDone }: { meetingId: number; draft: AgendaDraft; onDone: (n: number) => void }) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>(() => draft.items.map((i) => ({ ...i, keep: true })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kept = rows.filter((r) => r.keep);

  const patch = (i: number, p: Partial<Row>) => setRows((rs) => rs.map((r, n) => (n === i ? { ...r, ...p } : r)));
  const patchMotion = (i: number, j: number, p: Partial<MotionDraft>) =>
    patch(i, { motions: rows[i].motions.map((m, n) => (n === j ? { ...m, ...p } : m)) });

  async function apply() {
    setBusy(true);
    setError(null);
    const res = await applyAgendaDraftAction(
      meetingId,
      kept.map(({ title, description, motions }) => ({ title, description, motions })),
    ).catch(() => ({ error: "連線失敗，請重新整理後確認議程，再試一次。" }));
    setBusy(false);
    if (res.error) return setError(res.error);
    onDone(kept.length);
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <p className="text-sm font-extrabold">草稿：取消不要的，改好再加入</p>
      {rows.map((r, i) => (
        <div key={i} className="space-y-2 rounded-xl border-2 border-foreground bg-card p-3">
          <div className="flex items-center gap-3">
            <input
              type="checkbox"
              className="h-5 w-5 shrink-0"
              checked={r.keep}
              onChange={(e) => patch(i, { keep: e.target.checked })}
              aria-label={`加入「${r.title}」`}
            />
            <Input value={r.title} maxLength={200} onChange={(e) => patch(i, { title: e.target.value })} aria-label={`議程 ${i + 1} 標題`} />
          </div>
          <Textarea rows={2} value={r.description} onChange={(e) => patch(i, { description: e.target.value })} aria-label={`議程 ${i + 1} 說明`} />
          {r.motions.map((m, j) => (
            <div key={j} className="grid gap-2 sm:grid-cols-[1fr_9rem]">
              <Input value={m.title} maxLength={200} onChange={(e) => patchMotion(i, j, { title: e.target.value })} aria-label="表決案" />
              <Select value={m.threshold} onChange={(e) => patchMotion(i, j, { threshold: e.target.value })} aria-label="表決門檻">
                {Object.entries(THRESHOLD_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </div>
          ))}
          <details className="text-xs font-medium text-muted-foreground">
            <summary className="cursor-pointer font-bold">依據哪句話？</summary>
            <p className="mt-1">
              {r.from}：「{r.quote}」
            </p>
          </details>
        </div>
      ))}
      {error && <p role="alert" className="text-sm font-bold text-destructive">{error}</p>}
      <Button type="button" variant="primary" onClick={apply} disabled={busy || kept.length === 0}>
        {busy ? "加入中…" : `加入 ${kept.length} 項議程`}
      </Button>
    </div>
  );
}
