/**
 * CINEMA (aba da Biblioteca, 17/11) — os dados e a lógica pura: normalizar (nada → lista, lixo de outra versão),
 * nota em meia estrela, números do ano, diário por mês, sorteio do "o que assistir hoje?".
 */
import { describe, it, expect } from "vitest";
import {
  acharIgual, avancarEpisodio, mesclarComBruto, candidatosDoSorteio, criarItem, diarioPorMes, estrelasEmTexto, horasEmTexto, metaValida,
  normalizarItens, normalizarTop4, notaEmEstrelas, numerosDoAno, ordenarQueroVer, proximaTemporada, registrarSessao,
  ritmoDaMeta, sortear, ultimaSessao, type ItemCinema,
} from "@/lib/cinema/dados";

const item = (p: Partial<ItemCinema> & { id: string }): ItemCinema => ({
  tipo: "filme", titulo: `Filme ${p.id}`, status: "quero-ver", adicionadoEm: "2026-11-01", sessoes: [], ...p,
});
const sessao = (data: string, nota = 0, extra: Record<string, unknown> = {}) => ({ id: `s-${data}-${nota}`, data, nota, amei: false, reassistido: false, ...extra });

describe("normalizarItens: nada → lista, e o que vier de outra versão", () => {
  it("chave ausente / null / objeto / texto viram lista vazia (conta nova)", () => {
    for (const v of [undefined, null, {}, "x", 3, true]) expect(normalizarItens(v)).toEqual([]);
  });
  it("tira item sem id ou sem título e id repetido; nunca quebra com lixo dentro", () => {
    const r = normalizarItens([null, 5, { id: "a" }, { titulo: "Sem id" }, { id: "b", titulo: "  Duna  " }, { id: "b", titulo: "Repetido" }]);
    expect(r.map((i) => [i.id, i.titulo])).toEqual([["b", "Duna"]]);
  });
  it("status/tipo desconhecido caem no padrão; sessoes sempre existe; nota fora de 0–10 é cortada", () => {
    const [i] = normalizarItens([{ id: "a", titulo: "X", status: "assistindo", tipo: "novela", sessoes: [{ data: "2026-11-02", nota: 14 }, { data: "ontem", nota: 5 }, { data: "2026-11-03", nota: -2 }] }]);
    expect(i.status).toBe("quero-ver");
    expect(i.tipo).toBe("filme");
    expect(i.sessoes.map((s) => s.nota)).toEqual([10, 0]);
    expect(normalizarItens([{ id: "b", titulo: "Y" }])[0].sessoes).toEqual([]);
  });
  it("pôster só https ou data:image (nunca javascript: ou http)", () => {
    const r = normalizarItens([
      { id: "a", titulo: "A", poster: "https://upload.wikimedia.org/x.jpg" },
      { id: "b", titulo: "B", poster: "javascript:alert(1)" },
      { id: "c", titulo: "C", poster: "http://x/y.jpg" },
    ]);
    expect(r.map((i) => i.poster)).toEqual(["https://upload.wikimedia.org/x.jpg", undefined, undefined]);
  });
  it("lista boa passa igual (campos extras de versão futura são ignorados sem quebrar)", () => {
    const bom = item({ id: "a", ano: 2024, duracaoMin: 135, generos: ["Drama"], sessoes: [sessao("2026-11-15", 10, { amei: true })] });
    const r = normalizarItens([{ ...bom, campoDoFuturo: { x: 1 } }]);
    expect(r[0]).toMatchObject({ id: "a", ano: 2024, duracaoMin: 135, generos: ["Drama"] });
    expect(r[0].sessoes[0]).toMatchObject({ data: "2026-11-15", nota: 10, amei: true });
  });
  it("top 4 só com ids que existem, sem repetir, até 4; meta é número 0–999", () => {
    const itens = ["a", "b", "c", "d", "e"].map((id) => item({ id, status: "visto", sessoes: [sessao("2026-01-01", 5)] }));
    expect(normalizarTop4(["a", "a", "zz", 3, "b", "c", "d", "e"], itens)).toEqual(["a", "b", "c", "d"]);
    expect(normalizarTop4("a", itens)).toEqual([]);
    expect([metaValida(undefined), metaValida("30"), metaValida(5000), metaValida(-3), metaValida({})]).toEqual([0, 30, 999, 0, 0]);
  });
});

describe("nota em meia estrela", () => {
  it("inteiros de 0 a 10 viram estrelas", () => {
    expect([0, 1, 2, 7, 10].map(estrelasEmTexto)).toEqual(["", "½", "★", "★★★½", "★★★★★"]);
    expect(notaEmEstrelas(7)).toBe("3,5");
    expect(notaEmEstrelas(8)).toBe("4");
  });
});

describe("sessões e séries", () => {
  it("1ª sessão não é reassistido; a 2ª é (a não ser que a pessoa diga)", () => {
    let i = item({ id: "a" });
    i = registrarSessao(i, { data: "2026-11-01", nota: 8 });
    expect(i.status).toBe("visto");
    expect(i.sessoes[0].reassistido).toBe(false);
    i = registrarSessao(i, { data: "2026-11-10", nota: 9 });
    expect(i.sessoes[1].reassistido).toBe(true);
    expect(ultimaSessao(i)?.nota).toBe(9);
    expect(registrarSessao(item({ id: "b" }), { data: "lixo" }).sessoes[0].data).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it("+1 episódio vira 'vendo'; próxima temporada volta pro E1", () => {
    const s = item({ id: "s", tipo: "serie" });
    const a = avancarEpisodio(avancarEpisodio(s));
    expect([a.status, a.temporada, a.episodio]).toEqual(["vendo", 1, 2]);
    const b = proximaTemporada(a);
    expect([b.temporada, b.episodio]).toEqual([2, 1]);
  });
  it("série criada como 'vendo' nasce em T1·E1; filme não ganha T/E", () => {
    expect(criarItem({ tipo: "serie", titulo: "The Bear", status: "vendo" })).toMatchObject({ temporada: 1, episodio: 1, sessoes: [] });
    expect(criarItem({ tipo: "filme", titulo: "Duna" }).temporada).toBeUndefined();
  });
  it("acharIgual: mesma fonte, ou mesmo título (sem acento/caixa) + ano + tipo", () => {
    const lista = [item({ id: "a", titulo: "Ainda Estou Aqui", ano: 2024, fonte: "wp:Ainda Estou Aqui (filme de 2024)" })];
    expect(acharIgual(lista, { titulo: "x", tipo: "filme", fonte: "wp:Ainda Estou Aqui (filme de 2024)" })?.id).toBe("a");
    expect(acharIgual(lista, { titulo: "ainda estou aquí", ano: 2024, tipo: "filme" })?.id).toBe("a");
    expect(acharIgual(lista, { titulo: "Ainda Estou Aqui", ano: 2022, tipo: "filme" })).toBeNull();
  });
});

describe("números do ano", () => {
  const itens = [
    item({ id: "a", duracaoMin: 135, generos: ["Drama", "Biografia"], status: "visto", sessoes: [sessao("2026-11-15", 10, { amei: true }), sessao("2026-03-02", 8)] }),
    item({ id: "b", duracaoMin: 96, generos: ["Animação"], status: "visto", sessoes: [sessao("2026-11-09", 9, { reassistido: true })] }),
    item({ id: "c", status: "visto", sessoes: [sessao("2026-07-01", 0)] }), // sem duração, sem nota
    item({ id: "d", status: "visto", sessoes: [sessao("2025-12-31", 2)] }), // outro ano
    item({ id: "s", tipo: "serie", status: "visto", duracaoMin: 50, generos: ["Drama"], sessoes: [sessao("2026-10-01", 6)] }),
    item({ id: "q" }),
  ];
  const n = numerosDoAno(itens, 2026);
  it("conta sessões de filme do ano (reassistir conta) e filmes diferentes", () => {
    expect(n.filmes).toBe(4);
    expect(n.filmesDiferentes).toBe(3);
    expect(n.reassistidos).toBe(1);
  });
  it("horas só de filme com duração; avisa quantos ficaram sem", () => {
    expect(n.minutos).toBe(135 * 2 + 96);
    expect(n.semDuracao).toBe(1);
    expect(horasEmTexto(n.minutos)).toBe("6h06");
    expect([horasEmTexto(0), horasEmTexto(45), horasEmTexto(80), horasEmTexto(120)]).toEqual(["0h", "45 min", "1h20", "2h"]);
  });
  it("nota média (só filme) ignora 'sem nota'; mês a mês; gêneros; séries", () => {
    expect(n.notaMedia).toBe(4.5); // (10 + 8 + 9) / 3 meias estrelas = 4,5 estrelas; a série (6) não entra
    expect(n.porMes).toEqual([0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 2, 0]);
    expect(n.generos.slice(0, 2)).toEqual([{ genero: "Biografia", n: 2 }, { genero: "Drama", n: 2 }]); // série não conta gênero; empate em ordem alfabética
    expect(n.seriesTerminadas).toBe(1);
    expect(n.amei).toBe(1);
    expect(n.destaque?.id).toBe("a");
  });
  it("ano sem nada: tudo zerado, sem média", () => {
    const z = numerosDoAno([], 2026);
    expect([z.filmes, z.minutos, z.notaMedia, z.porMes.reduce((a, b) => a + b, 0)]).toEqual([0, 0, null, 0]);
  });
  it("ritmo da meta até 31/12", () => {
    expect(ritmoDaMeta(23, 30, new Date(2026, 10, 17))).toEqual({ faltam: 7, porSemana: 1 });
    expect(ritmoDaMeta(31, 30, new Date(2026, 10, 17))?.faltam).toBe(0);
    expect(ritmoDaMeta(3, 0)).toBeNull();
  });
});

describe("diário por mês", () => {
  it("do mais novo pro mais antigo, agrupado por mês", () => {
    const d = diarioPorMes([
      item({ id: "a", sessoes: [sessao("2026-11-15", 10), sessao("2026-09-02", 4)] }),
      item({ id: "b", sessoes: [sessao("2026-11-20", 6)] }),
    ]);
    expect(d.map((m) => [m.mes, m.entradas.map((e) => e.sessao.data)])).toEqual([["2026-11", ["2026-11-20", "2026-11-15"]], ["2026-09", ["2026-09-02"]]]);
    expect(diarioPorMes([])).toEqual([]);
  });
});

describe("o que assistir hoje? (sorteio)", () => {
  const lista = [
    item({ id: "curto", duracaoMin: 94, ondeAssistir: "netflix" }),
    item({ id: "longo", duracaoMin: 160, ondeAssistir: "prime", prioridade: true }),
    item({ id: "semdur" }),
    item({ id: "visto", duracaoMin: 90, status: "visto" }),
    item({ id: "serie", tipo: "serie", status: "vendo", ondeAssistir: "disney" }),
    item({ id: "serie2", tipo: "serie", status: "visto" }),
  ];
  it("filtra por tempo (sem duração passa), só 'quero ver'; episódio = séries não terminadas", () => {
    expect(candidatosDoSorteio(lista, { tempo: "curto" }).map((i) => i.id)).toEqual(["curto", "semdur"]);
    expect(candidatosDoSorteio(lista, { tempo: "tanto-faz" }).map((i) => i.id)).toEqual(["curto", "longo", "semdur"]);
    expect(candidatosDoSorteio(lista, { tempo: "episodio" }).map((i) => i.id)).toEqual(["serie"]);
    expect(candidatosDoSorteio(lista, { tempo: "tanto-faz", streaming: "prime" }).map((i) => i.id)).toEqual(["longo"]);
  });
  it("prioridade pesa 2× (com aleatório fixo) e 'de novo' não repete quando há outro", () => {
    // candidatos tanto-faz: curto(1) longo(2) semdur(1) → total 4; r=0.3*4=1.2 → passa curto (1) e cai em longo
    expect(sortear(lista, { tempo: "tanto-faz" }, null, () => 0.3)?.id).toBe("longo");
    expect(sortear(lista, { tempo: "tanto-faz" }, null, () => 0)?.id).toBe("curto");
    expect(sortear(lista, { tempo: "tanto-faz" }, null, () => 0.999)?.id).toBe("semdur");
    for (let k = 0; k < 20; k++) expect(sortear(lista, { tempo: "curto" }, "curto")?.id).toBe("semdur");
    expect(sortear(lista, { tempo: "episodio" }, "serie")?.id).toBe("serie"); // só ele: repete
    expect(sortear([], { tempo: "tanto-faz" })).toBeNull();
  });
  it("conta de prioridade ao longo de muitas rodadas fica perto de 2:1:1", () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const conta: Record<string, number> = {};
    for (let k = 0; k < 4000; k++) { const r = sortear(lista, { tempo: "tanto-faz" }, null, rnd)!; conta[r.id] = (conta[r.id] ?? 0) + 1; }
    expect(conta.longo / conta.curto).toBeGreaterThan(1.7);
    expect(conta.longo / conta.curto).toBeLessThan(2.3);
  });
  it("Quero ver: prioridade primeiro, depois o adicionado mais recente", () => {
    const o = ordenarQueroVer([item({ id: "velho", adicionadoEm: "2026-10-01" }), item({ id: "novo", adicionadoEm: "2026-11-10" }), item({ id: "prio", adicionadoEm: "2026-09-01", prioridade: true })]);
    expect(o.map((i) => i.id)).toEqual(["prio", "novo", "velho"]);
  });
});

describe("revisão 17/11: gravar sem perder campo de versão nova; datas e Top 4", () => {
  it("mesclarComBruto mantém campos desconhecidos do item e da sessão, e a entrada ilegível", () => {
    const bruto = [
      { id: "a", titulo: "Duna", status: "visto", tmdbId: 438631, sessoes: [{ id: "s1", data: "2026-11-01", nota: 8, episodioVisto: 3 }] },
      "lixo-de-outra-versao",
      { id: "b", titulo: "Wicked", status: "quero-ver", sessoes: [], campoNovo: true },
    ];
    const tela = normalizarItens(bruto).map((i) => (i.id === "b" ? { ...i, prioridade: true } : i)).filter((i) => i.id !== "zz");
    const gravado = mesclarComBruto(bruto, tela) as Record<string, unknown>[];
    expect(gravado[0]).toMatchObject({ id: "a", tmdbId: 438631 });
    expect((gravado[0].sessoes as Record<string, unknown>[])[0]).toMatchObject({ id: "s1", episodioVisto: 3, nota: 8 });
    expect(gravado[1]).toMatchObject({ id: "b", campoNovo: true, prioridade: true });
    expect(gravado[2]).toBe("lixo-de-outra-versao");
    // tirar "a" da lista: some de verdade
    expect((mesclarComBruto(bruto, tela.filter((i) => i.id !== "a")) as { id?: string }[]).some((x) => x?.id === "a")).toBe(false);
  });
  it("datas impossíveis (mês 13, ano 0201) não entram no diário", () => {
    const [i] = normalizarItens([{ id: "a", titulo: "X", sessoes: [{ data: "2026-13-01" }, { data: "0201-05-05" }, { data: "2026-02-30" }, { data: "2026-05-05" }] }]);
    expect(i.sessoes.map((x) => x.data)).toEqual(["2026-02-30", "2026-05-05"]);
    expect(numerosDoAno([i], 2026).porMes).toHaveLength(12);
  });
  it("Top 4 só com quem a pessoa já viu", () => {
    const itens = [item({ id: "v", status: "visto", sessoes: [sessao("2026-11-01", 8)] }), item({ id: "q" })];
    expect(normalizarTop4(["q", "v"], itens)).toEqual(["v"]);
  });
});
