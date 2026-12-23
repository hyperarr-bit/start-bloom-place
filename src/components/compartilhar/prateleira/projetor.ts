import { baseSeguraDaTela, peDaTela, type Geometria } from "./casca";
import type { MotorDaPrateleira, Quadro, TelaDaRetro } from "./contrato";
import type { DadosDaPrateleira, EstadoDaPrateleira } from "./tipos";

/**
 * O PROJETOR: o canvas e o relógio da prateleira, sem React (../RetroPrateleira.tsx cuida de dedo, botões e eventos).
 *
 * Cada tela tem o seu relógio, que começa em zero, e passa sozinha no fim, menos o resumo (a chegada: espera a pessoa) e
 * a última. O projetor pede o quadro ao motor enquanto ele está mexendo; quando o motor diz `emRepouso`, só a barrinha
 * de cima anda; e quando nem ela anda (resumo, última tela, pausa, folha aberta, app no fundo) não sobra nenhum
 * requestAnimationFrame rodando. É isto que segura a bateria e o Android fraco.
 *
 * O roteiro pode mudar com a retrospectiva aberta (os dados do mês terminaram de chegar, o motor do site caiu): a pessoa
 * continua na MESMA tela, pelo id, sem recomeçar.
 */

export type Como = "inicio" | "auto" | "toque" | "tecla" | "botao" | "voltou";

export interface Cena {
  motor: MotorDaPrateleira;
  dados: DadosDaPrateleira;
  estado: EstadoDaPrateleira;
  /** nunca vazio */
  telas: TelaDaRetro[];
  geo: Geometria;
  /** movimento reduzido: cada tela aparece pronta */
  reduzir: boolean;
  /** o mês ainda está chegando do servidor: a abertura segura a sequência */
  chegando: boolean;
  /** as telas com as imagens já carregadas: as outras escrevem a frase e esperam pra soltar os objetos */
  prontas: ReadonlySet<string>;
}

export interface Avisos {
  trocou(t: { id: string; k: number; como: Como; deId: string; deK: number }): void;
  /** nem o motor embutido desenhou: quem chamou mostra outra coisa */
  quebrou(erro: unknown): void;
}

export const DENSIDADE_MAXIMA = 3;
/** até quando o motor sabe de onde a pessoa veio (a passagem do fundo e da tábua) */
export const PASSAGEM_MS = 600;
/** aberta fria, pela notificação: a abertura espera os dados até isto */
export const ESPERA_DOS_DADOS_MS = 5000;
/** sem as imagens da tela, o relógio dela para aqui (a frase já entrou; o motor solta o 1º objeto a partir de 400 ms)... */
export const ANTES_DA_QUEDA_MS = 380;
/** ...e espera no máximo isto: rede ruim não prende ninguém */
export const ESPERA_DAS_IMAGENS_MS = 4000;

/** quem tocou em "Ver meu 2026" pediu pra ver: a tela do ano espera mais um pouco antes de passar sozinha */
export const A_MAIS_NO_ANO_MS = 3000;

/** entre um toquinho e outro (vários objetos caem juntos) */
const VIBRACAO_MINIMA_MS = 70;

const agoraMs = () => performance.now();
/** O objeto encostou na tábua: um toquinho no Android. O iPhone não tem `navigator.vibrate`, e aí não acontece nada. */
const vibrar = () => { try { navigator.vibrate?.(8); } catch { /* sem vibração */ } };

export class Projetor {
  private raf = 0;
  private ultimo = 0;
  private parado = true;
  private id: string;
  private k = 0;
  private ms = 0;
  private anterior: Quadro["anterior"];
  private repouso = false;
  /** tempo a mais desta vez, além da duração da tela */
  private aMais = 0;
  /** há quanto tempo esta tela espera as imagens */
  private esperou = 0;
  private batidas: number[] = [];
  private vibrouEm = 0;
  /** a tela que já foi calculada adiantada */
  private adiantada = "";

  constructor(private readonly canvas: HTMLCanvasElement, private readonly barras: HTMLElement, private cena: Cena, private readonly avisos: Avisos) {
    this.id = cena.telas[0].id;
  }

  /** o relógio da tela de agora */
  get instante(): number { return this.ms; }
  get indice(): number { return this.k; }

  /** Mudou o roteiro, o tamanho da tela, uma escolha da pessoa ou o motor: redesenha já, na mesma tela e no mesmo instante. */
  mudar(cena: Cena): void {
    this.cena = cena;
    this.adiantada = "";
    const k = cena.telas.findIndex((t) => t.id === this.id);
    if (k >= 0) this.k = k;
    else {
      // a tela dela não existe mais no roteiro novo: fica na mesma altura da sequência
      const de = { deId: this.id, deK: this.k };
      this.k = Math.min(this.k, cena.telas.length - 1);
      this.id = cena.telas[this.k].id;
      this.doZero();
      this.anterior = undefined;
      this.avisos.trocou({ id: this.id, k: this.k, como: "auto", ...de });
    }
    const d = Math.min((typeof window !== "undefined" && window.devicePixelRatio) || 1, DENSIDADE_MAXIMA);
    const w = Math.round(cena.geo.coluna * d), h = Math.round(cena.geo.altura * d);
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    this.redesenhar();
  }

  irPara(alvo: number, como: Como): void {
    const { telas } = this.cena;
    const n = Math.max(0, Math.min(telas.length - 1, alvo));
    const deK = this.k, deId = this.id;
    this.anterior = n > deK ? { tela: deId, ms: this.ms, baseSegura: baseSeguraDaTela(this.cena.geo, peDaTela(telas, deK)) } : undefined;
    this.k = n;
    this.id = telas[n].id;
    this.doZero();
    if (como === "botao" && this.id === "ano") this.aMais = A_MAIS_NO_ANO_MS;
    if (this.id !== deId) this.avisos.trocou({ id: this.id, k: n, como: n < deK ? "voltou" : como, deId, deK });
    this.redesenhar();
  }

  private doZero(): void { this.ms = this.esperou = this.aMais = 0; }

  parar(): void {
    this.parado = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
  andar(): void {
    this.parado = false;
    this.redesenhar(); // o iPhone pode ter jogado fora o canvas enquanto o app estava no fundo
  }
  /** Saiu da tela: solta a memória do canvas (o iPhone não solta sozinho). */
  desligar(): void {
    this.parar();
    this.canvas.width = 0;
    this.canvas.height = 0;
  }

  private redesenhar(): void {
    this.repouso = false;
    const { motor, dados, estado, reduzir } = this.cena;
    try { this.batidas = reduzir ? [] : motor.batidas?.(dados, this.id, estado) ?? []; } catch { this.batidas = []; }
    this.pintar();
    if (!this.raf && !this.parado) {
      this.ultimo = agoraMs();
      this.pedir();
    }
  }
  private pedir(): void { this.raf = requestAnimationFrame(this.quadro); }

  private readonly quadro = (agora: number): void => {
    this.raf = 0;
    if (this.parado) return;
    // o rAF atrasou (o aparelho engasgou): no máximo 0,1 s por quadro, senão a animação pula
    const antes = this.ms, passo = Math.max(0, Math.min(100, agora - this.ultimo));
    this.ultimo = agora;
    this.ms += passo;
    if (this.ms > ANTES_DA_QUEDA_MS && antes <= ANTES_DA_QUEDA_MS && !this.cena.prontas.has(this.id) && this.esperou < ESPERA_DAS_IMAGENS_MS) {
      this.esperou += passo;
      this.ms = ANTES_DA_QUEDA_MS;
    }
    if (agora - this.vibrouEm >= VIBRACAO_MINIMA_MS && this.batidas.some((b) => b > antes && b <= this.ms)) { this.vibrouEm = agora; vibrar(); }
    if (this.horaDePassar()) this.irPara(this.k + 1, "auto");
    else {
      this.pintar();
      if (this.repouso) this.adiantar();
    }
    if (!this.raf && !this.parado && !this.podeDormir()) this.pedir();
  };

  /** esta tela não passa sozinha: o resumo e a última */
  private espera(): boolean { return this.id === "resumo" || this.k >= this.cena.telas.length - 1; }
  private duracao(): number { return this.cena.telas[this.k].duracaoMs + this.aMais; }
  private acabou(): boolean { return this.ms >= this.duracao(); }
  private horaDePassar(): boolean {
    if (this.espera() || !this.acabou()) return false;
    return !(this.k === 0 && this.cena.chegando && this.ms < ESPERA_DOS_DADOS_MS);
  }
  /**
   * A conta de onde cada objeto da pilha pousa é pesada (até 0,2 s num Android fraco), e o motor guarda o resultado. Com a
   * tela de agora já parada, desenha a próxima num canvas de 1 ponto: quando a pessoa tocar, a conta está feita.
   */
  private adiantar(): void {
    const { motor, dados, estado, telas, geo } = this.cena, k = this.k + 1, t = telas[k];
    if (!t || this.adiantada === t.id) return;
    this.adiantada = t.id;
    try {
      const c = document.createElement("canvas");
      c.width = c.height = 1;
      const ctx = c.getContext("2d");
      if (ctx) motor.desenhar(ctx, dados, {
        tela: t.id, ms: 0, largura: geo.coluna, altura: geo.altura, topoSeguro: geo.topoSeguro,
        baseSegura: baseSeguraDaTela(geo, peDaTela(telas, k)), formato: "tela", estado,
      });
    } catch { /* se a próxima não desenha, quem avisa é a vez dela */ }
  }
  private podeDormir(): boolean { return this.espera() && this.repouso && this.acabou(); }

  private pintar(): void {
    const { motor, dados, estado, telas, geo, reduzir } = this.cena, t = telas[this.k];
    if (!this.repouso) {
      const ctx = this.canvas.getContext("2d");
      if (ctx) {
        const d = this.canvas.width / geo.coluna;
        ctx.setTransform(d, 0, 0, d, 0, 0);
        const q: Quadro = {
          tela: t.id, ms: reduzir ? Math.max(this.ms, t.duracaoMs) : this.ms, largura: geo.coluna, altura: geo.altura,
          topoSeguro: geo.topoSeguro, baseSegura: baseSeguraDaTela(geo, peDaTela(telas, this.k)), formato: "tela", estado,
        };
        if (this.anterior && !reduzir && this.ms < PASSAGEM_MS) q.anterior = this.anterior;
        try {
          this.repouso = motor.desenhar(ctx, dados, q).emRepouso || reduzir;
        } catch (e) {
          this.parar();
          this.avisos.quebrou(e);
          return;
        }
      }
    }
    for (let i = 0; i < this.barras.children.length; i++) {
      const dentro = this.barras.children[i].firstElementChild as HTMLElement | null;
      const p = i < this.k ? 1 : i > this.k ? 0 : Math.min(1, this.ms / this.duracao());
      if (dentro) dentro.style.transform = `scaleX(${p.toFixed(4)})`;
    }
  }
}
