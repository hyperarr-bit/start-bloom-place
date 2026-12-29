/**
 * QUEM JÁ TEM O CORE PRA SEMPRE NÃO PAGA DE NOVO NO CHECKOUT DA STRIPE (28/12).
 * O Pix antigo (Asaas) já perguntava antes de gerar; o checkout da Stripe não perguntava, e quem digitava o e-mail de uma conta que já tinha o
 * vitalício pagava 2×. Trava:
 *   1. servidor: a pergunta é pelo e-mail gravado na compra; só o vitalício ativo segura; erro ou demora deixa pagar;
 *   2. servidor: só pergunta quando o e-mail chega (a hora de pagar); quem já tem não tem o PI mexido; já pago segue como sempre;
 *   3. página: a camada fecha, nada é confirmado na Stripe e a oferta vira "Você já tem o CORE" (Pix e cartão); outro e-mail compra normal;
 *      nas páginas sem esse cartão, o aviso sai embaixo do e-mail.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { emailJaTemOCore, registrarPagoEmDobro } from "../../supabase/functions/_shared/landing-travas";
import { criarOuReaproveitar, validarPedidoStripe, type ChamarStripe } from "../../supabase/functions/_shared/stripe-criar";

type Linha = Record<string, unknown>;
const VITALICIO = { status: "active", plan: "lifetime", billing_period: "lifetime", current_period_end: "2126-12-01T00:00:00Z" };
/** a tabela subscriptions com 1 linha por e-mail; guarda por qual e-mail perguntaram */
const banco = (linhas: Linha[], o: { erro?: boolean; quebra?: boolean; nunca?: boolean } = {}) => {
  const perguntas: unknown[] = [];
  const admin = { from: () => ({ select: () => ({ eq: (col: string, v: unknown) => {
    perguntas.push([col, v]);
    if (o.quebra) return Promise.reject(new Error("rede"));
    if (o.nunca) return new Promise(() => {});
    return Promise.resolve(o.erro ? { data: null, error: { message: "banco" } } : { data: linhas.filter((l) => l[col] === v), error: null });
  } }) }) };
  return { admin: admin as never, perguntas };
};

describe("servidor: este e-mail já tem o CORE pra sempre?", () => {
  it("vitalício ativo = sim (maiúsculas e espaços não atrapalham), 1 consulta pelo e-mail da compra", async () => {
    const b = banco([{ customer_email: "maria@email.com", ...VITALICIO }]);
    expect(await emailJaTemOCore(b.admin, " Maria@Email.com ")).toBe(true);
    expect(b.perguntas).toEqual([["customer_email", "maria@email.com"]]);
  });
  it("mensal, reembolsada, vencida, outro e-mail ou e-mail ruim = não (pode comprar)", async () => {
    const de = (l: Linha) => banco([{ customer_email: "maria@email.com", ...l }]).admin;
    expect(await emailJaTemOCore(de({ status: "active", plan: "core-pro", billing_period: "monthly", current_period_end: "2126-01-01T00:00:00Z" }), "maria@email.com")).toBe(false);
    expect(await emailJaTemOCore(de({ ...VITALICIO, status: "canceled" }), "maria@email.com")).toBe(false);
    expect(await emailJaTemOCore(de({ ...VITALICIO, current_period_end: "2025-01-01T00:00:00Z" }), "maria@email.com")).toBe(false);
    expect(await emailJaTemOCore(de(VITALICIO), "outra@email.com")).toBe(false);
    for (const ruim of [null, undefined, "", "maria", "maria@email"]) { const b = banco([]); expect(await emailJaTemOCore(b.admin, ruim)).toBe(false); expect(b.perguntas).toHaveLength(0); }
  });
  it("banco com erro, fora do ar ou lento = não sabe = deixa pagar", async () => {
    expect(await emailJaTemOCore(banco([], { erro: true }).admin, "maria@email.com")).toBe(false);
    expect(await emailJaTemOCore(banco([], { quebra: true }).admin, "maria@email.com")).toBe(false);
    expect(await emailJaTemOCore(banco([], { nunca: true }).admin, "maria@email.com", { tetoMs: 20 })).toBe(false);
  });
  it("sem dizer o teto, espera no máximo 1,5 s", async () => {
    vi.useFakeTimers();
    try {
      let r: boolean | null = null;
      void emailJaTemOCore(banco([], { nunca: true }).admin, "maria@email.com").then((v) => { r = v; });
      await vi.advanceTimersByTimeAsync(1400); expect(r).toBeNull();
      await vi.advanceTimersByTimeAsync(150); expect(r).toBe(false);
    } finally { vi.useRealTimers(); }
  });
  it("o chamado de pagamento em dobro diz onde devolver: Stripe (pi_…) ou Asaas", async () => {
    const chamado = async (orderId: string) => {
      let msg = "";
      const admin = { from: (t: string) => ({ insert: async (d: Linha) => { if (t === "support_tickets") msg = String(d.message); return { error: null }; } }) };
      await registrarPagoEmDobro(admin as never, { userId: "u1", orderId, amountCents: 2790, pedidoAnterior: null });
      return msg;
    };
    expect(await chamado("pi_3Abc")).toContain("Devolver pela Stripe.");
    expect(await chamado("LN_abc123")).toContain("Devolver pelo Asaas.");
  });
});

describe("servidor: criar o pagamento", () => {
  const REF = "natal-0f8a5c2e-1111-4222-8333-944455556666";
  const pedido = (o: Linha = {}) => validarPedidoStripe({ ref: REF, pagina: "p2027", ...o })!;
  const montar = (status = "requires_payment_method") => {
    const chamadas: string[] = [];
    const pi: Linha = { id: "pi_1", client_secret: "pi_1_secret_x", status, amount: 2790, currency: "brl", metadata: { ref: REF, pagina: "p2027" } };
    const f: ChamarStripe = async (caminho, pares) => { chamadas.push(`${pares ? "POST" : "GET"} ${caminho}`); return { ok: true, j: { ...pi } }; };
    const q: Linha = {}; for (const k of ["select", "eq", "order", "limit", "gte"]) q[k] = () => q;
    q.then = (ok: (v: unknown) => void) => ok({ data: [], count: 0, error: null });
    q.insert = async () => ({ error: null });
    return { chamadas, admin: { from: () => q } as never, stripe: f, log: () => {} };
  };
  const ctx = { userId: null, ip: null };
  it("ao abrir (sem e-mail) não pergunta; na hora de pagar pergunta 1×", async () => {
    const m = montar(), jaTem = vi.fn(async () => false);
    expect((await criarOuReaproveitar({ ...m, jaTem }, pedido(), {}, ctx)).corpo).toMatchObject({ ok: true, client_secret: "pi_1_secret_x" });
    expect(jaTem).not.toHaveBeenCalled();
    expect((await criarOuReaproveitar({ ...m, jaTem }, pedido({ pi: "pi_1", email: "Ana@Exemplo.com" }), {}, ctx)).corpo).toMatchObject({ ok: true, client_secret: "pi_1_secret_x", amount: 2790 });
    expect(jaTem.mock.calls).toEqual([["ana@exemplo.com"]]);
  });
  it("já tem: responde ja_tem, sem segredo de pagamento e sem mexer no PI", async () => {
    for (const status of ["requires_payment_method", "requires_action"]) {
      const m = montar(status);
      const r = await criarOuReaproveitar({ ...m, jaTem: async () => true }, pedido({ pi: "pi_1", email: "ana@exemplo.com" }), {}, ctx);
      expect(r).toEqual({ status: 200, corpo: { ok: false, ja_tem: true } });
      expect(m.chamadas).toEqual(["GET payment_intents/pi_1"]);
    }
  });
  it("pergunta JUNTO com a leitura do PI (uma não espera a outra)", async () => {
    let liberar: (v: boolean) => void = () => {};
    const m = montar(), jaTem = () => new Promise<boolean>((ok) => { liberar = ok; });
    const stripe: ChamarStripe = async (caminho, pares) => { if (!pares) liberar(false); return m.stripe(caminho, pares); }; // a resposta só vem depois do GET
    const r = await Promise.race([criarOuReaproveitar({ ...m, stripe, jaTem }, pedido({ pi: "pi_1", email: "ana@exemplo.com" }), {}, ctx), new Promise<null>((ok) => setTimeout(() => ok(null), 1000))]);
    expect(r?.corpo).toMatchObject({ ok: true, pi: "pi_1" });
  });
  it("a pergunta quebrou = a venda segue; sem a pergunta = o fluxo de sempre; pedido já pago nunca vira ja_tem", async () => {
    const p = pedido({ pi: "pi_1", email: "ana@exemplo.com" });
    expect((await criarOuReaproveitar({ ...montar(), jaTem: async () => { throw new Error("x"); } }, p, {}, ctx)).corpo).toMatchObject({ ok: true, pi: "pi_1" });
    expect((await criarOuReaproveitar(montar(), p, {}, ctx)).corpo).toMatchObject({ ok: true, pi: "pi_1" });
    expect((await criarOuReaproveitar({ ...montar("succeeded"), jaTem: async () => true }, p, {}, ctx)).corpo).toMatchObject({ ok: true, status: "succeeded" });
  });
  it("as 2 funções que criam pagamento perguntam", () => {
    for (const fn of ["stripe-lp27-criar", "stripe-criar"]) expect(readFileSync(resolve(__dirname, `../../supabase/functions/${fn}/index.ts`), "utf8")).toContain("jaTem: (email) => emailJaTemOCore(admin, email)");
  });
});

/* ───────── a página no jsdom (o mesmo jeito do organizar-stripe.test.ts) ───────── */
const HTML = readFileSync(resolve(__dirname, "../../landing.html"), "utf8");
const corpo = HTML.match(/<body>([\s\S]*)<\/body>/)![1].replace(/<script type="module"[^>]*><\/script>/, "");
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Ev = Linha & { nome: string };
type Janela = Window & { __eventosLanding?: Ev[]; __ofertaApi?: unknown; __stripeFalso?: unknown; __landing?: unknown; fbq?: unknown };
const w = window as unknown as Janela;
const nomes = () => (w.__eventosLanding ?? []).map((e) => e.nome);
const espera = (ok: () => unknown, oque: string) => vi.waitFor(() => { if (!ok()) throw new Error(`sem ${oque}`); }, { timeout: 10000, interval: 20 });
let criadas: Linha[] = [];
let confirmados: string[] = [];
const JA_TEM = "maria@exemplo.com";
const stripeFalso = () => ({
  elements: () => ({ create: () => ({ mount: (el: HTMLElement) => { el.innerHTML = '<div data-testid="pe-falso">PE</div>'; }, on: (e: string, cb: (x: unknown) => void) => { if (e === "ready") setTimeout(() => cb({}), 0); } }), submit: async () => ({}) }),
  createPaymentMethod: async () => ({ paymentMethod: { id: "pm_1" } }),
  confirmPayment: async () => { confirmados.push("card"); return { paymentIntent: { id: "pi_1", status: "succeeded" } }; },
  confirmPixPayment: async () => { confirmados.push("pix"); return { paymentIntent: { id: "pi_1", status: "requires_action", next_action: { type: "pix_display_qr_code", pix_display_qr_code: { data: "000201PIX", expires_at: Math.floor(Date.now() / 1000) + 1800 } } } }; },
});
async function abrirPagina() {
  await dormir(20);
  (await import("@/landing/stripe-checkout"))._zerar();
  vi.resetModules();
  localStorage.clear(); sessionStorage.clear();
  document.cookie.split(";").forEach((c) => { document.cookie = `${c.split("=")[0].trim()}=; Max-Age=0; Path=/`; });
  window.history.replaceState(null, "", "/organizar?utm_content=c7");
  w.__eventosLanding = []; w.fbq = vi.fn(); criadas = []; confirmados = [];
  w.__ofertaApi = {
    criar: async (c: Linha) => { criadas.push(c); return c.email === JA_TEM ? { ok: false, jaTem: true } : { ok: true, clientSecret: "pi_1_secret_a", pi: "pi_1", amount: 1990, currency: "brl", pagina: "organizar" }; },
    status: async () => ({ ok: true, status: "requires_action", pago: false }),
  };
  w.__stripeFalso = stripeFalso();
  const d = document.documentElement;
  for (const a of ["data-pagina", "data-checkout-ext", "data-hm-sem-parcelas", "data-pix", "data-vida", "data-checkout-aberto", "data-oem", "data-otp", "data-preco", "data-lpo"]) d.removeAttribute(a);
  for (const [k, v] of Object.entries({ t: "a", oferta: "sempre", checkout: "email", lp: "atual", cko: "atual", pix: "atual" })) d.setAttribute(`data-${k}`, v);
  w.__landing = { t: "a", oferta: "sempre", checkout: "email", lp: "atual", pix: "atual", cko: "atual", org_stripe: "on", org_stripe_forcado: false, ab_org_stripe: "on", stripe_pk: "pk_test_EXEMPLO123" };
  document.body.removeAttribute("style");
  document.body.innerHTML = corpo;
  (await import("@/landing/stripe-checkout"))._zerar();
  await import("@/landing/landing");
  await espera(() => nomes().includes("landing_html"), "landing_html");
  await dormir(100);
}
const botao = () => document.getElementById("oc-pagar") as HTMLButtonElement;
async function abrirPagamento(email: string) {
  const c = document.getElementById("lp-email-antes") as HTMLInputElement;
  c.value = email; c.dispatchEvent(new Event("input"));
  (document.getElementById("lp-pagar") as HTMLButtonElement).click();
  await espera(() => document.querySelector<HTMLElement>("#oc")?.hidden === false && document.querySelector('[data-testid="pe-falso"]') && botao() && !botao().hasAttribute("aria-disabled"), "checkout");
}
afterEach(() => { w.__ofertaApi = undefined; w.__stripeFalso = undefined; vi.unstubAllGlobals(); });

describe("página: quem já tem não paga de novo", { timeout: 60_000 }, () => {
  for (const metodo of ["pix", "card"] as const) it(`${metodo}: a camada fecha, nada é confirmado e a oferta vira "Você já tem o CORE" com o e-mail`, async () => {
    await abrirPagina();
    await abrirPagamento(JA_TEM);
    (document.querySelector(`[data-metodo="${metodo}"]`) as HTMLButtonElement).click();
    botao().click();
    await espera(() => document.querySelector<HTMLElement>("#oc")!.hidden, "camada fechada");
    const cartao = document.querySelector('[data-testid="landing-ja-tem"]')!;
    expect(cartao.textContent).toContain("Você já tem o CORE");
    expect(cartao.textContent).toContain(JA_TEM);
    expect(confirmados).toEqual([]);
    expect(criadas.at(-1)).toMatchObject({ email: JA_TEM });
    expect(cartao.closest<HTMLElement>("[data-fase]")!.dataset.fase).toBe("conta"); // o CSS da página esconde a oferta nesta fase
    expect(document.body.style.position).toBe(""); // a página destravou
    expect(nomes()).toContain("landing_stripe_ja_tem");
    expect((w.__eventosLanding ?? []).find((e) => e.nome === "landing_ja_tem")).toMatchObject({ via: "servidor" });
    for (const n of ["landing_erro", "landing_stripe_pagar_erro", "landing_stripe_pix_gerado", "landing_stripe_pago"]) expect(nomes()).not.toContain(n);
    expect(JSON.stringify(w.__eventosLanding)).not.toContain("@exemplo"); // o e-mail nunca vai em evento
  });

  it("“Não fui eu que comprei” devolve a oferta, e com outro e-mail o Pix sai normal", async () => {
    await abrirPagina();
    await abrirPagamento(JA_TEM);
    botao().click();
    await espera(() => document.getElementById("lp-nao-fui-eu"), "cartão");
    await dormir(60);
    document.getElementById("lp-nao-fui-eu")!.click();
    await espera(() => document.getElementById("lp-pagar"), "oferta de volta");
    await abrirPagamento("irma@exemplo.com");
    botao().click();
    await espera(() => document.querySelector('[data-testid="oferta-pix"]'), "Pix");
    expect(confirmados).toEqual(["pix"]);
    expect(criadas.at(-1)).toMatchObject({ email: "irma@exemplo.com" });
  });

  it("iPhone: o \"voltar\" gasto no iframe da demo não prende ninguém: a camada fecha sozinha, a página para no cartão e a compra seguinte sai", async () => {
    await abrirPagina();
    await abrirPagamento(JA_TEM);
    const voltar = vi.spyOn(history, "back").mockImplementation(() => {}); // o back() que não devolve o popstate
    const rolou = vi.fn(); const antes = HTMLElement.prototype.scrollIntoView; HTMLElement.prototype.scrollIntoView = rolou;
    try {
      botao().click();
      await espera(() => document.querySelector<HTMLElement>("#oc")!.hidden, "camada fechada pela reserva");
      expect(voltar).toHaveBeenCalledTimes(1);
      await espera(() => rolou.mock.contexts.some((c) => (c as HTMLElement).id === "oferta"), "rolagem até o cartão");
      expect(document.querySelector('[data-testid="landing-ja-tem"]')!.textContent).toContain(JA_TEM);
      document.getElementById("lp-nao-fui-eu")!.click();
      await espera(() => document.getElementById("lp-pagar"), "oferta de volta");
      await abrirPagamento("irma@exemplo.com");
      botao().click();
      await espera(() => document.querySelector('[data-testid="oferta-pix"]'), "Pix");
      expect(voltar).toHaveBeenCalledTimes(1); // ninguém mais mexeu no histórico
    } finally { voltar.mockRestore(); HTMLElement.prototype.scrollIntoView = antes; }
  });

  it("trocou o e-mail DENTRO da camada por um que já tem: em “Não fui eu”, ela reabre com o e-mail da página", async () => {
    await abrirPagina();
    await abrirPagamento("ana@exemplo.com");
    const c = document.getElementById("oc-email") as HTMLInputElement; c.value = JA_TEM; c.dispatchEvent(new Event("input"));
    botao().click();
    await espera(() => document.getElementById("lp-nao-fui-eu"), "cartão");
    await espera(() => document.querySelector<HTMLElement>("#oc")!.hidden, "camada fechada");
    document.getElementById("lp-nao-fui-eu")!.click();
    await espera(() => document.getElementById("lp-pagar"), "oferta de volta");
    await abrirPagamento("ana@exemplo.com");
    expect((document.getElementById("oc-email") as HTMLInputElement).value).toBe("ana@exemplo.com");
    botao().click();
    await espera(() => document.querySelector('[data-testid="oferta-pix"]'), "Pix");
    expect(criadas.at(-1)).toMatchObject({ email: "ana@exemplo.com" });
  });

  it("a resposta atrasada de um e-mail não fecha a camada reaberta com outro", async () => {
    await abrirPagina();
    let responder: (v: Linha) => void = () => {};
    const api = w.__ofertaApi as { criar: (c: Linha) => Promise<Linha> }, criar = api.criar;
    api.criar = (c) => (c.email === JA_TEM ? new Promise((ok) => { responder = ok; }) : criar(c));
    await abrirPagamento(JA_TEM);
    botao().click();
    await espera(() => botao().hasAttribute("aria-busy"), "pedido na rua");
    document.getElementById("oc-x")!.click();
    await espera(() => document.querySelector<HTMLElement>("#oc")!.hidden, "camada fechada no X");
    const c = document.getElementById("lp-email-antes") as HTMLInputElement; c.value = "irma@exemplo.com"; c.dispatchEvent(new Event("input"));
    (document.getElementById("lp-pagar") as HTMLButtonElement).click();
    await espera(() => document.querySelector<HTMLElement>("#oc")!.hidden === false, "camada reaberta");
    responder({ ok: false, jaTem: true });
    await dormir(900);
    expect(document.querySelector<HTMLElement>("#oc")!.hidden).toBe(false);
    expect(nomes()).not.toContain("landing_stripe_ja_tem");
    await espera(() => !botao().hasAttribute("aria-busy") && !botao().hasAttribute("aria-disabled"), "botão de volta");
    botao().click();
    await espera(() => document.querySelector('[data-testid="oferta-pix"]'), "Pix");
    expect(criadas.at(-1)).toMatchObject({ email: "irma@exemplo.com" });
  });

  it("página sem o cartão (as outras ofertas): o aviso sai embaixo do e-mail; o ja_tem do servidor chega até aqui", async () => {
    const m = await import("@/landing/stripe-checkout");
    m._zerar();
    document.body.innerHTML = ""; sessionStorage.clear(); confirmados = [];
    w.__stripeFalso = stripeFalso();
    vi.stubGlobal("fetch", async (_u: string, o: { body: string }) => { const c = JSON.parse(o.body) as Linha; return { ok: true, json: async () => (c.email ? { ok: false, ja_tem: true } : { ok: true, client_secret: "pi_1_secret_a", pi: "pi_1", amount: 6790, currency: "brl" }) }; });
    const evs: string[] = [];
    void m.abrirCheckout({ pk: "pk_test_EXEMPLO123", precoCentavos: 6790, parcelasMax: 1, producao: true, evento: (n) => { evs.push(n); }, pixel: () => {}, atrib: {}, sessao: "s", aparelho: "a", urlChegada: "https://www.coreaplicativo.com.br/oferta", fbclid: null });
    await espera(() => document.querySelector('[data-testid="pe-falso"]') && !botao().hasAttribute("aria-disabled"), "checkout");
    const c = document.getElementById("oc-email") as HTMLInputElement; c.value = JA_TEM; c.dispatchEvent(new Event("input"));
    botao().click();
    await espera(() => evs.includes("landing_stripe_ja_tem"), "aviso");
    const erro = document.getElementById("oc-email-erro")!;
    expect(erro.hidden).toBe(false);
    expect(erro.textContent).toBe("Esse e-mail já tem o CORE pra sempre. É só entrar no app com ele, sem pagar de novo.");
    expect(document.querySelector<HTMLElement>("#oc")!.hidden).toBe(false);
    await espera(() => !botao().hasAttribute("aria-busy"), "botão de volta");
    expect(confirmados).toEqual([]);
    m._zerar();
  });
});
