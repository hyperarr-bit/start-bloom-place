/**
 * O jsdom não tem canvas. Este lembra só o que interessa pros testes da retrospectiva prateleira: as cores pintadas em
 * cada canvas, na ordem (`pintado`). `drawImage` de um canvas pro outro copia a lista, então dá pra provar que um quadro
 * chegou inteiro à tela, ou que não chegou nada dele.
 */
import { vi } from "vitest";

const conteudo = new WeakMap<HTMLCanvasElement, string[]>();
export const pintado = (c: HTMLCanvasElement): string[] => conteudo.get(c) ?? [];

export function contextoDeMentira(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const lista = conteudo.get(canvas) ?? [];
  conteudo.set(canvas, lista);
  const proprio: Record<string | symbol, unknown> = {
    canvas,
    fillStyle: "",
    fillRect: () => { lista.push(String(proprio.fillStyle)); },
    drawImage: (de: unknown) => { if (de instanceof HTMLCanvasElement) lista.push(...pintado(de).splice(0)); },
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    measureText: (t: string) => ({ width: t.length * 10 }),
  };
  return new Proxy(proprio, {
    get: (o, k) => (k in o ? o[k] : () => undefined),
    set: (o, k, v) => { o[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
}

const contextos = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();
/** Liga em todo canvas da página, até o próximo vi.restoreAllMocks(). */
export function ligarCanvasDeMentira(): void {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    if (!contextos.has(this)) contextos.set(this, contextoDeMentira(this));
    return contextos.get(this) as never;
  } as never);
}
