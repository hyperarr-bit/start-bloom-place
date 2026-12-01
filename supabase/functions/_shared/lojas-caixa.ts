/**
 * CAIXA DAS LOJAS (01/12, dono: "sim" pra consertar a contagem do /vendas) — as contas puras (testadas em
 * src/test/lojas-caixa.test.ts). Fonte: `revenuecat_events`, o diário do webhook do RevenueCat (1 linha por evento,
 * chave = id do evento), que já existe e já recebe tudo desde ~10/11. Os dias de antes (28/10–09/11) entram por linhas
 * de reposição tiradas da API do RevenueCat transação a transação (origem "backfill", id "api:…", ver scripts/painel-rc/).
 *
 * Régua (a mesma da auditoria AUDITORIA-APPSTORE-NOV, que bate com o RevenueCat tx a tx):
 *   · 1 cobrança = 1 `transaction_id` da loja, contada UMA vez (o mesmo tx pode vir em mais de um evento).
 *   · Cobrança = INITIAL_PURCHASE / RENEWAL / NON_RENEWING_PURCHASE / PRODUCT_CHANGE com valor > 0. Teste grátis (0) fica fora.
 *   · Valor = o que a pessoa pagou, em R$ (`price_in_purchased_currency`, bruto com imposto da loja, antes da comissão).
 *   · Dia = `purchased_at` em BRT (o dia em que a loja cobrou), nunca o dia em que o aviso chegou.
 *   · Reembolso ZERA a transação no dia dela (CANCELLATION com motivo CUSTOMER_SUPPORT e valor negativo; reembolso parcial
 *     desconta só a parte). É o que o RevenueCat faz na transação. Consequência: um dia já fechado pode cair depois, quando
 *     o reembolso chega. Reembolso de cobrança de antes da janela do painel não mexe em nada.
 *   · Produção só (SANDBOX fora) e conta interna fora (admin ou e-mail de teste).
 */
import { diaBRT, type Origem } from "./aviso-venda.ts";

/** As colunas de `revenuecat_events` que a conta usa. */
export type EventoLojaRC = {
  id: string;
  type: string;
  environment?: string | null;
  store?: string | null;
  product_id?: string | null;
  purchased_at?: string | null;
  event_at?: string | null;
  price?: number | null;
  price_in_purchased_currency?: number | null;
  currency?: string | null;
  transaction_id?: string | null;
  motivo?: string | null;
  is_trial_conversion?: boolean | null;
  origem?: string | null;
  user_id?: string | null;
  app_user_id?: string | null;
  original_app_user_id?: string | null;
};

export const TIPOS_COBRANCA = ["INITIAL_PURCHASE", "RENEWAL", "NON_RENEWING_PURCHASE", "PRODUCT_CHANGE"] as const;
export const TIPOS_REEMBOLSO = ["CANCELLATION", "REFUND_REVERSED"] as const;
/** Só pra cobrança fora do real (nunca aconteceu até 01/12): o `price` do evento vem em dólar. */
export const CAMBIO_RESERVA_USD_BRL = 5.5;

export type CobrancaLoja = {
  transacao: string;
  origem: Extract<Origem, "apple" | "play">;
  produto: string;
  plano: string;
  cobradoEm: string;
  dia: string;
  /** o que a loja cobrou (centavos) */
  bruto_cents: number;
  /** reembolsos (negativo ou 0) */
  reembolso_cents: number;
  /** o que ficou = bruto + reembolso (nunca < 0) */
  valor_cents: number;
  renovacao: boolean;
};

const lojaDoEvento = (store?: string | null): CobrancaLoja["origem"] | null =>
  store === "APP_STORE" || store === "MAC_APP_STORE" ? "apple" : store === "PLAY_STORE" ? "play" : null;

/** Valor do evento em centavos de R$ (negativo no reembolso). */
export function centsDoEvento(e: Pick<EventoLojaRC, "price" | "price_in_purchased_currency" | "currency">): number {
  const local = Number(e.price_in_purchased_currency ?? 0);
  if ((e.currency ?? "BRL") === "BRL" && Number.isFinite(local) && local !== 0) return Math.round(local * 100);
  const usd = Number(e.price ?? 0);
  return Number.isFinite(usd) ? Math.round(usd * CAMBIO_RESERVA_USD_BRL * 100) : 0;
}

export function planoDoProduto(produto: string, tipo: string): string {
  if (tipo === "NON_RENEWING_PURCHASE" || /vitalic/i.test(produto)) return "vitalício";
  if (/mensal|month/i.test(produto)) return "mensal";
  if (/anual|annual|year/i.test(produto)) return "anual";
  return "assinatura";
}

/** Linha que não veio do webhook (reposição pela API: origem "backfill", id "api:…"); `event_at` = quando a API foi lida. */
export const ehReposicao = (e: Pick<EventoLojaRC, "origem">): boolean => !!e.origem && e.origem !== "webhook";

const ehReembolso = (e: EventoLojaRC) =>
  // revisão 01/12: qualquer CANCELLATION com valor negativo é reembolso (não só motivo CUSTOMER_SUPPORT); UNSUBSCRIBE/BILLING_ERROR vêm com 0
  (e.type === "CANCELLATION" && centsDoEvento(e) < 0) || (e.type === "REFUND_REVERSED" && centsDoEvento(e) > 0);

/**
 * Eventos → cobranças, 1 por transação. `interno(e)` = true tira a conta interna. Linha de reposição (origem "backfill") já
 * traz o valor que sobrou na hora da leitura da API (`event_at`); reembolso anterior a ela não desconta de novo.
 */
export function cobrancasDasLojas(eventos: EventoLojaRC[], interno: (e: EventoLojaRC) => boolean = () => false): CobrancaLoja[] {
  const validos = eventos.filter((e) => String(e.environment ?? "").toUpperCase() === "PRODUCTION" && !!e.transaction_id && !!lojaDoEvento(e.store) && !interno(e));
  // a cobrança: o evento do webhook ganha da reposição; entre eventos do webhook, o 1º recebido
  const ordem = (e: EventoLojaRC) => (ehReposicao(e) ? 1 : 0);
  const cobr = validos
    .filter((e) => (TIPOS_COBRANCA as readonly string[]).includes(e.type) && centsDoEvento(e) > 0 && !!e.purchased_at)
    .sort((a, b) => ordem(a) - ordem(b) || String(a.event_at ?? "").localeCompare(String(b.event_at ?? "")));
  const porTx = new Map<string, { e: EventoLojaRC; reemb: number }>();
  for (const e of cobr) if (!porTx.has(String(e.transaction_id))) porTx.set(String(e.transaction_id), { e, reemb: 0 });
  const vistos = new Set<string>();
  for (const r of validos) {
    if (!ehReembolso(r) || vistos.has(r.id)) continue;
    vistos.add(r.id);
    const c = porTx.get(String(r.transaction_id));
    if (!c) continue; // reembolso de cobrança fora da janela
    if (ehReposicao(c.e) && String(r.event_at ?? "") <= String(c.e.event_at ?? "")) continue; // já descontado na API
    c.reemb += centsDoEvento(r);
  }
  const out: CobrancaLoja[] = [];
  for (const [tx, { e, reemb }] of porTx) {
    const bruto = centsDoEvento(e);
    const reembolso = Math.max(-bruto, Math.min(0, reemb));
    const produto = String(e.product_id ?? "");
    const plano = planoDoProduto(produto, e.type);
    const dia = diaBRT(e.purchased_at!);
    out.push({
      transacao: tx,
      origem: lojaDoEvento(e.store)!,
      produto,
      plano,
      cobradoEm: e.purchased_at!,
      dia,
      bruto_cents: bruto,
      reembolso_cents: reembolso,
      valor_cents: bruto + reembolso,
      // renovação de verdade = RENEWAL que não é o fim do teste; anual antes de set/2027 nunca é renovação (o app está na loja desde set/2026)
      renovacao: e.type === "RENEWAL" && e.is_trial_conversion !== true && !(plano === "anual" && dia < "2027-09-01"),
    });
  }
  return out.sort((a, b) => a.cobradoEm.localeCompare(b.cobradoEm));
}

/** Os itens do "Vendas de hoje" de um dia (mesmo formato de vendasDoDia), só o que ficou (valor > 0). */
export function itensLojaDoDia(cobrancas: CobrancaLoja[], dia: string) {
  const hora = (t: string) => new Date(Date.parse(t) - 3 * 3600_000).toISOString().slice(11, 16);
  return cobrancas
    .filter((c) => c.dia === dia && c.valor_cents > 0)
    .map((c) => ({ hora: hora(c.cobradoEm), valor_cents: c.valor_cents, origem: c.origem as Origem, plano: c.plano, renovacao: c.renovacao }));
}

/** Soma por dia e loja (pra conferência e pros scripts). */
export function somaPorDia(cobrancas: CobrancaLoja[]): Record<string, { apple: { n: number; cents: number }; play: { n: number; cents: number } }> {
  const out: Record<string, { apple: { n: number; cents: number }; play: { n: number; cents: number } }> = {};
  for (const c of cobrancas) {
    if (!(c.valor_cents > 0)) continue;
    out[c.dia] ??= { apple: { n: 0, cents: 0 }, play: { n: 0, cents: 0 } };
    out[c.dia][c.origem].n++;
    out[c.dia][c.origem].cents += c.valor_cents;
  }
  return out;
}

/** Os ids de conta de um evento (pra tirar conta interna). */
export const contasDoEvento = (e: Pick<EventoLojaRC, "user_id" | "app_user_id" | "original_app_user_id">): string[] =>
  [e.user_id, e.app_user_id, e.original_app_user_id].filter((x): x is string => typeof x === "string" && x.length > 0);

/* ------------------------------------------------------------------ reposição (dias de antes do diário) */

/** Uma transação lida na API v2 do RevenueCat (`/subscriptions/{id}/transactions` ou `/customers/{uid}/purchases`). */
export type TransacaoAPI = {
  transacao: string;
  /** "app_store" | "play_store" (como a API devolve) */
  loja: string;
  produto: string;
  /** ms */
  cobradoEm: number;
  /** o que ficou na transação, em centavos de R$, já sem reembolso (0 = teste grátis ou reembolsada) */
  valor_cents: number;
  tipo: "INITIAL_PURCHASE" | "RENEWAL" | "NON_RENEWING_PURCHASE";
  fimDoTeste: boolean;
};

/**
 * As linhas que faltam no diário pra ele bater com a API (id "api:…"): a cobrança que o webhook nunca
 * gravou (os dias antes de ~10/11) e o reembolso que a API já mostra e o diário não tem (origem "backfill"; a tabela só
 * aceita "webhook" | "backfill"). Idempotente: rodar de novo
 * com o diário já reposto não gera nada.
 */
export function linhasDeReposicao(eventos: EventoLojaRC[], api: TransacaoAPI[], lidoEm: string): EventoLojaRC[] {
  const atual = new Map(cobrancasDasLojas(eventos).map((c) => [c.transacao, c]));
  const store = (l: string) => (l === "app_store" ? "APP_STORE" : l === "play_store" ? "PLAY_STORE" : l.toUpperCase());
  const out: EventoLojaRC[] = [];
  for (const t of api) {
    const tem = atual.get(t.transacao);
    const base = { environment: "PRODUCTION", store: store(t.loja), product_id: t.produto, purchased_at: new Date(t.cobradoEm).toISOString(), event_at: lidoEm, currency: "BRL", transaction_id: t.transacao, origem: "backfill" };
    if (!tem) {
      if (t.valor_cents > 0) out.push({ id: `api:${t.transacao}`, type: t.tipo, is_trial_conversion: t.tipo === "RENEWAL" ? t.fimDoTeste : null, price_in_purchased_currency: t.valor_cents / 100, ...base });
    } else if (tem.valor_cents > t.valor_cents) {
      out.push({ id: `api:reembolso:${t.transacao}`, type: "CANCELLATION", motivo: "CUSTOMER_SUPPORT", price_in_purchased_currency: (t.valor_cents - tem.valor_cents) / 100, ...base });
    }
  }
  return out;
}
