import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { ASSUNTO, htmlDoPedido, quemRecebe, textoDoPedido } from "./publico.ts";

/**
 * E-MAIL ÚNICO PEDINDO AVALIAÇÃO NO GOOGLE PLAY (27/12). O irmão da App Store é o email-avaliacao-ios.
 *
 * Público: usou o app no ANDROID em 2+ dias diferentes nos últimos 30 (analytics_events `uso_resumo`, plataforma=android)
 * e nunca viu a caixinha de nota dentro do app nos últimos 90 (`app_avaliacao_pedida`). Fora: quem já recebeu este
 * e-mail ou o do iPhone, quem foi reembolsado e não tem outro acesso, conta de teste. Sem brinde e sem "se gostou".
 * 1 vez por pessoa: o evento `email_avaliacao_android_enviado` é gravado ANTES do envio (reserva).
 *
 * Só admin (mesma lista do admin-suporte). Body: {modo: "contar" | "preview" | "enviar", limite?: number, para?: string}.
 *   contar  → quantos receberiam, nada é enviado
 *   preview → manda o e-mail só pra quem chamou (ou pra outro admin da lista, com {para})
 *   enviar  → manda pros próximos `limite` (padrão 50, teto 60); chamar de novo até `restam` chegar a 0
 * Nunca loga e-mail. Usa os secrets que já existem: RESEND_API_KEY e WELCOME_EMAIL_FROM/RECOVERY_EMAIL_FROM.
 */

const ADMIN_EMAILS = ["jv20101958@gmail.com", "hyperarr@gmail.com"];
const EVENTO = "email_avaliacao_android_enviado";
const EVENTO_IPHONE = "email_avaliacao_ios_enviado";
const DIA = 864e5, JANELA_DE_USO = 30, MINIMO_DE_DIAS = 2, JANELA_DO_PEDIDO = 90;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { headers: { ...corsHeaders, "Content-Type": "application/json" }, status });
const log = (passo: string, d?: Record<string, unknown>) => console.log(`[EMAIL-AVALIACAO-ANDROID] ${passo}${d ? ` - ${JSON.stringify(d)}` : ""}`);
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
    const modo = String(body.modo ?? "contar");
    const limite = Math.min(60, Math.max(1, Number(body.limite) || 50));

    const resendKey = Deno.env.get("RESEND_API_KEY");
    const from = Deno.env.get("WELCOME_EMAIL_FROM") || Deno.env.get("RECOVERY_EMAIL_FROM") || "CORE <onboarding@resend.dev>";
    const mandar = async (to: string) => {
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST", headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from, to: [to], reply_to: "contato@coreaplicativo.com.br", subject: ASSUNTO, html: htmlDoPedido(), text: textoDoPedido(),
          // o "cancelar inscrição" do Gmail no lugar do "é spam": o mesmo domínio manda o e-mail de acesso da compra
          headers: { "List-Unsubscribe": "<mailto:contato@coreaplicativo.com.br?subject=sair>" },
        }),
      });
      return r.ok;
    };

    if (modo === "preview") {
      if (!resendKey) return json({ error: "sem RESEND_API_KEY" }, 500);
      const para = String(body.para ?? "").toLowerCase();
      return json({ preview: await mandar(ADMIN_EMAILS.includes(para) ? para : caller) });
    }
    if (modo !== "contar" && modo !== "enviar") return json({ error: "modo inválido" }, 400);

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
    // analytics_events: sempre 1 dia por consulta, 6 dias por vez
    const hojeBRT = Date.parse(new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10) + "T03:00:00Z");
    // deno-lint-ignore no-explicit-any
    const porDia = async (dias: number[], filtro: (q: any) => any): Promise<string[][]> => {
      const saida: string[][] = [];
      for (let i = 0; i < dias.length; i += 6) {
        saida.push(...await Promise.all(dias.slice(i, i + 6).map(async (d) => {
          const de = new Date(hojeBRT - d * DIA).toISOString(), ate = new Date(hojeBRT - (d - 1) * DIA).toISOString();
          const linhas = await todas(() => filtro(admin.from("analytics_events").select("user_id")).not("user_id", "is", null)
            .gte("created_at", de).lt("created_at", ate).order("created_at").order("id"));
          return [...new Set(linhas.map((l) => l.user_id as string))];
        })));
      }
      return saida;
    };
    const ate = (n: number, desde = 0) => Array.from({ length: n - desde + 1 }, (_, i) => i + desde);

    const dias = new Map<string, number>();
    for (const pessoas of await porDia(ate(JANELA_DE_USO, 1), (q) => q.eq("event_name", "uso_resumo").eq("event_data->>plataforma", "android")))
      for (const u of pessoas) dias.set(u, (dias.get(u) ?? 0) + 1);
    const jaPedidos = new Set((await porDia(ate(JANELA_DO_PEDIDO), (q) => q.eq("event_name", "app_avaliacao_pedida"))).flat());
    const jaReceberam = new Set((await todas(() => admin.from("analytics_events").select("user_id").in("event_name", [EVENTO, EVENTO_IPHONE]).order("created_at").order("id")))
      .map((e) => e.user_id as string));

    const cancelados = [...new Set((await todas(() => admin.from("subscriptions").select("user_id").eq("plan", "lifetime").eq("status", "canceled").order("created_at").order("id")))
      .map((s) => s.user_id as string))].filter((u) => dias.has(u));
    const semAcesso = new Set(cancelados);
    for (let i = 0; i < cancelados.length; i += 100) {
      const { data, error } = await admin.from("subscriptions").select("user_id").eq("status", "active").in("user_id", cancelados.slice(i, i + 100));
      if (error) throw error;
      for (const s of data ?? []) semAcesso.delete(s.user_id as string);
    }

    const fila = quemRecebe({ dias, minimoDeDias: MINIMO_DE_DIAS, jaPedidos, jaReceberam, semAcesso });
    if (modo === "contar") {
      return json({ usaram_android_2_dias: [...dias.values()].filter((n) => n >= MINIMO_DE_DIAS).length, faltam: fila.length });
    }
    if (!resendKey) return json({ error: "sem RESEND_API_KEY" }, 500);

    let enviados = 0, falhas = 0, pulados = 0;
    for (const uid of fila.slice(0, limite)) {
      // conta de teste ou sem e-mail: grava a reserva como "pulado" pra sair da fila (senão ocupa vaga em toda rodada)
      const pular = async (motivo: string) => { pulados++; await admin.from("analytics_events").insert({ user_id: uid, event_name: EVENTO, event_data: { pulado: motivo } }); };
      const { data: teste } = await admin.rpc("is_test_user", { _user_id: uid });
      if (teste === true) { await pular("conta_teste"); continue; }
      const { data: u } = await admin.auth.admin.getUserById(uid);
      const to = u?.user?.email ?? null;
      if (!to) { await pular("sem_email"); continue; }
      // reserva ANTES de mandar: se cair no meio, ninguém recebe 2×
      const { error } = await admin.from("analytics_events").insert({ user_id: uid, event_name: EVENTO, event_data: { link: "play_store" } });
      if (error) { falhas++; continue; }
      if (await mandar(to)) enviados++; else falhas++;
      await espera(1200); // devagar de propósito: o Resend aceita 2 por segundo e o e-mail de acesso da compra usa a mesma conta
    }
    const restam = Math.max(0, fila.length - limite);
    log("enviar", { enviados, falhas, pulados, restam });
    return json({ enviados, falhas, pulados, restam });
  } catch (e) {
    log("erro", { msg: String((e as Error)?.message ?? e).slice(0, 200) });
    return json({ error: "falhou" }, 500);
  }
});
