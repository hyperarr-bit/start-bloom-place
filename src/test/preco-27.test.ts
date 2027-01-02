/**
 * R$ 27,90 no /organizar a partir de 26/12 (22/12, dono: "Fechou"). Trava:
 *   1. o HTML: cada trecho da troca existe 1 vez e só dentro das marcas de ./preco-27-2612.ts;
 *   2. o <head>: antes de 26/12 (Brasília) NADA muda; de 26/12 a 04/01, 2 de cada 10 aparelhos seguem a 19,90 (o termômetro, fixo por
 *      aparelho) e o resto paga 27,90; de 05/01 em diante, todo mundo a 27,90. ?ano-novo=1 e o ?natal=1 velho: sempre 27,90, fora do sorteio.
 *      ?preco27= é a prévia do dono (marcada). PRECO_27 "off" = todo mundo a 19,90, como hoje;
 *   3. a página a 27,90: nenhum 19,90 à vista, pedido na linha "p2027" (2790 no servidor, sem deploy) com ref "vintesete-<uuid>", Purchase
 *      27,90, eventos com pagina "organizar" + preco_org; a 19,90 do termômetro: a página de hoje + só os campos preco_org*;
 *   4. o Ano Novo: faixa, selo e âncora sem prazo nenhum; ref "anonovo-<uuid>"; eventos com pagina "anonovo";
 *   5. o Pix guardado: o de 19,90 nunca reabre numa visita de 27,90; o de Natal (mesmo preço, mesma linha) reabre o MESMO pedido.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { semPreco27, ANO_NOVO_FAIXA, FAIXA_34, RE_LINK34_BLOCO, RE_PRECO27_BLOCO, RE_TESTE34_BLOCO } from "./preco-27-2612";
import { semNatal, RE_NATAL_BLOCO } from "./natal-1512";
import { OFERTAS_STRIPE } from "../../supabase/functions/_shared/stripe-ofertas";
import { funilOferta, paginaDaRef } from "../../supabase/functions/_shared/vendas-painel";

const raiz = resolve(__dirname, "../..");
const HTML = readFileSync(resolve(raiz, "landing.html"), "utf8");
const HOJE = readFileSync(resolve(__dirname, "fixtures/landing-main-755ecc0a.html"), "utf8");
const corpoDe = (html: string) => html.match(/<body>([\s\S]*)<\/body>/)![1].replace(/<script type="module"[^>]*><\/script>/, "");
const estilos = (h: string) => [...h.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
const sp = (s: string | null | undefined) => String(s ?? "").replace(/ /g, " ").replace(/\s+/g, " ").trim();
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

const DE_10 = Number(HTML.match(/var TERMOMETRO_DE_10 = (\d+);/)![1]); // quantos de cada 10 aparelhos seguem a 19,90
/* ───────── 1. o HTML ───────── */
describe("o HTML da troca", () => {
  it("cada trecho existe 1 vez; sem eles (e sem o Natal) o landing.html é byte a byte o do origin/main 755ecc0a", () => {
    expect(semPreco27(HTML)).not.toBe(HTML);
    expect(semPreco27(HTML)).not.toMatch(/PRECO_27|data-p27|ano-novo|lp-preco27/);
    expect(semNatal(HTML)).toBe(HOJE);
  });
  it("ligado desde 26/12, o sorteio do 19,90 parou nesse dia, Ano Novo de 24/12 a 31/01; os textos do Ano Novo não têm prazo", () => {
    expect([2, 5]).toContain(DE_10);
    for (const t of ['var PRECO_27 = "on";', 'var PRECO_27_DE = "2026-12-26";', 'var TERMOMETRO_ATE = "2026-12-26";', `var TERMOMETRO_DE_10 = ${DE_10};`, 'var ANO_NOVO_DE = "2026-12-24";', 'var ANO_NOVO_ATE = "2027-01-31";']) expect(HTML.split(t)).toHaveLength(2);
    // o dia seguinte ao fim do Natal: nenhum dia no meio volta pra 19,90
    const ate = HTML.match(/var NATAL_ATE = "([\d-]+)";/)![1];
    expect(ate >= "2026-12-25").toBe(true); // 26/12: o Natal passou a ir até 31/12 (a 27,90 também)
    const d = document.createElement("div"); d.innerHTML = corpoDe(HTML);
    const textos = [...d.querySelectorAll("[data-so-ano-novo]")].map((e) => sp(e.textContent));
    expect(textos).toEqual(["OFERTA DE ANO NOVO ✨Vitalício de R$ 97,90 por R$ 27,90 · paga uma vez", "Oferta de Ano Novo ✨", "De R$ 97,90 por ano Agora"]);
    for (const t of textos) expect(t).not.toMatch(/só hoje|até|\d{2}\/\d{2}|2027|19,90/i);
  });
  it("o servidor já cobra 2790 na linha p2027 (a do Natal): a troca não depende de deploy de função; a organizar segue a 1990 pro termômetro e pro Pix velho", () => {
    expect(OFERTAS_STRIPE.p2027.centavos).toBe(2790);
    expect(OFERTAS_STRIPE.organizar.centavos).toBe(1990);
  });
});

/* ───────── 2. o <head> ───────── */
const NO_AR = HTML.match(RE_PRECO27_BLOCO)![0].match(/<script>([\s\S]*?)<\/script>/)![1]; // 29/12: como está na página (5d)
// 26/12: o PRAZO tem os testes dele (5c), que ligam a chave; 29/12: o sorteio parou na página, e a conta dele segue testada com a data de antes
const script = NO_AR.replace(/var PRAZO = "\w+";/, 'var PRAZO = "off";').replace(/var TERMOMETRO_ATE = "[\d-]+";/, 'var TERMOMETRO_ATE = "2027-01-04";');
type Guarda = Record<string, string>;
function rodar(url: string, o: { agora?: string; id?: string | null; cookie?: string; sessao?: Guarda; natal?: boolean; bf?: boolean; fonte?: string; landing?: Record<string, unknown>; attrs?: Guarda; aparelho?: Guarda } = {}) {
  const u = new URL(url, "https://www.coreaplicativo.com.br");
  const attrs: Guarda = { ...(o.natal ? { "data-natal": "on" } : {}), ...(o.bf ? { "data-bf": "on" } : {}), ...o.attrs };
  const ss = o.sessao ?? {}, ls: Guarda = { ...o.aparelho, ...(o.id ? { "landing-device-id": o.id } : {}) };
  const guarda = (g: Guarda) => ({ getItem: (k: string) => (k in g ? g[k] : null), setItem: (k: string, v: string) => { g[k] = String(v); }, removeItem: (k: string) => { delete g[k]; } });
  const document = { cookie: o.cookie ?? "", documentElement: { getAttribute: (k: string) => attrs[k] ?? null, setAttribute: (k: string, v: string) => { attrs[k] = v; }, removeAttribute: (k: string) => { delete attrs[k]; } } };
  const window: { __landing?: Record<string, unknown> } = o.landing ? { __landing: o.landing } : {};
  const agoraMs = Date.parse(o.agora ?? "2026-12-26T12:00:00-03:00");
  const DateFalso = class extends Date { constructor(...a: unknown[]) { super(...(a as [])); } static now() { return agoraMs; } };
  new Function("location", "document", "window", "sessionStorage", "localStorage", "URLSearchParams", "Date", o.fonte ?? script)({ pathname: u.pathname, search: u.search }, document, window, guarda(ss), guarda(ls), URLSearchParams, DateFalso);
  return { attrs, ss, ls, L: window.__landing };
}
/** o balde do aparelho (0 a 9), pela conta escrita aqui à parte */
const balde = (id: string) => { let h = 5381; for (const c of `p27:${id}`) h = (Math.imul(h, 33) ^ c.charCodeAt(0)) >>> 0; return Math.floor((h * 10) / 4294967296); };
const ids = Array.from({ length: 6000 }, (_, i) => `ap-${(i * 7919 + 13).toString(36)}-${(i * 104729 + 7).toString(16)}-x`);
const ID_19 = ids.find((i) => balde(i) < DE_10)!, ID_27 = ids.find((i) => balde(i) >= DE_10)!;

describe("o <head>: quem paga 27,90 e desde quando", () => {
  it("antes de 26/12 (Brasília), nada: nem atributo, nem campo, nem na aba (e antes de 24/12 nem com ?ano-novo=1)", () => {
    for (const agora of ["2026-12-22T12:00:00-03:00", "2026-12-23T23:59:50-03:00", "2026-12-24T12:00:00-03:00", "2026-12-25T23:59:50-03:00", "2026-12-26T02:59:00Z"])
      for (const url of ["/organizar", "/organizar/?utm_content=1", "/organizar?ano-novo=0", ...(agora < "2026-12-24" ? ["/organizar?ano-novo=1"] : [])]) for (const id of [ID_19, ID_27, null]) {
        const r = rodar(url, { agora, id });
        expect([r.attrs, r.ss, r.L], `${agora} ${url}`).toEqual([{}, {}, undefined]);
      }
  });
  it("24 e 25/12: só o link de Ano Novo já paga 27,90 (com a faixa, fora da conta, fica na aba); o Natal da mesma aba manda; ?preco27=19 não vale; o resto é a página de hoje", () => {
    for (const agora of ["2026-12-24T00:00:10-03:00", "2026-12-25T05:30:00-03:00", "2026-12-25T23:59:50-03:00"]) for (const id of [ID_19, ID_27, null]) {
      const r = rodar("/organizar?ano-novo=1&utm_content=9", { agora, id });
      expect(r, agora).toMatchObject({ attrs: { "data-p27": "on", "data-ano-novo": "on" }, L: { preco_org: "2790", preco_org_termometro: false }, ss: { "lp-ano-novo": "1" } });
      expect(r.L).not.toHaveProperty("preco_org_id");
      expect(r.L).not.toHaveProperty("preco_org_forcado");
      expect(rodar("/organizar", { agora, id, sessao: { ...r.ss } }).attrs).toEqual({ "data-p27": "on", "data-ano-novo": "on" }); // voltou do banco
      expect(rodar("/organizar?preco27=19&ano-novo=1", { agora, id }).L).toMatchObject({ preco_org: "2790" });
      expect(rodar("/organizar", { agora, id }).attrs).toEqual({}); // outra aba, sem o link: 19,90, como hoje
      const n = rodar("/organizar?ano-novo=1", { agora, id, natal: true });
      expect([n.attrs, n.L]).toEqual([{ "data-natal": "on" }, undefined]);
    }
    // a aba que abriu no dia 25 continua a 27,90 com a faixa depois da virada
    expect(rodar("/organizar", { agora: "2026-12-26T00:00:10-03:00", id: ID_19, sessao: { "lp-ano-novo": "1" } }).attrs).toEqual({ "data-p27": "on", "data-ano-novo": "on" });
  });
  it("de 26/12 00h a 04/01 inclusive: 27,90, menos nos 2 de cada 10 do termômetro; de 05/01 em diante, todo mundo a 27,90", () => {
    for (const agora of ["2026-12-26T00:00:10-03:00", "2026-12-31T23:59:00-03:00", "2027-01-04T23:59:50-03:00"]) {
      expect(rodar("/organizar", { agora, id: ID_27 })).toMatchObject({ attrs: { "data-p27": "on" }, L: { preco_org: "2790", preco_org_termometro: true } });
      expect(rodar("/organizar", { agora, id: ID_19 })).toMatchObject({ attrs: {}, L: { preco_org: "1990", preco_org_termometro: true } });
    }
    for (const agora of ["2027-01-05T00:00:10-03:00", "2027-02-20T12:00:00-03:00", "2027-11-27T12:00:00-03:00"]) for (const id of [ID_19, ID_27, null])
      expect(rodar("/organizar", { agora, id })).toMatchObject({ attrs: { "data-p27": "on" }, L: { preco_org: "2790", preco_org_termometro: false } });
  });
  it("o sorteio: ~20% a 19,90, sempre o mesmo pro mesmo aparelho, em qualquer aba e em qualquer dia; o id do cookie vale igual", () => {
    let a19 = 0;
    for (const id of ids) {
      const r = rodar("/organizar", { id });
      expect(r.L!.preco_org, id).toBe(balde(id) < DE_10 ? "1990" : "2790");
      expect(r.attrs["data-p27"] === "on", id).toBe(balde(id) >= DE_10);
      if (r.L!.preco_org === "1990") a19++;
    }
    expect(Math.abs(a19 / ids.length - DE_10 / 10)).toBeLessThan(0.025);
    for (const id of [ID_19, ID_27]) for (const agora of ["2026-12-26T09:00:00-03:00", "2027-01-03T21:00:00-03:00"])
      expect(rodar("/organizar", { agora, cookie: `outro=1; landing_device_id=${id}; fim=2` }).L).toEqual(rodar("/organizar", { agora, id }).L);
  });
  it("no termômetro, o id que o <head> sorteou vai adiante (o landing.js regrava ESTE); fora da conta, não", () => {
    for (const id of [ID_19, ID_27]) for (const o of [{ id }, { cookie: `landing_device_id=${id}` }]) expect(rodar("/organizar", o).L!.preco_org_id).toBe(id);
    for (const r of [rodar("/organizar"), rodar("/organizar?ano-novo=1", { id: ID_19 }), rodar("/organizar?natal=1", { id: ID_19 }), rodar("/organizar?preco27=19", { id: ID_27 }), rodar("/organizar", { id: ID_19, agora: "2027-01-05T10:00:00-03:00" })])
      expect(r.L).not.toHaveProperty("preco_org_id");
  });
  it("com os aparelhos de verdade (uuid): também ~20%", () => {
    let a19 = 0; const n = 6000;
    for (let i = 0; i < n; i++) if (rodar("/organizar", { id: crypto.randomUUID() }).L!.preco_org === "1990") a19++;
    expect(Math.abs(a19 / n - DE_10 / 10)).toBeLessThan(0.025);
  });
  it("sem o id do aparelho (ou com um estragado): 27,90, fora da conta", () => {
    for (const o of [{}, { id: "abc" }, { id: "tem espaço aqui" }, { cookie: "landing_device_id=%E0%A4%A" }]) expect(rodar("/organizar", o)).toMatchObject({ attrs: { "data-p27": "on" }, L: { preco_org: "2790", preco_org_termometro: false } });
  });
  it("?ano-novo=1 (o link do anúncio): sempre 27,90 com a faixa, nunca o 19,90, fora da conta; fica na aba; acaba em 31/01 (o preço não)", () => {
    for (const id of [ID_19, ID_27, null]) {
      const r = rodar("/organizar?ano-novo=1&utm_content=9", { id });
      expect(r).toMatchObject({ attrs: { "data-p27": "on", "data-ano-novo": "on" }, L: { preco_org: "2790", preco_org_termometro: false }, ss: { "lp-ano-novo": "1" } });
      expect(rodar("/organizar", { id, sessao: r.ss }).attrs).toEqual({ "data-p27": "on", "data-ano-novo": "on" }); // voltou do banco
      expect(rodar("/organizar?ano-novo=1", { id, agora: "2027-01-31T23:59:00-03:00" }).attrs["data-ano-novo"]).toBe("on");
      expect(rodar("/organizar?ano-novo=1", { id, agora: "2027-02-01T00:00:10-03:00" }).attrs).toEqual({ "data-p27": "on" });
    }
    expect(rodar("/organizar?ano-novo=0", { id: ID_27 }).attrs).toEqual({ "data-p27": "on" });
  });
  it("o anúncio de Natal clicado depois do dia 25 (ele também diz 27,90): 27,90 sem faixa, nunca o 19,90, fora da conta; até NATAL_ATE o Natal manda", () => {
    for (const o of [{ url: "/organizar?natal=1&utm_campaign=natal" }, { url: "/organizar", sessao: { "lp-natal": "1" } }]) expect(rodar(o.url, { id: ID_19, sessao: o.sessao })).toMatchObject({ attrs: { "data-p27": "on" }, L: { preco_org: "2790", preco_org_termometro: false } });
    const r = rodar("/organizar?natal=1", { natal: true, id: ID_27, agora: "2026-12-25T20:00:00-03:00" });
    expect([r.attrs, r.L]).toEqual([{ "data-natal": "on" }, undefined]);
  });
  it("a prévia do dono: ?preco27=27 mostra antes do dia (com &ano-novo=1, a faixa), ?preco27=19 só enquanto o termômetro existe, ?preco27=auto desfaz; tudo marcado como forçado", () => {
    const antes = "2026-12-24T10:00:00-03:00";
    const p = rodar("/organizar?preco27=27", { agora: antes, id: ID_19 });
    expect(p).toMatchObject({ attrs: { "data-p27": "on" }, L: { preco_org: "2790", preco_org_termometro: false, preco_org_forcado: true }, ss: { "lp-preco27": "27" } });
    expect(rodar("/organizar", { agora: antes, sessao: p.ss }).attrs).toEqual({ "data-p27": "on" }); // fica na aba
    expect(rodar("/organizar?preco27=27&ano-novo=1", { agora: antes }).attrs).toEqual({ "data-p27": "on", "data-ano-novo": "on" });
    const x = rodar("/organizar?preco27=auto", { agora: antes, sessao: { "lp-preco27": "27" } });
    expect([x.attrs, x.ss, x.L]).toEqual([{}, {}, undefined]);
    expect(rodar("/organizar?preco27=19", { agora: antes }).L).toBeUndefined(); // antes do dia já é 19,90
    expect(rodar("/organizar?preco27=19", { id: ID_27 })).toMatchObject({ attrs: {}, L: { preco_org: "1990", preco_org_termometro: false, preco_org_forcado: true } });
    // ninguém compra a 19,90 pelo link depois que o termômetro acaba
    expect(rodar("/organizar?preco27=19", { agora: "2027-01-05T10:00:00-03:00", id: ID_19 })).toMatchObject({ attrs: { "data-p27": "on" }, L: { preco_org: "2790" } });
    expect(rodar("/organizar", { agora: "2027-01-05T10:00:00-03:00", sessao: { "lp-preco27": "19" } }).attrs).toEqual({ "data-p27": "on" });
    for (const v of ["lixo", "2790", ""]) expect(rodar(`/organizar?preco27=${v}`, { agora: antes }).L).toBeUndefined();
  });
  it("só o /organizar; o ?bf=1 velho (faixa de 19,90) sai a 27,90 e fica como está a 19,90; rollback PRECO_27 = \"off\" = ninguém", () => {
    for (const url of ["/", "/oferta", "/2027", "/simples", "/vida", "/tudo?preco27=27", "/organizar-tiktok"]) expect(rodar(url, { id: ID_27 })).toMatchObject({ attrs: {}, L: undefined });
    expect(rodar("/organizar?bf=1", { id: ID_27, bf: true }).attrs).toEqual({ "data-p27": "on" });
    expect(rodar("/organizar?bf=1", { id: ID_19, bf: true }).attrs).toEqual({ "data-bf": "on" });
    const off = script.replace('var PRECO_27 = "on"', 'var PRECO_27 = "off"');
    expect(off).not.toBe(script);
    for (const url of ["/organizar", "/organizar?preco27=27", "/organizar?ano-novo=1"]) expect(rodar(url, { fonte: off, id: ID_27 })).toMatchObject({ attrs: {}, L: undefined });
  });
  it("não apaga o que o <head> já guardou no __landing", () => {
    expect(rodar("/organizar", { id: ID_27, landing: { org_stripe: "on", stripe_pk: "pk" } }).L).toMatchObject({ org_stripe: "on", stripe_pk: "pk", preco_org: "2790" });
  });
});

/* ───────── 3–5. a página no jsdom ───────── */
const ESC = [...estilos(HTML).matchAll(/([^{}]+)\{\s*display:\s*none\s*!important;\s*\}/g)].flatMap((m) => m[1].replace(/\/\*[\s\S]*?\*\//g, "").split(",").map((x) => x.trim()).filter(Boolean));
const VALE = (nome: string) => `[data-${nome}="on"][data-lp="atual"][data-oferta="sempre"]`;
const OPCIONAIS = [["[data-so-natal]", VALE("natal")], ["[data-so-ano-novo]", VALE("ano-novo")], ["[data-so-prazo]", `[data-prazo="antes"]${VALE("ano-novo")}`], ["[data-so-ultimo]", '[data-prazo="ultimo"][data-lp="atual"][data-oferta="sempre"]']] as const;
const escondido = (el: Element) => OPCIONAIS.some(([s, vale]) => el.matches(s) && !document.documentElement.matches(vale)) || ESC.filter((s) => !OPCIONAIS.some(([x]) => x === s)).some((sel) => { try { return el.matches(sel); } catch { return false; } });
function textoVisivel(el: Element): string {
  if (el.hasAttribute("hidden") || escondido(el) || getComputedStyle(el).display === "none" || el.tagName === "SCRIPT" || el.tagName === "STYLE" || el.tagName === "TEMPLATE") return "";
  let t = "";
  for (const n of el.childNodes) t += n.nodeType === Node.TEXT_NODE ? n.textContent : n.nodeType === Node.ELEMENT_NODE ? ` ${textoVisivel(n as Element)} ` : "";
  return t;
}
type Ev = Record<string, unknown> & { nome: string };
const eventos = (): Ev[] => ((window as unknown as { __eventosLanding?: Ev[] }).__eventosLanding ?? []);
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 390.0.0.28.85";
const UA_ORIGINAL = navigator.userAgent;
const usarUa = (ua: string) => Object.defineProperty(window.navigator, "userAgent", { value: ua, configurable: true });
let criadas: Array<Record<string, unknown>> = [];
let fbq: ReturnType<typeof vi.fn>;
let gtag: ReturnType<typeof vi.fn>;
/** o servidor de mentira cobra COMO O DE VERDADE: o valor vem da tabela de ofertas (a mesma do stripe-criar), pela página do pedido */
type PiFalso = { id: string; ref: string; pagina: string; amount: number; status: string; pix: boolean };
const srv = { pis: new Map<string, PiFalso>(), seq: 0 };
const zerarSrv = () => { srv.pis.clear(); srv.seq = 0; };
const qr = (amount: number) => ({ data: `00020126PIXSTRIPE${amount}`, image_url_png: "https://qr.stripe.com/x.png", expires_at: Math.floor(Date.now() / 1000) + 1800 });
const piDoSegredo = (s: string) => s.split("_secret")[0];
const api = {
  criar: async (c: Record<string, unknown>) => {
    criadas.push(c);
    const pagina = String(c.pagina), ref = String(c.ref), amount = OFERTAS_STRIPE[pagina]?.centavos;
    if (!amount || !/^[A-Za-z0-9-]{8,64}$/.test(ref)) return { ok: false };
    let x: PiFalso | undefined;
    if (c.pi) { x = srv.pis.get(String(c.pi)); if (!x || x.ref !== ref || x.pagina !== pagina) return { ok: false }; }
    if (!x) { const daRef = [...srv.pis.values()].filter((p) => p.ref === ref).at(-1); if (daRef && daRef.pagina !== pagina) return { ok: false }; x = daRef; }
    if (!x) { x = { id: `pi_${++srv.seq}${pagina}`, ref, pagina, amount, status: "requires_payment_method", pix: false }; srv.pis.set(x.id, x); }
    return { ok: true, clientSecret: `${x.id}_secret_abc`, pi: x.id, amount: x.amount, currency: "brl", pagina: x.pagina, status: x.status, ...(x.pix && x.status === "requires_action" ? { pix: qr(x.amount) } : {}) };
  },
  status: async (c: { ref: string; pi: string }) => { const x = srv.pis.get(c.pi); return !x || x.ref !== c.ref ? { ok: false } : { ok: true, status: x.status, pago: x.status === "succeeded", metodo: x.status === "succeeded" ? "pix" : null }; },
};
const stripeFalso = {
  elements: () => ({ create: () => ({ mount: (el: HTMLElement) => { el.innerHTML = '<div data-testid="pe-falso">PE</div>'; }, on: (e: string, cb: (x: unknown) => void) => { if (e === "ready") setTimeout(() => cb({}), 0); } }), submit: async () => ({}) }),
  createPaymentMethod: async () => ({ paymentMethod: { id: "pm_1" } }),
  paymentRequest: () => ({ canMakePayment: async () => ({ applePay: false, googlePay: false }) }),
  confirmPayment: async (o: { clientSecret: string }) => { const x = srv.pis.get(piDoSegredo(o.clientSecret))!; x.status = "succeeded"; return { paymentIntent: { id: x.id, status: "succeeded" } }; },
  confirmPixPayment: async (s: string) => { const x = srv.pis.get(piDoSegredo(s))!; x.pix = true; x.status = "requires_action"; return { paymentIntent: { id: x.id, status: "requires_action", next_action: { type: "pix_display_qr_code", pix_display_qr_code: qr(x.amount) } } }; },
};
/** as visitas: "hoje" (antes de 26/12), "27" e "19" (o termômetro), "anonovo", "natal" (até NATAL_ATE); com o PRAZO ligado: "prazo" (o link de Ano
 *  Novo antes do último dia), "ultimo" (o último dia sem link nenhum), "ultimoano" (o último dia pelo link de Ano Novo) e "34" (depois). 28/12, o link de Natal com
 *  duas faixas: "natalnatal" (a de Natal) e "nataldata" (a de Ano Novo com o último dia). 29/12: "antes" (antes do último dia, sem link de oferta) */
type Visita = "hoje" | "27" | "19" | "anonovo" | "natal" | "prazo" | "ultimo" | "ultimoano" | "34" | "natalnatal" | "nataldata" | "antes";
/** apaga tudo que o navegador guardou (o que o Instagram faz com a página viva) */
const apagarTudo = () => {
  localStorage.clear(); sessionStorage.clear();
  for (const c of document.cookie.split(";")) { const n = c.split("=")[0].trim(); if (n) document.cookie = `${n}=; Max-Age=0; Path=/`; }
};
async function abrirPagina(visita: Visita, o: { recarga?: boolean; outraAba?: boolean; volta?: { pi: string; status: string }; idDoHead?: string; teste34?: "34" | "27" } = {}) {
  await dormir(20);
  (await import("@/landing/stripe-checkout"))._zerar();
  (await import("@/landing/pos-compra-app"))._zerarPosCompra();
  vi.resetModules();
  if (o.outraAba) sessionStorage.clear();
  else if (!o.recarga) apagarTudo();
  usarUa(IPHONE);
  const comNatal = visita === "natal" || visita === "natalnatal", ultimo = visita === "ultimo" || visita === "ultimoano", linkAno = visita === "anonovo" || visita === "prazo" || visita === "ultimoano" || visita === "nataldata", a27 = visita === "27" || visita === "antes" || linkAno || ultimo;
  const url = linkAno && visita !== "nataldata" ? "/organizar?ano-novo=1&utm_campaign=anonovo&fbclid=abc" : comNatal || linkAno ? "/organizar?natal=1&fbclid=abc" : "/organizar?utm_content=c7&fbclid=abc";
  window.history.replaceState(null, "", o.volta ? `${url}&payment_intent=${o.volta.pi}&payment_intent_client_secret=${o.volta.pi}_secret_abc&redirect_status=${o.volta.status}` : url);
  (window as unknown as { __eventosLanding?: Ev[] }).__eventosLanding = [];
  criadas = [];
  fbq = vi.fn();
  gtag = vi.fn(() => { throw new Error("tag do Google quebrada"); }); // a compra não pode depender dela
  Object.assign(window as unknown as Record<string, unknown>, { fbq, gtag, __ofertaApi: api, __stripeFalso: stripeFalso, __natalAte: comNatal ? "31/12" : undefined });
  const d = document.documentElement;
  for (const a of [...d.attributes]) if (a.name.startsWith("data-")) d.removeAttribute(a.name);
  for (const [k, v] of Object.entries({ t: "a", oferta: "sempre", checkout: "email", lp: "atual", cko: "atual", pix: "atual" })) d.setAttribute(`data-${k}`, v);
  if (comNatal) d.setAttribute("data-natal", "on");
  if (a27) d.setAttribute("data-p27", "on");
  if (linkAno) d.setAttribute("data-ano-novo", "on");
  if (visita === "prazo" || visita === "nataldata" || visita === "antes" || ultimo) d.setAttribute("data-prazo", ultimo ? "ultimo" : "antes");
  if (visita === "34") d.setAttribute("data-p34", "on");
  (window as unknown as { __landing?: unknown }).__landing = { t: "a", oferta: "sempre", checkout: "email", lp: "atual", pix: "atual", cko: "atual", org_stripe: "on", org_stripe_forcado: false, ab_org_stripe: "on", stripe_pk: "pk_test_EXEMPLO123",
    ...(visita === "27" ? { preco_org: "2790", preco_org_termometro: true } : visita === "19" ? { preco_org: "1990", preco_org_termometro: true } : visita === "34" ? { preco_org: "3490", preco_org_termometro: false } : a27 ? { preco_org: "2790", preco_org_termometro: false, ...(visita === "anonovo" ? {} : { prazo: ultimo ? "ultimo" : "antes" }) } : {}), ...(o.idDoHead ? { preco_org_id: o.idDoHead } : {}), ...(visita === "nataldata" ? { braco_natal: "data" } : visita === "natalnatal" ? { braco_natal: "natal" } : {}), ...(o.teste34 ? { teste_34: o.teste34 } : {}) };
  document.head.querySelectorAll("style[data-teste-p27]").forEach((s) => s.remove());
  const st = document.createElement("style"); st.setAttribute("data-teste-p27", ""); st.textContent = estilos(HTML); document.head.appendChild(st);
  document.body.removeAttribute("style");
  document.body.innerHTML = corpoDe(HTML);
  const m = await import("@/landing/stripe-checkout"); m._zerar();
  await import("@/landing/landing");
  await vi.waitFor(() => { if (!eventos().some((e) => e.nome === "landing_html")) throw new Error("sem landing_html"); }, { timeout: 30000, interval: 20 });
  await dormir(150);
}
afterEach(() => { usarUa(UA_ORIGINAL); Object.assign(window as unknown as Record<string, unknown>, { __ofertaApi: undefined, __stripeFalso: undefined }); });
const pagar = () => document.getElementById("oc-pagar") as HTMLButtonElement;
const campo = () => document.getElementById("lp-email-antes") as HTMLInputElement;
const formularioPronto = () => vi.waitFor(() => { if (!document.querySelector('[data-testid="pe-falso"]') || !pagar() || pagar().hasAttribute("aria-disabled")) throw new Error("sem PE"); }, { timeout: 30000, interval: 20 });
async function abrirCamada(email = "ana@exemplo.com") {
  campo().value = email; campo().dispatchEvent(new Event("input"));
  (document.getElementById("lp-pagar") as HTMLButtonElement).click();
  await formularioPronto();
}
async function gerarPix(email = "ana@exemplo.com") {
  await abrirCamada(email);
  pagar().click();
  await vi.waitFor(() => { if (!document.querySelector('[data-testid="oferta-pix"]')) throw new Error("sem pix"); }, { timeout: 30000, interval: 20 });
}
const esperarPago = () => vi.waitFor(() => { if (!document.querySelector('[data-testid="oferta-pago"]')) throw new Error("sem pago"); }, { timeout: 30000, interval: 50 });
const paginaSumiu = async () => { (await import("@/landing/stripe-checkout"))._zerar(); };
const faixaPix = () => document.querySelector('[data-testid="pix-esperando-faixa"]');
const visivel = () => sp(textoVisivel(document.body));
const VOLATEIS = ["t_ms", "tela1_ms", "ttfb_ms", "landing_session_id", "landing_device_id", "atrib_em"];
const semVolateis = (e: Ev) => Object.fromEntries(Object.entries(e).filter(([k]) => !VOLATEIS.includes(k)));
const semPrecoOrg = (e: Record<string, unknown>) => Object.fromEntries(Object.entries(e).filter(([k]) => !k.startsWith("preco_org")));
const doFbq = (nome: string) => fbq.mock.calls.filter((x) => x[1] === nome);

describe("a página a 27,90 (o preço novo)", { timeout: 120000 }, () => {
  it("27,90 no cartão, no botão, na barra fixa e no fim; nenhum 19,90, nada de Natal nem de Ano Novo à vista; o resto é a página de hoje", async () => {
    await abrirPagina("hoje");
    const hoje = visivel();
    expect(hoje).toContain("Pra sempre por R$ 19,90");
    await abrirPagina("27");
    const t = visivel();
    expect(t).not.toContain("19,90");
    expect(t).not.toMatch(/natal|ano novo/i);
    expect(sp(textoVisivel(document.querySelector("#lp-card")!))).toContain("Pra sempre por R$ 27,90");
    expect(sp(textoVisivel(document.getElementById("lp-pagar")!))).toBe("Pagar R$ 27,90 no Pix");
    expect(sp(textoVisivel(document.getElementById("lp-fixo")!))).toBe("Quero organizar tudo · R$ 27,90");
    expect(sp(textoVisivel(document.getElementById("fim")!))).toContain("por R$ 27,90. Pra sempre.");
    expect(t).toBe(hoje.replace(/19,90/g, "27,90")); // só o preço muda
  });
  it("o pagamento: 'Gerar Pix de R$ 27,90', pedido 'p2027' com ref vintesete-<uuid>, chaves vintesete-stripe-*, Pix de 2790, Purchase 27,90; eventos com pagina 'organizar' + preco_org", async () => {
    zerarSrv();
    await abrirPagina("27");
    await abrirCamada();
    expect(sp(document.querySelector("#oc")!.textContent)).not.toMatch(/19,90|67,90/);
    expect(sp(pagar().textContent)).toBe("Gerar Pix de R$ 27,90");
    pagar().click();
    await vi.waitFor(() => { if (!document.querySelector('[data-testid="oferta-pix"]')) throw new Error("sem pix"); }, { timeout: 30000, interval: 20 });
    for (const c of criadas) expect(c.pagina).toBe("p2027");
    const c = criadas.at(-1)!;
    expect(String(c.ref)).toMatch(/^vintesete-[0-9a-f]{8}-[0-9a-f]{4}-/);
    expect(sessionStorage.getItem("vintesete-stripe-ref")).toBe(c.ref);
    for (const k of ["organizar", "natal", "anonovo"]) expect(sessionStorage.getItem(`${k}-stripe-ref`)).toBeNull();
    const pi = [...srv.pis.values()].at(-1)!;
    expect(pi).toMatchObject({ amount: 2790, pagina: "p2027", ref: c.ref });
    expect(JSON.parse(localStorage.getItem("landing-pix-stripe-v1")!)).toMatchObject({ ref: c.ref, pi: pi.id, pagina: "p2027" });
    pi.status = "succeeded";
    await esperarPago();
    expect(fbq).toHaveBeenCalledWith("track", "Purchase", expect.objectContaining({ value: 27.9, currency: "BRL" }), { eventID: pi.id });
    // Google Ads: 1 aviso só, na compra paga (abrir ou gerar o pedido não conta), com o valor e o número do pedido e nada da pessoa
    expect(gtag.mock.calls).toEqual([["event", "conversion", { send_to: "AW-18254888989/OVMICMWGydgdEJ2AzoBE", value: 27.9, currency: "BRL", transaction_id: pi.id }]]);
    for (const n of ["InitiateCheckout", "ViewContent"]) { expect(doFbq(n).length, n).toBeGreaterThan(0); for (const x of doFbq(n)) expect(x[2].value).toBe(27.9); }
    const lands = eventos().filter((x) => x.nome.startsWith("landing_"));
    expect(lands.length).toBeGreaterThan(3);
    for (const e of lands) expect(e).toMatchObject({ pagina: "organizar", preco_org: 2790, preco_org_termometro: true, preco_org_forcado: false });
    expect(JSON.stringify(eventos())).not.toContain(String(c.ref));
  });
  it("no cartão: o confirmado é o mesmo pedido p2027 de 2790", async () => {
    zerarSrv();
    await abrirPagina("27");
    await abrirCamada();
    (document.querySelector('[data-metodo="card"]') as HTMLButtonElement).click();
    expect(sp(pagar().textContent)).toBe("Pagar R$ 27,90");
    pagar().click();
    await esperarPago();
    const pagos = [...srv.pis.values()].filter((p) => p.status === "succeeded");
    expect(pagos).toEqual([expect.objectContaining({ amount: 2790, pagina: "p2027" })]);
    expect(fbq).toHaveBeenCalledWith("track", "Purchase", expect.objectContaining({ value: 27.9 }), { eventID: pagos[0].id });
  });
});

describe("o termômetro a 19,90: a página de hoje, com o preço marcado nos eventos", { timeout: 120000 }, () => {
  it("texto e eventos = os de hoje, menos os campos preco_org*", async () => {
    await abrirPagina("hoje");
    const texto = visivel(), evs = eventos().map(semVolateis);
    for (const e of evs) expect(Object.keys(e).some((k) => k.startsWith("preco_org"))).toBe(false); // antes de 26/12: nenhum campo novo
    await abrirPagina("19");
    expect(visivel()).toBe(texto);
    expect(eventos().map(semVolateis).map(semPrecoOrg)).toEqual(evs);
    for (const e of eventos().filter((x) => x.nome.startsWith("landing_"))) expect(e).toMatchObject({ pagina: "organizar", preco_org: 1990, preco_org_termometro: true, preco_org_forcado: false });
  });
  it("paga 19,90 na linha 'organizar' com a ref de sempre", async () => {
    zerarSrv();
    await abrirPagina("19");
    await gerarPix();
    const c = criadas.at(-1)!;
    expect(c.pagina).toBe("organizar");
    expect(String(c.ref)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-/);
    const pi = [...srv.pis.values()].at(-1)!;
    expect(pi.amount).toBe(1990);
    pi.status = "succeeded";
    await esperarPago();
    expect(fbq).toHaveBeenCalledWith("track", "Purchase", expect.objectContaining({ value: 19.9 }), { eventID: pi.id });
  });
});

describe("o Ano Novo (?ano-novo=1)", { timeout: 120000 }, () => {
  it("a faixa é a 1ª coisa à vista, o selo no cartão, a âncora sem prazo; 27,90 em tudo; nenhum 'só hoje' nem data", async () => {
    await abrirPagina("anonovo");
    const t = visivel();
    expect(t).toContain("OFERTA DE ANO NOVO ✨ Vitalício de R$ 97,90 por R$ 27,90 · paga uma vez");
    expect(sp(textoVisivel(document.querySelector(".lp-card-faixa")!))).toBe("Oferta de Ano Novo ✨ pagamento único");
    expect(sp(textoVisivel(document.querySelector("#lp-card")!))).toContain("De R$ 97,90 por ano Agora Pra sempre por R$ 27,90");
    expect(t).not.toMatch(/19,90|só hoje|só até|BLACK|natal|Oferta especial/i);
    const faixas = [...document.querySelectorAll(".lp-promo")].filter((el) => textoVisivel(el).trim());
    expect(faixas).toHaveLength(1);
    expect(faixas[0].hasAttribute("data-so-ano-novo")).toBe(true);
  });
  it("pedido 'p2027' com ref anonovo-<uuid>; eventos com pagina 'anonovo'; Purchase 27,90", async () => {
    zerarSrv();
    await abrirPagina("anonovo");
    await gerarPix();
    const c = criadas.at(-1)!;
    expect(c.pagina).toBe("p2027");
    expect(String(c.ref)).toMatch(/^anonovo-[0-9a-f]{8}-/);
    expect(String(c.url)).toContain("ano-novo=1");
    const pi = [...srv.pis.values()].at(-1)!;
    expect(pi.amount).toBe(2790);
    pi.status = "succeeded";
    await esperarPago();
    expect(fbq).toHaveBeenCalledWith("track", "Purchase", expect.objectContaining({ value: 27.9 }), { eventID: pi.id });
    for (const e of eventos().filter((x) => x.nome.startsWith("landing_"))) expect(e).toMatchObject({ pagina: "anonovo", preco_org: 2790, preco_org_termometro: false });
  });
});

describe("o Pix guardado na virada", { timeout: 180000 }, () => {
  it("o de 19,90 (gerado no dia 25) numa visita de 27,90: não reabre nem vira faixa; o 'Pagar' nasce num pedido NOVO de 2790", async () => {
    zerarSrv();
    await abrirPagina("hoje");
    await gerarPix();
    const velho = [...srv.pis.values()][0];
    expect(velho).toMatchObject({ amount: 1990, pagina: "organizar" });
    await paginaSumiu();
    await abrirPagina("27", { outraAba: true });
    await vi.waitFor(() => { if (!eventos().some((e) => e.nome === "landing_stripe_volta")) throw new Error("sem volta"); }, { timeout: 30000, interval: 50 });
    expect(eventos().find((e) => e.nome === "landing_stripe_volta")).toMatchObject({ estado: "esperando", outro_preco: true });
    await dormir(200);
    expect(faixaPix()).toBeNull();
    criadas = [];
    await gerarPix();
    expect(criadas.every((c) => c.pagina === "p2027" && c.ref !== velho.ref && c.pi !== velho.id)).toBe(true);
    expect([...srv.pis.values()].map((p) => p.amount)).toEqual([1990, 2790]);
  });
  it("o de 19,90 já PAGO (pagou à meia-noite): a volta na página nova reconhece e não vende de novo", async () => {
    zerarSrv();
    await abrirPagina("hoje");
    await gerarPix();
    await paginaSumiu();
    [...srv.pis.values()][0].status = "succeeded";
    await abrirPagina("27", { outraAba: true });
    await vi.waitFor(() => { if (!document.querySelector('[data-testid="pos-tela-cheia"] [data-testid="pos-compra"]')) throw new Error("sem o pronto"); }, { timeout: 30000, interval: 50 });
    expect(document.querySelector('#lp-card [data-testid="landing-ja-tem"]')).not.toBeNull();
  });
  it("o de Natal (27,90, a mesma linha) numa visita de 27,90 e numa de Ano Novo: a faixa diz 27,90 e o toque reabre o MESMO pedido (a ref segue natal-)", async () => {
    for (const visita of ["27", "anonovo"] as const) {
      zerarSrv();
      await abrirPagina("natal");
      await gerarPix();
      const pi = [...srv.pis.values()][0];
      expect(pi.ref).toMatch(/^natal-/);
      await paginaSumiu();
      await abrirPagina(visita, { outraAba: true });
      await vi.waitFor(() => { if (!faixaPix()) throw new Error("sem a faixa"); }, { timeout: 30000, interval: 50 });
      expect(sp(faixaPix()!.querySelector("b")!.textContent)).toBe("Seu Pix de R$ 27,90 está esperando");
      criadas = [];
      (faixaPix()!.querySelector("button") as HTMLButtonElement).click();
      await vi.waitFor(() => { if (!document.querySelector('[data-testid="oferta-pix"]')) throw new Error("sem o pix"); }, { timeout: 30000, interval: 20 });
      expect([...new Set(criadas.map((c) => c.ref))]).toEqual([pi.ref]);
      expect(srv.pis.size).toBe(1);
    }
  });
  it("o de 27,90 numa visita do termômetro (19,90): não reabre; o pedido novo é o de 1990", async () => {
    zerarSrv();
    await abrirPagina("27");
    await gerarPix();
    const velho = [...srv.pis.values()][0];
    await paginaSumiu();
    await abrirPagina("19", { outraAba: true });
    await dormir(400);
    expect(faixaPix()).toBeNull();
    expect(visivel()).not.toContain("27,90");
    criadas = [];
    await gerarPix();
    expect(criadas.every((c) => c.pagina === "organizar" && c.ref !== velho.ref)).toBe(true);
    expect([...srv.pis.values()].at(-1)).toMatchObject({ amount: 1990 });
  });
});

/* ───────── 5b. o que o revisor de fora achou (22/12) ───────── */
describe("o Instagram apaga o armazenamento com a página viva", { timeout: 120000 }, () => {
  it("no termômetro (27,90 e 19,90): ao sair da página o aparelho volta pro localStorage e pro cookie; a recarga cai no MESMO preço. Desde 30/12, em toda página de pagamento da Stripe (sem o id, quem viu R$ 27,90 voltava como aparelho novo)", async () => {
    for (const visita of ["27", "19", "hoje", "anonovo"] as const) {
      await abrirPagina(visita);
      const id = localStorage.getItem("landing-device-id")!;
      expect(id, visita).toMatch(/^[A-Za-z0-9-]{8,64}$/);
      apagarTudo();
      expect(document.cookie).not.toContain(id);
      window.dispatchEvent(new Event("pagehide"));
      expect(localStorage.getItem("landing-device-id"), visita).toBe(id);
      expect(document.cookie, visita).toContain(`landing_device_id=${id}`);
      expect(localStorage.getItem("lp-teste34"), visita).toBeNull();
    }
    // a aba morre sem avisar: o relógio da própria página também regrava
    await abrirPagina("27"); const id = localStorage.getItem("landing-device-id")!; apagarTudo();
    await vi.waitFor(() => { if (localStorage.getItem("landing-device-id") !== id) throw new Error("não regravou"); }, { timeout: 9000, interval: 100 });
    expect(document.cookie).toContain(`landing_device_id=${id}`);
    // e o <head> da recarga sorteia pelo id que voltou: o de 19,90 segue a 19,90
    expect(rodar("/organizar", { id: ID_19 }).L!.preco_org).toBe("1990");
    expect(rodar("/organizar", { cookie: `landing_device_id=${ID_19}` }).L!.preco_org).toBe("1990");
  });
  it("apagado ANTES de o landing.js rodar (3G lento): vale o id que o <head> sorteou, no guardado e nos eventos", async () => {
    for (const [visita, id] of [["19", ID_19], ["27", ID_27]] as const) {
      await abrirPagina(visita, { idDoHead: id }); // abre com tudo apagado: o id só existe no <head>
      expect(localStorage.getItem("landing-device-id"), visita).toBe(id);
      expect(document.cookie, visita).toContain(`landing_device_id=${id}`);
      for (const e of eventos().filter((x) => x.nome.startsWith("landing_"))) expect(e.landing_device_id, `${visita} ${e.nome}`).toBe(id);
      expect(rodar("/organizar", { id: localStorage.getItem("landing-device-id") }).L!.preco_org, visita).toBe(visita === "19" ? "1990" : "2790");
    }
  });
});

describe("o Pix de 19,90 ainda vivo com a página de 27,90 aberta", { timeout: 120000 }, () => {
  it("nada aparece, a página pergunta em silêncio (uma falha de rede no meio não para) e, quando ela paga, vira o 'Pronto!' sem recarregar", async () => {
    zerarSrv();
    await abrirPagina("hoje");
    await gerarPix();
    await paginaSumiu();
    const status = api.status;
    let perguntas = 0;
    // a 1ª diz "esperando"; a 2ª cai (a rede do celular acordando na volta do banco); as outras respondem
    api.status = async (c) => { perguntas++; if (perguntas === 2) throw new Error("rede"); return status(c); };
    try {
      await abrirPagina("27", { outraAba: true });
      await vi.waitFor(() => { if (perguntas < 1) throw new Error("não perguntou"); }, { timeout: 30000, interval: 20 });
      await dormir(100);
      expect(faixaPix()).toBeNull();
      expect(sessionStorage.getItem("vintesete-stripe-ref")).toBeNull(); // o pedido velho não entra na aba
      document.dispatchEvent(new Event("visibilitychange")); // voltou do banco: a pergunta que cai
      await vi.waitFor(() => { if (perguntas < 2) throw new Error("não perguntou na volta"); }, { timeout: 30000, interval: 20 });
      expect(document.querySelector('[data-testid="landing-ja-tem"]')).toBeNull();
      [...srv.pis.values()][0].status = "succeeded";
      await vi.waitFor(() => { if (!document.querySelector('[data-testid="pos-tela-cheia"] [data-testid="pos-compra"]')) throw new Error("sem o pronto"); }, { timeout: 30000, interval: 50 });
      expect(document.querySelector('#lp-card [data-testid="landing-ja-tem"]')).not.toBeNull();
      expect(eventos().filter((e) => e.nome === "landing_stripe_volta").map((e) => [e.estado, e.outro_preco, e.depois_de_esperar])).toEqual([["esperando", true, undefined], ["pago", true, true]]);
      expect(srv.pis.size).toBe(1); // nenhum pedido novo nasceu
    } finally { api.status = status; }
  });
  it("a 1ª pergunta caiu (ou voltou 'processando'): a página segue perguntando e reconhece quando ela paga", async () => {
    const status = api.status;
    for (const caso of ["erro", "processando"] as const) {
      zerarSrv();
      await abrirPagina("hoje");
      await gerarPix();
      await paginaSumiu();
      let perguntas = 0;
      api.status = async (c) => { perguntas++; if (perguntas > 1) return status(c); if (caso === "erro") throw new Error("rede"); return { ok: true, status: "processing", pago: false, metodo: null }; };
      try {
        await abrirPagina("27", { outraAba: true });
        await vi.waitFor(() => { if (!eventos().some((e) => e.nome === "landing_stripe_volta")) throw new Error("não perguntou"); }, { timeout: 30000, interval: 20 });
        expect(faixaPix(), caso).toBeNull();
        [...srv.pis.values()][0].status = "succeeded";
        document.dispatchEvent(new Event("visibilitychange")); // voltou do banco
        await vi.waitFor(() => { if (!document.querySelector('[data-testid="pos-tela-cheia"] [data-testid="pos-compra"]')) throw new Error("sem o pronto"); }, { timeout: 30000, interval: 50 });
        expect(eventos().filter((e) => e.nome === "landing_stripe_volta").map((e) => [e.estado, e.outro_preco, e.depois_de_esperar]), caso).toEqual([[caso, true, undefined], ["pago", true, true]]);
        expect(srv.pis.size, caso).toBe(1);
      } finally { api.status = status; }
    }
  });
  it("35 min depois do Pix, para de perguntar mesmo sem o banco dizer que venceu", async () => {
    zerarSrv();
    await abrirPagina("hoje");
    await gerarPix();
    await paginaSumiu();
    const status = api.status, relogio = Date.now.bind(Date);
    let perguntas = 0, adianta = 0;
    api.status = async (c) => { perguntas++; return status(c); };
    const agora = vi.spyOn(Date, "now").mockImplementation(() => relogio() + adianta);
    try {
      await abrirPagina("27", { outraAba: true });
      await vi.waitFor(() => { if (!perguntas) throw new Error("não perguntou"); }, { timeout: 30000, interval: 20 });
      await dormir(100);
      adianta = 34 * 60e3; // ainda dentro: pergunta
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.waitFor(() => { if (perguntas < 2) throw new Error("parou cedo"); }, { timeout: 30000, interval: 20 });
      await dormir(100);
      adianta = 36 * 60e3;
      const antes = perguntas;
      document.dispatchEvent(new Event("visibilitychange"));
      adianta = 0; // parou de vez: nem com o relógio de volta
      document.dispatchEvent(new Event("visibilitychange"));
      await dormir(5600);
      expect(perguntas).toBe(antes);
    } finally { api.status = status; agora.mockRestore(); }
  });
  it("venceu sem pagar: para de perguntar; e o toque em Pagar (pedido novo de 27,90) também para", async () => {
    const status = api.status;
    for (const caso of ["venceu", "pagar"] as const) {
      zerarSrv();
      await abrirPagina("hoje");
      await gerarPix();
      const velho = [...srv.pis.values()][0];
      await paginaSumiu();
      const perguntas: string[] = [];
      api.status = async (c) => { perguntas.push(c.pi); return status(c); };
      try {
        await abrirPagina("27", { outraAba: true });
        await vi.waitFor(() => { if (!perguntas.length) throw new Error("não perguntou"); }, { timeout: 30000, interval: 20 });
        await dormir(100);
        if (caso === "venceu") {
          velho.status = "requires_payment_method";
          document.dispatchEvent(new Event("visibilitychange"));
          await vi.waitFor(() => { if (!eventos().some((e) => e.nome === "landing_stripe_volta" && e.estado === "vencido")) throw new Error("não venceu"); }, { timeout: 30000, interval: 20 });
        } else {
          await abrirCamada();
          expect(sp(pagar().textContent)).toBe("Gerar Pix de R$ 27,90");
        }
        const antes = perguntas.filter((p) => p === velho.id).length;
        document.dispatchEvent(new Event("visibilitychange"));
        await dormir(5600); // mais que uma volta do relógio de 5 s
        expect(perguntas.filter((p) => p === velho.id).length, caso).toBe(antes);
      } finally { api.status = status; }
    }
  });
});

describe("a volta do banco (3DS) que atravessa uma troca de preço", { timeout: 240000 }, () => {
  // [de que página saiu, em que página voltou, valor, linha, começo da ref]
  const travessias = [["hoje", "27", 1990, "organizar", /^[0-9a-f]{8}-/], ["19", "27", 1990, "organizar", /^[0-9a-f]{8}-/], ["natal", "27", 2790, "p2027", /^natal-/], ["natal", "anonovo", 2790, "p2027", /^natal-/], ["anonovo", "27", 2790, "p2027", /^anonovo-/], ["27", "27", 2790, "p2027", /^vintesete-/], ["ultimo", "34", 2790, "p2027", /^vintesete-/], ["ultimoano", "34", 2790, "p2027", /^anonovo-/], ["34", "27", 3490, "org34", /^trintaquatro-/]] as const;
  const emReais = (valor: number) => (valor / 100).toFixed(2).replace(".", ",");
  const sairProBanco = async (de: Visita) => {
    zerarSrv();
    await abrirPagina(de);
    await abrirCamada();
    const pi = [...srv.pis.values()].at(-1)!;
    await paginaSumiu();
    return pi;
  };
  it("aprovado: a página reconhece o pedido da SAÍDA e mostra o pago, com o Purchase no valor dele", async () => {
    for (const [de, para, valor, linha, ref] of travessias) {
      const pi = await sairProBanco(de), nome = `${de} → ${para}`;
      expect(pi, nome).toMatchObject({ amount: valor, pagina: linha, ref: expect.stringMatching(ref) });
      pi.status = "succeeded";
      await abrirPagina(para, { recarga: true, volta: { pi: pi.id, status: "succeeded" } });
      await esperarPago();
      expect(location.search, nome).not.toContain("payment_intent");
      expect(fbq, nome).toHaveBeenCalledWith("track", "Purchase", expect.objectContaining({ value: valor / 100 }), { eventID: pi.id });
      expect(srv.pis.size, nome).toBe(1);
    }
  });
  it("recusado: o formulário volta no MESMO pedido, com o preço dele, e deixa pagar — também se ela fechar e tocar em Pagar de novo", async () => {
    for (const [de, para, valor, linha] of travessias) {
      const pi = await sairProBanco(de), nome = `${de} → ${para}`, preco = `Pagar R$ ${emReais(valor)}`;
      await abrirPagina(para, { recarga: true, volta: { pi: pi.id, status: "failed" } });
      await formularioPronto();
      expect(sp(document.querySelector("#oc")!.textContent), nome).toContain("O banco não aprovou.");
      expect(sp(pagar().textContent), nome).toBe(preco);
      (document.querySelector("#oc-x") as HTMLElement).click();
      await vi.waitFor(() => { if (!(document.getElementById("oc") as HTMLElement).hidden) throw new Error("não fechou"); }, { timeout: 30000, interval: 20 });
      campo().value = "ana@exemplo.com"; campo().dispatchEvent(new Event("input"));
      (document.getElementById("lp-pagar") as HTMLButtonElement).click();
      await vi.waitFor(() => { if ((document.getElementById("oc") as HTMLElement).hidden) throw new Error("não reabriu"); }, { timeout: 30000, interval: 20 });
      await formularioPronto();
      if (sp(pagar().textContent) !== preco) (document.querySelector('[data-metodo="card"]') as HTMLButtonElement).click();
      expect(sp(pagar().textContent), nome).toBe(preco);
      pagar().click();
      await esperarPago();
      expect([...srv.pis.values()], nome).toEqual([expect.objectContaining({ id: pi.id, amount: valor, pagina: linha, status: "succeeded" })]);
      expect(criadas.every((c) => c.ref === pi.ref && c.pagina === linha), nome).toBe(true);
    }
  });
  it("recusado e ela troca pro Pix: o Pix sai no preço do pedido e fica guardado com a linha DELE (a próxima visita reconhece)", async () => {
    for (const [de, para, valor, linha] of travessias) {
      const pi = await sairProBanco(de), nome = `${de} → ${para}`, preco = `Gerar Pix de R$ ${emReais(valor)}`;
      await abrirPagina(para, { recarga: true, volta: { pi: pi.id, status: "failed" } });
      await formularioPronto();
      (document.querySelector('[data-metodo="pix"]') as HTMLButtonElement).click();
      expect(sp(pagar().textContent), nome).toBe(preco);
      const email = document.getElementById("oc-email") as HTMLInputElement | null;
      if (email && !email.value) { email.value = "ana@exemplo.com"; email.dispatchEvent(new Event("input", { bubbles: true })); }
      pagar().click();
      await vi.waitFor(() => { if (!document.querySelector('[data-testid="oferta-pix"]')) throw new Error("sem pix"); }, { timeout: 30000, interval: 20 });
      const guardado = JSON.parse(localStorage.getItem("landing-pix-stripe-v1")!);
      expect(guardado, nome).toMatchObject({ ref: pi.ref, pi: pi.id });
      expect(guardado.pagina, nome).toBe(linha === "organizar" ? undefined : linha);
      expect([...srv.pis.values()].map((x) => [x.id, x.amount]), nome).toEqual([[pi.id, valor]]);
      await paginaSumiu();
    }
  });
  it("dois pedidos na mesma aba (um de cada preço): vale o do PI que voltou do banco", async () => {
    for (const qual of [0, 1]) {
      zerarSrv();
      await abrirPagina("hoje"); await abrirCamada(); await paginaSumiu();
      await abrirPagina("27", { recarga: true }); await abrirCamada(); await paginaSumiu();
      const pis = [...srv.pis.values()];
      expect(pis.map((x) => [x.pagina, x.amount])).toEqual([["organizar", 1990], ["p2027", 2790]]);
      const pi = pis[qual];
      pi.status = "succeeded";
      await abrirPagina(qual ? "19" : "27", { recarga: true, volta: { pi: pi.id, status: "succeeded" } });
      await esperarPago();
      expect(fbq, pi.id).toHaveBeenCalledWith("track", "Purchase", expect.objectContaining({ value: pi.amount / 100 }), { eventID: pi.id });
      expect(srv.pis.size).toBe(2);
      await paginaSumiu();
    }
  });
  it("sem nada guardado na aba (outro navegador): como sempre, 'Pagamento recebido?' — e o próximo pedido é o da página", async () => {
    const pi = await sairProBanco("hoje");
    pi.status = "succeeded";
    await abrirPagina("27", { volta: { pi: pi.id, status: "succeeded" } });
    await vi.waitFor(() => { if (!/recebido/i.test(document.querySelector("#oc")?.textContent ?? "")) throw new Error("sem a tela"); }, { timeout: 30000, interval: 20 });
    expect(document.querySelector('[data-testid="oferta-pago"]')).toBeNull();
    expect(doFbq("Purchase")).toHaveLength(0);
  });
});

/* ───────── 5c. a oferta com último dia (26/12, PRAZO) ───────── */
describe("PRAZO: quem vê a data, quem paga R$ 34,90 e desde quando", () => {
  const cte = (n: string) => HTML.match(new RegExp(`var ${n} = "([^"]*)";`))![1];
  const ligado = (de: string, ate: string) => {
    const f = script.replace(/var PRAZO = "\w+";/, 'var PRAZO = "on";').replace(/var PRAZO_DE = "[\d-]+";/, `var PRAZO_DE = "${de}";`).replace(/var PRAZO_ATE = "[\d-]+";/, `var PRAZO_ATE = "${ate}";`).replace(/var PRAZO_SOBE = "\w+";/, 'var PRAZO_SOBE = "on";');
    expect(f).toContain(`var PRAZO = "on";`); expect(f).toContain(`var PRAZO_SOBE = "on";`); expect(f).toContain(`var PRAZO_DE = "${de}";`); expect(f).toContain(`var PRAZO_ATE = "${ate}";`);
    return f;
  };
  const links = ["/organizar", "/organizar?utm_content=7", "/organizar?ano-novo=1", "/organizar?natal=1", "/organizar?bf=1", "/organizar?preco27=27", "/organizar?preco27=19", "/organizar?prazo=antes", "/organizar?prazo=ultimo", "/organizar?ano-novo=1&prazo=antes&preco27=27"];
  it("a chave: desligada = o <head> de antes em qualquer dia; as datas fazem sentido (o Natal acaba antes; começo antes do último dia, até 7 dias)", () => {
    const [de, ate] = [cte("PRAZO_DE"), cte("PRAZO_ATE")];
    expect(["on", "off"]).toContain(cte("PRAZO"));
    expect(de < ate && ate > cte("NATAL_ATE")).toBe(true);
    expect((Date.parse(ate) - Date.parse(de)) / 86400e3).toBeLessThanOrEqual(6);
    const off = script;
    for (const agora of [`${de}T10:00:00-03:00`, `${ate}T20:00:00-03:00`, "2027-03-01T10:00:00-03:00"]) for (const url of ["/organizar", "/organizar?ano-novo=1", "/organizar?natal=1"]) for (const id of [ID_19, ID_27]) {
      const r = rodar(url, { agora, id, fonte: off });
      expect(r.attrs["data-prazo"] ?? r.attrs["data-p34"]).toBeUndefined();
      expect(r.L!.preco_org).not.toBe("3490");
      expect(r.L).not.toHaveProperty("prazo");
    }
  });
  it("na véspera do começo: a página de hoje; do começo até a véspera do fim: ninguém mais a 19,90, a data só pro link de Ano Novo", () => {
    const f = ligado("2027-01-04", "2027-01-10");
    expect(rodar("/organizar", { fonte: f, id: ID_19, agora: "2027-01-03T23:59:50-03:00" })).toMatchObject({ attrs: {}, L: { preco_org: "1990", preco_org_termometro: true } });
    for (const agora of ["2027-01-04T00:00:10-03:00", "2027-01-09T23:59:50-03:00"]) for (const id of [ID_19, ID_27, null]) {
      const r = rodar("/organizar", { fonte: f, id, agora });
      expect(r, agora).toMatchObject({ attrs: { "data-p27": "on", "data-prazo": "antes" }, L: { preco_org: "2790", preco_org_termometro: false, prazo: "antes" } });
      expect(r.attrs).not.toHaveProperty("data-ano-novo");
      expect(r.L).not.toHaveProperty("preco_org_forcado");
      expect(rodar("/organizar?ano-novo=1", { fonte: f, id, agora }).attrs).toEqual({ "data-p27": "on", "data-ano-novo": "on", "data-prazo": "antes" });
    }
  });
  it("o último dia vai até 23h59 de Brasília, em qualquer link; à meia-noite, R$ 34,90 em TODO link, sem volta por parâmetro nem pelo que a aba guardou", () => {
    const f = ligado("2027-01-04", "2027-01-10");
    for (const agora of ["2027-01-10T00:00:10-03:00", "2027-01-11T02:59:50Z"]) for (const url of links.filter((u) => !/prazo=|natal/.test(u))) for (const id of [ID_19, ID_27, null])
      expect(rodar(url, { fonte: f, id, agora }), `${agora} ${url}`).toMatchObject({ attrs: { "data-p27": "on", "data-prazo": "ultimo" }, L: { preco_org: "2790", preco_org_termometro: false, prazo: "ultimo" } });
    for (const agora of ["2027-01-11T03:00:10Z", "2027-01-20T12:00:00-03:00", "2027-06-01T12:00:00-03:00"]) for (const url of links) for (const id of [ID_19, ID_27, null])
      for (const sessao of [{}, { "lp-ano-novo": "1" }, { "lp-natal": "1" }, { "lp-preco27": "27" }, { "lp-preco27": "19" }, { "lp-prazo": "ultimo" }] as Guarda[]) {
        const r = rodar(url, { fonte: f, id, agora, sessao: { ...sessao }, bf: true, landing: { org_stripe: "on" } });
        expect(r.attrs, `${agora} ${url} ${JSON.stringify(sessao)}`).toEqual({ "data-p34": "on" });
        expect(r.L).toEqual({ org_stripe: "on", preco_org: "3490", preco_org_termometro: false });
      }
  });
  it("com a Stripe desligada, depois do último dia a página segue a 27,90 (o caminho antigo só cobra 27,90): nunca dois preços na tela", () => {
    const f = ligado("2026-12-27", "2027-01-01"), agora = "2027-01-02T10:00:00-03:00";
    for (const landing of [undefined, { org_stripe: "off" }]) for (const url of ["/organizar", "/organizar?ano-novo=1"]) {
      const r = rodar(url, { fonte: f, id: ID_19, agora, landing });
      expect(r.attrs).toMatchObject({ "data-p27": "on" });
      expect(r.attrs).not.toHaveProperty("data-p34");
      expect(r.L!.preco_org).toBe("2790");
    }
  });
  it("27/12 a 01/01: o 19,90 para no dia 27, o Natal segue até 31/12, o dia 01/01 é o último em todo link e 02/01 é 34,90", () => {
    const f = ligado("2026-12-27", "2027-01-01"), landing = () => ({ org_stripe: "on" });
    expect(rodar("/organizar", { fonte: f, id: ID_19, agora: "2026-12-26T23:59:50-03:00", landing: landing() }).L!.preco_org).toBe("1990");
    for (const agora of ["2026-12-27T00:00:10-03:00", "2026-12-31T23:59:50-03:00"]) {
      expect(rodar("/organizar", { fonte: f, id: ID_19, agora, landing: landing() })).toMatchObject({ attrs: { "data-p27": "on", "data-prazo": "antes" }, L: { preco_org: "2790" } });
      expect(rodar("/organizar?ano-novo=1", { fonte: f, id: ID_19, agora, landing: landing() }).attrs).toEqual({ "data-p27": "on", "data-ano-novo": "on", "data-prazo": "antes" });
      expect(rodar("/organizar?natal=1", { fonte: f, natal: true, agora, landing: landing() }).attrs).toEqual({ "data-natal": "on" });
    }
    for (const agora of ["2027-01-01T00:00:10-03:00", "2027-01-01T23:59:50-03:00"]) for (const url of ["/organizar", "/organizar?ano-novo=1", "/organizar?natal=1"])
      expect(rodar(url, { fonte: f, id: ID_19, agora, landing: landing() })).toMatchObject({ attrs: { "data-p27": "on", "data-prazo": "ultimo" }, L: { preco_org: "2790" } });
    for (const url of ["/organizar", "/organizar?ano-novo=1", "/organizar?natal=1"]) expect(rodar(url, { fonte: f, id: ID_19, agora: "2027-01-02T00:00:10-03:00", landing: landing() }).attrs).toEqual({ "data-p34": "on" });
  });
  it("adiantado (30/12 a 03/01): o termômetro para no dia 30, o Natal segue até 31/12 e o preço sobe em 04/01, com o termômetro ainda no prazo dele", () => {
    const f = ligado("2026-12-30", "2027-01-03");
    expect(rodar("/organizar", { fonte: f, id: ID_19, agora: "2026-12-29T12:00:00-03:00" }).L!.preco_org).toBe("1990");
    expect(rodar("/organizar", { fonte: f, id: ID_19, agora: "2026-12-30T12:00:00-03:00" })).toMatchObject({ attrs: { "data-p27": "on", "data-prazo": "antes" }, L: { preco_org: "2790" } });
    expect(rodar("/organizar?natal=1", { fonte: f, natal: true, agora: "2026-12-31T12:00:00-03:00" }).attrs).toEqual({ "data-natal": "on" });
    expect(rodar("/organizar?natal=1", { fonte: f, agora: "2027-01-01T12:00:00-03:00" }).attrs).toEqual({ "data-p27": "on", "data-prazo": "antes" });
    expect(rodar("/organizar", { fonte: f, id: ID_19, agora: "2027-01-04T00:00:10-03:00", landing: { org_stripe: "on" } }).attrs).toEqual({ "data-p34": "on" });
  });
  it("SEMANA: só o link semana=1 mostra a data nova, do dia seguinte a PRAZO_ATE até SEMANA_ATE; os outros links não mudam", () => {
    const SEM = "/organizar?ano-novo=1&semana=1", ate = HTML.match(/var SEMANA_ATE = "([\d-]+)";/)![1];
    expect(ate > cte("PRAZO_ATE")).toBe(true);
    for (const agora of ["2027-01-02T00:01:00-03:00", `${ate}T23:59:00-03:00`]) {
      expect(rodar(SEM, { fonte: NO_AR, agora })).toMatchObject({ attrs: { "data-p27": "on", "data-ano-novo": "on", "data-prazo": "antes" }, L: { preco_org: "2790", prazo: "antes" } });
      for (const url of ["/organizar", "/organizar?ano-novo=1"]) expect(rodar(url, { fonte: NO_AR, agora }).attrs, url).not.toHaveProperty("data-prazo");
      expect(rodar("/organizar", { fonte: NO_AR, agora, sessao: { "lp-semana": "1" } }).attrs).toMatchObject({ "data-prazo": "antes" }); // recarregou sem o link: continua
    }
    expect(rodar(SEM, { fonte: NO_AR, agora: "2027-01-01T20:00:00-03:00" }).attrs).toMatchObject({ "data-prazo": "ultimo" }); // hoje ainda é o último dia
    const depois = new Date(Date.parse(`${ate}T23:59:59-03:00`) + 2000).toISOString();
    expect(rodar(SEM, { fonte: NO_AR, agora: depois }).attrs).not.toHaveProperty("data-prazo");
  });
  it("a data escrita sai de PRAZO_ATE, na faixa, no selo e na linha do cartão", () => {
    for (const [ate, texto] of [["2027-01-10", "10/01"], ["2027-01-03", "03/01"], ["2027-02-09", "09/02"]]) {
      const w: Record<string, unknown> = {}, attrs: Guarda = {};
      new Function("location", "document", "window", "sessionStorage", "localStorage", "URLSearchParams", "Date", ligado("2027-01-01", ate))({ pathname: "/organizar", search: "?ano-novo=1" },
        { cookie: "", documentElement: { getAttribute: (k: string) => attrs[k] ?? null, setAttribute: (k: string, v: string) => { attrs[k] = v; }, removeAttribute: () => {} } }, w,
        { getItem: () => null, setItem: () => {}, removeItem: () => {} }, { getItem: () => null }, URLSearchParams, class extends Date { constructor(...a: unknown[]) { super(...(a as [])); } static now() { return Date.parse("2027-01-02T12:00:00-03:00"); } });
      expect(w.__prazoAte).toBe(texto);
      document.body.innerHTML = corpoDe(HTML);
      const s = [...HTML.matchAll(/<script>(try \{ if \(window\.__prazoAte\)[^\n]*?)<\/script>/g)].map((m) => m[1]);
      expect(s).toHaveLength(2); expect(s[0]).toBe(s[1]); // logo depois das faixas e logo depois do cartão: a data não pisca
      new Function("window", "document", s[0])(w, document);
      expect([...document.querySelectorAll("[data-so-prazo]")].map((e) => sp(e.textContent))).toEqual([`OFERTA DE ANO NOVO ✨Vitalício de R$ 97,90 por R$ 27,90 · só até ${texto}`, `Ano Novo ✨ · até ${texto}`, `De R$ 97,90 por ano Só até ${texto}`]);
    }
  });
  it("a prévia do dono (?prazo=) funciona com a chave desligada, fica na aba, sai com ?prazo=auto e marca a visita como forçada", () => {
    const off = script, agora = "2026-12-27T10:00:00-03:00", landing = () => ({ org_stripe: "on" });
    const d = rodar("/organizar?prazo=depois", { fonte: off, agora, id: ID_19, landing: landing() });
    expect(d).toMatchObject({ attrs: { "data-p34": "on" }, L: { preco_org: "3490", preco_org_forcado: true }, ss: { "lp-prazo": "depois" } });
    expect(rodar("/organizar", { fonte: off, agora, id: ID_19, sessao: { ...d.ss }, landing: landing() }).attrs).toEqual({ "data-p34": "on" });
    expect(rodar("/organizar?prazo=auto", { fonte: off, agora, id: ID_27, sessao: { ...d.ss }, landing: landing() })).toMatchObject({ attrs: { "data-p27": "on" }, ss: {} });
    for (const p of ["antes", "ultimo"]) expect(rodar(`/organizar?prazo=${p}&ano-novo=1`, { fonte: off, agora, id: ID_19 })).toMatchObject({ attrs: { "data-p27": "on", "data-ano-novo": "on", "data-prazo": p }, L: { preco_org: "2790", preco_org_forcado: true } });
    for (const p of ["lixo", ""]) expect(rodar(`/organizar?prazo=${p}`, { fonte: off, agora, id: ID_27 }).attrs).toEqual({ "data-p27": "on" });
    for (const url of ["/oferta?prazo=depois", "/simples?prazo=depois", "/tudo?prazo=depois", "/vida?prazo=ultimo"]) expect(rodar(url, { fonte: off, agora, landing: landing() }).attrs).toEqual({});
  });
  it("a linha de 34,90 do servidor existe e a de 27,90 não mudou; antes do dia, o preço novo não aparece em lugar nenhum", () => {
    expect(OFERTAS_STRIPE.org34).toMatchObject({ pagina: "org34", centavos: 3490, idem: "org34", parcelasMax: 1, offer: "ST_org34" });
    expect(OFERTAS_STRIPE.org34.aceitaTambem).toBeUndefined();
    expect(OFERTAS_STRIPE.p2027).toMatchObject({ centavos: 2790, idem: "p2027" });
    const d = document.createElement("div"); d.innerHTML = corpoDe(HTML);
    const textos = [...d.querySelectorAll("[data-so-prazo], [data-so-ultimo]")].map((e) => sp(e.textContent));
    expect(textos).toEqual(["OFERTA DE ANO NOVO ✨Vitalício de R$ 97,90 por R$ 27,90 · só até o último dia", "PROMOÇÃO DE ANO NOVO ✨Vitalício de R$ 97,90 por R$ 27,90 · só até 01/01", "Ano Novo ✨ · até o último dia", "Último dia ⏰", "De R$ 97,90 por ano Só até o último dia", "De R$ 97,90 por ano Só até meia-noite"]);
    // escondidos por padrão: sem esta regra, as faixas da data apareceriam pra todo mundo
    expect(HTML).toContain("[data-so-prazo], [data-so-ultimo] { display: none !important; }");
  });
  it("sem esperar o landing.js: com html[data-p34] o HTML já troca 27,90 por 34,90; sem ele, não encosta em nada", () => {
    const s = HTML.match(/<script>(if \(document\.documentElement\.getAttribute\("data-p34"\) === "on"\) \{[^\n]*?)<\/script>/)![1]; // o do fim do body (o da faixa do topo não tem a chave)
    for (const p34 of [false, true]) {
      document.documentElement.toggleAttribute("data-p34", false);
      if (p34) document.documentElement.setAttribute("data-p34", "on");
      document.body.innerHTML = corpoDe(HTML);
      const antes = document.body.innerHTML;
      new Function("document", s)(document);
      if (p34) {
        const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) expect(n.nodeValue).not.toContain("27,90");
        expect(document.getElementById("lp-pagar-txt")!.textContent).toBe("Pagar R$ 34,90 no Pix");
      }
      else expect(document.body.innerHTML).toBe(antes);
    }
    document.documentElement.removeAttribute("data-p34");
  });
});

describe("a página com a data e a de R$ 34,90", { timeout: 180000 }, () => {
  it("o link de Ano Novo antes do último dia: a data na faixa, no selo e na linha do cartão; o resto é a página de Ano Novo", async () => {
    await abrirPagina("anonovo");
    const semData = visivel();
    await abrirPagina("prazo");
    const t = visivel();
    const esperado = semData.replace("Vitalício de R$ 97,90 por R$ 27,90 · paga uma vez", "Vitalício de R$ 97,90 por R$ 27,90 · só até o último dia").replace("Oferta de Ano Novo ✨", "Ano Novo ✨ · até o último dia").replace("De R$ 97,90 por ano Agora", "De R$ 97,90 por ano Só até o último dia");
    expect(esperado.match(/o último dia/g)).toHaveLength(3);
    expect(t).toBe(esperado);
    for (const e of eventos().filter((x) => x.nome.startsWith("landing_"))) expect(e).toMatchObject({ pagina: "anonovo", preco_org: 2790, prazo: "antes" });
  });
  it("o último dia, com e sem o link de Ano Novo: a faixa, o selo e a linha do cartão dizem que acaba hoje; 27,90 em tudo; nenhuma outra faixa", async () => {
    for (const visita of ["ultimo", "ultimoano"] as const) {
      await abrirPagina(visita);
      const t = visivel();
      expect(t, visita).toContain("PROMOÇÃO DE ANO NOVO ✨ Vitalício de R$ 97,90 por R$ 27,90 · só até 01/01");
      expect(sp(textoVisivel(document.querySelector(".lp-card-faixa")!)), visita).toBe("Último dia ⏰ pagamento único");
      expect(sp(textoVisivel(document.querySelector("#lp-card")!)), visita).toContain("De R$ 97,90 por ano Só até meia-noite Pra sempre por R$ 27,90");
      expect(t, visita).not.toMatch(/34,90|19,90|só hoje|Oferta especial|ACESSO VITALÍCIO|Oferta de ano novo|Natal/i);
      expect([...document.querySelectorAll(".lp-promo")].filter((el) => textoVisivel(el).trim()), visita).toHaveLength(1);
      expect(sp(textoVisivel(document.getElementById("lp-pagar")!)), visita).toBe("Pagar R$ 27,90 no Pix");
    }
  });
  it("depois: a página de sempre a R$ 34,90 em todo lugar; nenhum 27,90 nem 19,90, nem oferta com data", async () => {
    await abrirPagina("hoje");
    const hoje = visivel();
    await abrirPagina("34");
    const t = visivel();
    expect(t).toBe(hoje.replace(/19,90/g, "34,90"));
    expect(t).not.toMatch(/27,90|19,90|último dia|ano novo|natal/i);
    expect(sp(textoVisivel(document.getElementById("lp-fixo")!))).toBe("Quero organizar tudo · R$ 34,90");
  });
  it("o pagamento a 34,90: pedido 'org34' com ref trintaquatro-<uuid>, Pix de 3490, Purchase 34,90; no cartão também; eventos com preco_org 3490", async () => {
    for (const metodo of ["pix", "card"] as const) {
      zerarSrv();
      await abrirPagina("34");
      await abrirCamada();
      expect(sp(document.querySelector("#oc")!.textContent)).not.toMatch(/27,90|19,90|67,90/);
      if (metodo === "card") (document.querySelector('[data-metodo="card"]') as HTMLButtonElement).click();
      expect(sp(pagar().textContent)).toBe(metodo === "pix" ? "Gerar Pix de R$ 34,90" : "Pagar R$ 34,90");
      pagar().click();
      if (metodo === "pix") await vi.waitFor(() => { if (!document.querySelector('[data-testid="oferta-pix"]')) throw new Error("sem pix"); }, { timeout: 30000, interval: 20 });
      const c = criadas.at(-1)!, pi = [...srv.pis.values()].at(-1)!;
      expect(criadas.every((x) => x.pagina === "org34")).toBe(true);
      expect(String(c.ref)).toMatch(/^trintaquatro-[0-9a-f]{8}-/);
      expect(String(c.ref).length).toBeLessThanOrEqual(64);
      expect(pi).toMatchObject({ amount: 3490, pagina: "org34", ref: c.ref });
      if (metodo === "pix") expect(JSON.parse(localStorage.getItem("landing-pix-stripe-v1")!)).toMatchObject({ ref: c.ref, pi: pi.id, pagina: "org34" });
      pi.status = "succeeded";
      await esperarPago();
      expect(fbq).toHaveBeenCalledWith("track", "Purchase", expect.objectContaining({ value: 34.9, currency: "BRL" }), { eventID: pi.id });
      expect(gtag.mock.calls.filter((x) => x[1] === "conversion")).toEqual([["event", "conversion", expect.objectContaining({ value: 34.9, transaction_id: pi.id })]]);
      for (const n of ["InitiateCheckout", "ViewContent"]) { expect(doFbq(n).length, n).toBeGreaterThan(0); for (const x of doFbq(n)) expect(x[2].value, n).toBe(34.9); }
      for (const e of eventos().filter((x) => x.nome.startsWith("landing_"))) expect(e).toMatchObject({ pagina: "organizar", preco_org: 3490, preco_org_termometro: false, preco_org_forcado: false });
      await paginaSumiu();
    }
  });
  it("em produção: o servidor que não conhece a linha nova (ou devolve outro valor) → nada é cobrado", async () => {
    for (const [resp, para] of [[{ amount: 2790, pagina: "p2027" }, true], [{ amount: 2790, pagina: "org34" }, true], [{ amount: 6790, pagina: "oferta" }, true], [{ amount: 3490, pagina: "org34" }, false]] as const) {
      await dormir(20); vi.resetModules(); sessionStorage.clear(); document.body.innerHTML = "";
      const evs: Array<[string, Record<string, unknown> | undefined]> = [], confirmPixPayment = vi.fn(async () => ({ paymentIntent: { id: "pi_x", status: "requires_action" } }));
      Object.assign(window as unknown as Record<string, unknown>, { __stripeFalso: { ...stripeFalso, confirmPixPayment }, __ofertaApi: { ...api, criar: async () => ({ ok: true, clientSecret: "pi_x_secret_abc", pi: "pi_x", currency: "brl", status: "requires_payment_method", ...resp }) } });
      const m = await import("@/landing/stripe-checkout"); m._zerar();
      await m.abrirCheckout({ pk: "pk_test_EXEMPLO123", precoCentavos: 3490, pagina: "org34", storagePrefix: "trintaquatro", prefixoRef: "trintaquatro", parcelasMax: 1, producao: true, evento: (n: string, x?: Record<string, unknown>) => { evs.push([n, x]); }, pixel: () => {}, atrib: {}, sessao: "s", aparelho: "a", urlChegada: "/organizar", fbclid: null, emailInicial: "ana@exemplo.com" } as never);
      await formularioPronto();
      pagar().click();
      await dormir(300);
      expect(evs.some(([n, x]) => n === "landing_erro" && x?.onde === "stripe_preco_divergente"), JSON.stringify(resp)).toBe(para);
      expect(confirmPixPayment.mock.calls.length > 0, JSON.stringify(resp)).toBe(!para);
      m._zerar();
    }
  });
  /** gera um Pix de 27,90 no último dia e abre a página em outra aba, já no dia seguinte (a 34,90) */
  async function viradaComPix(visita: "ultimo" | "ultimoano") {
    zerarSrv();
    await abrirPagina(visita);
    await gerarPix();
    const velho = [...srv.pis.values()][0];
    expect(velho).toMatchObject({ amount: 2790, pagina: "p2027" });
    await paginaSumiu();
    await abrirPagina("34", { outraAba: true });
    await vi.waitFor(() => { if (!eventos().some((e) => e.nome === "landing_stripe_volta")) throw new Error("sem volta"); }, { timeout: 30000, interval: 50 });
    criadas = [];
    return velho;
  }
  it("o Pix de 27,90 gerado no último dia ainda vale depois da virada: a faixa diz que ele está esperando e o Pagar abre o MESMO Pix; pago, a página reconhece", async () => {
    for (const [visita, prefixo] of [["ultimo", "vintesete"], ["ultimoano", "anonovo"]] as const) {
      const velho = await viradaComPix(visita);
      expect(eventos().find((e) => e.nome === "landing_stripe_volta"), visita).toMatchObject({ estado: "esperando" });
      expect(eventos().find((e) => e.nome === "landing_stripe_volta")).not.toHaveProperty("outro_preco");
      await vi.waitFor(() => { if (!faixaPix()) throw new Error("sem a faixa"); }, { timeout: 30000, interval: 50 });
      expect(sp(faixaPix()!.textContent), visita).toContain("R$ 27,90");
      expect(sp(faixaPix()!.textContent), visita).not.toContain("34,90");
      expect(sessionStorage.getItem(`${prefixo}-stripe-ref`), visita).toBe(velho.ref);
      (document.getElementById("lp-pagar") as HTMLButtonElement).click();
      await vi.waitFor(() => { if (!document.querySelector('[data-testid="oferta-pix"]')) throw new Error("sem o pix"); }, { timeout: 30000, interval: 20 });
      expect([...srv.pis.values()], visita).toHaveLength(1); // nenhum pedido novo
      expect(criadas.every((c) => c.pagina === "p2027" && c.ref === velho.ref), visita).toBe(true);
      expect(sp(document.querySelector("#oc")!.textContent), visita).not.toContain("34,90");
      velho.status = "succeeded";
      await esperarPago();
      expect(fbq, visita).toHaveBeenCalledWith("track", "Purchase", expect.objectContaining({ value: 27.9, currency: "BRL" }), { eventID: velho.id });
      await paginaSumiu();
    }
  });
  it("sem abrir a camada: se ela pagar o Pix de 27,90 no banco, a página de 34,90 vira 'você já tem o CORE'", async () => {
    const velho = await viradaComPix("ultimo");
    velho.status = "succeeded";
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => { if (!document.querySelector('[data-testid="pos-tela-cheia"] [data-testid="pos-compra"]')) throw new Error("sem o pronto"); }, { timeout: 30000, interval: 50 });
    await paginaSumiu();
  });
  it("venceu com a página aberta: a faixa some e o pedido novo é o da página, a 34,90", async () => {
    const velho = await viradaComPix("ultimo");
    await vi.waitFor(() => { if (!faixaPix()) throw new Error("sem a faixa"); }, { timeout: 30000, interval: 50 });
    velho.status = "canceled";
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => { if (faixaPix()) throw new Error("a faixa ficou"); }, { timeout: 30000, interval: 50 });
    await gerarPix();
    expect(criadas.every((c) => c.pagina === "org34")).toBe(true);
    expect([...srv.pis.values()].map((p) => p.amount)).toEqual([2790, 3490]);
    await paginaSumiu();
  });
  it("com outro e-mail: o Pix guardado não reabre e o pedido novo é o da página, a 34,90", async () => {
    const velho = await viradaComPix("ultimo");
    await vi.waitFor(() => { if (!faixaPix()) throw new Error("sem a faixa"); }, { timeout: 30000, interval: 50 });
    await gerarPix("bia@exemplo.com");
    expect(criadas.every((c) => c.pagina === "org34" && c.ref !== velho.ref)).toBe(true);
    expect([...srv.pis.values()].map((p) => p.amount)).toEqual([2790, 3490]);
    await paginaSumiu();
  });
  it("27/12: Pix de 27,90 com mais de 35 min não reabre depois da virada, nem com a conferência fora do ar: o pedido novo é a 34,90", async () => {
    zerarSrv();
    await abrirPagina("ultimo");
    await gerarPix();
    await paginaSumiu();
    const status = api.status, relogio = Date.now.bind(Date);
    let perguntas = 0;
    api.status = async () => { perguntas++; throw new Error("rede"); };
    const agora = vi.spyOn(Date, "now").mockImplementation(() => relogio() + 40 * 60e3);
    try {
      await abrirPagina("34", { outraAba: true });
      await vi.waitFor(() => { if (!perguntas) throw new Error("não perguntou"); }, { timeout: 30000, interval: 20 });
      await dormir(100);
      expect(faixaPix()).toBeNull();
      criadas = [];
      await gerarPix();
      expect(criadas.every((c) => c.pagina === "org34")).toBe(true);
      expect([...srv.pis.values()].map((x) => x.amount)).toEqual([2790, 3490]);
      await paginaSumiu();
    } finally { api.status = status; agora.mockRestore(); }
  });
  it("27/12: a aba dormiu mais de 35 min com a faixa na tela: na volta pergunta uma última vez e a faixa do Pix vencido some", async () => {
    const velho = await viradaComPix("ultimo");
    await vi.waitFor(() => { if (!faixaPix()) throw new Error("sem a faixa"); }, { timeout: 30000, interval: 50 });
    const relogio = Date.now.bind(Date), agora = vi.spyOn(Date, "now").mockImplementation(() => relogio() + 40 * 60e3);
    try {
      velho.status = "canceled";
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.waitFor(() => { if (faixaPix()) throw new Error("a faixa ficou"); }, { timeout: 30000, interval: 50 });
    } finally { agora.mockRestore(); }
    await paginaSumiu();
  });
  it("27/12: Pix guardado sem o e-mail (só o cookie): 'Ver meu Pix' abre o MESMO Pix, mesmo com outro e-mail no campo", async () => {
    zerarSrv();
    await abrirPagina("ultimo");
    await gerarPix();
    const velho = [...srv.pis.values()][0];
    await paginaSumiu();
    const g = JSON.parse(localStorage.getItem("landing-pix-stripe-v1")!); delete g.email; localStorage.setItem("landing-pix-stripe-v1", JSON.stringify(g));
    await abrirPagina("34", { outraAba: true });
    await vi.waitFor(() => { if (!faixaPix()) throw new Error("sem a faixa"); }, { timeout: 30000, interval: 50 });
    campo().value = "outra@exemplo.com"; campo().dispatchEvent(new Event("input"));
    (faixaPix()!.querySelector("button") as HTMLButtonElement).click();
    await vi.waitFor(() => { if (!document.querySelector('[data-testid="oferta-pix"]')) throw new Error("sem o pix"); }, { timeout: 30000, interval: 20 });
    expect([...srv.pis.values()]).toHaveLength(1);
    expect([...srv.pis.values()][0].id).toBe(velho.id);
    await paginaSumiu();
  });
  /** depois da virada, reabre o Pix de 27,90 e fecha a janela (o pedido da visita ainda é o de 27,90) */
  async function reabreEFecha() {
    const velho = await viradaComPix("ultimo");
    await vi.waitFor(() => { if (!faixaPix()) throw new Error("sem a faixa"); }, { timeout: 30000, interval: 50 });
    await pagarDeNovo("ana@exemplo.com");
    await vi.waitFor(() => { if (!document.querySelector('[data-testid="oferta-pix"]')) throw new Error("sem o pix"); }, { timeout: 30000, interval: 20 });
    expect([...srv.pis.values()]).toHaveLength(1);
    (document.querySelector("#oc-x") as HTMLElement).click();
    await vi.waitFor(() => { if (!(document.getElementById("oc") as HTMLElement).hidden) throw new Error("não fechou"); }, { timeout: 30000, interval: 20 });
    criadas = [];
    return velho;
  }
  async function pagarDeNovo(email: string) {
    campo().value = email; campo().dispatchEvent(new Event("input"));
    (document.getElementById("lp-pagar") as HTMLButtonElement).click();
    await vi.waitFor(() => { const oc = document.getElementById("oc") as HTMLElement | null; if (!oc || oc.hidden) throw new Error("não abriu"); }, { timeout: 30000, interval: 20 });
  }
  it("27/12: reabriu o Pix de 27,90 depois da virada, fechou e trocou o e-mail: o pedido novo é o da página, a 34,90", async () => {
    const velho = await reabreEFecha();
    await gerarPix("bia@exemplo.com");
    expect(criadas.length).toBeGreaterThan(0);
    expect(criadas.every((c) => c.pagina === "org34" && c.ref !== velho.ref)).toBe(true);
    expect([...srv.pis.values()].map((x) => x.amount)).toEqual([2790, 3490]);
    expect(sp(document.querySelector("#oc")!.textContent)).not.toContain("27,90");
    await paginaSumiu();
  });
  it("27/12: reabriu, fechou e tocou em Pagar com o MESMO e-mail: é o mesmo Pix de 27,90, nenhum pedido novo", async () => {
    const velho = await reabreEFecha();
    await pagarDeNovo("ana@exemplo.com");
    await vi.waitFor(() => { if (!document.querySelector('[data-testid="oferta-pix"]')) throw new Error("sem o pix"); }, { timeout: 30000, interval: 20 });
    expect([...srv.pis.values()].map((x) => x.id)).toEqual([velho.id]);
    velho.status = "succeeded";
    await esperarPago();
    expect(fbq).toHaveBeenCalledWith("track", "Purchase", expect.objectContaining({ value: 27.9, currency: "BRL" }), { eventID: velho.id });
    await paginaSumiu();
  });
  it("27/12: reabriu, fechou e só voltou a tocar em Pagar com o Pix já vencido: o pedido novo é o da página, a 34,90", async () => {
    await reabreEFecha();
    const relogio = Date.now.bind(Date), agora = vi.spyOn(Date, "now").mockImplementation(() => relogio() + 40 * 60e3);
    try {
      await gerarPix();
      expect(criadas.length).toBeGreaterThan(0);
      expect(criadas.every((c) => c.pagina === "org34")).toBe(true);
      expect([...srv.pis.values()].map((x) => x.amount)).toEqual([2790, 3490]);
    } finally { agora.mockRestore(); }
    await paginaSumiu();
  });
});

/* ───────── 5d. 29/12: a página como está (os dois <script> do <head>, sem trocar chave nenhuma) ───────── */
describe("29/12: a data fica até o último dia e o preço não sobe no dia seguinte", { timeout: 120000 }, () => {
  const NATAL_NO_AR = HTML.match(RE_NATAL_BLOCO)![0].match(/<script>([\s\S]*?)<\/script>/)![1];
  /** os dois na ordem da página; `sessao` = o que a aba já guardou */
  const chegar = (url: string, agora: string, id: string | null, sessao: Guarda = {}) => {
    const a = rodar(url, { agora, id, sessao: { ...sessao }, landing: { org_stripe: "on" }, fonte: NATAL_NO_AR });
    const b = rodar(url, { agora, id, sessao: a.ss, landing: a.L, natal: a.attrs["data-natal"] === "on", fonte: NO_AR });
    return { attrs: b.attrs, L: b.L! };
  };
  const ATE_O_FIM = ["2026-12-29T14:30:00-03:00", "2026-12-31T23:59:50-03:00", "2027-01-01T00:00:10-03:00", "2027-01-01T23:59:50-03:00"];
  const DEPOIS = ["2027-01-02T00:00:10-03:00", "2027-01-04T12:00:00-03:00", "2027-01-05T12:00:00-03:00", "2027-01-31T23:59:50-03:00", "2027-02-01T00:00:10-03:00", "2027-06-01T12:00:00-03:00"];
  const LINKS = ["/organizar", "/organizar?utm_content=7", "/organizar?ano-novo=1", "/organizar?natal=1", "/organizar?bf=1", "/organizar?preco27=27", "/organizar?preco27=19"];
  const ABAS: Guarda[] = [{}, { "lp-ano-novo": "1" }, { "lp-natal": "1" }, { "lp-preco27": "27" }, { "lp-preco27": "19" }];
  it("em qualquer dia, link, aba e aparelho: 27,90 na linha de sempre, nunca 19,90 nem 34,90, e ninguém na conta do sorteio", () => {
    for (const agora of [...ATE_O_FIM, ...DEPOIS]) for (const url of LINKS) for (const id of [ID_19, ID_27, null]) for (const sessao of ABAS) {
      const { attrs, L } = chegar(url, agora, id, sessao), onde = `${agora} ${url} ${JSON.stringify(sessao)}`;
      expect(attrs["data-p34"], onde).toBeUndefined();
      expect([attrs["data-p27"], attrs["data-natal"]].filter(Boolean), onde).toEqual(["on"]);
      if (!attrs["data-natal"]) expect(L, onde).toMatchObject({ preco_org: "2790", preco_org_termometro: false });
    }
  });
  it("até 31/12 a data só no link de Ano Novo; em 01/01 o último dia em todo link", () => {
    for (const id of [ID_19, ID_27, null]) {
      for (const agora of ATE_O_FIM.slice(0, 2)) {
        expect(chegar("/organizar", agora, id).attrs, agora).toEqual({ "data-p27": "on", "data-prazo": "antes" });
        expect(chegar("/organizar?ano-novo=1", agora, id).attrs, agora).toEqual({ "data-p27": "on", "data-ano-novo": "on", "data-prazo": "antes" });
      }
      for (const agora of ATE_O_FIM.slice(2)) for (const url of LINKS) expect(chegar(url, agora, id).attrs, `${agora} ${url}`).toMatchObject({ "data-p27": "on", "data-prazo": "ultimo" });
    }
  });
  it("de 02/01 em diante: nenhuma data, nem pela aba nem pela prévia velha; a faixa de Ano Novo sem prazo só no link dela e até 31/01", () => {
    for (const agora of DEPOIS) for (const id of [ID_19, ID_27, null]) {
      const dia = new Date(Date.parse(agora) - 3 * 3600e3).toISOString().slice(0, 10);
      for (const url of ["/organizar", "/organizar?natal=1", "/organizar?prazo=ultimo", "/organizar?prazo=antes"]) for (const sessao of [{}, { "lp-prazo": "ultimo" }, { "lp-prazo": "antes" }] as Guarda[])
        expect(chegar(url, agora, id, sessao).attrs, `${agora} ${url}`).toEqual({ "data-p27": "on" });
      expect(chegar("/organizar?ano-novo=1", agora, id).attrs, agora).toEqual(dia <= "2027-01-31" ? { "data-p27": "on", "data-ano-novo": "on" } : { "data-p27": "on" });
      expect(chegar("/organizar", agora, id).L).not.toHaveProperty("prazo");
    }
  });
  it("a prévia ?prazo=depois segue mostrando e cobrando R$ 34,90, marcada como forçada; ?prazo=auto desfaz", () => {
    for (const agora of [...ATE_O_FIM, ...DEPOIS]) {
      expect(chegar("/organizar?prazo=depois", agora, ID_27)).toEqual({ attrs: { "data-p34": "on" }, L: { org_stripe: "on", preco_org: "3490", preco_org_termometro: false, preco_org_forcado: true } });
      expect(chegar("/organizar?prazo=auto", agora, ID_27, { "lp-prazo": "depois" }).attrs["data-p34"]).toBeUndefined();
    }
  });
  it("a aba aberta desde antes da meia-noite: em 02/01 a faixa com data sai sozinha (pelo relógio ou ao voltar pra aba) e o preço fica", () => {
    /** a página viva: o relógio anda, e a página ouve a volta pra aba */
    const abrir = (url: string, em: string) => {
      const relogio = { agora: Date.parse(em) }, attrs: Guarda = {}, faixa = { textContent: "" }, ouve: Record<string, () => void> = {}, tiques = new Set<() => void>();
      const DateVivo = class extends Date { constructor(...a: unknown[]) { super(...(a as [])); } static now() { return relogio.agora; } };
      const guarda = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
      const document = { cookie: "", documentElement: { getAttribute: (k: string) => attrs[k] ?? null, setAttribute: (k: string, v: string) => { attrs[k] = v; }, removeAttribute: (k: string) => { delete attrs[k]; } }, getElementById: (id: string) => (id === "lp-promo-data" ? faixa : null), addEventListener: (n: string, f: () => void) => { ouve[n] = f; } };
      const window = { __landing: { org_stripe: "on" } as Record<string, unknown>, addEventListener: (n: string, f: () => void) => { ouve[n] = f; } };
      const u = new URL(url, "https://www.coreaplicativo.com.br");
      new Function("location", "document", "window", "sessionStorage", "localStorage", "URLSearchParams", "Date", "setInterval", "clearInterval", NO_AR)({ pathname: u.pathname, search: u.search }, document, window, guarda, guarda, URLSearchParams, DateVivo, (f: () => void) => { tiques.add(f); return f; }, (f: () => void) => tiques.delete(f));
      return { attrs, faixa, ouve, tiques, L: window.__landing, vai: (t: string) => { relogio.agora = Date.parse(t); } };
    };
    for (const url of ["/organizar", "/organizar?ano-novo=1"]) for (const [em, prazo] of [["2027-01-01T23:50:00-03:00", "ultimo"], ["2026-12-31T23:50:00-03:00", "antes"]]) for (const como of ["relogio", "visibilitychange", "pageshow"]) {
      const p = abrir(url, em), acorda = () => (como === "relogio" ? [...p.tiques].forEach((f) => f()) : p.ouve[como]());
      p.vai("2027-01-01T23:59:59-03:00"); acorda();
      expect([p.attrs["data-prazo"], p.faixa.textContent, p.tiques.size], `${url} ${em} ${como}`).toEqual([prazo, "", 1]);
      p.vai("2027-01-02T00:00:05-03:00"); acorda();
      expect(p.attrs, `${url} ${em} ${como}`).toEqual(url.includes("ano-novo") ? { "data-p27": "on", "data-ano-novo": "on" } : { "data-p27": "on" });
      expect([p.faixa.textContent, p.tiques.size, p.L.preco_org]).toEqual([", 02/01", 0, "2790"]);
    }
    expect(abrir("/organizar?prazo=ultimo", "2026-12-29T15:00:00-03:00").tiques.size).toBe(0); // a prévia não se mexe sozinha
    expect(abrir("/organizar", "2027-01-02T00:00:05-03:00").tiques.size).toBe(0); // sem data na faixa, nada pra vigiar
  });
});

/* ───────── 6. as outras páginas do vitalício ───────── */
describe("/tudo, /planner e /dia: 27,90 pela mesma linha do servidor", { timeout: 60000 }, () => {
  const paginas = [["tudo", "mountPayment"], ["planner", "mountPayment"], ["dia", "openPayment"]] as const;
  it("o pedido de cada uma: 2790, pagina 'p2027', ref com o nome da página, chave nova na aba (o pedido velho de 19,90 não é reaproveitado)", async () => {
    for (const [nome, abre] of paginas) {
      vi.resetModules();
      sessionStorage.clear();
      for (const a of ["data-oferta", "data-topo", "data-cedo"]) document.documentElement.removeAttribute(a);
      const abrirCheckout = vi.fn(async () => {});
      vi.doMock("@/landing/stripe-checkout", () => ({ abrirCheckout }));
      try {
        const m = (nome === "tudo" ? await import("@/tudo/payment") : nome === "planner" ? await import("@/planner/payment") : await import("@/dia/payment")) as unknown as Record<string, (el?: HTMLElement) => Promise<void>>;
        await m[abre](nome === "dia" ? undefined : document.createElement("div"));
        const o = (abrirCheckout.mock.calls as unknown as Array<[Record<string, unknown>]>)[0][0];
        expect(o, nome).toMatchObject({ precoCentavos: 2790, pagina: "p2027", prefixoRef: nome, parcelasMax: 1 });
        expect(OFERTAS_STRIPE[String(o.pagina)].centavos, nome).toBe(o.precoCentavos); // o valor que o servidor cobra = o da página
        expect(o.storagePrefix, nome).toBe(nome === "dia" ? "dia27-qa" : "tudo27-qa");
      } finally { vi.doUnmock("@/landing/stripe-checkout"); }
    }
  });
  it("na publicação: quem tinha um pedido de 19,90 nesta aba (chaves velhas) recebe um pedido NOVO de 2790; o velho não é tocado", async () => {
    for (const [nome, abre] of paginas) {
      await dormir(20);
      vi.resetModules();
      sessionStorage.clear(); criadas = []; zerarSrv();
      for (const a of ["data-oferta", "data-topo", "data-cedo"]) document.documentElement.removeAttribute(a);
      const antiga = nome === "dia" ? "dia-qa" : "tudo19-qa", velha = "0f0f0f0f-1111-4222-8333-444455556666";
      sessionStorage.setItem(`${antiga}-stripe-ref`, velha);
      sessionStorage.setItem(`${antiga}-stripe-pi`, JSON.stringify({ ref: velha, pi: "pi_velho" }));
      srv.pis.set("pi_velho", { id: "pi_velho", ref: velha, pagina: nome === "dia" ? "dia" : "tudo", amount: 1990, status: "requires_action", pix: true });
      document.body.innerHTML = '<div id="aqui"></div>';
      Object.assign(window as unknown as Record<string, unknown>, { __ofertaApi: api, __stripeFalso: stripeFalso });
      const m = (nome === "tudo" ? await import("@/tudo/payment") : nome === "planner" ? await import("@/planner/payment") : await import("@/dia/payment")) as unknown as Record<string, (el?: HTMLElement) => Promise<void>>;
      await m[abre](nome === "dia" ? undefined : document.getElementById("aqui")!);
      await vi.waitFor(() => { if (!criadas.length) throw new Error("sem pedido"); }, { timeout: 30000, interval: 20 });
      expect(criadas.every((c) => c.pagina === "p2027" && c.pi !== "pi_velho" && String(c.ref).startsWith(`${nome}-`)), nome).toBe(true);
      expect([...srv.pis.values()].map((x) => [x.pagina, x.amount]), nome).toEqual([[nome === "dia" ? "dia" : "tudo", 1990], ["p2027", 2790]]);
      expect(sessionStorage.getItem(`${antiga}-stripe-ref`), nome).toBe(velha);
      (await import("@/landing/stripe-checkout"))._zerar();
    }
  });
  it("nenhum 19,90 no texto das 3 (nem na descrição); o preço à vista é 27,90 e a âncora segue 97,90", () => {
    for (const [nome] of paginas) {
      const semComentario = readFileSync(resolve(raiz, `${nome}.html`), "utf8").replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
      expect(semComentario, nome).not.toContain("19,90");
      expect(semComentario, nome).toContain("27,90");
    }
    for (const nome of ["tudo", "planner", "dia"]) expect(readFileSync(resolve(raiz, `src/${nome}/payment.ts`), "utf8")).not.toMatch(/19\.9\b|1990[^,]/);
  });
});

/* ───────── 7. o painel (/vendas) ───────── */
describe("o cartão do /organizar no painel conta as vendas de 27,90 (linha p2027)", () => {
  const uuid = "2792f4af-1b2c-4d3e-8f90-a1b2c3d4e5f6";
  it("a página vem do começo da ref: vintesete → organizar, natal, anonovo, tudo (e a planner), dia; ref de sempre (uuid) ou desconhecida → nenhuma", () => {
    expect(["natal", "vintesete", "trintaquatro", "anonovo", "tudo", "planner", "dia"].map((p) => paginaDaRef(`${p}-${uuid}`))).toEqual(["natal", "organizar", "organizar", "anonovo", "tudo", "tudo", "dia"]);
    expect(funilOferta([], [{ pi: "pi_34", valor_cents: 3490, metodo: "pix", pagina: "org34" }], new Set(["pi_34"]), "organizar", new Map([["pi_34", `trintaquatro-${uuid}`]]))).toMatchObject({ pagaram: 1, receita: 34.9 });
    for (const r of [uuid, `abcdefab-${uuid}`, "constructor-1", "", null, undefined, 7]) expect(paginaDaRef(r)).toBeNull();
  });
  it("visitas dos dois preços + vendas dos dois preços no mesmo cartão; a de Natal, a do Ano Novo e a da /tudo ficam fora dele", () => {
    const ev = [...["a", "b", "c", "d"].map((sid) => ({ event_name: "landing_html", sid, pagina: "organizar" })), { event_name: "landing_html", sid: "n", pagina: "natal" }];
    const linhas = [["pi_19", 1990, "organizar", uuid], ["pi_27", 2790, "p2027", `vintesete-${uuid}`], ["pi_na", 2790, "p2027", `natal-${uuid}`], ["pi_an", 2790, "p2027", `anonovo-${uuid}`], ["pi_tu", 2790, "p2027", `tudo-${uuid}`], ["pi_20", 2790, "p2027", uuid]] as const;
    const vendas = linhas.map(([pi, valor_cents, pagina]) => ({ pi, valor_cents, metodo: "pix", pagina }));
    const ativos = new Set<string>(linhas.map((l) => l[0])), refs = new Map<string, string>(linhas.map((l) => [l[0], l[3]]));
    expect(funilOferta(ev, vendas, ativos, "organizar", refs)).toMatchObject({ visitas: 4, pagaram: 2, receita: 47.8, pix: 2 });
    expect(funilOferta(ev, vendas, ativos, "natal", refs)).toMatchObject({ visitas: 1, pagaram: 1, receita: 27.9 });
    expect(funilOferta(ev, vendas, ativos, "p2027", refs)).toMatchObject({ pagaram: 1 }); // a da /2027 (ref sem página) continua nela
    // sem as refs (a leitura falhou): como antes, só a de 19,90
    expect(funilOferta(ev, vendas, ativos, "organizar")).toMatchObject({ visitas: 4, pagaram: 1, receita: 19.9 });
    expect(funilOferta(ev, vendas, ativos)).toMatchObject({ visitas: 0, pagaram: 0 });
  });
});

/* ───────── 8. 28/12: o link de Natal com duas faixas (NATAL_DATA_DE_10) ───────── */
describe("28/12: metade dos aparelhos do link de Natal vê a faixa de Ano Novo com o último dia", { timeout: 180000 }, () => {
  const deDoHtml = Number(HTML.match(/var NATAL_DATA_DE_10 = (\d+);/)![1]);
  const doNatal = (de10: number) => { const f = HTML.match(RE_NATAL_BLOCO)![0].match(/<script>([\s\S]*?)<\/script>/)![1].replace(/var NATAL_DATA_DE_10 = \d+;/, `var NATAL_DATA_DE_10 = ${de10};`); expect(f).toContain(`= ${de10};`); return f; };
  const doPreco = NO_AR; // como está no ar, com o PRAZO dele
  /** os dois <script> do <head> na ordem da página */
  const cabeca = (url: string, o: { agora?: string; id?: string | null; cookie?: string; sessao?: Guarda; de10?: number } = {}) => {
    const agora = o.agora ?? "2026-12-28T12:00:00-03:00";
    const a = rodar(url, { ...o, agora, sessao: { ...o.sessao }, landing: { org_stripe: "on" }, fonte: doNatal(o.de10 ?? 5) });
    const b = rodar(url, { ...o, agora, sessao: a.ss, landing: a.L, natal: a.attrs["data-natal"] === "on", fonte: doPreco });
    return { attrs: b.attrs, L: b.L!, ss: b.ss };
  };
  const cabe = (id: string) => { let h = 5381; for (const c of `nat:${id}`) h = (Math.imul(h, 33) ^ c.charCodeAt(0)) >>> 0; return Math.floor((h * 10) / 4294967296); };
  const COM_DATA = ids.find((i) => cabe(i) < 5)!, COM_NATAL = ids.find((i) => cabe(i) >= 5)!;
  const FAIXA = { data: { "data-p27": "on", "data-ano-novo": "on", "data-prazo": "antes" }, natal: { "data-natal": "on" } };

  it("a chave: de 0 a 10; ligada, o preço novo e a data também estão ligados e o Natal acaba antes do último dia", () => {
    const cte = (n: string) => HTML.match(new RegExp(`var ${n} = "([^"]*)";`))![1];
    expect(deDoHtml).toBeGreaterThanOrEqual(0); expect(deDoHtml).toBeLessThanOrEqual(10);
    if (deDoHtml > 0) { expect([cte("NATAL"), cte("PRECO_27"), cte("PRAZO")]).toEqual(["on", "on", "on"]); expect(cte("NATAL_ATE") < cte("PRAZO_ATE")).toBe(true); }
  });
  it("metade e metade, sempre a mesma pro mesmo aparelho: em outra aba, em outro dia, pelo cookie e na volta do banco (sem o parâmetro)", () => {
    let n = 0;
    for (const id of [...ids, ...Array.from({ length: 6000 }, () => crypto.randomUUID() as string)]) {
      const r = cabeca("/organizar?natal=1&utm_content=9", { id }), braco = cabe(id) < 5 ? "data" : "natal";
      expect([r.L.braco_natal, r.L.preco_org_id, r.attrs], id).toEqual([braco, id, FAIXA[braco]]);
      if (braco === "data") n++;
    }
    expect(Math.abs(n / 12000 - 0.5)).toBeLessThan(0.02);
    for (const [id, braco] of [[COM_DATA, "data"], [COM_NATAL, "natal"]] as const) for (const agora of ["2026-12-28T01:30:00-03:00", "2026-12-31T23:59:50-03:00"]) {
      const r = cabeca("/organizar?natal=1", { id, agora });
      expect(r).toMatchObject({ attrs: FAIXA[braco], L: { braco_natal: braco } });
      expect(cabeca("/organizar?natal=1", { cookie: `outro=1; landing_device_id=${id}; fim=2`, agora })).toEqual(r);
      expect(cabeca("/organizar?utm_content=9", { id, agora, sessao: r.ss })).toEqual(r);
    }
  });
  it("o preço é o mesmo nas duas; nenhuma entra na conta do termômetro nem sai marcada como forçada", () => {
    expect(cabeca("/organizar?natal=1", { id: COM_DATA }).L).toEqual({ org_stripe: "on", preco_org_id: COM_DATA, braco_natal: "data", preco_org: "2790", preco_org_termometro: false, prazo: "antes" });
    expect(cabeca("/organizar?natal=1", { id: COM_NATAL }).L).toEqual({ org_stripe: "on", preco_org_id: COM_NATAL, braco_natal: "natal" });
  });
  it("sem o id do aparelho (ou com um estragado): a de Natal, fora da conta; sem o link de Natal, em qualquer endereço: nada muda", () => {
    for (const o of [{}, { id: "abc" }, { id: "tem espaço aqui" }, { cookie: "landing_device_id=%E0%A4%A" }]) expect(cabeca("/organizar?natal=1", o)).toMatchObject({ attrs: FAIXA.natal, L: { org_stripe: "on" } });
    for (const o of [{}, { id: "abc" }]) expect(cabeca("/organizar?natal=1", o).L).not.toHaveProperty("braco_natal");
    for (const url of ["/organizar", "/organizar?ano-novo=1", "/organizar?natal=0", "/oferta?natal=1", "/simples?natal=1"]) for (const id of [COM_DATA, COM_NATAL]) {
      const r = cabeca(url, { id });
      expect(r.L, url).not.toHaveProperty("braco_natal"); expect(r.L, url).not.toHaveProperty("preco_org_id");
      expect(r.attrs, url).toEqual(url === "/organizar?ano-novo=1" ? FAIXA.data : url.startsWith("/organizar") ? { "data-p27": "on", "data-prazo": "antes" } : {});
    }
  });
  it("acaba com o Natal: em 01/01 o último dia e em 02/01 a página sem data valem pros dois lados, sem o campo", () => {
    for (const id of [COM_DATA, COM_NATAL]) for (const sessao of [{}, { "lp-natal": "1" }] as Guarda[]) {
      const u = cabeca("/organizar?natal=1", { id, sessao, agora: "2027-01-01T00:00:10-03:00" });
      expect(u.attrs).toEqual({ "data-p27": "on", "data-prazo": "ultimo" }); expect(u.L).not.toHaveProperty("braco_natal");
      const d = cabeca("/organizar?natal=1", { id, sessao, agora: "2027-01-02T00:00:10-03:00" });
      expect(d.attrs).toEqual({ "data-p27": "on" }); expect(d.L).not.toHaveProperty("braco_natal");
    }
  });
  it("celular com o relógio atrasado: a de Natal a R$ 27,90, fora da conta", () => {
    for (const agora of ["2026-12-20T12:00:00-03:00", "2026-12-25T12:00:00-03:00", "2026-12-26T23:59:00-03:00"]) for (const id of [COM_DATA, COM_NATAL]) for (const de10 of [5, 10]) {
      const r = cabeca("/organizar?natal=1", { id, agora, de10 });
      expect(r.attrs, agora).toEqual(FAIXA.natal); expect(r.L).toEqual({ org_stripe: "on" });
    }
    expect(cabeca("/organizar?natal=1", { id: COM_DATA, agora: "2026-12-27T00:00:10-03:00" }).attrs).toEqual(FAIXA.data);
  });
  it("0 = a página de antes pra todo mundo, sem o campo; 10 = todo mundo com a data", () => {
    for (const id of [COM_DATA, COM_NATAL, null]) expect(cabeca("/organizar?natal=1", { id, de10: 0 })).toMatchObject({ attrs: FAIXA.natal });
    for (const id of [COM_DATA, COM_NATAL]) {
      expect(cabeca("/organizar?natal=1", { id, de10: 0 }).L).toEqual({ org_stripe: "on" });
      expect(cabeca("/organizar?natal=1", { id, de10: 10 })).toMatchObject({ attrs: FAIXA.data, L: { braco_natal: "data" } });
    }
  });
  it("a página com a data é a do link de Ano Novo, letra por letra; a outra é a de Natal; todo evento diz qual", async () => {
    await abrirPagina("prazo"); const anoNovo = visivel();
    await abrirPagina("nataldata"); const data = visivel(), evData = eventos().filter((x) => x.nome.startsWith("landing_"));
    await abrirPagina("natal"); const natal = visivel(), evAntes = eventos().filter((x) => x.nome.startsWith("landing_")).map(semVolateis);
    await abrirPagina("natalnatal"); const doisLados = visivel(), evNatal = eventos().filter((x) => x.nome.startsWith("landing_"));
    expect(data).toBe(anoNovo); expect(data).toContain("só até o último dia"); expect(data).not.toMatch(/natal/i);
    expect(doisLados).toBe(natal); expect(doisLados).toContain("PROMOÇÃO DE NATAL"); expect(doisLados).not.toMatch(/só até|ano novo/i);
    expect(evData.length).toBeGreaterThan(0);
    for (const e of evData) expect(e).toMatchObject({ pagina: "anonovo", preco_org: 2790, prazo: "antes", braco_natal: "data" });
    for (const e of evNatal) expect(e).toMatchObject({ pagina: "natal", braco_natal: "natal" });
    expect(evAntes.some((e) => "braco_natal" in e)).toBe(false);
    expect(evNatal.map(semVolateis).map(({ braco_natal: _b, ...e }) => e)).toEqual(evAntes);
  });
  it("o pagamento: o mesmo pedido de R$ 27,90 (linha p2027) nas duas; a ref segue a faixa; o evento do Pix e o do pago dizem o lado", async () => {
    for (const [visita, ref, braco] of [["nataldata", /^anonovo-[0-9a-f]{8}-/, "data"], ["natalnatal", /^natal-[0-9a-f]{8}-/, "natal"]] as const) {
      zerarSrv();
      await abrirPagina(visita);
      await gerarPix();
      const c = criadas.at(-1)!, pi = [...srv.pis.values()].at(-1)!;
      expect(c.pagina).toBe("p2027"); expect(String(c.ref)).toMatch(ref); expect(pi.amount).toBe(2790);
      pi.status = "succeeded";
      await esperarPago();
      expect(fbq).toHaveBeenCalledWith("track", "Purchase", expect.objectContaining({ value: 27.9 }), { eventID: pi.id });
      const nomes = eventos().filter((x) => x.nome.startsWith("landing_"));
      for (const n of ["landing_stripe_pix_gerado", "landing_stripe_pago"]) expect(nomes.some((e) => e.nome === n && e.braco_natal === braco), `${visita} ${n}`).toBe(true);
      expect(nomes.every((e) => e.braco_natal === braco)).toBe(true);
    }
  });
  it("o Instagram apaga o guardado: o aparelho volta ao sair da página e a recarga cai no MESMO lado", async () => {
    for (const [visita, id] of [["nataldata", COM_DATA], ["natalnatal", COM_NATAL]] as const) {
      await abrirPagina(visita, { idDoHead: id });
      expect(localStorage.getItem("landing-device-id")).toBe(id);
      apagarTudo();
      window.dispatchEvent(new Event("pagehide"));
      expect(localStorage.getItem("landing-device-id"), visita).toBe(id);
      expect(document.cookie, visita).toContain(`landing_device_id=${id}`);
    }
  });
});

/* ───────── 9. 29/12: metade dos aparelhos novos que chegam por anúncio sem preço vê R$ 34,90 (TESTE_34) ───────── */
describe("29/12, TESTE_34: metade dos aparelhos novos dos anúncios sem preço vê a página de R$ 34,90", { timeout: 180000 }, () => {
  const doScript = (re: RegExp) => HTML.match(re)![0].match(/<script>([\s\S]*?)<\/script>/)![1];
  const FONTE = doScript(RE_TESTE34_BLOCO), cte = (n: string) => HTML.match(new RegExp(`var ${n} = "([^"]*)";`))![1];
  const ANUNCIOS = [...FONTE.match(/var ANUNCIOS = \(([\s\S]*?)\)\.split/)![1].matchAll(/\d{15,}/g)].map((m) => m[0]);
  /** os três <script> do <head>, na ordem da página; com teste "off", a página de antes dele. novo = o aparelho nasceu nesta visita (o 1º <script> diz) */
  const cabeca = (url: string, o: { agora?: string; id?: string | null; cookie?: string; sessao?: Guarda; aparelho?: Guarda; teste?: "on" | "off"; link?: "on" | "off"; stripe?: string; novo?: boolean } = {}) => {
    const c = { ...o, agora: o.agora ?? "2027-01-05T12:00:00-03:00" };
    const fonte = FONTE.replace(/var TESTE_34 = "\w+";/, `var TESTE_34 = "${o.teste ?? "on"}";`); expect(fonte).toContain(`var TESTE_34 = "${o.teste ?? "on"}";`);
    const junta = (r: ReturnType<typeof rodar>, re: RegExp | string) => rodar(url, { ...c, sessao: r.ss, aparelho: r.ls, landing: r.L, attrs: r.attrs, fonte: typeof re === "string" ? re : doScript(re) });
    const t = junta(rodar(url, { ...c, sessao: { ...o.sessao }, bf: /[?&]bf=1/.test(url), landing: { org_stripe: o.stripe ?? "on", ...(o.novo === false ? {} : { id_novo: true }) }, fonte: doScript(RE_LINK34_BLOCO).replace(/var LINK_34 = "\w+";/, `var LINK_34 = "${o.link ?? "on"}";`) }), fonte);
    const f = junta(junta(t, RE_NATAL_BLOCO), RE_PRECO27_BLOCO), { "landing-device-id": _id, ...ls } = f.ls, { id_novo: _n, ...L } = f.L!;
    return { attrs: f.attrs, L: L as Record<string, unknown>, ss: f.ss, ls };
  };
  const lado = (id: string) => { let h = 5381; for (const c of `p34:${id}`) h = (Math.imul(h, 33) ^ c.charCodeAt(0)) >>> 0; return Math.floor((h * 10) / 4294967296) < 5 ? "34" : "27"; };
  const DO_34 = ids.filter((i) => lado(i) === "34").slice(0, 40), DO_27 = ids.filter((i) => lado(i) === "27").slice(0, 40);
  const P34 = { attrs: { "data-p34": "on" }, L: { org_stripe: "on", preco_org: "3490", preco_org_termometro: false, teste_34: "34" } };
  const semTeste = ({ teste_34: _t, preco_org_id: _i, ...L }: Record<string, unknown>) => L;
  const links = (u: string) => [`/organizar?utm_content=${u}`, `/organizar/?natal=1&utm_content=${u}&fbclid=x`, `/organizar?bf=1&utm_content=${u}`, `/organizar?ano-novo=1&utm_source=ig&utm_content=${u}&fbclid=x`];

  it("a lista: 64 anúncios, sem repetir, sem nenhum dos que dizem preço e data; o teste só começa depois do último dia da oferta, com o preço parado, e dura no máximo 3 semanas; meio a meio", () => {
    expect(ANUNCIOS).toHaveLength(64); expect(new Set(ANUNCIOS).size).toBe(64);
    for (const dizPreco of ["120252266265350041", "120252266282730041", "120252266303110041", "120252266329120041", "120252266343520041"]) expect(ANUNCIOS).not.toContain(dizPreco); // os da primeira semana (semana=1)
    if (cte("PRAZO") === "on") { expect(cte("TESTE_34_DE") > cte("PRAZO_ATE")).toBe(true); expect(cte("PRAZO_SOBE")).toBe("off"); } // com o aumento pra todos não haveria duas metades
    expect(cte("TESTE_34_DE") > HTML.match(/var NATAL_ATE = "([\d-]+)";/)![1]).toBe(true); // nem com o meio a meio do link de Natal
    expect((Date.parse(cte("TESTE_34_ATE")) - Date.parse(cte("TESTE_34_DE"))) / 86400e3).toBeLessThanOrEqual(21);
    expect(cte("TESTE_34_DE") <= cte("TESTE_34_ATE")).toBe(true); expect(cte("TESTE_34_ATE") <= cte("ANO_NOVO_ATE")).toBe(true); // a faixa de Ano Novo vale nos dois lados o teste inteiro
    expect(FONTE).toContain("var TESTE_34_DE_10 = 5;");
    expect(HTML.indexOf("TESTE_34 = ")).toBeLessThan(HTML.indexOf("var NATAL = ")); // decide antes do Natal e do preço
  });
  it("metade e metade; o mesmo aparelho cai sempre do mesmo lado: outra aba, outro dia, pelo cookie, por qualquer anúncio da lista e na volta do banco", () => {
    let n = 0;
    for (const id of [...ids, ...Array.from({ length: 6000 }, () => crypto.randomUUID() as string)]) { const L = cabeca(`/organizar?utm_content=${ANUNCIOS[0]}`, { id }).L; expect([L.teste_34, L.preco_org_id], id).toEqual([lado(id), id]); if (L.teste_34 === "34") n++; }
    expect(Math.abs(n / 12000 - 0.5)).toBeLessThan(0.02);
    for (const id of [DO_34[0], DO_27[0]]) for (const agora of [`${cte("TESTE_34_DE")}T00:00:10-03:00`, `${cte("TESTE_34_ATE")}T23:59:50-03:00`]) for (const u of ANUNCIOS) {
      const r = cabeca(`/organizar?utm_content=${u}`, { id, agora });
      expect(r.L.teste_34, u).toBe(lado(id)); expect([r.ss["lp-teste34"], r.ls["lp-teste34"]]).toEqual(["1", "1"]);
      expect(cabeca(`/organizar?utm_content=${u}`, { cookie: `a=1; landing_device_id=${id}; b=2`, agora })).toEqual(r);
      for (const volta of ["/organizar?payment_intent=pi_1&redirect_status=succeeded", `/organizar?utm_content=${u}`]) expect(cabeca(volta, { id, agora, sessao: { ...r.ss }, aparelho: { ...r.ls }, novo: false }), volta).toEqual(r);
    }
  });
  it("quem já esteve na página (o id do aparelho não nasceu agora) não entra no teste: vê a página do link, igual a sem teste, e não ganha a marca", () => {
    for (const id of [...DO_34, ...DO_27]) for (const u of [ANUNCIOS[0], ANUNCIOS[5]]) for (const url of links(u)) {
      const r = cabeca(url, { id, novo: false });
      expect(r, url).toEqual(cabeca(url, { id, novo: false, teste: "off" })); expect([r.ss, r.ls].some((g) => "lp-teste34" in g), url).toBe(false); expect(r.attrs).not.toHaveProperty("data-p34");
    }
  });
  it("o 1º <script> da página diz quem é novo: sem id, novo; com o id guardado, no cookie, ou de uma visita antiga, não; o teste inteiro na ordem real", () => {
    const PRIMEIRO = HTML.match(/<script>\s*(\(function \(\) \{\s*var LANDING_NOVA[\s\S]*?\}\)\(\);)\s*<\/script>/)![1];
    const visita = (url: string, ls: Guarda, ck: { v: string }) => {
      const u = new URL(url, "https://www.coreaplicativo.com.br");
      const guarda = (g: Guarda) => ({ getItem: (k: string) => (k in g ? g[k] : null), setItem: (k: string, v: string) => { g[k] = String(v); }, removeItem: (k: string) => { delete g[k]; } });
      const document = {
        documentElement: { setAttribute: () => {} }, createElement: () => ({ setAttribute: () => {} }), head: { appendChild: () => {} }, get cookie() { return ck.v; },
        set cookie(c: string) { const [par] = c.split(";"), nome = par.split("=")[0]; ck.v = [...ck.v.split("; ").filter((x) => x && !x.startsWith(`${nome}=`)), ...(/Max-Age=0/.test(c) ? [] : [par])].join("; "); },
      };
      const w: { __landing?: Record<string, unknown>; crypto: unknown; localStorage: unknown } = { crypto: { randomUUID }, localStorage: guarda(ls) };
      new Function("location", "document", "window", "localStorage", "URLSearchParams", "Math", "fetch", "sessionStorage", PRIMEIRO)({ search: u.search, hash: "", pathname: u.pathname, hostname: u.hostname, protocol: "https:", replace: () => {} }, document, w, guarda(ls), URLSearchParams, Math, undefined, guarda({}));
      const { "landing-device-id": id, ...resto } = ls, r = cabeca(url, { id, cookie: ck.v, aparelho: resto, novo: w.__landing!.id_novo === true });
      Object.assign(ls, r.ls); for (const k of Object.keys(ls)) if (k !== "landing-device-id" && !(k in r.ls)) delete ls[k];
      return { novo: w.__landing!.id_novo, r, id };
    };
    const anuncio = `/organizar?utm_content=${ANUNCIOS[1]}`;
    for (let n = 0; n < 40; n++) {
      const ls: Guarda = {}, ck = { v: "" }, um = visita(anuncio, ls, ck);
      expect(um.novo).toBe(true); expect(um.r.L.teste_34).toBe(lado(um.id)); expect(ls["lp-teste34"]).toBe("1");
      for (const url of ["/organizar", anuncio, `/organizar?utm_content=${ANUNCIOS[7]}`]) { const dois = visita(url, ls, ck); expect([dois.novo, dois.id, dois.r.L.teste_34, dois.r.attrs], url).toEqual([undefined, um.id, um.r.L.teste_34, um.r.attrs]); }
      for (const url of ["/organizar", "/organizar?utm_content=120252213974850041", "/oferta"]) { // já esteve na página antes, por outro caminho
        const lsV: Guarda = {}, ckV = { v: "" }; visita(url, lsV, ckV); const id = lsV["landing-device-id"]; expect(id, url).toBeTruthy();
        for (const [l, c] of [[{ ...lsV }, { ...ckV }], [{ "landing-device-id": id }, { v: "" }], [{}, { v: `a=1; landing_device_id=${id}` }]] as [Guarda, { v: string }][]) {
          const depois = visita(anuncio, l, c); expect([depois.novo, depois.id], url).toEqual([undefined, id]); expect(depois.r.L, url).not.toHaveProperty("teste_34"); expect(l["lp-teste34"]).not.toBe("1");
        }
      }
    }
  });
  it("o lado fica também sem o utm_content em OUTRA aba (só o aparelho lembra) e com o aparelho apagado (só a aba lembra); outro anúncio, em qualquer aba, tira dos dois", () => {
    for (const id of [DO_34[0], DO_27[0]]) for (const url of ["/organizar", "/organizar?natal=1", "/organizar?utm_source=x"]) {
      const r = cabeca(`/organizar?utm_content=${ANUNCIOS[0]}`, { id }), so = [cabeca(url, { id, novo: false, aparelho: { ...r.ls } }), cabeca(url, { id, novo: false, sessao: { ...r.ss } })];
      for (const x of so) { expect(x.L.teste_34, url).toBe(lado(id)); expect(x.attrs["data-p34"] === "on", url).toBe(lado(id) === "34"); }
      expect(cabeca(url, { id }).L, url).not.toHaveProperty("teste_34"); // quem nunca veio por um anúncio da lista
      for (const outro of ["/organizar?utm_content=120252213974850041", "/organizar?ano-novo=1", "/organizar?ano-novo=1&semana=1&utm_content=120252266265350041", "/organizar?ano-novo=1&busca=planner"]) {
        const fora = cabeca(outro, { id, novo: false, sessao: { ...r.ss }, aparelho: { ...r.ls } });
        expect(fora.L, outro).not.toHaveProperty("teste_34"); expect([fora.ss["lp-teste34"], fora.ls["lp-teste34"]], outro).toEqual([undefined, "0"]);
        expect(cabeca(url, { id, novo: false, sessao: { ...r.ss }, aparelho: { ...fora.ls } }).L, outro).not.toHaveProperty("teste_34"); // a aba antiga, recarregada, sai junto
        expect(cabeca(`/organizar?utm_content=${ANUNCIOS[0]}`, { id, novo: true, aparelho: { ...fora.ls } }).L, outro).not.toHaveProperty("teste_34");
        for (const depois of [url, `/organizar?utm_content=${ANUNCIOS[0]}`]) expect(cabeca(depois, { id, novo: false, sessao: { ...fora.ss }, aparelho: { ...fora.ls } }).L, depois).not.toHaveProperty("teste_34"); // saiu, não volta
      }
    }
  });
  it("com um Pix de R$ 27,90 ainda vivo neste aparelho, o lado de 34,90 fica na página do link dela (e o campo segue '34'); vencido, de 34,90 ou estragado, vê 34,90; o outro lado não muda", () => {
    const agora = "2027-01-05T12:00:00-03:00", pix = (pagina: string, min: number) => ({ "landing-pix-stripe-v1": JSON.stringify({ v: 1, ref: "vintesete-12345678", pi: "pi_1", email: null, em: Date.parse(agora) - min * 60e3, pagina }) });
    for (const u of [ANUNCIOS[0], ANUNCIOS[2]]) for (const url of links(u)) {
      const doLink = cabeca(url, { id: DO_34[0], agora, teste: "off" }); const p34 = { ...P34.attrs, ...(url.includes("ano-novo=1") ? { "data-ano-novo": "on" } : {}) };
      for (const min of [0, 10, 34]) {
        const r = cabeca(url, { id: DO_34[0], agora, aparelho: pix("p2027", min) });
        expect(r.attrs, url).toEqual(doLink.attrs); expect(r.attrs).not.toHaveProperty("data-p34"); expect(semTeste(r.L), url).toEqual(semTeste(doLink.L)); expect(r.L.teste_34).toBe("34");
      }
      for (const aparelho of [pix("p2027", 36), pix("org34", 10), { "landing-pix-stripe-v1": "{estragado" }, { "landing-pix-stripe-v1": "null" }]) expect(cabeca(url, { id: DO_34[0], agora, aparelho }).attrs, url).toEqual(p34);
      // o Instagram apagou o guardado e sobrou só o cookie do Pix: vale igual
      const biscoito = (g: string, min: number) => "core_ln_pix_st=" + encodeURIComponent(JSON.stringify({ r: "vintesete-12345678", p: "pi_1", t: Date.parse(agora) - min * 60e3, g }));
      const c = cabeca(url, { id: DO_34[0], agora, cookie: biscoito("p2027", 10) }); expect(c.attrs, url).toEqual(doLink.attrs); expect(c.L.teste_34).toBe("34");
      for (const cookie of [biscoito("p2027", 36), biscoito("org34", 10), "core_ln_pix_st=%7Bestragado", "core_ln_pix_st="]) expect(cabeca(url, { id: DO_34[0], agora, cookie }).attrs, url).toEqual(p34);
      const com = cabeca(url, { id: DO_27[0], agora, aparelho: pix("p2027", 10) }), sem = cabeca(url, { id: DO_27[0], agora });
      expect([com.attrs, com.L]).toEqual([sem.attrs, sem.L]);
    }
  });
  it("de um lado, a página de R$ 34,90 com a faixa do link dela, por qualquer link; do outro, a página do link dela, igual a sem teste", () => {
    for (const u of [ANUNCIOS[0], ANUNCIOS[2]]) for (const url of links(u)) {
      const doAno = url.includes("ano-novo=1");
      for (const id of DO_34) for (const [sessao, faixa] of [[{}, doAno], [{ "lp-natal": "1" }, doAno], [{ "lp-natal": "1", "lp-ano-novo": "1" }, true]] as [Guarda, boolean][]) {
        const r = cabeca(url, { id, sessao }); expect([r.attrs, semTeste(r.L), r.L.teste_34], url).toEqual([{ ...P34.attrs, ...(faixa ? { "data-ano-novo": "on" } : {}) }, semTeste(P34.L), "34"]);
        expect("data-ano-novo" in cabeca(url, { id, sessao, teste: "off" }).attrs, `a faixa dos dois lados é a mesma: ${url}`).toBe(faixa); // só o preço muda
      }
      for (const id of DO_27) {
        const r = cabeca(url, { id }), antes = cabeca(url, { id, teste: "off" });
        expect(r.attrs, url).toEqual(antes.attrs); expect(r.attrs).not.toHaveProperty("data-p34"); expect(semTeste(r.L), url).toEqual(semTeste(antes.L)); expect(r.L.teste_34).toBe("27");
        expect([r.L.preco_org, r.attrs["data-p27"]], url).toEqual(["2790", "on"]); for (const a of ["data-natal", "data-prazo", ...(doAno ? [] : ["data-ano-novo"])]) expect(r.attrs, url).not.toHaveProperty(a); // passou o último dia: 27,90 sem data (a faixa de Ano Novo só no link dela)
      }
    }
  });
  it("fora da lista não muda NADA: outro anúncio, sem anúncio, link de Ano Novo, outra página, sem o id do aparelho, prévia do dono, Stripe desligada", () => {
    for (const id of [DO_34[0], DO_27[0]]) for (const url of ["/organizar", "/organizar?utm_content=120252213974850041", "/organizar?utm_content=x", "/organizar?ano-novo=1&utm_content=120252213974850041", "/organizar?ano-novo=1", "/organizar?natal=1", "/organizar?ano-novo=1&semana=1&utm_content=120252266265350041", "/organizar?ano-novo=1&busca=planner&utm_source=google&utm_content=836504141196", ...["/oferta", "/simples", "/tudo"].map((p) => `${p}?utm_content=${ANUNCIOS[0]}`), ...["preco27=27", "preco27=auto", "prazo=depois", "prazo=antes"].map((q) => `/organizar?${q}&utm_content=${ANUNCIOS[0]}`)])
    {
      const { ls, ...r } = cabeca(url, { id }), { ls: lsSem, ...sem } = cabeca(url, { id, teste: "off" }), { "lp-teste34": marca, ...resto } = ls;
      expect([r, resto], url).toEqual([sem, lsSem]); expect([undefined, "0"], url).toContain(marca); // no aparelho fica no máximo a marca de "saiu"
    }
    const u = `/organizar?utm_content=${ANUNCIOS[0]}`;
    for (const o of [{}, { id: "abc" }, { cookie: "landing_device_id=%E0%A4%A" }]) { const r = cabeca(u, o), antes = cabeca(u, { ...o, teste: "off" }); expect([r.attrs, r.L]).toEqual([antes.attrs, antes.L]); }
    for (const sessao of [{ "lp-prazo": "antes" }, { "lp-prazo": "depois" }, { "lp-preco27": "27" }] as Guarda[]) expect(cabeca(u, { id: DO_34[0], sessao })).toEqual(cabeca(u, { id: DO_34[0], sessao, teste: "off" }));
    expect(cabeca(u, { id: DO_34[0], stripe: "off" })).toEqual(cabeca(u, { id: DO_34[0], stripe: "off", teste: "off" }));
  });
  it("na mesma aba, clicar num anúncio que diz o preço tira ela do teste (e a volta sem parâmetro também fica fora)", () => {
    const id = DO_34[0], dentro = cabeca(`/organizar?utm_content=${ANUNCIOS[3]}`, { id });
    for (const url of ["/organizar?ano-novo=1&utm_content=120252213974850041", "/organizar?utm_content=120252213974850041", "/organizar?ano-novo=1"]) {
      const fora = cabeca(url, { id, novo: false, sessao: { ...dentro.ss }, aparelho: { ...dentro.ls } });
      expect(fora.attrs, url).toMatchObject({ "data-p27": "on" }); expect(fora.L, url).not.toHaveProperty("teste_34"); expect(fora.ss).not.toHaveProperty("lp-teste34");
      expect(cabeca("/organizar", { id, novo: false, sessao: { ...fora.ss }, aparelho: { ...fora.ls } }).L).not.toHaveProperty("teste_34");
    }
  });
  it("só de TESTE_34_DE a TESTE_34_ATE: na véspera e no dia seguinte ao fim, a página do link dela pros dois lados, sem o campo", () => {
    const vespera = new Date(Date.parse(`${cte("TESTE_34_DE")}T00:00:00-03:00`) - 10e3).toISOString(), depois = new Date(Date.parse(`${cte("TESTE_34_ATE")}T00:00:00-03:00`) + 86400e3 + 10e3).toISOString();
    for (const id of [DO_34[0], DO_27[0]]) for (const sessao of [{}, { "lp-teste34": "1" }] as Guarda[]) for (const agora of [vespera, depois]) for (const url of links(ANUNCIOS[0])) {
      const r = cabeca(url, { id, sessao: { ...sessao }, aparelho: { ...sessao }, agora }), sem = cabeca(url, { id, agora, teste: "off" });
      expect(r.L, agora).not.toHaveProperty("teste_34");
      expect([r.attrs, r.L], `${agora} ${url}`).toEqual([sem.attrs, sem.L]);
      expect(r.attrs, agora).not.toHaveProperty("data-p34"); expect(r.attrs["data-prazo"], agora).toBe(agora === vespera && url.includes("natal=1") ? sem.attrs["data-prazo"] : agora === vespera ? "ultimo" : undefined);
    }
    for (const id of [DO_34[0], DO_27[0]]) expect(cabeca(`/organizar?utm_content=${ANUNCIOS[0]}`, { id, agora: new Date(Date.parse(depois) - 20e3).toISOString() }).L.teste_34).toBe(lado(id)); // o último segundo do último dia ainda vale
  });
  it("fora do teste, sair da página não põe a marca no aparelho (antes das páginas do teste: neste arquivo as de trás seguem ouvindo)", async () => {
    await abrirPagina("27", { idDoHead: DO_34[0] });
    window.dispatchEvent(new Event("pagehide"));
    expect(localStorage.getItem("landing-device-id")).toBeTruthy(); expect(localStorage.getItem("lp-teste34")).toBeNull();
  });
  it("a aba antiga do teste, ainda aberta, não desfaz a saída: outro anúncio marcou '0' e sair da página não volta pra '1'", async () => {
    await abrirPagina("34", { teste34: "34", idDoHead: DO_34[0] });
    localStorage.setItem("lp-teste34", "0"); // o que o <head> da outra aba grava
    for (const ev of ["pagehide", "visibilitychange"]) { window.dispatchEvent(new Event(ev)); document.dispatchEvent(new Event(ev)); }
    expect(localStorage.getItem("lp-teste34")).toBe("0");
    expect(cabeca("/organizar", { id: DO_34[0], novo: false, sessao: { "lp-teste34": "1" }, aparelho: { "lp-teste34": "0" } }).L).not.toHaveProperty("teste_34");
  });
  it("a página: de um lado é a de R$ 34,90, do outro a de sempre, letra por letra; todo evento diz o lado e nenhum sai como forçado", async () => {
    for (const [visita, braco, preco] of [["34", "34", 3490], ["27", "27", 2790]] as const) {
      await abrirPagina(visita); const sem = visivel(), evSem = eventos().filter((x) => x.nome.startsWith("landing_")).map(semVolateis);
      await abrirPagina(visita, { teste34: braco }); const com = visivel(), ev = eventos().filter((x) => x.nome.startsWith("landing_"));
      expect(com).toBe(sem); expect(com).toContain(braco === "34" ? "Pra sempre por R$ 34,90" : "Pra sempre por R$ 27,90"); expect(com).not.toMatch(braco === "34" ? /27,90|19,90/ : /34,90|19,90/);
      expect(ev.length).toBeGreaterThan(0); expect(evSem.some((e) => "teste_34" in e)).toBe(false);
      for (const e of ev) expect(e).toMatchObject({ pagina: "organizar", preco_org: preco, teste_34: braco, preco_org_forcado: false });
      expect(ev.map(semVolateis).map(({ teste_34: _t, ...e }) => e)).toEqual(evSem);
    }
  });
  it("o pagamento: 34,90 na linha org34 de um lado, 27,90 na p2027 do outro; o evento do Pix e o do pago dizem o lado; o Purchase leva o valor certo", async () => {
    for (const [visita, braco, linha, centavos, ref] of [["34", "34", "org34", 3490, /^trintaquatro-/], ["27", "27", "p2027", 2790, /^vintesete-/]] as const) {
      zerarSrv();
      await abrirPagina(visita, { teste34: braco });
      await gerarPix();
      const c = criadas.at(-1)!, pi = [...srv.pis.values()].at(-1)!;
      expect([c.pagina, pi.amount]).toEqual([linha, centavos]); expect(String(c.ref)).toMatch(ref);
      pi.status = "succeeded";
      await esperarPago();
      expect(fbq).toHaveBeenCalledWith("track", "Purchase", expect.objectContaining({ value: centavos / 100 }), { eventID: pi.id });
      for (const n of ["landing_stripe_pix_gerado", "landing_stripe_pago"]) expect(eventos().some((e) => e.nome === n && e.teste_34 === braco), `${braco} ${n}`).toBe(true);
    }
  });
  it("gerou o Pix de 34,90 e voltou pela página de 27,90: com o checkout aberto em OUTRO Pix, pagar o primeiro dá o 'Pronto!' e fecha o checkout; pagar o segundo segue como sempre", async () => {
    for (const qual of [0, 1]) {
      zerarSrv();
      await abrirPagina("34", { teste34: "34" }); await gerarPix(); await paginaSumiu();
      await abrirPagina("27", { outraAba: true });
      await vi.waitFor(() => { if (!eventos().some((e) => e.nome === "landing_stripe_volta")) throw new Error("não perguntou"); }, { timeout: 30000, interval: 20 });
      expect(visivel()).not.toContain("34,90"); expect(faixaPix()).toBeNull();
      await gerarPix();
      const pis = [...srv.pis.values()]; expect(pis.map((x) => [x.pagina, x.amount])).toEqual([["org34", 3490], ["p2027", 2790]]);
      pis[qual].status = "succeeded";
      if (qual === 0) {
        await vi.waitFor(() => { if (!document.querySelector('[data-testid="pos-tela-cheia"] [data-testid="pos-compra"]')) throw new Error("sem o pronto"); }, { timeout: 30000, interval: 50 });
        await vi.waitFor(() => { if (!document.getElementById("oc")!.hidden) throw new Error("o checkout do outro Pix ficou aberto"); }, { timeout: 5000, interval: 20 });
        expect(document.querySelector('#lp-card [data-testid="landing-ja-tem"]')).not.toBeNull();
        expect(eventos().filter((e) => e.nome === "landing_stripe_volta").map((e) => [e.estado, e.outro_preco, e.depois_de_esperar])).toEqual([["esperando", true, undefined], ["pago", true, true]]);
        expect(doFbq("Purchase")).toHaveLength(0); // a compra do Pix guardado quem conta é o servidor, como em toda volta
      } else {
        await esperarPago();
        expect(fbq).toHaveBeenCalledWith("track", "Purchase", expect.objectContaining({ value: 27.9 }), { eventID: pis[1].id });
        expect(document.getElementById("oc")!.hidden).toBe(false);
      }
      await paginaSumiu();
    }
  });
  it("o Instagram apaga o guardado: o aparelho e a marca do teste voltam ao sair da página e a recarga cai no MESMO lado", async () => {
    for (const [visita, braco, id] of [["34", "34", DO_34[0]], ["27", "27", DO_27[0]]] as const) {
      await abrirPagina(visita, { teste34: braco, idDoHead: id });
      apagarTudo();
      window.dispatchEvent(new Event("pagehide"));
      expect(localStorage.getItem("landing-device-id"), braco).toBe(id); expect(document.cookie, braco).toContain(`landing_device_id=${id}`);
      const depois = cabeca("/organizar", { id, novo: false, aparelho: { "lp-teste34": localStorage.getItem("lp-teste34")! } });
      expect([depois.L.teste_34, depois.attrs["data-p34"] === "on"], braco).toEqual([braco, braco === "34"]);
    }
  });

  /* ───────── 02/01, LINK_34: o link do anúncio que DIZ R$ 34,90 (&valor=34) ───────── */
  const LINK34 = "/organizar?ano-novo=1&valor=34&utm_source=ig&utm_content=120252299999999999&fbclid=x", PRECO_34 = { org_stripe: "on", preco_org: "3490", preco_org_termometro: false };
  const OUTROS = ["/organizar?utm_content=x", "/organizar?ano-novo=1", "/organizar?natal=1", "/organizar?ano-novo=1&utm_content=120252213974850041", "/organizar?ano-novo=1&semana=1&utm_content=120252266265350041", "/organizar?ano-novo=1&busca=planner&utm_source=google&utm_content=836504141196", `/organizar?utm_content=${ANUNCIOS[0]}`];
  it("LINK_34: quem chega pelo link vê R$ 34,90 com a faixa, aparelho novo ou não, dos dois lados do sorteio, e fora do teste; a volta sem o parâmetro segue a 34,90", () => {
    expect(cte("LINK_34")).toBe("on"); expect(cte("LINK_34_FAIXA_ATE")).toBe(cte("ANO_NOVO_ATE")); expect(HTML.indexOf("var LINK_34 = ")).toBeLessThan(HTML.indexOf("var TESTE_34 = "));
    for (const id of [DO_34[0], DO_27[0], null]) for (const novo of [true, false]) {
      const r = cabeca(LINK34, { id, novo });
      expect([r.attrs, r.L]).toEqual([{ "data-p34": "on", "data-ano-novo": "on" }, PRECO_34]);
      expect([r.ss["lp-link34"], r.ls["lp-link34"], r.ls["lp-teste34"]]).toEqual(["1", "1", "0"]);
      for (const [sessao, aparelho] of [[r.ss, r.ls], [{}, r.ls], [r.ss, {}]]) { const v = cabeca("/organizar?payment_intent=pi_1", { id, novo: false, sessao: { ...sessao }, aparelho: { ...aparelho } }); expect([v.attrs["data-p34"], v.L]).toEqual(["on", PRECO_34]); }
    }
    expect(cabeca("/organizar/?valor=34", { id: DO_27[0] }).attrs).toEqual({ "data-p34": "on" }); // sem o ano-novo=1, sem a faixa
    expect(cabeca(`/organizar?valor=34&bf=1&utm_content=${ANUNCIOS[0]}`, { id: DO_27[0] })).toMatchObject({ attrs: { "data-p34": "on" }, L: PRECO_34 }); // anúncio da lista com o link de 34,90: vale o link
    expect(cabeca(`/organizar?valor=34&bf=1`, { id: DO_27[0] }).attrs).not.toHaveProperty("data-bf");
  });
  it("LINK_34: clicar em qualquer outro link apaga (vale o preço do link clicado por último), a aba antiga sai junto, e o link de 34,90 clicado de novo volta", () => {
    for (const id of [DO_34[0], DO_27[0]]) for (const outro of OUTROS) {
      const r = cabeca(LINK34, { id }), fora = cabeca(outro, { id, novo: false, sessao: { ...r.ss }, aparelho: { ...r.ls } });
      expect(fora.attrs, outro).toMatchObject({ "data-p27": "on" }); expect(fora.attrs, outro).not.toHaveProperty("data-p34"); expect(fora.L, outro).toMatchObject({ preco_org: "2790" }); expect(fora.L, outro).not.toHaveProperty("teste_34");
      expect([fora.ss["lp-link34"], fora.ls["lp-link34"]], outro).toEqual([undefined, "0"]);
      expect(cabeca("/organizar", { id, novo: false, sessao: { ...r.ss }, aparelho: { ...fora.ls } }).attrs, outro).not.toHaveProperty("data-p34");
      expect(cabeca(LINK34, { id, novo: false, sessao: { ...fora.ss }, aparelho: { ...fora.ls } }).attrs, outro).toMatchObject({ "data-p34": "on" });
    }
    for (const lado34 of [DO_34[0], DO_27[0]]) { // quem estava no meio a meio e clica no anúncio que diz 34,90: vê 34,90 e sai da conta do teste
      const t = cabeca(`/organizar?utm_content=${ANUNCIOS[0]}`, { id: lado34 }), r = cabeca(LINK34, { id: lado34, novo: false, sessao: { ...t.ss }, aparelho: { ...t.ls } });
      expect(r.L).toEqual(PRECO_34); expect([r.ss["lp-teste34"], r.ls["lp-teste34"]]).toEqual([undefined, "0"]);
    }
  });
  it("LINK_34: sem o parâmetro e sem a marca, NADA muda (nem no guardado); com a prévia do dono, a Stripe desligada, outra página ou a chave off, também não", () => {
    for (const id of [DO_34[0], DO_27[0]]) for (const novo of [true, false]) for (const url of ["/organizar", "/organizar?valor=27", "/organizar?valor=340", ...OUTROS, ...links(ANUNCIOS[1]), ...["preco27=27", "prazo=depois", "prazo=antes"].map((q) => `/organizar?${q}&valor=34`), ...["/oferta", "/simples", "/tudo"].map((p) => `${p}?valor=34`)])
      expect(cabeca(url, { id, novo }), url).toEqual(cabeca(url, { id, novo, link: "off" }));
    for (const o of [{ stripe: "off" }, { sessao: { "lp-prazo": "antes" } }, { sessao: { "lp-preco27": "27" } }]) expect(cabeca(LINK34, { id: DO_27[0], ...o })).toEqual(cabeca(LINK34, { id: DO_27[0], ...o, link: "off" }));
    const r = cabeca(LINK34, { id: DO_27[0] }); expect(cabeca("/organizar", { id: DO_27[0], novo: false, sessao: { ...r.ss }, aparelho: { ...r.ls }, link: "off" }).attrs).not.toHaveProperty("data-p34"); // desligou: volta a de sempre
  });
  it("LINK_34: um Pix de R$ 27,90 ainda vivo neste aparelho segura a página de 27,90 (35 min); o de 34,90 não; só com o cookie, igual", () => {
    const agora = "2027-01-05T12:00:00-03:00", ha = (min: number) => Date.parse(agora) - min * 6e4;
    for (const [pagina, min, p34] of [["p2027", 5, false], ["p2027", 34, false], ["p2027", 36, true], ["org34", 5, true]] as const) {
      const guardado = cabeca(LINK34, { id: DO_27[0], agora, aparelho: { "landing-pix-stripe-v1": JSON.stringify({ pagina, em: ha(min) }) } }), soCookie = cabeca(LINK34, { id: DO_27[0], agora, cookie: `core_ln_pix_st=${encodeURIComponent(JSON.stringify({ g: pagina, t: ha(min) }))}` });
      for (const r of [guardado, soCookie]) { expect(r.attrs["data-p34"] === "on", `${pagina} ${min}`).toBe(p34); expect(r.attrs["data-ano-novo"]).toBe("on"); expect(r.L).toMatchObject({ preco_org: p34 ? "3490" : "2790" }); expect(r.L).not.toHaveProperty("teste_34"); }
    }
  });
  it("LINK_34: a faixa de Ano Novo acaba em 31/01, o preço do link não; e com o guardado bloqueado vale o que o link diz", () => {
    expect(cabeca(LINK34, { id: DO_27[0], agora: "2027-01-31T23:59:50-03:00" }).attrs).toEqual({ "data-p34": "on", "data-ano-novo": "on" });
    expect(cabeca(LINK34, { id: DO_27[0], agora: "2027-02-01T00:00:10-03:00" })).toMatchObject({ attrs: { "data-p34": "on" }, L: PRECO_34 });
    expect(cabeca(LINK34, { id: DO_27[0], agora: "2027-02-01T00:00:10-03:00" }).attrs).not.toHaveProperty("data-ano-novo");
    const trava = "sessionStorage = localStorage = { getItem: function () { throw 1; }, setItem: function () { throw 1; }, removeItem: function () { throw 1; } };", r = rodar(LINK34, { agora: "2027-01-05T12:00:00-03:00", landing: { org_stripe: "on" }, fonte: trava + doScript(RE_LINK34_BLOCO) });
    expect([r.attrs, r.L]).toEqual([{ "data-p34": "on", "data-ano-novo": "on" }, PRECO_34]);
  });
  it("LINK_34: com o guardado bloqueado e um Pix de R$ 27,90 vivo só no cookie, segue a página de 27,90", () => {
    const agora = "2027-01-05T12:00:00-03:00", trava = "sessionStorage = localStorage = null;";
    for (const [pagina, min, p34] of [["p2027", 5, false], ["p2027", 36, true], ["org34", 5, true]] as const)
      expect(rodar(LINK34, { agora, cookie: `core_ln_pix_st=${encodeURIComponent(JSON.stringify({ g: pagina, t: Date.parse(agora) - min * 6e4 }))}`, landing: { org_stripe: "on" }, fonte: trava + doScript(RE_LINK34_BLOCO) }).attrs["data-p34"] === "on", `${pagina} ${min}`).toBe(p34);
  });
  it("R$ 34,90 (link e meio a meio): a faixa do topo já nasce com o preço certo, e quem está a 27,90 não muda", () => {
    const faixa = (p34: boolean) => { if (p34) document.documentElement.setAttribute("data-p34", "on"); document.body.innerHTML = ANO_NOVO_FAIXA; new Function(FAIXA_34.trim().slice("<script>".length, -"</script>".length))(); const t = document.body.textContent!.trim(); document.documentElement.removeAttribute("data-p34"); document.body.innerHTML = ""; return t; };
    expect(faixa(true)).toBe("OFERTA DE ANO NOVO ✨Vitalício de R$ 97,90 por R$ 34,90 · paga uma vez"); expect(faixa(false)).toBe("OFERTA DE ANO NOVO ✨Vitalício de R$ 97,90 por R$ 27,90 · paga uma vez");
    expect(HTML.indexOf(ANO_NOVO_FAIXA)).toBeLessThan(HTML.indexOf(FAIXA_34)); expect(HTML.indexOf(FAIXA_34)).toBeLessThan(HTML.indexOf('class="lp-promo" role="note" data-so-lp="atual" data-nao-bf'));
  });
});
