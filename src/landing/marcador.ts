/**
 * O QUE A LANDING (/organizar) LEMBRA DO APARELHO FORA DO ESTADO DO PIX (29/10).
 *
 *   compra     "este aparelho já comprou": cookie first-party de longa duração (core_ln_comprou, no domínio
 *              .coreaplicativo.com.br — vale no www e sem www) + localStorage (landing-comprou-v1, com o e-mail da compra
 *              pra mostrar no cartão). O cookie NÃO leva e-mail. Com o marcador, a página abre com "Você já tem o CORE"
 *              no lugar da oferta.
 *              Por quê (caso de 29/10 11h38→11h50): o `localStorage` inteiro (o estado do Pix E a sessão) sumiu depois
 *              da compra — `DeleteAccountDialog` faz `localStorage.clear()` e rodou DENTRO do iframe da demo, que é a
 *              mesma origem — e a página voltou na oferta. O cookie sobrevive a `localStorage.clear()`; a exclusão de
 *              conta apaga o marcador de propósito (esquecerCompra: a conta não existe mais).
 *   aparelho   landing_device_id: id aleatório estável (cookie + localStorage) em todo evento landing_* — mede voltas.
 *
 * Sem dependências: o DeleteAccountDialog importa daqui sem puxar a landing.
 */

export const COOKIE_COMPRA = "core_ln_comprou";
export const CHAVE_COMPRA = "landing-comprou-v1";
export const COOKIE_APARELHO = "landing_device_id";
export const CHAVE_APARELHO = "landing-device-id";
/** ~400 dias: o teto que o Chrome aceita pra cookie (o Safari pode encurtar cookie de JS, por isso o localStorage junto) */
export const VIDA_COOKIE_S = 400 * 24 * 3600;

export type MarcaCompra = { em: number; oferta: string | null; email: string | null };

const lerLs = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const gravarLs = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* só o cookie */ } };
const apagarLs = (k: string) => { try { localStorage.removeItem(k); } catch { /* noop */ } };

/** O domínio do cookie: o site inteiro (www e sem www) em produção; o host atual no resto. */
export function dominioDoCookie(hostname: string = location.hostname): string | null {
  return /(^|\.)coreaplicativo\.com\.br$/.test(hostname) ? ".coreaplicativo.com.br" : null;
}

export function lerCookie(nome: string): string | null {
  try {
    for (const par of (document.cookie || "").split(";")) {
      const i = par.indexOf("=");
      if (i < 0) continue;
      if (par.slice(0, i).trim() === nome) return decodeURIComponent(par.slice(i + 1).trim());
    }
  } catch { /* cookie bloqueado */ }
  return null;
}

export function gravarCookie(nome: string, valor: string, vidaS: number = VIDA_COOKIE_S): void {
  try {
    const dom = dominioDoCookie();
    const seguro = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${nome}=${encodeURIComponent(valor)}; Max-Age=${vidaS}; Path=/; SameSite=Lax${dom ? `; Domain=${dom}` : ""}${seguro}`;
  } catch { /* noop */ }
}

const OFERTA_OK = /^[A-Za-z0-9_]{1,24}$/;

/** Grava (ou completa com o e-mail) o "já comprou". */
export function marcarCompra(d: { oferta?: string | null; email?: string | null }, agora: number = Date.now()): void {
  const antes = lerCompra();
  const oferta = d.oferta && OFERTA_OK.test(d.oferta) ? d.oferta : antes?.oferta ?? null;
  const email = (d.email ?? antes?.email ?? null) || null;
  const em = antes?.em ?? agora;
  gravarCookie(COOKIE_COMPRA, `1.${em}.${oferta ?? ""}`);
  gravarLs(CHAVE_COMPRA, JSON.stringify({ v: 1, em, oferta, email }));
}

/** O "já comprou" deste aparelho (localStorage primeiro — tem o e-mail; senão o cookie). */
export function lerCompra(): MarcaCompra | null {
  try {
    const bruto = JSON.parse(lerLs(CHAVE_COMPRA) || "null") as { v?: number; em?: unknown; oferta?: unknown; email?: unknown } | null;
    if (bruto && bruto.v === 1 && typeof bruto.em === "number") {
      return { em: bruto.em, oferta: typeof bruto.oferta === "string" ? bruto.oferta : null, email: typeof bruto.email === "string" && bruto.email ? bruto.email : null };
    }
  } catch { /* estragado: tenta o cookie */ }
  const c = lerCookie(COOKIE_COMPRA);
  const m = c ? /^1\.(\d{10,})\.([A-Za-z0-9_]{0,24})$/.exec(c) : null;
  if (!m) return null;
  return { em: Number(m[1]), oferta: m[2] || null, email: null };
}

/** Apaga o "já comprou" (a conta foi excluída, ou "não fui eu que comprei"). */
export function esquecerCompra(): void {
  gravarCookie(COOKIE_COMPRA, "", 0);
  apagarLs(CHAVE_COMPRA);
}

/* ── r3 (pix-pos-compra 2): o Pix VIVO também mora num cookie curto (vale até o código vencer). O navegador do Instagram
 * zera o localStorage com a página viva; se a pessoa recarregar depois disso, sem o cookie a página voltaria pra oferta
 * e deixaria gerar (e pagar) um 2º Pix. Só o essencial pra reabrir o QR: pedido, código copia-e-cola, vencimento, oferta. ── */
export const COOKIE_PIX = "core_ln_pix";
/** `email`: o e-mail dado ANTES do Pix (02/11 r2 — técnico ALTA 1 / persona M2: com o storage zerado a sessão some e a página
 *  não confirma mais sozinha; o e-mail é por onde o acesso chega — e a linha "Acesso" continua mostrando ele). */
export type PixNoCookie = { orderId: string; qrCode: string; expiresAt: string; oferta: string; email?: string | null };
const PEDIDO_OK = /^[A-Za-z0-9_-]{1,64}$/;
const EMAIL_COOKIE_OK = /^[^\s@;,"]{1,120}@[^\s@;,"]{1,120}\.[^\s@;,"]{2,24}$/;

/** Guarda o Pix vivo no cookie (Max-Age = o que falta pra vencer). */
export function gravarPixVivo(p: PixNoCookie, agora: number = Date.now()): void {
  const vence = Date.parse(p.expiresAt);
  const restaS = Math.floor((vence - agora) / 1000);
  if (!Number.isFinite(restaS) || restaS <= 0 || !PEDIDO_OK.test(p.orderId) || !OFERTA_OK.test(p.oferta) || p.qrCode.length > 1200) return;
  const email = p.email && EMAIL_COOKIE_OK.test(p.email) ? p.email : null;
  gravarCookie(COOKIE_PIX, JSON.stringify({ o: p.orderId, q: p.qrCode, v: p.expiresAt, f: p.oferta, ...(email ? { e: email } : {}) }), restaS);
}

/** O Pix vivo guardado no cookie (null se não há, venceu ou está estragado). */
export function lerPixVivo(agora: number = Date.now()): PixNoCookie | null {
  const c = lerCookie(COOKIE_PIX);
  if (!c) return null;
  try {
    const b = JSON.parse(c) as { o?: unknown; q?: unknown; v?: unknown; f?: unknown; e?: unknown };
    if (typeof b.o !== "string" || typeof b.q !== "string" || typeof b.v !== "string" || typeof b.f !== "string") return null;
    if (!PEDIDO_OK.test(b.o) || !OFERTA_OK.test(b.f) || !b.q || Date.parse(b.v) <= agora) return null;
    const email = typeof b.e === "string" && EMAIL_COOKIE_OK.test(b.e) ? b.e : null;
    return { orderId: b.o, qrCode: b.q, expiresAt: b.v, oferta: b.f, email };
  } catch { return null; }
}

/* ── 09/12 rodada 4 (crítica r3 oferta-pix-pos MÉDIA): o Pix da STRIPE gerado no /organizar também fica no aparelho. A ref e o PI do
 * checkout Stripe moram só no sessionStorage da aba (stripe-checkout.ts): quem pagava no banco e voltava por outro caminho (a aba recriada
 * pelo Instagram, o anúncio de novo, a recarga com o Pix vivo) caía na página de venda sem sinal da compra — e um "Pagar" de novo abria
 * outro pedido. Com isto a página pergunta ao stripe-status (pago → "Pronto!"; esperando → "Ver meu Pix", o MESMO; vencido → apaga).
 *   cookie    core_ln_pix_st = {r: ref, p: pi, t: quando} — SEM e-mail; 24 h (o "pago" se confere com 1 pedido; o "esperando" é o servidor
 *             quem diz, e o Pix da Stripe vence em 30 min). Sobrevive ao Instagram zerar o localStorage.
 *   storage   landing-pix-stripe-v1 = o mesmo + o e-mail (pra voltar no campo e no "Pronto!"). ── */
export const COOKIE_PIX_STRIPE = "core_ln_pix_st";
export const CHAVE_PIX_STRIPE = "landing-pix-stripe-v1";
export const VIDA_PIX_STRIPE_MS = 24 * 3600e3;
/** pagina (14/12, Natal): a linha do servidor que cobra o pedido — ausente = "organizar" (R$ 19,90, o de sempre) ou "p2027" (o Natal,
 *  R$ 27,90). A página só reabre o Pix guardado do MESMO preço da visita. */
export type PixStripe = { ref: string; pi: string; email: string | null; em: number; pagina?: string };
const PAGINA_PIX_OK = /^[a-z0-9_]{1,24}$/;
const PAGINA_PIX_PADRAO = "organizar";
const REF_STRIPE_OK = /^[A-Za-z0-9-]{8,64}$/;
const PI_STRIPE_OK = /^pi_[A-Za-z0-9]{1,80}$/;

/** Guarda o Pix da Stripe recém-gerado (o e-mail só no localStorage). */
export function gravarPixStripe(p: { ref: string; pi: string; email?: string | null; pagina?: string }, agora: number = Date.now()): void {
  if (!REF_STRIPE_OK.test(p.ref) || !PI_STRIPE_OK.test(p.pi)) return;
  const email = p.email && EMAIL_COOKIE_OK.test(p.email.trim().toLowerCase()) ? p.email.trim().toLowerCase() : null;
  // 14/12: a página só vai junto quando NÃO é a de sempre (o /organizar de 19,90 grava exatamente o que gravava antes)
  const g = p.pagina && p.pagina !== PAGINA_PIX_PADRAO && PAGINA_PIX_OK.test(p.pagina) ? p.pagina : null;
  gravarCookie(COOKIE_PIX_STRIPE, JSON.stringify({ r: p.ref, p: p.pi, t: agora, ...(g ? { g } : {}) }), Math.floor(VIDA_PIX_STRIPE_MS / 1000));
  gravarLs(CHAVE_PIX_STRIPE, JSON.stringify({ v: 1, ref: p.ref, pi: p.pi, email, em: agora, ...(g ? { pagina: g } : {}) }));
}
/** a página guardada (só existe quando não é a de sempre: o guardado do /organizar de 19,90 volta exatamente como antes) */
const paginaPix = (x: unknown): { pagina?: string } => (typeof x === "string" && x !== PAGINA_PIX_PADRAO && PAGINA_PIX_OK.test(x) ? { pagina: x } : {});

/** O Pix da Stripe deste aparelho (localStorage primeiro — tem o e-mail; senão o cookie). null: não há, passou de 24 h ou estragou. */
export function lerPixStripe(agora: number = Date.now()): PixStripe | null {
  const vale = (em: unknown) => typeof em === "number" && agora - em < VIDA_PIX_STRIPE_MS && em - agora < 10 * 60e3;
  try {
    const b = JSON.parse(lerLs(CHAVE_PIX_STRIPE) || "null") as { v?: number; ref?: unknown; pi?: unknown; email?: unknown; em?: unknown; pagina?: unknown } | null;
    if (b && b.v === 1 && typeof b.ref === "string" && REF_STRIPE_OK.test(b.ref) && typeof b.pi === "string" && PI_STRIPE_OK.test(b.pi) && vale(b.em)) {
      return { ref: b.ref, pi: b.pi, email: typeof b.email === "string" && EMAIL_COOKIE_OK.test(b.email) ? b.email : null, em: b.em as number, ...paginaPix(b.pagina) };
    }
  } catch { /* estragado: tenta o cookie */ }
  try {
    const c = JSON.parse(lerCookie(COOKIE_PIX_STRIPE) || "null") as { r?: unknown; p?: unknown; t?: unknown; g?: unknown } | null;
    if (c && typeof c.r === "string" && REF_STRIPE_OK.test(c.r) && typeof c.p === "string" && PI_STRIPE_OK.test(c.p) && vale(c.t)) {
      return { ref: c.r, pi: c.p, email: null, em: c.t as number, ...paginaPix(c.g) };
    }
  } catch { /* nada guardado */ }
  return null;
}

export function esquecerPixStripe(): void {
  gravarCookie(COOKIE_PIX_STRIPE, "", 0);
  apagarLs(CHAVE_PIX_STRIPE);
}

/** A sessão do Supabase mora no localStorage (`sb-<ref>-auth-token`): sem ela, o `check` do Pix nem é chamado (pagamento.ts). */
export function temSessaoNoStorage(): boolean {
  try {
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && /^sb-.*-auth-token$/.test(k)) return true; }
  } catch { /* sem storage */ }
  return false;
}

export function esquecerPixVivo(): void {
  gravarCookie(COOKIE_PIX, "", 0);
}

const novoId = (): string => {
  try { return crypto.randomUUID(); } catch { return `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`; }
};
const ID_OK = /^[A-Za-z0-9-]{8,64}$/;

/** Regrava o id que a página já tem no heap (o navegador do Instagram zera cookie e storage com a página viva). */
export function fixarAparelho(id: string): void {
  if (lerLs(CHAVE_APARELHO) !== id) gravarLs(CHAVE_APARELHO, id);
  if (lerCookie(COOKIE_APARELHO) !== id) gravarCookie(COOKIE_APARELHO, id);
}

/** O id estável do aparelho (cookie + localStorage; um socorre o outro). */
export function idDoAparelho(): string {
  const doLs = lerLs(CHAVE_APARELHO);
  const doCookie = lerCookie(COOKIE_APARELHO);
  const id = [doLs, doCookie].find((x): x is string => !!x && ID_OK.test(x)) ?? novoId();
  if (doLs !== id) gravarLs(CHAVE_APARELHO, id);
  if (doCookie !== id) gravarCookie(COOKIE_APARELHO, id);
  return id;
}
