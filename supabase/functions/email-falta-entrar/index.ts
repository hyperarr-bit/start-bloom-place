import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { ASSUNTO, AUTO_ESPERA_H, AUTO_JANELA_H, AUTO_LIMITE, emailImpossivel, horaDeMandar, htmlFaltaEntrar, JANELA_DIAS, quemFaltaEntrar, textoFaltaEntrar } from "./publico.ts";

/**
 * E-MAIL "VOCÊ JÁ PAGOU, FALTA SÓ ENTRAR" (27/12). ~1 em cada 10 compradores do site nunca entra no app; é dali que sai
 * a nota 1 "paguei e não funciona". Público: compra paga e ativa entre 1 e 14 dias atrás, sem `login_completed` nem `uso_resumo`.
 * 1 vez por pessoa: o evento `email_falta_entrar_enviado` é gravado ANTES do envio (reserva).
 *
 * 30/12: {modo: "cron"} = o automático (agendado a cada 10 min, sem login, como os outros crons): quem comprou entre 1 e 24 h atrás
 * e não entrou, das 7h à meia-noite. Chamar de fora não faz mais do que a agenda já faria: 1 vez por pessoa, texto fixo e a
 * resposta só traz contagem. Desliga com o secret FALTA_ENTRAR_AUTO=off.
 *
 * Os outros modos, só admin (mesma lista do admin-suporte). Body: {modo: "contar" | "preview" | "enviar", limite?: number, fora?: string[]}.
 *   contar → quantos receberiam · preview → manda só pra quem chamou · enviar → manda pros próximos `limite` (teto 60)
 *   fora   → contas que já receberam o aviso à mão
 * Nunca loga e-mail. Secrets que já existem: RESEND_API_KEY e WELCOME_EMAIL_FROM/RECOVERY_EMAIL_FROM.
 */

const ADMIN_EMAILS = ["jv20101958@gmail.com", "hyperarr@gmail.com"];
const EVENTO = "email_falta_entrar_enviado";
const DIA = 864e5;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { headers: { ...corsHeaders, "Content-Type": "application/json" }, status });
const log = (passo: string, d?: Record<string, unknown>) => console.log(`[EMAIL-FALTA-ENTRAR] ${passo}${d ? ` - ${JSON.stringify(d)}` : ""}`);
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const url = Deno.env.get("SUPABASE_URL") ?? "";
    const anon = createClient(url, Deno.env.get("SUPABASE_ANON_KEY") ?? "");
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", { auth: { persistSession: false } });

    const body = await req.json().catch(() => ({}));
    const modo = String(body.modo ?? "contar"), auto = modo === "cron";
    if (auto && (Deno.env.get("FALTA_ENTRAR_AUTO") === "off" || !horaDeMandar(Date.now()))) return json({ parado: true });

    const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
    const caller = auto ? "" : (await anon.auth.getUser(token)).data?.user?.email?.toLowerCase() ?? "";
    if (!auto && !ADMIN_EMAILS.includes(caller)) return json({ error: "forbidden" }, 403);

    const limite = auto ? AUTO_LIMITE : Math.min(60, Math.max(1, Number(body.limite) || 50));
    const aMao = new Set<string>(!auto && Array.isArray(body.fora) ? body.fora.map(String) : []);

    const resendKey = Deno.env.get("RESEND_API_KEY");
    const from = Deno.env.get("WELCOME_EMAIL_FROM") || Deno.env.get("RECOVERY_EMAIL_FROM") || "CORE <onboarding@resend.dev>";
    const mandar = async (to: string, chave?: string) => {
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST", // a chave faz o Resend recusar o 2º envio igual, se duas passadas caírem juntas
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json", ...(chave ? { "Idempotency-Key": chave } : {}) },
        body: JSON.stringify({ from, to: [to], reply_to: "contato@coreaplicativo.com.br", subject: ASSUNTO, html: htmlFaltaEntrar(to), text: textoFaltaEntrar(to) }),
      });
      if (!r.ok) log("resend", { status: r.status });
      return r.ok ? "ok" : [401, 403, 429].includes(r.status) || r.status >= 500 ? "tenta_depois" : "recusou";
    };

    if (modo === "preview") return resendKey ? json({ preview: (await mandar(caller)) === "ok" }) : json({ error: "sem RESEND_API_KEY" }, 500);
    if (modo !== "contar" && modo !== "enviar" && !auto) return json({ error: "modo inválido" }, 400);

    // o banco devolve no máximo 1000 linhas por consulta: pagina até acabar
    // deno-lint-ignore no-explicit-any
    const todas = async (monta: () => any): Promise<Record<string, unknown>[]> => {
      const out: Record<string, unknown>[] = [];
      for (let de = 0; ; de += 1000) {
        const { data, error } = await monta().range(de, de + 999);
        if (error) throw error;
        out.push(...(data ?? []));
        if ((data ?? []).length < 1000) return out;
      }
    };
    const agora = Date.now(), inicio = agora - (auto ? AUTO_JANELA_H * 36e5 : JANELA_DIAS * DIA);
    const compras = new Map<string, number>();
    for (const s of await todas(() => admin.from("subscriptions").select("user_id, created_at").eq("payment_method", "stripe").eq("plan", "lifetime").eq("status", "active")
      .not("user_id", "is", null).gte("created_at", new Date(inicio).toISOString()).order("created_at").order("id")))
      compras.set(s.user_id as string, Date.parse(s.created_at as string));

    // analytics_events: sempre 1 dia por consulta, 5 dias por vez
    const entraram = new Set<string>();
    const dias = Array.from({ length: auto ? 1 : JANELA_DIAS }, (_, i) => inicio + i * DIA);
    for (let i = 0; i < dias.length; i += 5) {
      const partes = await Promise.all(dias.slice(i, i + 5).map((d) => todas(() => admin.from("analytics_events").select("user_id").in("event_name", ["uso_resumo", "login_completed"])
        .not("user_id", "is", null).gte("created_at", new Date(d).toISOString()).lt("created_at", new Date(d + DIA).toISOString()).order("created_at").order("id"))));
      for (const l of partes.flat()) if (compras.has(l.user_id as string)) entraram.add(l.user_id as string);
    }
    const jaReceberam = new Set((await todas(() => admin.from("analytics_events").select("user_id").eq("event_name", EVENTO).order("created_at").order("id"))).map((e) => e.user_id as string));
    for (const u of aMao) jaReceberam.add(u);

    const fila = quemFaltaEntrar({ compras, agora, entraram, jaReceberam, ...(auto ? { esperaH: AUTO_ESPERA_H, janelaH: AUTO_JANELA_H } : {}) });
    if (modo === "contar") return json({ compras_na_janela: compras.size, entraram: entraram.size, faltam: fila.length });
    if (!resendKey) return json({ error: "sem RESEND_API_KEY" }, 500);

    let enviados = 0, falhas = 0, pulados = 0;
    for (const uid of fila.slice(0, limite)) {
      const pular = async (motivo: string) => { pulados++; await admin.from("analytics_events").insert({ user_id: uid, event_name: EVENTO, event_data: { pulado: motivo } }); };
      const { data: teste } = await admin.rpc("is_test_user", { _user_id: uid });
      if (teste === true) { await pular("conta_teste"); continue; }
      const { data: u, error: semConta } = await admin.auth.admin.getUserById(uid);
      if (semConta) { falhas++; continue; } // tropeço do servidor: não marca, a próxima passada tenta de novo
      const to = u?.user?.email ?? null;
      if (!to || emailImpossivel(to)) { await pular(to ? "final_impossivel" : "sem_email"); continue; }
      // já entrou por um caminho que não grava evento (site, link do e-mail): não manda "você ainda não entrou"
      if (u?.user?.last_sign_in_at && Date.parse(u.user.last_sign_in_at) > (compras.get(uid) ?? 0) + (auto ? 0 : 10 * 60e3)) { await pular("ja_entrou"); continue; }
      // já usava o app antes desta compra (mensal que virou pra sempre): a janela curta do automático não enxerga
      if (auto) {
        const { data: usos, error: semLer } = await admin.from("analytics_events").select("id").eq("user_id", uid).in("event_name", ["uso_resumo", "login_completed"]).limit(1);
        if (semLer) { falhas++; continue; }
        if (usos?.length) { await pular("ja_usava"); continue; }
      }
      // reserva ANTES de mandar: se cair no meio, ninguém recebe 2×
      const { data: marca, error } = await admin.from("analytics_events").insert({ user_id: uid, event_name: EVENTO, event_data: auto ? { auto: true } : {} }).select("id").single();
      if (error || !marca) { falhas++; continue; }
      const deu = await mandar(to, `falta-entrar-${uid}`).catch(() => "tenta_depois");
      if (deu === "ok") enviados++; else falhas++;
      // falha passageira: solta a reserva (a chave do Resend segura a repetição) e para, pra não insistir com ele fora do ar
      if (deu === "tenta_depois") { await admin.from("analytics_events").delete().eq("id", marca.id); break; }
      await espera(1200); // devagar de propósito: o e-mail de acesso da compra usa a mesma conta do Resend
    }
    const restam = Math.max(0, fila.length - limite);
    log("enviar", { enviados, falhas, pulados, restam });
    return json({ enviados, falhas, pulados, restam });
  } catch (e) {
    log("erro", { msg: e instanceof Error ? e.message : String(e) });
    return json({ error: "erro interno" }, 500);
  }
});
