// 會前代理人。只產生草稿；寫入走 applyAgendaDraftAction。
import { AGENDA_SYSTEM, agendaTools, type AgendaDraft } from "@/lib/agent/agenda-agent";
import { badRequest, openAgentRequest } from "@/lib/agent/access";
import { agentResponse, runAgent, str } from "@/lib/agent/core";
import { searchPastNotes } from "@/lib/agent/past-notes";

export const maxDuration = 120;

export async function POST(request: Request) {
  const access = await openAgentRequest(request);
  if (access instanceof Response) return access;
  const { session, body, detail, masker } = access;
  const text = str(body.text, 20_000);
  if (text.length < 10) return badRequest("內容太短了，請多貼一點訊息或想法。");

  const source = masker.mask(text);
  const { meeting, agenda } = detail;
  const existingTitles = agenda.map((a) => masker.mask(a.title));
  return agentResponse<AgendaDraft>(request, async (emit, signal) => {
    const { result, stats } = await runAgent<AgendaDraft>({
      system: AGENDA_SYSTEM,
      user: `會議：${masker.mask(meeting.title)}\n已經有的議程：${existingTitles.join("、") || "（沒有）"}\n\n<訊息>\n${source}\n</訊息>`,
      tools: agendaTools({
        source,
        existingTitles,
        searchPast: async (keyword) =>
          (await searchPastNotes(meeting.id, session, masker.unmask(keyword))).map((n) => ({
            meeting: masker.mask(n.meeting),
            body: masker.mask(n.body),
          })),
      }),
      emit: (e) => emit(masker.unmask(e)),
      signal,
    });
    return { result: masker.unmask(result), stats };
  });
}
