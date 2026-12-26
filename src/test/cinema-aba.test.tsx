/**
 * CINEMA — a aba montada DENTRO da Biblioteca, com a store da conta (como o app usa), conta VAZIA:
 *   abrir a aba → estado vazio → buscar (Wikipédia mockada com resposta real) → escolher → "Já assisti" com nota
 *   → o ingresso aparece no diário → FECHAR (desmontar) → REABRIR com a mesma store → tudo continua lá.
 * E a regra de 16/07: abrir a aba numa conta vazia NÃO grava nada (escrita de abertura apaga dados no servidor).
 */
import { describe, it, expect, vi, beforeAll, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within, cleanup, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { UserDataContext, type UserDataContextType } from "@/hooks/use-user-data";
import fixture from "./fixtures/cinema-wikipedia-17-11.json";
import Biblioteca from "@/pages/Biblioteca";
import { CHAVE_CINEMA, CHAVE_CINEMA_TOP4, type ItemCinema } from "@/lib/cinema/dados";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: vi.fn() }, auth: { getUser: async () => ({ data: { user: null } }) } },
}));
vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({ user: null, session: null, loading: false, isSubscribed: false, subLoaded: true }),
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
}));
const eventos: [string, Record<string, unknown>][] = [];
vi.mock("@/lib/analytics", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/analytics")>();
  return { ...real, trackEvent: (n: string, d: Record<string, unknown> = {}) => { eventos.push([n, d]); }, trackEventBeacon: () => {}, markActivation: async () => {} };
});
vi.mock("@/lib/native-shell", () => ({ isNativeShell: () => false }));
let ultimoDesfazer: (() => void) | null = null;
vi.mock("@/lib/desfazer", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/desfazer")>();
  return { ...real, avisarApagado: (_t: string, f: () => void) => { ultimoDesfazer = f; } };
});

beforeAll(() => {
  window.scrollTo = () => {};
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  if (!("ResizeObserver" in window)) {
    class RO { observe() {} unobserve() {} disconnect() {} }
    Object.defineProperty(window, "ResizeObserver", { writable: true, value: RO });
    Object.defineProperty(globalThis, "ResizeObserver", { writable: true, value: RO });
  }
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const criarStore = (inicial: Record<string, unknown> = {}) => {
  const dados: Record<string, unknown> = { ...inicial };
  const escritas: string[] = [];
  const valor: UserDataContextType = {
    get: <T,>(key: string, fallback: T) => (key in dados ? (dados[key] as T) : fallback),
    set: (key: string, value: unknown) => { dados[key] = value; escritas.push(key); },
    loaded: true,
    isGuest: false,
    fetchKey: async () => null,
    contaCompleta: true,
  } as UserDataContextType;
  return { dados, valor, escritas };
};

const montar = (store: ReturnType<typeof criarStore>) => render(
  <MemoryRouter><UserDataContext.Provider value={store.valor}><Biblioteca /></UserDataContext.Provider></MemoryRouter>,
);

const abrirAbaCinema = async () => {
  fireEvent.click(screen.getAllByText(/cinema/i).find((el) => el.closest("[data-spotlight='tab-cinema']"))!.closest("[data-spotlight='tab-cinema']")!);
  return screen.findByTestId("aba-cinema");
};

const respostaWp = fixture as unknown as Record<string, unknown>;

describe("aba Cinema na Biblioteca — conta vazia, ciclo completo", () => {
  it("abrir não grava nada; buscar → escolher → assisti com nota → reabrir e continua lá", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("wikidata.org")) return new Response(JSON.stringify({ entities: {} }), { status: 200 });
      return new Response(JSON.stringify(respostaWp["Ainda Estou Aqui"]), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const store = criarStore();
    montar(store);
    const aba = await abrirAbaCinema();

    // estado vazio que ensina
    expect(within(aba).getByText(/seu diário de cinema/i)).toBeTruthy();
    expect(store.escritas.filter((k) => k.startsWith("lib-cinema"))).toEqual([]);

    // um toque na sugestão já busca
    fireEvent.click(within(aba).getByRole("button", { name: "Ainda Estou Aqui" }));
    const [resultado] = await within(aba).findAllByText((_, el) => el?.tagName === "SPAN" && el.textContent === "Ainda Estou Aqui" && !!el.closest(".cn-resultado"));
    fireEvent.click(resultado.closest("button")!);

    // folha do novo título → Já assisti → 4 estrelas e meia → amei → guardar
    fireEvent.click(await screen.findByRole("button", { name: /já assisti/i }));
    const form = await screen.findByTestId("cinema-form-sessao");
    fireEvent.click(within(form).getByRole("radio", { name: "4,5 estrelas" }));
    fireEvent.click(within(form).getByRole("button", { name: /amei/i }));
    fireEvent.click(within(form).getByRole("button", { name: /guardar no diário/i }));

    await waitFor(() => expect((store.dados[CHAVE_CINEMA] as ItemCinema[] | undefined)?.length).toBe(1));
    const salvo = (store.dados[CHAVE_CINEMA] as ItemCinema[])[0];
    expect(salvo).toMatchObject({ titulo: "Ainda Estou Aqui", ano: 2024, tipo: "filme", status: "visto" });
    expect(salvo.poster).toMatch(/^https:\/\//);
    expect(salvo.sessoes[0]).toMatchObject({ nota: 9, amei: true, reassistido: false });
    expect(eventos.map((e) => e[0])).toEqual(expect.arrayContaining(["cinema_adicionou", "cinema_sessao"]));

    // o diário mostra o ingresso
    expect(await screen.findByLabelText("4,5 de 5 estrelas")).toBeTruthy();

    // FECHAR e REABRIR (desmonta tudo e monta de novo com a mesma conta)
    cleanup();
    montar(store);
    const aba2 = await abrirAbaCinema();
    expect(within(aba2).queryByText(/seu diário de cinema/i)).toBeNull();
    fireEvent.click(within(aba2).getByRole("tab", { name: /diário/i }));
    expect(await within(aba2).findByText("Ainda Estou Aqui", { selector: "b" })).toBeTruthy();
    expect(within(aba2).getByLabelText("4,5 de 5 estrelas")).toBeTruthy();
  });

  it("dado velho/estranho na chave não derruba a aba nem é regravado sozinho", async () => {
    const store = criarStore({ [CHAVE_CINEMA]: [{ id: "x", titulo: "Antigo", status: "???", sessoes: "nada" }, "lixo"], [CHAVE_CINEMA_TOP4]: "x" });
    montar(store);
    const aba = await abrirAbaCinema();
    expect(within(aba).getByText("Antigo", { selector: ".cn-cap" })).toBeTruthy();
    expect(store.escritas.filter((k) => k.startsWith("lib-cinema"))).toEqual([]);
  });

  it("série: +1 ep grava na hora e aparece T1 · E2", async () => {
    const store = criarStore({ [CHAVE_CINEMA]: [{ id: "s", tipo: "serie", titulo: "The Bear", status: "vendo", temporada: 1, episodio: 1, adicionadoEm: "2026-11-01", sessoes: [] }] });
    montar(store);
    const aba = await abrirAbaCinema();
    fireEvent.click(within(aba).getByRole("button", { name: /mais um episódio de the bear/i }));
    expect(within(aba).getByText("T1 · E2")).toBeTruthy();
    await waitFor(() => expect((store.dados[CHAVE_CINEMA] as ItemCinema[])[0].episodio).toBe(2));
  });

  it("sem rede: a busca oferece o cadastro à mão e o título entra no Quero ver", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    const store = criarStore();
    montar(store);
    const aba = await abrirAbaCinema();
    const campo = within(aba).getByLabelText("Buscar filme ou série");
    fireEvent.change(campo, { target: { value: "Filme da Vó" } });
    fireEvent.submit(campo.closest("form")!);
    fireEvent.click(await within(aba).findByRole("button", { name: /cadastrar “filme da vó” à mão/i }));
    fireEvent.click(await screen.findByRole("button", { name: /quero ver/i }));
    await waitFor(() => expect((store.dados[CHAVE_CINEMA] as ItemCinema[])[0]).toMatchObject({ titulo: "Filme da Vó", status: "quero-ver", fonte: "manual" }));
    expect(await within(aba).findByText("Filme da Vó", { selector: ".cn-cap" })).toBeTruthy();
  });

  it("escolher um resultado e fechar sem salvar NÃO grava nada, nem quando a duração chega depois", async () => {
    const F = fixture as unknown as { wikidata: { qid: string; entidade: unknown }; rotulos: unknown };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (String(url).includes("wikidata.org")) {
        return new Response(JSON.stringify(String(url).includes("labels") ? { entities: F.rotulos } : { entities: { [F.wikidata.qid]: F.wikidata.entidade } }), { status: 200 });
      }
      return new Response(JSON.stringify(respostaWp["Divertida Mente"]), { status: 200 });
    }));
    const store = criarStore();
    montar(store);
    const aba = await abrirAbaCinema();
    const campo = within(aba).getByLabelText("Buscar filme ou série");
    fireEvent.change(campo, { target: { value: "Divertida Mente" } });
    fireEvent.submit(campo.closest("form")!);
    const [r] = await within(aba).findAllByText((_, el) => el?.tagName === "SPAN" && el.textContent === "Divertida Mente 2" && !!el.closest(".cn-resultado"));
    fireEvent.click(r.closest("button")!);
    expect(await screen.findByText(/1h36/)).toBeTruthy(); // duração chegou na folha
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    await new Promise((ok) => setTimeout(ok, 50));
    expect(store.escritas.filter((k) => k.startsWith("lib-cinema"))).toEqual([]);
  });

  it("desfazer a remoção devolve só aquele título (o +1 ep feito depois fica)", async () => {
    const store = criarStore({ [CHAVE_CINEMA]: [
      { id: "f", tipo: "filme", titulo: "Anora", status: "quero-ver", adicionadoEm: "2026-11-01", sessoes: [] },
      { id: "s", tipo: "serie", titulo: "The Bear", status: "vendo", temporada: 1, episodio: 1, adicionadoEm: "2026-11-01", sessoes: [] },
    ] });
    montar(store);
    const aba = await abrirAbaCinema();
    fireEvent.click(within(aba).getByText("Anora", { selector: ".cn-cap" }).closest("button")!);
    fireEvent.click(await screen.findByRole("button", { name: /tirar da minha lista/i }));
    await waitFor(() => expect((store.dados[CHAVE_CINEMA] as ItemCinema[]).map((i) => i.id)).toEqual(["s"]));
    fireEvent.click(within(aba).getByRole("button", { name: /mais um episódio de the bear/i }));
    await waitFor(() => expect((store.dados[CHAVE_CINEMA] as ItemCinema[])[0].episodio).toBe(2));
    expect(ultimoDesfazer).toBeTruthy();
    act(() => ultimoDesfazer!());
    await waitFor(() => expect((store.dados[CHAVE_CINEMA] as ItemCinema[]).map((i) => i.id)).toEqual(["f", "s"]));
    expect((store.dados[CHAVE_CINEMA] as ItemCinema[])[1].episodio).toBe(2);
  });
});
