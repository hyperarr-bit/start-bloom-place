import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { liberarPix, resolverColisao, trocarEmailAdmin } from "../_shared/admin-acoes-suporte.ts";
import { COLUNAS_DECISAO, decidirGrantPix, mensalStripeVivo, type LinhaAssinatura } from "../_shared/linha-pix.ts";
import { avisarMensalStripeComVitalicio } from "../_shared/landing-travas.ts";
import { VALIDADE_MS, gerarCodigo, hashCodigo } from "../_shared/porta-handoff.ts";
import { linkDeReserva, linkDoApp } from "../_shared/email-porta.ts";

/**
 * Operações de SUPORTE do dono (17/07). Primeira: trocar o e-mail de login de
 * uma cliente que perdeu o acesso à caixa antiga. Via GoTrue admin
 * (updateUserById) — mantém auth.users + identities coerentes, coisa que
 * UPDATE na mão não faz. Só a conta interna do dono pode chamar.
 *
 * POST { action: "trocar_email", de, para }  → de = e-mail atual OU id da conta;
 *   para = e-mail novo. Auth (users + identity) + perfil + assinatura. Sem e-mail ao cliente.
 * POST { action: "transferir_pix", deUid, paraUid }
 *   ou { pedido | orderId | paymentId, email } ou { deUid, email, pedido? }
 *   → o Pix já pago vai pra esse e-mail. Sem conta, cria uma (sem e-mail).
 *     Sem a linha, regrava a oferta daquele pedido. Sem e-mail ao cliente.
 * POST { action: "resolver_email", modo, quemFica, quemSai, email, confirmar }
 *   → duas contas no mesmo e-mail: libera o e-mail ou move o acesso. Sem e-mail ao cliente.
 * POST { action: "status", email }           → uid/e-mail/assinatura (conferência)
 * POST { action: "link_de_acesso", email | uid } → código de uso único (24 h) e os links
 *   core://entrar?h=… e /abrir?h=… pra quem não recebe o código de 8 dígitos. Sem e-mail ao cliente.
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const ADMIN_EMAILS = ["jv20101958@gmail.com", "hyperarr@gmail.com"];

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { headers: { ...corsHeaders, "Content-Type": "application/json" }, status });

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const url = Deno.env.get("SUPABASE_URL") ?? "";
    const anon = createClient(url, Deno.env.get("SUPABASE_ANON_KEY") ?? "");
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", { auth: { persistSession: false } });

    const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
    const { data: authData } = await anon.auth.getUser(token);
    const caller = authData?.user?.email?.toLowerCase() ?? "";
    if (!ADMIN_EMAILS.includes(caller)) return json({ error: "forbidden" }, 403);

    const body = await req.json().catch(() => ({}));
    const action = String(body.action ?? "");

    // acha o uid por e-mail: subscriptions primeiro (barato), senão pagina o GoTrue
    const acharUid = async (email: string): Promise<string | null> => {
      const alvo = email.toLowerCase();
      const { data: sub } = await admin.from("subscriptions")
        .select("user_id").ilike("customer_email", alvo).maybeSingle();
      if (sub?.user_id) return sub.user_id as string;
      for (let page = 1; page <= 200; page++) {
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
        if (error) throw error;
        const hit = data.users.find((u) => (u.email ?? "").toLowerCase() === alvo);
        if (hit) return hit.id;
        if (data.users.length < 1000) break;
      }
      return null;
    };

    /* ACHAR POR NOME (19/09). Caso real: cliente entrou com "Sign in with Apple"
     * escondendo o e-mail — a conta ficou com um @privaterelay.appleid.com que
     * ela não sabe de cor, e o print veio ilegível. O nome que a Apple entrega
     * no primeiro login mora no user_metadata; procurar por ele é o único
     * jeito de achar a conta sem pedir o e-mail de relay pra ela. Devolve só
     * uid, domínio e datas — o e-mail inteiro fica no servidor. */
    if (action === "achar_por_nome") {
      const nome = String(body.nome ?? "").trim().toLowerCase();
      if (nome.length < 3) return json({ error: "nome curto" }, 400);
      const achados: Record<string, unknown>[] = [];
      for (let page = 1; page <= 200; page++) { // para sozinho na última página
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
        if (error || !data.users.length) break;
        for (const u of data.users) {
          const m = (u.user_metadata ?? {}) as Record<string, unknown>;
          const nomes = [m.full_name, m.name, m.display_name, m.nome].map((x) => String(x ?? "").toLowerCase()).filter(Boolean);
          if (nomes.some((n) => n.includes(nome))) {
            achados.push({ uid: u.id, dominio: (u.email ?? "").split("@")[1] ?? "", nomeMascarado: nomes[0].split(" ").map((w, i) => (i ? w[0] + "." : w)).join(" "), criado: u.created_at, ultimoLogin: u.last_sign_in_at, provedor: (u.app_metadata as Record<string, unknown> | undefined)?.provider ?? "" });
          }
        }
        if (data.users.length < 1000) break;
      }
      return json({ achados });
    }

    /* E-MAIL AVULSO (22/09). Pra falar com quem NÃO abriu chamado (caso: quem
     * cancelou pelo fluxo do app deixando um motivo). Mesmo embrulho do
     * "responder" — e-mail resolvido pelo uid/e-mail no servidor, "Oi, Nome!"
     * e assinatura — mas não toca em support_tickets.
     * POST { action: "email_livre", uid | email, assunto, texto } */
    if (action === "email_livre") {
      const texto = String(body.texto ?? "").trim();
      const assunto = String(body.assunto ?? "").trim() || "CORE — sobre a sua conta";
      if (texto.length < 5) return json({ error: "texto curto" }, 400);
      const alvo = String(body.uid ?? "") || (body.email ? await acharUid(String(body.email)) : null);
      if (!alvo) return json({ error: "usuario_nao_encontrado" }, 404);
      const { data: u } = await admin.auth.admin.getUserById(alvo);
      const email = u?.user?.email ?? null;
      if (!email) return json({ error: "sem_email" }, 400);
      const meta = (u?.user?.user_metadata ?? {}) as Record<string, unknown>;
      const nome = String(meta.full_name ?? meta.name ?? meta.display_name ?? "").trim().split(" ")[0] || "";
      const resendKey = Deno.env.get("RESEND_API_KEY") ?? "";
      if (!resendKey) return json({ error: "sem_resend" }, 503);
      const from = Deno.env.get("WELCOME_EMAIL_FROM") || "onboarding@resend.dev";
      const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c] ?? c));
      const paragrafos = texto.split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px">${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
      const html =
        `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:15px;line-height:1.55;color:#1c1917;max-width:560px">` +
        `<p style="margin:0 0 14px">Oi${nome ? `, ${esc(nome)}` : ""}!</p>` + paragrafos +
        `<p style="margin:0 0 6px">Um abraço,<br>Equipe CORE</p>` +
        `<p style="margin:0;color:#78716c;font-size:13px">Pode responder este e-mail que a gente lê.</p></div>`;
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST", headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: [email], reply_to: "contato@coreaplicativo.com.br", subject: assunto, html }),
      });
      if (!r.ok) return json({ error: `resend_${r.status}`, detalhe: (await r.text().catch(() => "")).slice(0, 200) }, 502);
      await admin.from("analytics_events").insert({ user_id: alvo, event_name: "email_livre_enviado", event_data: { assunto, chars: texto.length } }).then(() => {}, () => {});
      return json({ ok: true, para: email.split("@")[1] ?? "", nome: nome ? "ok" : "sem_nome" });
    }

    /* RESPONDER UM CHAMADO (22/09). O "Responder" do /admin abria o mailto do
     * dono e nada ficava registrado — o painel não sabia o que já tinha sido
     * respondido. Agora a resposta sai daqui pelo Resend, com o e-mail da
     * conta do chamado (nunca digitado — o servidor resolve pelo user_id),
     * e fica gravada no próprio chamado (resposta/respondido_em) + resolvido.
     * POST { action: "responder", id, texto } → { ok, para: "dominio" } */
    if (action === "responder") {
      const id = String(body.id ?? "").trim();
      const texto = String(body.texto ?? "").trim();
      if (!id) return json({ error: "id" }, 400);
      if (texto.length < 5) return json({ error: "texto curto" }, 400);
      const { data: t } = await admin.from("support_tickets").select("id, user_id, source, message, status").eq("id", id).maybeSingle();
      if (!t) return json({ error: "chamado não encontrado" }, 404);
      const { data: u } = await admin.auth.admin.getUserById(t.user_id as string);
      const email = u?.user?.email ?? null;
      if (!email) return json({ error: "sem_email" }, 400);
      const meta = (u?.user?.user_metadata ?? {}) as Record<string, unknown>;
      const nomeCompleto = String(meta.full_name ?? meta.name ?? meta.display_name ?? "").trim();
      const nome = nomeCompleto.split(" ")[0] || "";
      const resendKey = Deno.env.get("RESEND_API_KEY") ?? "";
      if (!resendKey) return json({ error: "sem_resend" }, 503);
      const from = Deno.env.get("WELCOME_EMAIL_FROM") || "onboarding@resend.dev";
      const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c] ?? c));
      const tipo = String(t.source ?? "");
      const assunto = tipo === "app_sugestao" ? "CORE — sobre a sua sugestão" : tipo === "app_erro" ? "CORE — sobre o erro que você relatou" : "CORE — sobre a sua dúvida";
      const original = String(t.message ?? "").split("———— diagnóstico")[0].replace(/^\[[^\]]+\]\s*/, "").trim();
      const paragrafos = texto.split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px">${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
      const html =
        `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:15px;line-height:1.55;color:#1c1917;max-width:560px">` +
        `<p style="margin:0 0 14px">Oi${nome ? `, ${esc(nome)}` : ""}!</p>` + paragrafos +
        `<p style="margin:0 0 6px">Um abraço,<br>Equipe CORE</p>` +
        `<p style="margin:0 0 22px;color:#78716c;font-size:13px">Pode responder este e-mail que a gente lê.</p>` +
        (original ? `<blockquote style="border-left:3px solid #d6d3d1;margin:0;padding:2px 0 2px 12px;color:#78716c;font-size:13px;white-space:pre-wrap">${esc(original)}</blockquote>` : "") +
        `</div>`;
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: [email], reply_to: "contato@coreaplicativo.com.br", subject: assunto, html }),
      });
      if (!r.ok) {
        const detalhe = await r.text().catch(() => "");
        return json({ error: `resend_${r.status}`, detalhe: detalhe.slice(0, 200) }, 502);
      }
      const agora = new Date().toISOString();
      const { error: uErr } = await admin.from("support_tickets")
        .update({ resposta: texto, respondido_em: agora, status: "resolved", resolved_at: agora }).eq("id", id);
      if (uErr) return json({ ok: true, enviado: true, aviso: `enviado, mas não gravou: ${uErr.message}` });
      await admin.from("analytics_events").insert({
        user_id: t.user_id, event_name: "support_ticket_answered",
        event_data: { ticket_id: id, source: tipo, chars: texto.length },
      }).then(() => {}, () => {});
      return json({ ok: true, para: email.split("@")[1] ?? "", nome: nome ? "ok" : "sem_nome" });
    }

    if (action === "status") {
      const email = String(body.email ?? "").trim().toLowerCase();
      const uid = await acharUid(email);
      if (!uid) return json({ found: false });
      const { data: u } = await admin.auth.admin.getUserById(uid);
      const { data: sub } = await admin.from("subscriptions")
        .select("status, plan, customer_email, current_period_start").eq("user_id", uid).maybeSingle();
      // só NOMES + updated_at (nunca o conteúdo) — o updated_at diagnostica
      // "parou de salvar quando?" sem expor dado da pessoa (23/07, caso Daniela)
      const { data: dados } = await admin.from("user_data")
        .select("key, updated_at").eq("user_id", uid).order("updated_at", { ascending: false }).limit(100);
      const keys = (dados ?? []).map((r: { key: string; updated_at: string }) => `${r.key} @ ${r.updated_at}`);
      return json({ found: true, uid, email: u?.user?.email, lastSignIn: u?.user?.last_sign_in_at, sub, userDataRows: keys.length, keys });
    }

    /* LINK DE ACESSO (12/11). Cliente que pagou e não recebe o código de 8 dígitos
     * (e-mail que não chega): gera o MESMO código de uso único da Porta
     * (porta_handoff, 24 h, 1 uso) pra conta dela e devolve os dois links — o do
     * app (core://entrar?h=…, abre já logado) e o de reserva no site (/abrir?h=…).
     * Não manda e-mail: o suporte manda pelo Gmail. Invalida os códigos anteriores
     * não usados da conta, igual ao "criar" do porta-handoff. Assinante já logado
     * em outra conta no aparelho não é trocado (regra do app). */
    if (action === "link_de_acesso") {
      const email = String(body.email ?? "").trim().toLowerCase();
      const uid = String(body.uid ?? "") || (email ? await acharUid(email) : null);
      if (!uid) return json({ error: "usuario_nao_encontrado" }, 404);
      const { data: u } = await admin.auth.admin.getUserById(uid);
      if (!u?.user) return json({ error: "usuario_nao_encontrado" }, 404);
      if (!u.user.email) return json({ error: "sem_email" }, 400);

      const agora = new Date();
      await admin.from("porta_handoff")
        .update({ usado_em: agora.toISOString(), usado_por: "substituido" })
        .eq("user_id", uid).is("usado_em", null);
      const expira = new Date(agora.getTime() + VALIDADE_MS).toISOString();
      for (let i = 0; i < 3; i++) {
        const codigo = gerarCodigo();
        const { error } = await admin.from("porta_handoff").insert({
          codigo_hash: await hashCodigo(codigo), user_id: uid, expira_em: expira,
        });
        if (!error) {
          console.log(`[ADMIN-SUPORTE] link_de_acesso ${uid} por ${caller}`);
          await admin.from("analytics_events").insert({
            user_id: uid, event_name: "admin_link_de_acesso", event_data: { por: caller, expira_em: expira },
          }).then(() => {}, () => {});
          return json({ ok: true, uid, link_app: linkDoApp(codigo), link_site: linkDeReserva(codigo), expira_em: expira });
        }
        if (error.code !== "23505") return json({ error: `gravar: ${error.message}` }, 500);
      }
      return json({ error: "gravar" }, 500);
    }

    // Caso "cliente criou conta nova com o e-mail desejado": deleta a CASCA
    // (sem assinatura, uid confirmado pelo chamador) e renomeia a conta PAGA
    // pro e-mail novo — assinatura, dados e senha ficam onde sempre estiveram.
    if (action === "absorver") {
      const de = String(body.de ?? "").trim().toLowerCase();
      const para = String(body.para ?? "").trim().toLowerCase();
      const confirmarUid = String(body.confirmarUid ?? "");
      const uidPago = await acharUid(de);
      const uidCasca = await acharUid(para);
      if (!uidPago) return json({ error: "origem_nao_encontrada" }, 404);
      if (!uidCasca) return json({ error: "casca_nao_encontrada" }, 404);
      if (uidCasca !== confirmarUid) return json({ error: "confirmarUid_nao_bate", uidCasca }, 409);
      const { data: subCasca } = await admin.from("subscriptions")
        .select("id").eq("user_id", uidCasca).maybeSingle();
      if (subCasca) return json({ error: "casca_tem_assinatura_abortando" }, 409);

      // NADA é deletado: a casca vai pra um alias +casca (reversível) só pra
      // liberar o e-mail; a conta PAGA assume o e-mail novo.
      const [local, dominio] = para.split("@");
      const alias = `${local}+casca${Date.now()}@${dominio}`;
      const park = await admin.auth.admin.updateUserById(uidCasca, { email: alias, email_confirm: true });
      if (park.error) return json({ error: `parquear_casca: ${park.error.message}` }, 500);

      const { data: upd, error } = await admin.auth.admin.updateUserById(uidPago, { email: para, email_confirm: true });
      if (error) return json({ error: `rename: ${error.message}`, cascaParqueadaEm: alias }, 500);
      await admin.from("subscriptions").update({ customer_email: para }).eq("user_id", uidPago);

      console.log(`[ADMIN-SUPORTE] absorver: casca ${uidCasca} parqueada em ${alias}; ${de} -> ${para} (uid ${uidPago}, por ${caller})`);
      return json({ ok: true, uid: uidPago, email: upd.user?.email, cascaParqueadaEm: alias });
    }

    /* TRANSFERIR COMPRA ÓRFÃ (17/09) + botão "Liberar Pix" do /admin (30/10).
     * Move a LINHA do Pix já pago (conta anônima → conta com e-mail). Não cria
     * venda, não manda e-mail. O painel manda { pedido, email } ou, no chamado
     * "Pix pago sem e-mail", { deUid, pedido, email }. deUid+paraUid continua
     * valendo. A regra mora em _shared/admin-acoes-suporte.ts (transferirCompraPix). */
    if (action === "transferir_pix") {
      const r = await liberarPix(admin, {
        deUid: String(body.deUid ?? ""),
        paraUid: String(body.paraUid ?? ""),
        pedido: String(body.pedido ?? body.orderId ?? body.paymentId ?? ""),
        email: String(body.email ?? ""),
        caller,
      });
      if (!r.ok) return json({ error: r.erro, ...(r.detalhe ?? {}) }, r.status);
      return json({ ok: true, ...r.detalhe });
    }

    /* TROCAR E-MAIL (17/07, painel 30/10). de = e-mail atual OU id da conta.
     * para = e-mail novo. Auth + perfil + assinaturas. Sem e-mail ao cliente. */
    if (action === "trocar_email") {
      const r = await trocarEmailAdmin(admin, {
        de: String(body.de ?? body.uid ?? ""),
        para: String(body.para ?? ""),
        caller,
      });
      if (!r.ok) return json({ error: r.erro, ...(r.detalhe ?? {}) }, r.status);
      return json({ ok: true, ...r.detalhe });
    }

    /* Duas contas no mesmo e-mail (30/10, caso do e-mail com typo + conta nova).
     * confirmar = uid que sai do caminho. Não manda e-mail. */
    if (action === "resolver_email") {
      const r = await resolverColisao(admin, {
        modo: String(body.modo ?? ""),
        quemFica: String(body.quemFica ?? ""),
        quemSai: String(body.quemSai ?? ""),
        email: String(body.email ?? ""),
        confirmar: String(body.confirmar ?? ""),
        caller,
      });
      if (!r.ok) return json({ error: r.erro, ...(r.detalhe ?? {}) }, r.status);
      return json({ ok: true, ...r.detalhe });
    }

    // Backfill contábil (19/07): downsells de 14,90 gravados como 27,90
    // (check da AbacatePay sem metadata → default lifetime). Lista explícita
    // e auditável de billing_ids; só mexe em amount_cents.
    if (action === "corrigir_valores") {
      const itens = Array.isArray(body.itens) ? body.itens : [];
      let corrigidos = 0;
      for (const it of itens) {
        const billing = String(it.billing ?? "");
        // 24/09: assinatura de LOJA pelo id do RevenueCat (o anual do iPhone
        // foi gravado 159,90 em vez de 97,90 — faltava core_anual_97 no sync)
        const rcId = String(it.rcId ?? "");
        const cents = Number(it.cents);
        if ((!billing && !rcId) || !Number.isFinite(cents) || cents < 100) continue;
        const q = admin.from("subscriptions").update({ amount_cents: cents });
        const { data: upd } = billing
          ? await q.eq("abacatepay_billing_id", billing).select("id")
          : await q.eq("revenuecat_subscription_id", rcId).eq("payment_method", "play_store").select("id");
        if (upd?.length) corrigidos++;
      }
      console.log(`[ADMIN-SUPORTE] corrigir_valores: ${corrigidos}/${itens.length} (por ${caller})`);
      return json({ ok: true, corrigidos, total: itens.length });
    }

    // Liberar VITALÍCIO na mão (19/07): cliente que pagou mas o grant não caiu
    // (pagou e fechou antes do polling; sem webhook). Idempotente, mesmo shape
    // do grant do abacate-pix. offer downsell = acesso vitalício por 14,90.
    /* 04/09: a 1ª venda do mês da web (w25, 24,90) recebeu vitalício pelo
     * `check` do gateway. Esta ação reaplica a concessão certa numa linha
     * existente. TRAVA: só mexe se o valor gravado na linha bate com o preço
     * da oferta pedida — um vitalício de 97,90 nunca vira 30 dias por engano. */
    if (action === "ajustar_concessao") {
      const PRECOS: Record<string, number> = { lifetime: 9790, w97: 9790, w25: 2490, downsell: 1490, w47: 4790, w27: 2790 };
      const CONCESSAO: Record<string, { plano: string; periodo: string; dias: number | null }> = {
        lifetime: { plano: "lifetime", periodo: "lifetime", dias: null },
        w97: { plano: "lifetime", periodo: "lifetime", dias: null },
        downsell: { plano: "lifetime", periodo: "lifetime", dias: null },
        w25: { plano: "web", periodo: "monthly_prepaid", dias: 30 },
      };
      const offer = String(body.offer ?? "");
      if (!(offer in CONCESSAO)) return json({ error: "oferta_desconhecida" }, 400);
      const uid = String(body.uid ?? "");
      const email = String(body.email ?? "").trim().toLowerCase();
      const alvo = uid || (email ? await acharUid(email) : null);
      if (!alvo) return json({ error: "usuario_nao_encontrado" }, 404);
      const { data: row } = await admin.from("subscriptions")
        .select("id, amount_cents, current_period_start, created_at, plan, billing_period").eq("user_id", alvo).maybeSingle();
      if (!row?.id) return json({ error: "sem_assinatura" }, 404);
      if (Number(row.amount_cents) !== PRECOS[offer]) return json({ error: "valor_nao_bate", amount_cents: row.amount_cents, esperado: PRECOS[offer] }, 409);
      const c = CONCESSAO[offer];
      const ini = new Date(row.current_period_start ?? row.created_at);
      const fim = new Date(ini);
      if (c.dias === null) fim.setFullYear(fim.getFullYear() + 100); else fim.setDate(fim.getDate() + c.dias);
      const { error: e } = await admin.from("subscriptions").update({
        plan: c.plano, billing_period: c.periodo, current_period_end: fim.toISOString(),
      }).eq("id", row.id);
      if (e) return json({ error: e.message }, 500);
      return json({ ok: true, de: { plan: row.plan, billing_period: row.billing_period }, para: { plan: c.plano, billing_period: c.periodo, current_period_end: fim.toISOString() } });
    }

    /* soltar_da_loja (01/10): linha de Pix/Cakto que o bug antigo deixou com o
     * revenuecat_subscription_id da Apple/Play (o grant fazia UPDATE na linha
     * da loja). Com o id lá, o RevenueCat pode devolvê-la pra anual pela chave
     * dele e cancelar no fim da carência. Tira só o id; nada mais muda. Só
     * age em linha que NÃO é da loja. */
    if (action === "soltar_da_loja") {
      const id = String(body.id ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "id" }, 400);
      const { data: row } = await admin.from("subscriptions")
        .select("id, user_id, payment_method, billing_period, status, revenuecat_subscription_id").eq("id", id).maybeSingle();
      if (!row) return json({ error: "nao_encontrada" }, 404);
      if (row.payment_method === "play_store" || !row.revenuecat_subscription_id) return json({ error: "nao_se_aplica", row }, 409);
      const { error: e } = await admin.from("subscriptions").update({ revenuecat_subscription_id: null }).eq("id", id);
      if (e) return json({ error: e.message }, 500);
      return json({ ok: true, id, tirado: row.revenuecat_subscription_id, payment_method: row.payment_method, billing_period: row.billing_period, status: row.status });
    }

    if (action === "liberar_vitalicio") {
      const uid = String(body.uid ?? "");
      const email = String(body.email ?? "").trim().toLowerCase();
      const billing = body.billing ? String(body.billing) : null;
      /* 03/09: preço único na web (97,90). O padrão do crédito manual segue o
       * preço vigente; os valores antigos continuam aceitos porque o suporte
       * ainda credita compra de quem pagou 27,90 ou 14,90 antes da troca. */
      const centsPedido = Number(body.cents);
      const cents = [1490, 2790, 9790].includes(centsPedido) ? centsPedido : 9790;
      const alvo = uid || (email ? await acharUid(email) : null);
      if (!alvo) return json({ error: "usuario_nao_encontrado" }, 404);

      const { data: u } = await admin.auth.admin.getUserById(alvo);
      const emailConta = u?.user?.email ?? null;
      const now = new Date();
      const fim = new Date(now); fim.setFullYear(fim.getFullYear() + 100);
      const payload = {
        user_id: alvo, status: "active", plan: "lifetime", billing_period: "lifetime",
        payment_method: "pix", customer_email: emailConta, amount_cents: cents,
        ...(billing ? { abacatepay_billing_id: billing } : {}),
        current_period_start: now.toISOString(), current_period_end: fim.toISOString(),
      };
      // 01/10: nunca na linha da loja (ver _shared/linha-pix.ts)
      const { data: linhas } = await admin.from("subscriptions").select(COLUNAS_DECISAO).eq("user_id", alvo);
      const decisao = decidirGrantPix((linhas ?? []) as LinhaAssinatura[], { dias: null }, now);
      const { error: grantErr } = decisao.acao === "atualizar"
        ? await admin.from("subscriptions").update(payload).eq("id", decisao.linhaId)
        : await admin.from("subscriptions").insert(payload);
      if (grantErr) return json({ error: `grant: ${grantErr.message}` }, 500);
      // 14/11 (revisão 2): vitalício liberado com o mensal da Stripe ainda cobrando → o mesmo chamado do creditarPedido
      const mensalVivo = mensalStripeVivo((linhas ?? []) as LinhaAssinatura[]);
      if (mensalVivo?.abacatepay_billing_id) await avisarMensalStripeComVitalicio(admin, { userId: alvo, sub: mensalVivo.abacatepay_billing_id, pedido: billing ?? null, agora: now, origem: "liberar_vitalicio" }).catch(() => false);

      // boas-vindas (não-bloqueante) — ela já tem login, mas reforça o acesso
      let emailEnviado = false;
      try {
        const resendKey = Deno.env.get("RESEND_API_KEY") ?? "";
        const from = Deno.env.get("WELCOME_EMAIL_FROM") || Deno.env.get("RECOVERY_EMAIL_FROM") || "onboarding@resend.dev";
        if (resendKey && emailConta && body.enviarEmail !== false) {
          const res = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              from, to: [emailConta],
              subject: "Seu acesso vitalício ao CORE tá ativo ✅",
              html: `<p>Oi! Seu acesso vitalício ao CORE já está <b>ativo</b>. É só entrar com <b>${emailConta}</b> e a senha que você criou. Qualquer coisa, é só responder aqui.</p>`,
            }),
          });
          emailEnviado = res.ok;
        }
      } catch { /* ignore */ }

      console.log(`[ADMIN-SUPORTE] liberar_vitalicio uid=${alvo} cents=${cents} billing=${billing ?? "-"} email=${emailEnviado} (por ${caller})`);
      return json({ ok: true, uid: alvo, email: emailConta, cents, billing, emailEnviado });
    }

    // Valida credenciais da CAPI (19/07): manda 1 Purchase de TESTE ao Meta
    // (test_event_code → aba Test Events, não conta como conversão real) e
    // devolve a resposta crua. Só confirma que token+pixel funcionam.
    if (action === "meta_capi_test") {
      const pixelId = Deno.env.get("META_PIXEL_ID");
      const capiToken = Deno.env.get("META_CAPI_TOKEN");
      if (!pixelId || !capiToken) return json({ error: "secrets_ausentes", pixelId: !!pixelId, token: !!capiToken }, 400);
      const sha = async (v: string) => {
        const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v.trim().toLowerCase()));
        return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
      };
      const payload = {
        data: [{
          event_name: "Purchase",
          event_time: Math.floor(Date.now() / 1000),
          event_id: `test_${Date.now()}`,
          action_source: "website",
          event_source_url: "https://www.coreaplicativo.com.br",
          user_data: { em: [await sha("teste@coreaplicativo.com.br")], external_id: [await sha("qa-teste")] },
          custom_data: { value: 27.9, currency: "BRL", content_name: "TESTE CAPI" },
        }],
        test_event_code: String(body.testCode ?? "TEST00000"),
      };
      const res = await fetch(`https://graph.facebook.com/v19.0/${pixelId}/events?access_token=${capiToken}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      const out = await res.json().catch(() => ({}));
      return json({ httpStatus: res.status, metaResposta: out });
    }

    // BACKFILL CAPI (25/07): reenvia pra Meta as vendas CAKTO que o webhook
    // não mandou (o sendMetaCapi entrou hoje). event_id = order_id (o MESMO do
    // pixel do navegador) → a Meta deduplica quem já tinha chegado; event_time
    // = hora real do pagamento → atribui ao clique certo (aceita até 7 dias).
    if (action === "meta_capi_backfill") {
      const pixelId = Deno.env.get("META_PIXEL_ID");
      const capiToken = Deno.env.get("META_CAPI_TOKEN");
      if (!pixelId || !capiToken) return json({ error: "secrets_ausentes" }, 400);
      const dryRun = body.dryRun === true;
      const hours = Math.min(Math.max(Number(body.hours) || 48, 1), 168);
      const desde = new Date(Date.now() - hours * 3600e3).toISOString();
      const sha = async (v: string) => {
        const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v.trim().toLowerCase()));
        return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
      };
      const { data: subs } = await admin.from("subscriptions")
        .select("user_id, customer_email, current_period_start, amount_cents, abacatepay_billing_id")
        .gte("current_period_start", desde).order("current_period_start", { ascending: true }).limit(500);
      const enviados: Array<Record<string, unknown>> = [];
      let cakto = 0, pulados = 0, erros = 0, receita = 0;
      for (const sub of subs ?? []) {
        const email = String(sub.customer_email ?? "");
        if (email.includes("+qa")) { pulados++; continue; }
        const { data: evs } = await admin.from("analytics_events")
          .select("event_data, created_at, event_name").eq("user_id", sub.user_id)
          .order("created_at", { ascending: false }).limit(80);
        const rows = (evs ?? []) as Array<{ event_data: Record<string, string>; created_at: string; event_name: string }>;
        // 26/09: com o Pix adiantado a pessoa pode ter pedidos da Cakto que nunca viu —
        // o event_id tem que ser o pedido PAGO (o mesmo do pixel), não o mais recente.
        const ehCakto = (r: { event_name: string; event_data: Record<string, unknown> }) => r.event_name === "pix_order_created" && r.event_data?.gateway === "cakto";
        const ordem = rows.find((r) => ehCakto(r) && String(r.event_data?.order_id ?? "") === String(sub.abacatepay_billing_id ?? ""))
          ?? rows.find((r) => ehCakto(r) && r.event_data?.adiantado !== true) ?? rows.find(ehCakto);
        if (!ordem) { pulados++; continue; } // não é venda cakto (ou sem rastro) → pula
        cakto++;
        const eventId = String(ordem.event_data.order_id);
        const offerKind = String(ordem.event_data?.offer ?? "lifetime");
        const amountCents = Number(ordem.event_data?.amount_cents) || Number(sub.amount_cents) || (offerKind === "downsell" ? 1490 : 9790);
        const fbHit = rows.find((r) => r.event_data?.fbclid);
        const fbc = fbHit ? `fb.1.${new Date(fbHit.created_at).getTime()}.${fbHit.event_data.fbclid}` : null;
        const eventTime = Math.floor(new Date(sub.current_period_start).getTime() / 1000);
        receita += amountCents / 100;
        if (dryRun) { enviados.push({ eventId, amountCents, quando: sub.current_period_start, temFbc: !!fbc }); continue; }
        const payload = {
          data: [{
            event_name: "Purchase", event_time: eventTime, event_id: eventId,
            action_source: "website", event_source_url: "https://www.coreaplicativo.com.br",
            user_data: { ...(email ? { em: [await sha(email)] } : {}), external_id: [await sha(sub.user_id)], ...(fbc ? { fbc } : {}) },
            custom_data: { value: amountCents / 100, currency: "BRL", content_name: offerKind === "downsell" ? "CORE Vitalício (oferta)" : "CORE Vitalício" },
          }],
        };
        const res = await fetch(`https://graph.facebook.com/v19.0/${pixelId}/events?access_token=${capiToken}`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) erros++;
        enviados.push({ eventId, amountCents, ok: res.ok, recv: (out as { events_received?: number })?.events_received });
      }
      return json({ dryRun, janelaHoras: hours, subsNaJanela: (subs ?? []).length, vendasCakto: cakto, enviados: enviados.length, erros, receita: Number(receita.toFixed(2)), pulados, detalhe: enviados });
    }

    return json({ error: "unknown_action" }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
