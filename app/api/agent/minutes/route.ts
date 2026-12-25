// 會後代理人。只產生草稿；存檔走既有的 noteAction。
import { badRequest, openAgentRequest } from "@/lib/agent/access";
import { agentResponse, runAgent, str } from "@/lib/agent/core";
import { MINUTES_SYSTEM, minutesTools, type Minutes, type MotionRecord } from "@/lib/agent/minutes-agent";
import type { MeetingDetail } from "@/lib/meetings";
import { motionOutcome } from "@/lib/threshold";
import { formatTaipei, toDatetimeLocal } from "@/lib/time";

export const maxDuration = 120;

function closedMotions({ agenda, participants }: MeetingDetail): MotionRecord[] {
  const present = participants.filter((p) => p.checked_in).length;
  return agenda
    .flatMap((a) => a.motions)
    .filter((m) => m.status === "closed")
    .flatMap((m) => {
      const o = motionOutcome(m, { present });
      return o ? [{ id: m.id, title: m.title, outcome: o.result, agree: m.agree, against: m.against }] : [];
    });
}

export async function POST(request: Request) {
  const access = await openAgentRequest(request);
  if (access instanceof Response) return access;
  const { body, detail, masker } = access;
  const notes = detail.notes.map((n) => `${n.author_name}：${n.body}`).join("\n");
  const raw = [str(body.text, 60_000), notes].filter(Boolean).join("\n\n");
  if (raw.length < 10) return badRequest("還沒有內容可以整理，請貼上逐字稿，或先寫幾則紀錄。");

  const source = masker.mask(raw);
  const start = new Date(detail.meeting.starts_at);
  return agentResponse<Minutes>(request, async (emit, signal) => {
    const { result, stats } = await runAgent<Minutes>({
      system: MINUTES_SYSTEM,
      user: `會議：${masker.mask(detail.meeting.title)}（${formatTaipei(start)}，${new Intl.DateTimeFormat("zh-TW", { weekday: "long", timeZone: "Asia/Taipei" }).format(start)}）\n\n<紀錄>\n${source}\n</紀錄>`,
      tools: minutesTools({
        source,
        agenda: detail.agenda.map((a) => masker.mask(a.title)),
        motions: closedMotions(detail).map((m) => ({ ...m, title: masker.mask(m.title) })),
        meetingDate: toDatetimeLocal(start).slice(0, 10),
      }),
      emit: (e) => emit(masker.unmask(e)),
      signal,
    });
    return { result: masker.unmask(result), stats };
  });
}
