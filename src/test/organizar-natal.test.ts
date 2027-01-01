/**
 * NATAL no /organizar (14/12, no ar 15/12; dono: "campanha de Natal, promoção limitada estilo Black, R$ 27,90"). Trava:
 *   1. o HTML: sem os trechos do Natal (./natal-1512.ts) o landing.html é, BYTE A BYTE, o do origin/main 755ecc0a (o /organizar de hoje);
 *   2. o <head>: html[data-natal="on"] só no /organizar, só com ?natal=1 (ou a aba que chegou com ele), só até NATAL_ATE (Brasília);
 *      NATAL "off" = ninguém; um ?bf=1 velho na aba sai;
 *   3. SEM o Natal, a página no jsdom = a de hoje (HTML do corpo depois do script, texto visível, eventos, pedido "organizar" de 19,90 com a
 *      ref de sempre, as chaves "organizar-stripe-*", Purchase 19,90, o Pix guardado igual ao de antes);
 *   4. COM o Natal: faixa + selo + âncora (26/12: sem prazo; o Natal da página vai até 31/12, com os anúncios que não citam data); R$ 27,90 em TODO lugar (cartão, botão, barra fixa, fim, camada, "Gerar Pix", Purchase)
 *      e nenhum 19,90 visível; o pedido vai pra linha "p2027" (2790 no servidor, sem deploy) com ref "natal-<uuid>" e chaves "natal-stripe-*";
 *      os eventos landing_* com pagina "natal"; em produção, servidor que não devolve 2790/p2027 = o Pix não sai;
 *   5. o Pix guardado de OUTRO preço (19,90 numa visita de Natal e o contrário) nunca reabre nem vira faixa: o "Pagar" nasce num pedido NOVO
 *      do preço da visita (o servidor de mentira cobra como o de verdade: o valor vem da página do pedido); pago → "Você já tem o CORE".
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { semNatal, RE_NATAL_BLOCO } from "./natal-1512";

const raiz = resolve(__dirname, "../..");
const HTML = readFileSync(resolve(raiz, "landing.html"), "utf8");
const HOJE = readFileSync(resolve(__dirname, "fixtures/landing-main-755ecc0a.html"), "utf8");
const corpoDe = (html: string) => html.match(/<body>([\s\S]*)<\/body>/)![1].replace(/<script type="module"[^>]*><\/script>/, "");
const estilos = (h: string) => [...h.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
const nb = (s: string | null | undefined) => String(s ?? "").replace(/ /g, " ");
const sp = (s: string | null | undefined) => nb(s).replace(/\s+/g, " ").trim();
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* ───────── 1. o HTML ───────── */
describe("o HTML: o de hoje + o Natal, e só ele", () => {
  it("sem os trechos do Natal, o landing.html é byte a byte o do origin/main 755ecc0a (cada trecho existe 1 vez)", () => {
    expect(semNatal(HTML)).not.toBe(HTML);
    expect(semNatal(HTML)).toBe(HOJE);
  });
  it("26/12: os 3 textos do Natal não têm prazo nenhum (nem 25/12, nem outra data); a página de Natal vai até 31/12", () => {
    const d = document.createElement("div"); d.innerHTML = corpoDe(HTML);
    const textos = [...d.querySelectorAll("[data-so-natal]")].map((e) => sp(e.textContent));
    expect(textos).toEqual(["PROMOÇÃO DE NATAL 🎄Vitalício de R$ 97,90 por R$ 27,90 · paga uma vez", "Oferta de Natal 🎄", "De R$ 97,90 por ano Agora"]);
    for (const t of textos) expect(t).not.toMatch(/só hoje|até|\d{2}\/\d{2}|19,90/i);
    expect(corpoDe(HTML)).not.toContain("data-natal-ate");
    expect(HTML).toMatch(/var NATAL = "on";/);
    expect(HTML).toMatch(/var NATAL_ATE = "2026-12-31";/);
  });
});

/* ───────── 2. o <head> ───────── */
const scriptNatal = HTML.match(RE_NATAL_BLOCO)![0].match(/<script>([\s\S]*?)<\/script>/)![1];
function rodarHead(url: string, o: { fonte?: string; agora?: string; sessao?: Record<string, string>; bf?: boolean } = {}) {
  const u = new URL(url, "https://www.coreaplicativo.com.br");
  const attrs: Record<string, string> = o.bf ? { "data-bf": "on" } : {};
  const ss = o.sessao ?? {};
  const sessionStorage = { getItem: (k: string) => (k in ss ? ss[k] : null), setItem: (k: string, v: string) => { ss[k] = String(v); } };
  const document = { documentElement: { getAttribute: (k: string) => attrs[k] ?? null, setAttribute: (k: string, v: string) => { attrs[k] = v; }, removeAttribute: (k: string) => { delete attrs[k]; } } };
  const window: Record<string, unknown> = {};
  const agoraMs = Date.parse(o.agora ?? "2026-12-15T12:00:00-03:00");
  const DateFalso = class extends Date { constructor(...a: unknown[]) { super(...(a as [])); } static now() { return agoraMs; } };
  new Function("location", "document", "window", "sessionStorage", "URLSearchParams", "Date", o.fonte ?? scriptNatal)({ pathname: u.pathname, search: u.search }, document, window, sessionStorage, URLSearchParams, DateFalso);
  return { attrs, ss, ate: window.__natalAte };
}
describe("o <head> do Natal", () => {
  it("só /organizar com ?natal=1 (ou a aba que chegou com ele); a data vai pra window.__natalAte; o ?bf=1 da aba sai", () => {
    const r = rodarHead("/organizar?natal=1&utm_campaign=natal", { bf: true });
    expect(r.attrs).toEqual({ "data-natal": "on" });
    expect(r.ss).toEqual({ "lp-natal": "1" });
    expect(r.ate).toBe("31/12");
    expect(rodarHead("/organizar/?natal=1").attrs["data-natal"]).toBe("on");
    expect(rodarHead("/organizar", { sessao: { "lp-natal": "1" } }).attrs["data-natal"]).toBe("on"); // voltou do banco na mesma aba
    for (const url of ["/organizar", "/organizar?natal=0", "/organizar?bf=1", "/oferta?natal=1", "/2027?natal=1", "/simples?natal=1", "/?natal=1", "/vida?natal=1"]) {
      const x = rodarHead(url);
      expect(x.attrs, url).toEqual({});
      expect(x.ss, url).toEqual({});
    }
    expect(rodarHead("/organizar?bf=1", { bf: true }).attrs).toEqual({ "data-bf": "on" }); // sem Natal, a Black fica como estava
  });
  it("até NATAL_ATE inclusive, no horário de Brasília; depois, ninguém (nem a aba que já tinha)", () => {
    for (const agora of ["2026-12-25T23:59:00-03:00", "2026-12-26T00:00:30-03:00", "2026-12-31T23:59:00-03:00"]) expect(rodarHead("/organizar?natal=1", { agora }).attrs["data-natal"], agora).toBe("on");
    expect(rodarHead("/organizar?natal=1", { agora: "2027-01-01T00:00:30-03:00" }).attrs).toEqual({});
    expect(rodarHead("/organizar?natal=1", { agora: "2027-01-01T02:30:00Z" }).attrs["data-natal"]).toBe("on"); // 31/12 23h30 em Brasília
    expect(rodarHead("/organizar", { agora: "2027-01-02T10:00:00-03:00", sessao: { "lp-natal": "1" } }).attrs).toEqual({});
    // trocar o prazo é trocar a constante
    const ate28 = scriptNatal.replace('var NATAL_ATE = "2026-12-31"', 'var NATAL_ATE = "2026-12-28"');
    const r = rodarHead("/organizar?natal=1", { fonte: ate28, agora: "2026-12-28T10:00:00-03:00" });
    expect(r.attrs["data-natal"]).toBe("on");
    expect(r.ate).toBe("28/12");
    expect(rodarHead("/organizar?natal=1", { fonte: ate28, agora: "2026-12-29T10:00:00-03:00" }).attrs).toEqual({});
  });
  it("rollback: NATAL = \"off\" → ninguém, nem com ?natal=1", () => {
    expect(rodarHead("/organizar?natal=1", { fonte: scriptNatal.replace('var NATAL = "on"', 'var NATAL = "off"') }).attrs).toEqual({});
  });
});

/* ───────── 3–5. a página no jsdom ───────── */
const ESC = [...estilos(HTML).matchAll(/([^{}]+)\{\s*display:\s*none\s*!important;\s*\}/g)].flatMap((m) => m[1].replace(/\/\*[\s\S]*?\*\//g, "").split(",").map((x) => x.trim()).filter(Boolean));
// o [data-so-natal] escondido por padrão só vale fora do Natal (o <style> do Natal mostra com html[data-natal="on"] no braço atual/sempre)
const NATAL_VALE = '[data-natal="on"][data-lp="atual"][data-oferta="sempre"]';
const escondido = (el: Element) => (el.matches("[data-so-natal]") && !document.documentElement.matches(NATAL_VALE)) || ESC.filter((s) => s !== "[data-so-natal]").some((sel) => { try { return el.matches(sel); } catch { return false; } });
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
const PK = "pk_test_EXEMPLO123";
let criadas: Array<Record<string, unknown>> = [];
let fbq: ReturnType<typeof vi.fn>;
/** um servidor de mentira que cobra COMO O DE VERDADE (supabase/functions/_shared/stripe-criar.ts + stripe-ofertas.ts): o valor vem da página
 *  do pedido (organizar 1990, p2027 2790), um PI só serve pra mesma ref E a mesma página (senão 404), a mesma ref+página = o mesmo PI */
const PRECO_DA_PAGINA: Record<string, number> = { organizar: 1990, p2027: 2790 };
type PiFalso = { id: string; ref: string; pagina: string; amount: number; status: string; pix: boolean };
const srv = { pis: new Map<string, PiFalso>(), seq: 0, perguntas: [] as Array<{ ref: string; pi: string }> };
const zerarSrv = () => { srv.pis.clear(); srv.seq = 0; srv.perguntas = []; };
const qr = (amount: number) => ({ data: `00020126PIXSTRIPE${amount}`, image_url_png: "https://qr.stripe.com/x.png", expires_at: Math.floor(Date.now() / 1000) + 1800 });
const piDoSegredo = (s: string) => s.split("_secret")[0];
const api = {
  criar: async (c: Record<string, unknown>) => {
    criadas.push(c);
    const pagina = String(c.pagina), ref = String(c.ref), amount = PRECO_DA_PAGINA[pagina];
    if (!amount || !/^[A-Za-z0-9-]{8,64}$/.test(ref)) return { ok: false };
    let x: PiFalso | undefined;
    if (c.pi) { x = srv.pis.get(String(c.pi)); if (!x || x.ref !== ref || x.pagina !== pagina) return { ok: false }; }
    // sem pi: o mais novo desta ref (stripe_order_created) — de OUTRA página = 404, como no servidor
    if (!x) { const daRef = [...srv.pis.values()].filter((p) => p.ref === ref).at(-1); if (daRef && daRef.pagina !== pagina) return { ok: false }; x = daRef; }
    if (!x) { x = { id: `pi_${++srv.seq}${pagina}`, ref, pagina, amount, status: "requires_payment_method", pix: false }; srv.pis.set(x.id, x); }
    return { ok: true, clientSecret: `${x.id}_secret_abc`, pi: x.id, amount: x.amount, currency: "brl", pagina: x.pagina, status: x.status, ...(x.pix && x.status === "requires_action" ? { pix: qr(x.amount) } : {}) };
  },
  status: async (c: { ref: string; pi: string }) => {
    srv.perguntas.push(c);
    const x = srv.pis.get(c.pi);
    if (!x || x.ref !== c.ref) return { ok: false };
    return { ok: true, status: x.status, pago: x.status === "succeeded", metodo: x.status === "succeeded" ? "pix" : null };
  },
};
const stripeFalso = {
  elements: () => ({ create: () => ({ mount: (el: HTMLElement) => { el.innerHTML = '<div data-testid="pe-falso">PE</div>'; }, on: (e: string, cb: (x: unknown) => void) => { if (e === "ready") setTimeout(() => cb({}), 0); } }), submit: async () => ({}) }),
  createPaymentMethod: async () => ({ paymentMethod: { id: "pm_1" } }),
  paymentRequest: () => ({ canMakePayment: async () => ({ applePay: false, googlePay: false }) }),
  confirmPayment: async (o: { clientSecret: string }) => { const x = srv.pis.get(piDoSegredo(o.clientSecret))!; x.status = "succeeded"; return { paymentIntent: { id: x.id, status: "succeeded" } }; },
  confirmPixPayment: async (s: string) => { const x = srv.pis.get(piDoSegredo(s))!; x.pix = true; x.status = "requires_action"; return { paymentIntent: { id: x.id, status: "requires_action", next_action: { type: "pix_display_qr_code", pix_display_qr_code: qr(x.amount) } } }; },
};

/** o /organizar de hoje (braço atual, oferta sempre, e-mail antes do Pix, checkout Stripe). natal = o <head> pôs html[data-natal="on"].
 *  html "hoje" = o corpo do origin/main 755ecc0a (pra comparar). recarga = a mesma aba; outraAba = só o sessionStorage zera. */
async function abrirPagina(o: { natal?: boolean; html?: "hoje" | "novo"; recarga?: boolean; outraAba?: boolean; natalAte?: string } = {}) {
  await dormir(20);
  (await import("@/landing/stripe-checkout"))._zerar();
  (await import("@/landing/pos-compra-app"))._zerarPosCompra();
  vi.resetModules();
  if (o.outraAba) sessionStorage.clear();
  else if (!o.recarga) {
    localStorage.clear(); sessionStorage.clear();
    for (const c of document.cookie.split(";")) { const n = c.split("=")[0].trim(); if (n) document.cookie = `${n}=; Max-Age=0; Path=/`; }
  }
  usarUa(IPHONE);
  window.history.replaceState(null, "", o.natal ? "/organizar?natal=1&utm_campaign=natal&fbclid=abc" : "/organizar?utm_content=c7&fbclid=abc");
  (window as unknown as { __eventosLanding?: Ev[] }).__eventosLanding = [];
  criadas = [];
  fbq = vi.fn();
  (window as unknown as { fbq?: unknown }).fbq = fbq;
  (window as unknown as { __ofertaApi?: unknown }).__ofertaApi = api;
  (window as unknown as { __stripeFalso?: unknown }).__stripeFalso = stripeFalso;
  const d = document.documentElement;
  for (const a of ["data-pagina", "data-checkout-ext", "data-vida", "data-checkout-aberto", "data-oem", "data-otp", "data-preco", "data-lpo", "data-bf", "data-uma", "data-natal"]) d.removeAttribute(a);
  d.setAttribute("data-t", "a"); d.setAttribute("data-oferta", "sempre"); d.setAttribute("data-checkout", "email"); d.setAttribute("data-lp", "atual"); d.setAttribute("data-cko", "atual"); d.setAttribute("data-pix", "atual");
  if (o.natal) d.setAttribute("data-natal", "on");
  (window as unknown as { __natalAte?: string }).__natalAte = o.natal ? (o.natalAte ?? "31/12") : undefined;
  (window as unknown as { __landing?: unknown }).__landing = { t: "a", oferta: "sempre", checkout: "email", lp: "atual", pix: "atual", cko: "atual", org_stripe: "on", org_stripe_forcado: false, ab_org_stripe: "on", stripe_pk: PK };
  const h = o.html === "hoje" ? HOJE : HTML;
  document.head.querySelectorAll("style[data-teste-natal]").forEach((s) => s.remove());
  const st = document.createElement("style"); st.setAttribute("data-teste-natal", ""); st.textContent = estilos(h); document.head.appendChild(st);
  document.body.removeAttribute("style");
  document.body.innerHTML = corpoDe(h);
  const m = await import("@/landing/stripe-checkout"); m._zerar();
  await import("@/landing/landing");
  await vi.waitFor(() => { if (!eventos().some((e) => e.nome === "landing_html")) throw new Error("sem landing_html"); }, { timeout: 30000, interval: 20 });
  await dormir(150);
}
afterEach(() => { usarUa(UA_ORIGINAL); (window as unknown as { __ofertaApi?: unknown }).__ofertaApi = undefined; (window as unknown as { __stripeFalso?: unknown }).__stripeFalso = undefined; });
const VOLATEIS = ["t_ms", "tela1_ms", "ttfb_ms", "landing_session_id", "landing_device_id", "atrib_em"];
const semVolateis = (e: Ev) => Object.fromEntries(Object.entries(e).filter(([k]) => !VOLATEIS.includes(k)));
const pagar = () => document.getElementById("oc-pagar") as HTMLButtonElement;
const campo = () => document.getElementById("lp-email-antes") as HTMLInputElement;
async function abrirCamada(email = "ana@exemplo.com") {
  campo().value = email; campo().dispatchEvent(new Event("input"));
  (document.getElementById("lp-pagar") as HTMLButtonElement).click();
  await vi.waitFor(() => { if (!document.querySelector('[data-testid="pe-falso"]') || !pagar() || pagar().hasAttribute("aria-disabled")) throw new Error("sem PE"); }, { timeout: 30000, interval: 20 });
}
async function gerarPix(email = "ana@exemplo.com") {
  await abrirCamada(email);
  pagar().click();
  await vi.waitFor(() => { if (!document.querySelector('[data-testid="oferta-pix"]')) throw new Error("sem pix"); }, { timeout: 30000, interval: 20 });
}
const paginaSumiu = async () => { (await import("@/landing/stripe-checkout"))._zerar(); srv.perguntas = []; };
const faixaPix = () => document.querySelector('[data-testid="pix-esperando-faixa"]');
const visivel = () => sp(textoVisivel(document.body));
/** o corpo depois do script, sem os elementos do Natal (a faixa, o selo, a âncora, o <script> e o <style> dele) e sem o espaço entre tags */
function domSemNatal(html: string): string {
  const d = document.createElement("div");
  d.innerHTML = html;
  d.querySelectorAll("[data-so-natal], [data-so-ano-novo], [data-so-prazo], [data-so-ultimo]").forEach((el) => el.remove());
  d.querySelectorAll("script, style").forEach((el) => { if (/NATAL_ATE|data-so-natal|PRECO_27_DE|data-so-ano-novo|__prazoAte|__semana|data-p34/.test(el.textContent ?? "")) el.remove(); });
  return d.innerHTML.replace(/>\s+</g, "><").trim();
}

describe("SEM o Natal: a página é a de hoje", { timeout: 120000 }, () => {
  it("HTML do corpo (depois do script), texto visível e eventos = os do origin/main 755ecc0a; 19,90; nada de Natal à vista", async () => {
    await abrirPagina({ html: "hoje" });
    const htmlHoje = document.body.innerHTML, textoHoje = visivel(), evHoje = eventos().map(semVolateis);
    await abrirPagina();
    expect(domSemNatal(document.body.innerHTML)).toBe(domSemNatal(htmlHoje));
    expect(document.body.innerHTML).not.toBe(htmlHoje); // (o Natal está lá, escondido)
    expect(visivel()).toBe(textoHoje);
    expect(eventos().map(semVolateis)).toEqual(evHoje);
    expect(visivel()).toContain("Pra sempre por R$ 19,90");
    expect(visivel()).not.toMatch(/27,90|Natal|NATAL/);
    expect(document.documentElement.hasAttribute("data-natal")).toBe(false);
  });
  it("o pagamento: pedido 'organizar' (19,90) com a ref de sempre (uuid), chaves organizar-stripe-*, Purchase 19,90; o Pix guardado sem página (como antes)", async () => {
    zerarSrv();
    await abrirPagina();
    await gerarPix();
    const c = criadas.at(-1)!;
    expect(c).toMatchObject({ pagina: "organizar", email: "ana@exemplo.com" });
    expect(String(c.ref)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-/);
    expect(sessionStorage.getItem("organizar-stripe-ref")).toBe(c.ref);
    expect(sessionStorage.getItem("natal-stripe-ref")).toBeNull();
    expect(sp(document.querySelector("#oc")!.textContent)).toContain("R$ 19,90");
    const ls = JSON.parse(localStorage.getItem("landing-pix-stripe-v1")!);
    expect(Object.keys(ls).sort()).toEqual(["em", "email", "pi", "ref", "v"]);
    srv.pis.get(String(ls.pi))!.status = "succeeded";
    await vi.waitFor(() => { if (!document.querySelector('[data-testid="oferta-pago"]')) throw new Error("sem pago"); }, { timeout: 30000, interval: 50 });
    expect(fbq).toHaveBeenCalledWith("track", "Purchase", expect.objectContaining({ value: 19.9, currency: "BRL" }), { eventID: ls.pi });
    for (const e of eventos().filter((x) => x.nome.startsWith("landing_"))) expect(e.pagina).toBe("organizar");
  });
});

describe("COM o Natal (?natal=1): R$ 27,90 em todo lugar, cobrado de verdade", { timeout: 120000 }, () => {
  it("faixa no topo, selo no cartão e âncora sem prazo; 27,90 no cartão, no botão, na barra fixa e no fim; nenhum 19,90 nem 'só hoje' à vista", async () => {
    await abrirPagina({ natal: true });
    const t = visivel();
    expect(t).toContain("PROMOÇÃO DE NATAL 🎄 Vitalício de R$ 97,90 por R$ 27,90 · paga uma vez");
    expect(sp(textoVisivel(document.querySelector(".lp-card-faixa")!))).toBe("Oferta de Natal 🎄 pagamento único");
    expect(sp(textoVisivel(document.querySelector("#lp-card")!))).toContain("De R$ 97,90 por ano Agora Pra sempre por R$ 27,90");
    expect(sp(textoVisivel(document.getElementById("lp-pagar")!))).toBe("Pagar R$ 27,90 no Pix");
    expect(sp(textoVisivel(document.getElementById("lp-fixo")!))).toBe("Quero organizar tudo · R$ 27,90");
    expect(sp(textoVisivel(document.getElementById("fim")!))).toContain("Sua vida inteira num app só, por R$ 27,90. Pra sempre.");
    expect(t).not.toContain("19,90");
    expect(t).not.toMatch(/só hoje|só até|25\/12|31\/12|BLACK|Oferta especial/i);
    // o topo da página: a faixa de Natal é a 1ª coisa à vista (a de sempre e a da Black escondidas)
    const faixas = [...document.querySelectorAll(".lp-promo")].filter((el) => textoVisivel(el).trim());
    expect(faixas).toHaveLength(1);
    expect(faixas[0].hasAttribute("data-so-natal")).toBe(true);
  });
  it("o NATAL_ATE (window.__natalAte) não aparece em lugar nenhum da página, seja qual for", async () => {
    await abrirPagina({ natal: true, natalAte: "28/12" });
    expect(visivel()).not.toMatch(/28\/12|25\/12|só até/i);
  });
  it("checkout: 'Gerar Pix de R$ 27,90' / 'Pagar R$ 27,90'; pedido 'p2027' com ref natal-<uuid>; chaves natal-stripe-*; Pix de 2790; Purchase 27,90 = PI; eventos com pagina 'natal'", async () => {
    zerarSrv();
    await abrirPagina({ natal: true });
    await abrirCamada();
    const camada = () => sp(document.querySelector("#oc")!.textContent);
    expect(camada()).toContain("R$ 27,90");
    expect(camada()).not.toMatch(/19,90|67,90/);
    expect(sp(pagar().textContent)).toBe("Gerar Pix de R$ 27,90");
    (document.querySelector('[data-metodo="card"]') as HTMLButtonElement).click();
    expect(sp(pagar().textContent)).toBe("Pagar R$ 27,90");
    (document.querySelector('[data-metodo="pix"]') as HTMLButtonElement).click();
    pagar().click();
    await vi.waitFor(() => { if (!document.querySelector('[data-testid="oferta-pix"]')) throw new Error("sem pix"); }, { timeout: 30000, interval: 20 });
    const c = criadas.at(-1)!;
    expect(c).toMatchObject({ pagina: "p2027", email: "ana@exemplo.com" });
    expect(c).not.toHaveProperty("braco_preco");
    expect(String(c.ref)).toMatch(/^natal-[0-9a-f]{8}-[0-9a-f]{4}-/);
    expect(String(c.url)).toContain("natal=1");
    expect((c.atrib as Record<string, unknown>).utm_campaign).toBe("natal");
    for (const x of criadas) expect(x.pagina).toBe("p2027");
    expect(sessionStorage.getItem("natal-stripe-ref")).toBe(c.ref);
    expect(sessionStorage.getItem("organizar-stripe-ref")).toBeNull();
    const pi = [...srv.pis.values()].at(-1)!;
    expect(pi).toMatchObject({ amount: 2790, pagina: "p2027", ref: c.ref });
    expect(sp(document.querySelector('[data-testid="oferta-pix"]')!.textContent)).not.toContain("19,90");
    const ls = JSON.parse(localStorage.getItem("landing-pix-stripe-v1")!);
    expect(ls).toMatchObject({ ref: c.ref, pi: pi.id, pagina: "p2027" });
    pi.status = "succeeded";
    await vi.waitFor(() => { if (!document.querySelector('[data-testid="oferta-pago"]')) throw new Error("sem pago"); }, { timeout: 30000, interval: 50 });
    expect(fbq).toHaveBeenCalledWith("track", "Purchase", expect.objectContaining({ value: 27.9, currency: "BRL" }), { eventID: pi.id });
    expect(fbq.mock.calls.filter((x) => x[1] === "InitiateCheckout").every((x) => x[2].value === 27.9)).toBe(true);
    expect(fbq.mock.calls.filter((x) => x[1] === "ViewContent").every((x) => x[2].value === 27.9)).toBe(true);
    const lands = eventos().filter((x) => x.nome.startsWith("landing_"));
    expect(lands.length).toBeGreaterThan(3);
    for (const e of lands) expect(e.pagina).toBe("natal");
    expect(JSON.stringify(eventos())).not.toContain(String(c.ref)); // a ref nunca vai em evento
  });
  it("no cartão: o mesmo pedido p2027 de 2790 é o confirmado", async () => {
    zerarSrv();
    await abrirPagina({ natal: true });
    await abrirCamada();
    (document.querySelector('[data-metodo="card"]') as HTMLButtonElement).click();
    pagar().click();
    await vi.waitFor(() => { if (!document.querySelector('[data-testid="oferta-pago"]')) throw new Error("sem pago"); }, { timeout: 30000, interval: 50 });
    const pagos = [...srv.pis.values()].filter((p) => p.status === "succeeded");
    expect(pagos).toHaveLength(1);
    expect(pagos[0]).toMatchObject({ amount: 2790, pagina: "p2027" });
    expect(fbq).toHaveBeenCalledWith("track", "Purchase", expect.objectContaining({ value: 27.9 }), { eventID: pagos[0].id });
  });
  it("recarga com o Pix de Natal ESPERANDO: a faixa diz 27,90 e o toque reabre o MESMO pedido p2027", async () => {
    zerarSrv();
    await abrirPagina({ natal: true });
    await gerarPix();
    const ref = sessionStorage.getItem("natal-stripe-ref")!;
    await paginaSumiu();
    await abrirPagina({ natal: true, recarga: true });
    await vi.waitFor(() => { if (!faixaPix()) throw new Error("sem a faixa"); }, { timeout: 30000, interval: 50 });
    expect(sp(faixaPix()!.querySelector("b")!.textContent)).toBe("Seu Pix de R$ 27,90 está esperando");
    expect(eventos().find((e) => e.nome === "landing_stripe_volta")).toMatchObject({ estado: "esperando", mesma_aba: true });
    criadas = [];
    (faixaPix()!.querySelector("button") as HTMLButtonElement).click();
    await vi.waitFor(() => { if (!document.querySelector('[data-testid="oferta-pix"]')) throw new Error("sem o pix"); }, { timeout: 30000, interval: 20 });
    expect([...new Set(criadas.map((c) => c.ref))]).toEqual([ref]);
    expect(srv.pis.size).toBe(1);
  });
  it("produção: o servidor que devolve o /organizar de 19,90 (ou outra página) pro Natal → stripe_preco_divergente e nada é confirmado; 2790/p2027 passa", async () => {
    for (const [resp, deveParar] of [[{ amount: 1990, pagina: "organizar" }, true], [{ amount: 2790, pagina: "organizar" }, true], [{ amount: 2790, pagina: "p2027" }, false]] as const) {
      const m = await import("@/landing/stripe-checkout");
      m._zerar();
      document.body.innerHTML = "";
      sessionStorage.clear();
      const evs: Array<[string, Record<string, unknown> | undefined]> = [];
      const pedidos: Array<Record<string, unknown>> = [];
      (window as unknown as { __ofertaApi?: unknown }).__ofertaApi = { criar: async (c: Record<string, unknown>) => { pedidos.push(c); return { ok: true, clientSecret: "pi_9_secret", pi: "pi_9", currency: "brl", ...resp }; }, status: async () => ({ ok: true, status: "requires_payment_method", pago: false }) };
      (window as unknown as { __stripeFalso?: unknown }).__stripeFalso = { elements: () => ({ create: () => ({ mount: () => {}, on: () => {} }), submit: async () => ({}) }), createPaymentMethod: async () => ({ paymentMethod: { id: "pm_1" } }), confirmPayment: async () => ({}), confirmPixPayment: async () => ({}) };
      m.abrirCheckout({ pk: PK, precoCentavos: 2790, pagina: "p2027", storagePrefix: "natal", prefixoRef: "natal", parcelasMax: 1, producao: true, evento: (n, d) => { evs.push([n, d]); }, pixel: () => {}, atrib: {}, sessao: "s", aparelho: "a", urlChegada: "https://www.coreaplicativo.com.br/organizar?natal=1", fbclid: null });
      await vi.waitFor(() => { if (!pedidos.length) throw new Error("sem pedido"); }, { timeout: 10000, interval: 20 });
      await dormir(100);
      expect(String(pedidos[0].ref)).toMatch(/^natal-/);
      expect(evs.some(([n, d]) => n === "landing_erro" && d?.onde === "stripe_preco_divergente"), JSON.stringify(resp)).toBe(deveParar);
      m._zerar();
    }
  });
});

describe("o Pix guardado de OUTRO preço nunca reabre (19,90 × Natal 27,90)", { timeout: 180000 }, () => {
  it("gerou o Pix de 19,90 e volta pelo anúncio de Natal (outra aba): sem faixa, o 'Pagar' nasce num pedido NOVO p2027 de 2790 — o de 19,90 nunca é reaproveitado", async () => {
    zerarSrv();
    await abrirPagina();
    await gerarPix("ana@exemplo.com");
    const piVelho = [...srv.pis.values()][0];
    expect(piVelho).toMatchObject({ amount: 1990, pagina: "organizar" });
    await paginaSumiu();
    await abrirPagina({ natal: true, outraAba: true });
    await vi.waitFor(() => { if (!eventos().some((e) => e.nome === "landing_stripe_volta")) throw new Error("sem volta"); }, { timeout: 30000, interval: 50 });
    expect(eventos().find((e) => e.nome === "landing_stripe_volta")).toMatchObject({ estado: "esperando", outro_preco: true });
    await dormir(200);
    expect(faixaPix()).toBeNull();
    expect(sessionStorage.getItem("natal-stripe-ref")).toBeNull();
    expect(campo().value).toBe("ana@exemplo.com"); // o e-mail volta no campo, como sempre
    criadas = [];
    await gerarPix("ana@exemplo.com");
    expect(criadas.every((c) => c.pagina === "p2027" && c.ref !== piVelho.ref && c.pi !== piVelho.id)).toBe(true);
    const novo = [...srv.pis.values()].at(-1)!;
    expect(novo).toMatchObject({ amount: 2790, pagina: "p2027" });
    expect(novo.id).not.toBe(piVelho.id);
    expect(sp(document.querySelector("#oc")!.textContent)).not.toContain("19,90");
  });
  it("na MESMA aba (o 19,90 gerado e depois o link de Natal): a ref do Natal é outra, nenhum pedido cruza", async () => {
    zerarSrv();
    await abrirPagina();
    await gerarPix();
    const refVelha = sessionStorage.getItem("organizar-stripe-ref")!;
    await paginaSumiu();
    await abrirPagina({ natal: true, recarga: true });
    await dormir(300);
    expect(faixaPix()).toBeNull();
    criadas = [];
    await gerarPix();
    expect(criadas.map((c) => c.ref)).not.toContain(refVelha);
    expect(criadas.every((c) => c.pagina === "p2027")).toBe(true);
    expect([...srv.pis.values()].map((p) => p.amount)).toEqual([1990, 2790]);
  });
  it("o contrário: gerou o Pix de Natal e volta SEM o Natal (outra aba): sem faixa de 27,90, o 'Pagar' é o pedido de 19,90 de sempre; o guardado de Natal fica", async () => {
    zerarSrv();
    await abrirPagina({ natal: true });
    await gerarPix();
    const piNatal = [...srv.pis.values()][0];
    await paginaSumiu();
    await abrirPagina({ outraAba: true });
    await vi.waitFor(() => { if (!eventos().some((e) => e.nome === "landing_stripe_volta")) throw new Error("sem volta"); }, { timeout: 30000, interval: 50 });
    await dormir(200);
    expect(faixaPix()).toBeNull();
    expect(visivel()).not.toContain("27,90");
    expect(JSON.parse(localStorage.getItem("landing-pix-stripe-v1")!)).toMatchObject({ pi: piNatal.id, pagina: "p2027" });
    criadas = [];
    await gerarPix();
    expect(criadas.every((c) => c.pagina === "organizar" && c.ref !== piNatal.ref && c.pi !== piNatal.id)).toBe(true);
    expect([...srv.pis.values()].at(-1)).toMatchObject({ amount: 1990, pagina: "organizar" });
    expect(sp(document.querySelector("#oc")!.textContent)).toContain("R$ 19,90");
  });
  it("o Pix do outro preço já PAGO: a volta reconhece ('Você já tem o CORE' + 'Pronto!'), nos dois sentidos", async () => {
    for (const [primeiro, depois] of [[false, true], [true, false]] as const) {
      zerarSrv();
      await abrirPagina({ natal: primeiro });
      await gerarPix();
      await paginaSumiu();
      [...srv.pis.values()][0].status = "succeeded";
      await abrirPagina({ natal: depois, outraAba: true });
      await vi.waitFor(() => { if (!document.querySelector('[data-testid="pos-tela-cheia"] [data-testid="pos-compra"]')) throw new Error("sem o pronto"); }, { timeout: 30000, interval: 50 });
      expect(document.querySelector('#lp-card [data-testid="landing-ja-tem"]')).not.toBeNull();
      expect(eventos().filter((e) => e.nome === "landing_stripe_volta")).toEqual([expect.objectContaining({ estado: "pago", outro_preco: true })]);
      expect(localStorage.getItem("landing-pix-stripe-v1")).toBeNull();
    }
  });
});
