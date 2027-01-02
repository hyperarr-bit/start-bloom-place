/**
 * R$ 27,90 no /organizar a partir de 26/12 (22/12, dono: "Fechou"): os trechos EXATOS que a troca pôs no landing.html. Tirando-os, o
 * landing.html volta a ser, byte a byte, o de antes (com o Natal). Os testes que comparam o HTML com o do origin/main 755ecc0a passam por
 * ./natal-1512.ts (semNatal), que tira primeiro estes e depois os do Natal.
 */
/** o <script> PRECO_27 (html[data-p27], o termômetro do 19,90, html[data-ano-novo]) + o <style> do Ano Novo, logo depois do <style> do Natal */
export const RE_PRECO27_BLOCO = /\n {4}<script>\n {6}\/\/ 22\/12 \(dono: "Fechou"\): R\$ 27,90 no \/organizar[\s\S]*?<\/script>\n {4}<style>\n {6}\/\* a faixa, o selo e a âncora de Ano Novo[\s\S]*?<\/style>/;
/** 29/12, TESTE_34: o <script> que dá a página de R$ 34,90 a metade de quem chega por anúncio sem preço, logo antes do <script> do Natal */
export const RE_TESTE34_BLOCO = /\n {4}<script>\n {6}\/\/ 29\/12, TESTE_34[\s\S]*?<\/script>/;
/** 02/01, LINK_34: o <script> do link com &valor=34 (o anúncio que diz R$ 34,90), logo antes do TESTE_34 */
export const RE_LINK34_BLOCO = /\n {4}<script>\n {6}\/\/ 02\/01, LINK_34[\s\S]*?<\/script>/;
/** 29/12: quem o <head> acabou de batizar é aparelho novo (só o TESTE_34 lê) */
export const ID_NOVO = " mem.id_novo = true;";
/** a faixa do topo, o selo no cartão do preço e a âncora do Ano Novo (sem prazo nenhum) */
export const ANO_NOVO_FAIXA = '      <div class="lp-promo" role="note" data-so-lp="atual" data-so-ano-novo><span class="lp-natal-1">OFERTA DE <i>ANO NOVO</i> ✨</span><span class="lp-natal-2">Vitalício de <s>R$ 97,90</s> por <b>R$ 27,90</b> · paga uma vez</span></div>\n';
export const ANO_NOVO_SELO = '<span data-so-lp="atual" data-so-ano-novo>Oferta de Ano Novo ✨</span>';
export const ANO_NOVO_ANCORA = '              <p class="lp-ancora" data-so-lp="atual" data-so-ano-novo><s>De R$ 97,90 por ano</s> Agora</p>\n';
/** 26/12, PRAZO (a oferta com último dia): as faixas, os selos e as linhas do cartão com a data e do último dia, o <script> que escreve a data (logo
 *  depois das faixas e logo depois do cartão) e o que troca o preço sem esperar o landing.js. O resto do PRAZO mora no <script> e no <style> de cima. */
export const PRAZO_FAIXAS = '      <div class="lp-promo" role="note" data-so-lp="atual" data-so-prazo><span class="lp-natal-1" data-semana-tit>OFERTA DE <i>ANO NOVO</i> ✨</span><span class="lp-natal-2">Vitalício de <s>R$ 97,90</s> por <b>R$ 27,90</b> · só até <b data-prazo-ate>o último dia</b></span></div>\n      <div class="lp-promo" role="note" data-so-lp="atual" data-so-ultimo><span class="lp-natal-1">PROMOÇÃO DE <i>ANO NOVO</i> ✨</span><span class="lp-natal-2">Vitalício de <s>R$ 97,90</s> por <b>R$ 27,90</b> · só até <b>01/01</b></span></div>\n      <script>try { if (window.__semana) document.querySelector("[data-semana-tit]").innerHTML = "PROMOÇÃO DA <i>PRIMEIRA SEMANA</i> ✨"; } catch (e) {}</script>\n      <script>try { if (window.__prazoAte) document.querySelectorAll("[data-prazo-ate]").forEach(function (e) { e.textContent = window.__prazoAte; }); } catch (e) {}</script>\n';
export const PRAZO_SELO = '<span data-so-lp="atual" data-so-prazo>Ano Novo ✨ · até <span data-prazo-ate>o último dia</span></span><span data-so-lp="atual" data-so-ultimo>Último dia ⏰</span>';
export const PRAZO_ANCORA = '              <p class="lp-ancora" data-so-lp="atual" data-so-prazo><s>De R$ 97,90 por ano</s> Só até <span data-prazo-ate>o último dia</span></p>\n              <p class="lp-ancora" data-so-lp="atual" data-so-ultimo><s>De R$ 97,90 por ano</s> Só até meia-noite</p>\n              <script>try { if (window.__prazoAte) document.querySelectorAll("[data-prazo-ate]").forEach(function (e) { e.textContent = window.__prazoAte; }); } catch (e) {}</script>\n';
export const RE_PRAZO_TROCA = /\n {4}<script>if \(document\.documentElement\.getAttribute\("data-p34"\) === "on"\) \{[^\n]*<\/script>/;
/** 02/01: o preço da faixa do topo já na primeira pintura (o resto da página troca no fim do body) */
export const FAIXA_34 = '      <script>if (document.documentElement.getAttribute("data-p34") === "on") [].forEach.call(document.querySelectorAll(".lp-promo b"), function (e) { e.textContent = e.textContent.replace("27,90", "34,90"); });</script>\n';
/** o HTML sem nada da troca (cada trecho tem que existir 1 vez — senão devolve o HTML intacto e o teste de igualdade falha) */
export function semPreco27(html: string): string {
  const uma = (s: string, t: string) => s.split(t).length === 2;
  if (!RE_PRECO27_BLOCO.test(html) || !uma(html, ANO_NOVO_FAIXA) || !uma(html, ANO_NOVO_SELO) || !uma(html, ANO_NOVO_ANCORA)) return html;
  if (!RE_TESTE34_BLOCO.test(html) || !RE_LINK34_BLOCO.test(html) || !uma(html, ID_NOVO)) return html;
  if (!RE_PRAZO_TROCA.test(html) || !uma(html, FAIXA_34) || !uma(html, PRAZO_FAIXAS) || !uma(html, PRAZO_SELO) || !uma(html, PRAZO_ANCORA)) return html;
  return html.replace(RE_LINK34_BLOCO, "").replace(RE_TESTE34_BLOCO, "").replace(ID_NOVO, "").replace(RE_PRECO27_BLOCO, "").replace(ANO_NOVO_FAIXA, "").replace(ANO_NOVO_SELO, "").replace(ANO_NOVO_ANCORA, "")
    .replace(RE_PRAZO_TROCA, "").replace(FAIXA_34, "").replace(PRAZO_FAIXAS, "").replace(PRAZO_SELO, "").replace(PRAZO_ANCORA, "");
}
