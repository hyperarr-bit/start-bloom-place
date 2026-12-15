/**
 * 09/12 (crítica r1 da conversão — novidades-guardadas/2026-12-06/conversao/critica-r1/): os CONSERTOS DA PÁGINA DE HOJE do /organizar, NOS 2
 * BRAÇOS do A/B do cartão (fora do teste; o SINTESE-LP §4 manda fazer antes de ligar). Não é teste: é a régua que os testes usam pra dizer
 * "a página = a de hoje (o landing.html do origin/main 8c2d0df0, no ar) + EXATAMENTE estes trechos trocados". Cada trecho tem que achar 1 lugar
 * só (na ordem da lista); qualquer outra diferença quebra os testes (landing-consertos-0912.test.ts e landing-v2.test.ts).
 * 09/12 rodada 3 (crítica r2): + "e-mail" sem partir no hífen nas 2 respostas do "Tem versão grátis?" e "R$ 27,90" sem partir no fim da página.
 * 09/12 rodada 4 (crítica r3): + o print num <picture> com o AVIF (e o v2 sem baixar nenhum dos 2), a caixa verde sem "no Pix", e no <head> só
 * um comentário (o AB_PIX é inerte no /organizar pela Stripe).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { semNatal } from "./natal-1512";

const raiz = resolve(__dirname, "../..");
/** 14/12: o landing.html SEM os trechos do Natal (./natal-1512.ts; escondidos fora do ?natal=1). A página com eles, sem o Natal, = esta:
 *  src/test/organizar-natal.test.ts confere (corpo depois do script, texto visível, eventos, pedido, Purchase). */
export const HTML_NOVO = semNatal(readFileSync(resolve(raiz, "landing.html"), "utf8"));
/** o landing.html do origin/main 8c2d0df0 (no ar em 06–09/12) */
export const HTML_HOJE = readFileSync(resolve(__dirname, "fixtures/landing-main-8c2d0df0.html"), "utf8");

// "um e-mail" junto: só com o "e-mail" preso, em 375–393 px ele ficava sozinho na última linha (medido no WebKit e no Chromium, rodada 3)
const EMAIL_NQ = '<span style="white-space:nowrap">um e-mail</span>';
const avalsDe = (h: string) => h.match(/<section class="lp-sec" id="avaliacoes"[\s\S]*?<div class="lp-avals">[\s\S]*?<\/div>/)![0];
export const CONSERTOS_2_BRACOS: ReadonlyArray<{ nome: string; de: string; para: string }> = [
  {
    // rodada 4 (crítica r3 técnico 1): num <picture> com o AVIF (q60 4:4:4, 31 kB × 62 kB do WebP) — o WebP fica de reserva (iOS < 16)
    nome: "o print de reserva da demo: recorte @3x da demo de hoje (meio-prova M1), em AVIF com o WebP de reserva (técnico r3 1)",
    de: '<img id="lp-demo-img" src="/landing/demo-financas.webp" alt="O módulo Finanças do CORE com dados de exemplo" width="360" height="640" loading="lazy" decoding="async" />',
    para: '<picture><source id="lp-demo-avif" type="image/avif" srcset="/landing/demo-financas-3x.avif" /><img id="lp-demo-img" src="/landing/demo-financas-3x.webp" alt="O módulo Finanças do CORE com dados de exemplo: quanto posso gastar hoje, R$ 146 por dia" width="1156" height="2139" loading="lazy" decoding="async" /></picture>',
  },
  {
    nome: "no v2 (a /vida) o print do atual não baixa: sem o src do <img> E sem o srcset do AVIF (rodada 4)",
    de: '<script data-so-lp="v2">if (document.documentElement.getAttribute("data-lp") === "v2") { document.getElementById("lp-demo-img").removeAttribute("src"); }</script>',
    para: '<script data-so-lp="v2">if (document.documentElement.getAttribute("data-lp") === "v2") { document.getElementById("lp-demo-img").removeAttribute("src"); document.getElementById("lp-demo-avif").removeAttribute("srcset"); }</script>',
  },
  // o bloco inteiro: o conteúdo novo é conferido texto a texto em landing-consertos-0912.test.ts ("avaliações do meio: 5 cartões de 5 avaliações…")
  { nome: "as avaliações do meio: uma por pessoa, '[…]' no corte, mês/ano (meio-prova M2)", de: avalsDe(HTML_HOJE), para: avalsDe(HTML_NOVO) },
  { nome: "o passo 3 sem promessa de resultado (meio-prova M3)", de: "<span>5 minutos por dia já colocam o resto no lugar.</span>", para: "<span>Comece pelo que mais pesa. O&nbsp;resto&nbsp;espera.</span>" },
  { nome: "'Renova sozinho?' sem 'no Pix' (oferta-pix-pos B4)", de: "<p>Não. Você paga uma vez no Pix e o CORE é seu pra sempre. Nada é cobrado depois.</p>", para: "<p>Não. Você paga uma vez e o CORE é seu pra sempre. Nada é cobrado depois.</p>" },
  // rodada 3 (crítica r2 oferta-pix-pos 2): sem o "no Pix", "e-mail" partia no hífen ("um e- / mail.") em 375–393 px — preso numa linha só
  { nome: "'Tem versão grátis?' sem 'no Pix' e com 'e-mail' inteiro (oferta-pix-pos B4 + r2 2)", de: "<p>Não, mas você tem 7 dias de garantia: se não gostar, devolvemos 100% no Pix. É só mandar um e-mail.</p>", para: `<p>Não, mas você tem 7 dias de garantia: se não gostar, devolvemos 100%. É só mandar ${EMAIL_NQ}.</p>` },
  { nome: "'Tem versão grátis?' da Hotmart (a /vida) com 'e-mail' inteiro (r2 2: o mesmo texto, a mesma quebra)", de: "<p>Não, mas você tem 7 dias de garantia: se não gostar, devolvemos 100%. É só mandar um e-mail.</p>", para: `<p>Não, mas você tem 7 dias de garantia: se não gostar, devolvemos 100%. É só mandar ${EMAIL_NQ}.</p>` },
  // rodada 3 (crítica r2 visitante-frio): "…num app só, por R$ / 19,90. Pra sempre." partia no meio do preço (o script troca só o número)
  { nome: "o preço do fim sem partir: 'R$ 27,90' (oferta 'sempre')", de: "Sua vida inteira num app só, por R$ 27,90. Pra sempre.</h2>", para: "Sua vida inteira num app só, por R$&nbsp;27,90. Pra sempre.</h2>" },
  { nome: "o preço do fim sem partir: 'R$ 27,90' (oferta 'ano')", de: "Sua vida inteira num app só, por R$ 27,90 o ano.</h2>", para: "Sua vida inteira num app só, por R$&nbsp;27,90 o ano.</h2>" },
  // rodada 4 (crítica r3 técnico 3): a caixa verde do braço de hoje dizia "Devolvemos 100% no Pix" — o /organizar aceita cartão (8 de 102 vendas
  // em 08/12) e o cartão é devolvido no cartão. "um e-mail" junto, como nas Dúvidas
  { nome: "a caixa verde sem 'no Pix' (técnico r3 3)", de: "Não gostou? Devolvemos 100% no Pix, é só mandar um e-mail.</span></div>", para: `Não gostou? Devolvemos 100%, é só mandar ${EMAIL_NQ}.</span></div>` },
];
/** rodada 4: o que muda no <head> (só comentário — nenhuma regra, chave ou sorteio muda) */
export const CONSERTOS_CABECA: ReadonlyArray<{ nome: string; de: string; para: string }> = [
  {
    nome: "AB_PIX: no /organizar pela Stripe o braco_pix é inerte (crítica r3 oferta-pix-pos 2)",
    de: '                              chips "O que te travou?" no estado "voltou" do b (?pixmotivo=on|off|auto → html[data-pix-motivo]).\n',
    para: '                              chips "O que te travou?" no estado "voltou" do b (?pixmotivo=on|off|auto → html[data-pix-motivo]).\n                              09/12 (crítica r3): no /organizar pela Stripe (ORGANIZAR_STRIPE) o cartão NUNCA chega na fase `qr` (o toque\n                              em Pagar abre o checkout Stripe): lá o sorteio é INERTE — o braco_pix dos eventos do /organizar não é teste\n                              e não deve ser lido como um. "off" não muda tela nenhuma (decisão do dono, quando quiser).\n',
  },
];
const aplicar = (lista: ReadonlyArray<{ nome: string; de: string; para: string }>, h: string) => lista.reduce((acc, c) => {
  if (acc.split(c.de).length !== 2) throw new Error(`conserto sem lugar único: ${c.nome}`);
  return acc.replace(c.de, () => c.para);
}, h);
/** a página de hoje com os consertos dos 2 braços (cada trecho tem que achar exatamente 1 lugar) */
export const consertar = (h: string) => aplicar(CONSERTOS_2_BRACOS, h);
/** o <head> de hoje com os consertos do <head> (rodada 4: só o comentário do AB_PIX) */
export const consertarCabeca = (h: string) => aplicar(CONSERTOS_CABECA, h);
/** o <style> desses consertos (um bloco próprio no <head>, depois do 1º <style>) */
export const RE_ESTILO_CONSERTOS = /\s*<!-- 09\/12 \(crítica r1 da conversão\): consertos da página de hoje[\s\S]*?-->\s*<style>[\s\S]*?<\/style>/;
