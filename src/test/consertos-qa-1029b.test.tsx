/**
 * v1029b (21/11) — os achados do QA da 1.0.29 no Simulador, consertados:
 *   1. Folha do Cinema com o teclado aberto: o "Guardar no diário" ficava atrás do teclado. Agora a folha usa o mesmo
 *      padrão da folha da Tarefa (hooks/use-area-visivel: ancorada acima do teclado, nunca mais alta que a área
 *      visível) e os botões ficam presos no pé (sticky), à vista enquanto se digita o comentário.
 *   2. A página de trás rolava junto (o iPhone rola o documento ao focar o campo): o fundo fica travado enquanto a
 *      folha está aberta e volta pro mesmo lugar ao fechar. E o papel creme da aba vai até o fim da tela (sumiu a
 *      faixa branca no fim do Diário).
 *   3. "Salário de R$ 3.001 entra dia 28" (receita de R$ 3.000,50): sem arredondar, no formato de Finanças.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { textoDaReceitaQueVem } from "@/lib/finance-previsto";
import { travarFundo } from "@/hooks/use-travar-fundo";
import { FolhaDoTitulo, margemDoTopo } from "@/components/cinema/FolhaDoTitulo";
import type { ItemCinema } from "@/lib/cinema/dados";
import { instalarTecladoIphone } from "./helpers/teclado-iphone";

afterEach(() => { cleanup(); document.body.removeAttribute("style"); document.body.removeAttribute("data-fundo-travado"); });

describe("3 · salário previsto com centavos", () => {
  const base = { descricao: "salario", dia: 28, quantas: 1 };
  it("R$ 3.000,50 aparece com os centavos (não 'R$ 3.001')", () => {
    const t = textoDaReceitaQueVem({ ...base, valor: 3000.5, total: 3000.5 });
    expect(t).toContain("Salario de R$ 3.000,50 entra dia 28");
    expect(t).not.toContain("3.001");
  });
  it("valor redondo fica sem casas, como no resto de Finanças", () => {
    expect(textoDaReceitaQueVem({ ...base, valor: 3000, total: 3000 })).toContain("de R$ 3.000 entra dia 28");
  });
  it("o 'e mais R$ X previstos' também mantém os centavos", () => {
    const t = textoDaReceitaQueVem({ ...base, valor: 3000, total: 3250.75, quantas: 2 });
    expect(t).toContain("(e mais R$ 250,75 previstos)");
  });
});

describe("2 · a página de trás travada com a folha aberta", () => {
  it("travarFundo prende o body onde estava e devolve tudo (e a rolagem) ao soltar", () => {
    Object.defineProperty(window, "scrollY", { configurable: true, value: 420 });
    const rolar = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const soltar = travarFundo();
    expect(document.body.style.position).toBe("fixed");
    expect(document.body.style.top).toBe("-420px");
    expect(document.body.hasAttribute("data-fundo-travado")).toBe(true);
    soltar();
    expect(document.body.style.position).toBe("");
    expect(document.body.style.top).toBe("");
    expect(document.body.hasAttribute("data-fundo-travado")).toBe(false);
    expect(rolar).toHaveBeenCalledWith(0, 420);
    rolar.mockRestore();
    delete (window as unknown as Record<string, unknown>).scrollY;
  });
  it("o papel creme da aba Cinema se estende até o fim da tela (sem faixa branca) sem mudar a rolagem", () => {
    const css = readFileSync(resolve(__dirname, "../components/cinema/cinema.css"), "utf8");
    const aba = readFileSync(resolve(__dirname, "../components/cinema/AbaCinema.tsx"), "utf8");
    expect(aba).toMatch(/className="tema-cinema cn-aba /);
    expect(css).toMatch(/\.tema-cinema\.cn-aba \{ box-shadow: 0 50vh 0 50vh var\(--cn-papel\); clip-path: inset\(-40px 0 -100vh 0\); \}/);
  });
});

const filme: ItemCinema = {
  id: "c1", tipo: "filme", titulo: "Divertida Mente 2", ano: 2024, duracaoMin: 96, fonte: "wp:Divertida Mente 2",
  status: "quero-ver", adicionadoEm: "2026-11-21", sessoes: [],
};
const montar = () => render(
  <FolhaDoTitulo item={filme} novo noTop4={false} top4Cheio={false} onFechar={() => {}} onSalvar={() => {}} onRemover={() => {}} onAlternarTop4={() => {}} onApagarSessao={() => {}} />,
);

describe("1 · folha do Cinema com o teclado do iPhone aberto", () => {
  it("o 'Guardar no diário' fica preso no pé da folha (sticky), junto com o Cancelar", () => {
    montar();
    fireEvent.click(screen.getByRole("button", { name: /Já assisti/ }));
    const pe = screen.getByTestId("cinema-form-pe");
    expect(pe.className).toMatch(/\bsticky\b/);
    expect(pe.className).toMatch(/\bbottom-0\b/);
    expect(pe.textContent).toContain("Guardar no diário");
    expect(pe.textContent).toContain("Cancelar");
  });
  it("com o teclado no comentário, a folha se ancora acima dele e cabe na área visível; ao fechar, volta", () => {
    const t = instalarTecladoIphone({ alturaTela: 844, alturaTeclado: 336 });
    try {
      montar();
      fireEvent.click(screen.getByRole("button", { name: /Já assisti/ }));
      const folha = screen.getByTestId("cinema-folha");
      expect(folha.hasAttribute("data-teclado")).toBe(false);
      t.abrir(screen.getByLabelText(/Comentário curto/));
      expect(folha.getAttribute("data-teclado")).toBe("1");
      expect(folha.style.bottom).toBe("336px");
      expect(parseFloat(folha.style.maxHeight)).toBeLessThanOrEqual(844 - 336);
      t.soltarFoco();
      t.assentar();
      expect(folha.hasAttribute("data-teclado")).toBe(false);
      expect(folha.style.bottom).toBe("");
    } finally { t.desinstalar(); }
  });
  it("enquanto a folha está aberta o fundo fica travado; ao desmontar, solta", () => {
    const { unmount } = montar();
    expect(document.body.hasAttribute("data-fundo-travado")).toBe(true);
    unmount();
    expect(document.body.hasAttribute("data-fundo-travado")).toBe(false);
  });
  it("com o iPhone arrastando a área visível, a folha guarda a área segura do topo (não vai pra baixo do relógio)", () => {
    document.documentElement.style.setProperty("--app-safe-top", "54px");
    try {
      expect(margemDoTopo(0)).toBe(8);
      expect(margemDoTopo(120)).toBe(8 + 54);
    } finally { document.documentElement.style.removeProperty("--app-safe-top"); }
  });
  it("o campo em foco volta pra vista ACIMA dos botões presos (scroll-margin + rolagem quando a folha encolhe)", () => {
    const css = readFileSync(resolve(__dirname, "../components/cinema/cinema.css"), "utf8");
    expect(css).toMatch(/\.tema-cinema \.cn-form \.cn-campo \{ scroll-margin-bottom: 80px; \}/);
    vi.useFakeTimers();
    const rolou = vi.fn();
    const antes = (HTMLElement.prototype as unknown as { scrollIntoView?: unknown }).scrollIntoView;
    (HTMLElement.prototype as unknown as { scrollIntoView: unknown }).scrollIntoView = function (this: HTMLElement) { rolou(this.id); };
    const t = instalarTecladoIphone({ alturaTela: 844, alturaTeclado: 336 });
    try {
      montar();
      fireEvent.click(screen.getByRole("button", { name: /Já assisti/ }));
      t.abrir(screen.getByLabelText(/Comentário curto/));
      vi.advanceTimersByTime(400);
      expect(rolou).toHaveBeenCalledWith("cn-coment");
    } finally {
      t.desinstalar(); vi.useRealTimers();
      (HTMLElement.prototype as unknown as { scrollIntoView: unknown }).scrollIntoView = antes;
    }
  });
});
