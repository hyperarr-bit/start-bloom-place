/**
 * SALVAR E POSTAR A PRATELEIRA (22/12): as peças (postar-prateleira.ts), a entrega (entregar.ts) e a folha
 * (FolhaDePostar.tsx), com um motor de mentira que anota cada quadro que lhe pedem. O desenho de verdade é conferido no
 * navegador; aqui, o que não pode mudar sem querer: tamanhos, instantes, ordem, nomes de arquivo, eventos e botões.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";

const eventos: [string, Record<string, unknown>][] = [];
vi.mock("@/lib/analytics", () => ({ trackEvent: (n: string, d: Record<string, unknown>) => void eventos.push([n, d]) }));
const aviso = vi.fn();
vi.mock("sonner", () => ({ toast: { success: (t: string) => aviso(t), error: (t: string) => aviso(t), message: (t: string) => aviso(t) } }));
const nativo = { v: false };
vi.mock("@/lib/native-shell", () => ({ isNativeShell: () => nativo.v, isAndroid: () => nativo.v }));
const lib = vi.hoisted(() => ({ compartilharImagem: vi.fn(), compartilharVideo: vi.fn(), compartilharImagens: vi.fn(), guardarNoAparelho: vi.fn(), guardarAbreFolha: vi.fn(() => false) }));
vi.mock("@/lib/compartilhar", () => lib);
const letras = { ok: true };
vi.mock("@/components/compartilhar/prateleira/fontes", () => ({ garantirFontes: async () => letras.ok }));
const suporte = { v: { formato: "webcodecs" } as unknown };
vi.mock("@/components/conquistas/video/suporte", () => ({ suporteVideo: async () => suporte.v }));
type Roteiro = { duracao: number; desenhar: (ctx: unknown, t: number, escala: number) => void };
const codificarRoteiro = vi.fn<(r: Roteiro, p: ((f: number) => void) | undefined, t0: number, altura: number, q: { sinal?: AbortSignal; tetoMs?: number; bitrate: (a: number) => number }) => Promise<unknown>>();
vi.mock("@/components/conquistas/video/gerar-video", () => ({ codificarRoteiro: (...a: Parameters<typeof codificarRoteiro>) => codificarRoteiro(...a) }));

import FolhaDePostar, { salvarAgora } from "@/components/compartilhar/prateleira/FolhaDePostar";
import type { MotorDaPrateleira, Quadro, ResultadoDaFolha } from "@/components/compartilhar/prateleira/contrato";
import { entregar, fazer, nomesDosArquivos, toqueVenceu, type Pedido } from "@/components/compartilhar/prateleira/entregar";
import {
  desenharParada, duracaoDaTela, estadoDaPeca, FILME_MAX_MS, FILME_MIN_MS, gerarCarrossel, gerarImagem, gerarVideo, medidaDaPeca, montarFilme, relogioDoTrecho, roteiroDoVideo, telasDoCarrossel, telasDoFilme, temNomeOuTitulo, type Peca,
} from "@/components/compartilhar/prateleira/postar-prateleira";
import type { DadosDaPrateleira, EstadoDaPrateleira } from "@/components/compartilhar/prateleira/tipos";

/* ------------------------------------------------------------------ o motor e o canvas de mentira */

const NOME = "Zé <b>&amp; Cia</b> 🦊", HABITO = "Tomar o remédio <script>", LIVRO = "O livro da Ana & \"eu\"";
const DUROU: Record<string, number> = { abertura: 2600, campea: 5000, habito: 5000, leitura: 4000, resumo: 5000, meu2027: 3000 };
const quadros: Quadro[] = [];
const dadosDe = (mes: object = {}) => ({ nome: NOME, ano: null, mes: { ano: 2026, mesIdx: 2, mes: "março", leitura: null, ...mes } }) as unknown as DadosDaPrateleira;
const DADOS = dadosDe({ leitura: { livros: [{ titulo: LIVRO, dia: 3 }] } });
const motorDe = (extra: Partial<MotorDaPrateleira> = {}, telas = Object.keys(DUROU)): MotorDaPrateleira => ({
  contrato: 1, versao: 1,
  roteiro: () => telas.map((id) => ({ id, duracaoMs: DUROU[id], fundo: "#fff", tom: "claro" as const, area: null, postavel: id !== "abertura", temValores: id === "resumo" })),
  textos: (_d, tela, e) => ({ frase: tela === "habito" && !e.esconderNome ? `12 dias de ${HABITO}` : `${tela} ${(e.frase?.[tela] ?? 0) + 1}`, linha: tela === "resumo" && e.valores ? "Entrou R$ 10" : null, opcoes: tela === "meu2027" ? 1 : 3 }),
  preparar: vi.fn(async () => undefined),
  desenhar: (_ctx, _d, q) => {
    quadros.push(q);
    const quedas = q.tela === "meu2027" ? Object.values(q.estado.escolhidoEm ?? {}) : [];
    return { emRepouso: q.ms > Math.max(DUROU[q.tela] - 400, ...quedas.map((v) => v + 1400)) };
  },
  assentou: (_d, tela) => (DUROU[tela] - 1500) / 1000,
  filme: () => ["abertura", "campea", "habito", "resumo"],
  ...extra,
});
const peca = (tela: string, extra: Partial<Peca> = {}): Peca => ({ motor: motorDe(), dados: DADOS, tela, estado: {}, formato: "story", ...extra });
const pedido = (p: Peca, midia: Pedido["midia"] = "imagem", telas = [p.tela]): Pedido => ({ ...p, midia, telas });

const canvas: { largura: number; altura: number }[] = [];
let png: (n: number) => Blob | null = () => new Blob(["png"], { type: "image/png" });
const ctxFalso = () => ({ setTransform: vi.fn(), fillRect: vi.fn(), drawImage: vi.fn() }) as unknown as CanvasRenderingContext2D;
const VIDEO = { blob: new Blob(["mp4"], { type: "video/mp4" }), formato: "webcodecs", largura: 1080, altura: 1920, ms: 700, duracao: 5 };

beforeEach(() => {
  eventos.length = quadros.length = canvas.length = 0;
  nativo.v = false; letras.ok = true; suporte.v = { formato: "webcodecs" };
  png = () => new Blob(["png"], { type: "image/png" });
  vi.clearAllMocks();
  codificarRoteiro.mockReset().mockResolvedValue(VIDEO);
  lib.guardarAbreFolha.mockReturnValue(false);
  lib.guardarNoAparelho.mockReset().mockResolvedValue("downloaded");
  for (const f of [lib.compartilharImagem, lib.compartilharVideo, lib.compartilharImagens]) f.mockReset().mockResolvedValue("shared");
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => ctxFalso()) as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (this: HTMLCanvasElement, cb: BlobCallback) {
    canvas.push({ largura: this.width, altura: this.height });
    cb(png(canvas.length));
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

/* ------------------------------------------------------------------ as peças */

describe("a imagem", () => {
  it("sai em 1080×1920 (Stories), 1080×1350 (feed) e na proporção da tela do aparelho (papel de parede)", async () => {
    vi.spyOn(window, "screen", "get").mockReturnValue({ width: 360, height: 800 } as Screen);
    for (const formato of ["story", "feed", "papel"] as const) await gerarImagem(peca("campea", { formato }));
    expect(canvas).toEqual([{ largura: 1080, altura: 1920 }, { largura: 1080, altura: 1350 }, { largura: 1290, altura: 2868 }]);
  });

  it("no PC e no tablet o papel de parede sai na proporção de um celular", () => {
    vi.spyOn(window, "screen", "get").mockReturnValue({ width: 1440, height: 900 } as Screen);
    expect(medidaDaPeca("papel")).toMatchObject({ largura: 430, altura: 932 });
  });

  it("é o quadro em repouso, com a faixa do Instagram livre, e nunca leva o endereço do site", async () => {
    await gerarImagem(peca("campea"));
    const ultimo = quadros[quadros.length - 1];
    expect(ultimo).toMatchObject({ tela: "campea", formato: "story", largura: 360, altura: 640, topoSeguro: 84, baseSegura: 90 });
    expect(ultimo.ms).toBeGreaterThanOrEqual(5000);
    expect(quadros.every((q) => !("endereco" in q))).toBe(true);
  });

  it("sem as letras do desenho não gera nada: não sai com a fonte do sistema", async () => {
    letras.ok = false;
    expect(await gerarImagem(peca("campea"))).toBeNull();
    expect(await gerarVideo(peca("campea"))).toBeNull();
    expect(canvas).toHaveLength(0);
    expect(codificarRoteiro).not.toHaveBeenCalled();
  });

  it("sem memória pro tamanho cheio, tenta menor", async () => {
    png = (n) => (n === 1 ? null : new Blob(["png"]));
    expect(await gerarImagem(peca("campea"))).toBeInstanceOf(Blob);
    expect(canvas.map((c) => c.largura)).toEqual([1080, 720]);
  });

  it("carrossel: uma por tela, na ordem; se uma falhar ou a pessoa sair, nenhuma", async () => {
    const p = peca("resumo", { formato: "feed" });
    expect(await gerarCarrossel(p, ["campea", "habito", "resumo"])).toHaveLength(3);
    expect([...new Set(quadros.map((q) => q.tela))]).toEqual(["campea", "habito", "resumo"]);
    png = (n) => (n > 4 ? null : new Blob(["png"]));
    expect(await gerarCarrossel(p, ["campea", "habito", "resumo"])).toBeNull();
    const saiu = new AbortController();
    png = () => { saiu.abort(); return new Blob(["png"]); };
    expect(await gerarCarrossel(p, ["campea", "habito"], { sinal: saiu.signal })).toBeNull();
  });
});

describe("meu 2027", () => {
  const estado: EstadoDaPrateleira = { escolhas: ["viagem", "dinheiro", "gato"], escolhidoEm: { viagem: 41_000, dinheiro: 52_000, gato: -1_000_000 } };

  it("na imagem tudo já está na prateleira; no vídeo cai um de cada vez, na ordem do toque", () => {
    expect(Object.values(estadoDaPeca(estado, false).escolhidoEm!).every((v) => v < 0)).toBe(true);
    const cai = estadoDaPeca(estado, true).escolhidoEm!;
    expect(cai.viagem).toBeGreaterThan(0);
    expect(cai.dinheiro).toBeGreaterThan(cai.viagem);
    expect(cai.gato).toBeGreaterThan(cai.dinheiro);
    expect(estadoDaPeca({}, true)).toEqual({});
  });

  it("o vídeo dura até a última cair e dar pra ler, e chega ao fim com tudo desenhado", () => {
    const p = peca("meu2027", { estado }), ultima = Math.max(...Object.values(estadoDaPeca(estado, true).escolhidoEm!));
    expect(duracaoDaTela(p)).toBeGreaterThan(ultima + 2000);
    const r = roteiroDoVideo(p), ctx = ctxFalso();
    for (let t = 0; t < r.duracao; t += 1 / 30) r.desenhar(ctx, t, 1);
    expect(Math.max(...quadros.map((q) => q.ms))).toBeGreaterThan(ultima + 1300);
  });
});

describe("o filme do mês", () => {
  it("usa as telas que o motor diz, só as que existem neste mês; sem isso, até 4 telas e o resumo", () => {
    expect(telasDoFilme(peca("resumo", { motor: motorDe({}, ["abertura", "campea", "resumo"]) }))).toEqual(["abertura", "campea", "resumo"]);
    expect(telasDoFilme(peca("resumo", { motor: motorDe({ filme: undefined }) }))).toEqual(["campea", "habito", "leitura", "resumo"]);
    expect(telasDoFilme(peca("resumo", { motor: motorDe({ filme: () => { throw new Error("x"); } }) }))).toContain("resumo");
  });

  it("dura de 10 a 14 segundos com 2, 3, 4 ou 5 telas, sem buraco entre elas", () => {
    for (const telas of [["abertura", "resumo"], ["abertura", "campea", "resumo"], ["abertura", "campea", "habito", "resumo"], ["abertura", "campea", "habito", "leitura", "resumo"]]) {
      const { trechos, total } = montarFilme(peca("resumo"), telas);
      expect(total).toBeGreaterThanOrEqual(FILME_MIN_MS - 1);
      expect(total).toBeLessThanOrEqual(FILME_MAX_MS + 1);
      trechos.forEach((t, i) => expect(t.ini).toBeCloseTo(i ? trechos[i - 1].ini + trechos[i - 1].dura : 0, 3));
    }
  });

  it("o relógio de cada tela só anda pra frente e chega até tudo ter caído", () => {
    const { trechos } = montarFilme(peca("resumo"), ["abertura", "campea", "habito", "resumo"]);
    for (const t of trechos) {
      const passos = Array.from({ length: 60 }, (_, i) => relogioDoTrecho(t, (i * t.dura) / 59));
      passos.forEach((ms, i) => expect(ms).toBeGreaterThanOrEqual(i ? passos[i - 1] : 0));
      expect(passos[59]).toBe(t.ate);
    }
  });

  it("a passagem leva a tela de onde veio; quadro igual ou parado não é pintado de novo, e canvas novo começa do zero", () => {
    const r = roteiroDoVideo(peca("resumo"), ["abertura", "campea", "resumo"]), ctx = ctxFalso(), n = Math.round(r.duracao * 30);
    for (let i = 0; i < n; i++) r.desenhar(ctx, i / 30, 1);
    const daCampea = quadros.filter((q) => q.tela === "campea");
    expect(daCampea[0].anterior?.tela).toBe("abertura");
    expect(daCampea[daCampea.length - 1].anterior).toBeUndefined();
    expect(quadros.length).toBeLessThan(n);
    const antes = quadros.length;
    r.desenhar(ctx, (n - 1) / 30, 1);
    expect(quadros.length).toBe(antes);
    r.desenhar(ctxFalso(), (n - 1) / 30, 2 / 3);
    expect(quadros.length).toBe(antes + 1);
  });

  it("a prévia em laço: quando o relógio volta, a tela que já tinha parado é desenhada de novo", () => {
    const r = roteiroDoVideo(peca("campea")), ctx = ctxFalso(), volta = () => { const de = quadros.length; for (let t = 0; t < r.duracao; t += 0.1) r.desenhar(ctx, t, 0.5); return quadros.length - de; };
    const primeira = volta();
    expect(primeira).toBeGreaterThan(20);
    expect(volta()).toBe(primeira);
  });

  it("um vídeo de 1 tela tem teto de 4 s e 8 Mb/s; o filme, 8 s e 6 Mb/s; em 720p, menos", async () => {
    await gerarVideo(peca("campea"));
    await gerarVideo(peca("resumo"), ["abertura", "campea", "resumo"]);
    const [um, filme] = codificarRoteiro.mock.calls.map((c) => c[4]);
    expect([um.tetoMs, um.bitrate(1920)]).toEqual([4000, 8_000_000]);
    expect([filme.tetoMs, filme.bitrate(1920)]).toEqual([8000, 6_000_000]);
    expect(filme.bitrate(1280)).toBeLessThan(4_000_000);
  });

  it("a barra de progresso nunca anda pra trás, mesmo refazendo menor", async () => {
    codificarRoteiro.mockImplementation(async (_r, p) => { for (const f of [0.3, 0.6, 0.8, 0.3, 0.5, 1]) p?.(f); return VIDEO; });
    const visto: number[] = [];
    await gerarVideo(peca("campea"), ["campea"], { onProgresso: (f) => visto.push(f) });
    visto.forEach((f, i) => expect(f).toBeGreaterThanOrEqual(i ? visto[i - 1] : 0));
    expect(visto[visto.length - 1]).toBe(1);
  });
});

describe("o que entra em cada peça", () => {
  it("carrossel: só tela que dá pra postar, no máximo 10; a de 2027, só se ela escolheu", () => {
    expect(telasDoCarrossel(peca("resumo"))).toEqual(["campea", "habito", "leitura", "resumo"]);
    expect(telasDoCarrossel(peca("resumo", { estado: { escolhas: ["gato"] } }))).toContain("meu2027");
    const muitas = Array.from({ length: 14 }, (_, i) => `t${i}`);
    expect(telasDoCarrossel(peca("resumo", { motor: motorDe({}, muitas) }))).toHaveLength(10);
  });

  it("há nome ou título a esconder: quando a frase muda, e na capa dos livros", () => {
    expect(temNomeOuTitulo(peca("campea"), ["campea"])).toBe(false);
    expect(temNomeOuTitulo(peca("habito"), ["habito"])).toBe(true);
    expect(temNomeOuTitulo(peca("habito", { formato: "papel" }), ["habito"])).toBe(false); // papel de parede não tem frase
    expect(temNomeOuTitulo(peca("leitura", { formato: "papel" }), ["leitura"])).toBe(true);
    expect(temNomeOuTitulo(peca("leitura", { dados: dadosDe({ leitura: { livros: [] } }) }), ["leitura"])).toBe(false);
    expect(temNomeOuTitulo(peca("resumo"), ["campea", "habito"])).toBe(true);
  });
});

/* ------------------------------------------------------------------ a entrega */

describe("a entrega", () => {
  it("o nome do arquivo tem o mês e a tela, sem acento e sem nada do que ela escreveu", () => {
    expect(nomesDosArquivos(pedido(peca("habito")), 1)).toEqual(["meu-marco-habito.png"]);
    expect(nomesDosArquivos(pedido(peca("habito"), "video"), 1)).toEqual(["meu-marco-habito.mp4"]);
    expect(nomesDosArquivos(pedido(peca("campea", { formato: "papel" })), 1)).toEqual(["meu-marco-destaque-papel-de-parede.png"]);
    expect(nomesDosArquivos(pedido(peca("resumo")), 1)).toEqual(["meu-marco.png"]);
    expect(nomesDosArquivos(pedido(peca("resumo", { formato: "feed" })), 1)).toEqual(["meu-marco-feed.png"]);
    expect(nomesDosArquivos(pedido(peca("resumo"), "filme"), 1)).toEqual(["meu-marco-filme.mp4"]);
    expect(nomesDosArquivos(pedido(peca("resumo", { formato: "feed" }), "carrossel"), 2)).toEqual(["meu-marco-1.png", "meu-marco-2.png"]);
    expect(nomesDosArquivos(pedido(peca("meu2027"), "video"), 1)).toEqual([`meu-${DADOS.mes.ano + 1}.mp4`]);
  });

  it("Salvar guarda no aparelho; Postar abre a folha do sistema, com 1 ou várias", async () => {
    const dizer = vi.fn(), p = pedido(peca("campea"));
    await entregar("salvar", p, await fazer(p), 0, dizer);
    expect(lib.guardarNoAparelho).toHaveBeenCalledWith([expect.any(Blob)], ["meu-marco-destaque.png"], "Meu março no CORE", "card-prateleira-campea");
    expect(dizer).toHaveBeenCalledWith("Imagem salva nos seus downloads.");
    await entregar("postar", p, await fazer(p), 0, dizer);
    expect(lib.compartilharImagem).toHaveBeenCalledTimes(1);
    const c = pedido(peca("resumo", { formato: "feed" }), "carrossel", ["campea", "habito"]);
    expect(await entregar("postar", c, await fazer(c), 0, dizer)).toEqual({ acao: "postar", midia: "carrossel", resultado: "shared" });
    expect(lib.compartilharImagens.mock.calls[0][1]).toHaveLength(2);
    expect(dizer).toHaveBeenCalledTimes(1); // a folha do sistema fala por si
  });

  it("o vídeo que não saiu vira a imagem da tela, avisa, e o evento conta a queda", async () => {
    codificarRoteiro.mockResolvedValue(null);
    const dizer = vi.fn(), p = pedido(peca("resumo"), "filme", ["abertura", "resumo"]);
    expect(await entregar("postar", p, await fazer(p), 0, dizer)).toEqual({ acao: "postar", midia: "imagem", resultado: "shared" });
    expect(lib.compartilharVideo).not.toHaveBeenCalled();
    expect(lib.compartilharImagem.mock.calls[0][1]).toBe("meu-marco.png");
    expect(dizer.mock.calls[0][0]).toMatch(/Vai a imagem/);
    expect(eventos).toEqual([["card_video", expect.objectContaining({ tipo: "prateleira-filme", ok: false, fallback: "imagem", versao: "prateleira" })]]);
  });

  it("o vídeo que saiu conta tempo, tamanho e resultado", async () => {
    const p = pedido(peca("campea"), "video");
    await entregar("postar", p, await fazer(p), 0, vi.fn());
    expect(eventos).toEqual([["card_video", expect.objectContaining({ tipo: "prateleira-campea", ok: true, geracao_ms: 700, formato_video: "webcodecs", resolucao: "1080x1920", resultado: "shared", versao: "prateleira" })]]);
  });

  it("na web, a peça que demorou pede outro toque; no app e pra baixar, não", () => {
    const comShare = (v: unknown) => Object.defineProperty(navigator, "canShare", { value: v, configurable: true });
    comShare(() => true);
    expect(toqueVenceu("postar", performance.now() - 5000)).toBe(true);
    expect(toqueVenceu("postar", performance.now())).toBe(false);
    expect(toqueVenceu("salvar", performance.now() - 5000)).toBe(false); // baixa
    lib.guardarAbreFolha.mockReturnValue(true); // iPhone: salvar também é a folha do sistema
    expect(toqueVenceu("salvar", performance.now() - 5000)).toBe(true);
    nativo.v = true;
    expect(toqueVenceu("postar", performance.now() - 5000)).toBe(false);
    nativo.v = false;
    comShare(undefined);
    expect(toqueVenceu("postar", performance.now() - 5000)).toBe(false);
  });

  it("salvarAgora: num toque, sem folha; quem mostra o erro é a tela", async () => {
    const p = { motor: motorDe(), dados: DADOS, tela: "meu2027", estado: { escolhas: ["gato"] }, formato: "papel" as const };
    expect(await salvarAgora(p)).toEqual({ acao: "salvar", midia: "imagem", resultado: "downloaded" });
    expect(lib.guardarNoAparelho.mock.calls[0].slice(1, 3)).toEqual([[`meu-${DADOS.mes.ano + 1}-papel-de-parede.png`], `Meu ${DADOS.mes.ano + 1} no CORE`]);
    expect(eventos[0]).toEqual(["card_share", { tipo: "prateleira-meu2027", formato: "papel", midia: "imagem", acao: "salvar", origem: "meu2027", valores: false, versao: "prateleira" }]);
    expect(aviso).toHaveBeenCalledWith("Imagem salva nos seus downloads.");
    aviso.mockClear();
    letras.ok = false;
    expect((await salvarAgora(p)).resultado).toBe("failed");
    expect(aviso).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------------ a folha */

const resultados: ResultadoDaFolha[] = [];
const fechou = vi.fn();
function Aberta({ tela = "campea", reduzir = true, motor, alturaTela = 844 }: { tela?: string; reduzir?: boolean; motor: MotorDaPrateleira; alturaTela?: number }) {
  const [estado, setEstado] = useState<EstadoDaPrateleira>({});
  return <FolhaDePostar motor={motor} dados={DADOS} tela={tela} estado={estado} onEstado={(p) => setEstado((e) => ({ ...e, ...p }))} origem="tela" largura={390} alturaTela={alturaTela} baseSegura={0} reduzir={reduzir} onFechar={fechou} onResultado={(r) => resultados.push(r)} />;
}
const abrir = async (p: Partial<Parameters<typeof Aberta>[0]> = {}) => {
  resultados.length = 0; fechou.mockClear();
  const r = render(<Aberta motor={motorDe()} {...p} />);
  await act(async () => { await Promise.resolve(); });
  return r;
};
const el = (id: string) => screen.getByTestId(`retro-folha-${id}`);
const nao = (id: string) => screen.queryByTestId(`retro-folha-${id}`);
const tocar = async (id: string) => { await act(async () => { fireEvent.click(el(id)); }); };

describe("a folha", () => {
  it("abre em Stories, imagem, com Salvar e Postar do mesmo tamanho", async () => {
    await abrir();
    expect(["story", "papel", "feed"].map((f) => el(f).getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
    expect([el("imagem"), el("video")].map((b) => b.getAttribute("aria-checked"))).toEqual(["true", "false"]);
    expect(el("salvar").style.height).toBe(el("postar").style.height);
    expect(el("salvar").parentElement).toBe(el("postar").parentElement);
    expect(el("salvar").parentElement!.className).toMatch(/grid-cols-2/);
  });

  it("filme e carrossel só no resumo; a de 2027 abre em vídeo, menos pra quem pediu menos movimento", async () => {
    await abrir();
    expect(nao("filme")).toBeNull();
    await tocar("feed");
    expect(nao("carrossel")).toBeNull();
    cleanup();
    await abrir({ tela: "resumo" });
    expect(el("filme")).toBeTruthy();
    await tocar("feed");
    expect(el("carrossel").textContent).toContain("4");
    cleanup();
    await abrir({ tela: "meu2027", reduzir: false });
    expect(el("video").getAttribute("aria-checked")).toBe("true");
    cleanup();
    await abrir({ tela: "meu2027", reduzir: true });
    expect(el("imagem").getAttribute("aria-checked")).toBe("true");
  });

  it("os interruptores só aparecem quando mudam alguma coisa, e os valores começam desligados", async () => {
    await abrir();
    expect([nao("valores"), nao("nomes")]).toEqual([null, null]);
    cleanup();
    await abrir({ tela: "habito" });
    expect(nao("valores")).toBeNull();
    await tocar("nomes");
    expect(el("previa").getAttribute("aria-label")).not.toContain(HABITO);
    cleanup();
    await abrir({ tela: "resumo" });
    expect(el("valores").getAttribute("data-state")).toBe("unchecked");
    expect(el("previa").getAttribute("aria-label")).not.toContain("R$");
    await tocar("valores");
    expect(el("previa").getAttribute("aria-label")).toContain("R$");
    await tocar("papel"); // sem frase nenhuma: nada disso serve
    expect([nao("valores"), nao("frase")]).toEqual([null, null]);
    expect(el("relogio")).toBeTruthy();
  });

  it("Outra frase gira as opções da tela e volta pra primeira", async () => {
    await abrir();
    const frase = () => el("previa").getAttribute("aria-label");
    const vistas = [frase()];
    for (let i = 0; i < 3; i++) { await tocar("frase"); vistas.push(frase()); }
    expect(new Set(vistas.slice(0, 3)).size).toBe(3);
    expect(vistas[3]).toBe(vistas[0]);
    cleanup();
    await abrir({ tela: "meu2027" });
    expect(nao("frase")).toBeNull(); // só tem uma
  });

  it("a imagem é feita antes do toque; Salvar só entrega, conta 1 vez e não manda wrapped_share", async () => {
    await abrir();
    await waitFor(() => expect(canvas).toHaveLength(1), { timeout: 2000 });
    await tocar("salvar");
    await waitFor(() => expect(resultados).toEqual([{ acao: "salvar", midia: "imagem", resultado: "downloaded" }]));
    expect(canvas).toHaveLength(1);
    expect(el("salvar").textContent).toContain("Salvo");
    expect(el("recado").textContent).toBe("Imagem salva nos seus downloads.");
    expect(eventos).toEqual([["card_share", { tipo: "prateleira-campea", formato: "stories", midia: "imagem", acao: "salvar", origem: "tela", valores: false, versao: "prateleira" }]]);
  });

  it("com a peça pronta e a folha do sistema aberta: diz Salvando ou Postando, não Preparando", async () => {
    await abrir();
    await act(async () => { await new Promise((ok) => setTimeout(ok, 450)); }); // a imagem já saiu
    let fechar: (r: "shared") => void = () => undefined;
    for (const [id, f, diz] of [["postar", lib.compartilharImagem, "Postando…"], ["salvar", lib.guardarNoAparelho, "Salvando…"]] as const) {
      f.mockReturnValue(new Promise((ok) => { fechar = ok; }) as never);
      await tocar(id);
      expect(el(id).textContent).toBe(diz);
      await act(async () => { fechar("shared"); });
      expect(el(id).textContent).toBe(id === "salvar" ? "Salvo" : "Pronto");
    }
  });

  it("nenhum evento leva texto da pessoa", async () => {
    await abrir({ tela: "habito" });
    await tocar("postar");
    await tocar("video");
    await tocar("postar");
    await waitFor(() => expect(resultados).toHaveLength(2));
    const tudo = JSON.stringify(eventos) + JSON.stringify([lib.compartilharImagem.mock.calls, lib.compartilharVideo.mock.calls]);
    for (const x of [NOME, HABITO, LIVRO, "remédio", "Zé"]) expect(tudo).not.toContain(x);
  });

  it("enquanto o vídeo sai: diz quanto falta e trava os dois botões; trocar de escolha cancela o que não serve mais", async () => {
    let soltar: (v: unknown) => void = () => undefined;
    const sinais: AbortSignal[] = [];
    codificarRoteiro.mockImplementation((_r, p, _t, _a, q) => { sinais.push(q.sinal!); p?.(0.65); return new Promise((ok) => { soltar = ok; }); });
    await abrir();
    await tocar("video");
    await tocar("salvar");
    await waitFor(() => expect(el("salvar").textContent).toBe("Preparando 50%"));
    expect([el("salvar"), el("postar")].every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    await act(async () => { soltar(VIDEO); });
    await waitFor(() => expect(resultados).toEqual([{ acao: "salvar", midia: "video", resultado: "downloaded" }]));
    await tocar("frase"); // outra peça: começa outro vídeo
    await waitFor(() => expect(sinais).toHaveLength(2), { timeout: 2000 });
    await tocar("imagem");
    await waitFor(() => expect(sinais[1].aborted).toBe(true), { timeout: 2000 });
  });

  it("aparelho que não faz vídeo: não oferece; e se falhar na hora, vai a imagem e a opção some", async () => {
    suporte.v = null;
    await abrir({ tela: "meu2027", reduzir: false });
    await waitFor(() => expect(nao("video")).toBeNull());
    cleanup();
    suporte.v = { formato: "webcodecs" };
    codificarRoteiro.mockResolvedValue(null);
    await abrir();
    await tocar("video");
    await tocar("postar");
    await waitFor(() => expect(resultados).toEqual([{ acao: "postar", midia: "imagem", resultado: "shared" }]));
    expect(nao("video")).toBeNull();
  });

  it("na web, se o toque venceu, a peça fica pronta e o segundo toque entrega (e conta uma vez só)", async () => {
    Object.defineProperty(navigator, "canShare", { value: () => true, configurable: true });
    const ativo = { v: false };
    Object.defineProperty(navigator, "userActivation", { get: () => ({ isActive: ativo.v }), configurable: true });
    try {
      await abrir();
      await tocar("postar");
      await waitFor(() => expect(el("recado").textContent).toBe("Pronto. Toque de novo em Postar."));
      expect(lib.compartilharImagem).not.toHaveBeenCalled();
      ativo.v = true;
      await tocar("postar");
      await waitFor(() => expect(resultados).toEqual([{ acao: "postar", midia: "imagem", resultado: "shared" }]));
      expect(eventos.filter(([n]) => n === "card_share")).toHaveLength(1);
    } finally {
      delete (navigator as { canShare?: unknown }).canShare;
      delete (navigator as { userActivation?: unknown }).userActivation;
    }
  });

  it("falhou: diz ali mesmo, e deixa tentar de novo", async () => {
    lib.guardarNoAparelho.mockResolvedValueOnce("failed");
    await abrir();
    await tocar("salvar");
    await waitFor(() => expect(el("recado").textContent).toMatch(/Tenta de novo/));
    expect((el("salvar") as HTMLButtonElement).disabled).toBe(false);
    await tocar("salvar");
    await waitFor(() => expect(resultados.map((r) => r.resultado)).toEqual(["failed", "downloaded"]));
  });

  it("X, fundo, Esc e o voltar do aparelho fecham só a folha", async () => {
    await new Promise((ok) => setTimeout(ok, 50)); // os voltar dos testes de antes
    history.pushState({ aRetro: true }, "");
    for (const fechar of [() => fireEvent.click(el("fechar")), () => fireEvent.click(el("fundo")), () => fireEvent.keyDown(window, { key: "Escape" }), () => history.back()]) {
      const { unmount } = await abrir();
      expect(history.state).toEqual({ coreSheet: "retro-folha" });
      await act(async () => { fechar(); });
      await waitFor(() => expect(fechou).toHaveBeenCalledTimes(1));
      unmount();
      await waitFor(() => expect(history.state).toEqual({ aRetro: true })); // continua na retrospectiva
    }
  });

  it("fechar no meio cancela o que estava sendo feito", async () => {
    let sinal: AbortSignal | undefined;
    codificarRoteiro.mockImplementation((_r, _p, _t, _a, q) => { sinal = q.sinal; return new Promise(() => undefined); });
    const { unmount } = await abrir();
    await tocar("video");
    await waitFor(() => expect(sinal).toBeTruthy(), { timeout: 2000 });
    unmount();
    expect(sinal!.aborted).toBe(true);
  });

  it("a prévia do vídeo toca; com movimento reduzido fica parada no fim", async () => {
    await abrir({ reduzir: false });
    await tocar("video");
    quadros.length = 0;
    await waitFor(() => expect(new Set(quadros.map((q) => q.ms)).size).toBeGreaterThan(3), { timeout: 3000 });
    cleanup();
    await abrir({ reduzir: true });
    await tocar("video");
    await act(async () => { await new Promise((ok) => setTimeout(ok, 80)); });
    quadros.length = 0;
    await act(async () => { await new Promise((ok) => setTimeout(ok, 120)); });
    expect(quadros).toHaveLength(0);
  });
});

it("desenharParada espera o repouso, mas não pra sempre", () => {
  const nunca = motorDe({ desenhar: (_c, _d, q) => { quadros.push(q); return { emRepouso: false }; } });
  desenharParada(ctxFalso(), peca("campea", { motor: nunca }));
  expect(quadros.length).toBeLessThanOrEqual(24);
});
