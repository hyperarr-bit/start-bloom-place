/**
 * NATAL no /organizar (14/12 → no ar 15/12): os trechos EXATOS que o Natal pôs no landing.html. Tirando-os, o landing.html volta a ser,
 * byte a byte, o do origin/main 755ecc0a (fixture landing-main-755ecc0a.html; src/test/organizar-natal.test.ts confere). Os testes que
 * comparam o HTML com o de antes (landing-consertos-0912) comparam o HTML SEM o Natal.
 * 22/12: a troca pra R$ 27,90 de 26/12 (./preco-27-2612.ts) sai primeiro; preco-27.test.ts confere que, antes do dia, ela não muda nada.
 */
import { semPreco27 } from "./preco-27-2612";
/** o <script> do <head> do Natal (NATAL / NATAL_ATE → html[data-natal]) + o <style> dele, logo depois do <style> da Black */
export const RE_NATAL_BLOCO = /\n {4}<script>\n {6}\/\/ 14\/12 \(dono, 19h50[\s\S]*?<\/script>\n {4}<style>\n {6}\/\* só no braço "atual"[\s\S]*?<\/style>/;
/** a faixa do topo, o selo no cartão do preço e a âncora "Só até 25/12" */
export const NATAL_FAIXA = '      <div class="lp-promo" role="note" data-so-lp="atual" data-so-natal><span class="lp-natal-1">PROMOÇÃO DE <i>NATAL</i> 🎄</span><span class="lp-natal-2">Vitalício de <s>R$ 97,90</s> por <b>R$ 27,90</b> · só até <b data-natal-ate>25/12</b></span></div>\n';
export const NATAL_SELO = '<span data-so-lp="atual" data-so-natal>Natal 🎄 · até <span data-natal-ate>25/12</span></span>';
export const NATAL_ANCORA = '              <p class="lp-ancora" data-so-lp="atual" data-so-natal><s>De R$ 97,90 por ano</s> Só até <span data-natal-ate>25/12</span></p>\n';
/** o HTML sem nada do Natal (cada trecho tem que existir 1 vez — senão devolve o HTML intacto e o teste de igualdade falha) */
export function semNatal(comTudo: string): string {
  const html = semPreco27(comTudo);
  const uma = (s: string, t: string) => s.split(t).length === 2;
  if (!RE_NATAL_BLOCO.test(html) || !uma(html, NATAL_FAIXA) || !uma(html, NATAL_SELO) || !uma(html, NATAL_ANCORA)) return comTudo;
  return html.replace(RE_NATAL_BLOCO, "").replace(NATAL_FAIXA, "").replace(NATAL_SELO, "").replace(NATAL_ANCORA, "");
}
