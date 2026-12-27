/**
 * PAINEL /vendas (29/10) — as contas puras do Turmas · Campanhas · Web · Vendas (testadas em src/test/vendas-painel.test.ts).
 *
 * Cópia da régua dos scripts de métricas do dono (~/core/ferramentas-sessao/metricas: coleta.mjs, dia.mjs,
 * raio-x/base-turmas.mjs, CONTEXTO do raio-x 27/10), sem métrica nova:
 *   · TURMA = testes anuais do iPhone (linha da loja com tx subAap…/otpA… e billing "annual") criados no dia D em BRT;
 *     a cobrança cai em D+3. Desfecho pelo RevenueCat (desfecho() do coleta.mjs: receita > 0 = pagou).
 *   · ROI da turma = líquido de quem pagou (Apple BR: 97,90→80,30 · 69,90→57,34 · 24,90→20,42; resto ×0,82; Play ×0,85)
 *     ÷ gasto das campanhas de APP do dia D nas 2 contas. O mensal do iPhone criado no dia D entra na turma (retro-turmas.mjs).
 *   · TESTES da Meta ficam em `conversions` (start_trial_total), NÃO em `actions`.
 *   · WEB = vendas Pix do banco (amount_cents, e-mails de teste fora) ÷ gasto das campanhas de SITE.
 *   · Landing /organizar: sessões = landing_session_id distintos; robô de revisão = utm_term com "Right_Column".
 * Nada de e-mail/id de usuário na saída.
 */
import { diaBRT, ehEmailTeste, lojaDoTx, somaDias, vendaLoja, vendaPix, type LinhaSub, type Origem } from "./aviso-venda.ts";

/* ------------------------------------------------------------------ dinheiro */

const LIQUIDO_APPLE: Record<number, number> = { 9790: 8030, 6990: 5734, 2490: 2042 };
export function liquidoCents(cents: number, loja: "apple" | "play"): number {
  if (loja === "play") return Math.round(cents * 0.85);
  return LIQUIDO_APPLE[cents] ?? Math.round(cents * 0.82);
}

export type Cor = "verde" | "amarelo" | "vermelho" | "neutro";
export const corRetorno = (r: number | null | undefined): Cor =>
  r === null || r === undefined || !Number.isFinite(r) ? "neutro" : r >= 2 ? "verde" : r >= 1 ? "amarelo" : "vermelho";

const div = (a: number, b: number): number | null => (b > 0 ? a / b : null);
const r2 = (x: number | null): number | null => (x === null ? null : Math.round(x * 100) / 100);

/* ------------------------------------------------------------------ turmas */

/** 18/11: `cobradoEm` = início do período atual no RevenueCat (ms). No anual (sem renovação ainda) é o MOMENTO DA COBRANÇA:
 *  teste convertido = início + 3 dias; compra direta (paywall duro, desde ~12/11) = a própria compra. `ambiente` sandbox nunca é venda. */
export type EstadoRC = { status: string | null; renova: string | null; gross: number; cobradoEm?: number | null; ambiente?: string | null };

/** desfecho() do coleta.mjs, igual. */
export function desfecho(rc: EstadoRC | null | undefined): string {
  if (!rc) return "?";
  if (rc.ambiente === "sandbox") return "sandbox";
  if (rc.gross > 0) return "pagou";
  if (rc.status === "trialing") return rc.renova === "will_not_renew" ? "teste_ja_cancelou" : "teste_vai_renovar";
  if (rc.status === "in_grace_period") return "recusada_carencia";
  if (rc.status === "in_billing_retry") return "recusada_retry";
  if (rc.status === "expired") return "expirou";
  if (rc.status === "active") return "ativo_sem_receita";
  return rc.status ?? "?";
}

export type LinhaLoja = { uid: string; tx: string; loja: "apple" | "play"; tipo: string; billing: string; cents: number; criada: number; dia: string };

/** assinaturas() do coleta.mjs: só linhas da loja, e-mails internos/teste fora. */
export function normalizarLoja(linhas: LinhaSub[], uidsInternos: Set<string> = new Set()): LinhaLoja[] {
  const out: LinhaLoja[] = [];
  for (const r of linhas) {
    if (r.payment_method !== "play_store") continue;
    if (ehEmailTeste(r.customer_email) || (r.user_id && uidsInternos.has(r.user_id))) continue;
    const tx = r.revenuecat_subscription_id ?? "";
    const loja = lojaDoTx(tx);
    const billing = r.billing_period ?? "";
    const criada = Date.parse(r.created_at ?? "");
    out.push({ uid: r.user_id ?? "", tx, loja, tipo: billing === "annual" && loja === "apple" ? "teste_anual" : billing, billing, cents: Number(r.amount_cents ?? 0), criada, dia: diaBRT(criada) });
  }
  return out;
}

export type Turma = {
  dia: string;
  situacao: "fecha_hoje" | "aberta";
  fechaEm: string;
  testes: number;
  pagaram: number;
  pctPagaram: number | null;
  recusas: number;
  cancelaram: number;
  emTeste: number;
  outros: number;
  mensais: number;
  gasto: number;
  custoPorTeste: number | null;
  liquido: number;
  retorno: number | null;
  cor: Cor;
};

/** A turma que fecha hoje (D = hoje−3) e as abertas (D−2, D−1, hoje). */
export function montarTurmas(linhas: LinhaLoja[], rc: Map<string, EstadoRC>, gastoAppPorDia: Record<string, number>, hoje: string): Turma[] {
  const out: Turma[] = [];
  for (let k = 3; k >= 0; k--) {
    const dia = somaDias(hoje, -k);
    const doDia = linhas.filter((l) => l.dia === dia && l.loja === "apple");
    const testes = doDia.filter((l) => l.tipo === "teste_anual");
    let pagaram = 0, recusas = 0, cancelaram = 0, emTeste = 0, outros = 0, liq = 0;
    for (const t of testes) {
      const d = desfecho(rc.get(t.tx));
      if (d === "pagou") { pagaram++; liq += liquidoCents(t.cents, "apple"); }
      else if (d === "recusada_carencia" || d === "recusada_retry") recusas++;
      else if (d === "teste_ja_cancelou" || d === "expirou") cancelaram++;
      else if (d === "teste_vai_renovar") emTeste++;
      else outros++;
    }
    const mensaisPagos = doDia.filter((l) => l.billing === "monthly" && desfecho(rc.get(l.tx)) === "pagou");
    for (const m of mensaisPagos) liq += liquidoCents(m.cents, "apple");
    const gasto = Math.round((gastoAppPorDia[dia] ?? 0) * 100) / 100;
    const liquido = liq / 100;
    const retorno = div(liquido, gasto);
    out.push({
      dia,
      situacao: k === 3 ? "fecha_hoje" : "aberta",
      fechaEm: somaDias(dia, 3),
      testes: testes.length,
      pagaram,
      pctPagaram: testes.length ? Math.round((pagaram / testes.length) * 1000) / 10 : null,
      recusas,
      cancelaram,
      emTeste,
      outros,
      mensais: mensaisPagos.length,
      gasto,
      custoPorTeste: r2(div(gasto, testes.length)),
      liquido: Math.round(liquido * 100) / 100,
      retorno: r2(retorno),
      // turma aberta ainda não cobrou (a cobrança cai em D+3): o retorno é parcial e não ganha cor de veredito
      cor: k === 3 ? corRetorno(retorno) : "neutro",
    });
  }
  return out;
}

/**
 * 18/11 (dono: "ver o lucro de cada dia sem isso de turma"): o iPhone do dia pelo CAIXA — o que a Apple cobrou NAQUELE dia
 * (anual: dia de `cobradoEm`, serve pro teste convertido e pra compra direta do paywall duro; mensal: o dia da 1ª compra),
 * com o anúncio de app do MESMO dia. Renovação fica fora (só dinheiro novo). "fecha_hoje" = hoje, ainda caindo.
 */
export function iphoneDoDia(itensDoDia: ItemVenda[], linhas: LinhaLoja[], gastoAppPorDia: Record<string, number>, dia: string, hoje: string) {
  // 01/12: com o diário do RevenueCat (padrão) os itens da Apple são as cobranças do dia pelo valor pago, sem reembolsadas.
  // 18/11 (2ª versão): o caixa vem dos AVISOS de cobrança da Apple do dia (Purchase + "renovação"), 1 por tx, e não do início
  // do período no RevenueCat: a cobrança recuperada (cartão recusado que a Apple cobrou dias depois) mantém o período antigo
  // e caía no dia errado. Inclui a renovação mensal (é dinheiro que entrou no dia).
  let pagaram = 0, liq = 0;
  for (const i of itensDoDia) {
    if (i.origem !== "apple") continue;
    pagaram++;
    liq += liquidoCents(i.valor_cents, "apple");
  }
  return {
    dia,
    testes: linhas.filter((l) => l.loja === "apple" && l.dia === dia && l.tipo === "teste_anual").length,
    pagaram,
    situacao: dia === hoje ? "fecha_hoje" : "fechada",
    liquido: Math.round(liq) / 100,
    gasto: Math.round((gastoAppPorDia[dia] ?? 0) * 100) / 100,
  };
}

/* ------------------------------------------------------------------ campanhas */

export type Acao = { action_type: string; value: string | number };
export type InsightMeta = {
  campaign_id: string;
  campaign_name: string;
  objective?: string;
  spend?: string | number;
  impressions?: string | number;
  inline_link_clicks?: string | number;
  inline_link_click_ctr?: string | number;
  actions?: Acao[];
  conversions?: Acao[];
  action_values?: Acao[];
  date_start?: string;
};

const pega = (arr: Acao[] | undefined, ...tipos: string[]): number => {
  for (const t of tipos) { const a = (arr ?? []).find((x) => x.action_type === t); if (a) return Number(a.value); }
  return 0;
};
export const testesMeta = (x: InsightMeta) => pega(x.conversions, "start_trial_total", "start_trial_mobile_app", "app_custom_event.fb_mobile_start_trial");
const comprasPixel = (x: InsightMeta) => pega(x.actions, "offsite_conversion.fb_pixel_purchase", "omni_purchase", "purchase");
const valorComprasPixel = (x: InsightMeta) => pega(x.action_values, "offsite_conversion.fb_pixel_purchase", "omni_purchase", "purchase");

const OBJ_APP = new Set(["APP_INSTALLS", "OUTCOME_APP_PROMOTION", "MOBILE_APP_INSTALLS", "MOBILE_APP_ENGAGEMENT"]);
const OBJ_SITE = new Set(["OUTCOME_SALES", "CONVERSIONS", "OUTCOME_TRAFFIC", "LINK_CLICKS", "OUTCOME_LEADS", "LEAD_GENERATION"]);
/** App × site pelo OBJETIVO da campanha (o raio-x: APP_INSTALLS = app, OUTCOME_SALES = web). `siteExtra` = ids à mão. */
export function tipoCampanha(objective: string | undefined, id?: string, siteExtra: string[] = []): "app" | "site" | "outra" {
  if (id && siteExtra.includes(id)) return "site";
  const o = String(objective ?? "").toUpperCase();
  if (OBJ_APP.has(o)) return "app";
  if (OBJ_SITE.has(o)) return "site";
  return "outra";
}

export type InfoCampanha = { id: string; status?: string; effective_status?: string; daily_budget?: string | number | null; lifetime_budget?: string | number | null; bid_strategy?: string | null };
export type LinhaCampanha = {
  nome: string; conta: string; tipo: "app" | "site" | "outra"; status: string; orcamentoDia: number | null;
  gasto: number; impressoes: number; cliques: number; cpm: number | null; ctr: number | null; cpc: number | null;
  testes: number; custoPorTeste: number | null; compras: number; valorCompras: number; roas: number | null; cor: Cor;
};

export function linhaCampanha(x: InsightMeta | null, info: InfoCampanha & { name?: string; objective?: string }, conta: string, siteExtra: string[] = []): LinhaCampanha {
  const gasto = Number(x?.spend ?? 0);
  const imp = Number(x?.impressions ?? 0);
  const cl = Number(x?.inline_link_clicks ?? 0);
  const tipo = tipoCampanha(x?.objective ?? info.objective, info.id, siteExtra);
  const testes = x ? testesMeta(x) : 0;
  const compras = x ? comprasPixel(x) : 0;
  const valor = x ? valorComprasPixel(x) : 0;
  const roas = tipo === "site" ? div(valor, gasto) : null;
  const orc = info.daily_budget ? Number(info.daily_budget) / 100 : null;
  return {
    nome: x?.campaign_name ?? info.name ?? info.id,
    conta,
    tipo,
    status: info.effective_status ?? info.status ?? "?",
    orcamentoDia: orc,
    gasto: Math.round(gasto * 100) / 100,
    impressoes: imp,
    cliques: cl,
    cpm: r2(div(gasto * 1000, imp)),
    ctr: x?.inline_link_click_ctr !== undefined ? r2(Number(x.inline_link_click_ctr)) : r2(div(cl * 100, imp)),
    cpc: r2(div(gasto, cl)),
    testes,
    custoPorTeste: tipo === "app" ? r2(div(gasto, testes)) : null,
    compras,
    valorCompras: Math.round(valor * 100) / 100,
    roas: r2(roas),
    cor: tipo === "site" ? corRetorno(roas) : "neutro",
  };
}

/** Gasto por dia (date_start) das campanhas de um tipo. */
export function gastoPorDia(insights: InsightMeta[], tipo: "app" | "site", siteExtra: string[] = []): Record<string, number> {
  const out: Record<string, number> = {};
  for (const x of insights) {
    if (tipoCampanha(x.objective, x.campaign_id, siteExtra) !== tipo || !x.date_start) continue;
    out[x.date_start] = (out[x.date_start] ?? 0) + Number(x.spend ?? 0);
  }
  return out;
}

/* ------------------------------------------------------------------ web */

export type PeriodoWeb = { vendas: number; receita: number; gasto: number; retorno: number | null; cor: Cor };
export function roiWeb(subsPix: LinhaSub[], gastoSite: Record<string, number>, hoje: string): { hoje: PeriodoWeb; semana: PeriodoWeb; dias: Array<PeriodoWeb & { dia: string }> } {
  const porDia: Record<string, { vendas: number; receita: number }> = {};
  for (const s of subsPix) {
    // dia.mjs: payment_method ≠ loja, e-mail de teste fora, valor real (amount_cents) — qualquer status
    if (s.payment_method === "play_store" || ehEmailTeste(s.customer_email)) continue;
    const c = Number(s.amount_cents ?? 0);
    if (!(c > 0)) continue;
    const d = diaBRT(s.created_at ?? "");
    porDia[d] ??= { vendas: 0, receita: 0 };
    porDia[d].vendas++; porDia[d].receita += c / 100;
  }
  const periodo = (dias: string[]): PeriodoWeb => {
    let vendas = 0, receita = 0, gasto = 0;
    for (const d of dias) { vendas += porDia[d]?.vendas ?? 0; receita += porDia[d]?.receita ?? 0; gasto += gastoSite[d] ?? 0; }
    const ret = div(receita, gasto);
    return { vendas, receita: Math.round(receita * 100) / 100, gasto: Math.round(gasto * 100) / 100, retorno: r2(ret), cor: corRetorno(ret) };
  };
  const semana = Array.from({ length: 7 }, (_, i) => somaDias(hoje, -6 + i));
  return { hoje: periodo([hoje]), semana: periodo(semana), dias: semana.map((d) => ({ dia: d, ...periodo([d]) })).reverse() };
}

export type EventoLanding = { event_name: string; sid?: string | null; termo?: string | null; simulado?: string | boolean | null; order_id?: string | null; pagina?: string | null };
/** Funil da landing /organizar: sessões reais → viu a oferta → gerou Pix → pagou.
 *  04/11: `pagina` separa a /vida (eventos com pagina:"vida") do /organizar (sem pagina) — nunca se misturam.
 *  foiHotmart = sessões que tocaram no botão da Hotmart (landing_hotmart_redirect; só a /vida com a chave ligada). */
export function funilLanding(eventos: EventoLanding[], pedidosPagos: Set<string> = new Set(), pagina: string | null = null) {
  const robos = new Set<string>();
  for (const e of eventos) if (e.sid && /right_column/i.test(e.termo ?? "")) robos.add(e.sid);
  const sessoes = new Set<string>(), oferta = new Set<string>(), pix = new Set<string>(), pagou = new Set<string>(), hotmart = new Set<string>();
  const simulado = (v: EventoLanding["simulado"]) => v === true || v === "true";
  for (const e of eventos) {
    const s = e.sid;
    if (!s || robos.has(s) || (e.pagina || null) !== pagina) continue;
    if (e.event_name === "landing_hotmart_redirect") hotmart.add(s);
    sessoes.add(s);
    if (e.event_name === "landing_oferta_vista") oferta.add(s);
    if (e.event_name === "landing_pix_gerado" && !simulado(e.simulado)) { pix.add(s); if (e.order_id && pedidosPagos.has(e.order_id)) pagou.add(s); }
    if (e.event_name === "landing_pix_pago" && !simulado(e.simulado)) pagou.add(s);
  }
  return { sessoes: sessoes.size, viuOferta: oferta.size, gerouPix: pix.size, foiHotmart: hotmart.size, pagou: pagou.size, robos: robos.size };
}

/* 04/11: o A/B da /vida (AB_VIDA) — por braço: visitas (sessões reais), foram pra Hotmart, vendas (hotmart_venda com o braço do
 * pedido), receita e R$ por visita. Venda sem braço (pedido sem registro) fica em "sem_braco". */
export type EventoVida = EventoLanding & { braco?: string | null };
export type LinhaBracoVida = { visitas: number; foiHotmart: number; vendas: number; receita: number; porVisita: number | null };
/** `txValidas` (05/11): só conta a venda cuja transação está em subscriptions como Hotmart ATIVA (tira forjada, reembolsada, teste). */
export function vidaPorBraco(eventos: EventoVida[], vendasBrutas: Array<{ braco?: string | null; valor_cents?: number | string | null; tx?: string | null }>, txValidas?: Set<string>): Record<"v3" | "atual" | "sem_braco", LinhaBracoVida> {
  const vendas = txValidas ? vendasBrutas.filter((v) => !!v.tx && txValidas.has(String(v.tx))) : vendasBrutas;
  const robos = new Set<string>();
  for (const e of eventos) if (e.sid && /right_column/i.test(e.termo ?? "")) robos.add(e.sid);
  const chave = (b: string | null | undefined): "v3" | "atual" | "sem_braco" => (b === "v3" || b === "atual" ? b : "sem_braco");
  const vis: Record<string, Set<string>> = { v3: new Set(), atual: new Set(), sem_braco: new Set() };
  const hm: Record<string, Set<string>> = { v3: new Set(), atual: new Set(), sem_braco: new Set() };
  for (const e of eventos) {
    if (!e.sid || robos.has(e.sid) || e.pagina !== "vida") continue;
    const k = chave(e.braco ?? "v3"); // eventos de antes do A/B (sem braco_vida) eram todos do v3
    vis[k].add(e.sid);
    if (e.event_name === "landing_hotmart_redirect") hm[k].add(e.sid);
  }
  const out = {} as Record<"v3" | "atual" | "sem_braco", LinhaBracoVida>;
  for (const k of ["v3", "atual", "sem_braco"] as const) {
    const vs = vendas.filter((v) => chave(v.braco) === k);
    const receita = Math.round(vs.reduce((s, v) => s + Number(v.valor_cents ?? 0), 0)) / 100;
    out[k] = { visitas: vis[k].size, foiHotmart: hm[k].size, vendas: vs.length, receita, porVisita: vis[k].size ? Math.round((receita / vis[k].size) * 100) / 100 : null };
  }
  return out;
}

/* 04/11: a /oferta (Stripe) — visitas, abriram o checkout, pagaram (stripe_venda com PI ativo em subscriptions), R$ por visita,
 * Pix × cartão. */
export type VendaStripe = { pi?: string | null; valor_cents?: number | string | null; metodo?: string | null; pagina?: string | null };
/** 22/12: a venda de R$ 27,90 do Natal, do /organizar novo, do Ano Novo, da /tudo, da /planner e da /dia sai na MESMA linha do servidor
 *  ("p2027"). A página que vendeu vem do começo da ref do pedido (stripe_order_created), com o nome que os eventos dela usam. */
const PAGINA_DA_REF: Record<string, string> = { natal: "natal", vintesete: "organizar", trintaquatro: "organizar", anonovo: "anonovo", tudo: "tudo", planner: "tudo", dia: "dia" };
export function paginaDaRef(ref: unknown): string | null {
  const m = /^([a-z]{1,12})-/.exec(typeof ref === "string" ? ref : "");
  return m && Object.prototype.hasOwnProperty.call(PAGINA_DA_REF, m[1]) ? PAGINA_DA_REF[m[1]] : null;
}
/** 22/11: `pagina` = qual página do checkout Stripe ("oferta" de sempre; "organizar" = o /organizar com ORGANIZAR_STRIPE). A venda com
 *  pagina (stripe_venda.pagina) só conta na página dela; venda sem o campo conta na "oferta" (como antes). 22/12: `refDoPi` = a ref de cada
 *  pedido; só a venda da linha "p2027" olha pra ela (paginaDaRef). Sem ele, ou sem ref conhecida, conta na "p2027", como antes. */
export function funilOferta(eventos: EventoLanding[], vendasBrutas: VendaStripe[], piValidos: Set<string>, pagina = "oferta", refDoPi?: Map<string, string>) {
  const paginaDaVenda = (v: VendaStripe, pi: string) => (v.pagina === "p2027" || v.pagina === "org34" ? paginaDaRef(refDoPi?.get(pi)) : null) ?? (v.pagina || "oferta");
  const robos = new Set<string>();
  for (const e of eventos) if (e.sid && /right_column/i.test(e.termo ?? "")) robos.add(e.sid);
  const visitas = new Set<string>(), abriram = new Set<string>();
  for (const e of eventos) {
    if (!e.sid || robos.has(e.sid) || e.pagina !== pagina) continue;
    visitas.add(e.sid);
    if (e.event_name === "landing_stripe_aberto") abriram.add(e.sid);
  }
  const vistos = new Set<string>();
  const vendas = vendasBrutas.filter((v) => { const p = String(v.pi ?? ""); if (!p || !piValidos.has(p) || vistos.has(p) || paginaDaVenda(v, p) !== pagina) return false; vistos.add(p); return true; });
  const receita = Math.round(vendas.reduce((s, v) => s + Number(v.valor_cents ?? 0), 0)) / 100;
  return {
    visitas: visitas.size, abriramCheckout: abriram.size, pagaram: vendas.length, receita,
    porVisita: visitas.size ? Math.round((receita / visitas.size) * 100) / 100 : null,
    pix: vendas.filter((v) => v.metodo === "pix").length, cartao: vendas.filter((v) => v.metodo === "card").length,
  };
}

/* ------------------------------------------------------------------ vendas de hoje */

export type ItemVenda = { hora: string; valor_cents: number; origem: Origem; plano: string; renovacao: boolean; gateway?: "hotmart" | "stripe"; metodo?: "pix" | "card" };
/** O tx da loja dentro da chave do aviso ("loja:<tx>", "renov:<tx>:<fim>"). */
export const txDaChave = (chave: string): string => String(chave ?? "").split(":")[1] ?? "";
/**
 * 18/11: o "aviso de renovação" de um ANUAL antes de set/2027 nunca é renovação. O app está na loja desde set/2026, então
 * nenhum anual completou 1 ano. É a 1ª cobrança: teste que virou pago, ou cartão recusado que a Apple conseguiu cobrar
 * depois (carência/nova tentativa). Conta como venda nova, no dia em que a Apple cobrou.
 */
export const ehPrimeiraCobrancaAnual = (plano: string, dia: string): boolean => /anual/i.test(plano ?? "") && dia < "2027-09-01";

export function vendasDoDia(
  subsPix: LinhaSub[],
  marcadores: Array<{ event_name: string; event_data: { tx?: string; valor?: number } | null; created_at: string }>,
  linhaPorTx: Map<string, LinhaSub>,
  renovacoes: Array<{ chave: string; origem: Origem; valor_cents: number; plano: string; criado_em: string }>,
  hoje: string,
  /** 04/11 (Stripe): o método de cada PI (stripe_venda) — a taxa do Pix é outra; sem o método conta como cartão (a maior) */
  metodoStripe: Map<string, "pix" | "card"> = new Map(),
  /** 01/12: as cobranças de Apple/Play do dia já prontas (diário do RevenueCat, _shared/lojas-caixa.ts → itensLojaDoDia).
   *  Quando vem, marcadores e avisos de renovação são ignorados; null = a conta antiga (marcador + aviso). */
  itensLoja: ItemVenda[] | null = null,
): { itens: ItemVenda[]; total_cents: number; porOrigem: Record<Origem, { n: number; cents: number }> } {
  const vistas = new Set<string>();
  const itens: ItemVenda[] = [];
  const hora = (t: string) => new Date(Date.parse(t) - 3 * 3600_000).toISOString().slice(11, 16);
  for (const s of subsPix) {
    if (diaBRT(s.created_at ?? "") !== hoje) continue;
    const v = vendaPix(s);
    if (!v || vistas.has(v.chave)) continue;
    vistas.add(v.chave);
    const met = v.gateway === "stripe" ? metodoStripe.get(String(s.abacatepay_billing_id ?? "")) : undefined;
    itens.push({ hora: hora(v.quando), valor_cents: v.valor_cents, origem: "pix", plano: v.plano, renovacao: false, ...(v.gateway ? { gateway: v.gateway } : {}), ...(met ? { metodo: met } : {}) });
  }
  if (itensLoja) itens.push(...itensLoja);
  // 18/11: a mesma cobrança da loja pode vir pelo marcador (Purchase) E pelo aviso de "renovação" no mesmo dia → conta 1 vez por tx
  const txVistos = new Set<string>();
  for (const m of itensLoja ? [] : marcadores) {
    if (diaBRT(m.created_at) !== hoje) continue;
    const v = vendaLoja(m, linhaPorTx.get(String(m.event_data?.tx ?? "")) ?? null);
    if (!v || vistas.has(v.chave)) continue;
    vistas.add(v.chave);
    txVistos.add(String(m.event_data?.tx ?? ""));
    itens.push({ hora: hora(v.quando), valor_cents: v.valor_cents, origem: v.origem, plano: v.plano, renovacao: false });
  }
  for (const r of itensLoja ? [] : renovacoes) {
    if (diaBRT(r.criado_em) !== hoje || vistas.has(r.chave)) continue;
    const tx = txDaChave(r.chave);
    if (tx && txVistos.has(tx)) continue;
    vistas.add(r.chave);
    if (tx) txVistos.add(tx);
    itens.push({ hora: hora(r.criado_em), valor_cents: r.valor_cents, origem: r.origem, plano: r.plano, renovacao: !ehPrimeiraCobrancaAnual(r.plano, hoje) });
  }
  itens.sort((a, b) => b.hora.localeCompare(a.hora));
  const porOrigem: Record<Origem, { n: number; cents: number }> = { pix: { n: 0, cents: 0 }, apple: { n: 0, cents: 0 }, play: { n: 0, cents: 0 } };
  for (const i of itens) { porOrigem[i.origem].n++; porOrigem[i.origem].cents += i.valor_cents; }
  return { itens, total_cents: itens.reduce((s, i) => s + i.valor_cents, 0), porOrigem };
}

/* ------------------------------------------------------------------ dias (02/11) */

/** O 1º dia da aba Dias: o dia em que a campanha bid da /organizar foi criada (28/10). Antes disso é outra história. */
export const INICIO_DIAS = "2026-10-28";
/** O que a fatura da Meta cobra além do `spend` da API (impostos). 09/12 (dono: "concerta o lucro no /vendas"): régua real
 *  ×1,15 (antes 12,15%, que deixava o lucro otimista). */
export const IMPOSTO_META = 0.15;
/** Imposto da empresa: 17,5% sobre o BRUTO de tudo (Pix do site + o que a pessoa pagou na Apple/Play). 09/12: régua real
 *  (antes 15,5% e, nas lojas, sobre o líquido — os dois deixavam o lucro otimista). */
export const IMPOSTO_EMPRESA = 0.175;
/** Taxa do Asaas por Pix (27,90 → 25,91 líquido, dono 01/11). */
export const TAXA_PIX_CENTS = 199;
/** 04/11: taxa da HOTMART por venda (/vida): 9,9% + R$ 1,00 sobre o valor real — CONFERIR COM O CONTRATO (o webhook também
 *  traz `commissions` com a parte do produtor; quando o dono confirmar, dá pra trocar a estimativa pelo número da Hotmart).
 *  97,90 → 87,21 líquido. */
export const TAXA_HOTMART_PCT = 0.099;
export const TAXA_HOTMART_FIXA_CENTS = 100;
/** 04/11: taxas da STRIPE (/oferta) — CONFERIR com a conta (tabela BR pública): cartão 3,99% + R$ 0,39; Pix 1,19%. O parcelamento
 *  no cartão (installments) é cobrado à parte quando o LOJISTA absorve os juros — CONFERIR na conta e somar aqui se for o caso. */
export const TAXA_STRIPE_CARTAO_PCT = 0.0399;
export const TAXA_STRIPE_CARTAO_FIXA_CENTS = 39;
export const TAXA_STRIPE_PIX_PCT = 0.0119;
/** 09/12: taxa MÉDIA real do site na Stripe em nov (taxas + perdas ÷ bruto = 4,4%) — é a que vai na conta do lucro. As tabelas
 *  acima ficam só de referência (a Stripe cobra mais que a tabela no total: estorno, disputa, cartão). */
export const TAXA_STRIPE_MEDIA_PCT = 0.044;
/** A taxa de UMA venda do site, pelo gateway (Asaas no Pix próprio; Hotmart na /vida; Stripe na /oferta). */
export function taxaSiteCents(i: Pick<ItemVenda, "valor_cents" | "gateway"> & { metodo?: ItemVenda["metodo"] }): number {
  if (i.gateway === "hotmart") return Math.round(i.valor_cents * TAXA_HOTMART_PCT) + TAXA_HOTMART_FIXA_CENTS;
  if (i.gateway === "stripe") return Math.round(i.valor_cents * TAXA_STRIPE_MEDIA_PCT);
  return TAXA_PIX_CENTS;
}

/** Turmas de `inicio` até hoje (a mais nova primeiro): fechada (cobrou), fecha hoje (D = hoje−3) ou aberta. */
export function montarTurmasDesde(linhas: LinhaLoja[], rc: Map<string, EstadoRC>, gastoAppPorDia: Record<string, number>, hoje: string, inicio: string): Array<Omit<Turma, "situacao"> & { situacao: Turma["situacao"] | "fechada" }> {
  const out: Array<Omit<Turma, "situacao"> & { situacao: Turma["situacao"] | "fechada" }> = [];
  for (let dia = hoje; dia >= inicio; dia = somaDias(dia, -1)) {
    const k = Math.round((Date.parse(`${hoje}T00:00:00Z`) - Date.parse(`${dia}T00:00:00Z`)) / 86_400_000);
    const t = montarTurmas(linhas, rc, gastoAppPorDia, somaDias(dia, Math.min(k, 3))).find((x) => x.dia === dia)!;
    out.push({ ...t, situacao: k > 3 ? "fechada" : k === 3 ? "fecha_hoje" : "aberta", cor: k >= 3 ? corRetorno(t.retorno) : "neutro" });
  }
  return out;
}

export type DiaResumo = {
  dia: string;
  /** o mesmo número do "Vendas de hoje" daquele dia (Pix + Apple + Play, renovação inclusa), em reais */
  vendido: number;
  vendas: number;
  porOrigem: Record<Origem, { n: number; valor: number }>;
  site: { vendas: number; bruto: number; liquido: number; gasto: number; gastoComImposto: number; imposto: number; lucro: number; retorno: number | null; cor: Cor };
  iphone: { turma: string | null; testes: number; pagaram: number; situacao: string; liquido: number; gasto: number; gastoComImposto: number; imposto: number; lucro: number; parcial: boolean };
  android: { vendas: number; liquido: number; imposto: number; lucro: number };
  /** 09/12 (aba Mês): a conta do dia inteira, em reais — faturou − taxas − imposto − anúncio = lucro */
  conta: { faturou: number; taxaSite: number; taxaLojas: number; imposto: number; anuncio: number; lucro: number };
  lucro: number;
};

const arred = (x: number) => Math.round(x * 100) / 100;

/**
 * Um dia da aba Dias. O SITE é do próprio dia (venda e gasto no mesmo dia). O IPHONE é a TURMA QUE FOI COBRADA no dia
 * (a que começou 3 dias antes), com o líquido dela e o gasto de app do dia em que ELA começou (dono 03/11: "tem que vir a
 * turma que fechou, com o gasto do dia que a turma veio") — nunca o caixa da Apple do dia, que mistura turmas (08/10). O Android entra pelo que vendeu no dia (sem campanha própria). Lucro = líquido − anúncio com
 * o imposto da Meta − o imposto da empresa.
 */
export function resumoDoDia(
  vendas: { itens: ItemVenda[]; total_cents: number; porOrigem: Record<Origem, { n: number; cents: number }> },
  dia: string,
  gastoSite: number,
  turma: { dia?: string; testes: number; pagaram: number; situacao: string; liquido: number; gasto: number },
): DiaResumo {
  const pixItens = vendas.itens.filter((i) => i.origem === "pix");
  const bruto = pixItens.reduce((s, i) => s + i.valor_cents, 0) / 100;
  const liqPix = pixItens.reduce((s, i) => s + Math.max(0, i.valor_cents - taxaSiteCents(i)), 0) / 100;
  const gCom = gastoSite * (1 + IMPOSTO_META);
  const impSite = bruto * IMPOSTO_EMPRESA;
  const lucroSite = liqPix - gCom - impSite;

  const iGCom = turma.gasto * (1 + IMPOSTO_META);
  // 09/12: imposto sobre o que a pessoa PAGOU na Apple (bruto), não sobre o líquido
  // (sem as cobranças nos itens — conta antiga por turma — estima o bruto pelo líquido ÷ 0,82)
  const itensApple = vendas.itens.filter((i) => i.origem === "apple");
  const brutoApple = itensApple.length ? itensApple.reduce((s, i) => s + i.valor_cents, 0) / 100 : turma.liquido / 0.82;
  const impIph = brutoApple * IMPOSTO_EMPRESA;
  const lucroIph = turma.liquido - iGCom - impIph;

  const playItens = vendas.itens.filter((i) => i.origem === "play");
  const liqPlay = playItens.reduce((s, i) => s + liquidoCents(i.valor_cents, "play"), 0) / 100;
  const brutoPlay = playItens.reduce((s, i) => s + i.valor_cents, 0) / 100;
  const impPlay = brutoPlay * IMPOSTO_EMPRESA;

  const porOrigem = Object.fromEntries((Object.keys(vendas.porOrigem) as Origem[]).map((o) => [o, { n: vendas.porOrigem[o].n, valor: vendas.porOrigem[o].cents / 100 }])) as DiaResumo["porOrigem"];
  const ret = div(liqPix, gCom);
  return {
    dia,
    vendido: vendas.total_cents / 100,
    vendas: vendas.itens.length,
    porOrigem,
    site: { vendas: pixItens.length, bruto: arred(bruto), liquido: arred(liqPix), gasto: arred(gastoSite), gastoComImposto: arred(gCom), imposto: arred(impSite), lucro: arred(lucroSite), retorno: r2(ret), cor: gastoSite > 0 ? (lucroSite > 0 ? (ret !== null && ret >= 1.5 ? "verde" : "amarelo") : "vermelho") : "neutro" },
    // "fecha_hoje" = a cobrança ainda está caindo hoje → parcial até o fim do dia
    iphone: { turma: turma.dia ?? null, testes: turma.testes, pagaram: turma.pagaram, situacao: turma.situacao, liquido: arred(turma.liquido), gasto: arred(turma.gasto), gastoComImposto: arred(iGCom), imposto: arred(impIph), lucro: arred(lucroIph), parcial: turma.situacao !== "fechada" },
    android: { vendas: playItens.length, liquido: arred(liqPlay), imposto: arred(impPlay), lucro: arred(liqPlay - impPlay) },
    conta: {
      faturou: arred(bruto + brutoApple + brutoPlay),
      taxaSite: arred(bruto - liqPix),
      taxaLojas: arred(brutoApple - turma.liquido + brutoPlay - liqPlay),
      imposto: arred(impSite + impIph + impPlay),
      anuncio: arred(gCom + iGCom),
      lucro: arred(lucroSite + lucroIph + liqPlay - impPlay),
    },
    lucro: arred(lucroSite + lucroIph + liqPlay - impPlay),
  };
}
