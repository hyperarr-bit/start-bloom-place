/**
 * Aquecimento do codificador (17/12, retrospectiva em cartaz): o 1º quadro é codificado `aquecer` vezes antes do vídeo
 * e esses pedaços são jogados fora. O vídeo tem que começar num quadro-chave, com o número certo de quadros, o relógio
 * do desenho igual ao de antes (0, 1/30, 2/30…) e quadro-chave a cada segundo do VÍDEO. Sem `aquecer`, nada muda.
 */
import { describe, it, expect, vi, afterEach } from "vitest";

const muxado = vi.hoisted(() => ({ amostras: [] as { dados: Uint8Array; chave: boolean }[] }));
vi.mock("@/components/conquistas/video/mp4", () => ({
  muxarMp4: (o: { amostras: { dados: Uint8Array; chave: boolean }[] }) => { muxado.amostras = o.amostras; return new Blob(["mp4"], { type: "video/mp4" }); },
}));
import { codificarComWebCodecs } from "@/components/conquistas/video/codificar";

const AVCC = new Uint8Array([1, 0x4d, 0, 0x28, 0xff, 0xe1, 0, 0]);
const pedidos: { ts: number; chave: boolean }[] = [];

const instalar = () => {
  class FakeEncoder {
    state = "unconfigured";
    encodeQueueSize = 0;
    private saida: (c: unknown, m?: unknown) => void;
    private n = 0;
    constructor(o: { output: (c: unknown, m?: unknown) => void }) { this.saida = o.output; }
    configure() { this.state = "configured"; }
    addEventListener() {}
    encode(frame: { timestamp: number }, o: { keyFrame?: boolean }) {
      const chave = !!o?.keyFrame;
      pedidos.push({ ts: frame.timestamp, chave });
      const marca = this.n;
      this.saida({ byteLength: 1, type: chave ? "key" : "delta", timestamp: frame.timestamp, copyTo: (b: Uint8Array) => b.set([marca % 256]) }, this.n === 0 ? { decoderConfig: { description: AVCC } } : undefined);
      this.n++;
    }
    flush() { return Promise.resolve(); }
    close() { this.state = "closed"; }
  }
  class FakeFrame { timestamp: number; constructor(_c: unknown, o: { timestamp: number }) { this.timestamp = o.timestamp; } close() {} }
  Object.assign(globalThis, { VideoEncoder: FakeEncoder, VideoFrame: FakeFrame });
};

afterEach(() => {
  pedidos.length = 0;
  muxado.amostras = [];
  delete (globalThis as Record<string, unknown>).VideoEncoder;
  delete (globalThis as Record<string, unknown>).VideoFrame;
});

const opcoes = { codec: "avc1.4D0028", largura: 16, altura: 16, fps: 30, duracao: 2, bitrate: 1_000_000, paradoMaxMs: 150 };

describe("codificarComWebCodecs: aquecimento", () => {
  it("com aquecer = 60: 60 quadros a mais no codificador, todos do instante 0; o vídeo fica com os 60 quadros dele", async () => {
    instalar();
    const tempos: number[] = [];
    await codificarComWebCodecs(document.createElement("canvas"), (t) => tempos.push(t), { ...opcoes, aquecer: 60 });
    expect(pedidos).toHaveLength(120);
    expect(tempos.slice(0, 61).every((t) => t === 0)).toBe(true);
    expect(tempos.slice(60)).toEqual(Array.from({ length: 60 }, (_, i) => i / 30));
    // o vídeo: os pedaços 60..119 (marca = ordem de saída), começando num quadro-chave, chave a cada 30
    expect(muxado.amostras).toHaveLength(60);
    expect(muxado.amostras[0].dados[0]).toBe(60);
    expect(muxado.amostras.map((a, i) => [i, a.chave]).filter(([, c]) => c).map(([i]) => i)).toEqual([0, 30]);
    // no aquecimento, só o 1º é chave
    expect(pedidos.slice(0, 60).filter((p) => p.chave)).toHaveLength(1);
  });

  it("sem aquecer: como sempre (60 quadros, chave a cada 30)", async () => {
    instalar();
    await codificarComWebCodecs(document.createElement("canvas"), () => {}, opcoes);
    expect(pedidos).toHaveLength(60);
    expect(muxado.amostras).toHaveLength(60);
    expect(muxado.amostras.map((a, i) => [i, a.chave]).filter(([, c]) => c).map(([i]) => i)).toEqual([0, 30]);
  });
});
