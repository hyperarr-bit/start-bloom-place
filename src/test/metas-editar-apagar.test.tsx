/**
 * Metas (25/09) — chamado do app: "sem querer cliquei o enter quando estava
 * escrevendo uma meta e não consigo mais editar ou apagar". A troca de nome
 * nunca era ligada e a lixeira só aparecia com 2+ metas. E criar a 1ª meta com
 * as etiquetas na tela derrubava a página (hook depois de um return).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { UserDataContext, UserDataContextType } from "@/hooks/use-user-data";
import { GoalsBoardV2 } from "@/components/hiperfoco/GoalsBoardV2";
import { EtiquetasDasMetas } from "@/pages/DesenvolvimentoPessoal";

vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ isSubscribed: true, user: null }) }));

const criarStore = (inicial: Record<string, unknown> = {}) => {
  const dados: Record<string, unknown> = { ...inicial };
  const valor: UserDataContextType = {
    get: <T,>(key: string, fallback: T) => (key in dados ? (dados[key] as T) : fallback),
    set: (key: string, value: unknown) => { dados[key] = value; },
    loaded: true,
    isGuest: true,
    fetchKey: async () => null,
  };
  return { dados, valor };
};
const renderizar = (store: ReturnType<typeof criarStore>) =>
  render(<MemoryRouter><UserDataContext.Provider value={store.valor}><GoalsBoardV2 /></UserDataContext.Provider></MemoryRouter>);
const metas = (store: ReturnType<typeof criarStore>) => (store.dados["goals-board-v2"] ?? []) as Array<{ id: string; title: string }>;

const criarMetaComEnter = (texto: string) => {
  fireEvent.click(screen.getByText(/Nova meta/i));
  const campo = screen.getByPlaceholderText("Nome da meta...");
  fireEvent.change(campo, { target: { value: texto } });
  fireEvent.keyDown(campo, { key: "Enter" });
};

describe("Metas — editar e apagar", () => {
  beforeEach(() => { vi.spyOn(window, "confirm").mockReturnValue(true); });

  it("meta criada sem querer com Enter pode ser renomeada pelo lápis", () => {
    const store = criarStore({ "goals-board-v2": [] });
    renderizar(store);
    criarMetaComEnter("Aprender ingl");
    fireEvent.click(screen.getByRole("button", { name: "Renomear meta" }));
    const nome = screen.getByLabelText("Nome da meta");
    fireEvent.change(nome, { target: { value: "Aprender inglês" } });
    fireEvent.blur(nome);
    expect(metas(store).map((m) => m.title)).toContain("Aprender inglês");
  });

  it("dá pra apagar mesmo sendo a única meta (com confirmação)", () => {
    const store = criarStore({ "goals-board-v2": [] });
    renderizar(store);
    criarMetaComEnter("Meta errad");
    expect(metas(store)).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Apagar meta" }));
    expect(window.confirm).toHaveBeenCalled();
    expect(metas(store)).toHaveLength(0);
    expect(screen.getByText(/Nova meta/i)).toBeInTheDocument(); // voltou pra lista sem quebrar
  });

  it("cancelar a confirmação não apaga", () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    const store = criarStore({ "goals-board-v2": [] });
    renderizar(store);
    criarMetaComEnter("Correr 5 km");
    fireEvent.click(screen.getByRole("button", { name: "Apagar meta" }));
    expect(metas(store)).toHaveLength(1);
  });

  it("nome apagado por inteiro não fica em branco", () => {
    const store = criarStore({ "goals-board-v2": [] });
    renderizar(store);
    criarMetaComEnter("X");
    fireEvent.click(screen.getByRole("button", { name: "Renomear meta" }));
    const nome = screen.getByLabelText("Nome da meta");
    fireEvent.change(nome, { target: { value: "   " } });
    fireEvent.blur(nome);
    expect(metas(store)[0].title).toBe("Minha meta");
  });
});

describe("Etiquetas das metas — 1ª meta não derruba a tela", () => {
  it("sem metas não aparece; quando nasce a 1ª, aparece sem erro de hooks", () => {
    const store = criarStore({ "goals-board-v2": [] });
    const ui = () => <MemoryRouter><UserDataContext.Provider value={store.valor}><EtiquetasDasMetas /></UserDataContext.Provider></MemoryRouter>;
    const { container, rerender } = render(ui());
    expect(container.textContent).toBe("");
    store.dados["goals-board-v2"] = [{ id: "g1", title: "Primeira meta", heroImage: "", referenceImages: [], problems: [], steps: [], notes: "" }];
    expect(() => rerender(ui())).not.toThrow();
    expect(screen.getByText(/Primeira meta/)).toBeInTheDocument();
  });
});

/* (26/12, chamado do Android) "queria tirar a etiqueta de 2026 e criar uma de 2027, mas não estou conseguindo": no celular o ano se
   troca apagando e digitando, e a cada número apagado o campo voltava pra 2026 sozinho. */
describe("Etiquetas das metas — trocar o ano", () => {
  const metaDeDezembro = { id: String(new Date("2026-12-26T12:00:00-03:00").getTime()), title: "Juntar dinheiro" };
  const abrir = () => {
    const store = criarStore({ "goals-board-v2": [metaDeDezembro] });
    render(<UserDataContext.Provider value={store.valor}><EtiquetasDasMetas /></UserDataContext.Provider>);
    fireEvent.click(screen.getByRole("button", { name: "Editar etiquetas de Juntar dinheiro" }));
    return { store, campo: () => screen.getByLabelText("Ano da meta") as HTMLInputElement };
  };
  const digitar = (campo: HTMLInputElement, passos: string[]) => passos.forEach((value) => {
    fireEvent.change(campo, { target: { value } });
    expect(campo.value).toBe(value); // o campo mostra o que a pessoa digitou, sem voltar sozinho
  });
  const ano = (store: ReturnType<typeof criarStore>) =>
    (store.dados["goals-etiquetas"] as Record<string, { ano: number }> | undefined)?.[metaDeDezembro.id]?.ano;

  it("apagar o 6 e digitar 7 troca 2026 por 2027", () => {
    const { store, campo } = abrir();
    expect(campo().value).toBe("2026");
    digitar(campo(), ["202", "2027"]);
    expect(ano(store)).toBe(2027);
    expect(screen.getByText("📅 2027", { selector: "span" })).toBeInTheDocument();
  });

  it("apagar tudo e digitar de novo também", () => {
    const { store, campo } = abrir();
    digitar(campo(), ["202", "20", "2", "", "2", "20", "202", "2027"]);
    expect(ano(store)).toBe(2027);
  });

  it("sair com o ano pela metade volta pro ano que valia, sem gravar", () => {
    const { store, campo } = abrir();
    digitar(campo(), ["202"]);
    fireEvent.blur(campo());
    expect(campo().value).toBe("2026");
    expect(ano(store)).toBeUndefined();
  });
});
