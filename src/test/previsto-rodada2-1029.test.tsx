/**
 * v1029 rodada 2 (crítica independente): desejos = Dashboard; só salário previsto; "+ previstos" nos cards; selo
 * nas últimas transações; CSV com a prevista.
 *
 * Rodar com: TZ=America/Sao_Paulo npx vitest run src/test/previsto-rodada2-1029.test.tsx
 */
process.env.TZ = "America/Sao_Paulo";

import React, { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

const UID = "u-previsto-r2";
vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({ user: { id: "u-previsto-r2", created_at: "2026-10-01T00:00:00.000Z" }, session: null, loading: false, isSubscribed: true, subLoaded: true }),
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: vi.fn(async () => ({ data: null, error: null })) },
    auth: { getUser: async () => ({ data: { user: null } }), getSession: async () => ({ data: { session: null } }) },
    from: () => {
      const q: any = {
        select: () => q, eq: () => q, in: () => q, order: () => q, limit: () => q, gte: () => q, lte: () => q,
        maybeSingle: async () => ({ data: null, error: null }), single: async () => ({ data: null, error: null }),
        insert: async () => ({ data: null, error: null }), upsert: async () => ({ data: null, error: null }),
        update: () => q, delete: () => q, then: (r: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(r),
      };
      return q;
    },
    rpc: async () => ({ data: null, error: null }),
  },
}));
vi.mock("@/lib/analytics", async (orig) => ({
  ...(await orig<typeof import("@/lib/analytics")>()),
  trackEvent: vi.fn(),
  trackEventBeacon: vi.fn(),
}));
vi.mock("@/lib/avaliacao", async (orig) => ({
  ...(await orig<typeof import("@/lib/avaliacao")>()),
  pedirAvaliacaoSePuder: vi.fn(async () => false),
}));

import { UserDataContext, type UserDataContextType } from "@/hooks/use-user-data";
import { previsaoDoMes } from "@/lib/finance-totals";
import { previsaoDoMes as previsaoDaWishlist } from "@/components/WishlistItems";
import { montarCSV } from "@/components/Reports";
import { PodeGastarCompacto } from "@/components/finance/PodeGastarCompacto";
import Index from "@/pages/Index";

const hoje = new Date(2026, 10, 20, 10); // 20/11/2026
const lsKey = (k: string) => `u:${UID}:${k}`;

/* ── provider de mentira: store em memória (o que o Index e a Home leem) ── */
const Provedor = ({ inicial, loaded = true, children }: { inicial: Record<string, unknown>; loaded?: boolean; children?: ReactNode }) => {
  const [store, setStore] = useState<Record<string, unknown>>(() => ({ ...inicial }));
  const ref = useRef<Record<string, unknown>>({ ...inicial });
  const getS = useCallback(<T,>(k: string, fb: T): T => (k in store ? (store[k] as T) : fb), [store]);
  const set = useCallback((k: string, v: unknown) => {
    ref.current = { ...ref.current, [k]: v };
    localStorage.setItem(lsKey(k), JSON.stringify(v));
    setStore((prev) => ({ ...prev, [k]: v }));
  }, []);
  const valor = useMemo<UserDataContextType>(
    () => ({ get: getS, set, loaded, isGuest: false, fetchKey: async () => null }), [getS, set, loaded],
  );
  return <UserDataContext.Provider value={valor}>{children}</UserDataContext.Provider>;
};

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  (Element.prototype as unknown as { scrollTo: () => void }).scrollTo = () => {}; // o chat do Pergunte ao CORE rola sozinho
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  if (!("ResizeObserver" in window)) {
    class ResizeObserverStub { observe() {} unobserve() {} disconnect() {} }
    Object.defineProperty(window, "ResizeObserver", { writable: true, value: ResizeObserverStub });
    Object.defineProperty(globalThis, "ResizeObserver", { writable: true, value: ResizeObserverStub });
  }
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(hoje);
  localStorage.clear();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });


const abrirIndex = (inicial: Record<string, unknown>) => {
  localStorage.clear();
  for (const [k, v] of Object.entries(inicial)) localStorage.setItem(lsKey(k), JSON.stringify(v));
  return render(
    <MemoryRouter initialEntries={["/financas"]}>
      <Provedor inicial={inicial} loaded={false}>
        <Routes><Route path="/financas" element={<Index />} /></Routes>
      </Provedor>
    </MemoryRouter>,
  );
};


const salario30 = { id: "sal", description: "Salário", value: 3000, date: "2026-11-30" };
const mercado = { id: "m", description: "Mercado", category: "alimentacao", value: 200, date: "2026-11-20", paymentMethod: "pix" };
const dentista = { id: "d", description: "Dentista", category: "saude", value: 150, date: "2026-11-28", paymentMethod: "pix" };

describe("v1029 r2 · lista de desejos = Dashboard na previsão do fim do mês", () => {
  it("dia 10, gasto previsto de R$ 2.000: as duas telas dão o mesmo saldo (o previsto entra 1 vez, não vira ritmo)", () => {
    const dia10 = new Date(2026, 10, 10, 12);
    const dash = previsaoDoMes({ totalIncome: 3000, monthlyOutflow: 300, fixedExpenses: [], monthlyInstallments: 0, dueDays: [], agora: dia10, receitaPrevista: 500, gastoPrevisto: 2000 });
    const desejos = previsaoDaWishlist(3000 + 500, 300, 0, [], [], dia10, 0, 2000);
    expect(desejos.saldoProjetado).toBeCloseTo(dash.projectedBalance, 6);
    expect(dash.projectedBalance).toBeCloseTo(3500 - 300 - 30 * 20 - 2000, 6);
  });
});

describe("v1029 r2 · só o salário previsto (dia 20, salário do dia 30)", () => {
  it("Dashboard: diz quando o salário entra, não pede 'anotar renda', não acusa despesa > renda; '+ previstos' nos cards; selo nas últimas transações", async () => {
    abrirIndex({ "finance-incomes": [salario30], "finance-expenses": [mercado, dentista], "spotlight-done-financas": "true" });
    const card = await screen.findByTestId("pode-gastar-previsto");
    expect(card.textContent).toContain("Salário de R$ 3.000 entra dia 30");
    expect(screen.queryByTestId("pode-gastar-vazio")).toBeNull();
    expect(document.body.textContent).not.toMatch(/despesas estão maiores que sua renda/);
    expect(screen.getByTestId("receitas-previstas").textContent).toBe("+ R$ 3.000 previstos");
    expect(screen.getByTestId("despesas-previstas").textContent).toBe("+ R$ 150 previstos");
    expect(screen.getAllByTestId("selo-previsto").length).toBeGreaterThanOrEqual(1);
  });

  it("Pergunte ao CORE: 'Quanto posso gastar hoje?' fala da receita prevista, não 'não vi nenhuma receita'", async () => {
    abrirIndex({ "finance-incomes": [salario30], "finance-expenses": [mercado], "spotlight-done-financas": "true" });
    fireEvent.click(screen.getByRole("button", { name: "Pergunte ao CORE" }));
    fireEvent.click(screen.getByText(/Quanto posso gastar hoje\?/));
    const resp = await screen.findByText(/está prevista pra mais pra frente/, {}, { timeout: 3000 });
    expect(resp.textContent).toMatch(/R\$ 3\.000/);
    expect(document.body.textContent).not.toMatch(/Ainda não vi nenhuma receita/);
  });

  it("PodeGastarCompacto: o mesmo texto no lugar do vazio", () => {
    render(<PodeGastarCompacto totalIncome={0} totalExpenses={200} dueDays={[]} fixedExpenses={[]} incomes={[salario30]} onVerNoPainel={() => {}} onAnotarRenda={() => {}} agora={hoje} />);
    expect(screen.getByTestId("pode-gastar-compacto-previsto").textContent).toContain("Salário de R$ 3.000 entra dia 30");
  });
});

describe("v1029 r2 · CSV do relatório leva a receita prevista, marcada", () => {
  it("linha '(prevista)', TOTAL = o que já entrou, PREVISTAS à parte", () => {
    const csv = montarCSV("incomes", [{ id: "f", description: "Freela", value: 500, date: "2026-11-05" }, salario30], [], (c) => c, hoje);
    expect(csv).toContain('"Freela";500,00;05/11/2026');
    expect(csv).toContain('"Salário (prevista)";3000,00;30/11/2026');
    expect(csv).toContain("TOTAL;500,00;");
    expect(csv).toContain("PREVISTAS;3000,00;");
  });
});
