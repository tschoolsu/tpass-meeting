# 育秀盃比賽分支（校園會易通通通）

分支 `yuxiu/agent`。資料庫 `yuxiu_meeting` 與正式、開發用的庫分開。

## 啟動

1. `.env.local`：複製同資料夾的設定，或照 `src/config`／`config` 的必填清單填；登入相關網址指向 `http://localhost:4100`。
2. 金鑰 `OPENROUTER_API_KEY` 放 `.env.development.local`（不進 git）。
3. `pnpm exec prisma migrate deploy`，再 `pnpm demo:seed`（會清空 `yuxiu_*` 庫，其他庫會拒絕執行）。
4. `pnpm demo:auth`（三個專案共用一個，開一次就好），另一個終端機 `pnpm demo`。
5. 開 http://meeting.localhost:3009/manage?id=2（會前）、`?id=3`（會後）

`demo:auth` 只能在本機展示用，不可以在正式主機跑。

## AI 怎麼接

會前：訊息 → 議程與表決案（`lib/agent/agenda-agent.ts`）。會後：逐字稿 → 決議與待辦（`lib/agent/minutes-agent.ts`）。引句逐字比對，表決結果只認資料庫。

- 共用核心：`lib/agent/core.ts`（三個 repo 同一份，要改就一起改）。
- 模型：`AGENT_MODEL`、`AGENT_REVIEWER_MODEL` 可覆寫。
- 代理人的工具都不寫資料庫；使用者確認後才走 server action。
