/**
 * SEGURANÇA (21/10): segredo no bundle.
 *
 * `import.meta.env` usado como VALOR (ex.: `import.meta.env as Record<…>`) faz o Vite colar o objeto env INTEIRO no
 * JS público — todas as VITE_* do ambiente e dos .env. O build local do 1.0.17 (dist/ e ios/App/App/public) saiu com
 * VITE_PORTA_QA_EMAIL/SENHA (conta de QA) em texto puro por causa de revenuecat.ts e venda/conteudo.ts.
 * Conferido com build de verdade (variáveis falsas): depois da troca, 0 arquivos com o env e 0 com a senha.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { resolve, join } from "node:path";
import { jsComEnvVazado } from "../../../scripts/env-vazado.mjs";

const RAIZ = resolve(__dirname, "../../..");

function arquivosDoApp(d: string, out: string[] = []): string[] {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) { if (n !== "test" && n !== "__snapshots__") arquivosDoApp(p, out); }
    else if (/\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n) && !n.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

describe("o código do app só lê variável de ambiente PELO NOME", () => {
  it("nenhum arquivo de src usa import.meta.env como objeto", () => {
    const culpados: string[] = [];
    for (const p of arquivosDoApp(resolve(RAIZ, "src"))) {
      const s = readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      if (/import\.meta\.env(?![.\w])/.test(s)) culpados.push(p.replace(RAIZ + "/", ""));
    }
    expect(culpados).toEqual([]);
  });
});

describe("a trava do preparar-loja (jsComEnvVazado)", () => {
  it("pega o env inteiro colado pelo Vite (o formato do build que vazou)", () => {
    expect(jsComEnvVazado('const e={BASE_URL:"/",DEV:!1,MODE:"production",PROD:!0,SSR:!1,VITE_X:"1"};')).toBe(true);
    expect(jsComEnvVazado('x={BASE_URL: "/", DEV: false, MODE: "production"}')).toBe(true);
  });
  it("pega nome de variável de QA / senha / admin", () => {
    expect(jsComEnvVazado('a.VITE_PORTA_QA_EMAIL')).toBe(true);
    expect(jsComEnvVazado('"VITE_ALGUMA_SENHA"')).toBe(true);
    expect(jsComEnvVazado('CORE_ADMIN_TOKEN')).toBe(true);
  });
  it("não acusa JS normal (inclusive o nome público das variáveis da Cakto)", () => {
    expect(jsComEnvVazado('const k="appl_abc";const c={VITE_VENDA_CAKTO_ANUAL:"x"};fetch("/rest/v1")')).toBe(false);
  });
  it("o preparar-loja chama a trava no build de produção e aborta", () => {
    const s = readFileSync(resolve(RAIZ, "scripts/preparar-loja.mjs"), "utf8");
    expect(s).toContain('import { jsComEnvVazado } from "./env-vazado.mjs"');
    const i = s.indexOf("jsComEnvVazado(readFileSync");
    expect(i).toBeGreaterThan(0);
    expect(s.slice(i, i + 600)).toContain("process.exit(1)");
  });
});

const rotas0 = (c: { rewrites: unknown }) => c.rewrites as Array<{ source: string; destination: string }>;
describe("cabeçalhos de segurança do site (vercel.json)", () => {
  const cfg = JSON.parse(readFileSync(resolve(RAIZ, "vercel.json"), "utf8")) as {
    headers?: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    rewrites: unknown[];
  };
  const todos = cfg.headers?.find((h) => h.source === "/(.*)")?.headers ?? [];
  const valor = (k: string) => todos.find((h) => h.key.toLowerCase() === k.toLowerCase())?.value;
  it("ninguém embute o site num iframe de fora (clickjacking no checkout/apagar conta)", () => {
    expect(valor("X-Frame-Options")).toBe("SAMEORIGIN");
    expect(valor("Content-Security-Policy")).toMatch(/frame-ancestors 'self'/);
  });
  it("nosniff + referrer sem caminho/query pra outros domínios", () => {
    expect(valor("X-Content-Type-Options")).toBe("nosniff");
    expect(valor("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
  });
  it("as rotas continuam as mesmas", () => {
    // 28/10: + /organizar → /landing.html (a landing nova, desligada por LANDING_NOVA; a página não carrega o app)
    // 29/10: + /vendas e /vendas/ → /vendas.html (o painel e o aviso de venda do dono, PWA própria)
    // 04/11: + /vida e /vida/ → /landing.html, /vida/obrigado e /vida/obrigado/ → /vida-obrigado.html (a LP v3 com checkout Hotmart)
    // 04/11: + /oferta e /oferta/ → /landing.html (a página atual a R$ 67,90 com o checkout Stripe)
    // 07/11: + /vitalicio e /vitalicio/ → /landing.html (a página nova da /oferta num link próprio)
    // 07–10/11: /vitalicio e /vitalicio/ passaram a ir pra /conhecer.html; + /vitalicio/demo(/) → /conhecer-demo.html e
    //   (10/11) /instalar, /instalar/, /instalar/demo, /instalar/demo/ (o funil de download das lojas)
    // 09/11: o catch-all deixa /assets de fora ("/((?!assets(?:/|$)).*)" → /index.html): arquivo de build que sumiu dá 404, não o app
    // 11/11 (main): + /simples, /simples/, /tiktok e /tiktok/ → /landing.html (a LP de uma tela e o link do TikTok)
    // 13/11 (main 77233b10): + /completo e /completo/ → /completo.html (a jornada do vitalício com o checkout Stripe novo)
    // 14/11 (main f3af88ec): + /pra-sempre e /pra-sempre/ → /pra-sempre.html (a LP do vitalício a R$ 27,90)
    // 15/11 (main 6961413a): + /pra-sempre-67 e /pra-sempre-67/ → /pra-sempre-67.html (a mesma LP a R$ 67,90)
    // 18/11 (ramo planos-34-97): + /escolha e /escolha/ → /landing.html (a página dos 2 planos, chave PLANOS_PAGINA)
    // 23/11 (ramo pagina-checkout): + /tudo e /tudo/ → /tudo.html (a página de venda que é o checkout, chave PAGINA_TUDO)
    // 23/11 (ramo pagina-dia): + /dia e /dia/ → /dia.html (a página "um dia inteiro no app", chave PAGINA_DIA)
    // 24/11 (main 52c32b23): + /2027 e /2027/ → /2027.html (a página do carrossel 2027; a conta daqui tinha ficado em 36)
    // 26/11 (ramo pagina-sem-financas-26-11): + /planner e /planner/ → /planner.html (a /tudo com outra vitrine, chave PAGINA_PLANNER)
    // 16/12 (ramo link-bio): + /download e /download/ → /download.html (o link da bio do Instagram)
    // 22/12 (ramo meu-2027-22-12): + /meu2027 e /meu-2027, com e sem a barra → /meu-2027.html (a brincadeira pública da retrospectiva)
    expect(cfg.rewrites).toHaveLength(46);
    expect(rotas0(cfg).find((r) => r.source === "/meu2027")?.destination).toBe("/meu-2027.html");
    expect(rotas0(cfg).find((r) => r.source === "/download")?.destination).toBe("/download.html");
    expect(rotas0(cfg).find((r) => r.source === "/2027")?.destination).toBe("/2027.html");
    expect(rotas0(cfg).find((r) => r.source === "/planner")?.destination).toBe("/planner.html");
    expect(rotas0(cfg).find((r) => r.source === "/tudo")?.destination).toBe("/tudo.html");
    expect(rotas0(cfg).find((r) => r.source === "/pra-sempre")?.destination).toBe("/pra-sempre.html");
    expect(rotas0(cfg).find((r) => r.source === "/simples")?.destination).toBe("/landing.html");
    expect(rotas0(cfg).find((r) => r.source === "/tiktok")?.destination).toBe("/landing.html");
    const rotas = (cfg.rewrites as Array<{ source: string; destination: string }>);
    expect(rotas[rotas.length - 1]).toEqual({ source: "/((?!assets(?:/|$)).*)", destination: "/index.html" });
    expect(rotas.find((r) => r.source === "/vitalicio")?.destination).toBe("/conhecer.html");
    expect(rotas.find((r) => r.source === "/instalar")?.destination).toBe("/instalar.html");
    expect((cfg.rewrites as Array<{ source: string }>).map((r) => r.source)).toContain("/organizar");
    expect((cfg.rewrites as Array<{ source: string }>).map((r) => r.source)).toContain("/vendas");
  });
});
