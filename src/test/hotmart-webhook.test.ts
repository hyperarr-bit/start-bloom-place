/**
 * HOTMART-WEBHOOK (04/11, /vida) — as regras de supabase/functions/_shared/hotmart.ts com um banco falso:
 *   hottok errado/ausente → 401 e nada; aprovado → libera o vitalício (linha "hotmart", valor da Hotmart) + 1 e-mail + 1 Purchase
 *   (event_id = transação, valor real) + aviso; repetido (e o COMPLETE depois) → nada em dobro; reembolso/chargeback → desliga;
 *   a conta: pela ref (anônima ganha o e-mail) × e-mail × nova; o e-mail da ref já de outra conta → vai pra outra.
 * E as contas do /vendas: taxa Hotmart 9,9% + R$ 1,00 (97,90 → 87,21), a venda Hotmart é venda do site e avisa o dono.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { tratarHotmart, lerCompraHotmart, hottokOk, mascararEmail, escolherRegistroHotmart, type DepsHotmart } from "../../supabase/functions/_shared/hotmart";
import { validarInicio, linhaDoPedidoHotmart, ipPodeIniciar, refJaExiste, LIMITE_POR_IP } from "../../supabase/functions/_shared/hotmart-iniciar";
import { vendaPix, tituloVenda } from "../../supabase/functions/_shared/aviso-venda";
import { funilLanding, resumoDoDia, taxaSiteCents, vendasDoDia, vidaPorBraco } from "../../supabase/functions/_shared/vendas-painel";

const SECRET = "tok_hotmart_123";
type Linha = Record<string, unknown>;

function bancoFalso() {
  const db = {
    subscriptions: [] as Linha[],
    webhook_events: new Map<string, string>(),
    analytics_events: [] as Linha[],
    users: new Map<string, { id: string; email: string | null }>(),
  };
  let seq = 0;
  const from = (tabela: string) => {
    const filtros: Array<(r: Linha) => boolean> = [];
    let op: { tipo: "select" | "insert" | "update" | "delete"; dados?: Linha } = { tipo: "select" };
    let unico = false, contar = false;
    const exec = async () => {
      await new Promise((r) => setTimeout(r, 0));
      const casa = (r: Linha) => filtros.every((f) => f(r));
      if (contar) return { count: (tabela === "subscriptions" ? db.subscriptions : db.analytics_events).filter(casa).length, error: null };
      if (tabela === "webhook_events") {
        if (op.tipo === "insert") {
          const id = String(op.dados!.id);
          if (db.webhook_events.has(id)) return { error: { code: "23505", message: "duplicate" } };
          db.webhook_events.set(id, new Date().toISOString()); return { error: null };
        }
        const linhas = [...db.webhook_events.entries()].map(([id, processed_at]) => ({ id, processed_at }));
        if (op.tipo === "delete") { for (const l of linhas.filter(casa)) db.webhook_events.delete(l.id); return { error: null }; }
        const a = linhas.filter(casa); return { data: unico ? a[0] ?? null : a, error: null };
      }
      const t = tabela === "subscriptions" ? db.subscriptions : db.analytics_events;
      if (op.tipo === "insert") { t.push({ id: `l${++seq}`, created_at: new Date().toISOString(), ...op.dados }); return { error: null }; }
      if (op.tipo === "update") { for (const r of t.filter(casa)) Object.assign(r, op.dados); return { error: null }; }
      const a = t.filter(casa).map((r) => ({ ...r }));
      return { data: unico ? a[0] ?? null : a, error: null };
    };
    const q: Record<string, unknown> = {
      select: (_c?: string, o?: { count?: string; head?: boolean }) => { if (op.tipo !== "update") op = { tipo: "select" }; if (o?.head) contar = true; return q; },
      insert: (d: Linha) => { op = { tipo: "insert", dados: d }; return q; },
      update: (d: Linha) => { op = { tipo: "update", dados: d }; return q; },
      delete: () => { op = { tipo: "delete" }; return q; },
      eq: (k: string, v: unknown) => { const [col, sub] = k.split("->>"); filtros.push((r) => (sub ? String((r[col] as Linha | undefined)?.[sub] ?? "") : r[k]) === v); return q; },
      gte: (k: string, v: string) => { filtros.push((r) => String(r[k] ?? "") >= v); return q; },
      contains: (k: string, v: Record<string, unknown>) => { filtros.push((r) => Object.entries(v).every(([kk, vv]) => (r[k] as Linha | undefined)?.[kk] === vv)); return q; },
      limit: () => q,
      maybeSingle: () => { unico = true; return q; },
      then: (ok: (v: unknown) => unknown, erro: (e: unknown) => unknown) => exec().then(ok, erro),
    };
    return q;
  };
  const auth = { admin: {
    getUserById: async (id: string) => ({ data: { user: db.users.get(id) ?? null }, error: null }),
    updateUserById: async (id: string, a: Linha) => {
      const e = String(a.email ?? "");
      if ([...db.users.values()].some((u) => u.email === e && u.id !== id)) return { data: null, error: { message: "already registered" } };
      const u = db.users.get(id)!; u.email = e; return { data: { user: u }, error: null };
    },
    createUser: async (a: Linha) => { if ([...db.users.values()].some((u) => u.email === String(a.email))) return { data: { user: null }, error: { message: "email_exists" } }; const id = `u_novo${++seq}`; const u = { id, email: String(a.email) }; db.users.set(id, u); return { data: { user: u }, error: null }; },
  } };
  return { db, admin: { from, auth } };
}

function montar(db = bancoFalso()) {
  const saida = { emails: [] as Array<{ para: string; assunto: string; html: string }>, capi: [] as Linha[], avisos: [] as string[], logs: [] as string[], push: [] as Array<{ titulo: string; corpo: string; tag: string }> };
  const deps: DepsHotmart = {
    admin: db.admin as never, secret: SECRET,
    acharConta: async (email) => [...db.db.users.values()].find((u) => u.email === email.toLowerCase())?.id ?? null,
    enviarEmail: async (para, assunto, html) => { saida.emails.push({ para, assunto, html }); return true; },
    mandarCapi: async (c) => { saida.capi.push(c); return true; },
    avisarVenda: async (id) => { saida.avisos.push(id); },
    avisarDono: async (titulo, corpo, tag) => { saida.push.push({ titulo, corpo, tag }); },
    log: (p, d) => { saida.logs.push(`${p} ${JSON.stringify(d ?? {})}`); },
    agora: () => new Date("2026-11-04T15:00:00Z"),
  };
  return { ...db, deps, saida };
}

const compra = (o: { evento?: string; tx?: string; email?: string | null; sck?: string | null; valor?: number; status?: string | null; produto?: number | null; moeda?: string | null } = {}) => ({
  id: `evt-${Math.random()}`, creation_date: 1762268400000, event: o.evento ?? "PURCHASE_APPROVED", version: "2.0.0",
  data: {
    product: { id: o.produto === undefined ? 8885020 : o.produto, name: "CORE vitalício" },
    buyer: { email: o.email === undefined ? "Maria@Exemplo.com" : o.email, name: "Maria Souza" },
    purchase: {
      transaction: o.tx ?? "HP17715690036014", status: o.status === undefined ? "APPROVED" : o.status,
      price: { value: o.valor ?? 97.9, currency_value: o.moeda === undefined ? "BRL" : o.moeda }, full_price: { value: 102.5, currency_value: "BRL" },
      payment: { type: "PIX", installments_number: 1 }, origin: { sck: o.sck === undefined ? null : o.sck, src: "criativo_7" },
    },
  },
});
const REF = "0f8a5c2e-1111-4222-8333-944455556666";
const registrar = (db: ReturnType<typeof bancoFalso>["db"], userId: string | null, extra: Linha = {}) =>
  db.analytics_events.push({ id: `a${db.analytics_events.length}`, event_name: "hotmart_order_created", user_id: userId, created_at: "2026-11-04T14:58:00.000Z",
    event_data: { ref: REF, gateway: "hotmart", fbp: "fb.1.1.abc", fbclid: "IwAR_x", client_ip: "200.1.2.3", user_agent: "Mozilla/5.0 iPhone", source_url: "https://www.coreaplicativo.com.br/vida?utm_content=criativo_7", ...extra } });

describe("hottok", () => {
  it("errado, ausente ou sem secret → 401 e nada acontece", async () => {
    const m = montar();
    expect((await tratarHotmart(m.deps, { hottok: "errado", body: compra() })).status).toBe(401);
    expect((await tratarHotmart(m.deps, { hottok: null, body: compra() })).status).toBe(401);
    expect((await tratarHotmart({ ...m.deps, secret: null }, { hottok: SECRET, body: compra() })).status).toBe(401);
    expect((await tratarHotmart({ ...m.deps, secret: "" }, { hottok: "", body: compra() })).status).toBe(401);
    expect(m.db.subscriptions).toHaveLength(0);
    expect(m.db.webhook_events.size).toBe(0);
    expect(m.saida.capi).toHaveLength(0);
    expect(hottokOk(SECRET, SECRET)).toBe(true);
    expect(hottokOk(`${SECRET}x`, SECRET)).toBe(false);
  });
});

describe("compra aprovada", () => {
  it("libera o VITALÍCIO na linha da Hotmart (valor da Hotmart), 1 e-mail da compra, 1 Purchase (event_id = transação, valor real, sinais do pedido) e o aviso", async () => {
    const m = montar();
    m.db.users.set("u_anon", { id: "u_anon", email: null });
    registrar(m.db, "u_anon");
    const r = await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ sck: REF }) });
    expect(r).toMatchObject({ status: 200, corpo: { liberado: true, novo: true, via: "ref_batizada" } });
    expect(m.db.subscriptions).toHaveLength(1);
    const l = m.db.subscriptions[0];
    expect(l).toMatchObject({ user_id: "u_anon", status: "active", plan: "lifetime", billing_period: "lifetime", payment_method: "hotmart", abacatepay_billing_id: "HP17715690036014", amount_cents: 9790, customer_email: "maria@exemplo.com" });
    expect(Date.parse(String(l.current_period_end))).toBeGreaterThan(Date.parse("2120-01-01"));
    expect(m.db.users.get("u_anon")!.email).toBe("maria@exemplo.com"); // a anônima da sessão ganhou o e-mail (os dados dela ficam)
    expect(m.saida.emails).toHaveLength(1);
    expect(m.saida.emails[0].para).toBe("maria@exemplo.com");
    expect(m.saida.emails[0].html).toContain("pra sempre");
    expect(m.saida.emails[0].html).toContain("Já tenho conta?");
    expect(m.saida.capi).toHaveLength(1);
    const ev = (m.saida.capi[0].data as Linha[])[0] as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(ev).toMatchObject({ event_name: "Purchase", event_id: "HP17715690036014", action_source: "website", event_source_url: "https://www.coreaplicativo.com.br/vida?utm_content=criativo_7" });
    expect(ev.custom_data).toMatchObject({ value: 97.9, currency: "BRL" });
    expect(ev.user_data).toMatchObject({ fbp: "fb.1.1.abc", client_ip_address: "200.1.2.3", client_user_agent: "Mozilla/5.0 iPhone" });
    expect(ev.user_data.fbc).toBe(`fb.1.${Date.parse("2026-11-04T14:58:00.000Z")}.IwAR_x`); // sem _fbc: montado do fbclid + hora do pedido
    expect(ev.user_data.em[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(m.saida.avisos).toEqual([l.id]);
    expect(m.saida.logs.join("\n")).not.toContain("maria@exemplo.com"); // e-mail mascarado no log
    expect(m.saida.logs.join("\n")).not.toContain(SECRET);
  });

  it("o valor do Purchase e da linha é o da compra (nada fixo): R$ 69,90 com cupom → 6990", async () => {
    const m = montar();
    await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ valor: 69.9 }) });
    expect(m.db.subscriptions[0].amount_cents).toBe(6990);
    expect(((m.saida.capi[0].data as Linha[])[0].custom_data as Linha).value).toBe(69.9);
  });

  it("repetido (mesmo evento 2×) e o PURCHASE_COMPLETE depois → nada em dobro (1 linha, 1 e-mail, 1 Purchase, 1 aviso)", async () => {
    const m = montar();
    await tratarHotmart(m.deps, { hottok: SECRET, body: compra() });
    const r2 = await tratarHotmart(m.deps, { hottok: SECRET, body: compra() });
    expect(r2.corpo).toMatchObject({ duplicado: true });
    const r3 = await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ evento: "PURCHASE_COMPLETE", status: "COMPLETE" }) });
    expect(r3).toMatchObject({ status: 200, corpo: { novo: false } });
    expect(m.db.subscriptions).toHaveLength(1);
    expect(m.saida.emails).toHaveLength(1);
    expect(m.saida.capi).toHaveLength(1);
    expect(m.saida.avisos).toHaveLength(1);
  });

  it("os 2 ao mesmo tempo (APPROVED + COMPLETE chegando juntos) → 1 crédito só", async () => {
    const m = montar();
    const rs = await Promise.all([
      tratarHotmart(m.deps, { hottok: SECRET, body: compra() }),
      tratarHotmart(m.deps, { hottok: SECRET, body: compra({ evento: "PURCHASE_COMPLETE", status: "COMPLETE" }) }),
    ]);
    expect(m.db.subscriptions).toHaveLength(1);
    expect(m.saida.capi.length + m.saida.emails.length).toBe(2);
    // quem chegou junto e não creditou devolve 500 (a Hotmart reenvia) ou "nada a creditar" — nunca um 2º crédito
    for (const r of rs) expect([200, 500]).toContain(r.status);
  });

  it("evento de pago com valor zero/moeda estranha ou status não pago → não libera", async () => {
    const m = montar();
    await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ tx: "HP1", valor: 0 }) });
    const b = compra({ tx: "HP2" }); (b.data.purchase.price as Linha).currency_value = "USD";
    await tratarHotmart(m.deps, { hottok: SECRET, body: b });
    await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ tx: "HP3", status: "WAITING_PAYMENT" }) });
    expect(m.db.subscriptions).toHaveLength(0);
  });

  it("outros eventos (boleto impresso, atrasado, expirou) → 200 e nada", async () => {
    const m = montar();
    for (const e of ["PURCHASE_BILLET_PRINTED", "PURCHASE_DELAYED", "PURCHASE_EXPIRED", "PURCHASE_PROTEST", "SUBSCRIPTION_CANCELLATION"]) {
      expect(await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ evento: e }) })).toMatchObject({ status: 200, corpo: { ignorado: "evento" } });
    }
    expect(m.db.subscriptions).toHaveLength(0);
    expect(m.db.webhook_events.size).toBe(0);
  });

  it("HOTMART_PRODUTO_ID configurado: outro produto é ignorado", async () => {
    const m = montar();
    const r = await tratarHotmart({ ...m.deps, produtoId: "999" }, { hottok: SECRET, body: compra() });
    expect(r.corpo).toMatchObject({ ignorado: "outro_produto" });
    expect(m.db.subscriptions).toHaveLength(0);
  });

  it("erro nosso no meio → 500 e a chave é solta (o reenvio da Hotmart credita)", async () => {
    const m = montar();
    const quebrado = { ...m.deps, admin: { ...m.deps.admin, from: (t: string) => (t === "subscriptions" ? (() => { throw new Error("banco fora"); })() : (m.admin.from as (t: string) => unknown)(t)) } } as DepsHotmart;
    expect((await tratarHotmart(quebrado, { hottok: SECRET, body: compra() })).status).toBe(500);
    expect([...m.db.webhook_events.keys()].some((k) => k.startsWith("hotmart:HP"))).toBe(false);
    expect((await tratarHotmart(m.deps, { hottok: SECRET, body: compra() })).corpo).toMatchObject({ novo: true });
  });
});

describe("de quem é a compra", () => {
  it("pela REF: conta da sessão com o MESMO e-mail do comprador fica com a compra (outro e-mail = revisão F, abaixo)", async () => {
    const m = montar();
    m.db.users.set("u_ref", { id: "u_ref", email: "maria@exemplo.com" });
    registrar(m.db, "u_ref");
    const r = await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ sck: REF }) });
    expect(r.corpo).toMatchObject({ via: "ref" });
    expect(m.db.subscriptions[0]).toMatchObject({ user_id: "u_ref", customer_email: "maria@exemplo.com" });
    expect(m.saida.emails[0].para).toBe("maria@exemplo.com");
  });

  it("pela REF sem e-mail, mas o e-mail do comprador já é de OUTRA conta → a compra vai pra outra (e fica no log)", async () => {
    const m = montar();
    m.db.users.set("u_anon", { id: "u_anon", email: null });
    m.db.users.set("u_maria", { id: "u_maria", email: "maria@exemplo.com" });
    registrar(m.db, "u_anon");
    const r = await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ sck: REF }) });
    expect(r.corpo).toMatchObject({ via: "email_outra_conta" });
    expect(m.db.subscriptions[0].user_id).toBe("u_maria");
    expect(m.db.users.get("u_anon")!.email).toBeNull();
    expect(m.saida.logs.some((l) => l.includes("email_outra_conta"))).toBe(true);
  });

  it("sem ref (ou ref desconhecida): pelo E-MAIL do comprador", async () => {
    const m = montar();
    m.db.users.set("u_maria", { id: "u_maria", email: "maria@exemplo.com" });
    const r = await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ sck: "ref-que-nao-existe" }) });
    expect(r.corpo).toMatchObject({ via: "email" });
    expect(m.db.subscriptions[0].user_id).toBe("u_maria");
  });

  it("ninguém com esse e-mail: CRIA a conta (e-mail confirmado) e libera nela", async () => {
    const m = montar();
    const r = await tratarHotmart(m.deps, { hottok: SECRET, body: compra() });
    expect(r.corpo).toMatchObject({ via: "nova" });
    const u = [...m.db.users.values()].find((x) => x.email === "maria@exemplo.com")!;
    expect(m.db.subscriptions[0].user_id).toBe(u.id);
  });

  it("registro em conflito (2 contas na mesma ref) → ninguém leva pela ref; vai pelo e-mail", async () => {
    const m = montar();
    m.db.users.set("u_a", { id: "u_a", email: null }); m.db.users.set("u_b", { id: "u_b", email: null });
    registrar(m.db, "u_a"); registrar(m.db, "u_b");
    const r = await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ sck: REF }) });
    expect(r.corpo).toMatchObject({ via: "nova" });
    expect(escolherRegistroHotmart([{ user_id: "a" }, { user_id: "b" }]).conflito).toBe(true);
    expect(escolherRegistroHotmart([{ user_id: null, event_data: { fbp: "x" } }])).toMatchObject({ userId: null, dados: { fbp: "x" } });
  });

  it("vitalício que compra de novo pela Hotmart: a linha dele não é reescrita, nada sai (vira chamado, como no Pix)", async () => {
    const m = montar();
    m.db.users.set("u_maria", { id: "u_maria", email: "maria@exemplo.com" });
    m.db.subscriptions.push({ id: "antiga", user_id: "u_maria", status: "active", plan: "lifetime", billing_period: "lifetime", payment_method: "pix", abacatepay_billing_id: "qr_velho", current_period_end: "2126-01-01T00:00:00Z" });
    const r = await tratarHotmart(m.deps, { hottok: SECRET, body: compra() });
    expect(r.corpo).toMatchObject({ novo: false });
    expect(m.db.subscriptions.filter((s) => s.payment_method === "hotmart")).toHaveLength(0);
    expect(m.saida.capi).toHaveLength(0);
  });
});

describe("reembolso / chargeback / cancelada", () => {
  for (const e of ["PURCHASE_REFUNDED", "PURCHASE_CHARGEBACK", "PURCHASE_CANCELED"]) {
    it(`${e} → a linha da transação vira canceled (só ela)`, async () => {
      const m = montar();
      await tratarHotmart(m.deps, { hottok: SECRET, body: compra() });
      m.db.subscriptions.push({ id: "outra", user_id: "x", status: "active", payment_method: "pix", abacatepay_billing_id: "qr_1" });
      const r = await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ evento: e, status: "REFUNDED" }) });
      expect(r.corpo).toMatchObject({ desligado: true });
      expect(m.db.subscriptions.find((s) => s.abacatepay_billing_id === "HP17715690036014")!.status).toBe("canceled");
      expect(m.db.subscriptions.find((s) => s.id === "outra")!.status).toBe("active");
    });
  }
});

describe("puros: leitura do corpo, hotmart-iniciar, máscaras", () => {
  it("lerCompraHotmart pega os campos da doc 2.0.0 (price, não full_price)", () => {
    const c = lerCompraHotmart(compra({ sck: REF }));
    expect(c).toMatchObject({ evento: "PURCHASE_APPROVED", tx: "HP17715690036014", status: "APPROVED", valorCents: 9790, moeda: "BRL", email: "maria@exemplo.com", sck: REF, src: "criativo_7", produtoId: "8885020", pagamento: "PIX" });
    expect(lerCompraHotmart(null)).toMatchObject({ tx: null, evento: "" });
    expect(mascararEmail("maria@exemplo.com")).toBe("ma***@exemplo.com");
  });
  it("hotmart-iniciar: ref obrigatória no formato; URL só do site; IP+UA juntos; atrib só as chaves conhecidas", () => {
    expect(validarInicio({ ref: "x" })).toBeNull();
    expect(validarInicio({ ref: "a b c d e f g h" })).toBeNull();
    const p = validarInicio({ ref: REF, fbp: "fb.1", url: "https://evil.com/x", atrib: { utm_content: "c7", lixo: "z" }, preco_centavos: 9790 })!;
    expect(p.url).toBeNull();
    expect(p.atrib).toEqual({ utm_content: "c7" });
    const l = linhaDoPedidoHotmart(p, { userId: null, ip: "1.2.3.4", ua: null });
    expect(l).toMatchObject({ event_name: "hotmart_order_created", user_id: null, event_data: { ref: REF, fbp: "fb.1", utm_content: "c7", preco_centavos: 9790 } });
    expect(l.event_data).not.toHaveProperty("client_ip");
    expect(linhaDoPedidoHotmart(validarInicio({ ref: REF, url: "https://www.coreaplicativo.com.br/vida?a=1" })!, { userId: "u", ip: "1.2.3.4", ua: "UA" }).event_data).toMatchObject({ source_url: "https://www.coreaplicativo.com.br/vida?a=1", client_ip: "1.2.3.4", user_agent: "UA" });
  });
  it("a função e a migração existem e não chamam nada de verdade no teste; config sem JWT só no webhook", () => {
    const raiz = resolve(__dirname, "../..");
    const wh = readFileSync(resolve(raiz, "supabase/functions/hotmart-webhook/index.ts"), "utf8");
    expect(wh).toContain('req.headers.get("x-hotmart-hottok")');
    expect(wh).toContain('Deno.env.get("HOTMART_HOTTOK")');
    expect(wh).toContain("fetchNosPixels");
    expect(readFileSync(resolve(raiz, "supabase/config.toml"), "utf8")).toMatch(/\[functions\.hotmart-webhook\]\nverify_jwt = false/);
    const mig = readFileSync(resolve(raiz, "supabase/migrations/20261104120000_hotmart_pedido_servidor.sql"), "utf8");
    expect(mig.match(/'pix_order_created', 'hotmart_order_created', 'pix_reconciled'/g)).toHaveLength(2); // nas 2 policies (authenticated e anon)
  });
});

describe("/vendas e o aviso: Hotmart é venda do site, com a taxa da Hotmart", () => {
  const linhaHm = { id: "s1", status: "active", payment_method: "hotmart", amount_cents: 9790, abacatepay_billing_id: "HP1", billing_period: "lifetime", plan: "lifetime", current_period_start: "2026-11-04T15:00:00Z", current_period_end: "2126-11-04T15:00:00Z", created_at: "2026-11-04T15:00:00Z", customer_email: "maria@exemplo.com" };
  it("vendaPix aceita a linha da Hotmart (gateway hotmart) e o título diz Hotmart", () => {
    const v = vendaPix(linhaHm)!;
    expect(v).toMatchObject({ origem: "pix", gateway: "hotmart", valor_cents: 9790, plano: "vitalício" });
    expect(tituloVenda(v)).toBe("💰 Venda · R$ 97,90 · Hotmart do site (vitalício)");
    expect(vendaPix({ ...linhaHm, payment_method: "pix" })!.gateway).toBeUndefined();
  });
  it("taxa: Hotmart 9,9% + R$ 1,00 (97,90 → 87,21 líquido); Pix segue 1,99", () => {
    expect(taxaSiteCents({ valor_cents: 9790, gateway: "hotmart" })).toBe(1069);
    expect(9790 - taxaSiteCents({ valor_cents: 9790, gateway: "hotmart" })).toBe(8721);
    expect(taxaSiteCents({ valor_cents: 2790 })).toBe(199);
    const vendas = vendasDoDia([linhaHm, { ...linhaHm, id: "s2", payment_method: "pix", amount_cents: 2790, abacatepay_billing_id: "qr2" }], [], new Map(), [], "2026-11-04");
    expect(vendas.itens.find((i) => i.valor_cents === 9790)!.gateway).toBe("hotmart");
    const r = resumoDoDia(vendas, "2026-11-04", 0, { testes: 0, pagaram: 0, situacao: "aberta", liquido: 0, gasto: 0 });
    expect(r.site.vendas).toBe(2);
    expect(r.site.bruto).toBe(125.8);
    expect(r.site.liquido).toBe(Math.round((87.21 + 25.91) * 100) / 100);
  });
  it("funil: a /vida (pagina:'vida') nunca entra no do /organizar; foiHotmart conta o toque", () => {
    const ev = [
      { event_name: "landing_html", sid: "a" }, { event_name: "landing_oferta_vista", sid: "a" },
      { event_name: "landing_html", sid: "v", pagina: "vida" }, { event_name: "landing_oferta_vista", sid: "v", pagina: "vida" }, { event_name: "landing_hotmart_redirect", sid: "v", pagina: "vida" },
    ];
    expect(funilLanding(ev)).toMatchObject({ sessoes: 1, viuOferta: 1, foiHotmart: 0 });
    expect(funilLanding(ev, new Set(), "vida")).toMatchObject({ sessoes: 1, viuOferta: 1, foiHotmart: 1 });
  });
});

/* ───────── a revisão independente (04/11): A–G ───────── */
describe("revisão A: só o produto 8885020 libera", () => {
  it('o "Enviar teste" da Hotmart (produto 0, R$ 1.500) não cria conta, não libera, não manda nada', async () => {
    const m = montar();
    const r = await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ produto: 0, valor: 1500, email: "teste@hotmart.com" }) });
    expect(r).toMatchObject({ status: 200, corpo: { ignorado: "outro_produto" } });
    expect(m.db.subscriptions).toHaveLength(0);
    expect(m.db.users.size).toBe(0);
    expect(m.saida.capi.length + m.saida.emails.length + m.saida.avisos.length).toBe(0);
  });
  it("produto ausente ou outro → ignorado; o secret HOTMART_PRODUTO_ID sobrescreve o padrão", async () => {
    const m = montar();
    expect((await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ produto: null }) })).corpo).toMatchObject({ ignorado: "outro_produto" });
    expect((await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ produto: 777 }) })).corpo).toMatchObject({ ignorado: "outro_produto" });
    expect((await tratarHotmart({ ...m.deps, produtoId: "777" }, { hottok: SECRET, body: compra({ produto: 777 }) })).corpo).toMatchObject({ novo: true });
    expect(m.db.subscriptions).toHaveLength(1);
  });
});

describe("revisão B: estorno fora de ordem", () => {
  it("REFUNDED chega ANTES do APPROVED → o APPROVED não libera nem manda Purchase", async () => {
    const m = montar();
    await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ evento: "PURCHASE_REFUNDED", status: "REFUNDED" }) });
    const r = await tratarHotmart(m.deps, { hottok: SECRET, body: compra() });
    expect(r.corpo).toMatchObject({ ignorado: "estornada" });
    expect(m.db.subscriptions).toHaveLength(0);
    expect(m.saida.capi).toHaveLength(0);
  });
  it("COMPLETE (ou o APPROVED reenviado) depois do CHARGEBACK → continua desligado", async () => {
    const m = montar();
    await tratarHotmart(m.deps, { hottok: SECRET, body: compra() });
    await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ evento: "PURCHASE_CHARGEBACK", status: "CHARGEBACK" }) });
    const r = await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ evento: "PURCHASE_COMPLETE", status: "COMPLETE" }) });
    expect(r.corpo).toMatchObject({ ignorado: "estornada" });
    expect(m.db.subscriptions[0].status).toBe("canceled");
    expect(m.saida.capi).toHaveLength(1);
  });
});

describe("revisão C: a linha Pix viva da pessoa nunca é reescrita", () => {
  it("quem tem o ANUAL do Pix (LN_ano279) e compra na Hotmart ganha uma linha NOVA; o reembolso da Hotmart desliga só ela", async () => {
    const m = montar();
    m.db.users.set("u_maria", { id: "u_maria", email: "maria@exemplo.com" });
    m.db.subscriptions.push({ id: "anual", user_id: "u_maria", status: "active", plan: "core-pro", billing_period: "annual", payment_method: "pix", abacatepay_billing_id: "qr_anual", amount_cents: 2790, current_period_end: "2027-10-30T00:00:00Z" });
    await tratarHotmart(m.deps, { hottok: SECRET, body: compra() });
    expect(m.db.subscriptions).toHaveLength(2);
    expect(m.db.subscriptions.find((x) => x.id === "anual")).toMatchObject({ payment_method: "pix", abacatepay_billing_id: "qr_anual", amount_cents: 2790, status: "active" });
    await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ evento: "PURCHASE_REFUNDED", status: "REFUNDED" }) });
    expect(m.db.subscriptions.find((x) => x.id === "anual")!.status).toBe("active");
    expect(m.db.subscriptions.find((x) => x.payment_method === "hotmart")!.status).toBe("canceled");
  });
});

describe("revisão D: e-mail da compra que falha é repetido", () => {
  it("falhou → 500 e a chave do evento é solta; no reenvio sai 1 e-mail e 0 Purchase extra (e 1 linha só)", async () => {
    const m = montar();
    let falhar = true;
    m.deps.enviarEmail = async (para, assunto, html) => { if (falhar) return false; m.saida.emails.push({ para, assunto, html }); return true; };
    const r1 = await tratarHotmart(m.deps, { hottok: SECRET, body: compra() });
    expect(r1.status).toBe(500);
    expect(m.db.subscriptions).toHaveLength(1); // o acesso já está liberado
    expect(m.saida.capi).toHaveLength(1);
    expect(m.db.webhook_events.has("hotmart:HP17715690036014:PURCHASE_APPROVED")).toBe(false);
    falhar = false;
    const r2 = await tratarHotmart(m.deps, { hottok: SECRET, body: compra() });
    expect(r2.status).toBe(200);
    expect(m.saida.emails).toHaveLength(1);
    expect(m.saida.capi).toHaveLength(1);
    expect(m.db.subscriptions).toHaveLength(1);
    const r3 = await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ evento: "PURCHASE_COMPLETE", status: "COMPLETE" }) });
    expect(r3.status).toBe(200);
    expect(m.saida.emails).toHaveLength(1);
    expect(m.saida.avisos.length).toBeGreaterThanOrEqual(1); // o aviso é idempotente no avisar-venda (venda_avisada)
  });
});

describe("revisão E: status pago, BRL e valor mínimo", () => {
  it("sem status, R$ 0,01, R$ 49,99, sem moeda → não libera; R$ 50,00 libera", async () => {
    const m = montar();
    const semMoeda = compra({ tx: "HPf" }); delete (semMoeda.data.purchase.price as Linha).currency_value; delete (semMoeda.data.purchase.full_price as Linha).currency_value;
    expect((await tratarHotmart(m.deps, { hottok: SECRET, body: semMoeda })).corpo).toMatchObject({ ignorado: "valor" });
    for (const [tx, o] of [["HPa", { status: null }], ["HPb", { valor: 0.01 }], ["HPc", { valor: 49.99 }], ["HPd", { moeda: "USD" }]] as const) {
      const r = await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ tx, ...o }) });
      expect(r.status).toBe(200);
      expect(r.corpo.liberado).toBeUndefined();
    }
    expect(m.db.subscriptions).toHaveLength(0);
    expect((await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ tx: "HPe", valor: 50 }) })).corpo).toMatchObject({ novo: true });
  });
});

describe("revisão F: a sessão do navegador era de OUTRA conta", () => {
  it("conta da ref com e-mail ≠ do comprador → a compra vai pro e-mail do comprador (acha) + evento hotmart_conta_divergente", async () => {
    const m = montar();
    m.db.users.set("u_logada", { id: "u_logada", email: "joao@outro.com" });
    m.db.users.set("u_maria", { id: "u_maria", email: "maria@exemplo.com" });
    registrar(m.db, "u_logada");
    const r = await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ sck: REF }) });
    expect(r.corpo).toMatchObject({ via: "email" });
    expect(m.db.subscriptions[0].user_id).toBe("u_maria");
    const ev = m.db.analytics_events.find((e) => e.event_name === "hotmart_conta_divergente")!;
    expect(ev).toMatchObject({ user_id: "u_logada", event_data: { tx: "HP17715690036014", para: "u_maria" } });
    expect(m.saida.emails[0].para).toBe("maria@exemplo.com");
  });
  it("…e se o comprador não tem conta, cria a dele (nunca a logada)", async () => {
    const m = montar();
    m.db.users.set("u_logada", { id: "u_logada", email: "joao@outro.com" });
    registrar(m.db, "u_logada");
    const r = await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ sck: REF }) });
    expect(r.corpo).toMatchObject({ via: "nova" });
    expect(m.db.subscriptions[0].user_id).not.toBe("u_logada");
  });
  it("mesmo e-mail (maiúsculas à parte) → fica na conta da ref, sem evento", async () => {
    const m = montar();
    m.db.users.set("u_ref", { id: "u_ref", email: "maria@exemplo.com" });
    registrar(m.db, "u_ref");
    const r = await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ sck: REF, email: "MARIA@exemplo.com" }) });
    expect(r.corpo).toMatchObject({ via: "ref" });
    expect(m.db.analytics_events.some((e) => e.event_name === "hotmart_conta_divergente")).toBe(false);
  });
});

describe("revisão G: hotmart-iniciar com limite por IP e consulta pela ref (índices na migração nova)", () => {
  it(`até ${LIMITE_POR_IP} pedidos por IP em 10 min; o 21º é recusado; outro IP / sem IP passa; fora da janela passa`, async () => {
    const m = montar();
    const agora = Date.parse("2026-11-04T15:00:00Z");
    for (let i = 0; i < LIMITE_POR_IP; i++) m.db.analytics_events.push({ event_name: "hotmart_order_created", created_at: new Date(agora - 60_000).toISOString(), event_data: { ref: `ref-${i}-aaaaaaa`, client_ip: "9.9.9.9" } });
    expect(await ipPodeIniciar(m.admin as never, "9.9.9.9", agora)).toBe(false);
    expect(await ipPodeIniciar(m.admin as never, "8.8.8.8", agora)).toBe(true);
    expect(await ipPodeIniciar(m.admin as never, null, agora)).toBe(true);
    expect(await ipPodeIniciar(m.admin as never, "9.9.9.9", agora + 11 * 60_000)).toBe(true);
    expect(await refJaExiste(m.admin as never, "ref-3-aaaaaaa")).toBe(true);
    expect(await refJaExiste(m.admin as never, "ref-nao-tem-00")).toBe(false);
    const raiz = resolve(__dirname, "../..");
    const mig = readFileSync(resolve(raiz, "supabase/migrations/20261104120000_hotmart_pedido_servidor.sql"), "utf8");
    // revisão 2 (2): os índices NÃO rodam na migração (travariam a tabela) — só comentados, na versão CONCURRENTLY pra rodar à mão
    expect(mig.split("\n").filter((l) => /CREATE INDEX/i.test(l) && !l.trim().startsWith("--"))).toHaveLength(0);
    expect(mig).toMatch(/-- {3}CREATE INDEX CONCURRENTLY IF NOT EXISTS analytics_events_hotmart_ref_idx ON public\.analytics_events \(\(event_data->>'ref'\)\) WHERE event_name = 'hotmart_order_created';/);
    expect(mig).toMatch(/-- {3}CREATE INDEX CONCURRENTLY IF NOT EXISTS analytics_events_hotmart_ip_idx ON public\.analytics_events \(\(event_data->>'client_ip'\), created_at\) WHERE event_name = 'hotmart_order_created';/);
    const fn = readFileSync(resolve(raiz, "supabase/functions/hotmart-iniciar/index.ts"), "utf8");
    expect(fn).toContain("ipPodeIniciar(admin, ip)");
    expect(fn).toContain("refJaExiste(admin, pedido.ref)");
    expect(fn).not.toContain(".contains(");
  });
});

/* ───────── reconferência (04/11): alarmes e limites ───────── */
describe("reconferência 1: evento PAGO ignorado gera alarme + push, 1× por transação", () => {
  const alarmes = (m: ReturnType<typeof montar>) => m.db.analytics_events.filter((e) => e.event_name === "hotmart_venda_ignorada");
  for (const [motivo, o] of [["outro_produto", { produto: 777 }], ["outro_produto", { produto: null }], ["status", { status: null }], ["valor", { valor: 10 }], ["valor", { moeda: "USD" }]] as const) {
    it(`${motivo} (${JSON.stringify(o)}) → hotmart_venda_ignorada + push "Venda Hotmart IGNORADA", sem e-mail em claro; reenvio não repete`, async () => {
      const m = montar();
      const r = await tratarHotmart(m.deps, { hottok: SECRET, body: compra(o) });
      expect(r).toMatchObject({ status: 200, corpo: { ignorado: motivo } });
      await tratarHotmart(m.deps, { hottok: SECRET, body: compra(o) });
      await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ ...o, evento: "PURCHASE_COMPLETE", status: "status" in o ? null : "COMPLETE" }) });
      expect(alarmes(m)).toHaveLength(1);
      expect(alarmes(m)[0].event_data).toMatchObject({ motivo, tx: "HP17715690036014", email: "ma***@exemplo.com" });
      expect(JSON.stringify(alarmes(m)[0])).not.toContain("maria@exemplo.com");
      expect(m.saida.push).toHaveLength(1);
      expect(m.saida.push[0].titulo).toBe(`⚠️ Venda Hotmart IGNORADA: ${motivo}`);
      expect(m.db.subscriptions).toHaveLength(0);
    });
  }
  it("transação já estornada → alarme 'estornada'", async () => {
    const m = montar();
    await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ evento: "PURCHASE_REFUNDED", status: "REFUNDED" }) });
    await tratarHotmart(m.deps, { hottok: SECRET, body: compra() });
    expect(alarmes(m)[0].event_data).toMatchObject({ motivo: "estornada" });
    expect(m.saida.push).toHaveLength(1);
  });
  it('o "Enviar teste" da Hotmart (produto 0, ou e-mail @example.com) só loga — sem alarme e sem push', async () => {
    const m = montar();
    await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ produto: 0, valor: 1500, email: "teste@hotmart.com" }) });
    await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ tx: "HPx", produto: 777, email: "comprador@example.com" }) });
    expect(alarmes(m)).toHaveLength(0);
    expect(m.saida.push).toHaveLength(0);
    expect(m.saida.logs.some((l) => l.includes("venda ignorada"))).toBe(true);
  });
  it("estorno de outro produto e eventos sem ação não alarmam", async () => {
    const m = montar();
    await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ produto: 777, evento: "PURCHASE_REFUNDED", status: "REFUNDED" }) });
    await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ evento: "PURCHASE_DELAYED" }) });
    expect(alarmes(m)).toHaveLength(0);
    expect(m.saida.push).toHaveLength(0);
  });
});

describe("reconferência 3: e-mail que falha sempre", () => {
  it("4 tentativas → 500 (a Hotmart reenvia); na 5ª → 200 + hotmart_email_falhou + push, 1× só; crédito e Purchase 1×", async () => {
    const m = montar();
    m.deps.enviarEmail = async () => false;
    const st: number[] = [];
    for (let i = 0; i < 7; i++) st.push((await tratarHotmart(m.deps, { hottok: SECRET, body: compra() })).status);
    expect(st.slice(0, 4)).toEqual([500, 500, 500, 500]);
    expect(st[4]).toBe(200);
    expect(st.slice(5)).toEqual([200, 200]); // a chave do evento ficou: o resto é "repetido"
    const al = m.db.analytics_events.filter((e) => e.event_name === "hotmart_email_falhou");
    expect(al).toHaveLength(1);
    expect(al[0].event_data).toMatchObject({ tx: "HP17715690036014", tentativas: 5, email: "ma***@exemplo.com" });
    expect(m.saida.push.filter((p) => p.titulo.includes("e-mail da compra NÃO saiu"))).toHaveLength(1);
    expect(m.db.subscriptions).toHaveLength(1);
    expect(m.saida.capi).toHaveLength(1);
  });
});

describe("reconferência 4: hotmart_conta_divergente 1× por transação", () => {
  it("o reenvio (e o COMPLETE) não grava o evento de novo", async () => {
    const m = montar();
    m.db.users.set("u_logada", { id: "u_logada", email: "joao@outro.com" });
    m.db.users.set("u_maria", { id: "u_maria", email: "maria@exemplo.com" });
    registrar(m.db, "u_logada");
    let falhar = true;
    m.deps.enviarEmail = async (para, assunto, html) => { if (falhar) return false; m.saida.emails.push({ para, assunto, html }); return true; };
    await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ sck: REF }) }); // 500 (e-mail) → reenvio
    falhar = false;
    await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ sck: REF }) });
    await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ sck: REF, evento: "PURCHASE_COMPLETE", status: "COMPLETE" }) });
    expect(m.db.analytics_events.filter((e) => e.event_name === "hotmart_conta_divergente")).toHaveLength(1);
  });
});

/* ───────── A/B da /vida (AB_VIDA): cada venda com o braço do pedido ───────── */
describe("AB_VIDA: o braço vai no pedido e na venda", () => {
  it("hotmart-iniciar aceita braco_vida v3|atual (outro valor some) e grava no pedido", () => {
    expect(validarInicio({ ref: REF, braco_vida: "atual" })!.braco_vida).toBe("atual");
    expect(validarInicio({ ref: REF, braco_vida: "zzz" })!.braco_vida).toBeNull();
    expect(linhaDoPedidoHotmart(validarInicio({ ref: REF, braco_vida: "v3" })!, { userId: null, ip: null, ua: null }).event_data).toMatchObject({ braco_vida: "v3" });
  });
  it("venda liberada → 1 hotmart_venda com o braço do pedido (reenvio/COMPLETE não repetem); sem pedido → braço null", async () => {
    const m = montar();
    registrar(m.db, null, { braco_vida: "atual" });
    await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ sck: REF }) });
    await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ sck: REF }) });
    await tratarHotmart(m.deps, { hottok: SECRET, body: compra({ sck: REF, evento: "PURCHASE_COMPLETE", status: "COMPLETE" }) });
    const v = m.db.analytics_events.filter((e) => e.event_name === "hotmart_venda");
    expect(v).toHaveLength(1);
    expect(v[0].event_data).toMatchObject({ tx: "HP17715690036014", braco_vida: "atual", valor_cents: 9790, pagina: "vida" });
    const m2 = montar();
    await tratarHotmart(m2.deps, { hottok: SECRET, body: compra() });
    expect(m2.db.analytics_events.find((e) => e.event_name === "hotmart_venda")!.event_data).toMatchObject({ braco_vida: null });
  });
  it("/vendas: por braço — visitas, foram pra Hotmart, vendas e R$ por visita (robô e /organizar fora; evento antigo sem braço = v3)", () => {
    const ev = [
      { event_name: "landing_html", sid: "a1", pagina: "vida", braco: "v3" }, { event_name: "landing_hotmart_redirect", sid: "a1", pagina: "vida", braco: "v3" },
      { event_name: "landing_html", sid: "a2", pagina: "vida", braco: "v3" },
      { event_name: "landing_html", sid: "a3", pagina: "vida" },
      { event_name: "landing_html", sid: "b1", pagina: "vida", braco: "atual" }, { event_name: "landing_hotmart_redirect", sid: "b1", pagina: "vida", braco: "atual" },
      { event_name: "landing_html", sid: "r", pagina: "vida", braco: "atual", termo: "x_Right_Column" },
      { event_name: "landing_html", sid: "o1" },
    ];
    const r = vidaPorBraco(ev, [{ braco: "v3", valor_cents: "9790" }, { braco: "atual", valor_cents: 9790 }, { braco: "atual", valor_cents: 9790 }, { braco: null, valor_cents: 9790 }]);
    expect(r.v3).toEqual({ visitas: 3, foiHotmart: 1, vendas: 1, receita: 97.9, porVisita: 32.63 });
    expect(r.atual).toEqual({ visitas: 1, foiHotmart: 1, vendas: 2, receita: 195.8, porVisita: 195.8 });
    expect(r.sem_braco).toMatchObject({ visitas: 0, vendas: 1, porVisita: null });
  });
});

/* ───────── revisão do A/B (05/11) ───────── */
describe("revisão A/B: /vendas só conta hotmart_venda com transação ativa; hotmart_venda que falha tenta de novo", () => {
  it("vidaPorBraco com txValidas: forjada (tx que não existe), reembolsada e sem tx ficam fora", () => {
    const ev = [{ event_name: "landing_html", sid: "b1", pagina: "vida", braco: "atual" }];
    const vendas = [{ tx: "HP_ok", braco: "atual", valor_cents: 9790 }, { tx: "HP_forjada", braco: "atual", valor_cents: 9790 }, { tx: "HP_reemb", braco: "atual", valor_cents: 9790 }, { braco: "atual", valor_cents: 9790 }];
    expect(vidaPorBraco(ev, vendas, new Set(["HP_ok"])).atual).toMatchObject({ vendas: 1, receita: 97.9 });
    expect(vidaPorBraco(ev, vendas).atual.vendas).toBe(4); // sem o filtro, como antes
    const fn = readFileSync(resolve(__dirname, "../../supabase/functions/vendas-painel/index.ts"), "utf8");
    expect(fn).toContain('s.payment_method === "hotmart" && s.status === "active"');
    expect(fn).toContain("txHotmartAtivas) };");
  });
  it("a migração 20261105120000 é a mesma da 20261104120000 (histórico)", () => {
    const m = (f: string) => readFileSync(resolve(__dirname, "../../supabase/migrations", f), "utf8");
    expect(m("20261105120000_hotmart_venda_servidor.sql")).toBe(m("20261104120000_hotmart_pedido_servidor.sql"));
    expect(m("20261105120000_hotmart_venda_servidor.sql")).toContain("'hotmart_venda'");
  });
  it("erro ao gravar hotmart_venda: loga mascarado e solta a reserva; o crédito sai igual; o reenvio grava", async () => {
    const m = montar();
    const from0 = m.admin.from as (t: string) => Record<string, unknown>;
    let falhar = true;
    const deps = { ...m.deps, admin: { ...m.deps.admin, from: (t: string) => {
      const q = from0(t);
      if (t !== "analytics_events") return q;
      const ins = q.insert as (d: Linha) => unknown;
      return { ...q, insert: (d: Linha) => (falhar && d.event_name === "hotmart_venda" ? Promise.resolve({ error: { message: "falhou pra maria@exemplo.com" } }) : ins(d)) };
    } } } as DepsHotmart;
    const r1 = await tratarHotmart(deps, { hottok: SECRET, body: compra() });
    expect(r1).toMatchObject({ status: 200, corpo: { novo: true } });
    expect(m.db.subscriptions).toHaveLength(1);
    expect(m.db.webhook_events.has("hotmart-venda:HP17715690036014")).toBe(false);
    const log = m.saida.logs.find((l) => l.includes("hotmart_venda não gravou"))!;
    expect(log).toBeDefined();
    expect(log).not.toContain("maria@exemplo.com");
    falhar = false;
    await tratarHotmart(deps, { hottok: SECRET, body: compra({ evento: "PURCHASE_COMPLETE", status: "COMPLETE" }) });
    expect(m.db.analytics_events.filter((e) => e.event_name === "hotmart_venda")).toHaveLength(1);
    expect(m.db.subscriptions).toHaveLength(1);
    expect(m.saida.capi).toHaveLength(1);
  });
});
