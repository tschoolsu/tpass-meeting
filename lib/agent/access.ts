// 兩條代理人路由共用的守門：登入 → 限流 → 讀 body → 確認能編輯這場會議。
import "server-only";
import { getPermissionEntry, getSession, isAdmin, isModerator, type TPassClaims } from "@/lib/auth";
import { getMeetingDetail, type MeetingDetail } from "@/lib/meetings";
import { rateLimitByKey } from "@/lib/rate-limit";
import { readJsonBody } from "./core";
import { createMasker, type Masker } from "./text";

const MAX_BODY = 256 * 1024;
const deny = (status: number, error: string) => Response.json({ error }, { status });

export interface AgentAccess {
  session: TPassClaims;
  body: Record<string, unknown>;
  detail: MeetingDetail;
  masker: Masker;
}

export async function openAgentRequest(request: Request): Promise<AgentAccess | Response> {
  const session = await getSession();
  if (!session) return deny(401, "登入已過期，請重新整理後再登入。");
  const perm = getPermissionEntry(session);
  if (!perm.read || perm.restriction === "ban" || !isModerator(session)) return deny(403, "你沒有權限使用這個功能。");
  const limit = rateLimitByKey(`agent:${session.sub}`, 6);
  if (!limit.allowed) return deny(429, `用得太快了，請 ${limit.retryAfterSec} 秒後再試。`);
  const body = await readJsonBody(request, MAX_BODY);
  const id = Number(body?.meetingId);
  if (!body || !Number.isInteger(id) || id <= 0) return deny(400, "內容格式不正確，或文字太長。");
  const detail = await getMeetingDetail(id);
  // 不存在和沒權限回同一句，不洩漏會議是否存在。
  if (!detail || (!isAdmin(session) && detail.meeting.owner_sub !== session.sub)) return deny(404, "找不到這場會議。");
  const names = [session.name, detail.meeting.owner_name, ...detail.participants.map((p) => p.name), ...detail.notes.map((n) => n.author_name)];
  return { session, body, detail, masker: createMasker(names.map((n) => n ?? "")) };
}

export const badRequest = (error: string) => deny(400, error);
