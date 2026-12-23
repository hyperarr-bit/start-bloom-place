import type { DesejoDaRetro, TelaDaRetro } from "./contrato";
import type { MesDaPrateleira } from "./tipos";

/**
 * A CASCA DA PRATELEIRA — as contas puras da tela cheia (../RetroPrateleira.tsx): onde ficam barras, X e botões em
 * qualquer tamanho de tela, e quanto sobra pro motor. Nada aqui desenha nem lê o DOM. Medidas em px CSS.
 *
 * O molde é cartaz/casca.ts (ramo do cartaz, 17/12). A regra que não pode falhar: o motor nunca recebe o espaço de um
 * botão. Quem sabe a altura dos botões é a casca, e ela tira essa faixa de `baseSegura` antes de pedir o desenho.
 */

/** Tela mais larga que isto (tablet, PC): uma coluna 9:16 no meio. A mesma conta da tela cheia de hoje. */
export const PROPORCAO_COLUNA = 0.62;
/** Abaixo desta altura a tela é "baixa": tudo mais perto da borda e uma fileira de quadradinhos a menos. */
export const ALTURA_ALTA = 740;

export const ALVO_DO_DEDO = 44;
const ALTURA_DA_BARRA = 3;
/** a tábua já tem o respiro dela no desenho: aqui é só o que falta até o primeiro controle */
const FOLGA = 8;

export interface Geometria {
  /** largura da coluna onde o motor desenha (= a tela, no celular) */
  coluna: number;
  altura: number;
  alto: boolean;
  /** do alto da tela até as barras */
  barrasTopo: number;
  /** o que vai pro motor: a faixa de cima que é da casca. O X (44 × 44) fica no canto direito, logo abaixo das barras */
  topoSeguro: number;
  /** da borda de baixo até os botões */
  botaoBase: number;
  botaoAltura: number;
  /** o "Montar meu 2027" e o "Agora não" */
  botaoMenor: number;
  /** entre um controle e o de cima */
  vao: number;
  /** a grade da "meu2027": 4 quadradinhos por fileira, e um pedaço da fileira seguinte à mostra (diz que rola) */
  grade: { margem: number; vao: number; largura: number; altura: number; figura: number; fileiras: number };
}

export function geometriaDaCasca(o: { largura: number; altura: number; seguroTopo?: number; seguroBase?: number }): Geometria {
  const altura = Math.max(1, Math.round(o.altura)), largura = Math.max(1, Math.round(o.largura));
  const coluna = largura / altura > PROPORCAO_COLUNA ? Math.min(largura, Math.round((altura * 9) / 16)) : largura;
  const alto = altura >= ALTURA_ALTA;
  const st = Math.max(0, o.seguroTopo ?? 0), sb = Math.max(0, o.seguroBase ?? 0);
  const barrasTopo = Math.max(alto ? 14 : 10, st + 8);
  const margem = 16, vaoDaGrade = 8;
  const lado = Math.min(104, Math.floor((coluna - 2 * margem - 3 * vaoDaGrade) / 4));
  const figura = Math.round(Math.min(46, lado * 0.52));
  return {
    coluna, altura, alto, barrasTopo,
    topoSeguro: barrasTopo + ALTURA_DA_BARRA + (alto ? 10 : 7),
    botaoBase: Math.max(alto ? 30 : 16, sb + 8),
    botaoAltura: alto ? 50 : 46,
    botaoMenor: alto ? 42 : 40,
    vao: alto ? 10 : 8,
    // o rótulo tem sempre 2 linhas de 13 px, e 6 px de respiro em volta de cada coisa
    grade: { margem, vao: vaoDaGrade, largura: lado, altura: figura + 26 + 16, figura, fileiras: alto ? 2.6 : 1.6 },
  };
}

/** O que a tela tem embaixo. */
export type Pe =
  | { tipo: "nada" }
  | { tipo: "postar" }
  /** a chegada: Salvar e Postar; `valores` = o interruptor "Mostrar valores em R$"; `segue` = o botão menor pro que ainda vem:
   *  "Ver meu 2026" (quem usou 2 meses ou mais) ou "Montar meu 2027". O resumo não passa sozinho: sem o botão, ninguém sabe que tem mais */
  | { tipo: "resumo"; valores: boolean; segue: "ano" | "meu2027" | null }
  | { tipo: "escolhas" };

export function peDaTela(telas: Pick<TelaDaRetro, "id" | "postavel" | "temValores">[], k: number): Pe {
  const t = telas[k];
  const depois = telas[k + 1]?.id;
  if (t.id === "resumo") return { tipo: "resumo", valores: t.temValores, segue: depois === "ano" || depois === "meu2027" ? depois : null };
  if (t.id === "meu2027") return { tipo: "escolhas" };
  return { tipo: t.id !== "abertura" && t.postavel ? "postar" : "nada" };
}

export const alturaDaGrade = ({ grade: { altura, vao, fileiras } }: Geometria): number => Math.round(Math.floor(fileiras) * (altura + vao) + (fileiras % 1) * altura);

/** Onde o pé começa. O "Agora não" é só texto, com ar dentro dele: pode descer mais. */
export const baseDoPe = (g: Geometria, pe: Pe): number => (pe.tipo === "escolhas" ? g.botaoBase - 8 : g.botaoBase);

/** A altura exata do pé (a tela usa este número na caixa dele: nada passa daqui). */
export function alturaDoPe(g: Geometria, pe: Pe): number {
  switch (pe.tipo) {
    case "nada": return 0;
    case "postar": return g.botaoAltura;
    case "resumo": return (pe.valores ? ALVO_DO_DEDO + 4 : 0) + g.botaoAltura + (pe.segue ? g.vao + g.botaoMenor : 0);
    case "escolhas": return alturaDaGrade(g) + g.vao + g.botaoAltura + g.botaoMenor;
  }
}

/** O que o "Bora começar?" ocupa do pé da "meu2027": o título (36 px), o botão e o "Fechar". */
export const alturaDoBora = (g: Geometria): number => 36 + g.vao + 6 + g.botaoAltura + g.botaoMenor;

/** A faixa de baixo que é da casca nesta tela: o motor só põe frase e objeto acima dela. */
export const baseSeguraDaTela = (g: Geometria, pe: Pe): number => (pe.tipo === "nada" ? g.botaoBase : baseDoPe(g, pe) + alturaDoPe(g, pe) + FOLGA);

/* ------------------------------------------------------------------ o dedo */

export const LIMITE_DO_TOQUE_MS = 260;
/** o terço esquerdo volta; na tela "meu2027", só a beirada (o meio é da prateleira dela) */
export const ZONA_DE_VOLTAR = 0.32;
export const ZONA_DE_VOLTAR_NA_ESCOLHA = 0.14;
/** passado isto, o 1º toque à esquerda recomeça a tela em vez de voltar */
const JA_ANDOU_MS = 1200;

/**
 * Pra onde vai um toque. `seguido`: o toque anterior também foi à esquerda e deixou ESTA tela; aí este volta uma tela
 * com qualquer intervalo (senão quem toca com calma fica presa recomeçando a mesma).
 */
export function destinoDoToque(o: { k: number; total: number; ms: number; xRelativo: number; seguido: boolean; escolhendo: boolean }): number {
  if (o.xRelativo < (o.escolhendo ? ZONA_DE_VOLTAR_NA_ESCOLHA : ZONA_DE_VOLTAR)) return !o.escolhendo && !o.seguido && o.ms > JA_ANDOU_MS ? o.k : Math.max(0, o.k - 1);
  return o.escolhendo ? o.k : Math.min(o.total - 1, o.k + 1);
}

/* ------------------------------------------------------------------ o próximo passo */

/** Pra onde o "Registrar algo hoje" leva: o módulo com mais dias no mês (o mesmo mapa da tela cheia de hoje); sem nenhum, a Home. */
export function destinoDoProximoPasso(m: MesDaPrateleira): string {
  const dias: [string, number][] = [
    ["/financas", m.financas?.dias.length ?? 0],
    ["/rotina", m.rotina?.diasComHabito.length ?? 0],
    ["/treino", m.treino?.dias.length ?? 0],
    ["/saude", m.agua ? m.agua.fracaoPorDia.filter((f) => f > 0).length : 0],
    ["/biblioteca", Math.max(m.leitura?.livros.length ?? 0, m.leitura?.lendo?.dias.length ?? 0)],
  ];
  return dias.reduce((melhor, d) => (d[1] > melhor[1] ? d : melhor), ["/home", 0] as [string, number])[0];
}

/** Os módulos que existem nesta versão do app: o motor do site pode ser mais novo e citar um que ela não tem. */
const MODULOS: ReadonlySet<string> = new Set(["/financas", "/rotina", "/desenvolvimento", "/saude", "/casa", "/estudos", "/biblioteca", "/beleza", "/viagens", "/carreira", "/treino", "/dieta", "/hiperfoco", "/relacionamentos", "/pet", "/detox"]);
/** A primeira escolha dela que leva pra um módulo ("Bora começar?"). */
export const escolhaComRota = (escolhas: string[], desejos: DesejoDaRetro[]): DesejoDaRetro | null =>
  escolhas.map((id) => desejos.find((d) => d.id === id)).find((d): d is DesejoDaRetro => !!d?.rota && MODULOS.has(d.rota)) ?? null;

/* ------------------------------------------------------------------ as escolhas de 2027, guardadas no aparelho */

export const CHAVE_2027 = "retro-2027";

interface Guardado { v: 1; conta: string | null; escolhas: string[]; /** o que o último "Sortear" pôs na prateleira */ sorteio: string[]; em: string }

/** De outra conta no mesmo aparelho, ou lixo: nada. */
function guardado(conta: string | null, campo: "escolhas" | "sorteio"): string[] {
  try {
    const g = JSON.parse(localStorage.getItem(CHAVE_2027) ?? "null") as Partial<Guardado> | null;
    const lista = g && (g.conta ?? null) === conta ? g[campo] : null;
    return Array.isArray(lista) ? [...new Set(lista)] : [];
  } catch { return []; }
}
/** O que esta conta escolheu (na ordem do toque), só o que o motor de hoje conhece. */
export const escolhasDe2027 = (conta: string | null, desejos: DesejoDaRetro[], maximo: number): string[] =>
  guardado(conta, "escolhas").filter((id) => desejos.some((d) => d.id === id)).slice(0, maximo);
export const sorteioDe2027 = (conta: string | null): string[] => guardado(conta, "sorteio");

export function guardarEscolhasDe2027(conta: string | null, escolhas: string[], sorteio: string[], agora: Date = new Date()): void {
  try {
    if (escolhas.length === 0) localStorage.removeItem(CHAVE_2027);
    else localStorage.setItem(CHAVE_2027, JSON.stringify({ v: 1, conta, escolhas, sorteio, em: agora.toISOString() } satisfies Guardado));
  } catch { /* storage bloqueado: vale só nesta abertura */ }
}
/** Como a prateleira foi montada, pro evento: "sorteio" só enquanto ela é exatamente a que o último sorteio pôs. */
export const jeitoDasEscolhas = (escolhas: string[], sorteio: string[]): "sorteio" | "escolha" =>
  escolhas.length > 0 && escolhas.length === sorteio.length && escolhas.every((id) => sorteio.includes(id)) ? "sorteio" : "escolha";
