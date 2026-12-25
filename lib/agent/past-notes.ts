// 找過去的會議紀錄。只搜自己建立或受邀的會議，管理員也不例外：代理人不該把別人的會議內容帶進來。
import "server-only";
import { prisma } from "@/lib/db";
import type { PastNote } from "./agenda-agent";

const MAX_NOTES = 6;
const MAX_CHARS = 2000;

export async function searchPastNotes(
  meetingId: number,
  session: { sub: string; email: string },
  keyword: string,
): Promise<PastNote[]> {
  const rows = await prisma.meeting_notes.findMany({
    where: {
      meeting_id: { not: meetingId },
      body: keyword ? { contains: keyword, mode: "insensitive" } : undefined,
      meetings: { OR: [{ owner_sub: session.sub }, { participants: { some: { email: session.email } } }] },
    },
    orderBy: [{ meetings: { starts_at: "desc" } }, { id: "desc" }],
    take: MAX_NOTES,
    select: { body: true, meeting_id: true, meetings: { select: { title: true } } },
  });
  const kept = keyword ? rows : rows.filter((r) => r.meeting_id === rows[0].meeting_id);
  return kept.map((r) => ({ meeting: r.meetings.title, body: r.body.slice(0, MAX_CHARS) }));
}
