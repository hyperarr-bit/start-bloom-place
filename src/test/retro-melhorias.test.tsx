/**
 * AS 5 MELHORIAS DA RETROSPECTIVA (16/12, escolhidas pelo dono): nada tapado na abertura, calendário e capas maiores
 * na tela cheia, a assinatura longe do botão Compartilhar, o vídeo do resumo em ordem e a tela "Seu 2026" em dezembro.
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { AlturaExtraCtx, CardDeCompartilhar, LUGARES_DAS_PECAS, linhaDoCalendario, pecasDaAbertura, SemAssinaturaCtx } from "@/components/compartilhar/cards";
import { cardDoAno, montarRetroTelaCheia } from "@/components/compartilhar/retro-tela-cheia-dados";
import { COM_PILULA, telasDaRetro } from "@/components/compartilhar/RetroTelaCheia";
import { roteiroDoCard, type CamadasDoCard } from "@/components/compartilhar/video-card";
import type { DadosRetroAbertura } from "@/components/compartilhar/tipos";
import { caminhoDaOnda } from "@/components/compartilhar/onda";
import { leitorDe } from "@/pages/dev/retro-outubro-exemplo";

const dia = (m: number, d: number, ano = 2026) => `${ano}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const faixa = (m: number, n: number, ano = 2026) => Array.from({ length: n }, (_, i) => dia(m, i + 1, ano));
/** Dezembro cheio (20 treinos) + outubro e novembro com treino e livros. */
const ANO: Record<string, unknown> = {
  "saude-workout-log": [...faixa(10, 10), ...faixa(11, 12), ...faixa(12, 20), ...faixa(12, 5, 2025), ...faixa(1, 2, 2027)],
  "lib-books": [
    { id: "a", title: "A", status: "lido", endDate: dia(3, 4) },
    { id: "b", title: "B", status: "lido", endDate: dia(12, 9) },
    { id: "c", title: "C", status: "lido", endDate: dia(12, 9, 2025) },
    { id: "d", title: "D", status: "lendo" },
  ],
};
const JAN = new Date(2027, 0, 2, 10);
const montar = (s: Record<string, unknown>, mesIdx = 11, agora = JAN, ano = 2026) => montarRetroTelaCheia(leitorDe(s), { ano, mesIdx, agora })!;
const ids = (r: ReturnType<typeof montar>) => r.cards.map((c) => c.id);
const doAno = (r: ReturnType<typeof montar>) => r.cards.find((c) => c.id === "ano")?.dados as DadosRetroAbertura | undefined;
afterEach(cleanup);

describe("5. Seu 2026", () => {
  it("em dezembro entra logo antes do resumo, com os números do ano inteiro (sem 2025 nem 2027)", () => {
    const r = montar(ANO);
    expect(ids(r).slice(-2)).toEqual(["ano", "resumo"]);
    // 10 + 12 + 20 treinos + o dia 4/3 do livro (o de 9/12 já é dia de treino)
    expect(doAno(r)!.doAno).toEqual([
      { modulo: null, numero: "43", rotulo: "dias com registro" },
      { modulo: "treino", numero: "42", rotulo: "dias de treino" },
      { modulo: "leitura", numero: "2", rotulo: "livros lidos" },
    ]);
  });
  it("em qualquer outro mês não existe", () => {
    expect(ids(montar(ANO, 10, new Date(2026, 11, 2)))).not.toContain("ano");
    expect(ids(montar(ANO, 9, new Date(2026, 10, 2)))).not.toContain("ano");
  });
  it("registro só em dezembro: não repete o mês com outro nome", () => {
    expect(ids(montar({ "saude-workout-log": faixa(12, 20) }))).not.toContain("ano");
  });
  it("quem usou pouco em dezembro mantém o caminho próprio", () => {
    const r = montar({ "saude-workout-log": [...faixa(10, 20), ...faixa(11, 20), ...faixa(12, 2)] });
    expect(r.poucoDado).toBe(true);
    expect(ids(r)).not.toContain("ano");
  });
  it("sem nenhuma área com o mínimo, não mostra um número solto", () => {
    const r = montar({ "saude-workout-log": faixa(12, 20) });
    expect(cardDoAno({ ...r, cards: r.cards }, leitorDe({ "mood-log": { [dia(10, 3)]: 4, [dia(12, 3)]: 4 } }), JAN)).toBeNull();
  });
  it("a tela diz o ano em tudo, nunca 'mês' nem 'dezembro'", () => {
    const d = doAno(montar(ANO))!;
    const { container } = render(<CardDeCompartilhar dados={d} formato="stories" />);
    const t = container.textContent!;
    expect(t).toContain("Seu 2026,");
    expect(t).toContain("Os detalhes que fizeram o seu ano.");
    expect(t).toContain("seu ano, do seu jeito");
    expect(t).not.toMatch(/mês|dezembro|DEZ/i);
    expect(pecasDaAbertura(d)).toHaveLength(3);
  });
  it("em dezembro de 2027 vira Seu 2027", () => {
    const s = { "saude-workout-log": [...faixa(11, 12, 2027), ...faixa(12, 20, 2027), ...faixa(12, 20)] };
    const d = doAno(montar(s, 11, new Date(2028, 0, 2), 2027))!;
    expect(d.ano).toBe(2027);
    expect(d.doAno![0].numero).toBe("32");
  });
  it("Finanças conta o lançamento pela data: gasto de novembro anotado só em dezembro entra, e o lido duas vezes conta uma", () => {
    const gasto = (id: string, date: string) => ({ id, date, value: 10, category: "outros", description: "x", perfil: "pessoal" });
    const dez = Array.from({ length: 12 }, (_, i) => gasto(`d${i}`, dia(12, i + 1)));
    const atrasados = Array.from({ length: 8 }, (_, i) => gasto(`a${i}`, dia(11, 20 + i)));
    const r = montar({ ...ANO, "lib-books": [], "finance-perfil-ativo": "pessoal", "finance-2026-novembro-expenses": atrasados.slice(0, 2), "finance-2026-dezembro-expenses": [...dez, ...atrasados] });
    expect(doAno(r)!.doAno!.find((a) => a.modulo === "financas")).toEqual({ modulo: "financas", numero: "20", rotulo: "lançamentos anotados" });
  });
  it("as outras telas continuam lendo a abertura do MÊS (o adivinha usa dezembro)", () => {
    const a = telasDaRetro(montar(ANO).cards).find((t) => t.tipo === "adivinha");
    expect(a?.tipo === "adivinha" && a.a.pergunta).toContain("dezembro");
  });
});

describe("1. abertura: nenhum mini-card tapa o texto do vizinho", () => {
  it("nos dois formatos, com 2 e 3 mini-cards", () => {
    for (const f of ["stories", "feed"] as const) for (const n of [2, 3] as const) {
      const l = LUGARES_DAS_PECAS[f][n];
      for (let i = 1; i < n; i++) {
        const a = l[i - 1], b = l[i];
        const sen = (g: number) => Math.sin((Math.abs(g) * Math.PI) / 180);
        // quanto as bordas inclinadas entram uma na outra, no pior canto — tem que caber na margem interna (11,7% da largura)
        const invade = a.w / 2 + b.w / 2 + (a.h / 2) * sen(a.giro) + (b.h / 2) * sen(b.giro) - (b.cx - a.cx);
        expect(invade, `${f} ${n} ${i}`).toBeLessThan(a.w * 0.117);
      }
    }
  });
});

describe("2. calendário maior só na tela cheia", () => {
  it("na imagem de postar a linha é a de sempre; na tela cheia cresce e cabe acima das estatísticas", () => {
    for (const [base, topo] of [[96, 468], [92, 520], [92, 540]]) for (const linhas of [4, 5, 6]) {
      expect(linhaDoCalendario(base, topo, linhas, 0)).toBe(base);
      for (const extra of [120, 260, 400, 900]) {
        const h = linhaDoCalendario(base, topo, linhas, extra);
        expect(h).toBeGreaterThanOrEqual(base);
        expect(h).toBeLessThanOrEqual(124);
        if (h > base) expect(topo + 62 + h * linhas).toBeLessThanOrEqual(1200 + extra - 184);
      }
    }
  });
});

describe("3. a assinatura sai de perto do botão, e fica na imagem", () => {
  const cards = montar(ANO).cards;
  it("com a pílula não tem assinatura; sem ela (a imagem postada), tem", () => {
    for (const c of cards.filter((x) => COM_PILULA.has(x.id))) {
      const tela = render(<AlturaExtraCtx.Provider value={200}><SemAssinaturaCtx.Provider value><CardDeCompartilhar dados={c.dados} formato="stories" /></SemAssinaturaCtx.Provider></AlturaExtraCtx.Provider>);
      expect(tela.container.querySelector("[data-bloco='assinatura']"), c.id).toBeNull();
      cleanup();
      for (const f of ["stories", "feed"] as const) {
        const imagem = render(<CardDeCompartilhar dados={c.dados} formato={f} />);
        expect(imagem.container.querySelector("[data-bloco='assinatura']"), `${c.id} ${f}`).not.toBeNull();
        cleanup();
      }
    }
  });
});

describe("4. o vídeo do resumo: um bloco de cada vez, sem clarão", () => {
  const casa = (i: number) => ({ x: 84 + (i % 2) * 466, y: 646 + Math.floor(i / 2) * 240, w: 446, h: 220, feito: true });
  const cv = (nome: string) => Object.assign(document.createElement("canvas"), { width: 1080, height: 1920, nome });
  const cam = { fundo: cv("fundo"), apagado: cv("apagado"), aceso: cv("aceso"), textos: cv("textos"), medidas: { largura: 1080, altura: 1920, numero: null, celulas: Array.from({ length: 6 }, (_, i) => casa(i)), blocos: {} } } as unknown as CamadasDoCard;
  const filmar = (t: number) => {
    const r = roteiroDoCard(montar(ANO).cards.find((c) => c.id === "resumo")!.dados, cam, "stories");
    let clarao = 0;
    const desenhos: string[] = [];
    const ctx = new Proxy({}, {
      get: (_, k) => k === "createRadialGradient" ? () => { clarao++; return { addColorStop() {} }; } : k === "drawImage" ? (img: { nome: string }) => { desenhos.push(img.nome); } : () => undefined,
      set: () => true,
    }) as unknown as CanvasRenderingContext2D;
    r.desenhar(ctx, t, 1);
    return { clarao, acesos: desenhos.filter((d) => d === "aceso").length, vazios: desenhos.filter((d) => d === "apagado").length, duracao: r.duracao };
  };
  it("entra um por um, nunca clareia nem mostra caixa vazia, e sobra tempo parado pra ler", () => {
    const passos = Array.from({ length: 55 }, (_, i) => filmar(i / 10));
    expect(passos.every((p) => p.clarao === 0 && p.vazios === 0)).toBe(true);
    const n = passos.map((p) => p.acesos);
    expect(new Set(n)).toEqual(new Set([0, 1, 2, 3, 4, 5, 6]));
    expect(n.every((v, i) => i === 0 || v >= n[i - 1])).toBe(true);
    expect(passos[0].duracao - n.indexOf(6) / 10).toBeGreaterThan(2.5);
  });
});

describe("a água dos lados (tela baixinha)", () => {
  it("é a mesma onda do card, só que começa antes da borda", () => {
    const base = { altura: 1920, superficie: 862, amplitude: 16, comprimento: 520, fase: 0.9 };
    const y = (d: string, x: string) => d.split(" ").find((p) => p.slice(1).startsWith(`${x},`))!.split(",")[1];
    const card = caminhoDaOnda({ ...base, largura: 1000, passos: 100 });
    const larga = caminhoDaOnda({ ...base, inicio: -50, largura: 1050, passos: 110 });
    for (const x of ["0.0", "500.0", "1000.0"]) expect(y(larga, x)).toBe(y(card, x));
    expect(larga.startsWith("M-50.0,")).toBe(true);
    expect(larga).toContain("L-50,1920");
  });
});
