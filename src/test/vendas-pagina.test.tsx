/**
 * /vendas (29/10) — a página do dono: sem sessão pede pra entrar; quem não é admin não vê nada (volta pra home) e a
 * página nem chama o painel; o admin vê as 4 abas, as vendas de hoje e o passo a passo de instalar quando não está na
 * Tela de Início.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";

const h = vi.hoisted(() => ({
  sessao: null as null | { user: { id: string } },
  admin: false,
  invocacoes: [] as Array<{ fn: string; body: Record<string, unknown> }>,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: h.sessao } }),
      signInWithPassword: async () => ({ error: null }),
    },
    functions: {
      invoke: async (fn: string, { body }: { body: Record<string, unknown> }) => {
        h.invocacoes.push({ fn, body });
        if (fn === "vendas-painel" && body.aba === "vendas") {
          return { data: { dia: "2026-10-29", itens: [{ hora: "10:30", valor_cents: 9790, origem: "apple", plano: "anual", renovacao: false }], total_cents: 9790, porOrigem: { pix: { n: 0, cents: 0 }, apple: { n: 1, cents: 9790 }, play: { n: 0, cents: 0 } } }, error: null };
        }
        if (fn === "vendas-painel" && body.aba === "dias") {
          const blocos = { site: { vendas: 50, bruto: 995, liquido: 951.2, gasto: 400, gastoComImposto: 460, imposto: 174.13, lucro: 317.07, retorno: 2.07, cor: "verde" }, iphone: { turma: null, testes: 0, pagaram: 2, situacao: "fechada", liquido: 160.6, gasto: 0, gastoComImposto: 0, imposto: 34.27, lucro: 126.33, parcial: false }, android: { vendas: 0, liquido: 0, imposto: 0, lucro: 0 } };
          return { data: { dia: "2026-12-09", desde: "2026-10-28", semEstadoRC: 0, errosMeta: [], total: { vendido: 1190.8, vendas: 52, lucro: 443.4, lucroSite: 317.07, lucroIphone: 126.33, lucroAndroid: 0 }, dias: [
            { dia: "2026-12-08", vendido: 1190.8, vendas: 52, porOrigem: { pix: { n: 50, valor: 995 }, apple: { n: 2, valor: 195.8 }, play: { n: 0, valor: 0 } }, ...blocos, conta: { faturou: 1190.8, taxaSite: 43.8, taxaLojas: 35.2, imposto: 208.4, anuncio: 460, lucro: 443.4 }, lucro: 443.4 },
          ] }, error: null };
        }
        if (fn === "vendas-painel" && body.aba === "turmas") {
          return { data: { dia: "2026-10-29", semEstadoRC: 0, errosMeta: [], turmas: [{ dia: "2026-10-26", situacao: "fecha_hoje", fechaEm: "2026-10-29", testes: 25, pagaram: 5, pctPagaram: 20, recusas: 6, cancelaram: 12, emTeste: 2, outros: 0, mensais: 0, gasto: 240, custoPorTeste: 9.6, liquido: 401.5, retorno: 1.67, cor: "amarelo" }] }, error: null };
        }
        return { data: {}, error: null };
      },
    },
  },
}));
vi.mock("@/lib/admin", () => ({ checkIsAdmin: async () => h.admin }));

import VendasApp from "@/vendas/VendasApp";

beforeEach(() => {
  h.sessao = null; h.admin = false; h.invocacoes = [];
});

describe("/vendas: acesso", () => {
  it("sem sessão: formulário de entrar, nenhum dado", async () => {
    render(<VendasApp />);
    expect(await screen.findByPlaceholderText("Senha")).toBeInTheDocument();
    expect(screen.queryByText("Vendas de hoje")).toBeNull();
    expect(h.invocacoes).toEqual([]);
  });

  it("logado mas NÃO admin: não mostra nada e não chama o painel", async () => {
    h.sessao = { user: { id: "u-qualquer" } };
    const { container } = render(<VendasApp />);
    await waitFor(() => expect(container.querySelector(".v-giro")).toBeNull());
    expect(container.innerHTML).toBe("");
    expect(h.invocacoes).toEqual([]);
  });

  it("admin: 6 abas (02/11: + Dias; Vendas virou Hoje; 09/12: + Mês), vendas de hoje, instrução de instalar fora da Tela de Início; troca de aba busca a aba", async () => {
    h.sessao = { user: { id: "u-dono" } }; h.admin = true;
    render(<VendasApp />);
    expect(await screen.findByText("Vendas de hoje")).toBeInTheDocument();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Hoje", "Mês", "Dias", "Turmas", "Campanhas", "Web"]);
    expect(screen.getAllByText("R$ 97,90").length).toBeGreaterThan(0);
    expect(screen.getByText(/Adicionar à Tela de Início/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Turmas" }));
    expect(await screen.findByText("Turma 26/10")).toBeInTheDocument();
    expect(screen.getByText("1,67×").className).toContain("v-cor-amarelo");
    expect(h.invocacoes.map((i) => i.body.aba)).toEqual(["vendas", "turmas"]);
    // 09/12: a aba Mês pede ao servidor a aba Dias (mesma resposta)
    fireEvent.click(screen.getByRole("tab", { name: "Mês" }));
    await waitFor(() => expect(h.invocacoes.map((i) => i.body.aba)).toEqual(["vendas", "turmas", "dias"]));
    expect(await screen.findByText(/Lucro de dezembro 2026/)).toBeInTheDocument();
    expect(document.querySelector(".v-conta li b")?.textContent).toBe("R$ 1.191");
    // e a aba Dias usa a mesma resposta: não chama o servidor de novo
    fireEvent.click(screen.getByRole("tab", { name: "Dias" }));
    expect(await screen.findByText(/Desde 28\/10/)).toBeInTheDocument();
    expect(h.invocacoes.map((i) => i.body.aba)).toEqual(["vendas", "turmas", "dias"]);
  });
});
