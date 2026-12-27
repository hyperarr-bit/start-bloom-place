/**
 * COMPRA DO SITE COM O E-MAIL DIGITADO ERRADO (27/12): a pessoa entra no app com o e-mail certo e o servidor acha a compra dela.
 * Regra e motivos em supabase/functions/_shared/compra-parecida.ts. Nomes e e-mails daqui são inventados.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { acharCompraParecida, distancia, emailParecido, emailProvado, liberarCompraParecida } from "../../supabase/functions/_shared/compra-parecida";
import { vendaPix } from "../../supabase/functions/_shared/aviso-venda";

const AGORA = Date.parse("2026-12-27T15:00:00Z");
const EU = "11111111-1111-4111-8111-111111111111";
const ERRADA = "22222222-2222-4222-8222-222222222222";
const OUTRA = "33333333-3333-4333-8333-333333333333";
type Row = Record<string, unknown>;

/** banco de mentira: só o que a regra usa, com a chave primária de webhook_events de verdade */
function banco(op?: { falhaAoGravar?: boolean; falhaAoLer?: boolean; falhaAoReler?: boolean; semPorta?: boolean; cheio?: boolean; demora?: number; aoGravar?: (db: Record<string, Row[]>) => void }) {
  const db: Record<string, Row[]> = { subscriptions: [], webhook_events: [], analytics_events: [], porta_handoff: [] };
  const users: Array<{ id: string; created_at?: string | null; last_sign_in_at?: string | null }> = [];
  const consultas: string[] = [];
  let gravou = false;
  const from = (tabela: string) => {
    const filtros: Array<(r: Row) => boolean> = [];
    let acao: "ler" | "gravar" | "mudar" | "apagar" = "ler", dado: Row = {}, um = false, max = Infinity, porPadrao = false;
    const exec = async () => {
      if (op?.demora) await new Promise((ok) => setTimeout(ok, op.demora));
      consultas.push(`${acao} ${tabela}`);
      if (acao === "gravar") {
        if (tabela === "webhook_events" && db[tabela].some((r) => r.id === dado.id)) return { data: null, error: { code: "23505" } };
        if (tabela === "subscriptions" && op?.falhaAoGravar) return { data: null, error: { message: "banco fora" } };
        db[tabela].push({ id: `linha-${db[tabela].length + 1}`, created_at: new Date(AGORA).toISOString(), ...(tabela === "webhook_events" ? { processed_at: new Date(AGORA).toISOString() } : {}), ...dado });
        if (tabela === "subscriptions") { gravou = true; op?.aoGravar?.(db); }
        return { data: null, error: null };
      }
      if (acao === "ler" && ((porPadrao && op?.falhaAoLer) || (gravou && op?.falhaAoReler))) return { data: null, error: { message: "banco fora" } };
      if (tabela === "porta_handoff" && op?.semPorta) return { data: null, error: { message: "banco fora" } };
      const achadas = db[tabela].filter((r) => filtros.every((f) => f(r)));
      if (acao === "mudar") { achadas.forEach((r) => Object.assign(r, dado)); return { data: achadas.map((r) => ({ ...r })), error: null }; }
      if (acao === "ler" && porPadrao && op?.cheio) return { data: Array.from({ length: 1000 }, () => ({ ...achadas[0] })), error: null };
      if (acao === "apagar") { db[tabela] = db[tabela].filter((r) => !achadas.includes(r)); return { data: null, error: null }; }
      const l = achadas.slice(0, max).map((r) => ({ ...r }));
      return { data: um ? l[0] ?? null : l, error: null };
    };
    const q = {
      select: () => q,
      insert: (d: Row) => { acao = "gravar"; dado = d; return q; },
      update: (d: Row) => { acao = "mudar"; dado = d; return q; },
      delete: () => { acao = "apagar"; return q; },
      eq: (k: string, v: unknown) => { filtros.push((r) => r[k] === v); return q; },
      like: (k: string, v: string) => { filtros.push((r) => String(r[k] ?? "").startsWith(v.replace(/%$/, ""))); return q; },
      gte: (k: string, v: string) => { filtros.push((r) => String(r[k]) >= v); return q; },
      // o padrão que a regra monta quer dizer a mesma coisa no Postgres e no JavaScript
      filter: (k: string, op2: string, v: string) => { expect(op2).toBe("imatch"); porPadrao = true; filtros.push((r) => new RegExp(v, "i").test(String(r[k] ?? ""))); return q; },
      limit: (n: number) => { max = n; return q; },
      maybeSingle: () => { um = true; return q; },
      then: (ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) => exec().then(ok, erro),
    };
    return q;
  };
  const admin = { from, auth: { admin: { getUserById: async (id: string) => ({ data: { user: users.find((u) => u.id === id) ?? null }, error: null }) } } };
  return { db, users, admin, consultas };
}
const compra = (extra: Row): Row => ({
  id: "s1", user_id: ERRADA, customer_email: "marianasouz@gmail.com", status: "active", payment_method: "stripe", plan: "lifetime", billing_period: "lifetime",
  abacatepay_billing_id: "pi_teste_1", amount_cents: 2790, created_at: "2026-12-27T13:27:00.000Z", current_period_start: "2026-12-27T13:27:00.000Z", current_period_end: "2126-12-27T13:27:00.000Z", ...extra,
});
const google = (email: string) => [{ provider: "google", identity_data: { email } }];
const eu = (email: string, extra: Row = {}) => ({ id: EU, email, email_confirmed_at: "2026-12-27T13:35:00Z", identities: google(email), ...extra });
const token = (...metodos: string[]) => `x.${Buffer.from(JSON.stringify({ nome: "José", amr: metodos.map((method) => ({ method, timestamp: 1 })) })).toString("base64url")}.x`;
const cenario = (...compras: Row[]) => { const b = banco(); b.db.subscriptions.push(...(compras.length ? compras : [compra({})])); b.users.push({ id: ERRADA, last_sign_in_at: null }, { id: OUTRA, last_sign_in_at: null }); return b; };
const minhas = (b: ReturnType<typeof banco>) => b.db.subscriptions.filter((s) => s.user_id === EU);
const LIGADO = { ligado: true, agora: AGORA, esperaMs: 1 };

describe("emailParecido", () => {
  it.each([
    ["marianasouza@gmail.com", "marianasouz@gmail.com", "letra"],          // faltou uma letra
    ["marianasouzarv@gmail.com", "marianasouza@gmail.com", "letra"],       // faltaram duas no fim (o caso de 27/12)
    ["marianasouza@gmail.com", "marianasuoza@gmail.com", "letra"],         // duas trocadas de lugar
    ["mariana.souza@gmail.com", "marianasouza@gmail.com", "mesma_caixa"],  // o Gmail ignora os pontos
    ["mariana.souza+core@gmail.com", "marianasouza@gmail.com", "mesma_caixa"],
    ["marianasouza@gmail.com", "marianasouza@gmail.com.br", "mesma_caixa"],
    ["marianasouza@gmail.com", "marianasouza@gmail.comg", "dominio"],
    ["marianasouza@gmail.com", "marianasouza@gmaik.com", "dominio"],
    ["mari.souza@clinicaflor.com.br", "mari.souza@clinicaflro.com.br", "dominio"],
    ["marianasouza@gmail.com", "marianasouza@hotmail.com", "outro_provedor"],
    ["anapaula12@gmail.com", "anapaula13@gmail.com", "numero"],
    ["  MarianaSouza@Gmail.com ", "marianasouz@gmail.com", "letra"],
  ])("%s × %s = %s", (a, b, tipo) => { expect(emailParecido(a, b)).toBe(tipo); expect(emailParecido(b, a)).toBe(tipo); });

  it.each([
    ["marianasouza@gmail.com", "marianasantos@gmail.com"],     // outro sobrenome
    ["mariana@gmail.com", "marina22@gmail.com"],               // duas letras em nome curto
    ["mari@gmail.com", "mary@gmail.com"],                      // nome curto demais
    ["mariana.souza@uol.com.br", "marianasouza@uol.com.br".replace("souza", "costa")],
    ["gerencia@lojaum.com.br", "gerencia@casadois.com.br"],    // nome de empresa
    ["gerencia@loja1.com.br", "gerencia@loja2.com.br"],        // nem com o domínio quase igual
    ["marianasouza@empresaum.com.br", "marianasouza@gmail.com"],
    ["mariana@gmail.com", "mariana@hotmail.com"],              // nome comum em outro provedor
    ["semarroba", "marianasouza@gmail.com"], ["@gmail.com", "marianasouza@gmail.com"], ["marianasouza@", "marianasouza@gmail.com"],
  ])("%s × %s = nada", (a, b) => { expect(emailParecido(a, b)).toBeNull(); expect(emailParecido(b, a)).toBeNull(); });

  it("distância: conta letra a mais, a menos, trocada e invertida; acima de 2 devolve 3", () => {
    expect([distancia("ana", "ana"), distancia("ana", "anna"), distancia("ana", "naa"), distancia("casa", "caso"), distancia("casa", "cosmo"), distancia("abcdef", "ghijkl")]).toEqual([0, 1, 1, 1, 3, 3]);
  });
});

describe("emailProvado", () => {
  const conta = (extra: Row) => ({ id: EU, email: "Mariana@gmail.com", ...extra });
  it("Google, Apple e código provam; senha, e-mail diferente do Google e token estranho não", () => {
    expect(emailProvado(conta({ identities: google("mariana@gmail.com") }))).toBe(true);
    expect(emailProvado(conta({ identities: [{ provider: "apple", identity_data: { email: "mariana@gmail.com" } }] }))).toBe(true);
    expect(emailProvado(conta({ identities: [{ provider: "email", identity_data: { email: "mariana@gmail.com" } }] }), token("otp"))).toBe(true);
    expect(emailProvado(conta({ identities: [{ provider: "email", identity_data: { email: "mariana@gmail.com" } }] }), token("password"))).toBe(false);
    expect(emailProvado(conta({ identities: google("outra@gmail.com") }))).toBe(false);
    for (const ruim of ["", "x", "a.b.c", `x.${Buffer.from("null").toString("base64url")}.x`, token()]) expect(emailProvado(conta({}), ruim)).toBe(false);
    expect(emailProvado({ id: EU, email: null, identities: google("mariana@gmail.com") }, token("otp"))).toBe(false);
  });
});

describe("liberarCompraParecida", () => {
  it("a conta certa ganha o acesso; a compra fica onde estava", async () => {
    const b = cenario();
    expect(await liberarCompraParecida(b.admin, eu("marianasouza@gmail.com"), LIGADO)).toBe(true);
    expect(b.db.subscriptions).toHaveLength(2);
    expect(b.db.subscriptions[0]).toEqual(compra({}));
    expect(minhas(b)[0]).toMatchObject({ status: "active", plan: "lifetime", billing_period: "lifetime", payment_method: "stripe", customer_email: "marianasouza@gmail.com", current_period_end: "2126-12-27T13:27:00.000Z" });
    expect(b.db.analytics_events).toEqual([expect.objectContaining({ user_id: EU, event_name: "compra_parecida_liberou", event_data: { tipo: "letra", de: ERRADA } })]);
  });

  it("a linha nova não conta como venda e cai junto no estorno (mesmo pagamento)", async () => {
    const b = cenario();
    await liberarCompraParecida(b.admin, eu("marianasouza@gmail.com"), LIGADO);
    expect(vendaPix(b.db.subscriptions[0] as never)).not.toBeNull();
    expect(vendaPix(minhas(b)[0] as never)).toBeNull();
    // o corte do estorno no stripe-webhook é por estes dois campos
    expect(b.db.subscriptions.filter((s) => s.abacatepay_billing_id === "pi_teste_1" && s.payment_method === "stripe")).toHaveLength(2);
    expect(readFileSync(resolve(__dirname, "../../supabase/functions/_shared/stripe.ts"), "utf8")).toContain('.update({ status: "canceled" }).eq("abacatepay_billing_id", alvo).eq("payment_method", GATEWAY_STRIPE)');
  });

  it("o app pergunta duas vezes ao mesmo tempo: uma linha só, e as duas mandam reler", async () => {
    const b = cenario();
    const r = await Promise.all([1, 2, 3].map(() => liberarCompraParecida(b.admin, eu("marianasouza@gmail.com"), { ...LIGADO, esperaMs: 20 })));
    expect(r).toEqual([true, true, true]);
    expect(minhas(b)).toHaveLength(1);
    expect(await acharCompraParecida(b.admin, eu("marianasouza@gmail.com"), AGORA)).toBe("jaLiberou");
  });

  it("uma compra libera UMA conta a mais: a segunda conta parecida não ganha nada", async () => {
    const b = cenario();
    await liberarCompraParecida(b.admin, eu("marianasouza@gmail.com"), LIGADO);
    // parecida só com o e-mail da compra (e não com o de quem já ganhou): quem segura é a trava
    const segunda = { ...eu("rianasouz@gmail.com"), id: OUTRA };
    expect(await acharCompraParecida(b.admin, segunda, AGORA)).toMatchObject({ tipo: "letra" });
    // 1 minuto depois a trava já é "velha": continua sendo da outra conta
    for (const agora of [AGORA, AGORA + 60_000]) expect(await liberarCompraParecida(b.admin, segunda, { ...LIGADO, agora })).toBe(false);
    expect(b.db.subscriptions).toHaveLength(2);
  });

  it("a chamada anterior morreu depois da trava e antes da linha: a próxima grava", async () => {
    const b = cenario();
    b.db.webhook_events.push({ id: "compra-parecida:pi_teste_1", source: "compra-parecida", event: EU, processed_at: new Date(AGORA - 60_000).toISOString() });
    expect(await liberarCompraParecida(b.admin, eu("marianasouza@gmail.com"), LIGADO)).toBe(true);
    expect(minhas(b)).toHaveLength(1);
  });

  it("duas chamadas acham a mesma trava velha ao mesmo tempo: só uma grava", async () => {
    const b = banco({ demora: 5 }); // com demora, as duas leem a trava antes de qualquer uma gravar
    b.db.subscriptions.push(compra({})); b.users.push({ id: ERRADA, last_sign_in_at: null });
    b.db.webhook_events.push({ id: "compra-parecida:pi_teste_1", source: "compra-parecida", event: EU, processed_at: new Date(AGORA - 60_000).toISOString() });
    const r = await Promise.all([1, 2].map(() => liberarCompraParecida(b.admin, eu("marianasouza@gmail.com"), LIGADO)));
    expect(r.filter(Boolean)).toHaveLength(1);
    expect(minhas(b)).toHaveLength(1);
  });

  it("a outra chamada desta conta ainda está gravando (trava nova, sem a linha): não grava uma segunda", async () => {
    const b = cenario();
    b.db.webhook_events.push({ id: "compra-parecida:pi_teste_1", source: "compra-parecida", event: EU, processed_at: new Date(AGORA - 2_000).toISOString() });
    expect(await liberarCompraParecida(b.admin, eu("marianasouza@gmail.com"), LIGADO)).toBe(false);
    expect(minhas(b)).toHaveLength(0);
  });

  it("estornaram a compra bem na hora de gravar: a linha nova não fica valendo", async () => {
    const b = banco({ aoGravar: (db) => { db.subscriptions[0].status = "canceled"; } });
    b.db.subscriptions.push(compra({})); b.users.push({ id: ERRADA, last_sign_in_at: null });
    expect(await liberarCompraParecida(b.admin, eu("marianasouza@gmail.com"), LIGADO)).toBe(false);
    expect(b.db.subscriptions.filter((s) => s.status === "active")).toHaveLength(0);
    expect(b.db.analytics_events).toHaveLength(0);
  });

  it("não deu pra reler a compra depois de gravar: o acesso fica (o estorno corta as duas linhas de qualquer jeito)", async () => {
    const b = banco({ falhaAoReler: true });
    b.db.subscriptions.push(compra({})); b.users.push({ id: ERRADA, last_sign_in_at: null });
    expect(await liberarCompraParecida(b.admin, eu("marianasouza@gmail.com"), LIGADO)).toBe(true);
    expect(minhas(b)).toEqual([expect.objectContaining({ status: "active" })]);
  });

  it("a busca falhou ou veio cheia: não decide com metade", async () => {
    for (const op of [{ falhaAoLer: true }, { cheio: true }]) {
      const b = banco(op);
      b.db.subscriptions.push(compra({})); b.users.push({ id: ERRADA, last_sign_in_at: null });
      expect([op, await liberarCompraParecida(b.admin, eu("marianasouza@gmail.com"), LIGADO)]).toEqual([op, false]);
      expect(b.db.webhook_events).toHaveLength(0);
    }
  });

  it("a sessão que o próprio site abriu pra cobrar, antes de pagar, não é alguém usando: libera", async () => {
    const b = cenario();
    Object.assign(b.users[0], { created_at: "2026-12-27T13:22:00Z", last_sign_in_at: "2026-12-27T13:22:00Z" });
    expect(await liberarCompraParecida(b.admin, eu("marianasouza@gmail.com"), LIGADO)).toBe(true);
  });

  it("não gravou a linha: solta a trava pra tentar de novo", async () => {
    const b = banco({ falhaAoGravar: true });
    b.db.subscriptions.push(compra({})); b.users.push({ id: ERRADA, last_sign_in_at: null });
    expect(await liberarCompraParecida(b.admin, eu("marianasouza@gmail.com"), LIGADO)).toBe(false);
    expect(b.db.webhook_events).toHaveLength(0);
  });

  it.each([
    ["quem comprou entrou 4 min depois de pagar e segue usando (a data do login não muda mais)", () => { const b = cenario(); Object.assign(b.users[0], { created_at: "2026-12-27T13:26:58Z", last_sign_in_at: "2026-12-27T13:31:00Z" }); return b; }],
    ["alguém já entrou na conta da compra", () => { const b = cenario(); Object.assign(b.users[0], { created_at: "2026-12-27T13:26:58Z", last_sign_in_at: "2026-12-27T14:00:00Z" }); return b; }],
    ["a conta da compra já era usada antes dela", () => { const b = cenario(); Object.assign(b.users[0], { created_at: "2026-10-01T10:00:00Z", last_sign_in_at: "2026-12-27T13:20:00Z" }); return b; }],
    ["duas compras parecidas de contas diferentes", () => cenario(compra({}), compra({ id: "s2", user_id: OUTRA, customer_email: "marianasouzaa@gmail.com", abacatepay_billing_id: "pi_teste_2" }))],
    ["compra devolvida", () => cenario(compra({ status: "canceled" }))],
    ["compra de mais de 30 dias", () => cenario(compra({ created_at: "2026-11-20T12:00:00.000Z" }))],
    ["compra da loja", () => cenario(compra({ payment_method: "play_store" }))],
    ["mensal do site", () => cenario(compra({ plan: "monthly", billing_period: "monthly", abacatepay_billing_id: "sub_1" }))],
    ["compra sem conta no login", () => { const b = cenario(); b.users.length = 0; return b; }],
  ])("não libera: %s", async (_nome, montar) => {
    const b = montar();
    expect(await liberarCompraParecida(b.admin, eu("marianasouza@gmail.com"), LIGADO)).toBe(false);
    expect(minhas(b)).toHaveLength(0);
    expect(b.db.webhook_events).toHaveLength(0);
  });

  it("só o número muda: vale na compra de até 2 dias, depois não", async () => {
    const nova = cenario(compra({ customer_email: "anapaula13@gmail.com" }));
    expect(await liberarCompraParecida(nova.admin, eu("anapaula12@gmail.com"), LIGADO)).toBe(true);
    const velha = cenario(compra({ customer_email: "anapaula13@gmail.com", created_at: "2026-12-24T12:00:00.000Z" }));
    expect(await liberarCompraParecida(velha.admin, eu("anapaula12@gmail.com"), LIGADO)).toBe(false);
  });

  it("acha com o erro no começo, no fim, com ponto e com sublinhado no nome", async () => {
    for (const [certo, digitado] of [["marianasouza@gmail.com", "amrianasouza@gmail.com"], ["marianasouza@gmail.com", "marianasouaz@gmail.com"], ["m.arianasouza@gmail.com", "marianasouza@gmail.com"], ["mari_ana_souza@hotmail.com", "mari_ana_souz@hotmail.com"], ["marianasouza@gmail.com", "marianasouza@gmail.comg"],
      ["mariana.souza@gmail.com", "mariana.souz@gmail.com"], ["marianasouza@gmail.com", "mari.anasouz@gmail.com"], ["ma.souza@gmail.com", "ma.souz@gmail.com"], ["marianasouza@gmail.com", "mraiana.souza+core@gmail.com"],
      ["mari-ana*souza@hotmail.com", "mari-ana*souz@hotmail.com"], ["m*arianasouza@hotmail.com", "m*arianasouz@hotmail.com"]]) {
      const b = cenario(compra({ customer_email: digitado }));
      expect([digitado, await liberarCompraParecida(b.admin, eu(certo), LIGADO)]).toEqual([digitado, true]);
    }
  });

  it("nem consulta: chave desligada, conta de senha, e-mail não confirmado, sem e-mail, e-mail escondido da Apple", async () => {
    const b = cenario();
    expect(await liberarCompraParecida(b.admin, eu("marianasouza@gmail.com"), { ...LIGADO, ligado: false })).toBe(false);
    expect(await liberarCompraParecida(b.admin, eu("marianasouza@gmail.com", { email_confirmed_at: null }), LIGADO)).toBe(false);
    expect(await liberarCompraParecida(b.admin, { id: EU }, LIGADO)).toBe(false);
    expect(await liberarCompraParecida(b.admin, eu("marianasouza@gmail.com", { identities: [{ provider: "email", identity_data: { email: "marianasouza@gmail.com" } }] }), { ...LIGADO, token: token("password") })).toBe(false);
    expect(await liberarCompraParecida(b.admin, eu("abcd1234ef@privaterelay.appleid.com"), LIGADO)).toBe(false);
    expect(b.consultas).toEqual([]);
    expect(await liberarCompraParecida(b.admin, eu("marianasouza@gmail.com", { identities: [] }), { ...LIGADO, token: token("otp") })).toBe(true);
  });

  it("sessão de código que veio do botão \"Abrir o CORE\" não prova o e-mail; a do código recebido e a do Google sim", async () => {
    const link = { codigo_hash: "x", user_id: EU, usado_por: "app:link" }, porCodigo = { ...LIGADO, token: token("otp") }, soSenha = { identities: [] };
    for (const [conta, linhas, deu] of [[eu("marianasouza@gmail.com", soSenha), [link], false], [eu("marianasouza@gmail.com", soSenha), [{ ...link, usado_por: "substituido" }, { ...link, user_id: OUTRA }], true], [eu("marianasouza@gmail.com"), [link], true]] as const) {
      const b = cenario();
      b.db.porta_handoff.push(...linhas);
      expect(await liberarCompraParecida(b.admin, conta, porCodigo)).toBe(deu);
      expect(minhas(b)).toHaveLength(deu ? 1 : 0);
      expect(b.db.webhook_events).toHaveLength(deu ? 1 : 0);
    }
  });

  it("não deu pra saber se a sessão de código veio do botão do site: não libera e não prende a compra", async () => {
    const b = banco({ semPorta: true });
    b.db.subscriptions.push(compra({})); b.users.push({ id: ERRADA, last_sign_in_at: null });
    expect(await liberarCompraParecida(b.admin, eu("marianasouza@gmail.com", { identities: [] }), { ...LIGADO, token: token("otp") })).toBe(false);
    expect(minhas(b)).toHaveLength(0);
    expect(b.db.webhook_events).toHaveLength(0);
  });

  it("banco lento ou quebrado: devolve false no prazo e não lança", async () => {
    const lento = banco({ demora: 200 });
    lento.db.subscriptions.push(compra({}));
    const t0 = Date.now();
    expect(await liberarCompraParecida(lento.admin, eu("marianasouza@gmail.com"), { ...LIGADO, prazoMs: 30 })).toBe(false);
    expect(Date.now() - t0).toBeLessThan(150);
    const quebrado = { from: () => { throw new Error("fora"); }, auth: { admin: {} } };
    expect(await liberarCompraParecida(quebrado, eu("marianasouza@gmail.com"), LIGADO)).toBe(false);
  });
});

describe("check-subscription", () => {
  const fonte = readFileSync(resolve(__dirname, "../../supabase/functions/check-subscription/index.ts"), "utf8");
  it("só procura depois de saber que a conta não tem acesso, e quem decide é a releitura da assinatura", () => {
    const [ativo, procura, relê, sem] = ["Active subscription found", "await liberarCompraParecida(", "if (creditouAgora || achouParecida)", "No active subscription"].map((t) => fonte.indexOf(t));
    expect(ativo).toBeGreaterThan(0);
    expect([ativo, procura, relê, sem]).toEqual([...[ativo, procura, relê, sem]].sort((a, b) => a - b));
    expect(fonte).toContain('liberarCompraParecida(supabaseClient, user, { token, ligado: (Deno.env.get("COMPRA_PARECIDA") ?? "on") !== "off" })');
  });
});
