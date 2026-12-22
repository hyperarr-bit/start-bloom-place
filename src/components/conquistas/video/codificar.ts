import { muxarMp4, type AmostraH264 } from "./mp4";
import { mimeDoGravador } from "./suporte";

/**
 * CODIFICAR O VÍDEO (27/09) — dois caminhos, os dois entregam MP4 H.264:
 *
 * WebCodecs: desenha cada quadro no canvas, embrulha num `VideoFrame` com o
 * tempo certo e manda pro `VideoEncoder` — mais rápido que o tempo real (o
 * codificador de hardware do celular faz 150 quadros em ~2–3 s), e
 * determinístico (não depende do rAF nem da tela). As amostras saem em
 * "avc" (comprimento + NAL) com a `avcC` no 1º quadro-chave; o mp4.ts junta.
 * Quadro-chave a cada segundo; contrapressão pela fila do codificador; a cada
 * 5 quadros devolve o fio pro navegador (a barra de progresso anda).
 *
 * MediaRecorder: grava o canvas em tempo real (5 s) com `video/mp4` quando
 * o navegador tem — Safari, e Chrome desde o 126.
 */

export interface OpcoesCodificar {
  codec: string;
  largura: number;
  altura: number;
  fps: number;
  duracao: number;
  bitrate: number;
  onProgresso?: (fracao: number) => void;
  /** Quanto o codificador pode ficar sem andar (fila parada, flush sem voltar) antes de a gente desistir. */
  paradoMaxMs?: number;
  /**
   * (17/12, cartaz) Quadros de AQUECIMENTO: o 1º quadro é codificado `aquecer` vezes ANTES do vídeo e esses pedaços
   * são jogados fora; o vídeo começa num quadro-chave novo. O controle de taxa do codificador começa medroso (o 1º
   * quadro saía com metade do grão do papel e a letra fina borrada); com o aquecimento ele já chega no 1º quadro de
   * verdade com a qualidade do resto. 0 (padrão) = como sempre.
   */
  aquecer?: number;
  /** (22/12, prateleira) Parar no meio: a folha fechou ou a pessoa mudou a escolha. Sai com `Cancelado`. */
  sinal?: AbortSignal;
  /**
   * (22/12, prateleira) Por quantos ms seguidos trabalhar antes de devolver o fio pra tela: o vídeo é feito ENQUANTO a
   * prévia toca. É função porque muda no meio (a pessoa tocou em Salvar: pode trabalhar mais). Sem isto, a cada 5
   * quadros, como sempre.
   */
  fatiaMs?: () => number;
  /**
   * (22/12, prateleira) O tempo máximo de trabalho aceitável. Na 1ª metade do vídeo a conta é refeita a cada 12 quadros
   * pelo ritmo dos últimos 12; se vai passar disto, sai com `Devagar` e quem chama refaz menor. Sem isto, nunca desiste
   * por demora.
   */
  tetoMs?: number;
}

/**
 * VIGIA (27/09, simulador do iPhone): o `VideoEncoder` aceitou a config, fez 10
 * quadros e PAROU — a fila ficou acima de 6 pra sempre, sem `error`. O laço de
 * contrapressão esperava calado, a barra ficava em "Preparando o vídeo… 32%" e
 * o plano B (MediaRecorder → imagem) nunca entrava, porque ninguém falhou.
 * Agora: fila sem andar por `paradoMaxMs` (ou flush que não volta) = erro, e o
 * gerar-video.ts segue pro próximo caminho.
 */
export const PARADO_MAX_MS = 5000;

export class CodificadorParado extends Error {
  constructor(onde: string) {
    super(`codificador parado (${onde})`);
    this.name = "CodificadorParado";
  }
}

/** Quem chamou desistiu (22/12). Não é falha: não tenta o próximo caminho. */
export class Cancelado extends Error {
  constructor() {
    super("vídeo cancelado");
    this.name = "Cancelado";
  }
}

/** Neste tamanho o aparelho demoraria demais (22/12). */
export class Devagar extends Error {
  constructor(public readonly previsaoMs: number) {
    super(`o vídeo levaria ${Math.round(previsaoMs)} ms`);
    this.name = "Devagar";
  }
}

/** De quantos em quantos quadros a conta do tempo é refeita. */
const QUADROS_DA_CONTA = 12;

const respiro = () => new Promise<void>((ok) => setTimeout(ok, 0));

const comLimite = <T,>(p: Promise<T>, ms: number, onde: string): Promise<T> =>
  new Promise<T>((ok, falha) => {
    const t = setTimeout(() => falha(new CodificadorParado(onde)), ms);
    p.then((v) => { clearTimeout(t); ok(v); }, (e) => { clearTimeout(t); falha(e); });
  });

const esperarFila = (enc: VideoEncoder) =>
  new Promise<void>((ok) => {
    const t = setTimeout(ok, 40);
    try {
      enc.addEventListener("dequeue", () => { clearTimeout(t); ok(); }, { once: true });
    } catch {
      /* sem evento dequeue: o timeout resolve */
    }
  });

const paraBytes = (d: AllowSharedBufferSource): Uint8Array =>
  ArrayBuffer.isView(d)
    ? new Uint8Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength))
    : new Uint8Array((d as ArrayBuffer).slice(0));

export async function codificarComWebCodecs(canvas: HTMLCanvasElement, desenhar: (t: number) => void, o: OpcoesCodificar): Promise<Blob> {
  const amostras: AmostraH264[] = [];
  let avcC: Uint8Array | null = null;
  let erro: unknown = null;
  const enc = new VideoEncoder({
    output: (chunk, meta) => {
      const d = meta?.decoderConfig?.description;
      if (d && !avcC) avcC = paraBytes(d);
      const b = new Uint8Array(chunk.byteLength);
      chunk.copyTo(b);
      amostras.push({ dados: b, chave: chunk.type === "key" });
    },
    error: (e) => { erro = e; },
  });
  try {
    enc.configure({ codec: o.codec, width: o.largura, height: o.altura, bitrate: o.bitrate, framerate: o.fps, avc: { format: "avc" }, latencyMode: "quality" });
    const n = Math.round(o.duracao * o.fps);
    const dur = Math.round(1e6 / o.fps);
    const paradoMax = o.paradoMaxMs ?? PARADO_MAX_MS;
    const aquecer = Math.max(0, Math.floor(o.aquecer ?? 0));
    // o tempo de TRABALHO (desenhar + esperar o codificador), sem o que a tela usou nos respiros
    let trabalhado = 0, fatia = performance.now(), marca = 0;
    for (let j = 0; j < aquecer + n; j++) {
      if (erro) throw erro;
      if (o.sinal?.aborted) throw new Cancelado();
      // j < aquecer: o aquecimento (o 1º quadro repetido); depois, o quadro i do vídeo
      const i = j - aquecer;
      desenhar(Math.max(0, i) / o.fps);
      const frame = new VideoFrame(canvas, { timestamp: j * dur, duration: dur });
      try {
        enc.encode(frame, { keyFrame: i < 0 ? j === 0 : i % o.fps === 0 });
      } finally {
        frame.close();
      }
      let fila = enc.encodeQueueSize;
      let andou = performance.now();
      while (enc.encodeQueueSize > 6 && !erro) {
        await esperarFila(enc);
        if (enc.encodeQueueSize < fila) { fila = enc.encodeQueueSize; andou = performance.now(); }
        else if (performance.now() - andou > paradoMax) throw new CodificadorParado(`fila em ${enc.encodeQueueSize} no quadro ${i + 1}/${n}`);
      }
      const passou = performance.now() - fatia;
      // o aquecimento não entra no ritmo: ele repete o 1º quadro, que sai quase de graça
      if (o.tetoMs && i >= 0 && i <= n / 2 && i % QUADROS_DA_CONTA === 0) {
        const agora = trabalhado + passou;
        const previsao = agora + (i ? ((agora - marca) / QUADROS_DA_CONTA) * (n - i) : 0);
        if (previsao > o.tetoMs) throw new Devagar(previsao);
        marca = agora;
      }
      if (o.fatiaMs ? passou >= o.fatiaMs() : j % 5 === 4) {
        trabalhado += passou;
        o.onProgresso?.((j + 1) / (aquecer + n));
        await respiro();
        fatia = performance.now();
      }
    }
    await comLimite(enc.flush(), paradoMax * 2, "flush");
    if (erro) throw erro;
    if (o.sinal?.aborted) throw new Cancelado();
    if (!avcC) throw new Error("o codificador não entregou a avcC");
    if (amostras.length !== aquecer + n) throw new Error(`codificação incompleta: ${amostras.length}/${aquecer + n} quadros`);
    // sem o aquecimento: o vídeo começa no quadro-chave forçado do quadro 0 (o codificador do app não usa quadro B,
    // então os pedaços saem na ordem dos quadros)
    const doVideo = amostras.slice(aquecer);
    if (aquecer && !doVideo[0]?.chave) throw new Error("o 1º quadro depois do aquecimento não é quadro-chave");
    o.onProgresso?.(1);
    return muxarMp4({ largura: o.largura, altura: o.altura, fps: o.fps, avcC, amostras: doVideo });
  } finally {
    try {
      if (enc.state !== "closed") enc.close();
    } catch {
      /* já fechado */
    }
  }
}

export async function gravarComMediaRecorder(canvas: HTMLCanvasElement, desenhar: (t: number) => void, o: Omit<OpcoesCodificar, "codec">): Promise<Blob> {
  const mime = mimeDoGravador();
  if (!mime) throw new Error("sem MediaRecorder com video/mp4");
  desenhar(0);
  const stream = canvas.captureStream(o.fps);
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: o.bitrate });
  const partes: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data && e.data.size) partes.push(e.data); };
  const fim = new Promise<void>((ok, falha) => {
    rec.onstop = () => ok();
    rec.onerror = () => falha(new Error("MediaRecorder falhou"));
  });
  rec.start(250);
  const t0 = performance.now();
  await new Promise<void>((ok, falha) => {
    const passo = () => {
      if (o.sinal?.aborted) {
        try { rec.stop(); } catch { /* já parado */ }
        stream.getTracks().forEach((tr) => tr.stop());
        falha(new Cancelado());
        return;
      }
      const t = (performance.now() - t0) / 1000;
      if (t >= o.duracao) { desenhar(o.duracao - 1 / o.fps); ok(); return; }
      desenhar(t);
      o.onProgresso?.(t / o.duracao);
      requestAnimationFrame(passo);
    };
    requestAnimationFrame(passo);
  });
  rec.stop();
  await comLimite(fim, PARADO_MAX_MS, "gravador");
  stream.getTracks().forEach((tr) => tr.stop());
  o.onProgresso?.(1);
  return new Blob(partes, { type: "video/mp4" });
}
