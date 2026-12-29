/**
 * STRIPE (04/11, /oferta) — supabase/functions/_shared/stripe.ts e stripe-criar.ts com um banco falso:
 * assinatura errada/sem secret → 401; payment_intent.succeeded → libera 1× + 1 Purchase (event_id = PI, valor real) + stripe_venda
 * (pix|card, parcelas) + e-mail + aviso; repetido não duplica; outro valor/página → ignorado + alarme 1×; estorno/chargeback
 * desliga só a linha; pago depois do estorno não libera; Pix tardio (webhook depois) libera; e-mail que falha → 500 até 5×.
 * stripe-criar: valor SEMPRE do servidor, Pix + cartão + parcelas, limite por IP; stripe-status não vaza; /vendas com Stripe.
 */
import { OFERTAS_STRIPE, bracoPrecoLiberado, valorEsperadoOferta } from "../../supabase/functions/_shared/stripe-ofertas";
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createHmac } from "node:crypto";
import { assinaturaOk, tratarStripe, STRIPE_PRECO_CENTAVOS, type DepsStripe } from "../../supabase/functions/_shared/stripe";
import { criarOuReaproveitar, idemDoPedido, ipPodeCriar, metadataDoPedido, paramsAtualizar, paramsCriar, piServeProBraco, respostaStatus, validarPedidoStripe, LIMITE_POR_IP, type ChamarStripe } from "../../supabase/functions/_shared/stripe-criar";
import { tituloVenda, vendaPix } from "../../supabase/functions/_shared/aviso-venda";
import { funilOferta, resumoDoDia, taxaSiteCents, vendasDoDia } from "../../supabase/functions/_shared/vendas-painel";

const WHSEC = "whsec_teste123";
type Linha = Record<string, unknown>;
const AGORA = new Date("2026-11-04T15:00:00Z");

function bancoFalso() {
  const db = { subscriptions: [] as Linha[], webhook_events: new Map<string, string>(), analytics_events: [] as Linha[], users: new Map<string, { id: string; email: string | null }>() };
  let seq = 0;
  const from = (tabela: string) => {
    const filtros: Array<(r: Linha) => boolean> = [];
    let op: { tipo: "select" | "insert" | "update" | "delete"; dados?: Linha } = { tipo: "select" };
    let unico = false, contar = false;
    const exec = async () => {
      await new Promise((r) => setTimeout(r, 0));
      const casa = (r: Linha) => filtros.every((f) => f(r));
      if (tabela === "webhook_events") {
        if (op.tipo === "insert") { const id = String(op.dados!.id); if (db.webhook_events.has(id)) return { error: { code: "23505", message: "duplicate" } }; db.webhook_events.set(id, new Date().toISOString()); return { error: null }; }
        const linhas = [...db.webhook_events.entries()].map(([id, processed_at]) => ({ id, processed_at }));
        if (op.tipo === "delete") { for (const l of linhas.filter(casa)) db.webhook_events.delete(l.id); return { error: null }; }
        const a = linhas.filter(casa); return { data: unico ? a[0] ?? null : a, error: null };
      }
      const tb = tabela === "subscriptions" ? db.subscriptions : db.analytics_events;
      if (contar) return { count: tb.filter(casa).length, error: null };
      if (op.tipo === "insert") { tb.push({ id: `l${++seq}`, created_at: new Date().toISOString(), ...op.dados }); return { error: null }; }
      if (op.tipo === "update") { for (const r of tb.filter(casa)) Object.assign(r, op.dados); return { error: null }; }
      const a = tb.filter(casa).map((r) => ({ ...r })); return { data: unico ? a[0] ?? null : a, error: null };
    };
    const q: Record<string, unknown> = {
      select: (_c?: string, o?: { head?: boolean }) => { if (op.tipo !== "update") op = { tipo: "select" }; if (o?.head) contar = true; return q; },
      insert: (d: Linha) => { op = { tipo: "insert", dados: d }; return q; },
      update: (d: Linha) => { op = { tipo: "update", dados: d }; return q; },
      delete: () => { op = { tipo: "delete" }; return q; },
      eq: (k: string, v: unknown) => { const [col, sub] = k.split("->>"); filtros.push((r) => (sub ? String((r[col] as Linha | undefined)?.[sub] ?? "") : r[k]) === v); return q; },
      gte: (k: string, v: string) => { filtros.push((r) => String(r[k] ?? "") >= v); return q; },
      limit: () => q,
      order: () => q,
      in: (k: string, vs: unknown[]) => { filtros.push((r) => vs.includes(r[k])); return q; },
      maybeSingle: () => { unico = true; return q; },
      then: (ok: (v: unknown) => unknown, erro: (e: unknown) => unknown) => exec().then(ok, erro),
    };
    return q;
  };
  const auth = { admin: {
    getUserById: async (id: string) => ({ data: { user: db.users.get(id) ?? null }, error: null }),
    updateUserById: async (id: string, a: Linha) => { const e = String(a.email ?? ""); if ([...db.users.values()].some((u) => u.email === e && u.id !== id)) return { data: null, error: { message: "already registered" } }; const u = db.users.get(id)!; u.email = e; return { data: { user: u }, error: null }; },
    createUser: async (a: Linha) => { if ([...db.users.values()].some((u) => u.email === String(a.email))) return { data: { user: null }, error: { message: "email_exists" } }; const id = `u_novo${++seq}`; const u = { id, email: String(a.email) }; db.users.set(id, u); return { data: { user: u }, error: null }; },
  } };
  return { db, admin: { from, auth } };
}

function montar() {
  const b = bancoFalso();
  const saida = { emails: [] as Array<{ para: string; html: string }>, capi: [] as Linha[], avisos: [] as string[], push: [] as Array<{ titulo: string }>, logs: [] as string[] };
  let falharEmail = false;
  const deps: DepsStripe = {
    admin: b.admin as never, secret: WHSEC,
    acharConta: async (e) => [...b.db.users.values()].find((u) => u.email === e.toLowerCase())?.id ?? null,
    enviarEmail: async (para, _a, html) => { if (falharEmail) return false; saida.emails.push({ para, html }); return true; },
    mandarCapi: async (c) => { saida.capi.push(c); return true; },
    avisarVenda: async (id) => { saida.avisos.push(id); },
    avisarDono: async (titulo) => { saida.push.push({ titulo }); },
    buscarCobranca: async () => ({ metodo: "card", parcelas: 3 }),
    log: (p, d) => { saida.logs.push(`${p} ${JSON.stringify(d ?? {})}`); },
    agora: () => AGORA,
  };
  return { ...b, deps, saida, falhar: (v: boolean) => { falharEmail = v; } };
}
const assinar = (corpo: string, t = Math.floor(AGORA.getTime() / 1000), segredo = WHSEC) => `t=${t},v1=${createHmac("sha256", segredo).update(`${t}.${corpo}`).digest("hex")}`;
let nEvt = 0;
const evento = (type: string, object: Linha, id = `evt_${++nEvt}`, livemode = true) => JSON.stringify({ id, type, livemode, data: { object } });
const pi = (o: Partial<Linha> & { metadata?: Linha } = {}) => ({
  id: "pi_3Abc", object: "payment_intent", amount: 6790, amount_received: 6790, currency: "brl", status: "succeeded", livemode: true, latest_charge: "ch_1",
  ...o, metadata: { ref: "0f8a5c2e-1111-4222-8333-944455556666", pagina: "oferta", email: "maria@exemplo.com", fbp: "fb.1.1.abc", fbclid: "IwAR_x", ip: "200.1.2.3", ua: "Mozilla/5.0 iPhone", url: "https://www.coreaplicativo.com.br/oferta?utm_content=c7", criado_em: "2026-11-04T14:58:00.000Z", ...(o.metadata ?? {}) },
});
const mandar = (m: ReturnType<typeof montar>, corpo: string, assinatura = assinar(corpo)) => tratarStripe(m.deps, { assinatura, corpo });

describe("assinatura", () => {
  it("errada, de outro segredo, velha (> 5 min), ausente ou sem secret → 401 e nada acontece", async () => {
    const m = montar();
    const c = evento("payment_intent.succeeded", pi());
    expect((await mandar(m, c, "t=1,v1=abc")).status).toBe(401);
    expect((await mandar(m, c, assinar(c, undefined, "whsec_outro"))).status).toBe(401);
    expect((await mandar(m, c, assinar(c, Math.floor(AGORA.getTime() / 1000) - 400))).status).toBe(401);
    expect((await tratarStripe({ ...m.deps, secret: null }, { assinatura: assinar(c), corpo: c })).status).toBe(401);
    expect((await mandar(m, `${c} `, assinar(c))).status).toBe(401); // corpo mexido
    expect(m.db.subscriptions).toHaveLength(0);
    expect(m.db.webhook_events.size).toBe(0);
    expect(await assinaturaOk(c, `${assinar(c)},v1=lixo`, WHSEC, Math.floor(AGORA.getTime() / 1000))).toBe(true); // vários v1 (rotação do segredo)
  });
});

describe("payment_intent.succeeded", () => {
  it("libera o VITALÍCIO (linha stripe, valor real, PI no pedido) + 1 e-mail + 1 Purchase (event_id = PI) + stripe_venda (card, 3x) + aviso", async () => {
    const m = montar();
    m.db.users.set("u_anon", { id: "u_anon", email: null });
    const r = await mandar(m, evento("payment_intent.succeeded", pi({ metadata: { user_id: "u_anon" } })));
    expect(r).toMatchObject({ status: 200, corpo: { liberado: true, novo: true, via: "ref_batizada" } });
    expect(m.db.subscriptions).toHaveLength(1);
    expect(m.db.subscriptions[0]).toMatchObject({ user_id: "u_anon", status: "active", plan: "lifetime", billing_period: "lifetime", payment_method: "stripe", abacatepay_billing_id: "pi_3Abc", amount_cents: 6790, customer_email: "maria@exemplo.com" });
    expect(m.db.users.get("u_anon")!.email).toBe("maria@exemplo.com");
    expect(m.saida.emails).toHaveLength(1);
    expect(m.saida.capi).toHaveLength(1);
    const ev = (m.saida.capi[0].data as Linha[])[0] as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(ev).toMatchObject({ event_name: "Purchase", event_id: "pi_3Abc", event_source_url: "https://www.coreaplicativo.com.br/oferta?utm_content=c7" });
    expect(ev.custom_data).toMatchObject({ value: 67.9, currency: "BRL", content_name: "CORE vitalício (Stripe)" });
    expect(ev.user_data).toMatchObject({ fbp: "fb.1.1.abc", client_ip_address: "200.1.2.3", client_user_agent: "Mozilla/5.0 iPhone" });
    expect(ev.user_data.fbc).toBe(`fb.1.${Date.parse("2026-11-04T14:58:00.000Z")}.IwAR_x`);
    const v = m.db.analytics_events.filter((e) => e.event_name === "stripe_venda");
    expect(v).toHaveLength(1);
    expect(v[0].event_data).toMatchObject({ pi: "pi_3Abc", valor_cents: 6790, metodo: "card", parcelas: 3, pagina: "oferta" });
    expect(m.saida.avisos).toHaveLength(1);
    expect(m.saida.logs.join("\n")).not.toContain("maria@exemplo.com");
  });

  it("06/11: o braço da página da /oferta (metadata do PI) vai pro stripe_venda; sem ele, o stripe_venda não ganha o campo", async () => {
    for (const [md, esperado] of [[{ braco_lp_oferta: "nova" }, "nova"], [{}, undefined]] as const) {
      const m = montar();
      m.db.users.set("u_anon", { id: "u_anon", email: null });
      await mandar(m, evento("payment_intent.succeeded", pi({ metadata: { user_id: "u_anon", ...md } })));
      const v = m.db.analytics_events.find((e) => e.event_name === "stripe_venda")!;
      expect((v.event_data as Record<string, unknown>).braco_lp_oferta).toBe(esperado);
      expect(m.saida.capi).toHaveLength(1);
      expect(JSON.stringify(m.saida.capi[0])).not.toContain("braco_lp_oferta"); // a CAPI não muda
    }
  });

  it("repetido (mesmo evento) e reenvio com outro id de evento → nada em dobro", async () => {
    const m = montar();
    const c = evento("payment_intent.succeeded", pi(), "evt_fixo");
    await mandar(m, c);
    expect((await mandar(m, c)).corpo).toMatchObject({ duplicado: true });
    await mandar(m, evento("payment_intent.succeeded", pi()));
    expect(m.db.subscriptions).toHaveLength(1);
    expect(m.saida.emails).toHaveLength(1);
    expect(m.saida.capi).toHaveLength(1);
    expect(m.saida.avisos).toHaveLength(1);
    expect(m.db.analytics_events.filter((e) => e.event_name === "stripe_venda")).toHaveLength(1);
  });

  for (const [motivo, o] of [["valor", { amount: 2790, amount_received: 2790 }], ["valor", { currency: "usd" }], ["outra_pagina", { metadata: { pagina: "vida" } }], ["status", { status: "processing" }]] as const) {
    it(`ignorado (${motivo}: ${JSON.stringify(o)}) → não libera + stripe_venda_ignorada + push "Venda Stripe IGNORADA" 1× por PI`, async () => {
      const m = montar();
      await mandar(m, evento("payment_intent.succeeded", pi(o as Partial<Linha>)));
      await mandar(m, evento("payment_intent.succeeded", pi(o as Partial<Linha>)));
      expect(m.db.subscriptions).toHaveLength(0);
      expect(m.saida.capi).toHaveLength(0);
      const al = m.db.analytics_events.filter((e) => e.event_name === "stripe_venda_ignorada");
      expect(al).toHaveLength(1);
      expect(al[0].event_data).toMatchObject({ motivo, pi: "pi_3Abc", email: "ma***@exemplo.com" });
      expect(m.saida.push).toEqual([{ titulo: `⚠️ Venda Stripe IGNORADA: ${motivo}` }]);
    });
  }

  it("Pix tardio: o webhook chega depois (página fechada) e libera igual, pelo e-mail (sem sessão)", async () => {
    const m = montar();
    m.db.users.set("u_maria", { id: "u_maria", email: "maria@exemplo.com" });
    m.deps.buscarCobranca = async () => ({ metodo: "pix", parcelas: null });
    const r = await mandar(m, evento("payment_intent.succeeded", pi({ id: "pi_pix9" })));
    expect(r.corpo).toMatchObject({ novo: true, via: "email" });
    expect(m.db.subscriptions[0]).toMatchObject({ user_id: "u_maria", abacatepay_billing_id: "pi_pix9" });
    expect(m.db.analytics_events.find((e) => e.event_name === "stripe_venda")!.event_data).toMatchObject({ metodo: "pix", parcelas: null });
  });

  it("sessão de OUTRA conta (outro e-mail) → a compra vai pro e-mail do comprador + stripe_conta_divergente 1×", async () => {
    const m = montar();
    m.db.users.set("u_logada", { id: "u_logada", email: "joao@outro.com" });
    const r = await mandar(m, evento("payment_intent.succeeded", pi({ metadata: { user_id: "u_logada" } })));
    expect(r.corpo).toMatchObject({ via: "nova" });
    expect(m.db.subscriptions[0].user_id).not.toBe("u_logada");
    await mandar(m, evento("payment_intent.succeeded", pi({ metadata: { user_id: "u_logada" } })));
    expect(m.db.analytics_events.filter((e) => e.event_name === "stripe_conta_divergente")).toHaveLength(1);
  });

  it("quem já tem o Pix ANUAL ganha uma linha nova (a do Pix fica intacta)", async () => {
    const m = montar();
    m.db.users.set("u_maria", { id: "u_maria", email: "maria@exemplo.com" });
    m.db.subscriptions.push({ id: "anual", user_id: "u_maria", status: "active", plan: "core-pro", billing_period: "annual", payment_method: "pix", abacatepay_billing_id: "qr_anual", amount_cents: 2790, current_period_end: "2027-10-30T00:00:00Z" });
    await mandar(m, evento("payment_intent.succeeded", pi()));
    expect(m.db.subscriptions).toHaveLength(2);
    expect(m.db.subscriptions.find((x) => x.id === "anual")).toMatchObject({ payment_method: "pix", status: "active" });
  });

  it("e-mail que falha → 500 (a Stripe reenvia) sem 2º crédito/Purchase; 5ª falha → 200 + stripe_email_falhou + push 1×", async () => {
    const m = montar();
    m.falhar(true);
    const c = evento("payment_intent.succeeded", pi(), "evt_email");
    const st: number[] = [];
    for (let i = 0; i < 6; i++) st.push((await mandar(m, c)).status);
    expect(st).toEqual([500, 500, 500, 500, 200, 200]);
    expect(m.db.subscriptions).toHaveLength(1);
    expect(m.saida.capi).toHaveLength(1);
    expect(m.db.analytics_events.filter((e) => e.event_name === "stripe_email_falhou")).toHaveLength(1);
    expect(m.saida.push.filter((p) => p.titulo.includes("e-mail da compra NÃO saiu"))).toHaveLength(1);
    const m2 = montar();
    m2.falhar(true);
    const c2 = evento("payment_intent.succeeded", pi(), "evt_email2");
    expect((await mandar(m2, c2)).status).toBe(500);
    m2.falhar(false);
    expect((await mandar(m2, c2)).status).toBe(200);
    expect(m2.saida.emails).toHaveLength(1);
    expect(m2.saida.capi).toHaveLength(1);
  });
});

/* ───────── 23/11: indique e ganhe — a venda indicada (metadata.indicador) e o estorno ───────── */
describe("indique e ganhe no webhook", () => {
  const comIndique = () => {
    const m = montar();
    const reg: Array<{ indicador: string; venda: Record<string, unknown> }> = [];
    const canc: string[] = [];
    let falhar = false;
    let resultadoCancelar: Record<string, unknown> = { venda: "cancelada", pausou: false };
    m.deps.indique = {
      registrar: async (indicador, venda) => { if (falhar) throw new Error("banco caiu"); reg.push({ indicador, venda: venda as unknown as Record<string, unknown> }); return { r: "gravada" }; },
      cancelar: async (p, o) => { canc.push(o?.parcial ? `${p}:parcial` : p); return resultadoCancelar; },
    };
    return { m, reg, canc, falhar: () => { falhar = true; }, cancelarDevolve: (r: Record<string, unknown>) => { resultadoCancelar = r; } };
  };
  it("venda com metadata.indicador → registra 1× com PI, valor, e-mail, conta e aparelho (cliente novo)", async () => {
    const { m, reg } = comIndique();
    const r = await mandar(m, evento("payment_intent.succeeded", pi({ metadata: { indicador: "ANA7K2", aparelho: "dev_bia_456" } })));
    expect(r.corpo).toMatchObject({ liberado: true, novo: true });
    expect(reg).toHaveLength(1);
    expect(reg[0]).toMatchObject({ indicador: "ANA7K2", venda: { pi: "pi_3Abc", valorCents: 6790, email: "maria@exemplo.com", aparelho: "dev_bia_456", jaEraCliente: false } });
    expect(reg[0].venda.userId).toBeTruthy();
    expect(reg[0].venda).toMatchObject({ metodo: "card", ip: "200.1.2.3" }); // cartão → carência de 30 dias; IP pra trava "revisar"
  });
  it("sem indicador → nada; sem a env (deps.indique ausente) → o webhook de hoje", async () => {
    const { m, reg } = comIndique();
    await mandar(m, evento("payment_intent.succeeded", pi()));
    expect(reg).toHaveLength(0);
    const m2 = montar();
    expect((await mandar(m2, evento("payment_intent.succeeded", pi({ metadata: { indicador: "ANA7K2" } })))).corpo).toMatchObject({ liberado: true, novo: true });
  });
  it("falha ao gravar a comissão NÃO segura a compra: acesso + e-mail saem, e o dono recebe alarme 1×", async () => {
    const { m, falhar } = comIndique();
    falhar();
    const r = await mandar(m, evento("payment_intent.succeeded", pi({ metadata: { indicador: "ANA7K2" } })));
    expect(r.status).toBe(200);
    expect(m.saida.emails).toHaveLength(1);
    expect(m.saida.push.filter((p) => p.titulo.includes("Indique"))).toHaveLength(1);
  });
  it("estorno total e contestação → cancela a comissão daquele PI; PARCIAL também cancela (críticas 17/11), sem cortar o acesso", async () => {
    const { m, canc } = comIndique();
    await mandar(m, evento("payment_intent.succeeded", pi({ metadata: { indicador: "ANA7K2" } })));
    expect((await mandar(m, evento("charge.refunded", { id: "ch_1", payment_intent: "pi_3Abc", refunded: false, amount_refunded: 3395 }))).corpo).toMatchObject({ ignorado: "parcial" });
    expect(canc).toEqual(["pi_3Abc:parcial"]);
    expect(m.db.subscriptions.find((x) => x.abacatepay_billing_id === "pi_3Abc")!.status).toBe("active"); // o acesso fica
    await mandar(m, evento("charge.refunded", { id: "ch_1", payment_intent: "pi_3Abc", refunded: true }));
    await mandar(m, evento("charge.dispute.created", { id: "dp_1", payment_intent: "pi_3Abc" }));
    expect(canc).toEqual(["pi_3Abc:parcial", "pi_3Abc", "pi_3Abc"]);
  });
  it("devolução DEPOIS do Pix da comissão → push pro dono 1× (antes: só ia pro log)", async () => {
    const { m, cancelarDevolve } = comIndique();
    await mandar(m, evento("payment_intent.succeeded", pi({ metadata: { indicador: "ANA7K2" } })));
    cancelarDevolve({ venda: "ja_paga", pausou: false, comissao_cents: 3395 });
    await mandar(m, evento("charge.refunded", { id: "ch_1", payment_intent: "pi_3Abc", refunded: true }));
    await mandar(m, evento("charge.dispute.created", { id: "dp_1", payment_intent: "pi_3Abc" }));
    const avisos = m.saida.push.filter((p) => p.titulo.includes("DEPOIS do Pix"));
    expect(avisos).toHaveLength(1);
  });
  it("comissão que não gravou: o alarme guarda o indicador (o Pix de segunda tenta de novo; o /admin reprocessa pelo PI)", async () => {
    const { m, falhar } = comIndique();
    falhar();
    await mandar(m, evento("payment_intent.succeeded", pi({ metadata: { indicador: "ANA7K2" } })));
    const ev = (m.db.analytics_events ?? []).find((x) => x.event_name === "indique_falhou");
    expect(ev?.event_data).toMatchObject({ pi: "pi_3Abc", onde: "venda", indicador: "ANA7K2" });
  });
});

describe("estorno / chargeback", () => {
  it("charge.refunded (total) desliga só a linha do PI; parcial não desliga", async () => {
    const m = montar();
    await mandar(m, evento("payment_intent.succeeded", pi()));
    m.db.subscriptions.push({ id: "outra", user_id: "x", status: "active", payment_method: "pix", abacatepay_billing_id: "qr_1" });
    expect((await mandar(m, evento("charge.refunded", { id: "ch_1", payment_intent: "pi_3Abc", refunded: false, amount_refunded: 1000 }))).corpo).toMatchObject({ ignorado: "parcial" });
    expect(m.db.subscriptions[0].status).toBe("active");
    expect((await mandar(m, evento("charge.refunded", { id: "ch_1", payment_intent: "pi_3Abc", refunded: true }))).corpo).toMatchObject({ desligado: true });
    expect(m.db.subscriptions.find((x) => x.abacatepay_billing_id === "pi_3Abc")!.status).toBe("canceled");
    expect(m.db.subscriptions.find((x) => x.id === "outra")!.status).toBe("active");
  });
  it("charge.dispute.created desliga; fora de ordem: estorno ANTES do succeeded → o succeeded não libera (alarme 'estornada')", async () => {
    const m = montar();
    await mandar(m, evento("charge.dispute.created", { id: "dp_1", payment_intent: "pi_3Abc", charge: "ch_1" }));
    const r = await mandar(m, evento("payment_intent.succeeded", pi()));
    expect(r.corpo).toMatchObject({ ignorado: "estornada" });
    expect(m.db.subscriptions).toHaveLength(0);
    expect(m.saida.capi).toHaveLength(0);
  });
  it("outros eventos → 200 e nada", async () => {
    const m = montar();
    expect((await mandar(m, evento("payment_intent.created", pi({ status: "requires_payment_method" })))).corpo).toMatchObject({ ignorado: "evento" });
    expect(m.db.webhook_events.size).toBe(0);
  });
});

describe("stripe-criar / stripe-status", () => {
  const REF = "0f8a5c2e-1111-4222-8333-944455556666";
  it("o valor é SEMPRE o do servidor (6790 BRL): o corpo da página com 'amount'/'valor' não muda nada; Pix + cartão + parcelas; Pix 30 min", () => {
    const p = validarPedidoStripe({ ref: REF, amount: 1, valor: 1, preco_centavos: 1, email: "Maria@Exemplo.com", url: "https://evil.com/x", atrib: { utm_content: "c7", lixo: "z" } })!;
    expect(p).not.toHaveProperty("amount");
    expect(p.url).toBeNull();
    expect(p.email).toBe("maria@exemplo.com");
    const md = metadataDoPedido(p, { userId: "u1", ip: "1.2.3.4", ua: "UA", agoraIso: "2026-11-04T15:00:00Z" });
    expect(md).toMatchObject({ ref: REF, pagina: "oferta", email: "maria@exemplo.com", user_id: "u1", ip: "1.2.3.4", ua: "UA", utm_content: "c7" });
    expect(md).not.toHaveProperty("lixo");
    const pares = paramsCriar(REF);
    expect(pares).toContainEqual(["amount", String(STRIPE_PRECO_CENTAVOS)]);
    expect(pares.filter(([k]) => k === "amount")).toHaveLength(1);
    expect(pares).toContainEqual(["currency", "brl"]);
    expect(pares.filter(([k]) => k === "payment_method_types[]").map(([, v]) => v)).toEqual(["card", "pix"]);
    expect(pares).toContainEqual(["payment_method_options[card][installments][enabled]", "true"]);
    expect(pares).toContainEqual(["payment_method_options[pix][expires_after_seconds]", "1800"]);
    expect(paramsAtualizar(md, "maria@exemplo.com").some(([k]) => k === "amount")).toBe(false);
    // revisão: o criar leva SÓ campos fixos da ref (nada de hora/IP/UA/fbp/e-mail) — a Idempotency-Key devolve o mesmo PI
    expect(pares.filter(([k]) => k.startsWith("metadata[")).map(([k]) => k)).toEqual(["metadata[ref]", "metadata[pagina]"]);
    expect(pares.some(([k]) => k === "receipt_email")).toBe(false);
    expect(paramsAtualizar(md, "maria@exemplo.com")).toEqual(expect.arrayContaining([["receipt_email", "maria@exemplo.com"], ["metadata[ip]", "1.2.3.4"], ["metadata[criado_em]", "2026-11-04T15:00:00Z"]]));
    expect(validarPedidoStripe({ ref: "x" })).toBeNull();
    expect(validarPedidoStripe({ ref: REF, pi: "nao_e_pi" })!.pi).toBeNull();
    const fn = readFileSync(resolve(__dirname, "../../supabase/functions/stripe-criar/index.ts"), "utf8");
    expect(fn).toContain('"Idempotency-Key"');
    expect(fn).toContain("criarOuReaproveitar(");
    // 14/11: a chave vem da tabela de ofertas — a da /oferta continua "oferta-<ref>" (src/test/funil-app-web-servidor.test.ts confere a chamada)
    // 22/11 (AB_PRECO_OFERTA): a chave sai de idemDoPedido — sem braço é o oferta.idem de sempre (src/test/preco-3-bracos.test.ts confere)
    expect(readFileSync(resolve(__dirname, "../../supabase/functions/_shared/stripe-criar.ts"), "utf8")).toContain("`${idem}-${p.ref}`");
    expect(readFileSync(resolve(__dirname, "../../supabase/functions/_shared/stripe-ofertas.ts"), "utf8")).toMatch(/pagina: "oferta", centavos: 6790, idem: "oferta"/);
  });
  it(`limite de ${LIMITE_POR_IP} PaymentIntents por IP em 10 min`, async () => {
    const m = montar();
    const agora = AGORA.getTime();
    for (let i = 0; i < LIMITE_POR_IP; i++) m.db.analytics_events.push({ event_name: "stripe_order_created", created_at: new Date(agora - 60_000).toISOString(), event_data: { client_ip: "9.9.9.9" } });
    expect(await ipPodeCriar(m.admin as never, "9.9.9.9", agora)).toBe(false);
    expect(await ipPodeCriar(m.admin as never, "8.8.8.8", agora)).toBe(true);
  });
  it("stripe-status: só responde o PI daquela ref, e só status/pago/método", () => {
    const piObj = { metadata: { ref: REF, pagina: "oferta", email: "maria@exemplo.com" }, status: "succeeded", latest_charge: { payment_method_details: { type: "pix" } }, amount: 6790, customer: "cus_1" };
    const r = respostaStatus(piObj, REF);
    expect(r).toEqual({ ok: true, status: "succeeded", pago: true, metodo: "pix" });
    expect(respostaStatus(piObj, "outra-ref-123456")).toEqual({ ok: false });
    expect(respostaStatus({ ...piObj, metadata: { ref: REF, pagina: "vida" } }, REF)).toEqual({ ok: false });
  });
});

describe("/vendas com a Stripe", () => {
  const linha = { id: "s1", status: "active", payment_method: "stripe", amount_cents: 6790, abacatepay_billing_id: "pi_1", billing_period: "lifetime", plan: "lifetime", current_period_start: "2026-11-04T15:00:00Z", current_period_end: "2126-11-04T15:00:00Z", created_at: "2026-11-04T15:00:00Z", customer_email: "maria@exemplo.com" };
  it("venda do site (gateway stripe), título 'Stripe do site'", () => {
    const v = vendaPix(linha)!;
    expect(v).toMatchObject({ origem: "pix", gateway: "stripe", valor_cents: 6790 });
    expect(tituloVenda(v)).toBe("💰 Venda · R$ 67,90 · Stripe do site (vitalício)");
  });
  it("taxa do site na conta do lucro: média real da Stripe, 4,4% em qualquer método (09/12)", () => {
    expect(taxaSiteCents({ valor_cents: 6790, gateway: "stripe", metodo: "card" })).toBe(299);
    expect(taxaSiteCents({ valor_cents: 6790, gateway: "stripe", metodo: "pix" })).toBe(299);
    expect(taxaSiteCents({ valor_cents: 6790, gateway: "stripe" })).toBe(299);
    const vd = vendasDoDia([linha, { ...linha, id: "s2", abacatepay_billing_id: "pi_2" }], [], new Map(), [], "2026-11-04", new Map([["pi_2", "pix" as const]]));
    expect(vd.itens.map((i) => i.metodo).sort()).toEqual(["pix", undefined].sort());
    const r = resumoDoDia(vd, "2026-11-04", 0, { testes: 0, pagaram: 0, situacao: "aberta", liquido: 0, gasto: 0 });
    expect(r.site.liquido).toBe(Math.round(((6790 - 299) + (6790 - 299))) / 100);
  });
  it("funil /oferta: visitas, abriram o checkout, pagaram (só PI ativo), R$ por visita, Pix × cartão", () => {
    const ev = [
      { event_name: "landing_html", sid: "a", pagina: "oferta" }, { event_name: "landing_stripe_aberto", sid: "a", pagina: "oferta" },
      { event_name: "landing_html", sid: "b", pagina: "oferta" }, { event_name: "landing_html", sid: "o" }, { event_name: "landing_html", sid: "v", pagina: "vida" },
    ];
    const f = funilOferta(ev, [{ pi: "pi_1", valor_cents: "6790", metodo: "pix" }, { pi: "pi_1", valor_cents: 6790, metodo: "pix" }, { pi: "pi_forjado", valor_cents: 6790, metodo: "card" }], new Set(["pi_1"]));
    expect(f).toEqual({ visitas: 2, abriramCheckout: 1, pagaram: 1, receita: 67.9, porVisita: 33.95, pix: 1, cartao: 0 });
  });
  it("migração nova: cópia da 20261105 + os eventos stripe_* nas 2 policies", () => {
    const m = (f: string) => readFileSync(resolve(__dirname, "../../supabase/migrations", f), "utf8");
    const novo = m("20261106120000_stripe_oferta_servidor.sql");
    expect(novo.match(/'stripe_order_created', 'stripe_venda', 'stripe_venda_ignorada', 'stripe_email_falhou', 'stripe_conta_divergente'/g)).toHaveLength(2);
    expect(novo.split("\n").filter((l) => /CREATE INDEX/i.test(l) && !l.trim().startsWith("--"))).toHaveLength(0);
  });
});

/* ───────── revisão 05/11 ───────── */
/** uma Stripe falsa com a regra de verdade da Idempotency-Key: mesma chave + parâmetros diferentes = idempotency_error */
function stripeFalsa() {
  const pis = new Map<string, Linha>();
  const chaves = new Map<string, { corpo: string; pi: string }>();
  let n = 0;
  const chamadas: string[] = [];
  const ctl = { falharUpdate: false, idems: [] as string[] };
  const f: ChamarStripe = async (caminho, pares, idem) => {
    chamadas.push(`${pares ? "POST" : "GET"} ${caminho}`);
    if (idem) ctl.idems.push(idem);
    if (caminho === "payment_intents" && pares) {
      const corpo = JSON.stringify(pares);
      if (idem && chaves.has(idem)) { const c = chaves.get(idem)!; if (c.corpo !== corpo) return { ok: false, j: { error: { type: "idempotency_error", code: "idempotency_key_in_use" } } }; return { ok: true, j: { ...pis.get(c.pi)! } }; }
      const id = `pi_${++n}`;
      const md: Record<string, string> = {}; for (const [k, v] of pares) { const m = /^metadata\[(.+)\]$/.exec(k); if (m) md[m[1]] = v; }
      pis.set(id, { id, client_secret: `${id}_secret_x`, status: "requires_payment_method", amount: Number(pares.find(([k]) => k === "amount")?.[1] ?? 6790), currency: "brl", metadata: md });
      if (idem) chaves.set(idem, { corpo, pi: id });
      return { ok: true, j: { ...pis.get(id)! } };
    }
    const m = /^payment_intents\/(pi_\w+)$/.exec(caminho);
    if (m) {
      const p = pis.get(m[1]); if (!p) return { ok: false, j: {} };
      if (pares && ctl.falharUpdate) return { ok: false, j: { error: { code: "resource_missing" } } };
      if (pares) { for (const [k, v] of pares) { const mm = /^metadata\[(.+)\]$/.exec(k); if (mm) (p.metadata as Record<string, string>)[mm[1]] = v; else p[k] = v; } }
      return { ok: true, j: { ...p, metadata: { ...(p.metadata as Linha) } } };
    }
    return { ok: false, j: {} };
  };
  return { f, pis, chamadas, ctl };
}
describe("revisão: stripe-criar na recarga", () => {
  const REF = "0f8a5c2e-1111-4222-8333-944455556666";
  const pedido = (o: Linha = {}) => validarPedidoStripe({ ref: REF, ...o })!;
  const md = (ip: string, hora: string) => metadataDoPedido(pedido(), { userId: null, ip, ua: "UA", agoraIso: hora });
  it("recarga com a mesma ref (outra hora/IP/UA, sem o pi na página): o MESMO client_secret, sem idempotency_error, 1 PI só", async () => {
    const m = montar(); const s = stripeFalsa();
    const r1 = await criarOuReaproveitar({ admin: m.admin as never, stripe: s.f, log: () => {} }, pedido(), md("1.1.1.1", "2026-11-04T15:00:00Z"), { userId: null, ip: "1.1.1.1" });
    expect(r1).toMatchObject({ status: 200, corpo: { ok: true, client_secret: "pi_1_secret_x", pi: "pi_1" } });
    // a recarga: o banco acha o PI pela ref (stripe_order_created) → GET + atualizar
    const r2 = await criarOuReaproveitar({ admin: m.admin as never, stripe: s.f, log: () => {} }, pedido(), md("2.2.2.2", "2026-11-04T15:05:00Z"), { userId: null, ip: "2.2.2.2" });
    expect(r2).toMatchObject({ status: 200, corpo: { client_secret: "pi_1_secret_x", pi: "pi_1" } });
    expect(s.pis.size).toBe(1);
    expect((s.pis.get("pi_1")!.metadata as Linha).ip).toBe("2.2.2.2"); // o sinal novo foi pelo atualizar
    // mesmo sem o registro no banco (insert falhou), a chave de idempotência devolve o mesmo PI (só campos fixos)
    const m2 = montar(); const r3 = await criarOuReaproveitar({ admin: m2.admin as never, stripe: s.f, log: () => {} }, pedido(), md("3.3.3.3", "2026-11-04T16:00:00Z"), { userId: null, ip: "3.3.3.3" });
    expect(r3.corpo).toMatchObject({ client_secret: "pi_1_secret_x" });
    expect(s.pis.size).toBe(1);
  });
  it("Pix pendente: a recarga (com o pi guardado na aba) devolve o MESMO QR e não mexe no PI", async () => {
    const m = montar(); const s = stripeFalsa();
    await criarOuReaproveitar({ admin: m.admin as never, stripe: s.f, log: () => {} }, pedido(), md("1.1.1.1", "x"), { userId: null, ip: "1.1.1.1" });
    Object.assign(s.pis.get("pi_1")!, { status: "requires_action", next_action: { type: "pix_display_qr_code", pix_display_qr_code: { data: "000201PIXMESMO", image_url_png: "https://qr/x.png", expires_at: 1893456000 } } });
    const antes = s.chamadas.length;
    const r = await criarOuReaproveitar({ admin: m.admin as never, stripe: s.f, log: () => {} }, pedido({ pi: "pi_1" }), md("9.9.9.9", "y"), { userId: null, ip: "9.9.9.9" });
    expect(r.corpo).toMatchObject({ client_secret: "pi_1_secret_x", status: "requires_action", pix: { data: "000201PIXMESMO", image_url_png: "https://qr/x.png" } });
    expect(s.chamadas.slice(antes)).toEqual(["GET payment_intents/pi_1"]); // não atualiza PI já confirmado
  });
  it("PI de outra ref → 404 (a página não mexe no pedido de outra pessoa)", async () => {
    const m = montar(); const s = stripeFalsa();
    await criarOuReaproveitar({ admin: m.admin as never, stripe: s.f, log: () => {} }, pedido(), md("1.1.1.1", "x"), { userId: null, ip: "1.1.1.1" });
    const outra = validarPedidoStripe({ ref: "aaaaaaaa-1111-4222-8333-944455556666", pi: "pi_1" })!;
    expect((await criarOuReaproveitar({ admin: m.admin as never, stripe: s.f, log: () => {} }, outra, {}, { userId: null, ip: null })).status).toBe(404);
  });
});
describe("revisão: livemode", () => {
  it("evento de teste (livemode false) só loga — não libera, não desliga, não alarma", async () => {
    const m = montar();
    expect((await mandar(m, evento("payment_intent.succeeded", pi({ livemode: false }), undefined, false))).corpo).toMatchObject({ ignorado: "teste" });
    expect((await mandar(m, evento("charge.refunded", { id: "ch_1", payment_intent: "pi_3Abc", refunded: true }, undefined, false))).corpo).toMatchObject({ ignorado: "teste" });
    expect(m.db.subscriptions).toHaveLength(0);
    expect(m.saida.push).toHaveLength(0);
    expect(m.db.webhook_events.size).toBe(0);
  });
});

/* ───────── reconferência 05/11 ───────── */
describe("reconferência: e-mail no PI, cancelado, criado_em, e-mail da cobrança", () => {
  const REF = "0f8a5c2e-1111-4222-8333-944455556666";
  const pedido = (o: Linha = {}) => validarPedidoStripe({ ref: REF, ...o })!;
  const md = (hora: string) => metadataDoPedido(pedido(), { userId: null, ip: "1.1.1.1", ua: "UA", agoraIso: hora });
  const chamar = (m: ReturnType<typeof montar>, s: ReturnType<typeof stripeFalsa>, p: ReturnType<typeof pedido>, hora = "2026-11-04T15:00:00Z") =>
    criarOuReaproveitar({ admin: m.admin as never, stripe: s.f, log: () => {} }, p, metadataDoPedido(p, { userId: null, ip: "1.1.1.1", ua: "UA", agoraIso: hora }), { userId: null, ip: "1.1.1.1" });
  it("1: na hora de pagar (com e-mail) o atualizar falha → 502 (não paga sem o e-mail no PI); ao abrir (sem e-mail) segue 200", async () => {
    const m = montar(); const s = stripeFalsa();
    await chamar(m, s, pedido());
    s.ctl.falharUpdate = true;
    expect((await chamar(m, s, pedido({ pi: "pi_1", email: "maria@exemplo.com" }))).status).toBe(502);
    expect((await chamar(m, s, pedido({ pi: "pi_1" }))).status).toBe(200);
  });
  it("2: PI cancelado → um novo com a chave oferta-<ref>-2, registrado; a recarga seguinte acha o novo", async () => {
    const m = montar(); const s = stripeFalsa();
    await chamar(m, s, pedido());
    s.pis.get("pi_1")!.status = "canceled";
    const r = await chamar(m, s, pedido());
    expect(r.corpo).toMatchObject({ pi: "pi_2", client_secret: "pi_2_secret_x" });
    expect(s.ctl.idems).toContain(`oferta-${REF}-2`);
    const r2 = await chamar(m, s, pedido());
    expect(r2.corpo).toMatchObject({ pi: "pi_2" });
    expect(s.pis.size).toBe(2);
  });
  it("3: criado_em só na 1ª vez (o atualizar da recarga não sobrescreve)", async () => {
    const m = montar(); const s = stripeFalsa();
    await chamar(m, s, pedido(), "2026-11-04T15:00:00Z");
    expect((s.pis.get("pi_1")!.metadata as Linha).criado_em).toBe("2026-11-04T15:00:00Z");
    await chamar(m, s, pedido({ email: "maria@exemplo.com" }), "2026-11-04T18:00:00Z");
    expect((s.pis.get("pi_1")!.metadata as Linha).criado_em).toBe("2026-11-04T15:00:00Z");
    expect((s.pis.get("pi_1")!.metadata as Linha).email).toBe("maria@exemplo.com");
    expect(paramsAtualizar(md("x"), null, { criado_em: "y" }).some(([k]) => k === "metadata[criado_em]")).toBe(false);
  });
  it("1: webhook sem e-mail na metadata → usa o billing_details.email da cobrança (não cai em 'sem_conta')", async () => {
    const m = montar();
    m.db.users.set("u_maria", { id: "u_maria", email: "maria@exemplo.com" });
    m.deps.buscarCobranca = async () => ({ metodo: "pix", parcelas: null, email: "Maria@Exemplo.com" });
    const r = await mandar(m, evento("payment_intent.succeeded", pi({ receipt_email: null, metadata: { email: "" } })));
    expect(r.corpo).toMatchObject({ novo: true, via: "email" });
    expect(m.db.subscriptions[0]).toMatchObject({ user_id: "u_maria", customer_email: "maria@exemplo.com" });
    const m2 = montar();
    m2.deps.buscarCobranca = async () => ({ metodo: "pix", parcelas: null, email: null });
    expect((await mandar(m2, evento("payment_intent.succeeded", pi({ receipt_email: null, metadata: { email: "" } })))).corpo).toMatchObject({ ignorado: "sem_conta" });
  });
});

/* ───────── CPF (nota fiscal) ───────── */
describe("CPF: 2ª trava no servidor, só na metadata do PI", () => {
  const REF = "0f8a5c2e-1111-4222-8333-944455556666";
  const VALIDO = "52998224725";
  it("stripe-criar: CPF inválido recusa o pedido; válido (com ou sem pontuação) vira só dígitos", () => {
    expect(validarPedidoStripe({ ref: REF, cpf: "529.982.247-24" })).toBeNull();
    expect(validarPedidoStripe({ ref: REF, cpf: "111.111.111-11" })).toBeNull();
    expect(validarPedidoStripe({ ref: REF, cpf: "529.982.247-25" })!.cpf).toBe(VALIDO);
    expect(validarPedidoStripe({ ref: REF })!.cpf).toBeNull();
  });
  it("só no atualizar (metadata[cpf]); nunca no criar idempotente, nunca na metadata geral nem no stripe_order_created", async () => {
    const p = validarPedidoStripe({ ref: REF, cpf: VALIDO, email: "maria@exemplo.com" })!;
    const md = metadataDoPedido(p, { userId: null, ip: "1.1.1.1", ua: "UA", agoraIso: "x" });
    expect(JSON.stringify(md)).not.toContain(VALIDO);
    expect(JSON.stringify(paramsCriar(REF))).not.toContain(VALIDO);
    expect(paramsAtualizar(md, p.email, {}, p.cpf)).toContainEqual(["metadata[cpf]", VALIDO]);
    expect(JSON.stringify(paramsAtualizar(md, p.email, {}, p.cpf))).not.toContain("tax_id");
    const m = montar(); const s = stripeFalsa();
    const logs: string[] = [];
    await criarOuReaproveitar({ admin: m.admin as never, stripe: s.f, log: (a, d) => logs.push(`${a} ${JSON.stringify(d ?? {})}`) }, validarPedidoStripe({ ref: REF })!, md, { userId: null, ip: "1.1.1.1" });
    await criarOuReaproveitar({ admin: m.admin as never, stripe: s.f, log: (a, d) => logs.push(`${a} ${JSON.stringify(d ?? {})}`) }, p, md, { userId: null, ip: "1.1.1.1" });
    expect((s.pis.get("pi_1")!.metadata as Linha).cpf).toBe(VALIDO);
    expect(JSON.stringify(m.db.analytics_events) + logs.join("\n")).not.toContain(VALIDO);
  });
  it("webhook: o CPF da metadata nunca vai pra banco, log, CAPI nem e-mail", async () => {
    const m = montar();
    await mandar(m, evento("payment_intent.succeeded", pi({ metadata: { cpf: VALIDO } })));
    expect(m.db.subscriptions).toHaveLength(1);
    const tudo = JSON.stringify(m.db.subscriptions) + JSON.stringify(m.db.analytics_events) + m.saida.logs.join("\n") + JSON.stringify(m.saida.capi) + JSON.stringify(m.saida.emails) + JSON.stringify([...m.db.webhook_events.keys()]);
    expect(tudo).not.toContain(VALIDO);
  });
});

describe("requires_action (3DS abandonado): a nova tentativa atualiza e-mail/CPF; a recarga só lê", () => {
  it("com e-mail/CPF → GET + atualizar; sem (recarga) → só GET", async () => {
    const REF = "0f8a5c2e-1111-4222-8333-944455556666";
    const m = montar(); const s = stripeFalsa();
    const p0 = validarPedidoStripe({ ref: REF })!;
    await criarOuReaproveitar({ admin: m.admin as never, stripe: s.f, log: () => {} }, p0, metadataDoPedido(p0, { userId: null, ip: null, ua: null, agoraIso: "x" }), { userId: null, ip: null });
    s.pis.get("pi_1")!.status = "requires_action";
    let antes = s.chamadas.length;
    await criarOuReaproveitar({ admin: m.admin as never, stripe: s.f, log: () => {} }, validarPedidoStripe({ ref: REF, pi: "pi_1" })!, {}, { userId: null, ip: null });
    expect(s.chamadas.slice(antes)).toEqual(["GET payment_intents/pi_1"]);
    antes = s.chamadas.length;
    const p = validarPedidoStripe({ ref: REF, pi: "pi_1", email: "ana@exemplo.com", cpf: "529.982.247-25" })!;
    const r = await criarOuReaproveitar({ admin: m.admin as never, stripe: s.f, log: () => {} }, p, metadataDoPedido(p, { userId: null, ip: null, ua: null, agoraIso: "x" }), { userId: null, ip: null });
    expect(r.status).toBe(200);
    expect(s.chamadas.slice(antes)).toEqual(["GET payment_intents/pi_1", "POST payment_intents/pi_1"]);
    expect(s.pis.get("pi_1")!).toMatchObject({ receipt_email: "ana@exemplo.com", metadata: expect.objectContaining({ cpf: "52998224725", email: "ana@exemplo.com" }) });
  });
});

describe('LP 27,90 — catalog and signed webhook',()=>{
 it('keeps all prior prices and creates lp27 at 2790 even if the browser sends 1 cent',()=>{
  const p=validarPedidoStripe({ref:'lp27-test-20261114',pagina:'lp27',amount:1,preco_centavos:1})!;
  expect(p.pagina).toBe('lp27');
  expect(metadataDoPedido(p,{userId:null,ip:null,ua:null,agoraIso:AGORA.toISOString()}).pagina).toBe('lp27');
  expect(paramsCriar(p.ref,OFERTAS_STRIPE[p.pagina])).toContainEqual(['amount','2790']);
  expect(OFERTAS_STRIPE.oferta.centavos).toBe(6790);expect(OFERTAS_STRIPE.app_web.centavos).toBe(9790);
 });
 it('grants lifetime once and attributes exactly R$27.90 to lp27 after a valid signed payment',async()=>{
  const m=montar();const body=evento('payment_intent.succeeded',pi({amount:2790,amount_received:2790,metadata:{pagina:'lp27',url:'https://www.coreaplicativo.com.br/pra-sempre'}}));
  expect((await mandar(m,body)).status).toBe(200);await mandar(m,body);
  expect(m.db.subscriptions).toHaveLength(1);expect(m.db.subscriptions[0]).toMatchObject({plan:'lifetime',status:'active',amount_cents:2790,payment_method:'stripe'});
  expect(m.saida.emails).toHaveLength(1);expect(m.saida.capi).toHaveLength(1);
  const ev=(m.saida.capi[0].data as Linha[])[0];expect(ev.event_id).toBe('pi_3Abc');expect(ev.custom_data).toMatchObject({value:27.9,currency:'BRL'});
  expect(m.db.analytics_events.find(e=>e.event_name==='stripe_venda')?.event_data).toMatchObject({pagina:'lp27',valor_cents:2790});
 });
 it('rejects a 67.90 payment tagged lp27 and a 27.90 payment tagged oferta',async()=>{
  for(const [pagina,amount]of [['lp27',6790],['oferta',2790]] as const){const m=montar();await mandar(m,evento('payment_intent.succeeded',pi({amount,amount_received:amount,metadata:{pagina}})));expect(m.db.subscriptions).toHaveLength(0);expect(m.saida.capi).toHaveLength(0)}
 });
 it('allows status lookup for lp27 only with the same request reference',()=>{
  const p={metadata:{pagina:'lp27',ref:'lp27-test-ref'},status:'succeeded'};expect(respostaStatus(p,'lp27-test-ref')).toMatchObject({ok:true,pago:true});expect(respostaStatus(p,'someone-else')).toEqual({ok:false});
 });
});
it('lp27 uses a dedicated creator without monthly subscription actions',()=>{
 const endpoint=readFileSync(resolve(__dirname,'../../supabase/functions/stripe-lp27-criar/index.ts'),'utf8');
 expect(endpoint).toContain('p.pagina !== "lp27" && p.pagina !== "tudo" && p.pagina !== "dia" && p.pagina !== "p2027" && p.pagina !== "org34"');expect(endpoint).not.toMatch(/assinarAppWeb|subscriptions|stripe-app-web/);
 const client=readFileSync(resolve(__dirname,'../landing/stripe-checkout.ts'),'utf8');expect(client).toContain('c.pagina === "lp27" || c.pagina === "tudo" || c.pagina === "dia" || c.pagina === "p2027" || c.pagina === "org34" ? "stripe-lp27-criar" : "stripe-criar"');
});

/* ───────── 26/12: o /organizar a R$ 34,90 (PRAZO) — linha própria "org34" ───────── */
describe("26/12 /organizar a 34,90: linha própria 'org34' (stripe-lp27-criar)", () => {
  const REF = "trintaquatro-0f8a5c2e-2027-4222-8333-944455556666";
  it("o pedido e o criar: 3490 fixo no servidor (o valor do navegador não vale), chave org34-<ref>, devolve valor e página pra página conferir", async () => {
    const p = validarPedidoStripe({ ref: REF, pagina: "org34", amount: 100, preco_centavos: 1, atrib: { indicador: "ANA7K2", utm_campaign: "x" } })!;
    expect(p).toMatchObject({ pagina: "org34", atrib: { utm_campaign: "x" } });
    expect(validarPedidoStripe({ ref: REF, pagina: "org34", braco_preco: "2790" })).toBeNull();
    expect(paramsCriar(REF, OFERTAS_STRIPE.org34)).toEqual(expect.arrayContaining([["amount", "3490"], ["metadata[pagina]", "org34"], ["payment_method_types[]", "pix"], ["payment_method_types[]", "card"]]));
    const m = montar(); const s = stripeFalsa();
    const r = await criarOuReaproveitar({ admin: m.admin as never, stripe: s.f, log: () => {} }, p, metadataDoPedido(p, { userId: null, ip: null, ua: null, agoraIso: "x" }), { userId: null, ip: null });
    expect(r.corpo).toMatchObject({ ok: true, amount: 3490, currency: "brl", pagina: "org34" });
    expect(s.ctl.idems[0]).toBe(`org34-${REF}`);
    // um pedido de 27,90 nunca é reaproveitado pra cobrar 34,90, nem o contrário
    const outra = validarPedidoStripe({ ref: REF, pagina: "p2027", pi: String(r.corpo.pi) })!;
    expect((await criarOuReaproveitar({ admin: m.admin as never, stripe: s.f, log: () => {} }, outra, {}, { userId: null, ip: null })).status).toBe(404);
  });
  it("o webhook: 3490 em 'org34' libera o vitalício 1×, com o mesmo e-mail da venda de 27,90, o Purchase de 34,90 e o stripe_venda; outro valor nela é ignorado; o Pix de 2790 da 'p2027' pago depois da virada segue liberando", async () => {
    const base = pi({ amount: 3490, amount_received: 3490 });
    const com = (pagina: string, valor: number) => evento("payment_intent.succeeded", { ...base, amount: valor, amount_received: valor, metadata: { ...base.metadata, user_id: "u_anon", pagina, url: undefined } });
    const novo = () => { const m = montar(); m.db.users.set("u_anon", { id: "u_anon", email: null }); return m; };
    const m = novo();
    expect((await mandar(m, com("org34", 3490))).corpo).toMatchObject({ liberado: true });
    await mandar(m, com("org34", 3490));
    expect(m.db.subscriptions).toHaveLength(1);
    expect(m.db.subscriptions[0]).toMatchObject({ plan: "lifetime", billing_period: "lifetime", amount_cents: 3490, payment_method: "stripe" });
    const ev = (m.saida.capi[0].data as Linha[])[0];
    expect(ev.custom_data).toMatchObject({ value: 34.9, currency: "BRL", content_name: "CORE vitalício (organizar 34,90)" });
    expect(ev.event_source_url).toBe("https://www.coreaplicativo.com.br/organizar");
    expect(m.db.analytics_events.find((e) => e.event_name === "stripe_venda")?.event_data).toMatchObject({ pagina: "org34", valor_cents: 3490, plano: "vitalicio" });
    const m27 = novo();
    expect((await mandar(m27, com("p2027", 2790))).corpo).toMatchObject({ liberado: true });
    expect(m.saida.emails.map((e) => e.html)).toEqual(m27.saida.emails.map((e) => e.html));
    for (const valor of [1990, 2790, 6790]) { const x = novo(); expect((await mandar(x, com("org34", valor))).corpo).toMatchObject({ ignorado: "valor" }); expect(x.db.subscriptions).toHaveLength(0); }
  });
});

/* ───────── 23/11: a /2027 (página do carrossel 2027) — linha própria "p2027" ───────── */
describe("23/11 /2027: linha própria 'p2027' (R$ 27,90, stripe-lp27-criar)", () => {
  const REF = "0f8a5c2e-2027-4222-8333-944455556666";
  it("a linha: 2790, chave de idempotência própria, offer/contentName próprios, url /2027, à vista; o preço da página é o MESMO", async () => {
    expect(OFERTAS_STRIPE.p2027).toMatchObject({ pagina: "p2027", centavos: 2790, idem: "p2027", parcelasMax: 1, offer: "ST_p2027", contentName: "CORE vitalício (/2027)", urlPadrao: "https://www.coreaplicativo.com.br/2027" });
    // nenhuma outra linha mudou (a /tudo segue 1990, a lp27 2790, a /oferta 6790)
    expect([OFERTAS_STRIPE.tudo.centavos, OFERTAS_STRIPE.lp27.centavos, OFERTAS_STRIPE.oferta.centavos, OFERTAS_STRIPE.organizar.centavos]).toEqual([1990, 2790, 6790, 1990]);
    const { PRECO_2027_CENTAVOS } = await import("@/p2027/preco");
    expect(PRECO_2027_CENTAVOS).toBe(OFERTAS_STRIPE.p2027.centavos);
  });
  it("o pedido: pagina 'p2027' (o valor que o navegador manda não vale; indicador e braço de preço não entram)", () => {
    const p = validarPedidoStripe({ ref: REF, pagina: "p2027", amount: 100, preco_centavos: 1, atrib: { indicador: "ANA7K2", utm_campaign: "c2027" } })!;
    expect(p.pagina).toBe("p2027");
    expect(p.atrib).toEqual({ utm_campaign: "c2027" });
    expect(validarPedidoStripe({ ref: REF, pagina: "p2027", braco_preco: "2790" })).toBeNull();
    expect(metadataDoPedido(p, { userId: null, ip: null, ua: null, agoraIso: "x" }).pagina).toBe("p2027");
    expect(paramsCriar(REF, OFERTAS_STRIPE.p2027)).toEqual(expect.arrayContaining([["amount", "2790"], ["metadata[pagina]", "p2027"], ["payment_method_types[]", "pix"], ["payment_method_types[]", "card"]]));
    expect(idemDoPedido(OFERTAS_STRIPE.p2027, null)).toBe("p2027");
  });
  it("o criar devolve amount, moeda e página (a /2027 confere antes de deixar pagar) e usa a chave p2027-<ref>", async () => {
    const m = montar(); const s = stripeFalsa();
    const p = validarPedidoStripe({ ref: REF, pagina: "p2027" })!;
    const r = await criarOuReaproveitar({ admin: m.admin as never, stripe: s.f, log: () => {} }, p, metadataDoPedido(p, { userId: null, ip: null, ua: null, agoraIso: "x" }), { userId: null, ip: null });
    expect(r.status).toBe(200);
    expect(r.corpo).toMatchObject({ ok: true, amount: 2790, currency: "brl", pagina: "p2027" });
    expect(s.ctl.idems[0]).toBe(`p2027-${REF}`);
    expect(m.db.analytics_events.find((e) => e.event_name === "stripe_order_created")?.event_data).toMatchObject({ ref: REF, pagina: "p2027" });
    // o PI de outra página (a /tudo, 1990) nunca serve pra esta ref
    const outra = validarPedidoStripe({ ref: REF, pagina: "tudo", pi: String(r.corpo.pi) })!;
    expect((await criarOuReaproveitar({ admin: m.admin as never, stripe: s.f, log: () => {} }, outra, {}, { userId: null, ip: null })).status).toBe(404);
  });
  it("o webhook: 2790 com pagina 'p2027' libera o vitalício 1× + Purchase (content_name e url da /2027) + stripe_venda 'p2027'; 1990 ou 6790 nela é ignorado", async () => {
    const base = pi({ amount: 2790, amount_received: 2790 });
    const m = montar();
    m.db.users.set("u_anon", { id: "u_anon", email: null });
    const corpo = evento("payment_intent.succeeded", { ...base, metadata: { ...base.metadata, user_id: "u_anon", pagina: "p2027", url: undefined } });
    expect((await mandar(m, corpo)).corpo).toMatchObject({ liberado: true });
    await mandar(m, corpo);
    expect(m.db.subscriptions).toHaveLength(1);
    expect(m.db.subscriptions[0]).toMatchObject({ plan: "lifetime", amount_cents: 2790, payment_method: "stripe" });
    expect(m.saida.capi).toHaveLength(1);
    const ev = (m.saida.capi[0].data as Linha[])[0];
    expect(ev.event_id).toBe("pi_3Abc");
    expect(ev.custom_data).toMatchObject({ value: 27.9, currency: "BRL", content_name: "CORE vitalício (/2027)" });
    expect(ev.event_source_url).toBe("https://www.coreaplicativo.com.br/2027");
    expect(m.db.analytics_events.find((e) => e.event_name === "stripe_venda")?.event_data).toMatchObject({ pagina: "p2027", valor_cents: 2790 });
    for (const valor of [1990, 6790]) {
      const m2 = montar();
      m2.db.users.set("u_anon", { id: "u_anon", email: null });
      const r = await mandar(m2, evento("payment_intent.succeeded", { ...base, amount: valor, amount_received: valor, metadata: { ...base.metadata, user_id: "u_anon", pagina: "p2027" } }));
      expect(r.corpo).toMatchObject({ ignorado: "valor" });
      expect(m2.db.subscriptions).toHaveLength(0);
    }
  });
  it("o stripe-status responde à /2027 só com a mesma ref", () => {
    const p = { metadata: { pagina: "p2027", ref: REF }, status: "succeeded" };
    expect(respostaStatus(p, REF)).toMatchObject({ ok: true, pago: true });
    expect(respostaStatus(p, "outra-ref-qualquer")).toEqual({ ok: false });
  });
  it("rodada 2 (W-M1): o e-mail da venda da /2027 leva o passo a passo do app de hoje ('Receber código'); a /tudo e o /organizar seguem com o e-mail de antes", async () => {
    const base = pi({ amount: 2790, amount_received: 2790 });
    const m = montar();
    m.db.users.set("u_anon", { id: "u_anon", email: null });
    await mandar(m, evento("payment_intent.succeeded", { ...base, metadata: { ...base.metadata, user_id: "u_anon", pagina: "p2027" } }));
    expect(m.saida.emails).toHaveLength(1);
    const h = m.saida.emails[0].html;
    expect(h).toContain('data-bloco="como-entrar-app"');
    for (const t of ["“Já tenho conta? Entrar”", "“Receber código”", "8 números", "Não use “Continuar com a Apple” nem “Continuar com Google”", "Toque uma vez e espere a tela trocar.", "Você já pagou. Não compre de novo no app."]) expect(h).toContain(t);
    expect(h).not.toContain('data-bloco="entrar"'); // o bloco velho ("toque em Entrar sem senha… que chega neste e-mail")
    expect(h).not.toContain('data-bloco="guia"'); // nem o guia em PDF (anterior ao login por código)
    expect(h).not.toMatch(/R\$|indique/i);
    for (const [pagina, valor] of [["tudo", 1990], ["organizar", 1990]] as const) {
      const m2 = montar();
      m2.db.users.set("u_anon", { id: "u_anon", email: null });
      await mandar(m2, evento("payment_intent.succeeded", { ...base, amount: valor, amount_received: valor, metadata: { ...base.metadata, user_id: "u_anon", pagina } }));
      expect(m2.saida.emails).toHaveLength(1);
      expect(m2.saida.emails[0].html).not.toContain("como-entrar-app");
      expect(m2.saida.emails[0].html).toContain('data-bloco="entrar"');
    }
  });
  it("rodada 2 (T-ALTA 1): trocar o preço da /2027 exige chave de idempotência nova — com a chave 'p2027' o valor só pode ser 2790 (e a página tem o MESMO)", async () => {
    // Mudou o preço? A linha ganha idem novo (ex.: "p2027b") e o 2790 vai pro aceitaTambem (Pix gerado antes e pago depois). Sem isso este teste quebra.
    if (OFERTAS_STRIPE.p2027.idem === "p2027") expect(OFERTAS_STRIPE.p2027.centavos).toBe(2790);
    else expect(OFERTAS_STRIPE.p2027.aceitaTambem ?? []).toContain(2790);
    const { PRECO_2027_CENTAVOS } = await import("@/p2027/preco");
    expect(PRECO_2027_CENTAVOS).toBe(OFERTAS_STRIPE.p2027.centavos);
  });
});

/* ───────── 22/11: o SORTEIO DE PREÇO da /oferta (AB_PRECO_OFERTA) — servidor ───────── */
describe("22/11 preço de 3 braços: stripe-criar", () => {
  const REF = "0f8a5c2e-1111-4222-8333-944455556666";
  const pedido = (o: Linha = {}) => validarPedidoStripe({ ref: REF, ...o })!;
  it("aceita SÓ 2790 | 4790 | 6790 e só na /oferta; qualquer outro valor (ou braço em outra página) = pedido recusado", () => {
    for (const b of ["2790", "4790", "6790", 2790, 4790, 6790]) expect(pedido({ braco_preco: b }).bracoPreco).toBe(Number(b));
    for (const lixo of ["1990", "27.90", "2790.5", 2790.5, "0", 0, -2790, "abc", "99999", "100", 100, "2790 ", { v: 2790 }, ["2790"], true]) {
      if (lixo === "2790 ") continue; // espaço nas pontas é aparado (o número é o mesmo)
      expect(validarPedidoStripe({ ref: REF, braco_preco: lixo })).toBeNull();
    }
    for (const pagina of ["lp27", "app_web", "planos"]) expect(validarPedidoStripe({ ref: REF, pagina, braco_preco: "2790" })).toBeNull();
    // o corpo com "amount"/"valor" continua sem efeito (o valor é do servidor)
    expect(pedido({ braco_preco: "2790", amount: 100, valor: 1 })).not.toHaveProperty("amount");
  });
  it("sem braço (chave off): o pedido, a metadata e os parâmetros do PI são IGUAIS aos de hoje", () => {
    const p = pedido();
    expect(p).not.toHaveProperty("bracoPreco");
    expect(metadataDoPedido(p, { userId: null, ip: "1.1.1.1", ua: "UA", agoraIso: "x" })).not.toHaveProperty("braco_preco");
    expect(paramsCriar(REF)).toEqual([
      ["amount", "6790"], ["currency", "brl"], ["payment_method_types[]", "card"], ["payment_method_types[]", "pix"],
      ["payment_method_options[card][installments][enabled]", "true"], ["payment_method_options[pix][expires_after_seconds]", "1800"],
      ["description", "CORE vitalicio"], ["statement_descriptor_suffix", "CORE"], ["metadata[ref]", REF], ["metadata[pagina]", "oferta"],
    ]);
    expect(idemDoPedido(OFERTAS_STRIPE.oferta, null)).toBe("oferta");
  });
  it("com braço: o PI nasce com o valor do braço e metadata[braco_preco]; a chave de idempotência é por braço; o atualizar nunca troca o braço", () => {
    const p = pedido({ braco_preco: "2790" });
    expect(paramsCriar(REF, OFERTAS_STRIPE.oferta, 2790)).toEqual(expect.arrayContaining([["amount", "2790"], ["metadata[braco_preco]", "2790"], ["metadata[pagina]", "oferta"]]));
    expect(paramsCriar(REF, OFERTAS_STRIPE.app_web, 2790)).toEqual(expect.arrayContaining([["amount", "9790"]])); // braço só vale na /oferta
    expect(paramsCriar(REF, OFERTAS_STRIPE.app_web, 2790).some(([k]) => k === "metadata[braco_preco]")).toBe(false);
    expect(idemDoPedido(OFERTAS_STRIPE.oferta, 2790)).toBe("oferta-p2790");
    expect(idemDoPedido(OFERTAS_STRIPE.oferta, 6790)).toBe("oferta-p6790");
    const md = metadataDoPedido(p, { userId: null, ip: "1.1.1.1", ua: "UA", agoraIso: "x" });
    expect(md.braco_preco).toBe("2790");
    expect(paramsAtualizar(md, null).some(([k]) => k === "metadata[braco_preco]")).toBe(false);
  });
  it("trava do servidor: 27,90 e 47,90 só com PRECO_OFERTA_SERVIDOR=on; 67,90 e sem braço sempre", () => {
    for (const env of [undefined, null, "", "off", "ON", "1"]) {
      expect(bracoPrecoLiberado(2790, env)).toBe(false);
      expect(bracoPrecoLiberado(4790, env)).toBe(false);
      expect(bracoPrecoLiberado(6790, env)).toBe(true);
      expect(bracoPrecoLiberado(null, env)).toBe(true);
    }
    for (const b of [2790, 4790, 6790] as const) expect(bracoPrecoLiberado(b, "on")).toBe(true);
    const fn = readFileSync(resolve(__dirname, "../../supabase/functions/stripe-criar/index.ts"), "utf8");
    expect(fn).toMatch(/bracoPrecoLiberado\(p\.bracoPreco \?\? null, Deno\.env\.get\(ENV_PRECO_OFERTA_SERVIDOR\)\)/);
    expect(fn.indexOf("bracoPrecoLiberado(")).toBeLessThan(fn.indexOf("criarOuReaproveitar({"));
  });
  it("criar: braço 2790 → PI de 2790 (resposta com amount + braco_preco); a mesma ref no braço 4790 → OUTRO PI (nunca o de 27,90); sem braço → a resposta de hoje", async () => {
    const m = montar(); const s = stripeFalsa();
    const md = (p: ReturnType<typeof pedido>) => metadataDoPedido(p, { userId: null, ip: "1.1.1.1", ua: "UA", agoraIso: "x" });
    const p27 = pedido({ braco_preco: "2790" });
    const r1 = await criarOuReaproveitar({ admin: m.admin as never, stripe: s.f, log: () => {} }, p27, md(p27), { userId: null, ip: "1.1.1.1" });
    expect(r1.corpo).toMatchObject({ ok: true, pi: "pi_1", amount: 2790, currency: "brl", braco_preco: "2790" });
    expect(s.pis.get("pi_1")).toMatchObject({ amount: 2790, metadata: { braco_preco: "2790", pagina: "oferta" } });
    expect(s.ctl.idems).toContain(`oferta-p2790-${REF}`);
    expect(m.db.analytics_events.find((e) => e.event_name === "stripe_order_created")!.event_data).toMatchObject({ pi: "pi_1", braco_preco: "2790" });
    // recarga no mesmo braço (sem o pi na aba): acha o PI pela ref e reaproveita
    const r2 = await criarOuReaproveitar({ admin: m.admin as never, stripe: s.f, log: () => {} }, p27, md(p27), { userId: null, ip: "1.1.1.1" });
    expect(r2.corpo).toMatchObject({ pi: "pi_1", amount: 2790 });
    expect(s.pis.size).toBe(1);
    // o QA trocou pra 4790 na mesma aba (com o pi_1 guardado): nasce outro PI de 4790
    const p47 = pedido({ braco_preco: "4790", pi: "pi_1" });
    const r3 = await criarOuReaproveitar({ admin: m.admin as never, stripe: s.f, log: () => {} }, p47, md(p47), { userId: null, ip: "1.1.1.1" });
    expect(r3.corpo).toMatchObject({ pi: "pi_2", amount: 4790, braco_preco: "4790" });
    expect(s.pis.get("pi_2")).toMatchObject({ amount: 4790, metadata: { braco_preco: "4790" } });
    expect((s.pis.get("pi_1")!.metadata as Linha).braco_preco).toBe("2790"); // o de 27,90 nunca virou outro preço
    // sem braço (chave off) com o PI de 27,90 na aba: não reaproveita o de 27,90 — nasce o de 6790 de sempre, resposta sem amount
    const p67 = pedido({ pi: "pi_1" });
    const r4 = await criarOuReaproveitar({ admin: m.admin as never, stripe: s.f, log: () => {} }, p67, md(p67), { userId: null, ip: "1.1.1.1" });
    expect(r4.corpo).toMatchObject({ pi: "pi_3" });
    expect(r4.corpo).not.toHaveProperty("amount");
    expect(r4.corpo).not.toHaveProperty("braco_preco");
    expect(s.pis.get("pi_3")).toMatchObject({ amount: 6790 });
    expect((s.pis.get("pi_3")!.metadata as Linha).braco_preco).toBeUndefined();
    expect(s.ctl.idems).toContain(`oferta-${REF}`);
  });
});

describe("22/11 preço de 3 braços: webhook", () => {
  const venda = (m: ReturnType<typeof montar>) => m.db.analytics_events.find((e) => e.event_name === "stripe_venda")?.event_data as Linha | undefined;
  for (const [valor, braco] of [[2790, "2790"], [4790, "4790"], [6790, "6790"]] as const) {
    it(`PI de ${valor} com metadata braco_preco "${braco}" → libera; linha com o valor real; CAPI com o valor REAL e o mesmo event_id; stripe_venda com braco_preco`, async () => {
      const m = montar();
      m.db.users.set("u_anon", { id: "u_anon", email: null });
      const r = await mandar(m, evento("payment_intent.succeeded", pi({ amount: valor, amount_received: valor, metadata: { user_id: "u_anon", braco_preco: braco } })));
      expect(r.corpo).toMatchObject({ liberado: true, novo: true });
      expect(m.db.subscriptions[0]).toMatchObject({ amount_cents: valor, plan: "lifetime", payment_method: "stripe", abacatepay_billing_id: "pi_3Abc" });
      const ev = (m.saida.capi[0].data as Linha[])[0] as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
      expect(ev).toMatchObject({ event_name: "Purchase", event_id: "pi_3Abc" });
      expect(ev.custom_data).toMatchObject({ value: valor / 100, currency: "BRL", content_name: "CORE vitalício (Stripe)" });
      expect(venda(m)).toMatchObject({ pi: "pi_3Abc", valor_cents: valor, pagina: "oferta", braco_preco: braco });
    });
  }
  it("sem braço na metadata: só 6790 (como hoje) e o stripe_venda sem o campo", async () => {
    const m = montar();
    m.db.users.set("u_anon", { id: "u_anon", email: null });
    await mandar(m, evento("payment_intent.succeeded", pi({ metadata: { user_id: "u_anon" } })));
    expect(m.db.subscriptions).toHaveLength(1);
    expect(venda(m)).not.toHaveProperty("braco_preco");
  });
  const recusas: Array<[string, Linha]> = [
    ["2790 sem braço gravado", { amount: 2790, amount_received: 2790, metadata: {} }],
    ["4790 sem braço gravado", { amount: 4790, amount_received: 4790, metadata: {} }],
    ["2790 com braço 4790", { amount: 2790, amount_received: 2790, metadata: { braco_preco: "4790" } }],
    ["6790 com braço 2790", { amount: 6790, amount_received: 6790, metadata: { braco_preco: "2790" } }],
    ["1990 com braço 1990 (fora dos 3)", { amount: 1990, amount_received: 1990, metadata: { braco_preco: "1990" } }],
    ["100 com braço 100", { amount: 100, amount_received: 100, metadata: { braco_preco: "100" } }],
    ["braço lixo", { amount: 2790, amount_received: 2790, metadata: { braco_preco: "27.90" } }],
  ];
  for (const [nome, o] of recusas) {
    it(`recusa (${nome}) → não libera + stripe_venda_ignorada "valor" + push 1×`, async () => {
      const m = montar();
      m.db.users.set("u_anon", { id: "u_anon", email: null });
      const base = pi();
      const r = await mandar(m, evento("payment_intent.succeeded", { ...base, ...o, metadata: { ...base.metadata, user_id: "u_anon", ...(o.metadata as Linha) } }));
      expect(r.corpo).toMatchObject({ ignorado: "valor" });
      expect(m.db.subscriptions).toHaveLength(0);
      expect(m.saida.capi).toHaveLength(0);
      expect(m.db.analytics_events.filter((e) => e.event_name === "stripe_venda_ignorada")).toHaveLength(1);
      expect(m.saida.push).toHaveLength(1);
    });
  }
  it("o braço só vale na /oferta: outra página com braco_preco não muda o preço dela (app_web segue só 9790)", async () => {
    const m = montar();
    m.db.users.set("u_anon", { id: "u_anon", email: null });
    const base = pi();
    const r = await mandar(m, evento("payment_intent.succeeded", { ...base, amount: 2790, amount_received: 2790, metadata: { ...base.metadata, user_id: "u_anon", pagina: "app_web", braco_preco: "2790" } }));
    expect(r.corpo).toMatchObject({ ignorado: "valor" });
    expect(valorEsperadoOferta({})).toBe(6790);
    expect(valorEsperadoOferta({ braco_preco: "4790" })).toBe(4790);
    expect(valorEsperadoOferta({ braco_preco: "5000" })).toBeNull();
  });
  it("/vendas: vendas de 27,90 e 47,90 contam pelo valor real (receita, R$ por visita, taxa e líquido do site)", () => {
    const ev = [{ event_name: "landing_html", sid: "a", pagina: "oferta" }, { event_name: "landing_html", sid: "b", pagina: "oferta" }, { event_name: "landing_html", sid: "c", pagina: "oferta" }];
    const f = funilOferta(ev, [{ pi: "pi_1", valor_cents: "2790", metodo: "pix" }, { pi: "pi_2", valor_cents: 4790, metodo: "card" }, { pi: "pi_3", valor_cents: 6790, metodo: "pix" }], new Set(["pi_1", "pi_2", "pi_3"]));
    expect(f).toMatchObject({ visitas: 3, pagaram: 3, receita: 143.7, porVisita: 47.9 });
    const linha = { id: "s1", status: "active", payment_method: "stripe", amount_cents: 2790, abacatepay_billing_id: "pi_1", billing_period: "lifetime", plan: "lifetime", current_period_start: "2026-11-04T15:00:00Z", current_period_end: "2126-11-04T15:00:00Z", created_at: "2026-11-04T15:00:00Z", customer_email: "x@exemplo.com", user_id: "u1" };
    const vd = vendasDoDia([linha, { ...linha, id: "s2", amount_cents: 4790, abacatepay_billing_id: "pi_2" }], [], new Map(), [], "2026-11-04", new Map([["pi_1", "pix" as const], ["pi_2", "card" as const]]));
    expect(vd.itens.map((i) => i.valor_cents).sort()).toEqual([2790, 4790]);
    expect(vd.total_cents).toBe(2790 + 4790);
    expect(taxaSiteCents({ valor_cents: 2790, gateway: "stripe", metodo: "pix" })).toBe(Math.round(2790 * 0.044));
    expect(tituloVenda(vendaPix(linha)!)).toContain("R$ 27,90");
  });
});

/* ───────── 22/11: o /organizar no checkout Stripe (ORGANIZAR_STRIPE) — servidor ───────── */
describe("22/11 /organizar no Stripe: servidor", () => {
  const REF = "0f8a5c2e-1111-4222-8333-944455556666";
  it("pagina 'organizar' = R$ 19,90 fixo desde 23/11: o corpo nunca muda o valor; braço de preço é recusado; sem cartão salvo e sem indicador", () => {
    const p = validarPedidoStripe({ ref: REF, pagina: "organizar", amount: 100, valor: 1, salvar_cartao: true, atrib: { indicador: "ANA7K2" } })!;
    expect(p.pagina).toBe("organizar");
    expect(p).not.toHaveProperty("salvarCartao");
    expect(p.atrib.indicador).toBeUndefined();
    expect(validarPedidoStripe({ ref: REF, pagina: "organizar", braco_preco: "2790" })).toBeNull();
    expect(OFERTAS_STRIPE.organizar).toMatchObject({ pagina: "organizar", centavos: 1990, idem: "organizar19", aceitaTambem: [2790] });
    expect(paramsCriar(REF, OFERTAS_STRIPE.organizar)).toEqual(expect.arrayContaining([["amount", "1990"], ["metadata[pagina]", "organizar"]]));
  });
  it("criar: PI de 1990 com a chave organizar19-<ref>; a resposta traz amount/currency/pagina (a página confere antes de pagar)", async () => {
    const m = montar(); const s = stripeFalsa();
    const p = validarPedidoStripe({ ref: REF, pagina: "organizar" })!;
    const r = await criarOuReaproveitar({ admin: m.admin as never, stripe: s.f, log: () => {} }, p, metadataDoPedido(p, { userId: null, ip: "1.1.1.1", ua: "UA", agoraIso: "x" }), { userId: null, ip: "1.1.1.1" });
    expect(r.corpo).toMatchObject({ ok: true, amount: 1990, currency: "brl", pagina: "organizar" });
    expect(s.ctl.idems).toContain(`organizar19-${REF}`);
    // um PI da /oferta na mesma aba nunca serve pro /organizar (outra página → 404)
    const pOf = validarPedidoStripe({ ref: REF })!;
    await criarOuReaproveitar({ admin: montar().admin as never, stripe: s.f, log: () => {} }, pOf, {}, { userId: null, ip: null });
    expect((await criarOuReaproveitar({ admin: m.admin as never, stripe: s.f, log: () => {} }, validarPedidoStripe({ ref: REF, pagina: "organizar", pi: "pi_2" })!, {}, { userId: null, ip: null })).status).toBe(404);
  });
  it("webhook: 2790 da pagina 'organizar' libera (linha stripe 2790, CAPI 27,90 com event_id = PI, stripe_venda pagina organizar); 6790 nela é ignorado", async () => {
    const m = montar();
    m.db.users.set("u_anon", { id: "u_anon", email: null });
    const base = pi();
    const r = await mandar(m, evento("payment_intent.succeeded", { ...base, amount: 2790, amount_received: 2790, metadata: { ...base.metadata, user_id: "u_anon", pagina: "organizar", url: "https://www.coreaplicativo.com.br/organizar?utm_content=c7" } }));
    expect(r.corpo).toMatchObject({ liberado: true, novo: true });
    expect(m.db.subscriptions[0]).toMatchObject({ amount_cents: 2790, payment_method: "stripe", plan: "lifetime", abacatepay_billing_id: "pi_3Abc" });
    const ev = (m.saida.capi[0].data as Linha[])[0] as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(ev).toMatchObject({ event_name: "Purchase", event_id: "pi_3Abc", event_source_url: "https://www.coreaplicativo.com.br/organizar?utm_content=c7" });
    expect(ev.custom_data).toMatchObject({ value: 27.9, currency: "BRL", content_name: "CORE vitalício (organizar Stripe)" });
    const v = m.db.analytics_events.find((e) => e.event_name === "stripe_venda")!.event_data as Linha;
    expect(v).toMatchObject({ pagina: "organizar", valor_cents: 2790 });
    expect(v).not.toHaveProperty("braco_preco");
    const m2 = montar();
    m2.db.users.set("u_anon", { id: "u_anon", email: null });
    const r2 = await mandar(m2, evento("payment_intent.succeeded", { ...base, metadata: { ...base.metadata, user_id: "u_anon", pagina: "organizar" } }));
    expect(r2.corpo).toMatchObject({ ignorado: "valor" });
    expect(m2.db.subscriptions).toHaveLength(0);
  });
  it("23/11 (19,90): 1990 da pagina 'organizar' libera; o 2790 gerado ANTES da troca ainda libera (aceitaTambem); 1490 nela é ignorado", async () => {
    const base = pi();
    for (const [valor, libera] of [[1990, true], [2790, true], [1490, false]] as const) {
      const m = montar();
      m.db.users.set("u_anon", { id: "u_anon", email: null });
      const r = await mandar(m, evento("payment_intent.succeeded", { ...base, amount: valor, amount_received: valor, metadata: { ...base.metadata, user_id: "u_anon", pagina: "organizar" } }));
      if (libera) { expect(r.corpo).toMatchObject({ liberado: true }); expect(m.db.subscriptions[0]).toMatchObject({ amount_cents: valor }); }
      else { expect(r.corpo).toMatchObject({ ignorado: "valor" }); expect(m.db.subscriptions).toHaveLength(0); }
    }
  });
  it("23/11: a ref que já tinha um PI de 2790 no /organizar ganha um PI NOVO de 1990 (chave organizar19-<ref>), nunca reaproveita o de 27,90", () => {
    expect(piServeProBraco({ amount: 2790, metadata: { pagina: "organizar" } }, OFERTAS_STRIPE.organizar, null)).toBe(false);
    expect(piServeProBraco({ amount: 1990, metadata: { pagina: "organizar" } }, OFERTAS_STRIPE.organizar, null)).toBe(true);
    expect(piServeProBraco({ amount: 2790, metadata: { pagina: "lp27" } }, OFERTAS_STRIPE.lp27, null)).toBe(true); // a /pra-sempre segue 27,90
  });
  it("23/11: a /tudo tem linha própria 'tudo' a 1990 (a lp27 da /pra-sempre segue 2790); 1990 libera, 2790 com pagina 'tudo' é ignorado", async () => {
    expect(OFERTAS_STRIPE.tudo).toMatchObject({ pagina: "tudo", centavos: 1990, idem: "tudo19", parcelasMax: 1 });
    expect(OFERTAS_STRIPE.lp27).toMatchObject({ pagina: "lp27", centavos: 2790 });
    const p = validarPedidoStripe({ ref: REF, pagina: "tudo", amount: 100, atrib: { indicador: "ANA7K2" } })!;
    expect(p.pagina).toBe("tudo");
    expect(p.atrib.indicador).toBeUndefined();
    expect(paramsCriar(REF, OFERTAS_STRIPE.tudo)).toEqual(expect.arrayContaining([["amount", "1990"], ["metadata[pagina]", "tudo"]]));
    const base = pi();
    for (const [valor, libera] of [[1990, true], [2790, false]] as const) {
      const m = montar();
      m.db.users.set("u_anon", { id: "u_anon", email: null });
      const r = await mandar(m, evento("payment_intent.succeeded", { ...base, amount: valor, amount_received: valor, metadata: { ...base.metadata, user_id: "u_anon", pagina: "tudo" } }));
      expect(r.corpo).toMatchObject(libera ? { liberado: true } : { ignorado: "valor" });
    }
  });
  it("23/11: a /dia tem linha própria 'dia' a 1990; 1990 libera, 2790 e 6790 com pagina 'dia' são ignorados; as outras linhas não mudam", async () => {
    expect(OFERTAS_STRIPE.dia).toMatchObject({ pagina: "dia", centavos: 1990, idem: "dia19", parcelasMax: 1, offer: "ST_dia", urlPadrao: "https://www.coreaplicativo.com.br/dia" });
    expect(OFERTAS_STRIPE.dia.aceitaTambem).toBeUndefined();
    expect([OFERTAS_STRIPE.lp27.centavos, OFERTAS_STRIPE.tudo.centavos, OFERTAS_STRIPE.organizar.centavos, OFERTAS_STRIPE.oferta.centavos]).toEqual([2790, 1990, 1990, 6790]);
    const p = validarPedidoStripe({ ref: REF, pagina: "dia", amount: 100, atrib: { indicador: "ANA7K2" } })!;
    expect(p.pagina).toBe("dia");
    expect(p.atrib.indicador).toBeUndefined();
    expect(validarPedidoStripe({ ref: REF, pagina: "dia", braco_preco: "2790" })).toBeNull(); // braço de preço é só da /oferta
    expect(paramsCriar(REF, OFERTAS_STRIPE.dia)).toEqual(expect.arrayContaining([["amount", "1990"], ["metadata[pagina]", "dia"]]));
    expect(piServeProBraco({ amount: 1990, metadata: { pagina: "dia" } }, OFERTAS_STRIPE.dia, null)).toBe(true);
    expect(piServeProBraco({ amount: 2790, metadata: { pagina: "dia" } }, OFERTAS_STRIPE.dia, null)).toBe(false);
    const base = pi();
    for (const [valor, libera] of [[1990, true], [2790, false], [6790, false]] as const) {
      const m = montar();
      m.db.users.set("u_anon", { id: "u_anon", email: null });
      const r = await mandar(m, evento("payment_intent.succeeded", { ...base, amount: valor, amount_received: valor, metadata: { ...base.metadata, user_id: "u_anon", pagina: "dia" } }));
      expect(r.corpo).toMatchObject(libera ? { liberado: true } : { ignorado: "valor" });
    }
  });
  it("/vendas: o /organizar-Stripe tem funil próprio; a venda dele não entra no da /oferta (e vice-versa)", () => {
    const ev = [
      { event_name: "landing_html", sid: "a", pagina: "oferta" }, { event_name: "landing_html", sid: "b", pagina: "organizar" },
      { event_name: "landing_stripe_aberto", sid: "b", pagina: "organizar" }, { event_name: "landing_html", sid: "c" },
    ];
    const vendas = [{ pi: "pi_1", valor_cents: 6790, metodo: "pix", pagina: "oferta" }, { pi: "pi_2", valor_cents: 2790, metodo: "card", pagina: "organizar" }];
    const ativos = new Set(["pi_1", "pi_2"]);
    expect(funilOferta(ev, vendas, ativos)).toMatchObject({ visitas: 1, pagaram: 1, receita: 67.9 });
    expect(funilOferta(ev, vendas, ativos, "organizar")).toEqual({ visitas: 1, abriramCheckout: 1, pagaram: 1, receita: 27.9, porVisita: 27.9, pix: 0, cartao: 1 });
    const fn = readFileSync(resolve(__dirname, "../../supabase/functions/vendas-painel/index.ts"), "utf8");
    expect(fn).toContain('funilOferta(eventos, (vendasSt ?? []) as VendaStripe[], piStripeAtivos, "organizar", refDoPi)');
    expect(fn).toContain("pagina:event_data->>pagina");
  });
});
