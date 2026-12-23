/**
 * O TETO DE TEMPO DO VÍDEO (22/12, retrospectiva prateleira): 1080p; se o aparelho for levar mais que o teto, 720p; em
 * último caso, 720p com menos quadros. E parar no meio quando a pessoa sai. Sem as opções novas, nada muda (conquistas).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const arquivo = vi.hoisted(() => ({ largura: 0, fps: 0, quadros: 0 }));
vi.mock("@/components/conquistas/video/mp4", () => ({
  muxarMp4: (o: { largura: number; fps: number; amostras: unknown[] }) => { Object.assign(arquivo, { largura: o.largura, fps: o.fps, quadros: o.amostras.length }); return new Blob(["mp4"], { type: "video/mp4" }); },
}));
import { Cancelado, codificarComWebCodecs, Devagar } from "@/components/conquistas/video/codificar";
import { codificarRoteiro } from "@/components/conquistas/video/gerar-video";
import { limparCacheDeSuporte } from "@/components/conquistas/video/suporte";

/** o relógio de mentira: cada quadro custa `custo(largura)` ms */
let relogio = 0;
let nucleos = 8;
interface Config { width: number; bitrate: number; framerate: number; codec: string }
const configuracoes: Config[] = [];
/** o que este aparelho aceita e não consegue: "para" (engole o quadro e não devolve nada) ou "falha" */
let defeito: (c: Config) => "para" | "falha" | null = () => null;
class Codificador {
  static isConfigSupported = async () => ({ supported: true });
  state = "unconfigured"; fila = 0; primeiro = true;
  /** com a fila cheia, cada olhada é meio segundo de espera */
  get encodeQueueSize() { if (this.fila > 6) relogio += 500; return this.fila; }
  constructor(private o: { output: (c: unknown, m?: unknown) => void; error: (e: unknown) => void }) {}
  configure(c: Config) { this.state = "configured"; configuracoes.push(c); if (defeito(c) === "falha") this.o.error(new Error("codificador quebrou")); }
  addEventListener() { /* nada */ }
  encode(f: { timestamp: number }, o: { keyFrame?: boolean }) {
    if (defeito(configuracoes[configuracoes.length - 1])) { this.fila++; return; }
    this.o.output({ byteLength: 1, type: o?.keyFrame ? "key" : "delta", timestamp: f.timestamp, copyTo: () => undefined }, this.primeiro ? { decoderConfig: { description: new Uint8Array([1, 0x4d, 0, 0x28, 0xff, 0xe1, 0, 0]) } } : undefined);
    this.primeiro = false;
  }
  flush() { return Promise.resolve(); }
  close() { this.state = "closed"; }
}
class Quadro { constructor(_c: unknown, public o: { timestamp: number }) {} get timestamp() { return this.o.timestamp; } close() { /* nada */ } }

beforeEach(() => {
  relogio = 0; nucleos = 8; configuracoes.length = 0; defeito = () => null;
  Object.assign(globalThis, { VideoEncoder: Codificador, VideoFrame: Quadro });
  vi.spyOn(performance, "now").mockImplementation(() => relogio);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as never);
  Object.defineProperty(navigator, "hardwareConcurrency", { get: () => nucleos, configurable: true });
  limparCacheDeSuporte();
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const k of ["VideoEncoder", "VideoFrame"]) delete (globalThis as Record<string, unknown>)[k];
  for (const k of ["hardwareConcurrency", "userAgent"]) delete (navigator as unknown as Record<string, unknown>)[k];
  limparCacheDeSuporte();
});

const custando = (custo: (escala: number) => number) => ({ duracao: 5, desenhar: (_c: unknown, _t: number, escala: number) => { relogio += custo(escala); } });
const tamanhos = () => configuracoes.map((c) => `${c.width}@${c.framerate}`);

describe("os degraus", () => {
  it("cabe no teto: 1080p; não cabe: 720p; nem assim: 720p com 20 quadros", async () => {
    expect(await codificarRoteiro(custando(() => 10), undefined, 0, 1920, { tetoMs: 4000 })).toMatchObject({ largura: 1080, altura: 1920 });
    expect(tamanhos()).toEqual(["1080@30"]);
    configuracoes.length = 0;
    expect(await codificarRoteiro(custando((e) => (e === 1 ? 60 : 30)), undefined, 0, 1920, { tetoMs: 4000 })).toMatchObject({ largura: 720, altura: 1280 });
    expect(tamanhos()).toEqual(["1080@30", "720@30"]);
    configuracoes.length = 0;
    await codificarRoteiro(custando(() => 120), undefined, 0, 1920, { tetoMs: 4000 });
    expect(arquivo).toEqual({ largura: 720, fps: 20, quadros: 100 });
    expect(tamanhos()).toEqual(["1080@30", "720@30", "720@20"]);
  });

  it("sem teto, uma tentativa só, demore o que demorar (as conquistas)", async () => {
    expect(await codificarRoteiro(custando(() => 200))).toMatchObject({ largura: 1080 });
    expect(tamanhos()).toEqual(["1080@30"]);
  });

  it("iPhone diz ter 4 núcleos: com teto tenta 1080p assim mesmo; Android de 4 núcleos fica em 720p", async () => {
    nucleos = 4;
    Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)", configurable: true });
    expect(await codificarRoteiro(custando(() => 10), undefined, 0, 1920, { tetoMs: 4000 })).toMatchObject({ largura: 1080 });
    expect(await codificarRoteiro(custando(() => 10))).toMatchObject({ largura: 720 }); // sem teto, a regra de sempre
    Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 (Linux; Android 11)", configurable: true });
    expect(await codificarRoteiro(custando(() => 10), undefined, 0, 1920, { tetoMs: 4000 })).toMatchObject({ largura: 720 });
  });

  it("no iPhone o 1080p sai em Baseline (Main e High não devolvem quadro nenhum no Simulador); no Android, a ordem de sempre", async () => {
    Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)", configurable: true });
    await codificarRoteiro(custando(() => 10), undefined, 0, 1920, { tetoMs: 4000 });
    Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 (Linux; Android 11)", configurable: true });
    await codificarRoteiro(custando(() => 10), undefined, 0, 1920, { tetoMs: 4000 });
    expect(configuracoes.map((c) => c.codec)).toEqual(["avc1.42E028", "avc1.4D0028"]);
  });

  it("codificador que para ou quebra em 1080p: vai em 720p na hora, sem o gravador em tempo real; em 720p, não insiste", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    for (const jeito of ["para", "falha"] as const) {
      configuracoes.length = 0; relogio = 0;
      defeito = (c) => (c.width === 1080 ? jeito : null);
      expect(await codificarRoteiro(custando(() => 1), undefined, 0, 1920, { tetoMs: 4000 })).toMatchObject({ formato: "webcodecs", largura: 720 });
      expect(tamanhos()).toEqual(["1080@30", "720@30"]);
    }
    configuracoes.length = 0;
    defeito = () => "falha";
    expect(await codificarRoteiro(custando(() => 1), undefined, 0, 1920, { tetoMs: 4000 })).toBeNull(); // sem gravador no jsdom: vira imagem
    expect(tamanhos()).toEqual(["1080@30", "720@30"]);
    configuracoes.length = 0;
    expect(await codificarRoteiro(custando(() => 1))).toBeNull(); // as conquistas: uma tentativa, como sempre
    expect(tamanhos()).toEqual(["1080@30"]);
  });

  it("a pessoa saiu: devolve null e não tenta outro caminho", async () => {
    const parar = new AbortController();
    let n = 0;
    const r = await codificarRoteiro({ duracao: 5, desenhar: () => { if (++n === 7) parar.abort(); } }, undefined, 0, 1920, { tetoMs: 4000, sinal: parar.signal });
    expect(r).toBeNull();
    expect(n).toBeLessThan(12);
    expect(configuracoes).toHaveLength(1);
  });
});

describe("codificarComWebCodecs", () => {
  const o = { codec: "avc1.4D0028", largura: 16, altura: 16, fps: 30, duracao: 2, bitrate: 1, paradoMaxMs: 1000 };
  const c = () => document.createElement("canvas");

  it("a conta do tempo não olha o aquecimento (sai quase de graça) nem a 2ª metade (falta pouco: termina)", async () => {
    let n = 0;
    const devagarSo = (de: number, ate: number) => () => { n++; if (n > de && n <= ate) relogio += 100; };
    await expect(codificarComWebCodecs(c(), devagarSo(20, 80), { ...o, aquecer: 20, tetoMs: 3000 })).rejects.toBeInstanceOf(Devagar);
    n = 0; relogio = 0;
    await expect(codificarComWebCodecs(c(), devagarSo(40, 60), { ...o, tetoMs: 1500 })).resolves.toBeInstanceOf(Blob);
  });

  it("cancela e avisa que foi cancelado; a fatia decide de quanto em quanto tempo a tela respira", async () => {
    const parar = new AbortController();
    parar.abort();
    await expect(codificarComWebCodecs(c(), () => undefined, { ...o, sinal: parar.signal })).rejects.toBeInstanceOf(Cancelado);
    const respiros = (fatia: number) => {
      const p: number[] = [];
      return codificarComWebCodecs(c(), () => { relogio += 5; }, { ...o, fatiaMs: () => fatia, onProgresso: (f) => p.push(f) }).then(() => p.length);
    };
    expect(await respiros(8)).toBeGreaterThan((await respiros(40)) * 3);
  });
});
