import type { Plugin } from "vite";

/**
 * 01/01/2027: /organizar?busca=planner. A MESMA landing, com só o começo trocado pra quem procurou "planner" na busca.
 *
 * As palavras precisam estar no HTML servido (o robô do buscador lê a página antes do JavaScript), então o build gera uma segunda cópia do
 * landing.html já pronta (organizar-planner.html) e o vercel.json entrega essa cópia quando o link tem busca=planner. Gerada do landing.html
 * de cada build: preço, ordem, checkout e medição nunca ficam diferentes. Se um trecho mudar de texto lá, o build PARA aqui (e diz qual).
 * A demonstração abrir em Rotina = data-busca no <html>, lido pelo src/landing/landing.ts.
 */
export const ARQUIVO_PLANNER = "organizar-planner.html";

const TROCAS: [string, string][] = [
  ['<html lang="pt-BR"', '<html lang="pt-BR" data-busca="planner"'],
  ["<title>CORE · Sua vida inteira, num app só</title>", "<title>Planner digital 2027 no celular | CORE</title>"],
  ['content="Dinheiro, rotina, treino, saúde e mais 12 áreas organizados num app só. App Store, Google Play e computador."', 'content="Planner digital 2027 no celular. É app, não é PDF nem papel: agenda da semana, tarefas, metas, contas e casa num lugar só."'],
  ['<h1 class="lp-h1" data-so-t="a">Sua vida inteira, num app só.</h1>', '<h1 class="lp-h1" data-so-t="a">Planner digital 2027, no seu celular.</h1>'],
  ['<p class="lp-sub" data-so-t="a">Dinheiro, rotina, treino, saúde e mais 12 áreas, organizados num lugar só.</p>', '<p class="lp-sub" data-so-t="a">É app, não é PDF nem papel. Agenda da semana, tarefas, metas, contas e casa num lugar só.</p>'],
  ['id="lp-demo-kicker">Seu CORE · Finanças<', 'id="lp-demo-kicker">Seu CORE · Rotina<'],
  ['data-m="financas" aria-pressed="true">', 'data-m="financas" aria-pressed="false">'],
  ['data-m="rotina" aria-pressed="false">', 'data-m="rotina" aria-pressed="true">'],
  ['id="lp-celular" data-modulo="financas"', 'id="lp-celular" data-modulo="rotina"'],
  ['srcset="/landing/demo-financas-3x.avif"', 'srcset="/landing/demo-rotina-jan27-3x.avif"'],
  ['id="lp-demo-img" src="/landing/demo-financas-3x.webp" alt="O módulo Finanças do CORE com dados de exemplo: quanto posso gastar hoje, R$ 146 por dia"', 'id="lp-demo-img" src="/landing/demo-rotina-jan27-3x.webp" alt="O módulo Rotina do CORE com dados de exemplo: a semana e os hábitos de cada dia"'],
];

export function paginaDoPlanner(html: string): string {
  let saida = html;
  for (const [de, para] of TROCAS) {
    const vezes = saida.split(de).length - 1;
    if (vezes !== 1) throw new Error(`[busca-planner] esperava 1 vez no landing.html, achei ${vezes}: ${de.slice(0, 90)}`);
    saida = saida.replace(de, () => para);
  }
  return saida;
}

export const buscaPlanner = (): Plugin => ({
  name: "busca-planner",
  enforce: "post",
  apply: "build",
  generateBundle(_opcoes, bundle) {
    const landing = bundle["landing.html"];
    if (!landing || landing.type !== "asset") return; // build sem a landing (app das lojas): nada a gerar
    this.emitFile({ type: "asset", fileName: ARQUIVO_PLANNER, source: paginaDoPlanner(String(landing.source)) });
  },
});
