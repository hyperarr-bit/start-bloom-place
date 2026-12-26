/**
 * v1029 — B: AVISO DO FECHAMENTO no lançamento no crédito (7 clientes: "por que a compra não caiu na fatura do mês
 * seguinte?" — não tinham configurado o fechamento). C: "Gerenciar categorias" no fim do seletor de categoria.
 *
 * Rodar com: TZ=America/Sao_Paulo npx vitest run src/test/fechamento-e-categorias-1029.test.tsx
 */
process.env.TZ = "America/Sao_Paulo";

import React, { useState } from "react";
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { UserDataContext, type UserDataContextType } from "@/hooks/use-user-data";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({ user: { id: "u-1029" }, session: null, loading: false, isSubscribed: true, subLoaded: true }),
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
}));

import { ExpenseTable } from "@/components/ExpenseTable";
import { NOVO_PARCELAMENTO_EVENT, type NovoParcelamentoDetalhe } from "@/components/InstallmentTracker";
import { CategorySelect } from "@/components/finance/CategorySelect";

type Gasto = { id: string; description: string; category: string; value: number; date: string; paymentMethod: string; cardName?: string };

const criarStore = (inicial: Record<string, unknown> = {}) => {
  const dados: Record<string, unknown> = { ...inicial };
  const valor: UserDataContextType = {
    get: <T,>(k: string, fb: T): T => (k in dados ? (dados[k] as T) : fb),
    set: (k: string, v: unknown) => { dados[k] = v; },
    loaded: true,
    isGuest: true,
    fetchKey: async () => null,
  };
  return { dados, valor };
};

const Planilha = ({ controle }: { controle: { lista: Gasto[] } }) => {
  const [lista, setLista] = useState<Gasto[]>([]);
  controle.lista = lista;
  return <ExpenseTable expenses={lista} setExpenses={(l) => setLista(l as Gasto[])} />;
};

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
});
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 10, 20, 10)); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const combo = (texto: string) => {
  const c = screen.getAllByRole("combobox").find((el) => el.textContent?.trim() === texto);
  if (!c) throw new Error(`combobox "${texto}" não está na tela`);
  return c;
};
const escolher = async (texto: string, opcao: RegExp | string) => {
  fireEvent.keyDown(combo(texto), { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("option", { name: opcao }));
};

const lancar = async (store: ReturnType<typeof criarStore>, pagamento: string, cartao?: string) => {
  const controle = { lista: [] as Gasto[] };
  render(<UserDataContext.Provider value={store.valor}><Planilha controle={controle} /></UserDataContext.Provider>);
  fireEvent.change(screen.getByPlaceholderText("+ Novo gasto"), { target: { value: "Tênis" } });
  fireEvent.change(screen.getByPlaceholderText("Valor"), { target: { value: "300" } });
  if (screen.queryByRole("button", { name: /Mais opções/ })) fireEvent.click(screen.getByRole("button", { name: /Mais opções/ }));
  await escolher("Pagamento", pagamento);
  if (cartao) await escolher("Cartão", cartao);
  fireEvent.click(screen.getByRole("button", { name: "Adicionar gasto" }));
  return controle;
};

describe("B · aviso do fechamento", () => {
  it("crédito num cartão SEM fechamento: lança (não bloqueia) e mostra a linha com 'Configurar fechamento'", async () => {
    const store = criarStore();
    const c = await lancar(store, "Cartão de Crédito", "Nubank");
    expect(c.lista).toHaveLength(1);
    const aviso = screen.getByTestId("aviso-fechamento");
    expect(aviso.textContent).toContain("Nubank sem dia de fechamento: a compra conta neste mês.");
    // o atalho abre a configuração do cartão ali mesmo; salvar grava e o aviso some
    fireEvent.click(within(aviso).getByTestId("configurar-fechamento"));
    fireEvent.change(screen.getByLabelText(/fecha dia/), { target: { value: "25" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar fechamento e vencimento" }));
    expect((store.dados["finance-card-config"] as Record<string, { closingDay?: number }>).nubank.closingDay).toBe(25);
    expect(screen.queryByTestId("aviso-fechamento")).toBeNull();
  });

  it("o atalho abre a edição com o NOME do cartão (rodada 2)", async () => {
    await lancar(criarStore(), "Cartão de Crédito", "Nubank");
    fireEvent.click(screen.getByTestId("configurar-fechamento"));
    expect(screen.getByTestId("cartao-config-nome").textContent).toBe("Nubank");
  });

  it("compra PARCELADA no crédito, cartão sem fechamento: mesmo aviso, falando da 1ª parcela", async () => {
    const ouvir = (e: Event) => { (e as CustomEvent<NovoParcelamentoDetalhe>).detail.handled = true; };
    window.addEventListener(NOVO_PARCELAMENTO_EVENT, ouvir);
    render(<UserDataContext.Provider value={criarStore().valor}><Planilha controle={{ lista: [] }} /></UserDataContext.Provider>);
    fireEvent.change(screen.getByPlaceholderText("+ Novo gasto"), { target: { value: "Celular" } });
    fireEvent.change(screen.getByPlaceholderText("Valor"), { target: { value: "1200" } });
    fireEvent.click(screen.getByRole("button", { name: /Parcelar/ }));
    fireEvent.change(screen.getByPlaceholderText("Ex: 10"), { target: { value: "10" } });
    await escolher("Cartão", "Nubank");
    fireEvent.click(screen.getByRole("button", { name: "Adicionar compra parcelada" }));
    window.removeEventListener(NOVO_PARCELAMENTO_EVENT, ouvir);
    expect(screen.getByTestId("aviso-fechamento").textContent).toContain("Nubank sem dia de fechamento: a 1ª parcela conta neste mês.");
  });

  it("o X fecha o aviso", async () => {
    await lancar(criarStore(), "Cartão de Crédito", "Nubank");
    fireEvent.click(screen.getByRole("button", { name: "Fechar aviso" }));
    expect(screen.queryByTestId("aviso-fechamento")).toBeNull();
  });

  it("cartão COM fechamento, ou com 'conta no mês do vencimento': sem aviso", async () => {
    await lancar(criarStore({ "finance-card-config": { nubank: { closingDay: 25 } } }), "Cartão de Crédito", "Nubank");
    expect(screen.queryByTestId("aviso-fechamento")).toBeNull();
    cleanup();
    await lancar(criarStore({ "finance-card-config": { nubank: { dueDay: 5, mesDoVencimento: true } } }), "Cartão de Crédito", "Nubank");
    expect(screen.queryByTestId("aviso-fechamento")).toBeNull();
  });

  it("débito e Pix: sem aviso", async () => {
    await lancar(criarStore(), "Cartão de Débito", "Nubank");
    expect(screen.queryByTestId("aviso-fechamento")).toBeNull();
    cleanup();
    await lancar(criarStore(), "Pix");
    expect(screen.queryByTestId("aviso-fechamento")).toBeNull();
  });
});

describe("C · Gerenciar categorias no seletor", () => {
  const Seletor = () => {
    const [v, setV] = useState("");
    return <CategorySelect kind="variable" value={v} onValueChange={setV} />;
  };

  it("o último item abre a lista das categorias dela; renomear e excluir funcionam (a mesma lógica da aba Limites)", async () => {
    const store = criarStore({ "finance-custom-categories": [{ value: "c_jogos", label: "Jogos", palette: 0 }] });
    render(<UserDataContext.Provider value={store.valor}><Seletor /></UserDataContext.Provider>);
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "ArrowDown" });
    const opcoes = await screen.findAllByRole("option");
    expect(opcoes[opcoes.length - 1].textContent).toBe("Gerenciar categorias");
    fireEvent.click(opcoes[opcoes.length - 1]);
    const lista = await screen.findByTestId("lista-categorias-personalizadas");
    expect(lista.textContent).toContain("Jogos");
    fireEvent.click(within(lista).getByRole("button", { name: "Excluir Jogos" }));
    // excluir = arquivar (os gastos antigos seguem com o nome), como na aba Limites
    expect(store.dados["finance-custom-categories"]).toEqual([{ value: "c_jogos", label: "Jogos", palette: 0, archived: true }]);
  });

  it("sem categoria criada: diz isso e oferece criar", async () => {
    render(<UserDataContext.Provider value={criarStore().valor}><Seletor /></UserDataContext.Provider>);
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: "Gerenciar categorias" }));
    expect(await screen.findByText(/ainda não criou nenhuma categoria/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Criar categoria" }));
    expect(await screen.findByText("Nova categoria")).toBeTruthy();
  });
});
