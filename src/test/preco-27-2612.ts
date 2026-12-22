/**
 * R$ 27,90 no /organizar a partir de 26/12 (22/12, dono: "Fechou"): os trechos EXATOS que a troca pôs no landing.html. Tirando-os, o
 * landing.html volta a ser, byte a byte, o de antes (com o Natal). Os testes que comparam o HTML com o do origin/main 755ecc0a passam por
 * ./natal-1512.ts (semNatal), que tira primeiro estes e depois os do Natal.
 */
/** o <script> PRECO_27 (html[data-p27], o termômetro do 19,90, html[data-ano-novo]) + o <style> do Ano Novo, logo depois do <style> do Natal */
export const RE_PRECO27_BLOCO = /\n {4}<script>\n {6}\/\/ 22\/12 \(dono: "Fechou"\): R\$ 27,90 no \/organizar[\s\S]*?<\/script>\n {4}<style>\n {6}\/\* a faixa, o selo e a âncora de Ano Novo[\s\S]*?<\/style>/;
/** a faixa do topo, o selo no cartão do preço e a âncora do Ano Novo (sem prazo nenhum) */
export const ANO_NOVO_FAIXA = '      <div class="lp-promo" role="note" data-so-lp="atual" data-so-ano-novo><span class="lp-natal-1">OFERTA DE <i>ANO NOVO</i> ✨</span><span class="lp-natal-2">Vitalício de <s>R$ 97,90</s> por <b>R$ 27,90</b> · paga uma vez</span></div>\n';
export const ANO_NOVO_SELO = '<span data-so-lp="atual" data-so-ano-novo>Oferta de Ano Novo ✨</span>';
export const ANO_NOVO_ANCORA = '              <p class="lp-ancora" data-so-lp="atual" data-so-ano-novo><s>De R$ 97,90 por ano</s> Agora</p>\n';
/** o HTML sem nada da troca (cada trecho tem que existir 1 vez — senão devolve o HTML intacto e o teste de igualdade falha) */
export function semPreco27(html: string): string {
  const uma = (s: string, t: string) => s.split(t).length === 2;
  if (!RE_PRECO27_BLOCO.test(html) || !uma(html, ANO_NOVO_FAIXA) || !uma(html, ANO_NOVO_SELO) || !uma(html, ANO_NOVO_ANCORA)) return html;
  return html.replace(RE_PRECO27_BLOCO, "").replace(ANO_NOVO_FAIXA, "").replace(ANO_NOVO_SELO, "").replace(ANO_NOVO_ANCORA, "");
}
