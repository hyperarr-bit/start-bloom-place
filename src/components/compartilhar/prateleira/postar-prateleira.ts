import type { Roteiro } from "@/components/conquistas/video/camadas";
import type { VideoGerado } from "@/components/conquistas/video/gerar-video";
import type { Formato, MotorDaPrateleira, Quadro, TelaDaRetro } from "./contrato";
import { garantirFontes } from "./fontes";
import type { DadosDaPrateleira, EstadoDaPrateleira } from "./tipos";

/**
 * AS PEÇAS DA PRATELEIRA (22/12) — a imagem, o vídeo, o filme do mês e o carrossel, feitos no aparelho pela MESMA função
 * que desenha a tela (`motor.desenhar`). Aqui só se escolhe o tamanho, o instante e o arquivo; quem entrega (galeria,
 * folha do sistema, download) é entregar.ts, e quem mostra é FolhaDePostar.tsx.
 *
 *  · Imagem: o quadro em repouso, em PNG.
 *  · Vídeo de uma tela: a tela inteira tocando, com a duração que o motor diz (`duracaoMs`).
 *  · Filme do mês: uma lista de telas em sequência, de 10 a 14 s, com a passagem do próprio motor (`anterior`).
 *  · Carrossel: uma imagem por tela.
 *
 * Sem as fontes do desenho em uso no canvas, NÃO gera: a letra sairia na fonte do sistema e a imagem iria assim pro
 * Instagram (fontes.ts).
 */

export type FormatoDaPeca = Exclude<Formato, "tela">;

export interface Peca {
  motor: MotorDaPrateleira;
  dados: DadosDaPrateleira;
  tela: string;
  estado: EstadoDaPrateleira;
  formato: FormatoDaPeca;
}

export interface Medida { largura: number; altura: number; topoSeguro: number; baseSegura: number }

/** pixels por ponto: 360 × 3 = 1080 */
export const ESCALA = 3;
/** a proporção de quem não tem tela de celular (PC, tablet): a de um iPhone grande */
const PROPORCAO_DO_PAPEL = 932 / 430;

function proporcaoDoAparelho(): number {
  try {
    const { width, height } = window.screen;
    const menor = Math.min(width, height), maior = Math.max(width, height);
    if (!(menor > 0) || menor > 500) return PROPORCAO_DO_PAPEL;
    return Math.min(2.4, Math.max(1.7, maior / menor));
  } catch { return PROPORCAO_DO_PAPEL; }
}

/**
 * O tamanho de cada peça, em pontos. As faixas de cima e de baixo são do Instagram (nome e resposta nos Stories) ou da
 * tela bloqueada (relógio, lanterna e câmera). O papel de parede sai na proporção DESTE aparelho: sem corte nem zoom.
 */
export function medidaDaPeca(formato: FormatoDaPeca): Medida {
  if (formato === "story") return { largura: 360, altura: 640, topoSeguro: 84, baseSegura: 90 };
  if (formato === "feed") return { largura: 360, altura: 450, topoSeguro: 28, baseSegura: 40 };
  return { largura: 430, altura: Math.round(430 * proporcaoDoAparelho()), topoSeguro: 250, baseSegura: 200 };
}

const telaDe = (p: Pick<Peca, "motor" | "dados" | "estado">, id: string): TelaDaRetro | undefined => p.motor.roteiro(p.dados, p.estado).find((t) => t.id === id);

/* ------------------------------------------------------------------ o que a pessoa escolheu pra 2027 */

/** No vídeo da "meu2027" a frase se escreve junto com as quedas: dá tempo de ler cada coisa que entra. */
const PRIMEIRA_ESCOLHA_MS = 500;
const ENTRE_ESCOLHAS_MS = 700;
const DEPOIS_DA_ULTIMA_MS = 2300;

/**
 * Na tela "meu2027" cada objeto cai no instante em que foi tocado, no relógio da TELA (pode ser o segundo 40). A peça tem
 * relógio próprio: na imagem todos já estão na prateleira; no vídeo caem um depois do outro, na ordem do toque.
 */
export function estadoDaPeca(estado: EstadoDaPrateleira, emMovimento: boolean): EstadoDaPrateleira {
  const escolhas = estado.escolhas ?? [];
  if (!escolhas.length) return estado;
  return { ...estado, escolhidoEm: Object.fromEntries(escolhas.map((id, i) => [id, emMovimento ? PRIMEIRA_ESCOLHA_MS + i * ENTRE_ESCOLHAS_MS : -60_000])) };
}

/** Quando a última escolha da "meu2027" começa a cair (0 = não é essa tela, ou nada escolhido). */
function ultimaQuedaMs(p: Peca, tela: string): number {
  const n = tela === "meu2027" ? p.estado.escolhas?.length ?? 0 : 0;
  return n ? PRIMEIRA_ESCOLHA_MS + (n - 1) * ENTRE_ESCOLHAS_MS : 0;
}

/** Quanto a tela dura no vídeo: o que o motor diz; na "meu2027", o tempo de as escolhas caírem e dar pra ler. */
export function duracaoDaTela(p: Peca, tela = p.tela): number {
  const dura = telaDe(p, tela)?.duracaoMs ?? 5000, queda = ultimaQuedaMs(p, tela);
  return queda ? Math.max(dura, queda + DEPOIS_DA_ULTIMA_MS) : dura;
}

/* ------------------------------------------------------------------ desenhar */

export const quadroDaPeca = (p: Peca, m: Medida, ms: number, anterior?: Quadro["anterior"]): Quadro => ({ tela: p.tela, ms, ...m, formato: p.formato, estado: p.estado, ...(anterior ? { anterior } : {}) });

/** Desenha a peça parada: no fim da tela e, se algo ainda mexe, um pouco depois. Devolve o instante desenhado. */
export function desenharParada(ctx: CanvasRenderingContext2D, peca: Peca, m = medidaDaPeca(peca.formato)): number {
  const p = { ...peca, estado: estadoDaPeca(peca.estado, false) };
  let ms = duracaoDaTela(p);
  for (let i = 0; i < 24; i++) {
    if (p.motor.desenhar(ctx, p.dados, quadroDaPeca(p, m, ms)).emRepouso) break;
    ms += 250;
  }
  return ms;
}

/**
 * Há o que esconder nestas telas ("Esconder nomes e títulos")? A frase e a linha dizem se mudam; fora delas, a única letra
 * da pessoa no desenho é a capa dos livros.
 */
export function temNomeOuTitulo(p: Peca, telas: string[]): boolean {
  const { leitura } = p.dados.mes;
  const texto = (tela: string, esconde: boolean) => {
    const t = p.motor.textos(p.dados, tela, { ...p.estado, esconderNome: esconde, esconderTitulos: esconde });
    return `${t.frase}|${t.linha}`;
  };
  return telas.some((tela) => {
    if (tela === "leitura" && (leitura?.livros.length || leitura?.lendo)) return true;
    try { return p.formato !== "papel" && texto(tela, false) !== texto(tela, true); } catch { return false; }
  });
}

/** As imagens das telas e as fontes no lugar? `false` = não gere. */
async function pronto(p: Peca, telas: string[]): Promise<boolean> {
  const [fontes] = await Promise.all([
    garantirFontes({ texto: JSON.stringify([p.dados.nome, p.dados.mes]) }),
    Promise.resolve().then(() => p.motor.preparar(telas, p.dados)).catch(() => undefined),
  ]);
  return fontes;
}

/* ------------------------------------------------------------------ a imagem */

const paraArquivo = (c: HTMLCanvasElement) => new Promise<Blob | null>((ok) => { try { c.toBlob(ok, "image/png"); } catch { ok(null); } });

async function pngEm(p: Peca, escala: number): Promise<Blob | null> {
  const m = medidaDaPeca(p.formato);
  const c = document.createElement("canvas");
  c.width = Math.round(m.largura * escala);
  c.height = Math.round(m.altura * escala);
  try {
    const ctx = c.getContext("2d", { alpha: false });
    if (!ctx) return null;
    ctx.setTransform(escala, 0, 0, escala, 0, 0);
    desenharParada(ctx, p, m);
    return await paraArquivo(c);
  } catch (e) {
    console.error("[retro] a imagem não saiu:", e);
    return null;
  } finally {
    c.width = c.height = 0; // devolve a memória já: o iPhone tem um teto somado pra todos os canvas
  }
}

/** O PNG da peça. null = as fontes não chegaram, o aparelho ficou sem memória, ou quem pediu desistiu. */
export async function gerarImagem(p: Peca, sinal?: AbortSignal): Promise<Blob | null> {
  if (!(await pronto(p, [p.tela])) || sinal?.aborted) return null;
  return (await pngEm(p, ESCALA)) ?? (sinal?.aborted ? null : pngEm(p, 2));
}

/** Uma imagem por tela, na ordem. Ou saem todas, ou nenhuma. */
export async function gerarCarrossel(p: Peca, telas: string[], o: { onProgresso?: (f: number) => void; sinal?: AbortSignal } = {}): Promise<Blob[] | null> {
  if (!telas.length || !(await pronto(p, telas))) return null;
  const r: Blob[] = [];
  for (const tela of telas) {
    if (o.sinal?.aborted) return null;
    const b = (await pngEm({ ...p, tela }, ESCALA)) ?? (await pngEm({ ...p, tela }, 2));
    if (!b) return null;
    r.push(b);
    o.onProgresso?.(r.length / telas.length);
    await new Promise((ok) => setTimeout(ok, 0)); // a prévia respira entre uma e outra
  }
  return r;
}

/* ------------------------------------------------------------------ o filme do mês */

export const FILME_MIN_MS = 10_000;
export const FILME_MAX_MS = 14_000;
/** O vídeo já começa com a frase escrita (o 1º quadro vira a capa em todo lugar) e o primeiro objeto quase caindo. */
export const COMECO_MS = 280;
/** a passagem de uma tela pra outra não acelera: é a mesma do app */
const PASSAGEM_MS = 460;
/** com tudo no lugar, o tempo parado antes de seguir; na última tela, dá pra ler e olhar */
const PARADA_MS = 400;
const PARADA_FINAL_MS = 1500;

export interface Trecho {
  tela: string;
  /** começa e dura, no relógio do filme */
  ini: number; dura: number;
  /** o relógio da tela: de onde sai, até onde vai (tudo assentado) e a velocidade depois da passagem */
  de: number; ate: number; ritmo: number;
}

/**
 * As telas do filme: as que o motor diz; sem isso, até 4 telas dela e o resumo no fim. Só entra o que existe no roteiro
 * deste mês (o motor que veio do site pode ter trocado de lugar com o embutido no meio do caminho).
 */
export function telasDoFilme(p: Pick<Peca, "motor" | "dados" | "estado">): string[] {
  const roteiro = p.motor.roteiro(p.dados, p.estado), tem = new Set(roteiro.map((t) => t.id));
  let lista: string[] = [];
  try { lista = (p.motor.filme?.(p.dados) ?? []).filter((id) => tem.has(id)); } catch { /* monta a daqui */ }
  if (lista.length >= 2) return lista;
  const dela = roteiro.filter((t) => t.postavel && !["resumo", "ano", "meu2027"].includes(t.id)).slice(0, 4).map((t) => t.id);
  return tem.has("resumo") ? [...dela, "resumo"] : dela;
}

/** As telas do carrossel: tudo que dá pra postar, na ordem (a "meu2027" só se ela escolheu alguma coisa). */
export const telasDoCarrossel = (p: Pick<Peca, "motor" | "dados" | "estado">): string[] =>
  p.motor.roteiro(p.dados, p.estado).filter((t) => t.postavel && (t.id !== "meu2027" || !!p.estado.escolhas?.length)).map((t) => t.id).slice(0, MAXIMO_DO_CARROSSEL);
/** o teto do Chromium pro compartilhar da web (lib/compartilhar.ts › LIMITE_DE_ARQUIVOS_CHROMIUM) */
const MAXIMO_DO_CARROSSEL = 10;

/** Quando tudo já caiu e dá pra cortar pra próxima (ms). O motor diz; senão, o fim da tela menos a parada dela. */
function assentadoEm(p: Peca, tela: string): number {
  const dura = duracaoDaTela(p, tela);
  let s: unknown;
  try { s = p.motor.assentou?.(p.dados, tela); } catch { /* fica a conta */ }
  const ms = typeof s === "number" && Number.isFinite(s) && s > 0 ? s * 1000 : Math.max(1600, dura - 1700);
  return Math.min(dura, Math.max(ms, ultimaQuedaMs(p, tela) + 700));
}

/**
 * O ritmo do filme. Cabendo em 14 s, tudo toca na velocidade da tela; passando, a ação de TODAS acelera por igual (a
 * passagem e as paradas, não). Com pouca tela, as paradas esticam até dar 10 s.
 */
export function montarFilme(p: Peca, telas: string[]): { trechos: Trecho[]; total: number } {
  const n = telas.length;
  const base = telas.map((tela, i) => {
    const de = i ? 0 : COMECO_MS, ate = Math.max(assentadoEm(p, tela), PASSAGEM_MS + 400);
    // o que não acelera: a passagem (na 1ª, só o que falta dela) e a parada
    const fixo = PASSAGEM_MS - de, parada = i === n - 1 ? PARADA_FINAL_MS : PARADA_MS;
    return { tela, de, ate, fixo, parada, acao: ate - PASSAGEM_MS };
  });
  const soma = (f: (b: (typeof base)[number]) => number) => base.reduce((s, b) => s + f(b), 0);
  const acoes = soma((b) => b.acao), parados = soma((b) => b.fixo + b.parada), natural = acoes + parados;
  const ritmo = natural > FILME_MAX_MS ? acoes / Math.max(acoes / 5, FILME_MAX_MS - parados) : 1;
  const sobra = Math.max(0, FILME_MIN_MS - natural) / Math.max(1, n);
  let ini = 0;
  const trechos = base.map((b): Trecho => {
    const dura = b.fixo + b.acao / ritmo + b.parada + sobra;
    const t = { tela: b.tela, ini, dura, de: b.de, ate: b.ate, ritmo };
    ini += dura;
    return t;
  });
  return { trechos, total: ini };
}

/** O instante da tela que o filme mostra `u` ms depois de o trecho começar. */
export function relogioDoTrecho(t: Trecho, u: number): number {
  const corrido = t.de + Math.max(0, u);
  return Math.min(t.ate, corrido <= PASSAGEM_MS ? corrido : PASSAGEM_MS + (corrido - PASSAGEM_MS) * t.ritmo);
}

/* ------------------------------------------------------------------ o vídeo */

/**
 * O roteiro pro codificador do app (camadas.ts › Roteiro): `desenhar(ctx, t em segundos, escala)`. Com uma tela, a tela
 * inteira; com várias, o filme. Quadro igual ao que já está no canvas não é desenhado de novo (o fim parado e o
 * aquecimento do codificador saem de graça).
 */
export function roteiroDoVideo(peca: Peca, telas: string[] = [peca.tela]): Roteiro {
  const p: Peca = { ...peca, estado: estadoDaPeca(peca.estado, true) };
  const m = medidaDaPeca(p.formato);
  // o que está no canvas agora: a tela, o instante e se dali pra frente nada mais mexe
  let alvo: CanvasRenderingContext2D | null = null, naTela = "", noMs = 0, parada = false;
  const pintar = (ctx: CanvasRenderingContext2D, escala: number, tela: string, ms: number, anterior?: Quadro["anterior"]) => {
    // outro canvas (o 720p depois do 1080p) ou o relógio voltou (a prévia recomeçando): desenha de novo
    if (ctx === alvo && tela === naTela && (ms === noMs || (parada && ms > noMs))) return;
    ctx.setTransform(ESCALA * escala, 0, 0, ESCALA * escala, 0, 0);
    parada = p.motor.desenhar(ctx, p.dados, quadroDaPeca({ ...p, tela }, m, ms, anterior)).emRepouso;
    alvo = ctx; naTela = tela; noMs = ms;
  };
  if (telas.length === 1) {
    const dura = duracaoDaTela({ ...p, tela: telas[0] });
    return { duracao: dura / 1000, desenhar: (ctx, t, escala) => pintar(ctx, escala, telas[0], Math.min(dura + COMECO_MS, COMECO_MS + t * 1000)) };
  }
  const { trechos, total } = montarFilme(p, telas);
  return {
    duracao: total / 1000,
    desenhar(ctx, s, escala) {
      const t = s * 1000;
      let i = trechos.length - 1;
      while (i > 0 && t < trechos[i].ini) i--;
      const u = t - trechos[i].ini;
      const anterior = i && u <= PASSAGEM_MS + 200 ? { tela: trechos[i - 1].tela, ms: trechos[i - 1].ate } : undefined;
      pintar(ctx, escala, trechos[i].tela, relogioDoTrecho(trechos[i], u), anterior);
    },
  };
}

export interface OpcoesDoVideo {
  onProgresso?: (f: number) => void;
  sinal?: AbortSignal;
  /** quantos ms seguidos trabalhar antes de devolver o fio (pequeno enquanto a prévia toca, grande depois do toque) */
  fatiaMs?: () => number;
}

/** Quadros de aquecimento do codificador (codificar.ts): o vídeo começa com a mesma nitidez do resto. */
const AQUECER = 15;
/** A taxa, em 1080p. O filme é 3 vezes mais longo e viaja no 4G. */
const TAXA = 8_000_000;
const TAXA_DO_FILME = 6_000_000;
/** Passando disto em 1080p, o vídeo é refeito em 720p (gerar-video.ts, os degraus). */
const TETO_MS = 4000;
const TETO_DO_FILME_MS = 8000;

/** O MP4 da peça. null = sem vídeo neste aparelho, sem fontes, ou quem pediu desistiu: quem chama manda a imagem. */
export async function gerarVideo(p: Peca, telas: string[] = [p.tela], o: OpcoesDoVideo = {}): Promise<VideoGerado | null> {
  const t0 = performance.now();
  if (!telas.length || !(await pronto(p, telas)) || o.sinal?.aborted) return null;
  const { codificarRoteiro } = await import("@/components/conquistas/video/gerar-video");
  const m = medidaDaPeca(p.formato);
  // o codificador conta de 0,3 a 1 (o começo é das camadas das conquistas, que aqui não existem): volta pra 0 a 1
  // e recomeça se refizer menor: a barra nunca anda pra trás
  let maior = 0;
  const progresso = (f: number) => { maior = Math.max(maior, Math.min(1, (f - 0.3) / 0.7)); o.onProgresso?.(maior); };
  const filme = telas.length > 1, cheia = filme ? TAXA_DO_FILME : TAXA, alturaCheia = m.altura * ESCALA;
  const bitrate = (altura: number) => Math.round(cheia * (altura >= alturaCheia ? 1 : 0.6));
  return codificarRoteiro(roteiroDoVideo(p, telas), progresso, t0, alturaCheia, { aquecer: AQUECER, bitrate, sinal: o.sinal, fatiaMs: o.fatiaMs, tetoMs: filme ? TETO_DO_FILME_MS : TETO_MS });
}
