/**
 * O CONTRATO DA PRATELEIRA (22/12): o que o adaptador entrega (dados do app → isto) e o que o motor desenha.
 * Regra de ouro: null = a pessoa não tem esse dado no mês. NUNCA zero no lugar de null, nunca número inventado.
 * Dia é sempre o número do dia no mês (1 a 31), pela data LOCAL "AAAA-MM-DD" que o app grava.
 */
export interface LivroDaPrateleira { titulo: string; autor?: string; dia: number; /** URL (ou data URL) da capa; sem capa = capa tipográfica */ capa?: string }

export interface FinancasDaPrateleira {
  lancamentos: number; gastos: number; entradas: number;
  dias: number[];
  /** o mesmo critério do app (CRITERIO_AZUL, retro-outubro-dados.ts) */
  fechouNoAzul: boolean;
  /** % do que entrou que sobrou; null se não fechou no azul */
  pctQueSobrou: number | null;
  mesesSeguidosNoAzul: number | null;
}

export interface MesDaPrateleira {
  ano: number; mesIdx: number; /** "dezembro" */ mes: string; diasNoMes: number;
  /** a régua do app (usouPouco, retro-outubro-dados.ts) somando as áreas que ela não conhece (skincare, estudos, pet, foco…): só tira gente do pouco uso */
  poucoUso: boolean;
  /** os dias com QUALQUER registro, de qualquer área (também das que a peça não mostra); `registros` = quantas anotações */
  dias: number[]; diasComRegistro: number; registros: number;
  porSemana: { de: number; ate: number }[];
  financas: FinancasDaPrateleira | null;
  treino: { diasDeTreino: number; dias: number[] } | null;
  rotina: {
    habitosFeitos: number;
    habitoCampeao: { nome: string; vezes: number; dias: number[] } | null;
    diasComHabito: number[];
    habitos: { nome: string; cor: string }[];
    marcasPorDia: Record<number, number[]>;
  } | null;
  agua: { metaDeCopos: number; diasNaMeta: number; fracaoPorDia: number[] } | null;
  leitura: {
    livros: LivroDaPrateleira[];
    /** o livro que ela estava lendo; só quando não terminou nenhum. `dias` são os de leitura do mês: o app não liga o dia ao livro
     *  ("Li 11 dias" vale; "11 dias de Torto Arado", não) */
    lendo?: { titulo: string; autor?: string; capa?: string; dias: number[] } | null;
    /** todos os dias com leitura, com ou sem livro terminado; null = o app já não guarda esse mês inteiro (só os últimos 61 dias) */
    dias?: number[] | null;
  } | null;
  foco: { minutosPorDia: Record<number, number> } | null;
  /** desligada até o dono decidir */
  dieta: { dias: number[] } | null;
  /** fração gasta de cada limite por categoria (0,62 = 62%), sem R$. Vêm TODOS os limites dela, os respeitados (até 1) primeiro */
  limites: number[] | null; limitesNomes: string[] | null;
  sono: { noitesNaMeta: number[] } | null;
  ritual: { manhas: number[] } | null;
  /** os dias do mês ANTERIOR por área (a pausa do "eu voltei" pode ter começado lá) */
  mesAnterior: (Partial<Record<"leitura" | "habitos" | "treino" | "foco" | "financas", number[]>> & { /** quantos dias o mês anterior tem (o adaptador sempre manda) */ diasNoMes?: number }) | null;
  /** "sumi, mas voltei": o dia em que ela voltou depois de 10 dias ou mais sem registro NENHUM (e bem mais do que costumava parar), e ficou.
   *  null = não voltou, ou não dá pra provar. O tamanho da pausa não sai (nunca o que faltou) */
  voltou?: { dia: number } | null;
  // ---- novos em 22/12 (as telas de quem só tem dinheiro, e o resto que o adaptador provar que dá) ----
  /** contas do mês que ela marcou como pagas: vencimentos, fatura do cartão e custo fixo sem dia. null = nenhuma paga, ou o app não guardou as marcas do mês */
  contas?: { pagas: number; total: number } | null;
  /** a categoria de gasto com mais lançamentos: 4 ou mais, e mais que a segunda (só da lista permitida). "lazer" já soma "entretenimento" */
  campea?: { categoria: string; vezes: number } | null;
  /** TODAS as categorias permitidas com 1 lançamento ou mais, da maior pra menor (existe mesmo sem campeã); "lazer" já soma "entretenimento".
   *  Serve pra encher a prateleira do resumo com os objetos dela, sem escrever número: número só sai da `campea` */
  categorias?: { categoria: string; vezes: number }[] | null;
  /** só pro interruptor "Mostrar valores em R$" (desligado por padrão); nunca sai daqui sozinho.
   *  Cada um é null quando não dá pra dizer: sem entrada anotada não há "entrou" nem "sobrou"; saiu mais do que entrou = sem "sobrou" */
  valores?: { entrou: number | null; saiu: number | null; sobrou: number | null } | null;
  /** os dias que ELA marcou "não gastei nada hoje", menos os que têm gasto anotado */
  semGastar?: { dias: number[] } | null;
  /** os dias em que o "já guardei" de um desejo subiu. São DIAS, não depósitos */
  guardei?: { dias: number[] } | null;
  // ---- áreas novas: os dias DIFERENTES com registro (quantos = dias.length). Casa não tem registro por dia e detox é sensível (cigarro, bebida): ficam fora ----
  skincare?: { dias: number[] } | null;
  estudos?: { dias: number[] } | null;
  /** `nome` só quando os cuidados do mês são de um pet só; `especie` só quando são todos da mesma; `especies` = as que têm figura
   *  ([] = nenhuma: o motor põe só o potinho); `passeios` = os dias com passeio marcado */
  pet?: { nome: string | null; especie: "cachorro" | "gato" | null; especies?: ("cachorro" | "gato")[]; dias: number[]; passeios: number[] } | null;
  /** todos os bichos da lista do Pet que têm figura, com ou sem cuidado marcado no mês: é o que o gasto com pet mostra. null = lista vazia */
  bichos?: ("cachorro" | "gato")[] | null;
  /** relacionamentos: momentos e conversas anotados. Nunca o nome da pessoa nem o texto */
  momentos?: { vezes: number; dias: number[] } | null;
}

/** um mês da estante do ano: só o que a pessoa teve; mês sem registro não entra */
export interface MesDaEstante { mesIdx: number; mes: string; diasComRegistro: number; /** quem escolhe é o motor (22/12): o adaptador não preenche */ objetos?: string[]; dados: MesDaPrateleira }
export interface AnoDaPrateleira { ano: number; meses: MesDaEstante[]; diasComRegistro: number }

export interface DadosDaPrateleira { nome: string | null; mes: MesDaPrateleira; /** só em dezembro e com 2 meses ou mais */ ano: AnoDaPrateleira | null }

export interface EstadoDaPrateleira {
  esconderNome?: boolean; esconderTitulos?: boolean; claro?: boolean; luzClara?: boolean; grafite?: boolean;
  /** "Mostrar valores em R$" ligado pela pessoa, só nesta abertura */
  valores?: boolean;
  /** qual das opções de frase a pessoa escolheu em cada tela (o `opcoes` de `textos()`); sem isto, a primeira */
  frase?: Record<string, number>;
  /** tela "meu2027": os ids escolhidos, na ordem do toque (até o MAX_DESEJOS do motor) */
  escolhas?: string[];
  /** tela "meu2027": o ms do relógio da tela em que cada um foi tocado; negativo = já estava na prateleira ao abrir */
  escolhidoEm?: Record<string, number>;
  [k: string]: unknown;
}
