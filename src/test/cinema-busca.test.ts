/**
 * CINEMA — a busca de pôsteres (Wikipédia/Wikidata), com respostas REAIS gravadas em 17/11
 * (src/test/fixtures/cinema-wikipedia-17-11.json). Nada de rede aqui.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import fixture from "./fixtures/cinema-wikipedia-17-11.json";
import { BuscaIndisponivel, buscarTitulos, generoLimpo, interpretarTmdb, interpretarWikidata, interpretarWikipedia } from "@/lib/cinema/busca";

type Resp = Parameters<typeof interpretarWikipedia>[0];
const F = fixture as unknown as Record<string, Resp> & { wikidata: { entidade: Parameters<typeof interpretarWikidata>[0] }; rotulos: Parameters<typeof interpretarWikidata>[1] };

describe("interpretarWikipedia (respostas reais)", () => {
  it("'Divertida Mente' acha os dois filmes, com o nome BRASILEIRO e o original ao lado, com pôster e ano", () => {
    const r = interpretarWikipedia(F["Divertida Mente"], "Divertida Mente");
    const titulos = r.map((x) => `${x.titulo} (${x.ano})`);
    expect(titulos).toContain("Divertida Mente (2015)");
    expect(titulos).toContain("Divertida Mente 2 (2024)");
    const dois = r.find((x) => x.titulo === "Divertida Mente 2")!;
    expect(dois).toMatchObject({ tipo: "filme", tituloOriginal: "Inside Out 2" });
    expect(dois.generoDaDescricao).toBe("Animação"); // a descrição diz "filme de animação"
    expect(dois.sinopse).not.toMatch(/bra:/); // o "(bra: …; prt: …)" sai da sinopse
    expect(dois.poster).toMatch(/^https:\/\/upload\.wikimedia\.org\//);
    expect(dois.wikidata).toMatch(/^Q\d+$/);
    // o programa de TV português homônimo sem descrição de filme/série não entra
    expect(r.every((x) => x.tipo === "filme" || x.tipo === "serie")).toBe(true);
  });
  it("'Round 6' vira a série (Squid Game), sem a página da 2ª temporada nem música", () => {
    const r = interpretarWikipedia(F["Round 6"], "Round 6");
    expect(r[0]).toMatchObject({ titulo: "Round 6", tipo: "serie", tituloOriginal: "Squid Game", ano: 2021 });
    expect(r.some((x) => /temporada/i.test(x.fonte))).toBe(false);
  });
  it("'Ainda Estou Aqui' traz o filme de 2024 primeiro e deixa o LIVRO e a desambiguação de fora", () => {
    const r = interpretarWikipedia(F["Ainda Estou Aqui"], "Ainda Estou Aqui");
    expect(r[0]).toMatchObject({ titulo: "Ainda Estou Aqui", ano: 2024, tipo: "filme" });
    expect(r.some((x) => /livro|desambigua/i.test(`${x.fonte} ${x.descricao}`))).toBe(false);
  });
  it("resposta vazia ou estranha não quebra", () => {
    expect(interpretarWikipedia({}, "x")).toEqual([]);
    expect(interpretarWikipedia({ query: { pages: [{ title: "Algo", missing: true }] } }, "x")).toEqual([]);
  });
});

describe("detalhes do Wikidata (resposta real de Divertida Mente 2)", () => {
  it("duração em minutos, ano e gêneros limpos em português", () => {
    const d = interpretarWikidata(F.wikidata.entidade, F.rotulos);
    expect(d.duracaoMin).toBe(96);
    expect(d.ano).toBe(2024);
    expect(d.generos?.length).toBeGreaterThan(0);
    for (const g of d.generos ?? []) expect(g).toMatch(/^[A-ZÁÉÍÓÚÂÊÔÃÕÇ]/);
  });
  it("horas viram minutos; entidade vazia = sem detalhe", () => {
    expect(interpretarWikidata({ claims: { P2047: [{ mainsnak: { datavalue: { value: { amount: "+2", unit: "http://www.wikidata.org/entity/Q25235" } } } }] } }).duracaoMin).toBe(120);
    expect(interpretarWikidata(undefined)).toEqual({});
  });
  it("generoLimpo", () => {
    expect(generoLimpo("filme de ficção científica")).toBe("Ficção científica");
    expect(generoLimpo("comédia dramática")).toBe("Comédia dramática");
    expect(generoLimpo("série de televisão de drama")).toBe("Drama");
    expect(generoLimpo("Q12345")).toBeNull();
  });
});

describe("TMDB (caminho preparado, só com VITE_TMDB_KEY)", () => {
  it("filme e série com pôster w342; pessoa fica de fora", () => {
    const r = interpretarTmdb({ results: [
      { id: 1, media_type: "movie", title: "Ainda Estou Aqui", original_title: "Ainda Estou Aqui", release_date: "2024-11-07", poster_path: "/a.jpg" },
      { id: 2, media_type: "tv", name: "Round 6", original_name: "오징어 게임", first_air_date: "2021-09-17", poster_path: null },
      { id: 3, media_type: "person", name: "Fernanda Torres" },
    ] });
    expect(r.map((x) => [x.fonte, x.titulo, x.tipo, x.ano])).toEqual([["tmdb:movie:1", "Ainda Estou Aqui", "filme", 2024], ["tmdb:tv:2", "Round 6", "serie", 2021]]);
    expect(r[0].poster).toBe("https://image.tmdb.org/t/p/w342/a.jpg");
    expect(r[0].tituloOriginal).toBeUndefined();
  });
});

describe("buscarTitulos (rede mockada)", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("429 vira BuscaIndisponivel('limite') — a tela oferece o cadastro à mão", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("You are making too many requests", { status: 429 })));
    await expect(buscarTitulos("termo-limite-teste")).rejects.toMatchObject({ motivo: "limite" });
    expect(new BuscaIndisponivel("rede")).toBeInstanceOf(Error);
  });
  it("sem rede vira 'rede'; termo curto não chama nada; a 2ª busca igual vem do cache", async () => {
    const f = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    vi.stubGlobal("fetch", f);
    await expect(buscarTitulos("termo-sem-rede")).rejects.toMatchObject({ motivo: "rede" });
    expect(await buscarTitulos("a")).toEqual([]);
    const ok = vi.fn(async (_url: string) => new Response(JSON.stringify(F["Round 6"]), { status: 200 }));
    vi.stubGlobal("fetch", ok);
    await buscarTitulos("Round 6");
    await buscarTitulos("round 6");
    expect(ok).toHaveBeenCalledTimes(1);
    expect(String(ok.mock.calls[0][0])).toContain("origin=*");
  });
});
