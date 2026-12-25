"use server";
// 使用者確認後，把議程草稿寫進資料庫。內容來自前端，所以全部重新檢查。
import { revalidatePath } from "next/cache";
import { addAgendaItem, addMotion, VALID_THRESHOLDS } from "@/lib/agenda";
import type { FormState } from "@/lib/actions";
import { isAdmin, requireManager } from "@/lib/auth";
import { getMeeting } from "@/lib/meetings";
import { notifyMeetingChanged } from "@/lib/stream";
import type { AgendaDraftItem } from "./agenda-agent";
import { list, str } from "./core";

const MAX_ITEMS = 12;

export async function applyAgendaDraftAction(
  meetingId: number,
  input: Pick<AgendaDraftItem, "title" | "description" | "motions">[],
): Promise<FormState> {
  const session = await requireManager();
  const meeting = Number.isInteger(meetingId) ? await getMeeting(meetingId) : null;
  if (!meeting || (!isAdmin(session) && meeting.owner_sub !== session.sub)) return { error: "你沒有權限編輯這份會議" };

  const items = list(input).map((i) => ({
    title: str(i.title, 200),
    description: str(i.description, 2000),
    motions: list(i.motions).map((m) => ({
      title: str(m.title, 200),
      description: str(m.description, 1000),
      threshold: str(m.threshold, 20),
    })),
  }));
  if (items.length === 0 || items.length > MAX_ITEMS) return { error: `一次要加入 1 到 ${MAX_ITEMS} 項議程` };
  if (items.some((i) => !i.title || i.motions.some((m) => !m.title))) return { error: "議程與表決案的標題不能空白" };
  if (items.some((i) => i.motions.some((m) => !VALID_THRESHOLDS.has(m.threshold)))) return { error: "表決門檻不正確" };

  for (const { motions, ...item } of items) {
    const agendaId = await addAgendaItem(meetingId, item);
    for (const m of motions) await addMotion(meetingId, agendaId, m);
  }
  await notifyMeetingChanged(meetingId, "edit");
  revalidatePath(`/read?id=${meetingId}`);
  return {};
}
