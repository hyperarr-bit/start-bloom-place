// @vitest-environment node
/**
 * CAIXA DAS LOJAS no /vendas (01/12, dono: "sim"): Apple e Play pelo diário do RevenueCat (revenuecat_events), 1 vez por
 * transação, valor pago de verdade, dia da cobrança em BRT, reembolso zerando a transação, sem sandbox nem conta interna.
 * Antes: marcador da Meta + aviso de renovação a preço de tabela, no dia do marcador → nov/2026 Apple R$ 23.504 × real 20.168.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import * as caixa from "../../supabase/functions/_shared/lojas-caixa";
import { cobrancasDasLojas, itensLojaDoDia, linhasDeReposicao, somaPorDia, type EventoLojaRC } from "../../supabase/functions/_shared/lojas-caixa";
import * as painel from "../../supabase/functions/_shared/vendas-painel";
import { resumoDoDia, vendasDoDia } from "../../supabase/functions/_shared/vendas-painel";
import * as aviso from "../../supabase/functions/_shared/aviso-venda";

/** horário de Brasília → ISO (UTC) */
const brt = (dia: string, hm = "12:00") => new Date(Date.parse(`${dia}T${hm}:00-03:00`)).toISOString();
let n = 0;
const ev = (x: Partial<EventoLojaRC>): EventoLojaRC => ({
  id: `ev-${++n}`, type: "RENEWAL", environment: "PRODUCTION", store: "APP_STORE", product_id: "core_anual_97",
  purchased_at: brt("2026-11-14"), event_at: brt("2026-11-14", "12:01"), price: 17.8, price_in_purchased_currency: 97.9, currency: "BRL",
  transaction_id: `tx-${n}`, motivo: null, is_trial_conversion: true, origem: "webhook", user_id: null, app_user_id: "$RCAnonymousID:x", ...x,
});

describe("cobrancasDasLojas", () => {
  it("1 vez por transação, mesmo com o evento repetido (reentrega/PRODUCT_CHANGE)", () => {
    const a = ev({ transaction_id: "T1" });
    const c = cobrancasDasLojas([a, { ...a, id: "outro-id", type: "PRODUCT_CHANGE", event_at: brt("2026-11-14", "12:05") }]);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ transacao: "T1", origem: "apple", valor_cents: 9790, dia: "2026-11-14", plano: "anual", renovacao: false });
  });

  it("valor = o que foi pago (não o preço de tabela) e dia = cobrança em BRT, não o dia do aviso", () => {
    // cobrou 23:30 BRT do dia 08 (02:30 UTC do dia 09); o aviso chegou dias depois
    const c = cobrancasDasLojas([ev({ price_in_purchased_currency: 69.9, purchased_at: "2026-11-09T02:30:00Z", event_at: "2026-11-28T10:00:00Z" })]);
    expect(c[0]).toMatchObject({ dia: "2026-11-08", valor_cents: 6990 });
  });

  it("teste grátis (valor 0), sandbox, outra loja e conta interna ficam fora", () => {
    const c = cobrancasDasLojas([
      ev({ type: "INITIAL_PURCHASE", price_in_purchased_currency: 0, price: 0 }),
      ev({ environment: "SANDBOX" }),
      ev({ store: "STRIPE" }),
      ev({ user_id: "11111111-1111-1111-1111-111111111111" }),
      ev({ transaction_id: null }),
    ], (e) => e.user_id === "11111111-1111-1111-1111-111111111111");
    expect(c).toHaveLength(0);
  });

  it("reembolso zera a transação no dia DELA (a venda some do dia 14, não vira negativo no dia 20)", () => {
    const pago = ev({ transaction_id: "T2" });
    const reemb = ev({ type: "CANCELLATION", motivo: "CUSTOMER_SUPPORT", transaction_id: "T2", price_in_purchased_currency: -97.9, event_at: brt("2026-11-20") });
    const outra = ev({ transaction_id: "T3", price_in_purchased_currency: 24.9, product_id: "core_mensal", is_trial_conversion: false });
    const c = cobrancasDasLojas([pago, reemb, outra]);
    expect(c.find((x) => x.transacao === "T2")).toMatchObject({ bruto_cents: 9790, reembolso_cents: -9790, valor_cents: 0 });
    expect(somaPorDia(c)).toEqual({ "2026-11-14": { apple: { n: 1, cents: 2490 }, play: { n: 0, cents: 0 } } });
    expect(somaPorDia(c)["2026-11-20"]).toBeUndefined();
  });

  it("reembolso parcial desconta só a parte (o RC mostra R$ 1,18 de 97,90)", () => {
    const c = cobrancasDasLojas([ev({ transaction_id: "T4" }), ev({ type: "CANCELLATION", motivo: "CUSTOMER_SUPPORT", transaction_id: "T4", price_in_purchased_currency: -96.72 })]);
    expect(c[0].valor_cents).toBe(118);
  });

  it("cancelamento comum (UNSUBSCRIBE / BILLING_ERROR) não é reembolso; reembolso de cobrança fora da janela não mexe", () => {
    const c = cobrancasDasLojas([
      ev({ transaction_id: "T5" }),
      ev({ type: "CANCELLATION", motivo: "UNSUBSCRIBE", transaction_id: "T5", price_in_purchased_currency: 0 }),
      ev({ type: "CANCELLATION", motivo: "CUSTOMER_SUPPORT", transaction_id: "OUTUBRO", price_in_purchased_currency: -97.9 }),
    ]);
    expect(c.map((x) => [x.transacao, x.valor_cents])).toEqual([["T5", 9790]]);
  });

  it("Play (vitalício e mensal) e renovação mensal de verdade", () => {
    const c = cobrancasDasLojas([
      ev({ store: "PLAY_STORE", type: "NON_RENEWING_PURCHASE", product_id: "core_vitalicio_97", is_trial_conversion: null }),
      ev({ store: "PLAY_STORE", type: "RENEWAL", product_id: "core_mensal:coremensal", price_in_purchased_currency: 24.9, is_trial_conversion: false }),
    ]);
    expect(c.map((x) => [x.origem, x.plano, x.renovacao, x.valor_cents])).toEqual([["play", "vitalício", false, 9790], ["play", "mensal", true, 2490]]);
  });

  it("linha de reposição (API) vale como cobrança; o webhook ganha dela; reembolso anterior à leitura da API não desconta de novo", () => {
    const lida = brt("2026-12-01", "18:57");
    const api = ev({ id: "api:T6", origem: "backfill", transaction_id: "T6", price_in_purchased_currency: 1.18, event_at: lida });
    const reembAntigo = ev({ type: "CANCELLATION", motivo: "CUSTOMER_SUPPORT", transaction_id: "T6", price_in_purchased_currency: -96.72, event_at: brt("2026-11-12") });
    expect(cobrancasDasLojas([api, reembAntigo])[0].valor_cents).toBe(118);
    const reembNovo = ev({ type: "CANCELLATION", motivo: "CUSTOMER_SUPPORT", transaction_id: "T6", price_in_purchased_currency: -1.18, event_at: brt("2026-12-02") });
    expect(cobrancasDasLojas([api, reembAntigo, reembNovo])[0].valor_cents).toBe(0);
    const web = ev({ transaction_id: "T7" });
    expect(cobrancasDasLojas([ev({ id: "api:T7", origem: "backfill", transaction_id: "T7", price_in_purchased_currency: 24.9, event_at: lida }), web])[0].valor_cents).toBe(9790);
  });
});

describe("linhasDeReposicao", () => {
  const lida = "2026-12-01T21:57:00.000Z";
  const t = (x: Partial<caixa.TransacaoAPI>): caixa.TransacaoAPI => ({ transacao: "X", loja: "app_store", produto: "core_anual_97", cobradoEm: Date.parse(brt("2026-11-03")), valor_cents: 9790, tipo: "RENEWAL", fimDoTeste: true, ...x });

  it("põe a cobrança que o webhook não gravou e o reembolso que só a API mostra; rodar de novo não gera nada", () => {
    const diario = [ev({ transaction_id: "B" })];
    const api = [t({ transacao: "A" }), t({ transacao: "B", valor_cents: 0 }), t({ transacao: "C", valor_cents: 0, tipo: "INITIAL_PURCHASE" })];
    const r = linhasDeReposicao(diario, api, lida);
    expect(r.map((x) => [x.id, x.type, x.price_in_purchased_currency, x.origem])).toEqual([["api:A", "RENEWAL", 97.9, "backfill"], ["api:reembolso:B", "CANCELLATION", -97.9, "backfill"]]);
    const depois = cobrancasDasLojas([...diario, ...r]);
    expect(depois.map((x) => [x.transacao, x.valor_cents])).toEqual([["A", 9790], ["B", 0]]);
    expect(linhasDeReposicao([...diario, ...r], api, lida)).toEqual([]);
  });
});

describe("vendasDoDia com as lojas do diário", () => {
  it("ignora marcador e aviso de renovação (não soma 2x) e o resumo usa o líquido 82% / 85%", () => {
    const dia = "2026-11-18";
    const c = cobrancasDasLojas([
      ev({ purchased_at: brt(dia, "09:00") }),
      ev({ store: "PLAY_STORE", type: "RENEWAL", product_id: "core_mensal:coremensal", price_in_purchased_currency: 24.9, purchased_at: brt(dia, "10:00"), is_trial_conversion: false }),
    ]);
    const marcador = [{ event_name: "meta_capi_app_enviado", event_data: { tx: "subAapX" }, created_at: brt(dia) }];
    const linha = new Map([["subAapX", { id: "l", payment_method: "play_store", amount_cents: 9790, billing_period: "annual", customer_email: "a@b.com", revenuecat_subscription_id: "subAapX" }]]);
    const renov = [{ chave: "renov:subAapY:2027", origem: "apple" as const, valor_cents: 9790, plano: "anual", criado_em: brt(dia) }];
    const antigo = vendasDoDia([], marcador, linha, renov, dia);
    expect(antigo.porOrigem.apple).toEqual({ n: 2, cents: 19580 });
    const v = vendasDoDia([], marcador, linha, renov, dia, new Map(), itensLojaDoDia(c, dia));
    expect(v.porOrigem).toEqual({ pix: { n: 0, cents: 0 }, apple: { n: 1, cents: 9790 }, play: { n: 1, cents: 2490 } });
    expect(v.itens.map((i) => i.hora)).toEqual(["10:00", "09:00"]);
    const r = resumoDoDia(v, dia, 0, painel.iphoneDoDia(v.itens, [], {}, dia, "2026-11-20"));
    expect(r.iphone.liquido).toBe(80.3);
    expect(r.android.liquido).toBeCloseTo(21.17, 2);
    // 09/12 (aba Mês): imposto 17,5% sobre o que a pessoa pagou (97,90 + 24,90), não sobre o líquido; a conta fecha
    expect(r.iphone.imposto).toBeCloseTo(97.9 * 0.175, 2);
    expect(r.android.imposto).toBeCloseTo(24.9 * 0.175, 2);
    expect(r.conta).toMatchObject({ faturou: 122.8, taxaSite: 0, anuncio: 0 });
    expect(r.conta.taxaLojas).toBeCloseTo(97.9 - 80.3 + 24.9 - 21.17, 1);
    expect(r.conta.faturou - r.conta.taxaSite - r.conta.taxaLojas - r.conta.imposto - r.conta.anuncio).toBeCloseTo(r.conta.lucro, 1);
  });
});

/* ---------------------------------------------------------------- o handler de verdade, com banco em memória */
type Linha = Record<string, unknown>;
function consulta(linhas: Linha[]) {
  let rows = [...linhas];
  const q: Record<string, unknown> = {
    select: () => q,
    eq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] === v); return q; },
    neq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] !== null && r[c] !== undefined && r[c] !== v); return q; },
    in: (c: string, vs: unknown[]) => { rows = rows.filter((r) => vs.includes(r[c])); return q; },
    gte: (c: string, v: string) => { rows = rows.filter((r) => String(r[c] ?? "") >= v); return q; },
    order: () => q,
    limit: () => q,
    range: (a: number, b: number) => Promise.resolve({ data: rows.slice(a, b + 1), error: null }),
    maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
    then: (ok: (x: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(ok),
  };
  return q;
}
function handler(tabelas: Record<string, Linha[]>, env: Record<string, string> = {}) {
  let h: (req: Request) => Promise<Response> = async () => new Response();
  const raw = readFileSync(resolve(__dirname, "../../supabase/functions/vendas-painel/index.ts"), "utf8");
  const semImports = raw.replace(/^import[\s\S]*?from "[^"]+";\n/gm, "");
  const js = ts.transpileModule(semImports, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  const libs = { ...aviso, ...painel, ...caixa };
  const nomes = Object.keys(libs);
  const admin = { from: (t: string) => consulta(tabelas[t] ?? []) };
  const anon = { auth: { getUser: async () => ({ data: { user: { id: "admin-1" } } }) } };
  let cliente = 0;
  new Function("serve", "createClient", "Deno", "fetch", "console", ...nomes, js)(
    (f: typeof h) => { h = f; }, () => (cliente++ === 0 ? anon : admin),
    { env: { get: (k: string) => env[k] } }, vi.fn(async () => new Response("{}")), { log: () => {} }, ...nomes.map((k) => (libs as Record<string, unknown>)[k]),
  );
  return (body: unknown) => h(new Request("https://x.test", { method: "POST", headers: { Authorization: "Bearer t" }, body: JSON.stringify(body) }));
}

describe("vendas-painel (handler) · aba Vendas de hoje", () => {
  const hoje = aviso.diaBRT(Date.now());
  const hm = (h: string) => brt(hoje, h);
  const tabelas = () => ({
    user_roles: [{ user_id: "admin-1", role: "admin" }],
    subscriptions: [
      { id: "s1", user_id: "22222222-2222-2222-2222-222222222222", payment_method: "play_store", customer_email: "conta-teste@x.com", created_at: hm("08:00"), amount_cents: 9790, billing_period: "annual", revenuecat_subscription_id: "subAapTESTE" },
      { id: "s2", user_id: "u-2", payment_method: "play_store", customer_email: "c@x.com", created_at: hm("08:00"), amount_cents: 9790, billing_period: "annual", revenuecat_subscription_id: "subAapZ" },
    ],
    revenuecat_events: [
      ev({ id: "e1", transaction_id: "A1", purchased_at: hm("09:00") }),
      ev({ id: "e2", transaction_id: "A2", purchased_at: hm("09:30") }),
      ev({ id: "e3", type: "CANCELLATION", motivo: "CUSTOMER_SUPPORT", transaction_id: "A2", purchased_at: hm("09:30"), price_in_purchased_currency: -97.9 }),
      ev({ id: "e4", transaction_id: "A3", purchased_at: hm("10:00"), user_id: "22222222-2222-2222-2222-222222222222" }),
      ev({ id: "e5", transaction_id: "A4", purchased_at: hm("10:30"), environment: "SANDBOX" }),
      ev({ id: "e6", transaction_id: "P1", store: "PLAY_STORE", type: "NON_RENEWING_PURCHASE", product_id: "core_vitalicio_97", purchased_at: hm("11:00") }),
    ],
    analytics_events: [{ event_name: "meta_capi_app_enviado", event_data: { tx: "subAapZ" }, created_at: hm("09:05") }],
    venda_avisada: [{ chave: "renov:subAapZ:x", origem: "apple", valor_cents: 9790, plano: "anual", criado_em: hm("09:06"), renovacao: true }],
  });

  it("padrão: lojas pelo diário (sem reembolsada, sandbox nem conta de teste)", async () => {
    const r = await (await handler(tabelas())({ aba: "vendas" })).json();
    expect(r.fonteLojas).toBe("revenuecat");
    expect(r.porOrigem.apple).toEqual({ n: 1, cents: 9790 });
    expect(r.porOrigem.play).toEqual({ n: 1, cents: 9790 });
  });

  it("rollback PAINEL_LOJAS_FONTE=marcadores: volta à conta antiga", async () => {
    const r = await (await handler(tabelas(), { PAINEL_LOJAS_FONTE: "marcadores" })({ aba: "vendas" })).json();
    expect(r.fonteLojas).toBe("marcadores");
    expect(r.porOrigem.apple.n).toBe(1); // marcador e aviso do mesmo tx no mesmo dia = 1
    expect(r.porOrigem.play.n).toBe(0);
  });
});
