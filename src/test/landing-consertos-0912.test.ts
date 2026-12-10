/**
 * /organizar · OS CONSERTOS DA PÁGINA DE HOJE (09/12; críticas r1 e r2 da conversão — novidades-guardadas/2026-12-06/conversao/). Valem pra
 * TODA visita (os 2 braços do A/B do cartão, quando ele existir), por isso moram num commit próprio, ANTES do braço R, com o "pode" deles:
 *   1. o HTML = o landing.html do ar (origin/main 8c2d0df0, fixture) + EXATAMENTE os trechos de ./consertos-0912.ts; o <head> = o de hoje + o
 *      <style> dos consertos (o 1º <style> não muda); as regras desse <style>;
 *   2. o conteúdo: avaliações (uma por pessoa, "[…]", mês/ano, texto literal da loja), o passo 3 sem promessa, as Dúvidas sem "no Pix" e com
 *      "e-mail" inteiro, o preço do fim sem partir, o print de reserva @3x da demo (e a data dele);
 *   3. no jsdom: a página = a de hoje + os consertos (corpo, texto visível e eventos); a demo que não fica pronta em 8 s (selo, subtítulo, Pet
 *      no alto, o toque que tenta de novo, depois_de_parada); "já comprou" pela Stripe (recarga e OUTRA aba, com a faixa do topo); o pagamento
 *      que não abre ("Toque pra recarregar": o e-mail volta no campo).
 * A medição da página não ganha campo nenhum (só landing_demo_pronta.depois_de_parada e landing_cta {onde: "recarregar_pagamento"}, raros).
 * 09/12 rodada 4 (crítica r3): o relógio da demo parada só com o celular NA TELA (+ ms_celular_na_tela); o Pix da Stripe guardado no aparelho
 * (pago → "Pronto!"; esperando → "Ver meu Pix", o MESMO; vencido → apaga; recarga e outra sessão); o e-mail com domínio trocado segura o 1º
 * toque em Pagar; o selo "Abrindo Pet…" abaixo das abas e o subtítulo dos 16 sem "funcionando" com a demo parada; o print em AVIF; a caixa verde
 * sem "no Pix"; a faixa "Você já comprou" com botão de 44 px.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CONSERTOS_2_BRACOS, consertar, consertarCabeca, HTML_HOJE as HOJE, HTML_NOVO as HTML, RE_ESTILO_CONSERTOS } from "./consertos-0912";

const raiz = resolve(__dirname, "../..");
const corpoDe = (html: string) => html.match(/<body>([\s\S]*)<\/body>/)![1];
const cabecaDe = (html: string) => html.match(/<head>([\s\S]*)<\/head>/)![1];
const limpo = (s: string) => s.replace(/<!--[\s\S]*?-->/g, "").replace(/\s+/g, " ").trim();
const nb = (s: string | null | undefined) => String(s ?? "").replace(/ /g, " ").replace(/\s+/g, " ").trim();
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** largura × altura de um .webp (VP8, VP8L ou VP8X) — sem decodificar a imagem */
function tamanhoWebp(b: Buffer): [number, number] {
  const tipo = b.toString("ascii", 12, 16);
  if (tipo === "VP8 ") return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  if (tipo === "VP8L") { const v = b.readUInt32LE(21); return [(v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1]; }
  if (tipo === "VP8X") return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  throw new Error(`webp desconhecido: ${tipo}`);
}
/** largura × altura de um .avif (a caixa "ispe" do HEIF) — sem decodificar a imagem */
function tamanhoAvif(b: Buffer): [number, number] {
  const i = b.indexOf("ispe");
  if (i < 0 || b.toString("ascii", 4, 8) !== "ftyp") throw new Error("avif desconhecido");
  return [b.readUInt32BE(i + 8), b.readUInt32BE(i + 12)];
}

/* ───────── 1. o HTML ───────── */
describe("o HTML: o de hoje (origin/main 8c2d0df0, no ar) + os consertos, e só eles", () => {
  it("o corpo é IGUAL ao de hoje com os trechos de consertos-0912.ts (cada um acha 1 lugar; o velho saiu, o novo está)", () => {
    expect(limpo(corpoDe(HTML))).toBe(limpo(consertar(corpoDe(HOJE))));
    for (const c of CONSERTOS_2_BRACOS) { expect(HTML, c.nome).toContain(c.para); expect(HTML, c.nome).not.toContain(c.de); }
  });
  it("o <head> é o de hoje + o <style> dos consertos (depois do 1º <style>, que não muda) + o comentário do AB_PIX (rodada 4; nenhuma regra muda)", () => {
    expect(RE_ESTILO_CONSERTOS.test(HTML)).toBe(true);
    expect(cabecaDe(HTML).replace(RE_ESTILO_CONSERTOS, "")).toBe(consertarCabeca(cabecaDe(HOJE)));
    expect(HTML.match(/<style>([\s\S]*?)<\/style>/)![1]).toBe(HOJE.match(/<style>([\s\S]*?)<\/style>/)![1]);
    // fora do <style> dos consertos, o que muda no <head> é só comentário: sem os comentários, o <head> é o de hoje
    const semComentario = (h: string) => h.replace(/<!--[\s\S]*?-->/g, "");
    expect(semComentario(cabecaDe(HTML).replace(RE_ESTILO_CONSERTOS, ""))).toBe(semComentario(cabecaDe(HOJE)));
  });
  it("o <style> dos consertos: letra/cor do meio, a sugestão de e-mail com 39 px de toque (no mesmo lugar), o botão de recarregar e o selo da demo", () => {
    const css = HTML.match(RE_ESTILO_CONSERTOS)![0].replace(/<!--[\s\S]*?-->/, "").replace(/<\/?style>/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
    const regras = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1].trim(), m[2].trim()]);
    expect(regras).toEqual([
      ['.lp-demo-nota[data-so-lp="atual"]', "color: var(--suave);"],
      ["#avaliacoes .lp-aval figcaption", "font-size: 14px;"],
      ["#modulos .lp-mod-nome", "font-size: 14px;"],
      // 9 + 16 de linha + 14 = 39 px de toque; a margem de −7 em cima (até o pé do campo, sem cobrir o campo) e de −12 embaixo (até o botão de
      // pagar) devolve os 19 a mais: ocupa os 20 px de antes e o texto fica no mesmo y. 44 cobriria 5 px do campo no braço de hoje
      ["button.lp-sugestao", "font-size: 14.5px; line-height: 16px; padding: 9px 0 14px; margin: -7px 0 -12px;"],
      ["button.lp-erro-recarregar", "display: inline-block; margin: -12px 0; padding: 12px 0; border: 0; background: none; color: inherit; font: inherit; font-weight: 750; text-decoration: underline; text-underline-offset: 3px; cursor: pointer;"],
      // rodada 4 (crítica r3 meio-prova 3): o selo "Abrindo Pet…" logo abaixo das abas do app (no alto ele cobria o título do print); 30,4% da
      // largura do celular = o vão entre as abas e o 1º card nos 3 prints; sem cqw (navegador velho), 103 px = o vão no iPhone de 390
      [".lp-celular[data-selo-alto]", "container-type: inline-size;"],
      [".lp-celular[data-selo-alto] .lp-demo-carregando", "top: 103px; top: 30.4cqw; bottom: auto;"],
      [".lp-celular[data-parada]", "cursor: pointer;"],
    ]);
  });
});

/* ───────── 2. o conteúdo ───────── */
describe("o conteúdo dos consertos", () => {
  const meio = () => { const d = document.createElement("div"); d.innerHTML = corpoDe(HTML); return d; };
  it("avaliações do meio: 5 cartões de 5 avaliações diferentes, o texto das lojas (02/12) com '[…]' onde cortou, loja e mês/ano — sem nota, nome nem contagem", () => {
    const figs = [...meio().querySelectorAll("#avaliacoes .lp-aval")];
    // cada trecho é pedaço LITERAL de uma avaliação da coleta de 02/12 (raio-x-publico-02-12/dados; só maiúscula e ponto normalizados) e todo
    // corte tem "[…]". Cortadas pra o bloco ficar do tamanho de hoje (+10 px; as 5 inteiras davam +100 px, medido de 360 a 430 px)
    expect(figs.map((f) => nb(f.querySelector("blockquote")!.textContent))).toEqual([
      "“[…] muito bom pra quem quer se organizar em todas as áreas da vida.”", // App Store 16/10/2026 ("O Aplicativo é bem completo, tem de tudo e muito bom…")
      "“Que app incrível! Tudo que eu sempre quis num planner online. […] Vale cada centavo.”", // Google Play 29/08/2026 (antes partida em 2 cartões)
      "“Estou adorando o CORE! Super prático, fácil de usar […]”", // Google Play 26/09/2026 ("… e está me ajudando muito a organizar melhor minha rotina. Recomendo!")
      "“[…] Sem dúvidas, o mais completo que já usei até hoje.”", // App Store 16/09/2026 ("Uso desde a versão web e foi muito legal acompanhar a lapidação…")
      "“Sensacional, tudo em um único lugar.”", // Google Play 25/11/2026 (inteira)
    ]);
    // o que está entre "[…]" é pedaço contínuo do original (nenhuma frase inventada nem colada fora de ordem)
    const ORIGINAIS = [
      "O Aplicativo é bem completo, tem de tudo e muito bom pra quem quer se organizar em todas as áreas da vida",
      "Que app incrível! Tudo que eu sempre quis num planner online. É maravilhoso pra se organizar e motivar. Vale cada centavo.",
      "Estou adorando o Core! Super prático, fácil de usar e está me ajudando muito a organizar melhor minha rotina. Recomendo!",
      "Uso desde a versão web e foi muito legal acompanhar a lapidação durante o tempo de uso. Sem dúvidas, o mais completo que já usei até hoje.",
      "sensacional, tudo em um único lugar",
    ].map((o) => o.toLowerCase());
    figs.forEach((f, i) => {
      const pedacos = nb(f.querySelector("blockquote")!.textContent).replace(/^“|”$/g, "").split("[…]").map((x) => x.trim().replace(/\.$/, "").toLowerCase()).filter(Boolean);
      let desde = 0;
      for (const pd of pedacos) { const at = ORIGINAIS[i].indexOf(pd, desde); expect(at, `${i}: "${pd}"`).toBeGreaterThanOrEqual(0); desde = at + pd.length; }
    });
    expect(figs.map((f) => nb(f.querySelector("figcaption")!.textContent))).toEqual([
      "Avaliação na App Store · out/2026", "Avaliação na Google Play · ago/2026", "Avaliação na Google Play · set/2026", "Avaliação na App Store · set/2026", "Avaliação na Google Play · nov/2026",
    ]);
    expect(figs.map((f) => f.textContent).join(" ")).not.toMatch(/★|estrela|\d[,.]\d|Design ótimo/); // sem nota; a "Design ótimo…" não aparece na coleta de 02/12
  });
  it("o passo 3 sem promessa de resultado; as Dúvidas de renova/grátis sem 'no Pix' e com 'e-mail' que não parte no hífen (Pix e Hotmart)", () => {
    const d = meio();
    // a do SINTESE ("Comece pelo que mais aperta hoje. O resto espera.") ia a 2 linhas em 390/393 (a velha tem 1): esta tem as linhas da velha de 320 a 430 px
    expect(nb(d.querySelector("#como .lp-passos > li:last-child .lp-passo span")!.textContent)).toBe("Comece pelo que mais pesa. O resto espera.");
    expect(limpo(corpoDe(HTML))).not.toContain("5 minutos por dia já colocam");
    const resp = [...d.querySelectorAll('#duvidas details[data-so-ext="pix"] p')].map((p) => nb(p.textContent));
    expect(resp).toEqual(["Não. Você paga uma vez e o CORE é seu pra sempre. Nada é cobrado depois.", "Não, mas você tem 7 dias de garantia: se não gostar, devolvemos 100%. É só mandar um e-mail."]);
    for (const r of resp) expect(r).not.toContain("no Pix");
    // rodada 3 (crítica r2 oferta-pix-pos 2): "um e- / mail." em 375–393 px → o "e-mail" mora numa caixa que não quebra
    for (const ext of ["pix", "hotmart"]) {
      const p = [...d.querySelectorAll(`#duvidas details[data-so-ext="${ext}"]`)].find((x) => x.querySelector("summary")!.textContent!.includes("grátis"))!.querySelector("p")!;
      const nq = p.querySelector('span[style="white-space:nowrap"]');
      expect(nq?.textContent, ext).toBe("um e-mail"); // "um e-mail" junto: só o "e-mail" preso ficava sozinho na última linha em 375–393 px
    }
  });
  it("o preço do fim não parte entre 'R$' e o número (o script troca só o número: 27,90 → 19,90 com a Stripe)", () => {
    const d = meio();
    for (const sel of ['#fim h2[data-so-ext="pix"][data-so-oferta="sempre"]', '#fim h2[data-so-oferta="ano"]']) {
      expect(d.querySelector(sel)!.textContent, sel).toContain("R$ 27,90"); // espaço que não quebra
    }
  });
  it("o print de reserva: recorte @3x da demo de hoje (≥ 1.014 px de largura; altura ≥ 1,74 × a largura), o tamanho certo no HTML, Finanças/Rotina/Treino; a data da captura anotada", () => {
    const img = meio().querySelector("#lp-demo-img")!;
    const src = img.getAttribute("src")!;
    expect(src).toBe("/landing/demo-financas-3x.webp");
    const fin = tamanhoWebp(readFileSync(resolve(raiz, "public", src.slice(1))));
    expect([Number(img.getAttribute("width")), Number(img.getAttribute("height"))]).toEqual(fin);
    for (const m of ["financas", "rotina", "treino"]) {
      const [w, h] = tamanhoWebp(readFileSync(resolve(raiz, `public/landing/demo-${m}-3x.webp`)));
      expect(w, m).toBeGreaterThanOrEqual(1014);
      expect(h / w, m).toBeGreaterThanOrEqual(1.74);
    }
    const lt = readFileSync(resolve(raiz, "src/landing/landing.ts"), "utf8");
    expect(lt).toContain('const IMAGENS: Partial<Record<ModuloLanding, string>> = { financas: "/landing/demo-financas-3x.webp", rotina: "/landing/demo-rotina-3x.webp", treino: "/landing/demo-treino-3x.webp" };');
    // rodada 4 (crítica r3 técnico 1): o mesmo print em AVIF num <picture> (o WebP de reserva); os 2 do mesmo tamanho, o AVIF com menos da metade do peso
    const fonte = img.parentElement!.querySelector('source[type="image/avif"]')!;
    expect(img.parentElement!.tagName).toBe("PICTURE");
    expect(fonte.getAttribute("srcset")).toBe("/landing/demo-financas-3x.avif");
    expect(lt).toContain('const IMAGENS_AVIF: Partial<Record<ModuloLanding, string>> = { financas: "/landing/demo-financas-3x.avif", rotina: "/landing/demo-rotina-3x.avif", treino: "/landing/demo-treino-3x.avif" };');
    for (const m of ["financas", "rotina", "treino"]) {
      const avif = readFileSync(resolve(raiz, `public/landing/demo-${m}-3x.avif`));
      expect(tamanhoAvif(avif), m).toEqual(tamanhoWebp(readFileSync(resolve(raiz, `public/landing/demo-${m}-3x.webp`))));
      expect(avif.length, m).toBeLessThan(readFileSync(resolve(raiz, `public/landing/demo-${m}-3x.webp`)).length * 0.6);
    }
    // o print é da demo com as sementes da landing ("R$ 146 por dia"): a demo usa as mesmas em toda página que a embute
    expect(readFileSync(resolve(raiz, "src/pages/organizar/DemoDaLanding.tsx"), "utf8")).toMatch(/semente=\{financasNoNumeroDaLanding\}/);
    // rodada 3 (crítica r2 meio-prova 6 / técnico 3): o print é do dia em que foi tirado — a data mora ao lado (o gate da landing cobra ≤ 7 dias)
    const cap = JSON.parse(readFileSync(resolve(raiz, "src/landing/demo-print-3x.json"), "utf8")) as { capturado_em: string; arquivos: Record<string, string>; arquivos_avif: Record<string, string> };
    expect(cap.capturado_em).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Date.parse(`${cap.capturado_em}T12:00:00-03:00`)).toBeLessThanOrEqual(Date.now() + 864e5);
    expect(Object.keys(cap.arquivos).sort()).toEqual(["financas", "rotina", "treino"]);
    for (const [m, arq] of Object.entries(cap.arquivos)) expect(arq, m).toBe(`public/landing/demo-${m}-3x.webp`);
    for (const [m, arq] of Object.entries(cap.arquivos_avif)) expect(arq, m).toBe(`public/landing/demo-${m}-3x.avif`);
  });
  it("rodada 4 · a caixa verde do braço de hoje sem 'no Pix' (o /organizar aceita cartão) e com 'um e-mail' junto", () => {
    const g = meio().querySelector('.lp-garantia[data-so-ext="pix"]')!;
    expect(nb(g.textContent)).toBe("7 dias pra testar tudo.Não gostou? Devolvemos 100%, é só mandar um e-mail.");
    expect(g.querySelector('span[style="white-space:nowrap"]')?.textContent).toBe("um e-mail");
    expect(limpo(corpoDe(HTML))).not.toContain("Devolvemos 100% no Pix");
  });
  it("rodada 4 · a faixa 'Você já comprou' com botão de 44 px de toque (era 40)", async () => {
    const { CSS_POS } = await import("@/landing/pos-compra-app");
    expect(CSS_POS).toContain(".pc-faixa button{min-height:44px;");
    expect(CSS_POS).not.toContain(".pc-faixa button{min-height:40px;");
  });
  // o gate da landing (build-scripts-lp/testes-r3.sh) roda com GATE_LANDING=1: o print velho segura o gate, nunca o "npm run test" do push
  // (o hook de deploy roda a suíte inteira — um teste que vence com a data travaria qualquer subida, até a de um conserto urgente)
  it.runIf(process.env.GATE_LANDING === "1")("GATE_LANDING · o print de reserva da demo tem no máximo 7 dias (refazer: build-scripts-lp/poster-demo.mjs)", () => {
    const cap = JSON.parse(readFileSync(resolve(raiz, "src/landing/demo-print-3x.json"), "utf8")) as { capturado_em: string };
    const dias = (Date.now() - Date.parse(`${cap.capturado_em}T00:00:00-03:00`)) / 864e5;
    expect(dias, `o print é de ${cap.capturado_em}: refazer com o poster-demo.mjs (o número do "N dias até o fim do mês" e as despesas mudam com a data)`).toBeLessThanOrEqual(7);
  });
});

/* ───────── 3. a página no jsdom ───────── */
const corpoNovo = corpoDe(HTML).replace(/<script type="module"[^>]*><\/script>/, "");
const corpoHoje = () => consertar(corpoDe(HOJE)).replace(/<script type="module"[^>]*><\/script>/, "");
const estilos = (h: string) => [...h.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
const ESC = [...estilos(HTML).matchAll(/([^{}]+)\{\s*display:\s*none\s*!important;\s*\}/g)].flatMap((m) => m[1].replace(/\/\*[\s\S]*?\*\//g, "").split(",").map((x) => x.trim()).filter(Boolean));
const escondido = (el: Element) => ESC.some((sel) => { try { return el.matches(sel); } catch { return false; } });
function textoVisivel(el: Element): string {
  if (el.hasAttribute("hidden") || escondido(el) || getComputedStyle(el).display === "none" || el.tagName === "SCRIPT" || el.tagName === "STYLE" || el.tagName === "TEMPLATE") return "";
  let t = "";
  for (const n of el.childNodes) t += n.nodeType === Node.TEXT_NODE ? n.textContent : n.nodeType === Node.ELEMENT_NODE ? ` ${textoVisivel(n as Element)} ` : "";
  return t;
}
type Ev = Record<string, unknown> & { nome: string };
const eventos = (): Ev[] => ((window as unknown as { __eventosLanding?: Ev[] }).__eventosLanding ?? []);
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 390.0.0.28.85";
const UA_ORIGINAL = navigator.userAgent;
const usarUa = (ua: string) => Object.defineProperty(window.navigator, "userAgent", { value: ua, configurable: true });
const PK = "pk_test_EXEMPLO123";
let criadas: Array<Record<string, unknown>> = [];
let statusPago = false;
let fbq: ReturnType<typeof vi.fn>;
/** rodada 4: um servidor de mentira COM ESTADO entre as cargas da página (o stripe-criar e o stripe-status de verdade: a mesma ref → o
 *  mesmo PI; Pix gerado e não pago → a recarga devolve o MESMO QR; pago → "succeeded"; vencido → "requires_payment_method") */
const servidor = { status: "requires_action", pix: false, perguntas: [] as Array<{ ref: string; pi: string }> };
const QR_FALSO = () => ({ data: "00020126PIXSTRIPE1990", image_url_png: "https://qr.stripe.com/x.png", expires_at: Math.floor(Date.now() / 1000) + 1800 });
const apiDoServidor = () => ({
  criar: async (c: Record<string, unknown>) => {
    criadas.push(c);
    const base = { ok: true, clientSecret: "pi_777_secret_abc", pi: "pi_777", amount: 1990, currency: "brl", pagina: "organizar" };
    if (servidor.status === "succeeded") return { ...base, status: "succeeded" };
    if (servidor.pix && servidor.status === "requires_action") return { ...base, status: "requires_action", pix: QR_FALSO() };
    return { ...base, status: "requires_payment_method" };
  },
  status: async (c: { ref: string; pi: string }) => { servidor.perguntas.push(c); return { ok: true, status: servidor.status, pago: servidor.status === "succeeded", metodo: servidor.status === "succeeded" ? "pix" : null }; },
});
type Entrada = { isIntersecting: boolean; target: Element; boundingClientRect: { top: number }; intersectionRatio?: number };
class IOFake {
  static inst: IOFake[] = [];
  constructor(public cb: (e: Entrada[], o: IOFake) => void, public opts: { threshold?: number | number[] } = {}) { IOFake.inst.push(this); }
  observe() { /* noop */ } unobserve() { /* noop */ } disconnect() { /* noop */ } takeRecords() { return []; }
}
const IO_DO_SETUP = (window as unknown as { IntersectionObserver: unknown }).IntersectionObserver;
const trocarIO = (v: unknown) => { (window as unknown as { IntersectionObserver: unknown }).IntersectionObserver = v; (globalThis as unknown as { IntersectionObserver: unknown }).IntersectionObserver = v; };
const blocos = () => IOFake.inst.find((o) => o.opts.threshold === 0.15)!;
/** rodada 4: o observador do celular da demo (limiares 0 e 0,5) — `ratio` = quanto do celular está na tela */
const olhoNoCelular = () => IOFake.inst.find((o) => Array.isArray(o.opts.threshold) && (o.opts.threshold as number[]).includes(0.5))!;
const verCelular = (ratio: number) => { const o = olhoNoCelular(); o.cb([{ isIntersecting: ratio > 0, intersectionRatio: ratio, target: document.getElementById("lp-celular")!, boundingClientRect: { top: 100 } }], o); };

/** a página de hoje do /organizar (braço atual do AB_LP, oferta sempre, e-mail antes do Pix) no checkout Stripe (19,90).
 *  recarga = a MESMA aba (localStorage, sessionStorage e cookies ficam); outraAba = só o sessionStorage zera (localStorage e cookies ficam). */
async function abrirPagina(o: { html?: "hoje" | "novo"; recarga?: boolean; outraAba?: boolean; api?: unknown } = {}) {
  await dormir(20);
  (await import("@/landing/stripe-checkout"))._zerar();
  (await import("@/landing/pos-compra-app"))._zerarPosCompra();
  vi.resetModules();
  if (o.outraAba) sessionStorage.clear();
  else if (!o.recarga) {
    localStorage.clear(); sessionStorage.clear();
    for (const c of document.cookie.split(";")) { const n = c.split("=")[0].trim(); if (n) document.cookie = `${n}=; Max-Age=0; Path=/`; }
  }
  usarUa(IPHONE);
  window.history.replaceState(null, "", "/organizar?utm_content=c7&fbclid=abc");
  (window as unknown as { __eventosLanding?: Ev[] }).__eventosLanding = [];
  criadas = []; statusPago = false;
  fbq = vi.fn();
  (window as unknown as { fbq?: unknown }).fbq = fbq;
  (window as unknown as { __ofertaApi?: unknown }).__ofertaApi = o.api ?? {
    criar: async (c: Record<string, unknown>) => { criadas.push(c); return { ok: true, clientSecret: "pi_777_secret_abc", pi: "pi_777", amount: 1990, currency: "brl", pagina: "organizar" }; },
    status: async () => ({ ok: true, status: statusPago ? "succeeded" : "requires_action", pago: statusPago, metodo: statusPago ? "pix" : null }),
  };
  (window as unknown as { __stripeFalso?: unknown }).__stripeFalso = {
    elements: () => ({ create: () => ({ mount: (el: HTMLElement) => { el.innerHTML = '<div data-testid="pe-falso">PE</div>'; }, on: (e: string, cb: (x: unknown) => void) => { if (e === "ready") setTimeout(() => cb({}), 0); } }), submit: async () => ({}) }),
    createPaymentMethod: async () => ({ paymentMethod: { id: "pm_1" } }),
    paymentRequest: () => ({ canMakePayment: async () => ({ applePay: false, googlePay: false }) }),
    confirmPayment: async () => ({ paymentIntent: { id: "pi_777", status: "succeeded" } }),
    confirmPixPayment: async () => { servidor.pix = true; return { paymentIntent: { id: "pi_777", status: "requires_action", next_action: { type: "pix_display_qr_code", pix_display_qr_code: QR_FALSO() } } }; },
  };
  IOFake.inst = [];
  trocarIO(IOFake);
  const d = document.documentElement;
  for (const a of ["data-pagina", "data-checkout-ext", "data-vida", "data-checkout-aberto", "data-oem", "data-otp", "data-preco", "data-lpo", "data-bf", "data-uma"]) d.removeAttribute(a);
  d.setAttribute("data-t", "a"); d.setAttribute("data-oferta", "sempre"); d.setAttribute("data-checkout", "email"); d.setAttribute("data-lp", "atual"); d.setAttribute("data-cko", "atual"); d.setAttribute("data-pix", "atual");
  (window as unknown as { __landing?: unknown }).__landing = { t: "a", oferta: "sempre", checkout: "email", lp: "atual", pix: "atual", cko: "atual", org_stripe: "on", org_stripe_forcado: false, ab_org_stripe: "on", stripe_pk: PK };
  const h = o.html === "hoje" ? HOJE : HTML;
  document.head.querySelectorAll("style[data-teste-consertos]").forEach((s) => s.remove());
  const st = document.createElement("style"); st.setAttribute("data-teste-consertos", ""); st.textContent = estilos(h); document.head.appendChild(st);
  document.body.removeAttribute("style");
  document.body.innerHTML = o.html === "hoje" ? corpoHoje() : corpoNovo;
  const m = await import("@/landing/stripe-checkout"); m._zerar();
  await import("@/landing/landing");
  await vi.waitFor(() => { if (!eventos().some((e) => e.nome === "landing_html")) throw new Error("sem landing_html"); }, { timeout: 30000, interval: 20 });
  await dormir(150);
}
afterEach(() => { usarUa(UA_ORIGINAL); trocarIO(IO_DO_SETUP); (window as unknown as { __ofertaApi?: unknown }).__ofertaApi = undefined; (window as unknown as { __stripeFalso?: unknown }).__stripeFalso = undefined; });
const VOLATEIS = ["t_ms", "tela1_ms", "ttfb_ms", "landing_session_id", "landing_device_id", "atrib_em"];
const semVolateis = (e: Ev) => Object.fromEntries(Object.entries(e).filter(([k]) => !VOLATEIS.includes(k)));
const pagar = () => document.getElementById("oc-pagar") as HTMLButtonElement;
const campo = () => document.getElementById("lp-email-antes") as HTMLInputElement;
async function pagarNoCartao(email = "ana@exemplo.com") {
  campo().value = email; campo().dispatchEvent(new Event("input"));
  (document.getElementById("lp-pagar") as HTMLButtonElement).click();
  await vi.waitFor(() => { if (!document.querySelector('[data-testid="pe-falso"]') || !pagar() || pagar().hasAttribute("aria-disabled")) throw new Error("sem PE"); }, { timeout: 30000, interval: 20 });
}
async function pagarNoPix(email = "ana@exemplo.com") {
  await pagarNoCartao(email);
  pagar().click();
  await vi.waitFor(() => { if (!document.querySelector('[data-testid="oferta-pix"]')) throw new Error("sem pix"); }, { timeout: 30000, interval: 20 });
  statusPago = true;
  await vi.waitFor(() => { if (!document.querySelector('[data-testid="oferta-pago"] [data-testid="pos-compra"]')) throw new Error("sem pago"); }, { timeout: 30000, interval: 50 });
}

describe("a página no jsdom: a de hoje + os consertos", { timeout: 90000 }, () => {
  it("o corpo, o texto visível e os eventos são IGUAIS aos da página de hoje com os consertos (fixture origin/main + consertos-0912.ts)", async () => {
    await abrirPagina({ html: "hoje" });
    const htmlHoje = document.body.innerHTML, textoHoje = nb(textoVisivel(document.body)), evHoje = eventos().map(semVolateis);
    await abrirPagina();
    const corpo = document.body.cloneNode(true) as HTMLElement;
    expect(limpo(corpo.innerHTML)).toBe(limpo(htmlHoje));
    expect(nb(textoVisivel(document.body))).toBe(textoHoje);
    expect(eventos().map(semVolateis)).toEqual(evHoje);
    // a barra liga como hoje
    blocos().cb([{ isIntersecting: true, target: document.getElementById("modulos")!, boundingClientRect: { top: 100 } }], blocos());
    expect(document.getElementById("lp-fixo")!.hasAttribute("data-on")).toBe(true);
  });

  it("a demo que não fica pronta em 8 s: selo 'Tela real do app' (1× landing_demo_parada) e o subtítulo sem prometer 'toque'; Pet sem print: título na tela, selo no ALTO; o toque no celular parado tenta de novo; a demo pintando sincroniza (depois_de_parada)", async () => {
    await abrirPagina();
    const selo = () => document.querySelector("#lp-celular .lp-demo-carregando")!;
    const cel = document.getElementById("lp-celular")!;
    const sub = () => nb(document.querySelector('#demo > p.lp-p[data-so-lp="atual"]')!.textContent);
    expect(sub()).toBe("Toque, anote, mexa à vontade. São dados de exemplo.");
    const sub16 = () => nb(document.querySelector('#modulos > p.lp-p[data-so-lp="atual"]')!.textContent);
    expect(sub16()).toBe("Toque numa área pra ver ela funcionando aqui em cima.");
    const perto = IOFake.inst.find((o) => o.opts.threshold === 0.25)!;
    perto.cb([{ isIntersecting: true, target: document.getElementById("demo")!, boundingClientRect: { top: 300 } }], perto);
    verCelular(0.6); // rodada 4: o relógio dos 8 s só conta com o celular na tela (≥ 50%)
    const frame = document.getElementById("lp-demo-frame") as HTMLIFrameElement;
    expect(frame.getAttribute("src")).toBe("/organizar/demo?m=financas");
    expect(nb(selo().textContent)).toBe("Abrindo o app…");
    expect(selo().querySelector(".lp-gira")).not.toBeNull();
    expect(cel.hasAttribute("data-selo-alto")).toBe(false);
    await dormir(8300);
    expect(cel.hasAttribute("data-parada")).toBe(true);
    expect(nb(selo().textContent)).toBe("Tela real do app");
    expect(selo().querySelector(".lp-gira")).toBeNull();
    expect(sub()).toBe("Tela real do app, com dados de exemplo."); // rodada 3: nada de "Toque, anote, mexa à vontade" com o celular parado
    expect(sub16()).toBe("Toque numa área pra ver ela aqui em cima."); // rodada 4: os 16 também não prometem "funcionando"
    const parada = eventos().filter((e) => e.nome === "landing_demo_parada");
    expect(parada).toEqual([expect.objectContaining({ modulo: "financas" })]);
    expect(parada[0].ms_celular_na_tela as number).toBeGreaterThanOrEqual(8000); // rodada 4: ela olhou o celular parado por 8 s
    // o toque no celular parado: tenta de novo (o selo volta a girar, o subtítulo volta); a página da demo ainda não tinha chegado → o src fica
    cel.click();
    expect(cel.hasAttribute("data-parada")).toBe(false);
    expect(nb(selo().textContent)).toBe("Abrindo o app…");
    expect(sub()).toBe("Toque, anote, mexa à vontade. São dados de exemplo.");
    expect(sub16()).toBe("Toque numa área pra ver ela funcionando aqui em cima.");
    await dormir(8300);
    expect(cel.hasAttribute("data-parada")).toBe(true);
    expect(eventos().filter((e) => e.nome === "landing_demo_parada")).toHaveLength(1); // 1× por página
    // Pet (sem print): o título e a pílula seguem a tela (Finanças); o selo diz o que está abrindo, no ALTO do celular
    (document.querySelector('.lp-mod[data-m="pet"]') as HTMLButtonElement).click();
    expect(nb(document.getElementById("lp-demo-kicker")!.textContent)).toBe("Seu CORE · Finanças");
    expect(nb(selo().textContent)).toBe("Abrindo Pet…");
    expect(cel.hasAttribute("data-selo-alto")).toBe(true);
    expect([...document.querySelectorAll('.lp-pilula[aria-pressed="true"]')].map((b) => (b as HTMLElement).dataset.m)).toEqual(["financas"]);
    // Rotina (com print): o print e o título trocam juntos; o selo volta pro pé
    (document.querySelector('.lp-pilula[data-m="rotina"]') as HTMLButtonElement).click();
    expect(document.getElementById("lp-demo-img")!.getAttribute("src")).toBe("/landing/demo-rotina-3x.webp");
    expect(nb(document.getElementById("lp-demo-kicker")!.textContent)).toBe("Seu CORE · Rotina");
    expect(cel.hasAttribute("data-selo-alto")).toBe(false);
    // Pet de novo e a demo pinta em Pet: o título passa a ser o da demo; o pronto conta que veio depois do "parada"
    (document.querySelector('.lp-mod[data-m="pet"]') as HTMLButtonElement).click();
    expect(nb(document.getElementById("lp-demo-kicker")!.textContent)).toBe("Seu CORE · Rotina");
    window.dispatchEvent(new MessageEvent("message", { data: { tipo: "landing:pronta", modulo: "pet", ms: 1 }, origin: location.origin, source: frame.contentWindow }));
    expect(cel.hasAttribute("data-pronta")).toBe(true);
    expect(cel.hasAttribute("data-selo-alto")).toBe(false);
    expect(nb(document.getElementById("lp-demo-kicker")!.textContent)).toBe("Seu CORE · Pet");
    expect(sub()).toBe("Toque, anote, mexa à vontade. São dados de exemplo.");
    const pronta = eventos().find((e) => e.nome === "landing_demo_pronta")!;
    expect(pronta).toMatchObject({ modulo: "pet", depois_de_parada: true });
    expect(pronta.ms_celular_na_tela as number).toBeGreaterThanOrEqual(16000); // rodada 4: desde que o celular apareceu
    expect(eventos().filter((e) => e.nome === "landing_demo_parada")).toHaveLength(1);
  });

  it("rodada 4 · o relógio da demo parada só conta com o celular NA TELA: fora dela nada para (o download segue cedo); saiu antes dos 8 s, zera; a demo que pinta antes de o celular aparecer vai com ms_celular_na_tela null", async () => {
    await abrirPagina();
    const cel = document.getElementById("lp-celular")!;
    const perto = IOFake.inst.find((o) => o.opts.threshold === 0.25)!;
    perto.cb([{ isIntersecting: true, target: document.getElementById("demo")!, boundingClientRect: { top: 900 } }], perto);
    expect((document.getElementById("lp-demo-frame") as HTMLIFrameElement).getAttribute("src")).toBe("/organizar/demo?m=financas"); // baixa cedo, como antes
    verCelular(0); // ela ainda está lendo a 1ª tela (no iPhone a demo nem avisa "pronta" com o celular fora da tela)
    await dormir(8300);
    expect(cel.hasAttribute("data-parada")).toBe(false);
    expect(eventos().some((e) => e.nome === "landing_demo_parada")).toBe(false);
    verCelular(0.3); // apareceu um pedaço: ainda não conta
    await dormir(300);
    verCelular(0.7); // ≥ 50%: conta
    await dormir(4000);
    verCelular(0.2); // desceu antes dos 8 s: zera
    await dormir(5000);
    expect(cel.hasAttribute("data-parada")).toBe(false);
    verCelular(0.8); // voltou: 8 s de novo, do zero
    await dormir(5000);
    expect(cel.hasAttribute("data-parada")).toBe(false);
    await dormir(3400);
    expect(cel.hasAttribute("data-parada")).toBe(true);
    const ev = eventos().filter((e) => e.nome === "landing_demo_parada");
    expect(ev).toHaveLength(1);
    expect(ev[0].ms_celular_na_tela as number).toBeGreaterThanOrEqual(17000); // desde o 1º pedaço à vista
    // outra página: a demo pinta com o celular fora da tela (o Android) → ms_celular_na_tela null
    await abrirPagina();
    const perto2 = IOFake.inst.find((o) => o.opts.threshold === 0.25)!; // o observador da página nova
    perto2.cb([{ isIntersecting: true, target: document.getElementById("demo")!, boundingClientRect: { top: 900 } }], perto2);
    verCelular(0);
    const frame = document.getElementById("lp-demo-frame") as HTMLIFrameElement;
    window.dispatchEvent(new MessageEvent("message", { data: { tipo: "landing:pronta", modulo: "financas", ms: 1 }, origin: location.origin, source: frame.contentWindow }));
    expect(eventos().find((e) => e.nome === "landing_demo_pronta")).toMatchObject({ modulo: "financas", ms_celular_na_tela: null });
  });

  it("o toque no celular parado PEDE a demo de novo quando a página dela já chegou há mais de 8 s e o app não ficou pronto", async () => {
    await abrirPagina();
    const cel = document.getElementById("lp-celular")!;
    const frame = document.getElementById("lp-demo-frame") as HTMLIFrameElement;
    const perto = IOFake.inst.find((o) => o.opts.threshold === 0.25)!;
    perto.cb([{ isIntersecting: true, target: document.getElementById("demo")!, boundingClientRect: { top: 300 } }], perto);
    verCelular(1); // rodada 4: o celular na tela (o relógio conta)
    frame.dispatchEvent(new Event("load")); // a página da demo chegou (o app não avisou "pronta")
    await dormir(8300);
    expect(cel.hasAttribute("data-parada")).toBe(true);
    const antes = frame.src;
    let pedidos = 0;
    const desc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "src")!;
    Object.defineProperty(frame, "src", { configurable: true, get: () => desc.get!.call(frame), set: (v: string) => { pedidos++; desc.set!.call(frame, v); } });
    cel.click();
    expect(pedidos).toBe(1); // pediu de novo (o mesmo endereço)
    expect(frame.src).toBe(antes);
    expect(cel.hasAttribute("data-parada")).toBe(false);
    // um toque logo depois (a página ainda chegando): não recomeça
    cel.click();
    expect(pedidos).toBe(1);
  });

  it("pagou pela Stripe: fica marcada 'já comprou' (cookie + localStorage); o cartão vira 'Você já tem o CORE' e a barra para de vender; a tela do Pix diz 'seu e-mail' sem partir; recarregou: o 'Pronto!' reabre", async () => {
    await abrirPagina();
    await pagarNoCartao("ana@exemplo.com");
    pagar().click();
    await vi.waitFor(() => { if (!document.querySelector('[data-testid="oferta-pix"]')) throw new Error("sem pix"); }, { timeout: 30000, interval: 20 });
    // rodada 3 (crítica r2 oferta-pix-pos 2): "seu e-mail." cai junto na última linha (antes, em 390, o "e-mail." ficava sozinho)
    expect(document.querySelector('[data-testid="oferta-pix"]')!.innerHTML).toContain('<span style="white-space:nowrap">seu e-mail</span>');
    statusPago = true;
    await vi.waitFor(() => { if (!document.querySelector('[data-testid="oferta-pago"] [data-testid="pos-compra"]')) throw new Error("sem pago"); }, { timeout: 30000, interval: 50 });
    expect(document.cookie).toMatch(/core_ln_comprou=1\.\d+\.stripe/);
    expect(JSON.parse(localStorage.getItem("landing-comprou-v1")!)).toMatchObject({ v: 1, oferta: "stripe", email: "ana@exemplo.com" });
    const card = document.getElementById("lp-card")!;
    expect(card.querySelector('[data-testid="landing-ja-tem"]')).not.toBeNull();
    expect(nb(card.textContent)).toContain("Você já tem o CORE");
    expect(card.querySelector('a[data-loja="ios"]')!.getAttribute("href")).toContain("apps.apple.com");
    expect(card.querySelector('a[data-loja="android"]')!.getAttribute("href")).toContain("play.google.com");
    blocos().cb([{ isIntersecting: true, target: document.getElementById("modulos")!, boundingClientRect: { top: 100 } }], blocos());
    expect(document.getElementById("lp-fixo")!.hasAttribute("data-on")).toBe(false);
    expect(fbq.mock.calls.filter((c) => c[1] === "Purchase")).toHaveLength(1);
    // recarregou a MESMA aba: o "Pronto!" reabre (o sessionStorage da aba), sem a faixa por baixo
    await abrirPagina({ recarga: true });
    await vi.waitFor(() => { if (!document.querySelector('[data-testid="pos-tela-cheia"]')) throw new Error("sem o pronto de novo"); }, { timeout: 30000, interval: 50 });
    expect(document.querySelector('#lp-card [data-testid="landing-ja-tem"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="pos-faixa"]')).toBeNull();
    expect(eventos().filter((e) => e.nome === "landing_ja_tem")).toEqual([expect.objectContaining({ via: "marcador" })]);
    expect(eventos().find((e) => e.nome === "pos_compra_view")).toMatchObject({ via: "recarga" });
  });

  it("rodada 3 · pagou e abriu a página NOUTRA aba (35 de 39 que voltaram): a faixa 'Você já comprou o CORE ✓' no topo, sem a tela cheia; 'Ver como entrar no app' abre o passo a passo; 'Não fui eu' tira a faixa e a oferta volta", async () => {
    await abrirPagina();
    await pagarNoPix("ana@exemplo.com");
    await abrirPagina({ outraAba: true });
    await vi.waitFor(() => { if (!document.querySelector('[data-testid="pos-faixa"]')) throw new Error("sem a faixa"); }, { timeout: 30000, interval: 50 });
    const faixa = document.querySelector('[data-testid="pos-faixa"]')!;
    expect(faixa.parentElement).toBe(document.body);
    expect(document.body.firstElementChild).toBe(faixa); // no topo da página
    expect(nb(faixa.querySelector("b")!.textContent)).toBe("Você já comprou o CORE ✓");
    expect(nb(faixa.querySelector("button")!.textContent)).toBe("Ver como entrar no app");
    expect(document.querySelector('[data-testid="pos-tela-cheia"]')).toBeNull();
    expect(document.querySelector('#lp-card [data-testid="landing-ja-tem"]')).not.toBeNull();
    expect(eventos().filter((e) => e.nome === "landing_ja_tem")).toEqual([expect.objectContaining({ via: "marcador" })]);
    expect(eventos().some((e) => e.nome === "pos_compra_view")).toBe(false); // a faixa sozinha não conta como "viu o pós-compra"
    (faixa.querySelector('[data-testid="pos-faixa-abrir"]') as HTMLButtonElement).click();
    expect(document.querySelector('[data-testid="pos-tela-cheia"] [data-testid="pos-compra"]')).not.toBeNull();
    expect(nb(document.querySelector('[data-testid="pos-email"]')!.textContent)).toContain("ana@exemplo.com");
    expect(eventos().find((e) => e.nome === "pos_compra_view")).toMatchObject({ via: "faixa" });
    // outra aba de novo, e "Não fui eu que comprei": a faixa sai junto com o "Você já tem"
    await abrirPagina({ outraAba: true });
    await vi.waitFor(() => { if (!document.querySelector('[data-testid="pos-faixa"]')) throw new Error("sem a faixa"); }, { timeout: 30000, interval: 50 });
    (document.getElementById("lp-nao-fui-eu") as HTMLButtonElement).click();
    expect(document.querySelector('[data-testid="pos-faixa"]')).toBeNull();
    expect(document.querySelector('#lp-card [data-testid="landing-ja-tem"]')).toBeNull();
    expect(document.getElementById("lp-pagar")).not.toBeNull();
  });

  it("quem nunca comprou não vê a faixa (e a abertura de hoje não muda)", async () => {
    await abrirPagina();
    await dormir(300);
    expect(document.querySelector('[data-testid="pos-faixa"]')).toBeNull();
    expect(document.querySelector('[data-testid="pos-tela-cheia"]')).toBeNull();
    // e o preço do fim, com o espaço que não quebra, também vira 19,90 com a Stripe (o script troca só o número)
    expect(document.querySelector('#fim h2[data-so-ext="pix"][data-so-oferta="sempre"]')!.textContent).toBe("Sua vida inteira num app só, por R$ 19,90. Pra sempre.");
  });

  it("rodada 3 · o pagamento que não abre (o pedaço do checkout não carregou): 'Não deu pra abrir o pagamento. Toque pra recarregar.' — o toque guarda o e-mail na aba e recarrega; na volta o e-mail está no campo", async () => {
    vi.doMock("@/landing/stripe-checkout", () => ({ _zerar: () => {}, preaquecerStripe: () => {}, abrirCheckout: () => { throw new Error("chunk"); } }));
    try {
      await abrirPagina();
      campo().value = "ana@exemplo.com"; campo().dispatchEvent(new Event("input"));
      (document.getElementById("lp-pagar") as HTMLButtonElement).click();
      await vi.waitFor(() => { if (!document.querySelector("#lp-pix .lp-erro")) throw new Error("sem erro"); }, { timeout: 30000, interval: 20 });
      const erro = document.querySelector("#lp-pix .lp-erro")!;
      expect(nb(erro.textContent)).toBe("Não deu pra abrir o pagamento. Toque pra recarregar.");
      const botao = erro.querySelector<HTMLButtonElement>("button[data-recarregar-pagamento]")!;
      expect(botao.textContent).toBe("Toque pra recarregar.");
      expect(eventos().find((e) => e.nome === "landing_erro")).toMatchObject({ onde: "chunk_stripe_organizar" });
      // tocar em Pagar de novo tenta de novo (o aviso some enquanto tenta e volta se falhar de novo)
      (document.getElementById("lp-pagar") as HTMLButtonElement).click();
      await vi.waitFor(() => { if (!document.querySelector("#lp-pix .lp-erro button[data-recarregar-pagamento]")) throw new Error("sem erro"); }, { timeout: 30000, interval: 20 });
      expect(eventos().filter((e) => e.nome === "landing_erro" && e.onde === "chunk_stripe_organizar")).toHaveLength(2);
      document.querySelector<HTMLButtonElement>("#lp-pix button[data-recarregar-pagamento]")!.click();
      expect(eventos().find((e) => e.nome === "landing_cta" && e.onde === "recarregar_pagamento")).toBeTruthy();
      expect(JSON.parse(sessionStorage.getItem("organizar-recarregar-pagamento")!)).toMatchObject({ email: "ana@exemplo.com", em: expect.any(Number) });
    } finally { vi.doUnmock("@/landing/stripe-checkout"); vi.resetModules(); }
    // a página recarregou (a mesma aba): o e-mail está no campo e a marca da recarga saiu
    await abrirPagina({ recarga: true });
    expect(campo().value).toBe("ana@exemplo.com");
    expect(sessionStorage.getItem("organizar-recarregar-pagamento")).toBeNull();
  });
});

/* ───────── 4. rodada 4 (crítica r3 oferta-pix-pos MÉDIA): o Pix da Stripe guardado no aparelho ───────── */
const zerarServidor = () => { servidor.status = "requires_action"; servidor.pix = false; servidor.perguntas = []; };
/** gera o Pix no cartão (o e-mail no campo → camada → "Gerar Pix") e fica na tela do QR, sem pagar */
async function gerarPixSemPagar(email = "ana@exemplo.com") {
  await pagarNoCartao(email);
  pagar().click();
  await vi.waitFor(() => { if (!document.querySelector('[data-testid="oferta-pix"]')) throw new Error("sem pix"); }, { timeout: 30000, interval: 20 });
}
const refsCriadas = () => [...new Set(criadas.map((c) => String(c.ref)))];
/** a página do Pix "sumiu" (ela foi pro banco): a camada da página velha para de vigiar ANTES de o servidor mudar (senão ela veria o pago) */
const paginaSumiu = async () => { (await import("@/landing/stripe-checkout"))._zerar(); servidor.perguntas = []; };
const faixaPix = () => document.querySelector('[data-testid="pix-esperando-faixa"]');

describe("rodada 4 · as regras do Pix guardado (sem página)", () => {
  it("estadoDoPixGuardado: succeeded → pago; requires_action → esperando; processing → processando; requires_payment_method/canceled → vencido; sem resposta ou ok:false → erro", async () => {
    const { estadoDoPixGuardado } = await import("@/landing/regras");
    expect(estadoDoPixGuardado(null)).toBe("erro");
    expect(estadoDoPixGuardado({ ok: false })).toBe("erro");
    expect(estadoDoPixGuardado({ ok: true, status: "succeeded", pago: true })).toBe("pago");
    expect(estadoDoPixGuardado({ ok: true, status: "requires_action", pago: false })).toBe("esperando");
    expect(estadoDoPixGuardado({ ok: true, status: "processing", pago: false })).toBe("processando");
    expect(estadoDoPixGuardado({ ok: true, status: "requires_payment_method", pago: false })).toBe("vencido");
    expect(estadoDoPixGuardado({ ok: true, status: "canceled", pago: false })).toBe("vencido");
  });
  it("gravarPixStripe / lerPixStripe: ref e PI conferidos; e-mail só no localStorage; sem o localStorage (o Instagram zera), o cookie ainda traz a ref e o PI; passou de 24 h = nada", async () => {
    localStorage.clear(); for (const c of document.cookie.split(";")) { const n = c.split("=")[0].trim(); if (n) document.cookie = `${n}=; Max-Age=0; Path=/`; }
    const { gravarPixStripe, lerPixStripe, esquecerPixStripe } = await import("@/landing/marcador");
    const agora = Date.now();
    gravarPixStripe({ ref: "ref-valida-123", pi: "pi_ABC123", email: " Ana@Exemplo.com " }, agora);
    expect(lerPixStripe(agora + 60e3)).toEqual({ ref: "ref-valida-123", pi: "pi_ABC123", email: "ana@exemplo.com", em: agora });
    localStorage.clear(); // o Instagram zerou o storage: o cookie segura
    expect(lerPixStripe(agora + 60e3)).toEqual({ ref: "ref-valida-123", pi: "pi_ABC123", email: null, em: agora });
    expect(lerPixStripe(agora + 24 * 3600e3 + 1)).toBeNull();
    gravarPixStripe({ ref: "x", pi: "pi_ABC123" }, agora); // ref inválida: nada muda
    expect(lerPixStripe(agora + 60e3)?.ref).toBe("ref-valida-123");
    gravarPixStripe({ ref: "ref-valida-123", pi: "nao-e-pi" }, agora);
    expect(lerPixStripe(agora + 60e3)?.pi).toBe("pi_ABC123");
    esquecerPixStripe();
    expect(lerPixStripe(agora + 60e3)).toBeNull();
  });
});

describe("rodada 4 · voltou com um Pix da Stripe gerado neste aparelho (a aba recriada, o anúncio de novo, a recarga)", { timeout: 120000 }, () => {
  it("ao gerar o Pix, a ref e o PI ficam no aparelho (cookie SEM e-mail + localStorage com o e-mail, 24 h); nenhum evento leva a ref", async () => {
    zerarServidor();
    await abrirPagina({ api: apiDoServidor() });
    await gerarPixSemPagar("ana@exemplo.com");
    const ref = sessionStorage.getItem("organizar-stripe-ref")!;
    expect(ref).toMatch(/^[A-Za-z0-9-]{8,64}$/);
    const ls = JSON.parse(localStorage.getItem("landing-pix-stripe-v1")!);
    expect(ls).toMatchObject({ v: 1, ref, pi: "pi_777", email: "ana@exemplo.com", em: expect.any(Number) });
    const ck = decodeURIComponent(document.cookie.split("; ").find((c) => c.startsWith("core_ln_pix_st="))!.split("=").slice(1).join("="));
    expect(JSON.parse(ck)).toEqual({ r: ref, p: "pi_777", t: ls.em });
    expect(ck).not.toContain("@");
    expect(JSON.stringify(eventos())).not.toContain(ref);
  });

  it("PAGO no banco com a página do Pix fechada e volta noutra sessão: 'Pronto!' em tela cheia (com o e-mail), 'Você já tem o CORE', a barra não vende, o guardado sai; fechar = a faixa 'Você já comprou'; sem Purchase do navegador", async () => {
    zerarServidor();
    await abrirPagina({ api: apiDoServidor() });
    await gerarPixSemPagar("ana@exemplo.com");
    const ref = sessionStorage.getItem("organizar-stripe-ref")!;
    await paginaSumiu();
    servidor.status = "succeeded"; // pagou no app do banco; a página do Pix sumiu sem ver o pago
    await abrirPagina({ outraAba: true, api: apiDoServidor() });
    await vi.waitFor(() => { if (!document.querySelector('[data-testid="pos-tela-cheia"] [data-testid="pos-compra"]')) throw new Error("sem o pronto"); }, { timeout: 30000, interval: 50 });
    expect(servidor.perguntas).toEqual([{ ref, pi: "pi_777" }]);
    expect(nb(document.querySelector('[data-testid="pos-email"]')!.textContent)).toContain("ana@exemplo.com");
    expect(document.querySelector('#lp-card [data-testid="landing-ja-tem"]')).not.toBeNull();
    expect(eventos().find((e) => e.nome === "landing_stripe_volta")).toMatchObject({ estado: "pago", pi: "pi_777", mesma_aba: false, tem_email: true, min_desde_pix: 0 });
    expect(eventos().filter((e) => e.nome === "landing_ja_tem")).toEqual([expect.objectContaining({ via: "pix_volta" })]);
    expect(eventos().find((e) => e.nome === "pos_compra_view")).toMatchObject({ via: "pix_volta" });
    expect(document.cookie).toMatch(/core_ln_comprou=1\.\d+\.stripe/);
    expect(localStorage.getItem("landing-pix-stripe-v1")).toBeNull();
    expect(document.cookie).not.toMatch(/core_ln_pix_st=/);
    expect(fbq.mock.calls.filter((c) => c[1] === "Purchase")).toHaveLength(0); // a CAPI do servidor já mandou o dela
    blocos().cb([{ isIntersecting: true, target: document.getElementById("modulos")!, boundingClientRect: { top: 100 } }], blocos());
    expect(document.getElementById("lp-fixo")!.hasAttribute("data-on")).toBe(false);
    (document.querySelector('[data-testid="pos-tela-cheia"] .pc-cheia-barra button') as HTMLButtonElement).click();
    expect(document.querySelector('[data-testid="pos-faixa"]')).not.toBeNull();
    // e a próxima volta já é pelo marcador de compra (sem perguntar ao servidor)
    servidor.perguntas = [];
    await abrirPagina({ outraAba: true, api: apiDoServidor() });
    await vi.waitFor(() => { if (!document.querySelector('[data-testid="pos-faixa"]')) throw new Error("sem a faixa"); }, { timeout: 30000, interval: 50 });
    expect(servidor.perguntas).toEqual([]);
    expect(eventos().some((e) => e.nome === "landing_stripe_volta")).toBe(false);
  });

  it("RECARGA da mesma aba com o Pix ESPERANDO: o e-mail volta no campo, a faixa 'Seu Pix de R$ 19,90 está esperando · Ver meu Pix' no topo; o toque abre o MESMO Pix (nenhum pedido novo)", async () => {
    zerarServidor();
    await abrirPagina({ api: apiDoServidor() });
    await gerarPixSemPagar("ana@exemplo.com");
    const ref = sessionStorage.getItem("organizar-stripe-ref")!;
    await paginaSumiu();
    await abrirPagina({ recarga: true, api: apiDoServidor() });
    await vi.waitFor(() => { if (!faixaPix()) throw new Error("sem a faixa do pix"); }, { timeout: 30000, interval: 50 });
    expect(campo().value).toBe("ana@exemplo.com");
    expect(document.body.firstElementChild).toBe(faixaPix());
    expect(nb(faixaPix()!.querySelector("b")!.textContent)).toBe("Seu Pix de R$ 19,90 está esperando");
    expect(nb(faixaPix()!.querySelector("button")!.textContent)).toBe("Ver meu Pix");
    expect(eventos().find((e) => e.nome === "landing_stripe_volta")).toMatchObject({ estado: "esperando", mesma_aba: true, tem_email: true });
    expect(document.querySelector('#lp-card [data-testid="landing-ja-tem"]')).toBeNull(); // ainda não pagou: a oferta fica
    criadas = [];
    (faixaPix()!.querySelector("button") as HTMLButtonElement).click();
    expect(eventos().find((e) => e.nome === "landing_cta" && e.onde === "ver_meu_pix")).toBeTruthy();
    await vi.waitFor(() => { if (!document.querySelector('[data-testid="oferta-pix"]')) throw new Error("sem o pix"); }, { timeout: 30000, interval: 20 });
    expect(faixaPix()).toBeNull();
    expect(refsCriadas()).toEqual([ref]); // o servidor devolveu o MESMO QR, na mesma ref
    servidor.status = "succeeded";
    await vi.waitFor(() => { if (!document.querySelector('[data-testid="oferta-pago"] [data-testid="pos-compra"]')) throw new Error("sem pago"); }, { timeout: 30000, interval: 50 });
    expect(localStorage.getItem("landing-pix-stripe-v1")).toBeNull();
  });

  it("OUTRA sessão com o Pix ESPERANDO e ela toca no 'Pagar' do cartão (não na faixa): a camada abre no MESMO pedido — nenhum Pix novo", async () => {
    zerarServidor();
    await abrirPagina({ api: apiDoServidor() });
    await gerarPixSemPagar("ana@exemplo.com");
    const ref = sessionStorage.getItem("organizar-stripe-ref")!;
    await paginaSumiu();
    await abrirPagina({ outraAba: true, api: apiDoServidor() });
    await vi.waitFor(() => { if (!faixaPix()) throw new Error("sem a faixa do pix"); }, { timeout: 30000, interval: 50 });
    expect(eventos().find((e) => e.nome === "landing_stripe_volta")).toMatchObject({ estado: "esperando", mesma_aba: false });
    expect(sessionStorage.getItem("organizar-stripe-ref")).toBe(ref); // voltou pra aba
    criadas = [];
    (document.getElementById("lp-pagar") as HTMLButtonElement).click();
    await vi.waitFor(() => { if (!document.querySelector('[data-testid="oferta-pix"]')) throw new Error("sem o pix"); }, { timeout: 30000, interval: 20 });
    expect(refsCriadas()).toEqual([ref]);
    expect(faixaPix()).toBeNull();
  });

  it("09/12 · OUTRA sessão com o Pix ESPERANDO e ela TROCA o e-mail antes do 'Pagar': pedido NOVO (ref nova, e-mail novo no PI) — nunca o Pix do e-mail velho", async () => {
    zerarServidor();
    await abrirPagina({ api: apiDoServidor() });
    await gerarPixSemPagar("ana.um@exemplo.com");
    const ref = sessionStorage.getItem("organizar-stripe-ref")!;
    await paginaSumiu();
    await abrirPagina({ outraAba: true, api: apiDoServidor() });
    await vi.waitFor(() => { if (!faixaPix()) throw new Error("sem a faixa do pix"); }, { timeout: 30000, interval: 50 });
    campo().value = "ana.dois@exemplo.com";
    campo().dispatchEvent(new Event("input", { bubbles: true }));
    criadas = [];
    (document.getElementById("lp-pagar") as HTMLButtonElement).click();
    await vi.waitFor(() => { if (!criadas.length) throw new Error("sem pedido"); }, { timeout: 30000, interval: 20 });
    expect(refsCriadas()).not.toContain(ref);
    expect(sessionStorage.getItem("organizar-stripe-ref")).not.toBe(ref);
    expect(eventos().some((e) => e.nome === "landing_stripe_volta_email_trocado")).toBe(true);
    expect(faixaPix()).toBeNull();
  });

  it("ESPERANDO e ela fica na página: o pagamento cai (a cada 5 s) → 'Pronto!' sozinho (landing_stripe_volta {estado: pago, depois_de_esperar})", async () => {
    zerarServidor();
    await abrirPagina({ api: apiDoServidor() });
    await gerarPixSemPagar("ana@exemplo.com");
    await paginaSumiu();
    await abrirPagina({ outraAba: true, api: apiDoServidor() });
    await vi.waitFor(() => { if (!faixaPix()) throw new Error("sem a faixa do pix"); }, { timeout: 30000, interval: 50 });
    servidor.status = "succeeded";
    await vi.waitFor(() => { if (!document.querySelector('[data-testid="pos-tela-cheia"] [data-testid="pos-compra"]')) throw new Error("sem o pronto"); }, { timeout: 12000, interval: 100 });
    expect(faixaPix()).toBeNull();
    expect(eventos().filter((e) => e.nome === "landing_stripe_volta").map((e) => [e.estado, e.depois_de_esperar ?? false])).toEqual([["esperando", false], ["pago", true]]);
    expect(document.querySelector('#lp-card [data-testid="landing-ja-tem"]')).not.toBeNull();
  });

  it("VENCIDO (o Pix passou dos 30 min sem pagar): nada aparece, o guardado sai, o e-mail fica no campo", async () => {
    zerarServidor();
    await abrirPagina({ api: apiDoServidor() });
    await gerarPixSemPagar("ana@exemplo.com");
    await paginaSumiu();
    servidor.status = "requires_payment_method";
    await abrirPagina({ outraAba: true, api: apiDoServidor() });
    await vi.waitFor(() => { if (!eventos().some((e) => e.nome === "landing_stripe_volta")) throw new Error("sem volta"); }, { timeout: 30000, interval: 50 });
    expect(eventos().find((e) => e.nome === "landing_stripe_volta")).toMatchObject({ estado: "vencido" });
    await dormir(200);
    expect(faixaPix()).toBeNull();
    expect(document.querySelector('[data-testid="pos-tela-cheia"]')).toBeNull();
    expect(localStorage.getItem("landing-pix-stripe-v1")).toBeNull();
    expect(campo().value).toBe("ana@exemplo.com");
  });

  it("quem nunca gerou Pix (ou o guardado passou de 24 h): nenhuma pergunta ao servidor, nada aparece", async () => {
    zerarServidor();
    await abrirPagina({ api: apiDoServidor() });
    await dormir(300);
    expect(servidor.perguntas).toEqual([]);
    expect(eventos().some((e) => e.nome === "landing_stripe_volta")).toBe(false);
    // guardado velho (25 h): ignorado
    const { gravarPixStripe } = await import("@/landing/marcador");
    gravarPixStripe({ ref: "abcdef12-3456-7890", pi: "pi_velho1", email: "ana@exemplo.com" }, Date.now() - 25 * 3600e3);
    await abrirPagina({ outraAba: true, api: apiDoServidor() });
    await dormir(300);
    expect(servidor.perguntas).toEqual([]);
    expect(faixaPix()).toBeNull();
  });
});

/* ───────── 5. rodada 4 (crítica r3 visitante-frio 1): o domínio trocado segura o 1º toque em Pagar ───────── */
describe("rodada 4 · e-mail com domínio trocado ('@gmial.com'): o 1º toque em Pagar mostra a sugestão e NÃO abre o pagamento", { timeout: 90000 }, () => {
  const sugestao = () => document.getElementById("lp-email-antes-sugestao") as HTMLButtonElement;
  it("1º toque: a sugestão à vista, nada de camada; o 2º toque com o MESMO e-mail segue com o que ela digitou (aceitou: false)", async () => {
    await abrirPagina();
    campo().value = "ana@gmial.com"; campo().dispatchEvent(new Event("input"));
    (document.getElementById("lp-pagar") as HTMLButtonElement).click();
    await dormir(400);
    expect(document.getElementById("oc")).toBeNull(); // a camada nem montou
    expect(sugestao().hidden).toBe(false);
    expect(nb(sugestao().textContent)).toBe("Você quis dizer ana@gmail.com?");
    expect(eventos().filter((e) => e.nome === "landing_email_sugestao")).toEqual([expect.objectContaining({ etapa: "segurou" })]);
    expect(JSON.stringify(eventos())).not.toContain("gmial"); // nenhum evento leva o e-mail
    (document.getElementById("lp-pagar") as HTMLButtonElement).click();
    await vi.waitFor(() => { if (!pagar()) throw new Error("sem camada"); }, { timeout: 30000, interval: 20 });
    expect(eventos().filter((e) => e.nome === "landing_email_sugestao").map((e) => e.aceitou ?? e.etapa)).toEqual(["segurou", false]);
  });
  it("conferência final (BAIXA): insistiu, fechou a camada no X e tocou em Pagar de novo com o MESMO e-mail → abre direto, sem segurar de novo nem contar outro 'segurou'", async () => {
    await abrirPagina();
    campo().value = "ana@gmial.com"; campo().dispatchEvent(new Event("input"));
    (document.getElementById("lp-pagar") as HTMLButtonElement).click(); // 1º: segura
    await dormir(400);
    (document.getElementById("lp-pagar") as HTMLButtonElement).click(); // 2º: insistiu → abre
    await vi.waitFor(() => { if (!pagar()) throw new Error("sem camada"); }, { timeout: 30000, interval: 20 });
    (document.getElementById("oc-x") as HTMLButtonElement).click();
    await vi.waitFor(() => { if (!document.querySelector<HTMLElement>("#oc")?.hidden) throw new Error("aberta"); }, { timeout: 5000, interval: 20 });
    expect(campo().value).toBe("ana@gmial.com");
    (document.getElementById("lp-pagar") as HTMLButtonElement).click(); // 3º, o mesmo e-mail: abre de primeira
    await vi.waitFor(() => { if (document.querySelector<HTMLElement>("#oc")?.hidden !== false) throw new Error("não reabriu"); }, { timeout: 30000, interval: 20 });
    expect(eventos().filter((e) => e.nome === "landing_email_sugestao").map((e) => e.aceitou ?? e.etapa)).toEqual(["segurou", false]);
    expect(JSON.stringify(eventos())).not.toContain("gmial");
  });
  it("tocou na sugestão: o campo corrige (aceitou: true) e o próximo Pagar abre direto; o 'Ir' do teclado segue a mesma regra", async () => {
    await abrirPagina();
    campo().value = "ana@hotmial.com"; campo().dispatchEvent(new Event("input"));
    campo().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    await dormir(400);
    expect(document.getElementById("oc")).toBeNull();
    expect(sugestao().hidden).toBe(false);
    sugestao().click();
    expect(campo().value).toBe("ana@hotmail.com");
    expect(eventos().filter((e) => e.nome === "landing_email_sugestao").map((e) => e.aceitou ?? e.etapa)).toEqual(["segurou", true]);
    (document.getElementById("lp-pagar") as HTMLButtonElement).click();
    await vi.waitFor(() => { if (!pagar()) throw new Error("sem camada"); }, { timeout: 30000, interval: 20 });
  });
  it("e-mail certo: nada muda (o 1º toque abre o pagamento, nenhum evento novo)", async () => {
    await abrirPagina();
    campo().value = "ana@gmail.com"; campo().dispatchEvent(new Event("input"));
    (document.getElementById("lp-pagar") as HTMLButtonElement).click();
    await vi.waitFor(() => { if (!pagar()) throw new Error("sem camada"); }, { timeout: 30000, interval: 20 });
    expect(eventos().some((e) => e.nome === "landing_email_sugestao")).toBe(false);
  });
});
