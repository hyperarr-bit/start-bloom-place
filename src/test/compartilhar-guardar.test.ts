/**
 * GUARDAR NO APARELHO (22/12): Android do app vai direto pra galeria; iPhone (app e Safari) abre a folha do sistema, que
 * tem o "Salvar Imagem"; navegador no Android e no PC baixa. E arquivo grande passa pela ponte nativa em pedaços.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const app = { v: "web" as "web" | "ios" | "android" };
vi.mock("@/lib/native-shell", () => ({ isNativeShell: () => app.v !== "web", isAndroid: () => app.v === "android" }));
const eventos: [string, Record<string, unknown>][] = [];
vi.mock("@/lib/analytics", () => ({ trackEvent: (n: string, d: Record<string, unknown>) => void eventos.push([n, d]) }));
const disco = vi.hoisted(() => ({ gravado: [] as { path: string; directory: string; recursive?: boolean; data: string; pedaco?: boolean }[], recusa: false }));
vi.mock("@capacitor/filesystem", () => ({
  Directory: { Cache: "CACHE", ExternalStorage: "EXTERNAL_STORAGE" },
  Filesystem: {
    writeFile: async (o: (typeof disco.gravado)[number]) => { if (disco.recusa && o.directory === "EXTERNAL_STORAGE") throw new Error("sem permissão"); disco.gravado.push(o); return { uri: `file:///${o.path}` }; },
    appendFile: async (o: (typeof disco.gravado)[number]) => void disco.gravado.push({ ...o, pedaco: true }),
  },
}));
const dividido: { files: string[] }[] = [];
vi.mock("@capacitor/share", () => ({ Share: { share: async (o: { files: string[] }) => void dividido.push(o) } }));

import { compartilharVideo, guardarAbreFolha, guardarNoAparelho } from "@/lib/compartilhar";

const png = () => new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" });
const mp4 = (bytes = 4) => new Blob([Uint8Array.from({ length: bytes }, (_, i) => i % 251)], { type: "video/mp4" });
const navegador = (o: Record<string, unknown>) => Object.entries(o).forEach(([k, value]) => Object.defineProperty(navigator, k, { value, configurable: true }));
const baixados: string[] = [];

beforeEach(() => {
  app.v = "web"; disco.recusa = false;
  eventos.length = disco.gravado.length = dividido.length = baixados.length = 0;
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { baixados.push(this.download); });
});
afterEach(() => { vi.restoreAllMocks(); for (const k of ["userAgent", "canShare", "share"]) delete (navigator as unknown as Record<string, unknown>)[k]; });

describe("guardar no aparelho", () => {
  it("Android do app: direto na galeria, sem folha, e guardar de novo não apaga o anterior", async () => {
    app.v = "android";
    expect(guardarAbreFolha()).toBe(false);
    expect(await guardarNoAparelho([png()], ["core-marco-campea-story.png"], "t", "o")).toBe("downloaded");
    expect(await guardarNoAparelho([mp4()], ["core-marco-filme-story.mp4"], "t", "o")).toBe("downloaded");
    expect(disco.gravado[0]).toMatchObject({ path: expect.stringMatching(/^Pictures\/CORE\/core-marco-campea-story-\w+\.png$/), directory: "EXTERNAL_STORAGE", recursive: true });
    expect(disco.gravado[1].path).toMatch(/^Movies\/CORE\/core-marco-filme-story-\w+\.mp4$/);
    expect(dividido).toHaveLength(0);
    expect(eventos).toEqual([["compartilhar_resultado", { origem: "o", resultado: "downloaded", via: "galeria" }], ["compartilhar_resultado", { origem: "o", resultado: "downloaded", via: "galeria", tipo: "video" }]]);
  });

  it("Android antigo, sem acesso à galeria: a folha do sistema", async () => {
    app.v = "android"; disco.recusa = true;
    expect(await guardarNoAparelho([png(), png()], ["a-1.png", "a-2.png"], "t", "o")).toBe("shared");
    expect(dividido[0].files).toHaveLength(2);
    expect(disco.gravado.every((g) => g.directory === "CACHE")).toBe(true);
  });

  it("iPhone do app: a folha do sistema (é dela o 'Salvar Imagem')", async () => {
    app.v = "ios";
    expect(guardarAbreFolha()).toBe(true);
    expect(await guardarNoAparelho([png()], ["a.png"], "t", "o")).toBe("shared");
    expect(dividido[0].files).toEqual(["file:///a.png"]);
  });

  it("Safari do iPhone: Web Share; Chrome do Android e PC: baixa, mesmo tendo Web Share", async () => {
    const share = vi.fn(async () => undefined);
    navegador({ canShare: () => true, share, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) Safari" });
    expect(guardarAbreFolha()).toBe(true);
    expect(await guardarNoAparelho([png()], ["a.png"], "t", "o")).toBe("shared");
    expect(baixados).toEqual([]);
    navegador({ userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/140 Mobile" });
    expect(guardarAbreFolha()).toBe(false);
    expect(await guardarNoAparelho([png(), png()], ["a.png", "b.png"], "t", "o")).toBe("downloaded");
    expect(baixados).toEqual(["a.png", "b.png"]);
    expect(share).toHaveBeenCalledTimes(1);
  });

  it("vídeo grande vai em pedaços que, juntos, são o arquivo inteiro; o pequeno, de uma vez", async () => {
    app.v = "ios";
    const grande = mp4(7 * 1024 * 1024 + 5);
    await compartilharVideo(grande, "filme.mp4", "t", "o");
    expect(disco.gravado.map((g) => !!g.pedaco)).toEqual([false, true, true]);
    expect(disco.gravado.every((g) => g.path === "filme.mp4" && g.directory === "CACHE")).toBe(true);
    const junto = Buffer.concat(disco.gravado.map((g) => Buffer.from(g.data, "base64")));
    expect(junto.equals(Buffer.from(Uint8Array.from({ length: grande.size }, (_, i) => i % 251)))).toBe(true);
    disco.gravado.length = 0;
    await compartilharVideo(mp4(1000), "curto.mp4", "t", "o");
    expect(disco.gravado).toHaveLength(1);
  });
});
