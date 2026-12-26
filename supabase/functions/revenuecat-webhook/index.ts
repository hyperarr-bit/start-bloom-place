/**
 * revenuecat-webhook — a Play Store avisando o que aconteceu com a assinatura
 * (compra, renovação, cancelamento, reembolso, problema de cobrança).
 *
 * Por que existe (bug de 25/07): o gate do app lê a tabela `subscriptions` e
 * nada escrevia nela quando alguém assinava pela loja. Sem este webhook, o
 * acesso só apareceria quando a pessoa abrisse o app (via revenuecat-sync) —
 * e RENOVAÇÃO e CANCELAMENTO nunca chegariam, porque acontecem com o app
 * fechado. É este arquivo que mantém a verdade em dia.
 *
 * Segurança: verify_jwt = false (quem chama é o RevenueCat, não um usuário),
 * então a autenticação é o header Authorization combinado no painel do RC
 * contra REVENUECAT_WEBHOOK_SECRET. Além disso o evento em si NÃO é fonte de
 * verdade: dele só se aproveita o app_user_id; o estado real é lido da API do
 * RevenueCat com a chave secreta. Evento forjado não libera nada.
 *
 * Configurar no painel RevenueCat → Integrations → Webhooks:
 *   URL:  https://<projeto>.supabase.co/functions/v1/revenuecat-webhook
 *   Auth: o mesmo valor de REVENUECAT_WEBHOOK_SECRET
 */
import { linhaEventoRevenueCat } from "../_shared/registro-revenuecat.ts";
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { aplicarDecisao, classificarEvento, type EventoRC, type Venda } from "../_shared/afiliados.ts";
import { avisarCompraLojaSobrePix, modoAviso, type EventoCompraLoja } from "../_shared/loja-apos-pix.ts";
import { MARCADOR, decidirCapiPorta, montarEventoCapiPorta, tipoDoEvento, type EventoRCPorta, type PortaDaConta } from "../_shared/porta-capi.ts";

const log = (step: string, d?: unknown) =>
  console.log(`[RC-WEBHOOK] ${step}${d ? ` - ${JSON.stringify(d)}` : ""}`);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204 });

  const admin = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } }
  );

  try {
    const esperado = Deno.env.get("REVENUECAT_WEBHOOK_SECRET") ?? "";
    const recebido = req.headers.get("Authorization") ?? "";
    if (!esperado || recebido !== esperado) {
      log("unauthorized");
      return json({ error: "unauthorized" }, 401);
    }

    const body = await req.json().catch(() => null);
    const ev = body?.event ?? {};
    log("event", { type: ev.type, product: ev.product_id });

    // TEST envia app_user_id fictício — responde 200 pro painel ficar verde.
    if (ev.type === "TEST") return json({ received: true, test: true });

    // Preserva inclusive o trial anônimo. Acesso continua sendo reconciliado pela API.
    const registro = linhaEventoRevenueCat(ev);
    let registroFalhou = false;
    if (registro) {
      try {
        const { error } = await admin.from("revenuecat_events").upsert(registro, { onConflict: "id", ignoreDuplicates: true });
        registroFalhou = !!error;
      } catch { registroFalhou = true; }
      if (registroFalhou) log("historico_rc_falhou");
    }

    // PROGRAMA DE AFILIADOS (09/10): ANTES do filtro de anônimo, porque a
    // compra na App Store acontece antes da conta CORE existir — o evento do
    // teste chega com $RCAnonymousID e ainda assim é uma venda da afiliada.
    // Nunca derruba o webhook: falha aqui vira log, e o acesso do cliente
    // (reconciliação abaixo) não depende disto.
    const afiliada = await registrarVendaAfiliada(admin, ev as EventoRC).catch((e) => {
      log("afiliados ERRO", { msg: String(e).slice(0, 160) });
      return null;
    });

    // Candidatos: o id atual e os aliases (a pessoa pode ter comprado antes
    // do logIn e o RevenueCat mesclou os perfis).
    const candidatos: string[] = [ev.app_user_id, ev.original_app_user_id, ...(ev.aliases ?? [])]
      .filter((x: unknown): x is string => typeof x === "string" && UUID.test(x));

    if (!candidatos.length) {
      // $RCAnonymousID: compra sem conta CORE identificada. Não dá pra saber
      // a quem dar acesso — o revenuecat-sync resolve quando a pessoa abrir
      // o app logada (o RevenueCat mescla os perfis no logIn).
      log("sem user_id utilizável", { app_user_id: String(ev.app_user_id ?? "").slice(0, 24) });
      return registroFalhou ? json({ error: "historico_rc_indisponivel" }, 500) : json({ received: true, ignored: "anonimo", afiliada });
    }

    const resultados: unknown[] = [];
    const contasConfirmadas: string[] = [];
    for (const uid of [...new Set(candidatos)]) {
      const { data: u } = await admin.auth.admin.getUserById(uid);
      if (!u?.user) { log("user inexistente", { uid }); continue; }
      contasConfirmadas.push(uid);
      const r = await reconciliarRevenueCat(admin, uid, u.user.email ?? null);
      log("reconciliado", { uid, ...r });
      resultados.push({ uid, ...r });
      // CARTÃO RECUSADO NA APP STORE (28/09): e-mail pra atualizar o
      // pagamento — quem teve o cartão recusado quase nunca abre o app de
      // novo. Nunca derruba o webhook: o estado já foi reconciliado acima.
      if (ev.type === "BILLING_ISSUE" && ev.store === "APP_STORE") await avisarCobrancaRecusada(uid);
      // PAGOU DE NOVO NA LOJA (06/11): compra na conta que já tem o vitalício do Pix → chamado (e e-mail com a chave "on").
      // Desligado sem LOJA_APOS_PIX_AVISO (aí não faz nem consulta). Só avisa, nunca cancela. Nunca derruba o webhook.
      const modoLoja = modoAviso(Deno.env.get("LOJA_APOS_PIX_AVISO"));
      if (modoLoja !== "off") {
        await avisarCompraLojaSobrePix(admin, { ev: ev as EventoCompraLoja, userId: uid, email: u.user.email ?? null, modo: modoLoja, enviar: enviarAvisoLoja })
          .then((r) => log("loja apos pix", r))
          .catch((e) => log("loja apos pix ERRO", { msg: String(e).slice(0, 160) }));
      }
      // PORTA (12/10): teste/1ª cobrança de conta da /comece como evento de SITE na CAPI do pixel do site.
      // Desligado sem PORTA_CAPI_TRIAL="on" (aí não faz nem consulta). Nunca derruba o webhook.
      if (Deno.env.get("PORTA_CAPI_TRIAL") === "on") await capiPortaDoSite(admin, ev as EventoRCPorta, u.user).catch((e) => log("porta capi ERRO", { msg: String(e).slice(0, 160) }));
    }

    // Só liga o evento a uma conta verificada sem ambiguidade; não reatribui eventos antigos.
    if (registro && !registroFalhou && contasConfirmadas.length === 1) {
      try {
        const { error } = await admin.from("revenuecat_events").update({ user_id: contasConfirmadas[0], ligado_em: new Date().toISOString() }).eq("id", registro.id).is("user_id", null);
        registroFalhou = !!error;
      } catch { registroFalhou = true; }
    }
    // A reconciliação acima ocorre mesmo quando o histórico falha. 500 pede reentrega ao RC.
    return registroFalhou ? json({ error: "historico_rc_indisponivel" }, 500) : json({ received: true, resultados, afiliada });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log("ERROR", { message });
    // 500 faz o RevenueCat reenviar — é o que a gente quer em falha nossa.
    return json({ error: message }, 500);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
    status,
  });
}

/**
 * PROGRAMA DE AFILIADOS — grava/atualiza a venda em `afiliado_vendas`.
 *
 * A regra inteira mora em _shared/afiliados.ts (pura, testada no vitest):
 * aqui só se lê a linha pela chave (original_transaction_id), descobre a
 * afiliada pelo `offer_code` e grava o que `aplicarDecisao` mandar.
 * Idempotente: o mesmo evento duas vezes dá "nada" na segunda; a corrida
 * entre duas entregas simultâneas é resolvida pelo índice único
 * (upsert com ignoreDuplicates).
 */
async function registrarVendaAfiliada(admin: ReturnType<typeof createClient>, ev: EventoRC): Promise<Record<string, unknown> | null> {
  const d = classificarEvento(ev);
  if (d.tipo === "ignorar") return null;
  // Teste novo sem código de oferta não pode ser de afiliada: sai sem tocar o banco.
  if (d.tipo === "em_teste" && !d.codigo) return null;

  const { data: existente, error: e1 } = await admin
    .from("afiliado_vendas")
    .select("id, afiliado_id, user_id, plataforma, transaction_id, transaction_id_cobranca, produto, valor_bruto_cents, valor_liquido_cents, comissao_cents, status, motivo, cobrado_em, pagamento_id")
    .eq("transaction_id", d.chave)
    .maybeSingle();
  if (e1) throw new Error(`afiliado_vendas select: ${e1.message}`);
  // Sem linha e sem código: evento de assinatura comum (a maioria). Fora.
  if (!existente && !d.codigo) return null;

  let afiliadoId: string | null = (existente as Venda | null)?.afiliado_id ?? null;
  if (!existente && d.codigo) {
    const { data: af } = await admin.from("afiliados").select("id").eq("codigo", d.codigo).maybeSingle();
    afiliadoId = (af as { id?: string } | null)?.id ?? null;
    if (!afiliadoId) { log("afiliados: código desconhecido", { codigo: d.codigo }); return { codigo: d.codigo, acao: "codigo_desconhecido" }; }
  }

  const ap = aplicarDecisao(d, (existente as Venda | null) ?? null, afiliadoId);
  if (ap.acao === "nada") return { acao: "nada", motivo: ap.motivo, tipo: d.tipo };
  if (ap.acao === "inserir") {
    const { error } = await admin.from("afiliado_vendas").upsert(ap.linha, { onConflict: "transaction_id", ignoreDuplicates: true });
    if (error) throw new Error(`afiliado_vendas insert: ${error.message}`);
    log("afiliados: venda registrada", { tipo: d.tipo, codigo: d.codigo, status: ap.linha.status, comissao: ap.linha.comissao_cents });
    return { acao: "inserir", status: ap.linha.status, comissao_cents: ap.linha.comissao_cents };
  }
  const { error } = await admin.from("afiliado_vendas").update(ap.campos).eq("id", ap.id);
  if (error) throw new Error(`afiliado_vendas update: ${error.message}`);
  log("afiliados: venda atualizada", { tipo: d.tipo, status: ap.campos.status ?? "(igual)", comissao: ap.campos.comissao_cents });
  return { acao: "atualizar", status: ap.campos.status ?? null, comissao_cents: ap.campos.comissao_cents ?? null };
}

/**
 * PORTA → CAPI DO SITE (12/10, atrás de PORTA_CAPI_TRIAL="on").
 *
 * Conta com user_metadata.porta: INITIAL_PURCHASE de teste → StartTrial; a 1ª cobrança do anual → Purchase
 * (valor em BRL). Vai pro pixel do SITE (META_PIXEL_ID/META_CAPI_TOKEN — os mesmos da CAPI de compras do
 * Cakto e do CompleteRegistration da porta-handoff), action_source "website", com fbc/fbp do clique e
 * em/external_id em SHA-256, SEM IP/UA. event_id determinístico (porta_trial_<id do evento>) e 1x por conta
 * (analytics_events porta_capi_trial / porta_capi_pago). Regras e montagem: ../_shared/porta-capi.ts.
 * Não toca em nada do resto do webhook (subscriptions, CAPI de app, TikTok, afiliados).
 */
async function capiPortaDoSite(
  admin: ReturnType<typeof createClient>,
  ev: EventoRCPorta,
  user: { id: string; email?: string | null; user_metadata?: Record<string, unknown> | null },
): Promise<void> {
  const porta = ((user.user_metadata ?? {}) as { porta?: PortaDaConta }).porta ?? null;
  const tipo = tipoDoEvento(ev);
  if (!porta || !tipo) return; // conta fora da Porta, ou evento que não interessa: sai sem consultar nada
  const pixelId = Deno.env.get("META_PIXEL_ID");
  const token = Deno.env.get("META_CAPI_TOKEN");
  if (!pixelId || !token) { log("porta capi: sem secrets"); return; }
  const { data: ja } = await admin.from("analytics_events").select("id").eq("event_name", MARCADOR[tipo]).eq("user_id", user.id).limit(1);
  const d = decidirCapiPorta({ ligado: true, ev, porta, jaEnviado: !!ja?.length });
  if (!d.manda) { log("porta capi: não manda", { motivo: d.motivo }); return; }
  const evento = await montarEventoCapiPorta({ tipo: d.tipo, ev, uid: user.id, email: user.email ?? null, porta });
  const r = await fetch(`https://graph.facebook.com/v19.0/${pixelId}/events?access_token=${token}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data: [evento] }),
  });
  const corpo = (await r.text()).slice(0, 200);
  log("porta capi", { tipo: d.tipo, ok: r.ok, status: r.status, corpo });
  // só marca quando a Meta aceitou: recusa = o próximo evento (ou reenvio) tenta de novo
  if (r.ok) {
    await admin.from("analytics_events").insert({
      user_id: user.id,
      event_name: MARCADOR[d.tipo],
      event_data: { ok: true, event_id: evento.event_id, evento: evento.event_name, valor: (evento.custom_data as { value?: number }).value ?? null, rc_tipo: ev.type ?? null },
      session_id: null,
    });
  }
}

/** O e-mail do "pagou de novo na loja" (o mesmo remetente das boas-vindas, resposta pra contato@). true = saiu. */
async function enviarAvisoLoja(para: string, assunto: string, html: string): Promise<boolean> {
  const chave = Deno.env.get("RESEND_API_KEY") ?? "";
  if (!chave) return false;
  const from = Deno.env.get("WELCOME_EMAIL_FROM") || Deno.env.get("RECOVERY_EMAIL_FROM") || "onboarding@resend.dev";
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [para], reply_to: "contato@coreaplicativo.com.br", subject: assunto, html }),
  }).catch(() => null);
  return !!r?.ok;
}

/** Chama a cobranca-recusada (ela confere o estado no RevenueCat, evita
 *  e-mail repetido e manda). Qualquer falha só vira log. */
async function avisarCobrancaRecusada(uid: string) {
  try {
    const r = await fetch(`${Deno.env.get("SUPABASE_URL") ?? ""}/functions/v1/cobranca-recusada`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ userId: uid }),
      signal: AbortSignal.timeout(15_000),
    });
    log("cobranca-recusada", { uid, status: r.status, r: (await r.text()).slice(0, 120) });
  } catch (e) {
    log("cobranca-recusada falhou", { uid, erro: String(e).slice(0, 120) });
  }
}

// ---------------------------------------------------------------------------
// Reconciliação com o RevenueCat (API v2).
//
// v2 e não v1 de propósito: a chave secreta do projeto é "sk_" v2 e a v1
// devolve 403 (code 7723) com ela. A v2 ainda é melhor pro caso — o endpoint
// /subscriptions já entrega `gives_access`, que é o veredito do próprio
// RevenueCat incluindo trial e grace period do Google.
//
// ATENÇÃO: este bloco é cópia fiel entre revenuecat-sync e revenuecat-webhook.
// As edge functions deste projeto são autocontidas (não há pasta _shared);
// ao mexer numa, mexer na outra.
// ---------------------------------------------------------------------------

const RC_API = "https://api.revenuecat.com/v2";
const PROJETO = Deno.env.get("REVENUECAT_PROJECT_ID") ?? "proj1f095041";

/** Preço em centavos por produto — a API não devolve valor em BRL.
 *  Bate com APP_PRECOS em src/lib/native-shell.ts. */
const PRODUTOS: Record<string, { billing: string; cents: number }> = {
  // v53 (16/08): app voltou a ser ASSINATURA — anual 159,90 / mensal 24,90.
  // O pré-pago Pix (downsell 19,90 → 30 dias) vem ANTES do core_mensal de
  // propósito: o match é por startsWith e "core_mensal:coremensalpix"
  // começa com "core_mensal" — na ordem errada, todo downsell Pix entraria
  // na tabela (e no Meta) como 24,90. Mesma armadilha do vitalicio_19.
  // PRÉ-PAGO: 30 dias e acabou, renovação MANUAL. Billing próprio porque
  // "monthly" fazia a tela "Meu acesso" prometer renovação automática
  // pra quem pagou 1 mês avulso no Pix — a pessoa perderia o acesso na
  // data que o app disse que ia renovar sozinho.
  "core_mensal:coremensalpix": { billing: "monthly_prepaid", cents: 1990 },
  // Pivô à vista (23/08): os 3 pré-pagos novos ANTES dos genéricos, senão o
  // startsWith grava o gift de 97,90 como 159,90 e chama à-vista de
  // assinatura recorrente (a MESMA armadilha documentada acima, ×3).
  "core_mensal:coremensalvista": { billing: "monthly_prepaid", cents: 2490 },
  "core_anual:coreanual97": { billing: "annual_prepaid", cents: 9790 },
  "core_anual:coreanualvista": { billing: "annual_prepaid", cents: 15990 },
  // 18/09 iOS: anual de R$ 97,90 com 3 dias grátis (substitui o vitalício no
  // iPhone). ANTES do genérico: "core_anual_97".startsWith("core_anual").
  core_anual_97: { billing: "annual", cents: 9790 },
  // 01/10 iOS, teste de preço (RevenueCat Experiments 50/50): braço B = R$ 69,90.
  // Sem esta linha a venda casaria "core_anual" e entraria como 159,90 — a
  // armadilha que já custou caro 4 vezes. A escolha é pela chave MAIS LONGA
  // (infoProduto), então a ordem não salva: a linha tem que existir.
  core_anual_69: { billing: "annual", cents: 6990 },
  // 17/10 iOS, preços novos (grupo de assinatura 22349268): anual R$ 119,90
  // (pode ter 3 dias grátis) e mensal R$ 19,90 (nível 2). Sem estas linhas o
  // startsWith casaria "core_anual"/"core_mensal" e gravaria 159,90 / 24,90 —
  // dinheiro errado no banco e evento errado na Meta (a armadilha de sempre).
  // Chave mais longa vence (infoProduto), mas ficam ANTES dos genéricos
  // como nas outras.
  core_anual_119: { billing: "annual", cents: 11990 },
  // 12/11 (paywall SEM teste, 1.0.26 / Android 138 — chave `paywall_teste` off): anual 99,90, mensal 34,90 e o
  // presente de saída 69,90 SEM teste. Sem estas linhas a chave mais longa seria "core_anual" (159,90) /
  // "core_mensal" (24,90). O _direto casaria core_anual_69 (6990) por sorte — fica explícito.
  // 12/11 noite (dono): o anual sem teste do iPhone é R$ 97,90 = core_anual_97_direto (o core_anual_97 tem teste preso no
  // produto). Linha própria: sem ela a chave mais longa seria "core_anual_97" — mesmo valor, mas é o produto de teste.
  core_anual_97_direto: { billing: "annual", cents: 9790 },
  core_anual_99: { billing: "annual", cents: 9990 },
  core_anual_69_direto: { billing: "annual", cents: 6990 },
  core_mensal_34: { billing: "monthly", cents: 3490 },
  core_anual: { billing: "annual", cents: 15990 },
  // "monthly" (assinatura que renova), NÃO "monthly_prepaid": é o mesmo preço
  // do pré-pago Pix (coremensalpix), mas outro produto — o evento da Meta
  // separa pelo par (cents + billing).
  core_mensal_19: { billing: "monthly", cents: 1990 },
  core_mensal: { billing: "monthly", cents: 2490 },
  // 06/08: era do produto único — compra ÚNICA do Play (não assinatura).
  // Continuam no mapa pra base que comprou vitalício (renovação de acesso,
  // restore, reembolso). 09/08: downsell 19,90 ANTES do cheio (startsWith).
  core_vitalicio_19: { billing: "lifetime", cents: 1990 },
  // 27/08 v81 (varredura pegou): o _97 tem que vir ANTES do genérico — o
  // match é startsWith e "core_vitalicio_97".startsWith("core_vitalicio") é
  // true; na ordem errada TODA venda de 97,90 entraria como 27,90 (a MESMA
  // armadilha documentada duas vezes acima, e quase cometida de novo).
  core_vitalicio_97: { billing: "lifetime", cents: 9790 }, // v81: vitalício é a oferta única
  core_vitalicio: { billing: "lifetime", cents: 2790 }, // 07/08: 27,90, espelho da web
};

// Vitalício não expira; a tabela usa period_end e o acesso compara com agora,
// então "não expira" vira uma data que nenhum de nós vai ver.
const FIM_VITALICIO = "2126-01-01T00:00:00.000Z";

// ---------------------------------------------------------------------------
// CAPI DE APP DA META (08/08).
//
// Por que sai DAQUI e não do celular: a compra do app fecha com o app
// FECHADO. A 1ª compradora real gerou o Pix na folha do Google às 16h23 e
// pagou 7h41 do dia seguinte — evento disparado pelo aparelho teria perdido
// a venda (e todo reembolso também). O servidor é o único lugar que enxerga
// o fato consumado.
//
// Dataset do APP ≠ pixel do site: são fontes de dados separadas no
// Gerenciador de Eventos, de propósito — o dono compara app × web, e juntar
// os dois num dataset só destrói a comparação.
//
// Dormente sem META_APP_DATASET_ID/META_APP_CAPI_TOKEN.
// ---------------------------------------------------------------------------
const sha256 = async (txt: string): Promise<string> => {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(txt));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
};

async function mandarCompraProMeta(
  admin: ReturnType<typeof createClient>,
  userId: string,
  email: string | null,
  cents: number,
  txId: string,
  quando: string | null,
  // família do produto ("monthly_prepaid" etc) — preço sozinho não basta
  billing: string | null = null,
) {
  const dataset = Deno.env.get("META_APP_DATASET_ID");
  const token = Deno.env.get("META_APP_CAPI_TOKEN");
  if (!dataset || !token) return;

  /* Idempotência — RESERVA ANTES DE MANDAR (10/09). O desenho antigo era
   * "lê marcador → manda → grava marcador". Só que a mesma compra chega aqui
   * por DOIS caminhos ao mesmo tempo: o webhook do RevenueCat e o
   * `revenuecat-sync` que o app chama logo depois de pagar (revenuecat.ts).
   * Os dois liam "ainda não foi", os dois mandavam, e a Meta contava 2 (e o
   * dedup dela por event_id não segurou: 434 envios pra 328 vendas em 14
   * dias, +32% de ROAS inventado; caso do dia 09/09: 3 compras no painel, 2
   * no banco). Agora cada caminho grava a SUA reserva primeiro e depois olha
   * quem chegou antes: só a reserva mais antiga (created_at, id) manda; a
   * outra se apaga e sai. Como cada um lê DEPOIS de inserir, em qualquer
   * ordem de chegada exatamente um vence. Marcador antigo (sem `estado`)
   * também conta como reserva, então venda já enviada nunca reenvia. */
  const { data: reserva, error: erroReserva } = await admin
    .from("analytics_events")
    .insert({
      user_id: userId,
      event_name: "meta_capi_app_enviado",
      event_data: { tx: txId, valor: cents / 100, estado: "enviando" },
    })
    .select("id")
    .single();
  const reservaId = (reserva as { id?: string } | null)?.id;
  if (erroReserva || !reservaId) {
    log("meta capi app: sem reserva, não manda", { msg: String(erroReserva?.message ?? "").slice(0, 120) });
    return;
  }
  const { data: primeira, error: erroEleicao } = await admin
    .from("analytics_events")
    .select("id")
    .eq("event_name", "meta_capi_app_enviado")
    .contains("event_data", { tx: txId })
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(1)
    .maybeSingle();
  const soltarReserva = async () => {
    await admin.from("analytics_events").delete().eq("id", reservaId);
  };
  if (erroEleicao || (primeira as { id?: string } | null)?.id !== reservaId) {
    // Outro caminho reservou antes (ou já enviou): esta cópia some sem mandar.
    await soltarReserva();
    return;
  }

  // Ficha do aparelho que o app deixou gravada (extinfo é obrigatório).
  const { data: dev } = await admin
    .from("analytics_events")
    .select("event_data")
    .eq("event_name", "app_device_info")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  let d = ((dev as { event_data?: Record<string, unknown> } | null)?.event_data ?? {}) as Record<string, unknown>;

  /*
   * PELA SESSÃO QUANDO O user_id NÃO ACHA (14/08) — este era o buraco.
   *
   * Desde a v48 a pessoa COMPRA ANTES DE TER CONTA: o app emite a ficha do
   * aparelho enquanto ela ainda é anônima, então a linha fica com user_id
   * NULO. A busca acima, por user_id, não achava nada; o extinfo saía sem
   * versão de SO e a Meta RECUSAVA o evento inteiro
   * ("error_subcode 2804043: informação estendida do dispositivo inválida").
   *
   * Efeito medido em 14/08: das 4 vendas do dia, 2 nunca chegaram na Meta —
   * e eram exatamente as 2 sem ficha encontrada. O cron de 15min também não
   * salvava, porque tentava e era recusado igual. As duas tinham a ficha
   * gravada o tempo todo (Android 16, Samsung, build 49) — só estava
   * pendurada na sessão anônima.
   */
  if (!Object.keys(d).length) {
    const { data: sess } = await admin
      .from("analytics_events").select("session_id").eq("user_id", userId).limit(50);
    const ids = [...new Set(((sess ?? []) as { session_id: string }[]).map((x) => x.session_id).filter(Boolean))];
    if (ids.length) {
      const { data: porSessao } = await admin
        .from("analytics_events")
        .select("event_data")
        .eq("event_name", "app_device_info")
        .in("session_id", ids)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      d = ((porSessao as { event_data?: Record<string, unknown> } | null)?.event_data ?? {}) as Record<string, unknown>;
    }
  }

  if (!Object.keys(d).length) {
    // Quem está em build anterior à v48 não emite app_device_info. O
    // webview_info (que existe desde a v37) carrega o UA — dá SO e modelo,
    // que é o que mais pesa no pareamento.
    const { data: wv } = await admin
      .from("analytics_events")
      .select("event_data")
      .eq("event_name", "webview_info")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const ua = String(((wv as { event_data?: Record<string, unknown> } | null)?.event_data ?? {}).ua ?? "");
    const m = /Android (\d+(?:\.\d+)?); ([^)]+?)(?: Build\/[^)]*)?\)/.exec(ua);
    d = m ? { os: m[1], modelo: m[2] } : {};
  }
  const s = (k: string) => String(d[k] ?? "");
  const n = (k: string) => Number(d[k] ?? 0) || 0;
  /* PLATAFORMA (06/09, entrada do iPhone em campanha). O primeiro item do
   * extinfo é o que diz à Meta de qual sistema veio o evento: "a2" Android,
   * "i2" iOS. Enquanto o iPhone não tinha campanha isso era inofensivo — sem
   * SDK não havia atribuição pra estragar. Agora estragaria: compra de iPhone
   * chegando rotulada como Android é dado ERRADO, não faltante, e a Meta
   * otimizaria em cima disso. A ficha `app_device_info` grava `plataforma`
   * desde 30/08 justamente pra este momento.
   *
   * O RESTO DO ARRAY é igual nos dois — mesma ordem, mesmos 16 campos. Só os
   * palpites de reserva mudam: num iPhone o padrão honesto não é "13"/"Android". */
  const ehIOS = s("plataforma") === "ios";
  const extinfo = [
    ehIOS ? "i2" : "a2",                     // versão do extinfo (i2 = iOS)
    s("pacote") || "br.com.coreaplicativo.app",
    s("build"),
    s("versao"),
    // A Meta RECUSA o evento inteiro se a versão do SO vier vazia (subcode
    // 2804043). Com a busca por sessão acima isso virou raro, mas quando
    // sobrar sem nada é melhor um SO aproximado do que perder a venda.
    s("os") || (ehIOS ? "18" : "13"),
    s("modelo") || (ehIOS ? "iPhone" : "Android"),
    s("locale") || "pt-BR",
    "",                                      // fuso abreviado: não temos
    "",                                      // operadora: não temos
    n("tela_l"),
    n("tela_a"),
    String(d.densidade ?? ""),
    n("nucleos"),
    0,                                       // disco total
    0,                                       // disco livre
    s("fuso") || "America/Sao_Paulo",
  ];

  const user_data: Record<string, unknown> = { external_id: await sha256(userId) };
  if (email) user_data.em = await sha256(email.trim().toLowerCase());
  // GAID (12/08): a v49 grava o ID de publicidade na ficha app_device_info.
  // Como madid, é o que casa a compra com o CLIQUE no anúncio — e-mail só
  // casa com quem a Meta conhece; o aparelho ela conhece sempre.
  const gaid = s("gaid").toLowerCase();
  if (gaid) user_data.madid = gaid;
  // anon_id (13/08): o id que a PRÓPRIA Meta gerou pro aparelho, capturado do
  // SDK. É o elo mais forte que existe pra evento de app — amarra esta compra
  // ao mesmo aparelho que ela viu clicar no anúncio, e continua valendo pra
  // quem desligou o ID de publicidade (aí o madid vem vazio).
  const anonId = s("anon_id");
  if (anonId) user_data.anon_id = anonId;

  const payload: Record<string, unknown> = {
    data: [{
      event_name: "Purchase",
      // Clamp de 6,5 dias (23/08): a conversão do trial de 7d chega aqui com
      // current_period_start = INÍCIO do trial (≥7d atrás) e a Meta recusa
      // evento com mais de 7 dias — a cobrança real de 159,90 NUNCA entrava.
      // O instante honesto da cobrança ≈ quando o cron a viu (15min de tick);
      // pra linha velha, trava em now-6,5d e o evento entra em vez de sumir.
      event_time: Math.max(
        Math.floor(new Date(quando ?? Date.now()).getTime() / 1000),
        Math.floor(Date.now() / 1000) - Math.floor(6.5 * 86400),
      ),
      event_id: txId,                        // dedup, igual ao padrão da web
      action_source: "app",
      user_data,
      app_data: {
        // Até a v48 NÃO se coletava o ID de publicidade (política de Data
        // Safety). 12/08, decisão do dono: v49 embarca o SDK da Meta e coleta
        // o GAID — quem está em build antigo (ou fez opt-out) segue sem, e o
        // pareamento cai pra e-mail/external_id.
        advertiser_tracking_enabled: !!gaid,
        application_tracking_enabled: true,
        extinfo,
      },
      custom_data: { currency: "BRL", value: cents / 100 },
    }],
  };
  // COMPRA_AVISTA (23/08, pivô à vista): evento NOVO de compra com histórico
  // LIMPO — o Purchase padrão ficou envenenado pelos reenvios ×36-50/venda de
  // 17-22/08 (bug do dedup). A campanha nova otimiza por ELE (promoted_object:
  // custom_event_type OTHER + custom_event_str "compra_avista"); o Purchase
  // segue junto pra painel/ROAS. Mesma tx, event_id próprio pro dedup da Meta.
  {
    // (este sender SÓ manda Purchase — no meta-backfill-app o bloco é gateado
    // por tipo==="purchase"; aqui `tipo` NÃO existe e usar quebraria em runtime)
    const base = (payload.data as Record<string, unknown>[])[0];
    const eventos = payload.data as Record<string, unknown>[];
    // compra_avista = TODAS as vendas, com valor no custom_data — é o evento
    // do conjunto "os 2 juntos": otimização por VALOR (a Meta pesa 159,90
    // contra 24,90 sozinha quando o conjunto maximiza valor de conversão).
    eventos.push({ ...base, event_name: "compra_avista", event_id: `${txId}_av` });
    // Eventos POR PLANO (23/08, pedido do dono): campanha do mensal otimiza
    // por compra_mensal, a do anual por compra_anual — sem depender da Meta
    // separar por valor. Classificação pelo PREÇO do catálogo à vista
    // (mensal 19,90/24,90 · anual 97,90/159,90); valor fora do catálogo
    // (vitalício legado dos APKs antigos) fica só nos eventos de cima.
    //
    // UM EVENTO POR PREÇO (26/08). Antes `compra_anual` somava 97,90 E 159,90,
    // e `compra_mensal` somava 19,90 E 24,90 — a Meta via os dois como a mesma
    // conversão e não tinha como lançar mais por um ticket 64% maior. Pior no
    // nosso caso: o presente de 97,90 converte mais fácil, então a campanha
    // aprenderia a caçar quem compra o BARATO. Agora cada preço tem nome
    // próprio e o conjunto escolhe o que quer maximizar.
    //
    // PREÇO SOZINHO NÃO IDENTIFICA O PRODUTO (26/08). O vitalício R$ 19,90 dos
    // APKs antigos tem o MESMO valor do coremensalpix — sem checar o tipo, uma
    // venda vitalícia entrava como `compra_mensal_pix` e envenenava justamente
    // o sinal que a gente está construindo. Por isso o par (cents + billing).
    //
    // E UM COMBINADO POR FAMÍLIA (26/08). Separar por preço deixa cada evento
    // com sinal curto demais: mensal ficou 24 (24,90) e 5 (19,90). O
    // `compra_mensal_geral` dispara nos DOIS e junta os 29 — é ele que um
    // conjunto de anúncios usa pra otimizar "vendeu um mês", sem se importar
    // se foi cheio ou resgate. Os por preço continuam existindo pra leitura.
    const MENSAL_GERAL = { evento: "compra_mensal_geral", sufixo: "mg" };
    const PRECOS: Record<number, { evento: string; sufixo: string; aceita: string[]; junto?: { evento: string; sufixo: string } }> = {
      1990:  { evento: "compra_mensal_pix", sufixo: "mp",  aceita: ["monthly_prepaid"], junto: MENSAL_GERAL },
      2490:  { evento: "compra_mensal",     sufixo: "m",   aceita: ["monthly_prepaid", "monthly"], junto: MENSAL_GERAL },
      6990:  { evento: "compra_anual_69",   sufixo: "a69", aceita: ["annual"] }, // 01/10: braço B do teste de preço do iPhone (core_anual_69)
      9790:  { evento: "compra_anual_97",   sufixo: "a97", aceita: ["annual_prepaid", "annual"] }, // 18/09: + anual iOS (core_anual_97)
      11990: { evento: "compra_anual_119",  sufixo: "a119", aceita: ["annual"] }, // 17/10: anual novo do iPhone (core_anual_119)
      15990: { evento: "compra_anual",      sufixo: "a",   aceita: ["annual_prepaid", "annual"] },
    };
    // v81 (27/08): vitalício herói tem evento por plano PRÓPRIO — o par
    // (9790, "lifetime") NÃO pode cair no compra_anual_97 (produto diferente
    // com a mesma etiqueta de preço) nem sair só como Purchase genérico.
    const VITALICIOS: Record<number, { evento: string; sufixo: string; aceita: string[]; junto?: { evento: string; sufixo: string } }> = {
      9790: { evento: "compra_vitalicio_97", sufixo: "v97", aceita: ["lifetime"] },
    };
    // 17/10: o MENSAL do iPhone de R$ 19,90 (core_mensal_19, assinatura que
    // renova = billing "monthly") tem o MESMO preço do pré-pago Pix (1990,
    // "monthly_prepaid") — e o PRECOS é por preço. Mesma saída do vitalício:
    // mapa próprio escolhido pelo billing. Sem isto ele sairia só como
    // Purchase genérico; pondo "monthly" no aceita do 1990, viraria
    // compra_mensal_pix e misturaria os dois sinais. Junta no
    // compra_mensal_geral como o mensal de 24,90 ("vendeu um mês").
    const MENSAIS: Record<number, { evento: string; sufixo: string; aceita: string[]; junto?: { evento: string; sufixo: string } }> = {
      1990: { evento: "compra_mensal_19", sufixo: "m19", aceita: ["monthly"], junto: MENSAL_GERAL },
    };
    const achado = billing === "lifetime" ? VITALICIOS[cents]
      : (billing === "monthly" && MENSAIS[cents]) || PRECOS[cents];
    const porPlano = achado && billing && achado.aceita.includes(billing) ? achado : null;
    if (porPlano) {
      eventos.push({ ...base, event_name: porPlano.evento, event_id: `${txId}_${porPlano.sufixo}` });
      if (porPlano.junto) eventos.push({ ...base, event_name: porPlano.junto.evento, event_id: `${txId}_${porPlano.junto.sufixo}` });
    }
  }
  const teste = Deno.env.get("META_APP_TEST_EVENT_CODE");
  if (teste) payload.test_event_code = teste;

  try {
    const r = await fetch(`https://graph.facebook.com/v21.0/${dataset}/events?access_token=${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const corpo = await r.text();
    log("meta capi app", { ok: r.ok, status: r.status, corpo: corpo.slice(0, 200) });
    if (r.ok) {
      await admin
        .from("analytics_events")
        .update({ event_data: { tx: txId, valor: cents / 100, estado: "enviado" } })
        .eq("id", reservaId);
    } else {
      // A Meta recusou: solta a reserva pra o próximo caminho tentar de novo.
      await soltarReserva();
    }
  } catch (e) {
    log("meta capi app ERRO", { msg: String(e).slice(0, 150) });
    try { await soltarReserva(); } catch { /* sem rede: a reserva fica e o sync não reenvia — melhor que duplicar */ }
  }
}

/**
 * TikTok Events API (09/08; GAID 16/08) — mesma ideia do mandarCompraProMeta:
 * manda a compra pro TikTok DEPOIS que o Google confirmou o pagamento. Mesma
 * divisão de trabalho da Meta: o SDK do TikTok embarcado no app (v55) manda
 * SÓ instalação/abertura; a compra sai DAQUI porque pode fechar com o app
 * fechado (folha/Pix paga depois) e porque o dedup por tx vive no servidor.
 *
 * AVISO DE CONFIANÇA: montei este payload cruzando a documentação do TikTok
 * for Business (blog do endpoint consolidado) com integrações de terceiros
 * (Apphud, Stape, Tealium) — o portal oficial (business-api.tiktok.com) é
 * uma SPA que não dá pra ler direto. O endpoint, `event_source`/
 * `event_source_id` e o nome do evento ("CompletePayment") saíram
 * confirmados em mais de uma fonte independente; o formato exato de
 * `user`/`properties` é o melhor palpite seguindo o padrão do Meta CAPI
 * ao lado. Só confia nisso depois de ver UM evento de teste chegar certo
 * no Events Manager — mesma regra do catálogo: causa provada, não suposta.
 */
async function mandarCompraProTikTok(
  admin: ReturnType<typeof createClient>,
  userId: string,
  _email: string | null,
  cents: number,
  txId: string,
  quando: string | null,
  ehTrial = false,
) {
  // CANAL QUE FUNCIONA (provado 19/08 com code 0 — 5 StartTrials reais): o
  // app foi migrado pra rede de autoatribuição (SAN) e NÃO tem token de
  // Events API — a tela Configurações do Events Manager manda "usar o
  // segredo do app para autorizar seu app como origem do evento". Endpoint
  // do SDK (v1.2/app/batch) com Access-Token = SEGREDO do app (o mesmo
  // tiktokAppSecret do key.properties). Caminhos MORTOS, não insistir:
  // v1.3/event/track = 40001 com o token do pixel web, 40105 com o segredo.
  const ttAppId = Deno.env.get("TIKTOK_APP_ID");
  const segredo = Deno.env.get("TIKTOK_APP_SECRET");
  if (!ttAppId || !segredo) return;

  // Dedup SEM filtro de user_id: os 5 StartTrials de 19/08 saíram por script
  // one-off e o marcador deles não tem user_id — filtrar por user_id os
  // ignoraria e reenviaria tudo.
  const marcador = ehTrial ? "tiktok_trial_enviado" : "tiktok_capi_app_enviado";
  const { data: jaFoi, error: erroJaFoi } = await admin
    .from("analytics_events")
    .select("id")
    .eq("event_name", marcador)
    .contains("event_data", { tx: txId })
    .limit(2);
  // maybeSingle() com marcador DUPLICADO devolvia erro (PGRST116) que era
  // ignorado -> data null -> reenvio ETERNO a cada cron (caso real 17-19/08:
  // meta_capi_app_enviado x96/dia). Na duvida (erro OU 1+ marcador), NAO reenvia.
  if (erroJaFoi || (jaFoi?.length ?? 0) > 0) return;

  // GAID CRU (≠ Events API, que pedia SHA-256): este canal é o do SDK, e o
  // gaid cru é o que casa o evento com o clique no anúncio. Sem gaid não
  // envia — evento órfão não atribui e só suja o relatório.
  let gaid = "";
  const { data: devTt } = await admin
    .from("analytics_events").select("event_data")
    .eq("event_name", "app_device_info").eq("user_id", userId)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  gaid = String(((devTt as { event_data?: Record<string, unknown> } | null)?.event_data ?? {}).gaid ?? "").toLowerCase();
  if (!gaid) {
    const { data: sessTt } = await admin
      .from("analytics_events").select("session_id").eq("user_id", userId).limit(50);
    const idsTt = [...new Set(((sessTt ?? []) as { session_id: string | null }[]).map((x) => x.session_id).filter(Boolean))];
    if (idsTt.length) {
      const { data: porSessaoTt } = await admin
        .from("analytics_events").select("event_data")
        .eq("event_name", "app_device_info").in("session_id", idsTt)
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      gaid = String(((porSessaoTt as { event_data?: Record<string, unknown> } | null)?.event_data ?? {}).gaid ?? "").toLowerCase();
    }
  }
  if (!gaid) {
    log("tiktok sem gaid, nao envia", { tx: txId });
    return;
  }

  const payload = {
    app_id: "br.com.coreaplicativo.app",
    tiktok_app_id: ttAppId,
    batch: [{
      type: "track",
      event: ehTrial ? "StartTrial" : "CompletePayment",
      timestamp: new Date(quando ?? Date.now()).toISOString(),
      event_id: txId, // dedup do lado do TikTok (48h) além do marcador acima
      context: {
        app: { id: "br.com.coreaplicativo.app", name: "CORE APP: organize sua vida", namespace: "br.com.coreaplicativo.app", version: "1.0.62" },
        device: { platform: "Android", gaid },
        locale: "pt_BR",
        user_agent: "tiktok-business-android-sdk/1.7.0",
        user: {},
      },
      // StartTrial com o VALOR DO PLANO (20/08): mesmo racional da Meta —
      // valor de evento não é receita no painel, é sinal pra otimização por
      // valor distinguir anual (159,90) de mensal (24,90).
      properties: { currency: "BRL", value: cents / 100 },
    }],
  };

  try {
    const r = await fetch("https://business-api.tiktok.com/open_api/v1.2/app/batch/", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Access-Token": segredo },
      body: JSON.stringify(payload),
    });
    const corpo = await r.text();
    log("tiktok app batch", { ok: r.ok, status: r.status, corpo: corpo.slice(0, 300) });
    // O TikTok pode responder HTTP 200 com `code` de erro no corpo — o
    // marcador só nasce com code:0, senão a venda seria dada como entregue
    // sem nunca ter chegado.
    let codeTt = -1;
    try { codeTt = JSON.parse(corpo)?.code ?? -1; } catch { /* corpo não-JSON */ }
    if (r.ok && codeTt === 0) {
      await admin.from("analytics_events").insert({
        user_id: userId,
        event_name: marcador,
        event_data: { tx: txId, valor: cents / 100, canal: "app_batch_v12" },
      });
    }
  } catch (e) {
    log("tiktok app batch ERRO", { msg: String(e).slice(0, 150) });
  }
}

const infoProduto = (storeId: string | null | undefined) => {
  const id = storeId ?? "";
  // 24/09: a chave MAIS LONGA que casa, não a primeira da lista. A ordem do
  // mapa já custou caro 4 vezes (vitalicio_19, vitalicio_97, pré-pagos e o
  // core_anual_97 do iPhone — que faltava no mapa do sync e gravava todo
  // teste anual como R$ 159,90, mandado assim pra Meta).
  const chave = Object.keys(PRODUTOS).filter((k) => id.startsWith(k)).sort((a, b) => b.length - a.length)[0];
  return chave ? PRODUTOS[chave] : { billing: "unknown", cents: null as number | null };
};

async function rcGet(path: string, secret: string): Promise<any | null> {
  const r = await fetch(`${RC_API}/projects/${PROJETO}${path}`, {
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
  });
  if (r.status === 404) return null; // cliente que o RevenueCat nunca viu
  if (!r.ok) throw new Error(`RevenueCat ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return await r.json();
}

// A subscription vem com o id INTERNO do produto (prod…), não com core_anual.
// Cache por instância da function — a lista muda de ano em ano.
let mapaProdutos: Record<string, string> | null = null;
async function storeIdDoProduto(prodId: string, secret: string): Promise<string> {
  if (!mapaProdutos) {
    const lista = await rcGet("/products", secret);
    mapaProdutos = {};
    for (const p of lista?.items ?? []) mapaProdutos[p.id] = p.store_identifier ?? p.display_name ?? "";
  }
  return mapaProdutos[prodId] ?? "";
}

async function reconciliarRevenueCat(
  admin: ReturnType<typeof createClient>,
  userId: string,
  email: string | null
): Promise<{ subscribed: boolean; reason?: string; product?: string | null; expires?: string | null }> {
  const secret = Deno.env.get("REVENUECAT_SECRET_KEY") ?? "";
  if (!secret) throw new Error("REVENUECAT_SECRET_KEY não configurada");

  const resp = await rcGet(`/customers/${encodeURIComponent(userId)}/subscriptions`, secret);
  const assinaturas: any[] = resp?.items ?? [];

  // gives_access é o veredito do RevenueCat: cobre trial, grace period do
  // Google e cancelamento com período pago ainda em aberto.
  const vivas = assinaturas.filter((s) => s?.gives_access === true);

  /*
   * COMPRA ÚNICA (06/08, core_vitalicio): o RevenueCat NÃO lista compra
   * única em /subscriptions — ela mora em /purchases. Sem este bloco, quem
   * comprasse o vitalício pagava e ficava sem acesso: o sync via zero
   * assinaturas vivas e ainda cairia no ramo que cancela linha da loja.
   */
  // Leitura que falhou não é "não comprou nada": o `lido.ok` separa as duas coisas lá embaixo, na hora de cortar
  const lido = await rcGet(`/customers/${encodeURIComponent(userId)}/purchases`, secret).then((lista) => ({ ok: true, lista }), () => ({ ok: false, lista: null }));
  const compras: any[] = (lido.lista?.items ?? []).filter(
    (p: any) => !p?.revoked_at && p?.status !== "refunded"
  );
  const vitalicias: { id: string; inicio: string | null; storeId: string }[] = [];
  for (const p of compras) {
    const storeId = await storeIdDoProduto(p.product_id ?? "", secret);
    if (!storeId.startsWith("core_vitalicio")) continue;
    vitalicias.push({
      id: p.id || `rcp:${userId}`,
      inicio: p.purchased_at ? new Date(p.purchased_at).toISOString() : null,
      // 09/08: 27,90 ou 19,90 (downsell) — o valor sai do produto.
      storeId,
    });
  }

  // REGRA DE OURO: esta função só mexe em linha DA LOJA (payment_method =
  // play_store). Vitalício do Pix, Cakto, cortesia — nada disso é problema
  // dela. Sem essa trava, um sync mal-humorado rebaixaria quem pagou na web.
  if (!vivas.length && !vitalicias.length) {
    // 25/12: a RevenueCat falhou ao mostrar as compras. Cortar aqui tirava o vitalício de quem pagou, até a próxima conferência.
    // Com o erro o acesso fica como está: o aviso da loja é mandado de novo, e o app confere na próxima vez que abrir.
    if (!lido.ok) throw new Error("RevenueCat: compras ilegíveis, o acesso fica como está");
    const { data: linhas } = await admin
      .from("subscriptions")
      .select("id")
      .eq("user_id", userId)
      .eq("payment_method", "play_store")
      .neq("status", "canceled");
    if (linhas?.length) {
      await admin
        .from("subscriptions")
        .update({ status: "canceled" })
        .eq("user_id", userId)
        .eq("payment_method", "play_store")
        .neq("status", "canceled");
      return { subscribed: false, reason: "expirou" };
    }
    return { subscribed: false, reason: resp ? "sem_entitlement" : "sem_registro" };
  }

  // Grava TODAS as assinaturas vivas, não só a melhor. Uma pessoa pode ter
  // mais de uma ao mesmo tempo no RevenueCat — é o que acontece no upgrade
  // mensal→anual, que abre uma assinatura NOVA e encerra a antiga. Gravando
  // só a melhor, a linha da antiga ficava "active" pra sempre: o acesso até
  // ficava certo (o check-subscription pega a de fim mais distante), mas o
  // /admin contava dois assinantes onde existe um. Visto de verdade em
  // 25/07 — duas assinaturas no RC, só uma renovou na nossa tabela.
  const idsVivos: string[] = [];
  let melhor: { fim: string | null; prod: string } | null = null;

  for (const v of vitalicias) {
    idsVivos.push(v.id);
    const centsVitalicio = infoProduto(v.storeId).cents ?? 2790;
    const { error } = await admin.from("subscriptions").upsert(
      {
        user_id: userId,
        status: "active",
        plan: "app",
        billing_period: "lifetime",
        payment_method: "play_store",
        customer_email: email,
        amount_cents: centsVitalicio,
        current_period_start: v.inicio,
        current_period_end: FIM_VITALICIO,
        revenuecat_subscription_id: v.id,
      },
      { onConflict: "revenuecat_subscription_id" }
    );
    if (error) throw new Error(`upsert vitalício falhou: ${error.message}`);
    melhor = { fim: FIM_VITALICIO, prod: v.storeId };
    await mandarCompraProMeta(admin, userId, email, centsVitalicio, v.id, v.inicio, infoProduto(v.storeId).billing);
    await mandarCompraProTikTok(admin, userId, email, centsVitalicio, v.id, v.inicio);
  }

  for (const s of vivas) {
    const fim: number | null = s.current_period_ends_at ?? s.ends_at ?? null;
    const fimISO = fim ? new Date(fim).toISOString() : null;
    const storeId = await storeIdDoProduto(s.product_id ?? "", secret);
    const { billing, cents } = infoProduto(storeId);
    const rcId = s.id || `rc:${userId}`;
    idsVivos.push(rcId);

    // UPSERT pela chave natural, não insert/update lido antes: o sync do app e
    // o webhook chegam quase juntos (no 1º teste real, 214 ms de diferença) e
    // os dois viam "não existe linha" → duas assinaturas pro mesmo assinante.
    // Com índice único em revenuecat_subscription_id quem resolve a corrida é
    // o Postgres.
    const payload = {
      user_id: userId,
      status: "active",
      plan: "app",
      billing_period: billing,
      payment_method: "play_store",
      customer_email: email,
      amount_cents: cents,
      // starts_at é a data da compra ORIGINAL e não muda em renovação, então
      // pode ser reescrito à vontade sem bagunçar relatório de coorte.
      current_period_start: s.starts_at ? new Date(s.starts_at).toISOString() : null,
      current_period_end: fimISO,
      revenuecat_subscription_id: rcId,
    };
    const { error } = await admin
      .from("subscriptions")
      .upsert(payload, { onConflict: "revenuecat_subscription_id" });
    if (error) throw new Error(`upsert falhou: ${error.message}`);

    if (!melhor || fimISO === null || (melhor.fim !== null && fimISO > melhor.fim)) {
      melhor = { fim: fimISO, prod: storeId || (s.product_id ?? "") };
    }
  }

  // Encerra linha da loja que o RevenueCat não reconhece mais. Só as que já
  // venceram: uma linha com fim no futuro pode ter acabado de ser criada por
  // um sync concorrente que este retrato do RC ainda não enxergava, e
  // cancelá-la tiraria acesso de quem pagou agora.
  const agora = Date.now();
  const { data: sobras } = await admin
    .from("subscriptions")
    .select("id, revenuecat_subscription_id, current_period_end")
    .eq("user_id", userId)
    .eq("payment_method", "play_store")
    .neq("status", "canceled");
  const mortas = (sobras ?? []).filter(
    (l: any) =>
      !idsVivos.includes(l.revenuecat_subscription_id ?? "") &&
      (!l.current_period_end || new Date(l.current_period_end).getTime() <= agora)
  );
  if (mortas.length) {
    await admin
      .from("subscriptions")
      .update({ status: "canceled" })
      .in("id", mortas.map((l: any) => l.id));
    log("linhas obsoletas encerradas", { userId, quantas: mortas.length });
  }

  return { subscribed: true, product: melhor?.prod ?? null, expires: melhor?.fim ?? null };
}
