// Só leitura. Prova do conserto do /vendas (lojas pelo RevenueCat): roda a MESMA conta do painel
// (supabase/functions/_shared/lojas-caixa.ts) sobre o diário `revenuecat_events` (lido como admin) + as linhas de
// reposição tiradas da API do RevenueCat (o JSON de transações do apple-05), e compara dia a dia com:
//   · o painel antigo (dados/apple-03-por-dia.json, auditoria 01/12) e
//   · o RevenueCat transação a transação (mesma régua da auditoria: produção, sem conta interna, dia BRT, valor > 0).
// Também escreve o SQL da reposição (scripts/painel-rc/reposicao-lojas.sql) — NÃO aplica nada.
// Nada de e-mail, nome ou id de usuário na saída; os ids de conta só ficam na memória pra tirar conta interna.
// uso: node scripts/painel-rc/conferir.mjs [transacoes.json] [lidoEm ISO]
import fs from "node:fs";
import path from "node:path";
import { db } from "/Users/joao/core/ferramentas-sessao/metricas/_h.mjs";
import { cobrancasDasLojas, contasDoEvento, linhasDeReposicao, somaPorDia } from "../../supabase/functions/_shared/lojas-caixa.ts";

const AUD = "/Users/joao/core/escala-50k-01-12/dados";
const ARQ = process.argv[2] ?? `${AUD}/apple-05-rc-transacoes.json`;
// o apple-05 começou a ler a API às ~18:57 BRT de 01/12 (gravou 19:03): reembolso registrado depois disso ainda desconta
const LIDO_EM = process.argv[3] ?? "2026-12-01T21:57:00.000Z";
const DESDE = "2026-10-25T03:00:00Z";
const RE_TESTE = /teste|hyperarr|jv20101958|revisao\.apple|e2e|@example\.|@test\./i;
const brt = (ms) => new Date(ms - 3 * 3600e3).toISOString().slice(0, 10);
const somaDias = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);
const R = (c) => (c / 100).toFixed(2);

// 1) o diário (o que o painel lê), a partir de 25/10 pela data da cobrança (traz os reembolsos delas junto)
const COLS = "id,type,environment,store,product_id,purchased_at,event_at,price,price_in_purchased_currency,currency,transaction_id,motivo,is_trial_conversion,origem,user_id,app_user_id,original_app_user_id";
const eventos = await db(`revenuecat_events?select=${COLS}&purchased_at=gte.${DESDE}&type=in.(INITIAL_PURCHASE,RENEWAL,NON_RENEWING_PURCHASE,PRODUCT_CHANGE,CANCELLATION,REFUND_REVERSED)&price_in_purchased_currency=neq.0&order=event_at.asc`);
console.log("eventos do diário com valor:", eventos.length, "(reposição já presente:", eventos.filter((e) => e.origem !== "webhook").length + ")");

// 2) conta interna = admin ou e-mail de teste (mesma régua do painel)
const admins = new Set((await db("user_roles?select=user_id&role=eq.admin")).map((r) => r.user_id));
const uids = [...new Set(eventos.flatMap(contasDoEvento))].filter((u) => /^[0-9a-f-]{36}$/i.test(u));
const teste = new Set();
for (let i = 0; i < uids.length; i += 80) {
  const x = await db(`subscriptions?select=user_id,customer_email&user_id=in.(${uids.slice(i, i + 80).join(",")})`);
  for (const r of x) if (RE_TESTE.test(r.customer_email ?? "")) teste.add(r.user_id);
}
const interno = (e) => contasDoEvento(e).some((u) => admins.has(u) || teste.has(u));
console.log("contas internas achadas nos eventos:", eventos.filter(interno).length, "eventos");

// 3) a API (transação a transação), no formato TransacaoAPI; produção e sem conta interna
const rc = JSON.parse(fs.readFileSync(ARQ, "utf8"));
const api = [];
for (const s of rc) {
  if (s.ambiente === "sandbox" || s.interno) continue;
  const ts = [...s.transacoes].sort((a, b) => a.em - b.em);
  ts.forEach((t, i) => {
    const pago = Number(t.usd?.gross ?? 0) > 0;
    const cents = s.tipo === "otp" ? (pago ? Number(s.linhaCents ?? 0) : 0) : t.brl?.currency === "BRL" ? Math.round(Number(t.brl.gross) * 100) : 0;
    const antes = ts.slice(0, i);
    api.push({
      transacao: String(t.id), loja: s.loja, produto: t.produto ?? s.produtoRC ?? "", cobradoEm: t.em, valor_cents: pago ? cents : 0,
      tipo: s.tipo === "otp" ? "NON_RENEWING_PURCHASE" : antes.length === 0 ? "INITIAL_PURCHASE" : "RENEWAL",
      fimDoTeste: s.tipo !== "otp" && antes.length > 0 && antes.every((x) => !(Number(x.usd?.gross ?? 0) > 0)),
    });
  });
}
const apiJanela = api.filter((t) => t.cobradoEm >= Date.parse(DESDE));
const repos = linhasDeReposicao(eventos.filter((e) => !interno(e)), apiJanela, LIDO_EM);
console.log("reposição:", repos.filter((r) => r.type !== "CANCELLATION").length, "cobranças +", repos.filter((r) => r.type === "CANCELLATION").length, "reembolsos");
const porDiaRepos = {}; for (const r of repos) { const k = brt(Date.parse(r.purchased_at)); porDiaRepos[k] = (porDiaRepos[k] ?? 0) + 1; }
console.log("reposição por dia:", JSON.stringify(porDiaRepos));

// 4) a conta nova
const novas = cobrancasDasLojas([...eventos, ...repos], interno);
const novo = somaPorDia(novas);
const soDiario = somaPorDia(cobrancasDasLojas(eventos, interno));

// 5) o RevenueCat tx a tx (régua da auditoria)
const verd = {};
for (const t of api) { if (!(t.valor_cents > 0)) continue; const d = brt(t.cobradoEm); const lj = t.loja === "app_store" ? "apple" : "play"; verd[d] ??= { apple: { n: 0, cents: 0 }, play: { n: 0, cents: 0 } }; verd[d][lj].n++; verd[d][lj].cents += t.valor_cents; }
const antigo = Object.fromEntries(JSON.parse(fs.readFileSync(`${AUD}/apple-03-por-dia.json`, "utf8")).map((d) => [d.dia, d]));

const z = { n: 0, cents: 0 };
const linhas = [];
const tot = { aA: 0, aN: 0, aR: 0, pA: 0, pN: 0, pR: 0, nA: 0, nN: 0, nR: 0, nP: 0, nPN: 0, nPR: 0 };
console.log("\n| dia | Apple antigo | Apple novo | Apple RC tx a tx | dif novo−RC | Play antigo | Play novo | Play RC tx a tx | dif novo−RC |");
console.log("|---|---|---|---|---|---|---|---|---|");
for (let d = "2026-10-28"; d <= "2026-12-01"; d = somaDias(d, 1)) {
  const a = antigo[d], n = novo[d] ?? { apple: z, play: z }, v = verd[d] ?? { apple: z, play: z };
  const aA = a ? a.painelApple : null, pA = a ? a.painelPlay : null;
  const l = { dia: d, appleAntigo: aA, appleNovo: [n.apple.n, n.apple.cents / 100], appleRC: [v.apple.n, v.apple.cents / 100], playAntigo: pA, playNovo: [n.play.n, n.play.cents / 100], playRC: [v.play.n, v.play.cents / 100] };
  linhas.push(l);
  const nov = d.startsWith("2026-11");
  if (nov) {
    tot.aA += aA?.[1] ?? 0; tot.aN += aA?.[0] ?? 0; tot.pA += pA?.[1] ?? 0; tot.pN += pA?.[0] ?? 0;
    tot.nA += n.apple.cents; tot.nN += n.apple.n; tot.aR += v.apple.cents; tot.nR += v.apple.n;
    tot.nP += n.play.cents; tot.nPN += n.play.n; tot.pR += v.play.cents; tot.nPR += v.play.n;
  }
  const f = (x) => (x ? `${x[0]} · ${x[1].toFixed(2)}` : "—");
  console.log(`| ${d.slice(8)}/${d.slice(5, 7)} | ${f(aA)} | ${n.apple.n} · ${R(n.apple.cents)} | ${v.apple.n} · ${R(v.apple.cents)} | ${R(n.apple.cents - v.apple.cents)} | ${f(pA)} | ${n.play.n} · ${R(n.play.cents)} | ${v.play.n} · ${R(v.play.cents)} | ${R(n.play.cents - v.play.cents)} |`);
}
console.log(`| **nov** | ${tot.aN} · ${tot.aA.toFixed(2)} | ${tot.nN} · ${R(tot.nA)} | ${tot.nR} · ${R(tot.aR)} | ${R(tot.nA - tot.aR)} | ${tot.pN} · ${tot.pA.toFixed(2)} | ${tot.nPN} · ${R(tot.nP)} | ${tot.nPR} · ${R(tot.pR)} | ${R(tot.nP - tot.pR)} |`);

// 6) diferenças tx a tx (novo × RC) em novembro, sem id de usuário (tx cortado)
const apiPorTx = new Map(api.map((t) => [t.transacao, t]));
const novPorTx = new Map(novas.filter((c) => c.valor_cents > 0).map((c) => [c.transacao, c]));
const difs = [];
for (const c of novPorTx.values()) { const t = apiPorTx.get(c.transacao); if (!c.dia.startsWith("2026-11")) continue; if (!t) difs.push(["só no diário", c.dia, c.origem, c.produto, R(c.valor_cents), c.transacao.slice(0, 8)]); else if (t.valor_cents !== c.valor_cents || brt(t.cobradoEm) !== c.dia) difs.push(["valor/dia diferente", c.dia, c.origem, c.produto, R(c.valor_cents), R(t.valor_cents), brt(t.cobradoEm), c.transacao.slice(0, 8)]); }
for (const t of api) { if (!(t.valor_cents > 0) || !brt(t.cobradoEm).startsWith("2026-11")) continue; if (!novPorTx.has(t.transacao)) difs.push(["só na API", brt(t.cobradoEm), t.loja, t.produto, R(t.valor_cents), t.transacao.slice(0, 8)]); }
console.log("\ndiferenças tx a tx em novembro (novo × RC):", difs.length); for (const x of difs) console.log("  ", JSON.stringify(x));

// 7) reembolsos que o diário descontou (prova do dia com reembolso)
const reemb = novas.filter((c) => c.reembolso_cents < 0 && c.dia >= "2026-11-01");
console.log("\ntransações com reembolso descontado (nov–dez):", reemb.length, JSON.stringify(reemb.map((c) => [c.dia, c.origem, c.produto, R(c.bruto_cents), R(c.reembolso_cents), R(c.valor_cents)])));
const soDiarioNov = Object.entries(soDiario).filter(([d]) => d >= "2026-11-10" && d.startsWith("2026-11")).reduce((s, [, x]) => [s[0] + x.apple.cents, s[1] + x.play.cents], [0, 0]);
console.log("só o diário (sem reposição), 10–30/11: apple", R(soDiarioNov[0]), "play", R(soDiarioNov[1]));

// 8) saídas
const SAIDA = process.env.SAIDA ?? "/private/tmp/painel-rc-conferencia.json";
fs.writeFileSync(SAIDA, JSON.stringify({ lidoEm: LIDO_EM, linhas, difs, reembolsos: reemb.map((c) => ({ dia: c.dia, origem: c.origem, produto: c.produto, bruto: c.bruto_cents, reembolso: c.reembolso_cents })) }, null, 1));
const q = (s) => (s === null || s === undefined ? "NULL" : typeof s === "number" || typeof s === "boolean" ? String(s) : `'${String(s).replace(/'/g, "''")}'`);
const cols = ["id", "type", "environment", "store", "product_id", "purchased_at", "event_at", "price_in_purchased_currency", "currency", "transaction_id", "motivo", "is_trial_conversion", "origem"];
const sql = [
  "-- Reposição do diário revenuecat_events pros dias antes do webhook gravar tudo (28/10–09/11) e reembolsos que só a API",
  `-- mostrava. Gerado por scripts/painel-rc/conferir.mjs com a API do RevenueCat lida em ${LIDO_EM}. Só linhas origem 'backfill' com id 'api:…'.`,
  "-- Idempotente (ON CONFLICT DO NOTHING). Desfazer: DELETE FROM public.revenuecat_events WHERE origem = 'backfill' AND id LIKE 'api:%';",
  "-- Sem conta de usuário: user_id/app_user_id ficam NULL (as internas já foram tiradas aqui).",
  `INSERT INTO public.revenuecat_events (${cols.join(", ")}, aliases, ids_anonimos, payload) VALUES`,
  repos.map((r) => `  (${cols.map((c) => q(r[c] ?? null)).join(", ")}, '{}', '{}', '{"v":1,"reposicao":true}'::jsonb)`).join(",\n"),
  "ON CONFLICT (id) DO NOTHING;",
].join("\n");
const ARQ_SQL = path.join(path.dirname(new URL(import.meta.url).pathname), "reposicao-lojas.sql");
fs.writeFileSync(ARQ_SQL, sql + "\n");
console.log("\nSQL:", ARQ_SQL, repos.length, "linhas");
