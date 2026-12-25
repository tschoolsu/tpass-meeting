"use client";
// 會後代理人的介面：貼逐字稿 → 對照原文檢查 → 改完按存檔才寫進會議紀錄。
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { Button, Label, Textarea } from "tpass-ui";
import { noteAction } from "@/lib/actions";
import { minutesToNote, type Minutes } from "@/lib/agent/minutes-agent";
import { AgentTrace } from "./trace";
import { useAgent } from "./use-agent";

export function MinutesAssistant({ meetingId, hasNotes }: { meetingId: number; hasNotes: boolean }) {
  const agent = useAgent<Minutes>("/api/agent/minutes");
  const [text, setText] = useState("");
  const [saved, setSaved] = useState(false);

  return (
    <section className="space-y-3 rounded-xl border-2 border-foreground bg-tone-violet-bg p-4">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setSaved(false);
          void agent.start({ meetingId, text });
        }}
      >
        <Label htmlFor="minutes-source">貼上逐字稿，AI 整理成決議與待辦</Label>
        <Textarea
          id="minutes-source"
          rows={4}
          maxLength={60000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={hasNotes ? "可以留空，只整理下面已有的紀錄。" : "貼上錄音轉文字的內容…"}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="primary" disabled={agent.running || (!hasNotes && text.trim().length < 10)}>
            <Sparkles className="h-4 w-4" />
            {agent.running ? "整理中…" : "整理會議紀錄"}
          </Button>
          <p className="text-xs font-medium text-muted-foreground">名單上的姓名和所有信箱會先換成代號，再傳給 AI。表決結果只看投票紀錄。</p>
        </div>
      </form>
      <AgentTrace steps={agent.steps} running={agent.running} stats={agent.stats} error={agent.error} onStop={agent.stop} />
      {agent.result && (
        <MinutesReview
          meetingId={meetingId}
          minutes={agent.result}
          onDone={() => {
            agent.reset();
            setText("");
            setSaved(true);
          }}
        />
      )}
      {saved && <p role="status" className="text-sm font-bold text-tone-green-text">已存進會議紀錄。</p>}
    </section>
  );
}

function MinutesReview({ meetingId, minutes, onDone }: { meetingId: number; minutes: Minutes; onDone: () => void }) {
  const router = useRouter();
  const [body, setBody] = useState(() => minutesToNote(minutes));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const evidence = [
    ...minutes.decisions.map((d) => ({ label: d.text, quote: d.quote })),
    ...minutes.actions.map((a) => ({ label: a.task, quote: a.quote })),
  ];

  async function save() {
    setBusy(true);
    setError(null);
    const res = await noteAction(meetingId, body).catch(() => ({ error: "連線失敗，請重新整理後確認紀錄，再試一次。" }));
    setBusy(false);
    if (res.error) return setError(res.error);
    onDone();
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <Label htmlFor="minutes-draft">草稿：改好再存檔</Label>
      <Textarea id="minutes-draft" rows={14} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} />
      {evidence.length > 0 && (
        <details className="rounded-xl border-2 border-foreground bg-card p-3 text-sm">
          <summary className="cursor-pointer font-bold">每一項依據哪句話？（{evidence.length}）</summary>
          <ul className="mt-2 space-y-2">
            {evidence.map((e, i) => (
              <li key={i}>
                <b>{e.label}</b>
                <span className="block text-muted-foreground">「{e.quote}」</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {error && <p role="alert" className="text-sm font-bold text-destructive">{error}</p>}
      <Button type="button" variant="primary" onClick={save} disabled={busy || !body.trim()}>
        {busy ? "存檔中…" : "存進會議紀錄"}
      </Button>
    </div>
  );
}
