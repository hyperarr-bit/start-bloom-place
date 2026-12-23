import { localDayKey } from "@/lib/utils";
import { CHAVE_SEM_GASTO } from "@/lib/acao-do-dia";
import { CHAVE_ACOES_CONQUISTAS } from "@/lib/conquistas-acoes";
import { CARD_CONFIG_KEY } from "@/lib/finance-cards-dados";
import { CUSTOM_CATEGORIES_KEY, FIXED_CATEGORIES, VARIABLE_CATEGORIES, ordenarCategorias, type CustomCategory } from "@/lib/finance-categories";
import { chaveDeGastosDoMes, configOfDe, type GastoDeCartao } from "@/lib/finance-fatura";
import { CHAVE_FATURAS_PAGAS, cartaoDoId, ehEstimativaDaFatura, faturasAVencer, parcelasDoMesPassado, type EntradaFatura } from "@/lib/finance-faturas";
import { chaveArquivadaDeParcelas, mesesAnteriores, mesesEntre, parcelasComoGastos, somarMeses, viradaDeParcelas, type Parcela } from "@/lib/finance-parcelas";
import { PERFIL_PESSOAL, PERFIL_TODOS, doPerfil, doPerfilDueDays, registrarPerfis, type Perfil } from "@/lib/finance-perfil";
import { especieDe, petsValidos } from "@/lib/pet";
import {
  aguaDoMes, atividadeDoMes, habitoCampeao, lerDadosDaVida, lerFinancasDoMes, nomeDaPessoa,
  type DadosDaVida, type FinancasDoMes, type Leitor,
} from "@/lib/retrospectiva";
import {
  BALDE_CORRENTE, CHAVE_CARIMBO_FIXOS, CHAVE_FIXOS, adotarMesPreenchido, anotadoEmMs, chaveArquivada, chavesDatadasDoMes,
  mesclarSemDuplicar, separarPorMes, temMesPreenchido, viradaDeFixos, type Lancamento,
} from "@/lib/virada-do-mes";
import {
  CHAVE_CARIMBO_CONTAS, CHAVE_CONTAS, aplicarViradaDeContas, mesCorrenteId, mesDeNascimentoDaConta, temContas, viradaDeContas,
  type Conta, type DiaDeContas,
} from "@/lib/virada-contas";
import { lerMesesArquivados, mesesSeguidosNoAzul } from "@/components/gamification/badges-financas";
import { semanasDoMes } from "../calendario";
import { CRITERIO_AZUL, avaliarFinancas, usouPouco } from "../retro-outubro-dados";
import { diaDoMes, diasNoMes, nomeDoMes } from "../textos";
import type { AnoDaPrateleira, DadosDaPrateleira, LivroDaPrateleira, MesDaEstante, MesDaPrateleira } from "./tipos";

/**
 * O ADAPTADOR DA PRATELEIRA (22/12): do que o app guarda no aparelho → o contrato de ./tipos. Conta pura: lê por um
 * `Leitor`, não grava, não usa rede. Testado em src/test/retro-prateleira-adaptador.test.ts.
 *
 * REGRAS (não quebrar):
 *  1. null NUNCA VIRA ZERO. Área sem registro no mês = null; número que o app não consegue provar = null.
 *  2. O DIA É O DO FATO. O gasto de 28/12 anotado em 03/01 mora na lista de janeiro (regra da virada), mas nos dias, na
 *     contagem de lançamentos e nas categorias ele volta pra dezembro. Cada abertura refaz a conta.
 *  3. O MESMO NÚMERO DAS TELAS DE HOJE em "no azul", meses seguidos e entrou/saiu/sobrou: saem das funções do app, com a
 *     lista do app (o atrasado conta no mês em que foi anotado, como em Finanças). POUCO USO é a mesma régua, mas quem o app
 *     diz que usou pouco sai dele se passar somando as áreas que o app não conta (skincare, estudos, pet, foco…) e o gasto
 *     atrasado: só tira gente do pouco uso, nunca põe.
 *  4. MÊS FRIO. Quem abre pela notificação do dia 1º chega antes da virada (use-virada-do-mes). Aqui a virada é feita só
 *     na leitura (`leitorDepoisDaVirada`), com as MESMAS funções e na mesma ordem: antes e depois dá o mesmo resultado.
 *  5. TEXTO DA PESSOA SAI CRU (nome, hábito, livro, pet). Quem desenha escapa.
 *  6. PRIVADO NÃO SAI: humor, diário, gratidão, ciclo, remédio, peso, metas e detox não têm campo. O dia em que ela só
 *     anotou uma dessas coisas conta como dia com registro, sem dizer do que foi. R$ só em `valores`.
 *  7. HOJE: antes de o mês acabar (só o QA vê) o que ainda não chegou fica de fora.
 */

/** O dia em que `core-dias-anotados` passou a contar anotação. Antes dele a lista é a semente dos dias em que o app só ABRIU. */
export const INICIO_DOS_DIAS_ANOTADOS = "2026-09-26";
/** Quantos dias o `lib-read-log` guarda (Biblioteca e o widget cortam os mais antigos). */
export const DIAS_DE_LEITURA_GUARDADOS = 61;
/** Limites só com o mês anotado de verdade: 10 gastos, e algum do dia 24 em diante (roteiro v3, F3). */
export const GASTOS_MINIMOS_DOS_LIMITES = 10;
export const MINIMO_DA_CAMPEA = 4;
/** "Sumi, mas voltei": 10 dias ou mais sem registro NENHUM, e pelo menos o dobro da maior pausa que ela já fazia. Uma semana de férias não é sumiço. */
export const PAUSA_MINIMA_DA_VOLTA = 10;
/** Até quantos meses pra trás a volta procura o que ela fazia antes de sumir. */
const MESES_ANTES_DA_VOLTA = 3;
/** As categorias que podem virar tela, na ordem do desempate (a piada mais forte primeiro). O resto nunca aparece. */
export const CATEGORIAS_DA_CAMPEA = [
  "delivery", "mercado", "vestuario", "transporte", "lazer", "presente", "beleza", "restaurante", "combustivel", "viagem", "pets", "casa", "alimentacao", "educacao",
] as const;
/** Categorias que são a mesma coisa pra quem lê: as duas viram "o rolê". */
const MESMA_CATEGORIA: Record<string, string> = { entretenimento: "lazer" };
/** As cores do pote, do hábito mais feito pro menos feito; do 6º em diante, cinza (dados-perfis.js da v3). */
export const CORES_DOS_HABITOS = ["#2FA66A", "#FFC93C", "#FF6B4A", "#38BDF2", "#8B7CF6"] as const;
export const COR_DOS_OUTROS_HABITOS = "#CFC9DA";

export interface OpcoesDaPrateleira {
  ano: number;
  mesIdx: number;
  /** o relógio do aparelho (padrão: agora) */
  agora?: Date;
  /** os metadados da conta (`full_name`), pro nome de quem não escreveu um na Home nem no cadastro */
  metadados?: { full_name?: unknown } | null;
}

const lista = <T = unknown>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const objeto = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const objetos = <T = Record<string, unknown>>(v: unknown): T[] => lista<T>(v).filter((x) => !!x && typeof x === "object" && !Array.isArray(x));
const texto = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const numero = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const emOrdem = (dias: Iterable<number>): number[] => [...new Set(dias)].sort((a, b) => a - b);
const comDias = (dias: number[]): { dias: number[] } | null => (dias.length ? { dias } : null);

/** "AAAA-MM-DD" do começo do texto, como Finanças lê a data (nunca Date: em UTC o dia 1º vira 31). */
const diaDoTexto = (v: unknown): string | null => { const m = /^\d{4}-\d{2}-\d{2}/.exec(texto(v)); return m ? m[0] : null; };
/** O mesmo, mas data com hora junto vira o dia no relógio do aparelho (relacionamentos e estudos, como nas insígnias). */
const diaLocalDe = (v: unknown): string | null => {
  const dia = diaDoTexto(v);
  if (!dia || texto(v).length === 10) return dia;
  const d = new Date(texto(v));
  return Number.isNaN(d.getTime()) ? dia : localDayKey(d);
};

/* ------------------------------------------------------------------ a virada do mês, só na leitura */

/**
 * O leitor como fica DEPOIS da virada. A mesma sequência de use-virada-do-mes: lançamentos → contas → custos fixos → mês
 * pré-preenchido → parcelas. Nada é gravado: o que a virada gravaria fica num mapa por cima do `ler`. Com a virada já
 * feita não há o que mudar, e o leitor devolve o mesmo que recebeu.
 */
export function leitorDepoisDaVirada(ler: Leitor, agora: Date): Leitor {
  const gravados = new Map<string, unknown>();
  const leia: Leitor = (chave) => (gravados.has(chave) ? gravados.get(chave) : ler(chave));
  const gravar = (chave: string, valor: unknown) => { gravados.set(chave, valor); };
  const balde = (chave: string) => lista<Lancamento>(leia(chave));
  const mes = mesCorrenteId(agora);

  const datadas = chavesDatadasDoMes(mes);
  const preenchido = { incomes: balde(datadas.incomes), expenses: balde(datadas.expenses), fixed: balde(datadas.fixed), dueDays: leia(datadas.dueDays), notes: balde(datadas.notes) };
  const contas = lista<DiaDeContas>(leia(CHAVE_CONTAS));
  const parcelas = objetos<Parcela>(leia("finance-installments"));
  if (!balde("finance-expenses").length && !balde("finance-incomes").length && !temContas(contas) && !parcelas.length && !temMesPreenchido(preenchido)) return ler;

  const arquivadas = new Set<string>();
  for (const sufixo of ["expenses", "incomes"] as const) {
    const { ficam, arquivar, movidos } = separarPorMes(balde(BALDE_CORRENTE[sufixo]), agora, sufixo);
    if (!movidos) continue;
    for (const [chave, itens] of Object.entries(arquivar)) { gravar(chave, mesclarSemDuplicar(balde(chave), itens)); arquivadas.add(chave); }
    gravar(BALDE_CORRENTE[sufixo], ficam);
  }

  const deContas = viradaDeContas(contas, leia(CHAVE_CARIMBO_CONTAS), agora);
  if (deContas) {
    aplicarViradaDeContas(deContas, {
      ler: <T,>(chave: string, padrao: T) => (leia(chave) ?? padrao) as T,
      gravar,
      gravarContas: (zeradas) => gravar(CHAVE_CONTAS, zeradas),
    });
  }

  const teveMovimento = (ano: number, mesIdx: number) => (["expenses", "incomes"] as const).some((s) => {
    const chave = chaveArquivada(ano, mesIdx, s);
    return arquivadas.has(chave) || balde(chave).length > 0;
  });
  const deFixos = viradaDeFixos(leia(CHAVE_FIXOS), leia(CHAVE_CARIMBO_FIXOS), agora, teveMovimento);
  if (deFixos) {
    const retrato = deFixos.arquivo && leia(deFixos.arquivo.chave);
    if (deFixos.arquivo && (retrato == null || (Array.isArray(retrato) && !retrato.length))) gravar(deFixos.arquivo.chave, deFixos.arquivo.fixos);
    gravar(CHAVE_CARIMBO_FIXOS, deFixos.carimbo);
  }

  const adocao = adotarMesPreenchido(preenchido, {
    incomes: balde(BALDE_CORRENTE.incomes), expenses: balde(BALDE_CORRENTE.expenses), fixed: balde(BALDE_CORRENTE.fixed),
    dueDays: leia(CHAVE_CONTAS), notes: balde(BALDE_CORRENTE.notes),
  }, mes);
  for (const [chave, valor] of Object.entries(adocao?.gravar ?? {})) gravar(chave, valor);

  const fontes = [mes, ...mesesAnteriores(mes, 24)].map((m) => ({ mes: m, itens: objetos<Parcela>(leia(chaveArquivadaDeParcelas(m))) }));
  const deParcelas = viradaDeParcelas(parcelas, mes, fontes);
  if (deParcelas) {
    for (const [m, retratos] of Object.entries(deParcelas.arquivos)) {
      const chave = chaveArquivadaDeParcelas(m);
      gravar(chave, mesclarSemDuplicar(balde(chave), retratos as unknown as Lancamento[]));
    }
    for (const [m, itens] of Object.entries(deParcelas.fontesAtualizadas)) gravar(chaveArquivadaDeParcelas(m), itens);
    gravar("finance-installments", deParcelas.lista);
  }
  return leia;
}

/* ------------------------------------------------------------------ o que as contas de um mês dividem */

type Item = { id?: unknown; date?: unknown; category?: unknown; value?: unknown; perfil?: string };
interface PorData { gastos: Item[]; entradas: Item[] }

/** O recorte de um mês: do dia 1 ao último dia que conta (o último do mês, ou hoje se ele ainda não acabou). */
interface Janela { ano: number; mesIdx: number; mes: string; diasNoMes: number; ate: string }

interface Contexto {
  /** já com a virada feita */
  ler: Leitor;
  /** o mesmo leitor na forma que as insígnias usam (com valor padrão) */
  get: <T>(chave: string, padrao: T) => T;
  agora: Date;
  mesDoRelogio: string;
  perfil: string;
  dados: DadosDaVida;
  /** `lerFinancasDoMes`, guardado por mês e perfil */
  financas: (mes: string, perfil?: string) => FinancasDoMes;
  /** os lançamentos de TODOS os perfis, no mês da DATA deles (regra 2) */
  porData: (mes: string) => PorData;
  /** `registrosDe`, guardado por mês */
  registros: Map<string, Registros>;
}

const idDoMes = (ano: number, mesIdx: number) => diaDoMes(ano, mesIdx, 1).slice(0, 7);
const janelaDe = (ano: number, mesIdx: number, agora: Date): Janela => {
  const total = diasNoMes(ano, mesIdx), ultimo = diaDoMes(ano, mesIdx, total), hoje = localDayKey(agora);
  return { ano, mesIdx, mes: idDoMes(ano, mesIdx), diasNoMes: total, ate: hoje < ultimo ? hoje : ultimo };
};
const mesesAntes = (j: Janela, n: number, agora: Date): Janela => { const d = new Date(j.ano, j.mesIdx - n, 1); return janelaDe(d.getFullYear(), d.getMonth(), agora); };

/** O número do dia (1 a 31) se a data cai no recorte; senão 0. */
const diaEm = (j: Janela, dia: string | null): number => {
  if (!dia || dia.length !== 10 || dia.slice(0, 7) !== j.mes || dia > j.ate) return 0;
  const d = Number(dia.slice(8, 10));
  return d >= 1 && d <= j.diasNoMes ? d : 0;
};
const diasEm = (j: Janela, dias: Iterable<string | null>): number[] => emOrdem([...dias].map((d) => diaEm(j, d)).filter(Boolean));
/** Os dias de um registro por dia ({ "AAAA-MM-DD": valor }) cujo valor passa em `ok`. */
const diasDoMapa = (j: Janela, mapa: unknown, ok: (v: unknown) => boolean): number[] =>
  diasEm(j, Object.entries(objeto(mapa)).filter(([, v]) => ok(v)).map(([k]) => k));
const listaCheia = (v: unknown) => Array.isArray(v) && v.length > 0;

function contextoDe(lerCru: Leitor, agora: Date, desde: string): Contexto {
  const ler = leitorDepoisDaVirada(lerCru, agora);
  const mesDoRelogio = mesCorrenteId(agora);

  /* Como a tela de Finanças faz ao abrir: ela registra as empresas que existem, e etiqueta de empresa apagada volta pro
     Pessoal. Quem vem da notificação não passou por lá, e o lançamento dela sumiria daqui. */
  const perfis = ler("finance-perfis");
  if (Array.isArray(perfis)) registrarPerfis(objetos<Perfil>(perfis));
  const escolhido = texto(ler("finance-perfil-ativo")) || PERFIL_PESSOAL;
  const existe = escolhido === PERFIL_PESSOAL || escolhido === PERFIL_TODOS || !Array.isArray(perfis) || objetos<Perfil>(perfis).some((p) => p.id === escolhido);

  const lidas = new Map<string, FinancasDoMes>();
  const c: Contexto = {
    ler, agora, mesDoRelogio,
    get: <T,>(chave: string, padrao: T) => (ler(chave) ?? padrao) as T,
    perfil: existe ? escolhido : PERFIL_PESSOAL,
    dados: lerDadosDaVida(ler),
    financas: (mes, perfil = c.perfil) => {
      const chave = `${mes}|${perfil}`;
      if (!lidas.has(chave)) lidas.set(chave, lerFinancasDoMes(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 1, ler, perfil, agora));
      return lidas.get(chave)!;
    },
    porData: (mes) => porMes.get(mes) ?? { gastos: [], entradas: [] },
    registros: new Map(),
  };

  /* As listas de cada mês, de `desde` até o do relógio (onde mora o que foi anotado depois). O mesmo item lido em duas
     listas conta uma vez. */
  const porMes = new Map<string, PorData>();
  const vistos = new Set<string>();
  for (let mes = desde; mes <= mesDoRelogio; mes = somarMeses(mes, 1)) {
    const chaves = mes === mesDoRelogio ? BALDE_CORRENTE : chavesDatadasDoMes(mes);
    for (const [tipo, chave] of [["gastos", chaves.expenses], ["entradas", chaves.incomes]] as const) {
      for (const i of objetos<Item>(ler(chave))) {
        const dia = diaDoTexto(i.date);
        if (!dia) continue;
        if (i.id !== undefined && i.id !== null) {
          const marca = `${tipo}|${String(i.id)}|${dia}`;
          if (vistos.has(marca)) continue;
          vistos.add(marca);
        }
        if (!porMes.has(dia.slice(0, 7))) porMes.set(dia.slice(0, 7), { gastos: [], entradas: [] });
        porMes.get(dia.slice(0, 7))![tipo].push(i);
      }
    }
  }
  return c;
}

/* ------------------------------------------------------------------ dinheiro */

/** Os lançamentos do perfil ativo com data no recorte. */
function lancamentosDe(c: Contexto, j: Janela): PorData {
  const { gastos, entradas } = c.porData(j.mes);
  const noRecorte = (itens: Item[]) => doPerfil(itens as (Item & { id?: string })[], c.perfil).filter((i) => diaEm(j, diaDoTexto(i.date)) > 0);
  return { gastos: noRecorte(gastos), entradas: noRecorte(entradas) };
}
const diasDosItens = (j: Janela, itens: Item[]) => diasEm(j, itens.map((i) => diaDoTexto(i.date)));

function categoriasDe(gastos: Item[]): Pick<MesDaPrateleira, "campea" | "categorias"> {
  const vezes = new Map<string, number>();
  for (const g of gastos) {
    const bruta = texto(g.category) || "outros";
    const categoria = MESMA_CATEGORIA[bruta] ?? bruta;
    vezes.set(categoria, (vezes.get(categoria) ?? 0) + 1);
  }
  const permitidas = CATEGORIAS_DA_CAMPEA.filter((categoria) => vezes.has(categoria))
    .map((categoria) => ({ categoria: categoria as string, vezes: vezes.get(categoria)! }))
    .sort((a, b) => b.vezes - a.vezes);
  // A tela diz "8 compras no mercado", nunca "o que você mais comprou": "saúde" ou "outros" na frente não tira a tela dela.
  const [primeira] = permitidas;
  return { campea: primeira?.vezes >= MINIMO_DA_CAMPEA ? { ...primeira } : null, categorias: permitidas.length ? permitidas : null };
}

type Fixo = Item & { pagoEm?: unknown; cardName?: unknown };

/**
 * As contas do mês, como a pessoa vê em "contas do mês": os vencimentos, a fatura de cada cartão com dia de vencimento e o
 * custo fixo sem dia (que tem o ✓ próprio). A fatura entra porque está na mesma lista: sem ela, "todas" poderia ser mentira.
 */
function contasDe(c: Contexto, j: Janela): MesDaPrateleira["contas"] {
  if (j.mes > c.mesDoRelogio) return null;
  const doPerfilAtivo = (dias: unknown): Conta[] =>
    doPerfilDueDays(objetos<DiaDeContas>(dias).map((d) => ({ ...d, bills: objetos<Conta>(d.bills) })), c.perfil).flatMap((d) => d.bills).filter((b) => !cartaoDoId(b.id));
  const corrente = j.mes === c.mesDoRelogio;
  const contas = doPerfilAtivo(c.ler(corrente ? CHAVE_CONTAS : chaveArquivada(j.ano, j.mesIdx, "dueDays")));
  // mês sem retrato, mas com conta que já existia nele: os ✓ se perderam (virada sem carimbo). Não dá pra dizer nada.
  if (!corrente && !contas.length && doPerfilAtivo(c.ler(CHAVE_CONTAS)).some((b) => (mesDeNascimentoDaConta(b, c.agora) ?? j.mes) <= j.mes)) return null;

  const fixos = objetos<Fixo>(c.financas(j.mes).fixed);
  const configOf = configOfDe(c.ler(CARD_CONFIG_KEY));
  const faturas = faturasAVencer({
    mes: j.mes,
    gastosDoMes: (mes) => doPerfil(objetos<GastoDeCartao & { perfil?: string }>(c.ler(chaveDeGastosDoMes(mes, c.mesDoRelogio))), c.perfil),
    parcelasDoMes: (mes) => (mes === c.mesDoRelogio ? objetos<Parcela>(c.financas(mes).parcelas) : doPerfil(parcelasDoMesPassado(mes, (chave) => objetos<Parcela>(c.ler(chave))), c.perfil)),
    fixos: fixos as EntradaFatura["fixos"], cards: [], configOf, labelOf: (cartao) => cartao,
    pagas: objeto(c.ler(CHAVE_FATURAS_PAGAS)) as Record<string, boolean>,
  });
  // o fixo que já tem linha própria não conta de novo: o vencimento criado dele, ou a fatura do cartão que ele estima
  const temLinha = (f: Fixo) => contas.some((b) => b.fixedId === f.id || b.id === `fx-${String(f.id)}`) || (ehEstimativaDaFatura(f) && !!configOf(String(f.cardName))?.dueDay);
  const semLinha = fixos.filter((f) => !temLinha(f));

  const pagas = contas.filter((b) => b.paid === true).length + faturas.filter((f) => f.paga).length + semLinha.filter((f) => f.pagoEm === j.mes).length;
  return pagas ? { pagas, total: contas.length + faturas.length + semLinha.length } : null;
}

/**
 * Os limites por categoria do Pessoal, com a conta da tela de Limites (gastos que contam no mês + fixos + parcelas). Só do
 * mês do relógio ou do que acabou de fechar: o app guarda só o teto de HOJE, e não dá pra dizer qual era o de março.
 */
function limitesDe(c: Contexto, j: Janela): Pick<MesDaPrateleira, "limites" | "limitesNomes"> {
  const nada = { limites: null, limitesNomes: null };
  const atras = mesesEntre(j.mes, c.mesDoRelogio);
  if ((c.perfil !== PERFIL_PESSOAL && c.perfil !== PERFIL_TODOS) || atras < 0 || atras > 1) return nada;
  const fin = c.financas(j.mes, PERFIL_PESSOAL);
  const diasDeGasto = objetos<Item>(fin.lancados ?? fin.expenses).map((g) => diaEm(j, diaDoTexto(g.date))).filter(Boolean);
  if (diasDeGasto.length < GASTOS_MINIMOS_DOS_LIMITES || Math.max(...diasDeGasto) < CRITERIO_AZUL.ultimoGastoAPartirDoDia) return nada;

  const gasto = new Map<string, number>();
  for (const g of [...objetos<Item>(fin.expenses), ...objetos<Item>(fin.fixed), ...parcelasComoGastos(objetos<Parcela>(fin.parcelas))]) {
    const categoria = String(g.category ?? "");
    gasto.set(categoria, (gasto.get(categoria) ?? 0) + numero(g.value));
  }
  const tetos = objeto(c.ler("finance-category-budgets"));
  // só as categorias que a tela mostra: teto de categoria excluída não aparece pra ela em lugar nenhum
  const visiveis = new Map<string, string>();
  for (const cat of [...VARIABLE_CATEGORIES, ...FIXED_CATEGORIES, ...objetos<CustomCategory>(c.ler(CUSTOM_CATEGORIES_KEY)).filter((x) => !x.archived)]) {
    if (!visiveis.has(cat.value)) visiveis.set(cat.value, cat.label);
  }
  // em centavos: 0,1 + 0,2 num teto de 0,3 é "no limite", não "passou"
  const potes = ordenarCategorias([...visiveis].map(([value, label]) => ({ value, label })))
    .map(({ value, label }) => ({ label, teto: Math.round(numero(tetos[value]) * 100), saiu: Math.round((gasto.get(value) ?? 0) * 100) }))
    .filter((p) => p.teto > 0)
    .map((p) => ({ nome: p.label, fracao: p.saiu / p.teto }));
  const dentro = potes.filter((p) => p.fracao <= 1);
  if (!dentro.length) return nada;
  const todos = [...dentro, ...potes.filter((p) => p.fracao > 1)];
  return { limites: todos.map((p) => p.fracao), limitesNomes: todos.map((p) => p.nome) };
}

/** Os dias que ela marcou "não gastei nada hoje", menos os que têm gasto anotado (de qualquer perfil). */
function semGastarDe(c: Contexto, j: Janela): number[] {
  const comGasto = new Set(diasDosItens(j, c.porData(j.mes).gastos));
  return diasDoMapa(j, c.ler(CHAVE_SEM_GASTO), (v) => v === true).filter((d) => !comGasto.has(d));
}

/**
 * Os dias em que o "já guardei" de um desejo subiu (o caderno das conquistas anota a escrita). Criar o desejo já com
 * dinheiro guardado também anota: o dia em que um desejo desses nasceu fica de fora.
 */
function guardeiDe(c: Contexto, j: Janela): number[] {
  const nascidos = new Set(objetos(c.ler("finance-wishlist")).filter((w) => numero(w.savedAmount) > 0)
    .map((w) => anotadoEmMs(w.id)).filter((ms): ms is number => ms !== null).map((ms) => localDayKey(new Date(ms))));
  return diasEm(j, lista<string>(objeto(c.ler(CHAVE_ACOES_CONQUISTAS)).poupar).filter((d) => typeof d === "string" && !nascidos.has(d)));
}

/* ------------------------------------------------------------------ as outras áreas */

/** Os nomes dos hábitos feitos num dia (lista de nomes, ou { nome: feito }). O formato antigo, só com número, não tem nome. */
const nomesFeitos = (v: unknown): string[] =>
  (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : Object.entries(objeto(v)).filter(([nome, feito]) => !!feito && !/^\d+$/.test(nome)).map(([nome]) => nome))
    .map((nome) => nome.trim()).filter(Boolean);

/** Cada hábito com os dias dele, do mais feito pro menos feito (empate: o que apareceu antes, como no campeão do app). */
function habitosDe(dados: DadosDaVida, j: Janela): { nome: string; dias: number[] }[] {
  const porNome = new Map<string, { nome: string; dias: number[] }>();
  for (const registro of [dados.habitos, dados.habitosLegado]) {
    for (const [dia, feitos] of Object.entries(registro ?? {})) {
      const d = diaEm(j, dia);
      if (!d) continue;
      for (const nome of nomesFeitos(feitos)) {
        const chave = nome.toLowerCase();
        if (!porNome.has(chave)) porNome.set(chave, { nome, dias: [] });
        porNome.get(chave)!.dias.push(d);
      }
    }
  }
  return [...porNome.values()].map((h) => ({ nome: h.nome, dias: emOrdem(h.dias) })).sort((a, b) => b.dias.length - a.dias.length);
}

function rotinaDe(dados: DadosDaVida, j: Janela): MesDaPrateleira["rotina"] {
  const habitos = habitosDe(dados, j);
  if (!habitos.length) return null;
  const marcasPorDia: Record<number, number[]> = {};
  habitos.forEach((h, i) => h.dias.forEach((d) => { (marcasPorDia[d] ??= []).push(i); }));
  const ateHoje = (registro: Record<string, unknown> | undefined) => Object.fromEntries(Object.entries(registro ?? {}).filter(([dia]) => dia <= j.ate));
  const campeao = habitoCampeao(j.ano, j.mesIdx, { ...dados, habitos: ateHoje(dados.habitos), habitosLegado: ateHoje(dados.habitosLegado) });
  const dele = campeao && habitos.find((h) => h.nome.toLowerCase() === campeao.nome.toLowerCase());
  return {
    habitosFeitos: habitos.reduce((s, h) => s + h.dias.length, 0),
    habitoCampeao: dele ? { nome: dele.nome, vezes: dele.dias.length, dias: dele.dias } : null,
    diasComHabito: emOrdem(habitos.flatMap((h) => h.dias)),
    habitos: habitos.map((h, i) => ({ nome: h.nome, cor: CORES_DOS_HABITOS[i] ?? COR_DOS_OUTROS_HABITOS })),
    marcasPorDia,
  };
}

const diasDeTreino = (c: Contexto, j: Janela) => diasEm(j, c.dados.treinos.map(diaDoTexto));
function treinoDe(c: Contexto, j: Janela): MesDaPrateleira["treino"] {
  const dias = diasDeTreino(c, j);
  return dias.length ? { diasDeTreino: dias.length, dias } : null;
}

function aguaDe(dados: DadosDaVida, j: Janela): MesDaPrateleira["agua"] {
  const metaDeCopos = dados.metaAgua && dados.metaAgua > 0 ? dados.metaAgua : 8;
  const { porDia } = aguaDoMes(j.ano, j.mesIdx, dados);
  const fracaoPorDia = Array.from({ length: j.diasNoMes }, (_, i) => (diaDoMes(j.ano, j.mesIdx, i + 1) <= j.ate ? (porDia.get(i + 1) ?? 0) / metaDeCopos : 0));
  return fracaoPorDia.some((f) => f > 0) ? { metaDeCopos, diasNaMeta: fracaoPorDia.filter((f) => f >= 1).length, fracaoPorDia } : null;
}

type LivroSalvo = { title?: unknown; author?: unknown; cover?: unknown; status?: unknown; startDate?: unknown; endDate?: unknown };
const fichaDoLivro = (b: LivroSalvo): Omit<LivroDaPrateleira, "dia"> => ({
  titulo: texto(b.title) || "Sem título",
  ...(texto(b.author) ? { autor: texto(b.author) } : {}),
  ...(texto(b.cover) ? { capa: texto(b.cover) } : {}),
});

const diasDeLeitura = (c: Contexto, j: Janela) => ({
  noLog: diasEm(j, lista<string>(c.ler("lib-read-log")).map(diaDoTexto)),
  terminados: objetos<LivroSalvo>(c.ler("lib-books")).filter((b) => b.status === "lido" && diaEm(j, diaDoTexto(b.endDate)) > 0)
    .sort((a, b) => diaDoTexto(a.endDate)!.localeCompare(diaDoTexto(b.endDate)!)),
});

function leituraDe(c: Contexto, j: Janela): MesDaPrateleira["leitura"] {
  const { noLog, terminados } = diasDeLeitura(c, j);
  const log = lista<string>(c.ler("lib-read-log")).map(diaDoTexto).filter((d): d is string => !!d).sort();
  // o registro cheio já cortou os dias mais antigos: se o corte caiu dentro do mês, a contagem sairia menor que a verdade
  const mesInteiro = log.length < DIAS_DE_LEITURA_GUARDADOS || log[0] <= diaDoMes(j.ano, j.mesIdx, 1);
  if (terminados.length) {
    const livros = terminados.map((b) => ({ ...fichaDoLivro(b), dia: diaEm(j, diaDoTexto(b.endDate)) }));
    return { livros, lendo: null, dias: mesInteiro ? emOrdem([...noLog, ...livros.map((l) => l.dia)]) : null };
  }
  const aberto = mesInteiro && noLog.length ? livroAberto(c, j) : null;
  return aberto ? { livros: [], lendo: { ...fichaDoLivro(aberto), dias: noLog }, dias: noLog } : null;
}

/**
 * O livro que estava aberto naquele mês: o que tem INÍCIO até o fim dele e ainda não tinha acabado. O início é opcional no
 * app; sem ele, vale o que está em "lendo" agora, e só pro mês que acabou de fechar (roteiro v2).
 */
function livroAberto(c: Contexto, j: Janela): LivroSalvo | null {
  const abertos = objetos<LivroSalvo>(c.ler("lib-books")).filter((b) => b.status === "lendo" || (b.status === "lido" && (diaDoTexto(b.endDate) ?? "") > j.ate));
  const comInicio = abertos.find((b) => { const inicio = diaDoTexto(b.startDate); return !!inicio && inicio <= j.ate; });
  if (comInicio) return comInicio;
  return mesesEntre(j.mes, c.mesDoRelogio) <= 1 ? abertos.find((b) => b.status === "lendo" && !diaDoTexto(b.startDate)) ?? null : null;
}

function focoDe(c: Contexto, j: Janela): MesDaPrateleira["foco"] {
  const minutosPorDia: Record<number, number> = {};
  for (const [dia, minutos] of Object.entries(objeto(c.ler("pomodoro-log")))) if (diaEm(j, dia) && numero(minutos) > 0) minutosPorDia[diaEm(j, dia)] = numero(minutos);
  return Object.keys(minutosPorDia).length ? { minutosPorDia } : null;
}

const diasDoFoco = (foco: MesDaPrateleira["foco"]) => Object.keys(foco?.minutosPorDia ?? {}).map(Number);

/** A mesma conta da insígnia de sono: a maior das duas marcas da noite, contra a meta dela (padrão 8, entre 4 e 12). */
function sonoDe(c: Contexto, j: Janela): MesDaPrateleira["sono"] {
  const horas = new Map<number, number>();
  for (const registro of [c.dados.sono, c.dados.sonoHub]) {
    for (const [dia, v] of Object.entries(registro ?? {})) {
      const d = diaEm(j, dia), h = numero(v);
      if (d && h > 0 && h <= 24) horas.set(d, Math.max(horas.get(d) ?? 0, h));
    }
  }
  if (!horas.size) return null;
  const meta = Math.min(12, Math.max(4, numero(c.ler("core-saude-sleep-goal")) || 8));
  return { noitesNaMeta: emOrdem([...horas].filter(([, h]) => h >= meta).map(([d]) => d)) };
}

const refeicaoSeguida = (v: unknown) => Object.values(objeto(objeto(v).meals)).some((m) => objeto(m).followed === true);

/** as espécies que têm figura no motor; ave, peixe, coelho ou sem espécie anotada ficam de fora (o motor põe só o potinho) */
const comFigura = (especies: Iterable<string>): ("cachorro" | "gato")[] => {
  const s = new Set(especies);
  return [...(s.has("cao") ? ["cachorro" as const] : []), ...(s.has("gato") ? ["gato" as const] : [])];
};

/** os bichos da casa, pela lista do Pet: pro gasto com pet, que não depende de ter marcado cuidado no mês. null = lista vazia */
function bichosDaCasa(c: Contexto): MesDaPrateleira["bichos"] {
  const pets = petsValidos(c.ler("pet-list"));
  return pets.length ? comFigura(pets.map((p) => especieDe(p.species))) : null;
}

function petDe(c: Contexto, j: Janela): MesDaPrateleira["pet"] {
  const dias: number[] = [], passeios: number[] = [], cuidados = new Set<string>();
  for (let d = 1; d <= j.diasNoMes; d++) {
    for (const [petId, tarefas] of Object.entries(objeto(c.ler(`pet-routine-${diaDoMes(j.ano, j.mesIdx, d)}`)))) {
      if (!diaEm(j, diaDoMes(j.ano, j.mesIdx, d)) || !Object.values(objeto(tarefas)).some((feita) => feita === true)) continue;
      dias.push(d);
      cuidados.add(petId);
      if (objeto(tarefas).walk === true) passeios.push(d);
    }
  }
  if (!dias.length) return null;
  const pets = petsValidos(c.ler("pet-list"));
  // pet apagado da lista não tem mais nome nem espécie: aí não dá pra dizer nem um nem outra
  const deles = [...cuidados].map((id) => pets.find((p) => p.id === id));
  const especies = new Set(deles.map((p) => (p ? especieDe(p.species) : "outro")));
  const [unica] = especies;
  return {
    nome: deles.length === 1 ? deles[0]?.name ?? null : null,
    especie: especies.size !== 1 ? null : unica === "cao" ? "cachorro" : unica === "gato" ? "gato" : null,
    especies: comFigura(especies),
    dias: emOrdem(dias), passeios: emOrdem(passeios),
  };
}

const diasDeSkincare = (c: Contexto, j: Janela) =>
  emOrdem(["skincare-morning-checked", "skincare-night-checked"].flatMap((chave) => diasDoMapa(j, c.ler(chave), listaCheia)));

const diasDeEstudo = (c: Contexto, j: Janela) => diasEm(j, [
  ...objetos(c.ler("estudos-sessoes")).map((s) => diaLocalDe(s.data)),
  ...Object.values(objeto(c.ler("estudos-aprendizados"))).flatMap((doCurso) => objetos(doCurso).map((a) => diaLocalDe(a.data))),
]);

function momentosDe(c: Contexto, j: Janela): MesDaPrateleira["momentos"] {
  const dias = objetos(c.ler("rel-moments")).map((m) => diaEm(j, diaLocalDe(m.date))).filter(Boolean);
  return dias.length ? { vezes: dias.length, dias: emOrdem(dias) } : null;
}

/* ------------------------------------------------------------------ os registros de um mês, e a volta */

/**
 * Os registros de um mês por fonte, e a união dos dias: os que o app conta, os do dinheiro (na data do fato), os das áreas
 * que ele não conta (`novas`) e o "anotou algo" geral.
 */
function lerRegistros(c: Contexto, j: Janela) {
  const { gastos, entradas } = lancamentosDe(c, j);
  const dinheiro = diasDosItens(j, [...gastos, ...entradas]);
  const foco = focoDe(c, j), pet = petDe(c, j), momentos = momentosDe(c, j);
  const dieta = diasDoMapa(j, c.ler("dieta-diary-v2"), refeicaoSeguida);
  const manhas = diasDoMapa(j, c.ler("ritual-morning-checked"), listaCheia);
  const skincare = diasDeSkincare(c, j), estudos = diasDeEstudo(c, j), semGastar = semGastarDe(c, j), guardei = guardeiDe(c, j);

  const daVida = atividadeDoMes(j.ano, j.mesIdx, c.dados);
  const anotados = diasEm(j, lista<string>(c.ler("core-dias-anotados")).map(diaDoTexto).filter((d) => !!d && d >= INICIO_DOS_DIAS_ANOTADOS));
  const novas = [diasDoFoco(foco), dieta, manhas, skincare, estudos, pet?.dias ?? [], momentos?.dias ?? [], semGastar, guardei].flat();
  const dias = emOrdem([...daVida.dias.filter((d) => diaDoMes(j.ano, j.mesIdx, d) <= j.ate), ...dinheiro, ...anotados, ...novas]);
  // cada dia tem pelo menos um registro (o "anotou algo" geral não diz quantos)
  const registros = Math.max(dias.length, daVida.registros + gastos.length + entradas.length + novas.length);
  return { gastos, entradas, dinheiro, foco, pet, momentos, dieta, manhas, skincare, estudos, semGastar, guardei, novas, anotados, dias, registros };
}
type Registros = ReturnType<typeof lerRegistros>;
function registrosDe(c: Contexto, j: Janela): Registros {
  if (!c.registros.has(j.mes)) c.registros.set(j.mes, lerRegistros(c, j));
  return c.registros.get(j.mes)!;
}

/** Os dias do mês anterior, só nas áreas que tiveram algum. */
function mesAnteriorDe(c: Contexto, j: Janela): MesDaPrateleira["mesAnterior"] {
  const a = mesesAntes(j, 1, c.agora);
  const r = registrosDe(c, a), leitura = diasDeLeitura(c, a);
  const areas = {
    leitura: emOrdem([...leitura.noLog, ...leitura.terminados.map((b) => diaEm(a, diaDoTexto(b.endDate)))]),
    habitos: emOrdem(habitosDe(c.dados, a).flatMap((h) => h.dias)),
    treino: diasDeTreino(c, a),
    foco: diasDoFoco(r.foco),
    financas: r.dinheiro,
  };
  const usadas = Object.entries(areas).filter(([, dias]) => dias.length);
  return usadas.length ? { diasNoMes: a.diasNoMes, ...Object.fromEntries(usadas) } : null;
}

/**
 * "SUMI, MAS VOLTEI" (roteiro v3, V1, com os dias de TODAS as áreas). Só quando é notícia de verdade:
 *  · uma pausa de 10 dias ou mais sem registro nenhum, e pelo menos o dobro da maior que ela já fazia, com a volta neste mês;
 *  · ela já anotava antes: 3 dias ou mais do "anotou algo" geral nos 30 que terminam no último registro. É essa lista que
 *    prova o vazio: sem ela, ou a pessoa não usava, ou o app dela ainda não contava (e um dia vazio não quer dizer nada);
 *  · e ficou: 5 dias ou mais contando o da volta, o 5º em até 14, sem outra pausa de 7 e com registro nos últimos 10 do mês.
 * Na dúvida, null. Só o dia da volta sai daqui, nunca o tamanho da pausa.
 */
function voltouDe(c: Contexto, j: Janela): MesDaPrateleira["voltou"] {
  // os dias numa linha só, contados a partir do dia 1 deste mês: 0 é o último dia do mês anterior
  let { dias: linha, anotados: geral } = registrosDe(c, j), recuo = 0;
  for (let n = 1; n <= MESES_ANTES_DA_VOLTA; n++) {
    const a = mesesAntes(j, n, c.agora), r = registrosDe(c, a);
    recuo += a.diasNoMes;
    const naLinha = (d: number) => d - recuo;
    linha = [...r.dias.map(naLinha), ...linha];
    geral = [...r.anotados.map(naLinha), ...geral];
  }
  const pausas = linha.map((d, i) => (i ? d - linha[i - 1] - 1 : 0));
  let i = pausas.length - 1;
  while (i > 0 && pausas[i] < 7) i--; // a última pausa de 7 dias ou mais: depois dela não há outra
  const volta = linha[i];
  if (i <= 0 || volta < 1) return null;

  const ultimo = linha[i - 1], depois = linha.slice(i);
  const foiSumico = pausas[i] >= Math.max(PAUSA_MINIMA_DA_VOLTA, 2 * Math.max(...pausas.slice(0, i)));
  const jaAnotava = geral.filter((d) => d <= ultimo && d > ultimo - 30).length >= 3;
  const ficou = depois.length >= 5 && depois[4] - volta <= 13 && depois[depois.length - 1] >= j.diasNoMes - 9;
  return foiSumico && jaAnotava && ficou ? { dia: volta } : null;
}

/* ------------------------------------------------------------------ o mês e o ano */

/** Tudo de um mês. null = nenhum dia com registro (não existe retrospectiva dele). */
function montarMes(c: Contexto, ano: number, mesIdx: number): MesDaPrateleira | null {
  const j = janelaDe(ano, mesIdx, c.agora);
  const { gastos, entradas, dias, registros, ...r } = registrosDe(c, j);
  if (!dias.length) return null;

  // regra 3: com a lista do app
  const fin = c.financas(j.mes);
  const poucoNoApp = usouPouco(atividadeDoMes(ano, mesIdx, c.dados, fin));
  const av = avaliarFinancas(fin, `${j.mes}-`, j.ate);
  const azul = !poucoNoApp && av.azul;
  // a mesma régua com o dinheiro na data do fato e as áreas que o app não conta
  const tudo = atividadeDoMes(ano, mesIdx, c.dados, { ...fin, lancados: gastos as FinancasDoMes["expenses"], incomes: entradas as FinancasDoMes["incomes"] });
  const usados = emOrdem([...tudo.dias, ...r.novas]);
  const poucoUso = poucoNoApp && usouPouco({ ...tudo, dias: usados, diasComRegistro: usados.length, primeiroDia: usados[0] ?? null, registros: tudo.registros + r.novas.length });
  const entrou = av.receitas > 0 ? av.receitas : null, saiu = av.saiu > 0 ? av.saiu : null;

  return {
    ano, mesIdx, mes: nomeDoMes(mesIdx), diasNoMes: j.diasNoMes, poucoUso,
    dias, diasComRegistro: dias.length, registros,
    porSemana: semanasDoMes(ano, mesIdx).map((semana) => { const nela = semana.filter((d): d is number => d !== null); return { de: nela[0], ate: nela[nela.length - 1] }; }),
    financas: gastos.length + entradas.length === 0 ? null : {
      lancamentos: gastos.length + entradas.length, gastos: gastos.length, entradas: entradas.length,
      dias: r.dinheiro,
      fechouNoAzul: azul,
      pctQueSobrou: azul ? Math.round((av.saldo / av.receitas) * 100) : null,
      mesesSeguidosNoAzul: azul ? 1 + mesesSeguidosNoAzul(lerMesesArquivados(c.get, new Date(ano, mesIdx, 15), c.perfil)) : null,
    },
    treino: treinoDe(c, j),
    rotina: rotinaDe(c.dados, j),
    agua: aguaDe(c.dados, j),
    leitura: leituraDe(c, j),
    foco: r.foco,
    dieta: comDias(r.dieta),
    ...limitesDe(c, j),
    sono: sonoDe(c, j),
    ritual: r.manhas.length ? { manhas: r.manhas } : null,
    mesAnterior: mesAnteriorDe(c, j),
    voltou: poucoUso ? null : voltouDe(c, j),
    contas: contasDe(c, j),
    ...categoriasDe(gastos),
    valores: entrou === null && saiu === null ? null : { entrou, saiu, sobrou: entrou !== null && saiu !== null && av.saldo > 0 ? av.saldo : null },
    semGastar: comDias(r.semGastar),
    guardei: comDias(r.guardei),
    skincare: comDias(r.skincare),
    estudos: comDias(r.estudos),
    pet: r.pet,
    bichos: bichosDaCasa(c),
    momentos: r.momentos,
  };
}

/** O ano, só em dezembro e com registro em 2 meses ou mais. Mês sem registro não entra. */
function montarAno(c: Contexto, ano: number, dezembro: MesDaPrateleira): AnoDaPrateleira | null {
  const meses: MesDaEstante[] = [];
  for (let mesIdx = 0; mesIdx <= 11; mesIdx++) {
    const dados = mesIdx === 11 ? { ...dezembro } : montarMes(c, ano, mesIdx);
    if (dados) meses.push({ mesIdx, mes: dados.mes, diasComRegistro: dados.diasComRegistro, dados });
  }
  return meses.length >= 2 ? { ano, meses, diasComRegistro: meses.reduce((s, m) => s + m.diasComRegistro, 0) } : null;
}

/** Os dados da retrospectiva do mês pedido. null = nenhum dia com registro nele. */
export function montarDadosDaPrateleira(ler: Leitor, opts: OpcoesDaPrateleira): DadosDaPrateleira | null {
  const { ano, mesIdx } = opts;
  // o mês mais antigo que alguma conta olha: os 3 antes do pedido ou, em dezembro (o ano todo), os 3 antes de janeiro
  const desde = somarMeses(idDoMes(ano, mesIdx === 11 ? 0 : mesIdx), -MESES_ANTES_DA_VOLTA);
  const c = contextoDe(ler, opts.agora ?? new Date(), desde);
  const mes = montarMes(c, ano, mesIdx);
  if (!mes) return null;
  return { nome: nomeDaPessoa(c.ler, opts.metadados), mes, ano: mesIdx === 11 ? montarAno(c, ano, mes) : null };
}
