import type { VideoGerado } from "@/components/conquistas/video/gerar-video";
import { trackEvent } from "@/lib/analytics";
import { compartilharImagem, compartilharImagens, compartilharVideo, guardarAbreFolha, guardarNoAparelho, type ResultadoCompartilhar } from "@/lib/compartilhar";
import { isNativeShell } from "@/lib/native-shell";
import { nomeDoMes } from "../textos";
import type { ResultadoDaFolha } from "./contrato";
import { gerarCarrossel, gerarImagem, gerarVideo, type OpcoesDoVideo, type Peca } from "./postar-prateleira";

/**
 * ENTREGAR A PEÇA (22/12): do toque em Salvar ou Postar até o arquivo sair. postar-prateleira.ts faz os arquivos,
 * lib/compartilhar.ts guarda ou abre a folha do sistema; aqui ficam o nome do arquivo, os avisos e os eventos.
 *
 * Eventos: os mesmos dos cards (postar.tsx), com `versao: "prateleira"`: `card_share` no toque, `card_video` quando o vídeo
 * sai ou cai pra imagem, `compartilhar_resultado` dentro da lib. Só ids de tela e números: nenhum texto da pessoa.
 */

export type Acao = ResultadoDaFolha["acao"];
/** "filme" = o filme do mês: também é um vídeo, com várias telas */
export type Midia = "imagem" | "video" | "filme" | "carrossel";
export interface Pedido extends Peca { midia: Midia; /** as telas que entram, em ordem */ telas: string[] }
export interface Pronta { blobs: Blob[]; video: VideoGerado | null }

const VERSAO = "prateleira";

export const ehVideo = (m: Midia): boolean => m === "video" || m === "filme";
const midiaDoEvento = (m: Midia): ResultadoDaFolha["midia"] => (m === "filme" ? "video" : m);
const assunto = (p: Pedido) => (p.midia === "filme" || p.midia === "carrossel" ? p.midia : p.tela);
const tipoDe = (p: Pedido) => `prateleira-${assunto(p)}`;
const formatoDoEvento = (p: Pedido) => (p.formato === "story" ? "stories" : p.formato);

/**
 * "meu-marco-habito.png". A folha do sistema mostra este nome em cima da peça, então ele é pra gente ler. Só o mês e o id
 * da tela: nada do que ela escreveu.
 */
export function nomesDosArquivos(p: Pedido, quantos: number): string[] {
  const { mesIdx, ano } = p.dados.mes, mes = nomeDoMes(mesIdx);
  const de: Partial<Record<string, string>> = { resumo: mes, carrossel: mes, campea: `${mes} destaque`, ano: `${ano}`, meu2027: `${ano + 1}` };
  const lugar = p.midia === "carrossel" || p.formato === "story" ? "" : p.formato === "papel" ? "papel de parede" : "feed";
  const base = `meu ${de[assunto(p)] ?? `${mes} ${assunto(p)}`} ${lugar}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-");
  const ext = ehVideo(p.midia) ? "mp4" : "png";
  return Array.from({ length: quantos }, (_, i) => `${base}${quantos > 1 ? `-${i + 1}` : ""}.${ext}`);
}

/** Os arquivos da peça. null = não saiu, ou quem pediu desistiu. */
export async function fazer(p: Pedido, o: OpcoesDoVideo = {}): Promise<Pronta | null> {
  if (ehVideo(p.midia)) {
    const video = await gerarVideo(p, p.telas, o);
    return video && { blobs: [video.blob], video };
  }
  const blobs = p.midia === "carrossel" ? await gerarCarrossel(p, p.telas, o) : [await gerarImagem(p, o.sinal)];
  return blobs?.every((b): b is Blob => !!b) ? { blobs: blobs as Blob[], video: null } : null;
}

/**
 * Na web o compartilhar só abre dentro do toque. Se a peça demorou e o toque venceu, é preciso outro (a peça já está
 * pronta). No app, e pra baixar, tanto faz.
 */
export const toqueVenceu = (acao: Acao, desde: number): boolean =>
  !isNativeShell() && typeof navigator.canShare === "function" && (acao === "postar" || guardarAbreFolha()) &&
  !(navigator.userActivation?.isActive ?? performance.now() - desde < 900);

export const contarToque = (acao: Acao, p: Pedido, origem: string): void =>
  void trackEvent("card_share", { tipo: tipoDe(p), formato: formatoDoEvento(p), midia: midiaDoEvento(p.midia), acao, origem, valores: !!p.estado.valores, versao: VERSAO });

const entregarArquivos = (acao: Acao, p: Pedido, blobs: Blob[]): Promise<ResultadoCompartilhar> => {
  const nomes = nomesDosArquivos(p, blobs.length), origem = `card-${tipoDe(p)}`;
  const titulo = p.tela === "ano" ? "Meu ano no CORE" : `Meu ${p.tela === "meu2027" ? p.dados.mes.ano + 1 : nomeDoMes(p.dados.mes.mesIdx)} no CORE`;
  if (acao === "salvar") return guardarNoAparelho(blobs, nomes, titulo, origem);
  if (blobs.length > 1) return compartilharImagens(blobs, nomes, titulo, origem);
  return (ehVideo(p.midia) ? compartilharVideo : compartilharImagem)(blobs[0], nomes[0], titulo, origem);
};

/** Onde a peça foi parar, na única hora em que a pessoa não viu nada acontecer ("downloaded"): a folha do sistema fala por si. */
function ondeFicou(p: Pedido, quantos: number): string {
  const oQue = quantos > 1 ? `${quantos} imagens salvas` : ehVideo(p.midia) ? "Vídeo salvo" : "Imagem salva";
  return `${oQue} ${isNativeShell() ? "na sua galeria" : "nos seus downloads"}.`;
}

const semVideo = (p: Pedido, desde: number, video?: VideoGerado) =>
  trackEvent("card_video", { tipo: tipoDe(p), ok: false, ms: Math.round(performance.now() - desde), ...(video ? { formato_video: video.formato } : {}), fallback: "imagem", versao: VERSAO });

/**
 * Entrega a peça pronta. O vídeo que não saiu, ou que o aparelho recusou, vira a imagem da tela em que ela está.
 * `desde` = quando ela tocou; `dizer` = como avisar (dentro da folha, ou o aviso do app).
 */
export async function entregar(acao: Acao, p: Pedido, pronta: Pronta | null, desde: number, dizer: (texto: string) => void): Promise<ResultadoDaFolha> {
  const video = pronta?.video;
  const r: ResultadoCompartilhar = pronta ? await entregarArquivos(acao, p, pronta.blobs) : "failed";
  if (ehVideo(p.midia) && r === "failed") {
    semVideo(p, desde, video ?? undefined);
    dizer("O vídeo não saiu desta vez. Vai a imagem.");
    const imagem: Pedido = { ...p, midia: "imagem", telas: [p.tela] };
    return entregar(acao, imagem, await fazer(imagem), desde, dizer);
  }
  if (video) trackEvent("card_video", { tipo: tipoDe(p), ok: true, ms: Math.round(performance.now() - desde), geracao_ms: video.ms, formato_video: video.formato, resolucao: `${video.largura}x${video.altura}`, duracao: video.duracao, resultado: r, versao: VERSAO });
  if (r === "downloaded") dizer(ondeFicou(p, pronta!.blobs.length));
  return { acao, midia: midiaDoEvento(p.midia), resultado: r };
}
