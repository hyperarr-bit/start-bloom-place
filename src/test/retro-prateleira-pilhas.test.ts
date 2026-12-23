/**
 * AS PILHAS DE CROCHÊ (22/12), com o motor de verdade: o número da frase é o de objetos na tábua, nada para no ar, os
 * bichos são os dela, a ordem é mês → ano → 2027 e a letra do "Meu 2027" não muda de tamanho enquanto as escolhas caem.
 * O canvas é de mentira: só anota onde cada figura foi desenhada e com que letra cada palavra saiu.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { DadosDaPrateleira } from "@/components/compartilhar/prateleira/tipos";
import * as catalogo from "@/components/compartilhar/prateleira/motor/catalogo.js";
import { desenhar, preparar, roteiro, textos } from "@/components/compartilhar/prateleira/motor/index.js";

const { CATALOGO, CONTORNO } = catalogo as unknown as { CATALOGO: Record<string, [number, number]>; CONTORNO: Record<string, string> };
interface Peca { nome: string; x: number; y: number; w: number; h: number }
type Matriz = [number, number, number, number]; // escala x, escala y, x, y (o giro é de 2 graus: fica de fora)

class ImagemDeMentira { onload: (() => void) | null = null; onerror = null; crossOrigin = ""; decoding = ""; private s = ""; get src() { return this.s; } set src(v: string) { this.s = v; queueMicrotask(() => this.onload?.()); } }

function papel() {
  const pecas: Peca[] = [], palavras: { t: string; tam: number }[] = [], pilha: Matriz[] = [];
  let m: Matriz = [1, 1, 0, 0];
  const o: Record<string | symbol, unknown> = {
    canvas: { width: 780, height: 1688 }, font: "10px Inter", globalAlpha: 1,
    save: () => pilha.push([...m]), restore: () => { m = pilha.pop() ?? m; },
    translate: (x: number, y: number) => { m = [m[0], m[1], m[2] + m[0] * x, m[3] + m[1] * y]; },
    scale: (x: number, y: number) => { m = [m[0] * x, m[1] * y, m[2], m[3]]; },
    setTransform: () => undefined, getTransform: () => ({ a: m[0], b: 0, c: 0, d: m[1], e: m[2], f: m[3] }),
    measureText: (t: string) => ({ width: t.length * tamanho() * 0.5 }),
    fillText: (t: string) => { palavras.push({ t, tam: tamanho() }); },
    drawImage: (img: { src?: string }, x: number, y: number, w: number, h: number) => {
      const nome = typeof img?.src === "string" ? /\/([^/]+)\.webp$/.exec(img.src)?.[1] : undefined;
      if (nome && !/^(tabua|etiqueta|certo)$/.test(nome)) pecas.push({ nome, x: m[2] + m[0] * x, y: m[3] + m[1] * y, w: Math.abs(m[0] * w), h: m[1] * h });
    },
    createLinearGradient: () => ({ addColorStop: () => undefined }), createRadialGradient: () => ({ addColorStop: () => undefined }),
  };
  const tamanho = () => +(/([\d.]+)px/.exec(String(o.font))?.[1] ?? 10);
  const ctx = new Proxy(o, { get: (a, k) => (k in a ? a[k] : () => undefined), set: (a, k, v) => { a[k] = v; return true; } }) as unknown as CanvasRenderingContext2D;
  return { ctx, pecas, palavras };
}

const serie = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
const mes = (o: object) => ({ ano: 2026, mesIdx: 11, mes: "dezembro", diasNoMes: 31, poucoUso: false, dias: serie(20), diasComRegistro: 20, registros: 60, porSemana: [], financas: null, treino: null, rotina: null, agua: null, leitura: null, foco: null, dieta: null, limites: null, limitesNomes: null, sono: null, ritual: null, mesAnterior: null, ...o });
const dados = (o: object, ano: object | null = null) => ({ nome: "Ana", mes: mes(o), ano }) as unknown as DadosDaPrateleira;
const comGasto = (categoria: string, vezes: number, o: object = {}) => dados({ financas: { lancamentos: vezes, gastos: vezes, entradas: 0, dias: serie(9), fechouNoAzul: false, pctQueSobrou: null, mesesSeguidosNoAzul: null }, campea: { categoria, vezes }, categorias: [{ categoria, vezes }], ...o });

const FORMATOS = { tela: { largura: 390, altura: 844, topoSeguro: 96, baseSegura: 96 }, story: { largura: 360, altura: 640, topoSeguro: 84, baseSegura: 90 }, feed: { largura: 360, altura: 450, topoSeguro: 28, baseSegura: 40 } } as const;
async function pinta(d: DadosDaPrateleira, tela: string, formato: keyof typeof FORMATOS = "tela", ms = 60_000, estado = {}) {
  await preparar([tela], d);
  const p = papel();
  desenhar(p.ctx, d, { tela, ms, ...FORMATOS[formato], formato, estado });
  return p;
}

/** a parte cheia da figura na coluna i de 16: [onde começa, onde acaba], em px na tela; null = coluna vazia */
const coluna = (p: Peca, i: number): [number, number] | null => {
  const a = +CONTORNO[p.nome].slice(i * 4, i * 4 + 2), b = +CONTORNO[p.nome].slice(i * 4 + 2, i * 4 + 4);
  return a === 99 && b === 0 ? null : [p.y + (p.h * a) / 100, p.y + p.h * (b === 99 ? 1 : b / 100)];
};
/** quanto da base não está na tábua, nem atrás de quem veio depois, nem em cima de alguém */
function baseNoAr(ps: Peca[], k: number, tabua: number): number {
  const p = ps[k], cols = serie(16).map((i) => coluna(p, i - 1)), fundo = Math.max(...cols.map((c) => c?.[1] ?? -Infinity));
  if (fundo >= tabua - 8) return 0; // de pé na tábua (o miúdo da frente pousa um tico mais baixo que os outros)
  const cede = p.h * (/^livro\d/.test(p.nome) ? 0.2 : 0.1); // o livro deitado afunda 18% no de baixo, de propósito
  const pes = cols.map((c, i) => ({ c, x: p.x + (p.w * (i + 0.5)) / 16 })).filter(({ c }) => c && c[1] >= fundo - p.h * 0.1);
  const seguro = ({ c, x }: { c: [number, number] | null; x: number }) => ps.some((q, j) => {
    if (j === k || x < q.x || x >= q.x + q.w) return false;
    const dele = coluna(q, Math.floor(((x - q.x) / q.w) * 16));
    return !!dele && c![1] >= dele[0] - 3 && (j > k ? c![1] <= dele[1] + 3 : c![1] <= dele[0] + cede);
  });
  return pes.filter((pe) => !seguro(pe)).length / pes.length;
}

beforeAll(() => {
  vi.stubGlobal("Image", ImagemDeMentira);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => papel().ctx) as never);
});
afterAll(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// quem fica atrás dos miúdos e não conta como gasto
const GRANDES: Record<string, string[]> = { combustivel: ["carro"], casa: ["casinha"], viagem: ["mala"], educacao: ["capelo"], pets: ["cachorro", "gato"] };
const CATEGORIAS = ["mercado", "presente", "beleza", "restaurante", "alimentacao", "transporte", "lazer", ...Object.keys(GRANDES)];
const TELAS: [string, (n: number) => object][] = [
  ["treino", (n) => ({ treino: { diasDeTreino: n, dias: serie(n) } })], ["skincare", (n) => ({ skincare: { dias: serie(n) } })], ["estudos", (n) => ({ estudos: { dias: serie(n) } })],
  ["guardei", (n) => ({ guardei: { dias: serie(n) } })], ["contas", (n) => ({ contas: { pagas: n, total: n } })],
];

describe("a pilha", () => {
  it("bate com o número da frase, e nenhum objeto para no ar", async () => {
    const erros: string[] = [];
    const confere = async (d: DadosDaPrateleira, tela: string, n: number, nome: string, grandes: string[] = []) => {
      expect(textos(d, tela, {}).linha, nome).toMatch(new RegExp(`(^|\\D)${n} `));
      for (const f of ["tela", "story", "feed"] as const) {
        const { pecas } = await pinta(d, tela, f), chao = Math.max(...pecas.map((p) => p.y + p.h));
        const doFundo = pecas.slice(0, grandes.length).map((p) => p.nome), miudos = pecas.slice(grandes.length);
        if (doFundo.join() !== grandes.join() || miudos.length !== n) erros.push(`${nome} ${n} ${f}: ${miudos.length} objetos (fundo ${doFundo})`);
        pecas.forEach((p, k) => { const ar = baseNoAr(pecas, k, chao); if (ar > 0.34) erros.push(`${nome} ${n} ${f}: ${p.nome} com ${Math.round(ar * 100)}% no ar`); });
      }
    };
    for (const n of [4, 5, 6, 8, 11, 13, 15]) {
      for (const c of CATEGORIAS) await confere(comGasto(c, n), "campea", n, c, GRANDES[c]);
      for (const [tela, o] of TELAS) await confere(dados(o(n)), tela, n, tela);
    }
    expect(erros).toEqual([]);
  }, 60_000); // calcula a queda de tudo (6 s sozinho): com o Mac ocupado passava dos 15 s da suíte
  it("livros: um por livro terminado (até 7), e os de cima sempre em cima de alguém", async () => {
    const erros: string[] = [];
    for (const n of serie(7)) for (const f of ["tela", "story", "feed"] as const) {
      const livros = serie(n).map((i) => ({ titulo: `Livro ${i}`, dia: i }));
      const pecas = (await pinta(dados({ leitura: { livros } }), "leitura", f)).pecas.filter((p) => p.nome.startsWith("livro")), chao = Math.max(...pecas.map((p) => p.y + p.h));
      if (pecas.length !== n) erros.push(`${n} ${f}: ${pecas.length} livros`);
      pecas.forEach((p, k) => { const ar = baseNoAr(pecas, k, chao); if (ar > 0.34) erros.push(`${n} ${f}: ${p.nome} com ${Math.round(ar * 100)}% no ar`); });
    }
    expect(erros).toEqual([]);
  });
  it("sono: uma estrela por noite, até 15", async () => {
    for (const n of [7, 12, 14, 15]) expect((await pinta(dados({ sono: { noitesNaMeta: serie(n) } }), "sono")).pecas.filter((p) => p.nome === "estrela"), `${n} noites`).toHaveLength(n);
  });
  it("toda figura do catálogo tem o contorno de 16 colunas (é nele que uma se apoia na outra)", () => {
    for (const nome of Object.keys(CATALOGO)) if (!/^(tabua|etiqueta|d\d.?)$/.test(nome)) expect(CONTORNO[nome], nome).toMatch(/^\d{64}$/);
  });
});

describe("os bichos são os dela", () => {
  const nomes = async (d: DadosDaPrateleira, tela: string) => [...new Set((await pinta(d, tela)).pecas.map((p) => p.nome))].sort();
  const pet = (especies: string[]) => ({ nome: null, especie: especies.length === 1 ? especies[0] : null, especies, dias: serie(12), passeios: [] });
  it("cuidado: cachorro e gato lado a lado; outra espécie, um potinho só", async () => {
    expect(await nomes(dados({ pet: pet(["cachorro", "gato"]) }), "pet")).toEqual(["cachorro", "gato", "tigela"]);
    expect(await nomes(dados({ pet: pet(["gato"]) }), "pet")).toEqual(["gato", "tigela"]);
    expect((await pinta(dados({ pet: pet([]) }), "pet")).pecas.map((p) => p.nome)).toEqual(["tigela"]);
  });
  it("gasto: os da lista dela, mesmo sem cuidado marcado; sem lista, os dois", async () => {
    expect(await nomes(comGasto("pets", 5, { bichos: ["gato"] }), "campea")).toEqual(["gato", "tigela"]);
    expect(await nomes(comGasto("pets", 5, { bichos: [] }), "campea")).toEqual(["tigela"]);
    expect(await nomes(comGasto("pets", 5, { bichos: null }), "campea")).toEqual(expect.arrayContaining(["cachorro", "gato"]));
  });
});

it("a tela que sai começa a troca de onde estava parada, mesmo com o pé da próxima mais alto", async () => {
  const d = comGasto("mercado", 6);
  await preparar(["campea", "resumo"], d);
  const lugares = (tela: string, ms: number, baseSegura: number, anterior?: object) => {
    const p = papel();
    desenhar(p.ctx, d, { ...FORMATOS.tela, formato: "tela", estado: {}, tela, ms, baseSegura, anterior } as never);
    return p.pecas.map((o) => [o.nome, ...[o.x, o.y, o.w, o.h].map(Math.round)]);
  };
  const parada = lugares("campea", 60_000, 96);
  expect(parada).toHaveLength(6);
  expect(lugares("resumo", 0, 330, { tela: "campea", ms: 60_000, baseSegura: 96 })).toEqual(parada);
});

it("a ordem do fim é mês, ano, 2027", () => {
  const m = mes({ treino: { diasDeTreino: 9, dias: serie(9) }, agua: { metaDeCopos: 8, diasNaMeta: 12, fracaoPorDia: serie(31).map(() => 1) } });
  const ano = { ano: 2026, diasComRegistro: 40, meses: [10, 11].map((mesIdx) => ({ mesIdx, mes: mesIdx === 10 ? "novembro" : "dezembro", diasComRegistro: 20, dados: { ...m, mesIdx } })) };
  expect(roteiro({ nome: "Ana", mes: m, ano } as unknown as DadosDaPrateleira, {}).map((t) => t.id).slice(-3)).toEqual(["resumo", "ano", "meu2027"]);
});

it("Meu 2027: a letra é a da frase completa desde a primeira queda", async () => {
  const escolhas = ["viagem", "dinheiro", "reuniao"], estado = { escolhas, escolhidoEm: { viagem: 0, dinheiro: 420, reuniao: 840 } }; // a última é a mais comprida
  const letras = async (ms: number) => { const { palavras } = await pinta(dados({}), "meu2027", "tela", ms, estado); return Object.fromEntries(palavras.filter((p) => /^(M$|viagem)/.test(p.t)).map((p) => [p.t.slice(0, 6), p.tam])); };
  const fim = await letras(9000);
  expect(Object.keys(fim)).toEqual(["M", "viagem"]);
  for (const ms of [300, 500, 700, 900, 1300]) expect(await letras(ms), `${ms} ms`).toEqual(fim);
});
