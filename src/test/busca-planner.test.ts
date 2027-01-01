import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { ARQUIVO_PLANNER, paginaDoPlanner } from "../../vite-plugin-busca-planner";

const raiz = path.resolve(__dirname, "../..");
const landing = fs.readFileSync(path.join(raiz, "landing.html"), "utf8");

describe("/organizar?busca=planner", () => {
  it("as palavras da busca vão no HTML servido, sem depender do JavaScript", () => {
    const d = new DOMParser().parseFromString(paginaDoPlanner(landing), "text/html");
    expect(d.title).toBe("Planner digital 2027 no celular | CORE");
    expect(d.querySelector('#topo h1[data-so-t="a"]')!.textContent).toBe("Planner digital 2027, no seu celular.");
    expect(d.documentElement.dataset.busca).toBe("planner");
    expect(d.querySelector('.lp-pilula[aria-pressed="true"]')!.getAttribute("data-m")).toBe("rotina");
  });

  it("só as linhas do começo e da demonstração mudam: preço, checkout e medição ficam iguais", () => {
    const a = landing.split("\n"), b = paginaDoPlanner(landing).split("\n");
    expect(b).toHaveLength(a.length);
    const mudou = a.map((l, i) => [l, b[i]]).filter(([x, y]) => x !== y);
    expect(mudou).toHaveLength(10);
    const precos = (t: string) => t.match(/\d+,\d{2}/g);
    expect(precos(b.join("\n"))).toEqual(precos(a.join("\n")));
  });

  it("um texto que mudar no landing.html para o build, em vez de sair pela metade", () => {
    expect(() => paginaDoPlanner(landing.replace("Sua vida inteira, num app só.</h1>", "Outro título.</h1>"))).toThrow(/busca-planner/);
  });

  it("no servidor, busca=planner vem antes da regra geral do /organizar, que continua igual", () => {
    const regras = (JSON.parse(fs.readFileSync(path.join(raiz, "vercel.json"), "utf8")).rewrites as { source: string; destination: string; has?: unknown }[]).filter((r) => r.source === "/organizar");
    expect(regras).toEqual([
      { source: "/organizar", has: [{ type: "query", key: "busca", value: "planner" }], destination: `/${ARQUIVO_PLANNER}` },
      { source: "/organizar", destination: "/landing.html" },
    ]);
  });
});
