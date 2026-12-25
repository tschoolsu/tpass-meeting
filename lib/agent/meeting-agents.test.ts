import { test } from "node:test";
import assert from "node:assert/strict";
import { checkAgenda } from "./agenda-agent.ts";
import { checkMinutes, minutesToNote, type MinutesContext } from "./minutes-agent.ts";
import { createMasker, isVerbatim } from "./text.ts";

test("去識別化：長名字優先、信箱同代號、可完整還原", () => {
  const m = createMasker(["小明", "王小明", "a@x.com", "李"]);
  const raw = "王小明和小明寫信給 bob@school.edu.tw，再寄 bob@school.edu.tw";
  const masked = m.mask(raw);
  assert.ok(!/小明|bob|school/.test(masked), masked);
  assert.equal(m.unmask(masked), raw);
  assert.deepEqual(m.unmask({ a: [masked], n: 1, z: null }), { a: [raw], n: 1, z: null });
});

test("引句：忽略空白與全半形，換字或太短不算", () => {
  assert.ok(isVerbatim("撥款3000元", "我們 撥款 ３０００ 元 吧"));
  assert.ok(!isVerbatim("撥款 5000 元", "撥款 3000 元"));
  assert.ok(!isVerbatim("撥款", "撥款 3000 元"));
});

const src = { source: "迎新要不要辦兩天啊，預算大概 8000", existingTitles: ["臨時動議"] };
const item = (o = {}) => ({
  title: "迎新天數",
  description: "",
  quote: "迎新要不要辦兩天",
  motions: [{ title: "是否同意迎新辦兩天", description: "", threshold: "1/2" }],
  ...o,
});

test("議程：引句對得上才放行，並標出來源", () => {
  assert.equal(checkAgenda({ items: [item()] }, src, []).finish?.items[0].from, "這次貼上的內容");
  assert.ok(checkAgenda({ items: [item({ quote: "迎新決定辦兩天了" })] }, src, []).rejected);
  const past = [{ meeting: "第三次幹部會議", body: "待辦：場地租借確認" }];
  assert.equal(checkAgenda({ items: [item({ quote: "場地租借確認" })] }, src, past).finish?.items[0].from, "第三次幹部會議");
});

test("議程：門檻、重複、空清單都擋", () => {
  const bad = item({ motions: [{ title: "x", description: "", threshold: "toString" }] });
  assert.ok(checkAgenda({ items: [bad] }, src, []).rejected);
  const choice = item({ motions: [{ title: "迎新辦一天還是兩天", description: "", threshold: "1/2" }] });
  assert.match(checkAgenda({ items: [choice] }, src, []).detail ?? "", /同意或不同意/);
  assert.ok(checkAgenda({ items: [item(), item()] }, src, []).rejected);
  assert.ok(checkAgenda({ items: [item({ title: "臨時 動議" })] }, src, []).rejected);
  assert.ok(checkAgenda({ items: [] }, src, []).rejected);
});

const ctx: MinutesContext = {
  source: "[人1]：那我下週五前去問場地。大家：好，就辦兩天。",
  agenda: ["迎新"],
  motions: [{ id: 7, title: "撥款 8000 元", outcome: "rejected", agree: 3, against: 5 }],
  meetingDate: "2026-12-20",
};
const minutes = (o = {}) => ({
  summary: "討論迎新。",
  motions: [{ motionId: 7, outcome: "rejected" }],
  decisions: [{ text: "迎新辦兩天", quote: "好，就辦兩天" }],
  actions: [{ task: "詢問場地", owner: "[人1]", due: "2026-12-25", quote: "我下週五前去問場地" }],
  ...o,
});
const action = (o: object) => minutes({ actions: [{ ...minutes().actions[0], ...o }] });

test("紀錄：表決結果和資料庫不同、漏列、捏造都退回", () => {
  assert.ok(checkMinutes(minutes(), ctx).finish);
  assert.match(checkMinutes(minutes({ motions: [{ motionId: 7, outcome: "passed" }] }), ctx).detail ?? "", /結果是 rejected/);
  assert.match(checkMinutes(minutes({ motions: [] }), ctx).detail ?? "", /漏了/);
  assert.ok(checkMinutes(minutes({ motions: [...minutes().motions, { motionId: 9, outcome: "passed" }] }), ctx).rejected);
});

test("紀錄：摘要不能自己寫表決結果；沒有表決案時不限制", () => {
  assert.match(checkMinutes(minutes({ summary: "撥款案已通過。" }), ctx).detail ?? "", /表決結果/);
  assert.ok(checkMinutes(minutes({ summary: "大家同意辦兩天。", motions: [] }), { ...ctx, motions: [] }).finish);
});

test("紀錄：負責人、期限、引句不能捏造", () => {
  assert.ok(checkMinutes(action({ owner: "[人2]" }), ctx).rejected);
  assert.ok(checkMinutes(action({ due: "2026-12-01" }), ctx).rejected);
  assert.ok(checkMinutes(action({ due: "2026-02-30" }), ctx).rejected);
  assert.ok(checkMinutes(action({ quote: "我明天就去問場地" }), ctx).rejected);
  assert.ok(checkMinutes(action({ owner: "", due: "" }), ctx).finish);
});

test("紀錄內文：票數來自資料庫，不超過長度上限", () => {
  const done = checkMinutes(minutes(), ctx).finish!;
  assert.match(minutesToNote(done), /撥款 8000 元：不通過（同意 3、不同意 5）/);
  assert.ok(minutesToNote({ ...done, summary: "長".repeat(9000) }).length <= 5000);
});
