import type { DadosDaPrateleira, EstadoDaPrateleira } from "./tipos";

/**
 * O CONTRATO DO MOTOR DA PRATELEIRA (22/12, canvas): o que a tela cheia (RetroPrateleira.tsx) e a folha de postar pedem
 * a quem desenha. O mesmo contrato vale pro motor embutido no app e pro que vem do site (carregar-motor.ts).
 *
 * Medidas em pontos (px CSS). Quem chama aplica a densidade no ctx (no máximo 3) ANTES de chamar `desenhar`.
 */
export type Formato = "tela" | "story" | "feed" | "papel";

export interface TelaDaRetro {
  id: string;
  duracaoMs: number;
  /** a cor da borda da tela: pinta o que sobra ao lado da coluna no tablet e no PC, e a espera antes do 1º quadro */
  fundo: string;
  /** o tom do FUNDO: "claro" = barras, X e botão em tinta escura */
  tom: "claro" | "escuro";
  area: string | null;
  postavel: boolean;
  /** a tela tem dinheiro que o interruptor "Mostrar valores em R$" mostra */
  temValores: boolean;
}

export interface Quadro {
  tela: string;
  ms: number;
  largura: number;
  altura: number;
  /** A faixa de cima que NÃO é do motor: área segura + barras + X. O fundo vai até a borda; frase e objeto, não. */
  topoSeguro: number;
  /** A faixa de baixo que NÃO é do motor: área segura + botões (maior no resumo e na "meu2027"; casca.ts). */
  baseSegura: number;
  formato: Formato;
  estado: EstadoDaPrateleira;
  /** De onde veio, só ao AVANÇAR e só no começo da tela: serve pra passagem (fundo e tábua). Opcional pro motor. */
  anterior?: { tela: string; ms: number; baseSegura?: number };
}

/** Uma coisa que a pessoa pode querer no ano que vem (tela "meu2027"). Lista fixa do motor: o id pode ir em evento. */
export interface DesejoDaRetro {
  id: string;
  rotulo: string;
  /** o módulo que ajuda com isso; null = nenhum */
  rota: string | null;
  /** o botão do "Bora começar?" ("Marcar a unha"); sem ele, o rótulo */
  comeco?: string;
  /** o nome da figura (sem pasta nem extensão): `<pasta dos objetos>/<imagem>.webp` */
  imagem?: string | null;
}

export interface ConfiguracaoDoMotor {
  /** a pasta das imagens dos objetos, terminada em "/" */
  base: string;
  /** espera as letras do desenho estarem em uso no canvas. São as do app (fontes.ts), também pro motor que vem do site */
  fontes: () => Promise<unknown>;
  /** o textinho embaixo da tábua na peça do "meu2027", dizendo onde a amiga faz o dela. null = sem ele */
  ondeFazer?: string | null;
}

export interface MotorDaPrateleira {
  /** a versão DESTE contrato; motor com outro número não entra (carregar-motor.ts) */
  contrato: number;
  /** a versão do desenho; a do site só entra se for maior que a embutida */
  versao: number;
  /** chamado uma vez, antes de tudo (carregar-motor.ts). Pasta de fora do app = imagem com crossOrigin "anonymous". */
  configurar?(c: ConfiguracaoDoMotor): void;
  /** as opções da tela "meu2027" e quantas cabem na prateleira (sem o número, 5) */
  desejos?(): DesejoDaRetro[];
  MAX_DESEJOS?: number;
  /**
   * O botão "Sortear" da "meu2027": os ids, na ordem em que caem (a última coisa cai em cima e fecha a frase). `fora` = o
   * que saiu da vez anterior. Sem isto, o botão não aparece.
   */
  sortear?(o: { fora: string[] }): string[];
  roteiro(dados: DadosDaPrateleira, estado: EstadoDaPrateleira): TelaDaRetro[];
  textos(dados: DadosDaPrateleira, tela: string, estado: EstadoDaPrateleira): { frase: string; linha: string | null; opcoes: number };
  /** imagens e fontes; nunca rejeita */
  preparar(telas: string[], dados: DadosDaPrateleira): Promise<void>;
  /** função pura do tempo: o mesmo ms dá o mesmo quadro. `emRepouso` = nada mais muda até trocar de tela. */
  desenhar(ctx: CanvasRenderingContext2D, dados: DadosDaPrateleira, q: Quadro): { emRepouso: boolean };
  /** os instantes (ms) em que cada objeto encosta na tábua: um toquinho de vibração no Android */
  batidas?(dados: DadosDaPrateleira, tela: string, estado: EstadoDaPrateleira): number[];
  /** o instante (segundos) em que tudo já caiu: dali o filme do mês pode cortar pra próxima tela */
  assentou?(dados: DadosDaPrateleira, tela: string): number;
  /** as telas do filme do mês, em ordem */
  filme?(dados: DadosDaPrateleira): string[];
}

/** O número do contrato que ESTE app entende. Mudou a forma de chamar o motor? Sobe aqui e no motor, juntos. */
export const CONTRATO_DO_MOTOR = 1;

/* ------------------------------------------------------------------ a folha de postar (FolhaDePostar.tsx) */

export interface ResultadoDaFolha { acao: "salvar" | "postar"; midia: "imagem" | "video" | "carrossel"; resultado: string }

/** `resultado` de quem conseguiu: a folha do aparelho recebeu, ou o arquivo foi baixado (lib/compartilhar). */
export const DEU_CERTO: ReadonlySet<string> = new Set(["shared", "downloaded"]);

/** Salvar num toque, sem abrir a folha: o "Salvar" do resumo (story) e o "Papel de parede" da tela "meu2027" (papel). */
export type SalvarAgora = (p: { motor: MotorDaPrateleira; dados: DadosDaPrateleira; tela: string; estado: EstadoDaPrateleira; formato: Formato }) => Promise<ResultadoDaFolha>;

/**
 * O que a tela cheia entrega à folha. O motor é o MESMO da tela (o do site, com o embutido por trás): a peça sai igual
 * ao que a pessoa viu. O voltar do aparelho e o Esc são da folha enquanto ela está aberta. `onResultado` vira o evento
 * wrapped_share, mandado pela tela: a folha não manda de novo.
 */
export interface PropsDaFolha {
  motor: MotorDaPrateleira;
  dados: DadosDaPrateleira;
  tela: string;
  estado: EstadoDaPrateleira;
  onEstado(p: Partial<EstadoDaPrateleira>): void;
  origem: string;
  largura: number;
  alturaTela: number;
  baseSegura: number;
  reduzir: boolean;
  onFechar(): void;
  onResultado(r: ResultadoDaFolha): void;
}
