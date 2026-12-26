/**
 * v1029 — PREVISTO: receita/gasto com data DEPOIS de hoje no MÊS CORRENTE não entra no saldo antes do dia
 * (pedido nº 1 de Finanças, 6 clientes). Regra em lib/finance-previsto.
 *
 * Cobre: dia anterior (não conta) · no dia (conta) · mês seguinte (regra antiga, não é previsto) · fuso BRT
 * (23h30 em Brasília = 02h30 UTC do dia seguinte: o "hoje" é o de Brasília) · regra da fatura junto ·
 * previsão do fim do mês conta o previsto · quanto posso gastar reserva o gasto previsto · o selo na lista.
 */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), message: vi.fn(), dismiss: vi.fn() }),
  Toaster: () => null,
}));

import { avisoDePrevisto, ehPrevisto, hojeBRT, separarPrevistos, somaPrevista, somaQueJaConta } from "@/lib/finance-previsto";
import { variaveisDoMes } from "@/lib/finance-fatura";
import { computeDailyBudget, previsaoDoMes } from "@/lib/finance-totals";
import { lerFinancasDoMes } from "@/lib/retrospectiva";
import { IncomeTable } from "@/components/IncomeTable";

/** 20/11/2026 às 10h em Brasília (13h UTC). */
const DIA_20 = new Date("2026-11-20T13:00:00Z");
const salario = { id: "1", description: "Salário", value: 3000, date: "2026-11-30" };
const freela = { id: "2", description: "Freela", value: 500, date: "2026-11-05" };
const deHoje = { id: "3", description: "Pix", value: 100, date: "2026-11-20" };

afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("regra do previsto", () => {
  it("data depois de hoje no mesmo mês é previsto; hoje, passado e mês seguinte não", () => {
    expect(ehPrevisto(salario, DIA_20)).toBe(true);
    expect(ehPrevisto({ date: "2026-11-21" }, DIA_20)).toBe(true);
    expect(ehPrevisto(deHoje, DIA_20)).toBe(false);
    expect(ehPrevisto(freela, DIA_20)).toBe(false);
    expect(ehPrevisto({ date: "2026-12-01" }, DIA_20)).toBe(false); // mês seguinte: regra antiga (planilha do mês)
    expect(ehPrevisto({ date: "" }, DIA_20)).toBe(false);
    expect(ehPrevisto({}, DIA_20)).toBe(false);
    expect(ehPrevisto(null, DIA_20)).toBe(false);
  });

  it("no dia anterior não soma; no dia soma (sem regravar nada)", () => {
    const lista = [salario, freela];
    const dia29 = new Date("2026-11-29T15:00:00Z");
    const dia30 = new Date("2026-11-30T03:00:00Z"); // 00h em Brasília
    expect(somaQueJaConta(lista, dia29)).toBe(500);
    expect(somaPrevista(lista, dia29)).toBe(3000);
    expect(somaQueJaConta(lista, dia30)).toBe(3500);
    expect(somaPrevista(lista, dia30)).toBe(0);
    expect(lista[0]).toEqual({ id: "1", description: "Salário", value: 3000, date: "2026-11-30" });
  });

  it("hoje é o de Brasília: 23h30 de 29/11 em Brasília (02h30 UTC de 30/11) ainda não conta o salário do dia 30", () => {
    const quase = new Date("2026-11-30T02:30:00Z");
    expect(hojeBRT(quase)).toBe("2026-11-29");
    expect(ehPrevisto(salario, quase)).toBe(true);
    expect(hojeBRT(new Date("2026-11-30T03:00:00Z"))).toBe("2026-11-30");
  });

  it("mês que não é o de hoje: nada é previsto (passado já aconteceu; planilha futura é do mês dela)", () => {
    expect(separarPrevistos([salario], DIA_20, "2026-10").previstos).toEqual([]);
    expect(separarPrevistos([{ date: "2026-12-10", value: 1 }], DIA_20, "2026-12").previstos).toEqual([]);
    expect(separarPrevistos([salario], DIA_20, "2026-11").previstos).toEqual([salario]);
  });

  it("aviso do toast", () => {
    expect(avisoDePrevisto(salario, DIA_20)).toBe("Previsto pro dia 30: entra no saldo nesse dia.");
    expect(avisoDePrevisto(deHoje, DIA_20)).toBeNull();
  });
});

describe("gastos variáveis (regra da fatura + previsto)", () => {
  const semCartao = () => undefined;
  const dentista = { id: "d", description: "Dentista", value: 800, date: "2026-11-28", paymentMethod: "pix" };
  const mercado = { id: "m", description: "Mercado", value: 100, date: "2026-11-10", paymentMethod: "pix" };

  it("gasto com data depois de hoje fica fora do total e de noMes, e vai pra previstos", () => {
    const v = variaveisDoMes([mercado, dentista], [], "2026-11", semCartao, DIA_20);
    expect(v.total).toBe(100);
    expect(v.noMes.map((g) => g.id)).toEqual(["m"]);
    expect(v.previstos.map((g) => g.id)).toEqual(["d"]);
    expect(v.totalPrevisto).toBe(800);
  });

  it("no dia, conta", () => {
    const v = variaveisDoMes([mercado, dentista], [], "2026-11", semCartao, new Date("2026-11-28T12:00:00Z"));
    expect(v.total).toBe(900);
    expect(v.previstos).toEqual([]);
  });

  it("crédito adiado pra fatura do mês que vem continua adiado (não vira previsto)", () => {
    const tv = { id: "tv", description: "TV", value: 1000, date: "2026-11-27", paymentMethod: "credito", cardName: "nubank" };
    const cfg = () => ({ closingDay: 25 });
    const v = variaveisDoMes([tv], [], "2026-11", cfg, DIA_20);
    expect(v.adiados.map((g) => g.id)).toEqual(["tv"]);
    expect(v.previstos).toEqual([]);
  });

  it("mês passado (arquivo) não tem previsto", () => {
    const v = variaveisDoMes([{ ...mercado, date: "2026-10-30" }], [], "2026-10", semCartao, DIA_20);
    expect(v.total).toBe(100);
    expect(v.previstos).toEqual([]);
  });
});

describe("saldo atual × projeção", () => {
  it("quanto posso gastar: receita prevista não entra; gasto previsto fica reservado", () => {
    const sem = computeDailyBudget(500, 100, [], [], new Date(2026, 10, 20, 10));
    const com = computeDailyBudget(500, 100, [], [], new Date(2026, 10, 20, 10), 200);
    expect(sem.availableReal).toBe(400);
    expect(com.availableReal).toBe(200);
    expect(com.gastoPrevistoReservado).toBe(200);
    expect(com.currentBalance).toBe(400);
  });

  it("previsão do fim do mês conta o previsto (receita +, gasto −), uma vez, fora do ritmo", () => {
    const base = { totalIncome: 500, monthlyOutflow: 0, fixedExpenses: [], monthlyInstallments: 0, dueDays: [], agora: new Date(2026, 10, 20, 10) };
    expect(previsaoDoMes(base).projectedBalance).toBe(500);
    const p = previsaoDoMes({ ...base, receitaPrevista: 3000, gastoPrevisto: 800 });
    expect(p.projectedBalance).toBe(2700);
    expect(p.dailyVariableRate).toBe(0);
  });
});

describe("retrospectiva / conquistas leem o mês sem os previstos", () => {
  it("lerFinancasDoMes do mês corrente tira receita e gasto previstos", () => {
    const store: Record<string, unknown> = {
      "finance-incomes": [salario, freela],
      "finance-expenses": [{ id: "m", value: 100, date: "2026-11-10" }, { id: "d", value: 800, date: "2026-11-28" }],
    };
    const agora = new Date(2026, 10, 20, 10);
    const f = lerFinancasDoMes(2026, 10, (k) => store[k], "pessoal", agora);
    expect(f.incomes.map((i) => (i as { id: string }).id)).toEqual(["2"]);
    expect(f.expenses.map((i) => (i as { id: string }).id)).toEqual(["m"]);
  });
});

describe("a lista mostra o selo Previsto", () => {
  it("receita do dia 30 tem selo; a do dia 5 não; linha 'desses, previstos'", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(DIA_20);
    render(<IncomeTable incomes={[salario, freela]} setIncomes={() => {}} />);
    expect(screen.getAllByTestId("selo-previsto")).toHaveLength(1);
    expect(screen.getByTestId("total-previsto").textContent).toContain("3.000,00");
  });
});
