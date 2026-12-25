// 代理人的文字工具：去識別化與逐字引文檢查。純函式。

export interface Masker {
  mask(text: string): string;
  /** 把代號換回原文。可以直接吃整個物件。 */
  unmask<T>(value: T): T;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const EMAIL = /[^\s@<>（）()，,、]+@[^\s@<>（）()，,、]+\.[A-Za-z.]+/g;

/** 已知人名與所有信箱換成 [人1]、[信箱1]。長的名字先換，避免「王小明」被「小明」切開。 */
export function createMasker(names: readonly string[]): Masker {
  const toToken = new Map<string, string>();
  const known = [...new Set(names.map((n) => n.trim()).filter((n) => n.length >= 2 && !n.includes("@")))].sort(
    (a, b) => b.length - a.length,
  );
  known.forEach((n, i) => toToken.set(n, `[人${i + 1}]`));
  const nameRe = known.length ? new RegExp(known.map(escapeRe).join("|"), "g") : null;
  let emails = 0;

  const tokenForEmail = (email: string) => {
    const existing = toToken.get(email);
    if (existing) return existing;
    const token = `[信箱${++emails}]`;
    toToken.set(email, token);
    return token;
  };
  const restore = (s: string) => {
    let out = s;
    for (const [raw, token] of toToken) out = out.replaceAll(token, raw);
    return out;
  };
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return restore(v);
    if (Array.isArray(v)) return v.map(walk);
    if (typeof v === "object" && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };

  return {
    mask(text) {
      const noEmail = text.replace(EMAIL, tokenForEmail);
      return nameRe ? noEmail.replace(nameRe, (n) => toToken.get(n)!) : noEmail;
    },
    unmask: <T,>(value: T) => walk(value) as T,
  };
}

// 只忽略空白、全半形與 markdown 記號的差異；換字、漏字都算沒引到。
const normalize = (s: string) => s.normalize("NFKC").replace(/[\s*_`#>~]/g, "");
const MIN_QUOTE = 4;

/** quote 是否逐字出現在 source 裡。 */
export function isVerbatim(quote: string, source: string): boolean {
  const q = normalize(quote);
  return q.length >= MIN_QUOTE && normalize(source).includes(q);
}
