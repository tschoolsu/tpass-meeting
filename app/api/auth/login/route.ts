import { NextResponse } from "next/server";
import { safeNextPath } from "tpass-auth-js/next";
import { authConfig } from "@/config/auth";
import { loginUrlFor } from "@/lib/auth";

// GET /api/auth/login?next=/xxx —— 未登入時的統一入口，導向 auth 授權端點。
export function GET(request: Request) {
  const url = new URL(request.url);
  const next = url.searchParams.get("next") || "/";
  // 防 Open Redirect：一律用套件的 safeNextPath，不要在這裡手抄字串檢查。
  // 原本的 `startsWith("/") && !startsWith("//")` 擋不住 `/\evil` 與 `/..//evil`
  // （A4-1）：前者靠 URL 正規化把 \ 當成 /，後者靠 .. 收斂出 // 開頭的 pathname，
  // 兩種都會在下一次解析時跑出站外。判斷邏輯只留在 tpass-auth-js 一處，那裡有測試。
  return NextResponse.redirect(loginUrlFor(safeNextPath(next, authConfig.selfUrl)), 303);
}
