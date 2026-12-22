import type { ArteComVideo, DadosArtes } from "../artes-dados";
import { FPS, LARGURA } from "./animacao";
import { prepararRoteiro, type Roteiro } from "./camadas";
import { Cancelado, codificarComWebCodecs, Devagar, gravarComMediaRecorder } from "./codificar";
import { bitrateDe, codecPara, nucleosEscondidos, suporteVideo, temGravadorMp4, type FormatoVideo } from "./suporte";

/**
 * O VÍDEO DOS STORIES, no aparelho (27/09): detecta o que dá pra usar,
 * fotografa as camadas, anima no canvas e codifica — WebCodecs primeiro; se
 * falhar no meio, tenta o MediaRecorder (720p); sem os dois, devolve null e
 * quem chama manda a imagem. Progresso: 0–0,3 camadas, 0,3–0,98 quadros.
 * A duração é a do roteiro da arte (5 s álbum · 5,5 s conquista · 11,3 s as
 * três conquistas num arquivo só).
 *
 * 29/09: a parte que CODIFICA um roteiro virou `codificarRoteiro` — os cards
 * de compartilhar (src/components/compartilhar) montam o roteiro deles e
 * passam por aqui: o mesmo WebCodecs, o mesmo vigia de travamento
 * (`CodificadorParado`, o vídeo que parava em 32% no iPhone) e o mesmo plano
 * B (MediaRecorder → imagem).
 */

export interface VideoGerado {
  blob: Blob;
  formato: FormatoVideo;
  largura: number;
  altura: number;
  /** Quanto demorou (camadas + quadros + arquivo). */
  ms: number;
  duracao: number;
}

export type EtapaVideo = "camadas" | "quadros" | "arquivo";

/** (17/12, cartaz) Ajustes de qualidade de quem chama. Sem eles, o vídeo de sempre. */
export interface QualidadeDoVideo {
  /** quadros de aquecimento no WebCodecs (ver `OpcoesCodificar.aquecer`); `true` = 1 segundo */
  aquecer?: boolean | number;
  /** a taxa pela altura do vídeo (padrão: `bitrateDe`) */
  bitrate?: (altura: number) => number;
  /** (22/12, prateleira) parar no meio: devolve null na hora, sem tentar o próximo caminho */
  sinal?: AbortSignal;
  /** (22/12) ver `OpcoesCodificar.fatiaMs`: fazer o vídeo enquanto a tela anima */
  fatiaMs?: () => number;
  /**
   * (22/12) se o trabalho for passar disto em 1080p, refaz em 720p; se nem assim couber em 2,5 vezes isto, com menos
   * quadros. Com teto, o codificador que para ou falha em 1080p também ganha a chance em 720p antes do MediaRecorder
   * (que grava em tempo real: 14 s de espera no filme do mês).
   */
  tetoMs?: number;
}

/** (22/12, prateleira) O último degrau de quem é lento demais até em 720p: 20 quadros por segundo, a mesma nitidez. */
const FPS_LENTO = 20;
const FOLGA_DO_720 = 2.5;
/** Com teto de tempo, esperar os 5 s de sempre por um codificador parado já seria estourar. */
const PARADO_COM_TETO_MS = 2500;

/**
 * Codifica um roteiro pronto (duração + a função que pinta o instante t, no
 * espaço 1080 de largura). `t0` = quando o trabalho começou (pra `ms` contar
 * também as camadas). null = não deu (quem chama manda a imagem).
 */
export async function codificarRoteiro(roteiro: Roteiro, onProgresso?: (fracao: number, etapa: EtapaVideo) => void, t0 = performance.now(), alturaBase = 1920, qualidade: QualidadeDoVideo = {}): Promise<VideoGerado | null> {
  const sup = await suporteVideo();
  if (!sup) return null;
  // o suporte vem pensado em 9:16; num roteiro 4:5 a altura acompanha a proporção
  const proporcao = alturaBase / LARGURA;
  const { sinal, fatiaMs } = qualidade;
  const tentar = async (formato: FormatoVideo, largura: number, altura: number, codec = sup.codec, fps = FPS, tetoMs?: number): Promise<Blob | null> => {
    const canvas = document.createElement("canvas");
    canvas.width = largura;
    canvas.height = altura;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return null;
    const escala = largura / LARGURA;
    const desenhar = (t: number) => roteiro.desenhar(ctx, t, escala);
    const prog = (f: number) => onProgresso?.(0.3 + 0.68 * f, "quadros");
    const bitrate = (qualidade.bitrate ?? bitrateDe)(altura);
    const aquecer = qualidade.aquecer === true ? FPS : Math.max(0, Number(qualidade.aquecer) || 0);
    try {
      return await (formato === "webcodecs"
        ? codificarComWebCodecs(canvas, desenhar, { codec: codec!, largura, altura, fps, duracao: roteiro.duracao, bitrate, onProgresso: prog, aquecer, sinal, fatiaMs, tetoMs, paradoMaxMs: qualidade.tetoMs ? PARADO_COM_TETO_MS : undefined })
        : gravarComMediaRecorder(canvas, desenhar, { largura, altura, fps: FPS, duracao: roteiro.duracao, bitrate, onProgresso: prog, sinal }));
    } finally {
      canvas.width = canvas.height = 0; // devolve a memória já: o iPhone tem um teto somado pra todos os canvas
    }
  };
  const alturaDe = (largura: number) => Math.round((largura * proporcao) / 2) * 2;

  let blob: Blob | null = null;
  let formato = sup.formato;
  let largura = sup.largura, altura = alturaDe(sup.largura);
  try {
    // os degraus: sem teto (ou sem WebCodecs), só o primeiro, como sempre foi
    let degraus: { largura: number; codec?: string; fps: number; tetoMs?: number }[] = [];
    if (qualidade.tetoMs && sup.formato === "webcodecs") {
      const hd = sup.largura >= 1080 || nucleosEscondidos() ? await codecPara(1080) : null, sd = await codecPara(720);
      if (hd) degraus.push({ largura: 1080, codec: hd, fps: FPS, tetoMs: qualidade.tetoMs });
      if (sd) degraus.push({ largura: 720, codec: sd, fps: FPS, tetoMs: qualidade.tetoMs * FOLGA_DO_720 }, { largura: 720, codec: sd, fps: FPS_LENTO });
    }
    if (!degraus.length) degraus = [{ largura: sup.largura, codec: sup.codec, fps: FPS }];
    for (const [k, d] of degraus.entries()) {
      largura = d.largura;
      altura = alturaDe(d.largura);
      try {
        blob = await tentar(sup.formato, largura, altura, d.codec, d.fps, k < degraus.length - 1 ? d.tetoMs : undefined);
        break;
      } catch (e) {
        if (e instanceof Devagar) continue;
        // parou ou falhou: em 1080p ainda vale tentar menor; em 720p, só o gravador
        if (e instanceof Cancelado || largura < 1080 || degraus.length === 1) throw e;
        console.warn("[compartilhar] vídeo em 1080p falhou, vai em 720p:", e);
      }
    }
  } catch (e) {
    if (e instanceof Cancelado) return null;
    console.error(`[compartilhar] vídeo (${sup.formato}) falhou:`, e);
    blob = null;
  }
  if (!blob && sup.formato === "webcodecs" && temGravadorMp4()) {
    try {
      formato = "mediarecorder";
      largura = 720;
      altura = alturaDe(720);
      blob = await tentar("mediarecorder", largura, altura);
    } catch (e) {
      if (e instanceof Cancelado) return null;
      console.error("[compartilhar] vídeo (mediarecorder) falhou:", e);
      blob = null;
    }
  }
  if (!blob || !blob.size) return null;
  onProgresso?.(1, "arquivo");
  return { blob, formato, largura, altura, ms: Math.round(performance.now() - t0), duracao: roteiro.duracao };
}

export async function gerarVideoDaArte(arte: ArteComVideo, dados: DadosArtes, onProgresso?: (fracao: number, etapa: EtapaVideo) => void): Promise<VideoGerado | null> {
  const t0 = performance.now();
  const sup = await suporteVideo();
  if (!sup) return null;
  const roteiro = await prepararRoteiro(arte, dados, (feita, de) => onProgresso?.(0.04 + (0.26 * feita) / de, "camadas"));
  if (!roteiro) return null;
  return codificarRoteiro(roteiro, onProgresso, t0);
}
