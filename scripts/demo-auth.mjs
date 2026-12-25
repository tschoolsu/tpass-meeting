// 展示用登入站：代替正式的 T-Pass auth，讓評審不用學校帳號就能選身分進來。
// 跑法：node scripts/demo-auth.mjs（port 4100，只綁 127.0.0.1）
//
// 安全邊界：每次啟動都產生新的金鑰，只簽 issuer=demo 的票；服務端的 JWKS 與 issuer 由 env 指定，
// 正式環境的 env 指向真的 auth，這支簽的票一律驗不過。絕對不要在正式主機跑。
import { createServer } from "node:http";
import { SignJWT, exportJWK, generateKeyPair } from "jose";

const PORT = Number(process.env.DEMO_AUTH_PORT ?? 4100);
const ISSUER = `http://localhost:${PORT}`;
const KID = `demo-${Date.now()}`;
const { publicKey, privateKey } = await generateKeyPair("EdDSA", { crv: "Ed25519" });
const JWKS = JSON.stringify({ keys: [{ ...(await exportJWK(publicKey)), kid: KID, alg: "EdDSA", use: "sig" }] });

const PEOPLE = [
  { id: "p-fin", name: "沈知遠", role: "admin", label: "管理者（財務／選委／會議管理員）" },
  { id: "p-pres", name: "凌昱安", role: "moderator", label: "幹部（可送單、開會議）" },
  { id: "p-m1", name: "許若蘭", role: "moderator", label: "幹部（活動部）" },
  { id: "p-stu", name: "林予安", role: "default", label: "一般學生（選民、與會者）" },
];

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const isLocal = (u) => {
  try {
    const { protocol, hostname } = new URL(u);
    return protocol === "http:" && (hostname === "localhost" || hostname.endsWith(".localhost"));
  } catch {
    return false;
  }
};

const sign = (p, service) =>
  new SignJWT({
    email: `${p.id}@demo.example`,
    name: p.name,
    permissions: { [service]: { read: true, role: p.role } },
    entryYear: null,
  })
    .setProtectedHeader({ alg: "EdDSA", kid: KID })
    .setSubject(p.id)
    .setIssuer(ISSUER)
    .setAudience(`tpass:${service}`)
    .setIssuedAt()
    .setExpirationTime("12h")
    .sign(privateKey);

const page = (body) => `<!doctype html><html lang="zh-Hant"><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><title>選擇展示身分</title>
<style>body{font:500 18px/1.6 system-ui;max-width:30rem;margin:10vh auto;padding:0 1rem}
button{font:inherit;font-weight:800;display:block;width:100%;text-align:left;margin:.75rem 0;padding:1rem;
border:2px solid #1c1f26;border-radius:1rem;background:#fff;box-shadow:4px 4px 0 #1c1f26;cursor:pointer}
button:focus-visible{outline:3px solid #15803d}small{display:block;font-weight:500}</style>${body}`;

createServer(async (req, res) => {
  const url = new URL(req.url, ISSUER);
  const send = (type, body, status = 200) => {
    res.writeHead(status, { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "no-store" });
    res.end(body);
  };
  if (url.pathname === "/.well-known/jwks.json") return send("application/json", JWKS);
  const redirect = url.searchParams.get("redirect_uri") ?? "";
  if (url.pathname === "/logout" && isLocal(redirect)) {
    res.writeHead(303, { Location: redirect });
    return res.end();
  }
  if (url.pathname !== "/authorize") return send("text/html", page("<h1>展示登入站</h1>"));
  const service = url.searchParams.get("service") ?? "";
  if (!isLocal(redirect) || !service) return send("text/plain", "redirect_uri 只能是 localhost", 400);
  const next = esc(url.searchParams.get("next") ?? "/");
  const forms = await Promise.all(
    PEOPLE.map(
      async (p) => `<form method="post" action="${esc(redirect)}"><input type="hidden" name="token" value="${await sign(p, service)}">
<input type="hidden" name="next" value="${next}"><button>${p.name}<small>${p.label}</small></button></form>`,
    ),
  );
  send("text/html", page(`<h1>選擇展示身分</h1><p>人物皆為虛構。</p>${forms.join("")}`));
}).listen(PORT, "127.0.0.1", () => console.log(`demo auth: ${ISSUER}`));
