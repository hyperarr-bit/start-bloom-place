import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { chaveLigada, conferirPixAoAbrir } from "../_shared/pix-recuperacao.ts";
import { liberarCompraParecida } from "../_shared/compra-parecida.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const logStep = (step: string, details?: unknown) => {
  const d = details ? ` - ${JSON.stringify(details)}` : "";
  console.log(`[CHECK-SUBSCRIPTION] ${step}${d}`);
};

const GRACE_PERIOD_DAYS = 7;
const TRIAL_DAYS = 7;

// Paywall no funil: contas criadas a partir deste corte NÃO têm trial —
// entram bloqueadas até assinar. Contas antigas mantêm o trial de 7 dias.
const PAYWALL_CUTOFF = new Date("2026-07-04T18:00:00Z");

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const supabaseClient = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } }
  );

  try {
    logStep("Function started");

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("No authorization header");

    const token = authHeader.replace("Bearer ", "");
    const { data: userData, error: userError } = await supabaseClient.auth.getUser(token);
    if (userError) throw new Error(`Auth error: ${userError.message}`);
    const user = userData.user;
    /* Exige USUÁRIO, não e-mail (01/09). A versão antiga exigia `user.email` —
     * mas tudo aqui embaixo resolve por `user.id`; o e-mail só era usado nesta
     * linha de log. Com a compra antes do cadastro na web, quem paga tem uma
     * sessão ANÔNIMA, que não tem e-mail: a trava derrubava a função com 500 e
     * o gate de assinatura do app (use-auth.tsx) mostrava "sem assinatura"
     * para alguém que já tinha pago. */
    if (!user) throw new Error("User not authenticated");
    // segurança 21/10: sem e-mail no log (é a função mais chamada do app); o id basta pro suporte
    logStep("User authenticated", { userId: user.id, anonimo: !user.email });

    const { data: profile } = await supabaseClient
      .from("profiles")
      .select("created_at")
      .eq("id", user.id)
      .single();

    // Pega a assinatura mais recente que ainda pode dar acesso.
    // "cancel_scheduled" = cancelou a RENOVAÇÃO dentro do app, mas o período
    // está pago — acesso continua até current_period_end (padrão SaaS).
    // "canceled" puro = reembolso/chargeback/fim de período → sem acesso.
    const { data: localSub } = await supabaseClient
      .from("subscriptions")
      .select("status, current_period_end, plan, billing_period, payment_method")
      .eq("user_id", user.id)
      .in("status", ["active", "past_due", "cancel_scheduled"])
      .order("current_period_end", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();

    if (localSub) {
      const endDate = localSub.current_period_end
        ? new Date(localSub.current_period_end)
        : null;
      const now = new Date();

      // Sem data de fim ou ainda dentro do período → ativo normal
      if (!endDate || endDate > now) {
        logStep("Active subscription found", { end: localSub.current_period_end });
        return new Response(
          JSON.stringify({
            subscribed: true,
            trial_expired: false,
            in_grace_period: false,
            grace_days_left: null,
            payment_method: localSub.payment_method ?? null,
            billing_period: localSub.billing_period ?? null,
            subscription_end: localSub.current_period_end,
          }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 }
        );
      }

      // Vencido: checa se ainda está no grace period (7 dias).
      // Renovação cancelada não tem grace — o período pago acabou, acabou.
      // Assinatura da Play também não: o Google já tem grace/hold próprios, e
      // o RevenueCat mantém o entitlement vivo enquanto durarem. Se chegou
      // vencida até aqui, é porque acabou de verdade — dar mais 7 dias seria
      // acesso de graça (25/07).
      const msSinceExpiry = now.getTime() - endDate.getTime();
      const daysSinceExpiry = msSinceExpiry / (1000 * 60 * 60 * 24);
      // Acesso por código ("segue e ganha 7 dias", 14/09) também não: os 7
      // dias são os 7 dias — grace viraria 14 sem ninguém ter decidido isso.
      const semGrace =
        localSub.status === "cancel_scheduled" ||
        localSub.payment_method === "play_store" ||
        localSub.payment_method === "codigo";

      if (!semGrace && daysSinceExpiry <= GRACE_PERIOD_DAYS) {
        const graceDaysLeft = Math.max(0, Math.ceil(GRACE_PERIOD_DAYS - daysSinceExpiry));
        logStep("In grace period", { daysSinceExpiry, graceDaysLeft });
        return new Response(
          JSON.stringify({
            subscribed: true,
            trial_expired: false,
            in_grace_period: true,
            grace_days_left: graceDaysLeft,
            payment_method: localSub.payment_method ?? null,
            billing_period: localSub.billing_period ?? null,
            subscription_end: localSub.current_period_end,
          }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 }
        );
      }

      // Passou do grace → considera não-assinante (cleanup cron marca como canceled)
      logStep("Grace period expired", { daysSinceExpiry });
    }

    /* 06/11 (PIX_CHECK_AO_ABRIR=on; desligada não faz nem consulta): conta sem acesso com Pix das últimas 2 h pede a
     * varredura só dela, e o crédito sai quando a pessoa abre o app em vez de esperar a próxima passada. Teto: 1 pedido a
     * cada 2 min por conta, 10 por minuto e 100 por hora no total, 6 s de espera. Quem credita é o pix-reconcile (1 caminho só); erro aqui nunca derruba o gate. */
    const creditouAgora = await conferirPixAoAbrir(supabaseClient, {
      ligado: chaveLigada(Deno.env.get("PIX_CHECK_AO_ABRIR")),
      userId: user.id,
      varrer: async (uid) => {
        const r = await fetch(`${Deno.env.get("SUPABASE_URL") ?? ""}/functions/v1/pix-reconcile`, {
          method: "POST",
          headers: { Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""}`, "Content-Type": "application/json" },
          body: JSON.stringify({ soUsuario: uid, token: Deno.env.get("RECONCILE_TOKEN") ?? "" }),
          signal: AbortSignal.timeout(6000),
        });
        const out = await r.json().catch(() => ({}));
        return r.ok && Array.isArray(out?.creditados) && out.creditados.length > 0;
      },
    });
    /* 27/12: comprou no site errando o e-mail por uma letra e entrou com o certo → a compra vale aqui também (regras em
     * _shared/compra-parecida.ts). COMPRA_PARECIDA=off desliga; erro ou demora (4 s) nunca derruba o gate. */
    const achouParecida = !creditouAgora && await liberarCompraParecida(supabaseClient, user, { token, ligado: (Deno.env.get("COMPRA_PARECIDA") ?? "on") !== "off" });
    if (creditouAgora || achouParecida) {
      const { data: nova } = await supabaseClient
        .from("subscriptions")
        .select("current_period_end, billing_period, payment_method")
        .eq("user_id", user.id)
        .eq("status", "active")
        .order("current_period_end", { ascending: false, nullsFirst: false })
        .limit(1)
        .maybeSingle();
      if (nova && (!nova.current_period_end || new Date(nova.current_period_end) > new Date())) {
        logStep(creditouAgora ? "Pix creditado ao abrir" : "Compra com e-mail parecido", { end: nova.current_period_end });
        return new Response(
          JSON.stringify({
            subscribed: true,
            trial_expired: false,
            in_grace_period: false,
            grace_days_left: null,
            payment_method: nova.payment_method ?? null,
            billing_period: nova.billing_period ?? null,
            subscription_end: nova.current_period_end,
          }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 }
        );
      }
    }

    // Sem assinatura ativa — calcula trial
    const trialState = computeTrialState(profile?.created_at);
    logStep("No active subscription", trialState);

    return new Response(
      JSON.stringify({
        subscribed: false,
        trial_expired: trialState.expired,
        no_trial: trialState.noTrial,
        trial_day: trialState.day,
        trial_hours_left: trialState.hoursLeft,
        in_grace_period: false,
        grace_days_left: null,
        payment_method: null,
        subscription_end: null,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 }
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    logStep("ERROR", { message: msg });
    return new Response(JSON.stringify({ error: msg }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 500,
    });
  }
});

function computeTrialState(createdAt: string | null | undefined) {
  if (!createdAt) return { expired: false, noTrial: false, day: 1, hoursLeft: TRIAL_DAYS * 24 };
  const created = new Date(createdAt);

  // Conta pós-paywall: sem trial — bloqueada até assinar
  if (created >= PAYWALL_CUTOFF) {
    return { expired: true, noTrial: true, day: 0, hoursLeft: 0 };
  }

  const ms = Date.now() - created.getTime();
  const totalHours = ms / (1000 * 60 * 60);
  const totalDays = totalHours / 24;
  const expired = totalDays > TRIAL_DAYS;
  const day = Math.min(TRIAL_DAYS, Math.max(1, Math.ceil(totalDays === 0 ? 1 : totalDays)));
  const hoursLeft = Math.max(0, TRIAL_DAYS * 24 - totalHours);
  return { expired, noTrial: false, day, hoursLeft };
}
