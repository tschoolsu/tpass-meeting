// 展示資料，人名全部虛構。會清空資料庫，所以只准對 yuxiu_ 開頭的庫跑。跑法：pnpm demo:seed
import { config } from "dotenv";

config({ path: ".env.local", override: true });

const OWNER = { owner_sub: "p-fin", owner_email: "p-fin@demo.example", owner_name: "沈知遠" };
const PEOPLE = [
  ["p-fin", "沈知遠"], ["p-pres", "凌昱安"], ["p-m1", "許若蘭"], ["p-m2", "白子謙"], ["p-stu", "林予安"],
] as const;
const DAY = 86_400_000;

function at(offsetDays: number) {
  const ymd = new Date(Date.now() + offsetDays * DAY).toISOString().slice(0, 10);
  return { meeting_date: new Date(`${ymd}T00:00:00Z`), starts_at: new Date(`${ymd}T12:30:00+08:00`) };
}
const people = (checked: boolean) => ({
  create: PEOPLE.map(([id, name]) => ({ email: `${id}@demo.example`, name, grade: "", checked_in: checked, checked_in_at: checked ? new Date() : null })),
});

async function main() {
  const db = new URL(process.env.POSTGRES_URL ?? "").pathname.slice(1);
  if (!db.startsWith("yuxiu_")) throw new Error(`拒絕執行：資料庫 ${db} 不是 yuxiu_ 開頭`);
  const { prisma } = await import("../lib/db");
  await prisma.$executeRawUnsafe(`TRUNCATE meetings, departments RESTART IDENTITY CASCADE`);
  await prisma.departments.createMany({ data: ["會本部", "活動部", "秘書部"].map((name, position) => ({ name, position })) });

  await prisma.meetings.create({
    data: {
      title: "第三次幹部會議", department: "會本部", ...at(-14), ...OWNER, status: "closed", location: "學生會辦公室",
      participants: people(true),
      meeting_notes: { create: [{ author_sub: "p-fin", author_email: OWNER.owner_email, author_name: OWNER.owner_name,
        body: "**待辦**\n・詢問無線麥克風維修報價（負責：許若蘭；期限：未定）\n・確認工作坊場地是否可以延長到五點（負責：白子謙；期限：未定）" }] },
    },
  });
  await prisma.meetings.create({
    data: { title: "第四次幹部會議", department: "會本部", ...at(3), ...OWNER, status: "draft", location: "學生會辦公室", participants: people(false) },
  });
  const done = await prisma.meetings.create({
    data: {
      title: "寒假工作坊籌備會", department: "活動部", ...at(-1), ...OWNER, status: "closed", location: "會議室 A",
      participants: people(true),
      agenda_items: { create: [{ position: 0, title: "工作坊天數與經費", description: "",
        motions: { create: [{ position: 0, title: "是否同意撥款 3000 元聘請講師", threshold: "2/3", status: "closed", opened_at: new Date(), closed_at: new Date(), present_count: 5, expected_count: 5, result: "rejected" }] } }] },
    },
    include: { agenda_items: { include: { motions: true } } },
  });
  const motion = done.agenda_items[0].motions[0];
  await prisma.ballots.createMany({
    data: PEOPLE.map(([id, name], i) => ({ motion_id: motion.id, voter_email: `${id}@demo.example`, voter_name: name, vote_status: i < 3 ? "agree" : "against" })),
  });
  await prisma.$disconnect();
  console.log("T-Meeting 展示資料完成");
}

main().then(() => process.exit(0), (e) => {
  console.error(e);
  process.exit(1);
});
