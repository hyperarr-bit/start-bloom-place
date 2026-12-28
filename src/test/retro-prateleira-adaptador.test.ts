/**
 * A PRATELEIRA (22/12) — o adaptador: do que o app guarda no aparelho → o contrato de prateleira/tipos.ts.
 *
 *  1. MÊS FRIO: antes da virada = depois dela. A virada daqui é a DE VERDADE (use-virada-do-mes rodando num provedor),
 *     comparada chave por chave com a que o adaptador faz só na leitura, em contas escritas à mão e em 80 sorteadas.
 *  2. O MESMO NÚMERO DE HOJE em pouco uso, no azul, % que sobrou, meses seguidos e entrou/saiu/sobrou.
 *  3. O DIA DO FATO: o gasto de dezembro anotado em janeiro.
 *  4. EMPRESA separada do pessoal.
 *  5. O FORMATO DO MÊS: 28, 29 e 31 dias; quem começou no dia 20; o mês que ainda não acabou.
 *  6. CADA ÁREA: com dado, sem dado e no limite.
 *  7. O ANO.
 *  8. O QUE NÃO PODE ACONTECER: privado na saída, null virar zero, a conta da pessoa mudar.
 *  9. O MOTOR DE VERDADE lê tudo que sai daqui, e o número que cada tela escreve é o do dado.
 * Contas de mentira, sem rede.
 */
process.env.TZ = "America/Sao_Paulo";

import { createElement, useCallback, useMemo, useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";

vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({ user: { id: "u-prateleira" }, session: null, loading: false, isSubscribed: true, subLoaded: true }),
  AuthProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: vi.fn() }, auth: { getUser: async () => ({ data: { user: null } }), getSession: async () => ({ data: { session: null } }) }, from: () => ({ insert: async () => ({}), upsert: async () => ({}), select: () => ({ eq: async () => ({ data: [] }) }) }) },
}));
vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<typeof import("@/lib/analytics")>()), trackEvent: vi.fn(), trackEventBeacon: vi.fn() }));

import { UserDataContext, type UserDataContextType } from "@/hooks/use-user-data";
import { useViradaDoMes } from "@/hooks/use-virada-do-mes";
import { CORES_DOS_HABITOS, COR_DOS_OUTROS_HABITOS, PAUSA_MINIMA_DA_VOLTA, leitorDepoisDaVirada, montarDadosDaPrateleira, type OpcoesDaPrateleira } from "@/components/compartilhar/prateleira/adaptador";
import { motor } from "@/components/compartilhar/prateleira/motor-embutido";
import type { DadosDaPrateleira, MesDaPrateleira } from "@/components/compartilhar/prateleira/tipos";
import { avaliarFinancas, montarRetroOutubro } from "@/components/compartilhar/retro-outubro-dados";
import { diaDoMes, diasNoMes } from "@/components/compartilhar/textos";
import type { DadosAzul } from "@/components/compartilhar/tipos";
import { esquecerPerfis } from "@/lib/finance-perfil";
import { lerFinancasDoMes, type Leitor } from "@/lib/retrospectiva";
import { localDayKey } from "@/lib/utils";
import { chaveArquivada } from "@/lib/virada-do-mes";
import * as exemplos from "@/pages/dev/retro-outubro-exemplo";

/* ------------------------------------------------------------------ ferramentas */

type Conta = Record<string, unknown>;
const em = (a: number, m: number, d: number, h = 12) => new Date(a, m - 1, d, h);
/** a notificação do dia 1º */
const DIA_1 = em(2027, 1, 1, 10);
const dk = (m: number, d: number, a = 2026) => diaDoMes(a, m - 1, d);
const dez = (d: number) => dk(12, d);
const de = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const porDia = <T,>(dias: number[], v: T, m = 12, a = 2026): Record<string, T> => Object.fromEntries(dias.map((d) => [dk(m, d, a), v]));

/** O id que o app grava: o Date.now() da hora em que a pessoa anotou. */
let vez = 0;
const nascido = (m: number, d: number, a = 2026) => String(em(a, m, d).getTime() + ++vez);
type Extra = Record<string, unknown>;
const gasto = (m: number, d: number, category = "outros", extra: Extra = {}) => ({ id: nascido(m, d), date: dk(m, d), value: 10, category, description: "gasto", ...extra });
const entrada = (m: number, d: number, value: number, extra: Extra = {}) => ({ id: nascido(m, d), date: dk(m, d), value, category: "salario", description: "entrada", ...extra });
const gastos = (category: string, quantos: number, dia = 1) => de(dia, dia + quantos - 1).map((d) => gasto(12, d, category));

const leitorDe = (s: Conta): Leitor => (k) => s[k];
/** A conta chega congelada até o fundo: quem tentar mudar alguma coisa dela quebra o teste. */
const congelar = <T,>(v: T): T => { if (v && typeof v === "object" && !Object.isFrozen(v)) { Object.freeze(v); Object.values(v).forEach(congelar); } return v; };
type Opcoes = Partial<OpcoesDaPrateleira>;
const montar = (s: Conta, o: Opcoes = {}): DadosDaPrateleira | null => {
  const opts = { ano: 2026, mesIdx: 11, agora: DIA_1, ...o };
  vi.setSystemTime(opts.agora);
  const d = montarDadosDaPrateleira(leitorDe(congelar(s)), opts);
  if (d) confereContrato(d);
  return d;
};
const mes = (s: Conta, o: Opcoes = {}): MesDaPrateleira => montar(s, o)!.mes;

/** O que vale em QUALQUER saída: dia é do mês, em ordem, sem repetir e está nos dias com registro; área sem nada é null. */
function confereContrato(d: DadosDaPrateleira) {
  expect(JSON.parse(JSON.stringify(d))).toStrictEqual(d); // nada de NaN, undefined, Map ou Date
  for (const m of [d.mes, ...(d.ano?.meses ?? []).map((x) => x.dados)]) {
    expect(m.diasNoMes).toBe(diasNoMes(m.ano, m.mesIdx));
    expect(m.diasComRegistro).toBe(m.dias.length);
    expect(m.registros).toBeGreaterThanOrEqual(m.dias.length);
    const listas: [string, number[] | null | undefined][] = [
      ["dias", m.dias], ["financas", m.financas?.dias], ["treino", m.treino?.dias], ["rotina", m.rotina?.diasComHabito], ["campeao", m.rotina?.habitoCampeao?.dias],
      ["livros", m.leitura?.livros.length ? [...new Set(m.leitura.livros.map((l) => l.dia))] : null], ["lendo", m.leitura?.lendo?.dias], ["leitura", m.leitura?.dias],
      ["foco", m.foco && Object.keys(m.foco.minutosPorDia).map(Number)], ["dieta", m.dieta?.dias], ["ritual", m.ritual?.manhas],
      ["semGastar", m.semGastar?.dias], ["guardei", m.guardei?.dias], ["skincare", m.skincare?.dias], ["estudos", m.estudos?.dias], ["pet", m.pet?.dias], ["momentos", m.momentos?.dias],
    ];
    for (const [area, dias] of listas) {
      if (dias == null) continue;
      expect([area, dias.length > 0]).toEqual([area, true]); // null nunca vira lista vazia
      expect([area, dias]).toEqual([area, [...new Set(dias)].filter((x) => Number.isInteger(x) && x >= 1 && x <= m.diasNoMes).sort((a, b) => a - b)]);
      expect([area, dias.filter((x) => !m.dias.includes(x))]).toEqual([area, []]);
    }
    for (const dias of [m.sono?.noitesNaMeta, m.pet?.passeios]) if (dias) expect(dias.filter((x) => !m.dias.includes(x))).toEqual([]);
    if (m.financas) expect(m.financas.gastos + m.financas.entradas).toBe(m.financas.lancamentos);
    if (m.rotina) expect(Object.values(m.rotina.marcasPorDia).flat().length).toBe(m.rotina.habitosFeitos);
    if (m.agua) expect(m.agua.fracaoPorDia).toHaveLength(m.diasNoMes);
    if (m.contas) expect(m.contas.pagas > 0 && m.contas.pagas <= m.contas.total).toBe(true);
    expect(m.limites?.length ?? null).toBe(m.limitesNomes?.length ?? null);
    if (m.campea) expect(m.categorias![0]).toEqual(m.campea);
    if (m.voltou) expect([m.poucoUso, m.dias.includes(m.voltou.dia), m.dias.filter((x) => x < m.voltou!.dia && x >= m.voltou!.dia - PAUSA_MINIMA_DA_VOLTA)]).toEqual([false, true, []]);
  }
}

/** A VIRADA DE VERDADE: abre o app com esta conta, neste dia, e devolve a conta como o hook deixou. */
const UID = "u-prateleira";
function depoisDaVirada(s: Conta, agora: Date): Conta {
  vi.setSystemTime(agora);
  localStorage.clear();
  for (const [k, v] of Object.entries(s)) localStorage.setItem(`u:${UID}:${k}`, JSON.stringify(v));
  let conta = { ...s };
  const Provedor = ({ children }: { children?: ReactNode }) => {
    const [store, setStore] = useState<Conta>(s);
    const get = useCallback(<T,>(k: string, padrao: T): T => (k in store ? (store[k] as T) : padrao), [store]);
    const set = useCallback((k: string, v: unknown) => {
      conta = { ...conta, [k]: v };
      localStorage.setItem(`u:${UID}:${k}`, JSON.stringify(v));
      setStore((x) => ({ ...x, [k]: v }));
    }, []);
    const valor = useMemo(() => ({ get, set, loaded: true, isGuest: false, fetchKey: async () => null }) as UserDataContextType, [get, set]);
    return createElement(UserDataContext.Provider, { value: valor }, children);
  };
  const App = () => { useViradaDoMes(); return null; };
  render(createElement(Provedor, null, createElement(App)));
  cleanup();
  return JSON.parse(JSON.stringify(conta));
}

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); esquecerPerfis(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

/* ------------------------------------------------------------------ a conta cheia, em 31/12 (antes da virada) */

const ALUGUEL = { id: nascido(8, 3), description: "SEGREDO aluguel", value: 900, day: 5, category: "moradia" };
/** custo fixo sem dia de vencimento: o ✓ dele é o carimbo do mês */
const INTERNET = { id: nascido(8, 4), description: "SEGREDO internet", value: 100, category: "internet_telefone", pagoEm: "2026-12" };
const CELULAR = { id: nascido(10, 3), description: "SEGREDO celular", totalValue: 1200, installmentValue: 100, paidInstallments: 2, totalInstallments: 12, cardName: "nubank", category: "eletronicos", date: dk(10, 3), startMonth: "2026-12", parcelaDoMes: 3 };
const mesAzul = (m: number) => ({
  [chaveArquivada(2026, m - 1, "incomes")]: [entrada(m, 5, 1000)],
  [chaveArquivada(2026, m - 1, "expenses")]: [2, 5, 9, 13, 17, 21].map((d) => gasto(m, d, "mercado", { value: 50 })),
});
const CHEIA: Conta = {
  "core-user-name": "Carol <b>",
  "finance-perfil-ativo": "pessoal",
  "finance-incomes": [entrada(12, 5, 3000, { description: "SEGREDO salário" })],
  "finance-expenses": [
    ...[2, 4, 9, 20, 26].map((d) => gasto(12, d, "delivery", { description: "SEGREDO pizza" })), ...[7, 15, 29].map((d) => gasto(12, d, "mercado")),
    gasto(12, 11, "saude"), gasto(12, 13, "lazer"), gasto(12, 18, "entretenimento"), gasto(12, 22, "lazer"),
  ],
  "finance-fixed-expenses": [ALUGUEL, INTERNET],
  "finance-fixed-expenses-mes": "2026-12",
  "finance-dueDays": [
    { day: 5, color: "yellow", bills: [{ id: `fx-${ALUGUEL.id}`, name: "SEGREDO aluguel", paid: true, value: 900, fixedId: ALUGUEL.id }] },
    { day: 10, color: "slate", bills: [{ id: nascido(9, 2), name: "SEGREDO IPTU", paid: true, value: 80 }, { id: nascido(9, 3), name: "SEGREDO curso", paid: false }] },
  ],
  "finance-dueDays-mes": "2026-12",
  "finance-installments": [CELULAR],
  "finance-card-config": { nubank: { dueDay: 5 } },
  "finance-faturas-pagas": { "2026-12:nubank": true },
  "finance-category-budgets": { delivery: 62.5, mercado: 25, lazer: 100 },
  ...mesAzul(10), ...mesAzul(11),
  "finance-sem-gasto": { [dez(3)]: true, [dez(7)]: true, [dez(10)]: true, [dez(12)]: false },
  "conquistas-acoes-caderno": { poupar: [dk(11, 30), dez(6), dez(8)] },
  "finance-wishlist": [{ id: nascido(12, 8), name: "SEGREDO viagem", savedAmount: 50 }],
  "saude-workout-log": [dk(11, 25), dk(11, 30), dez(1), dez(3), dez(5), dez(5), dez(31), dk(1, 1, 2027)],
  "rotina-habit-log": { [dk(11, 29)]: ["Skincare"], [dez(1)]: ["Skincare", "Ler"], [dez(2)]: ["Skincare"], [dez(4)]: ["Skincare ", "Ler"] },
  "core-saude-water-goal": 8,
  "core-saude-water": { [dez(1)]: 8, [dez(2)]: 4 },
  "water-log": { [dez(2)]: 6, [dez(3)]: 12 },
  "lib-books": [
    { id: "b1", title: "Torto Arado", author: "Itamar Vieira Junior", status: "lido", startDate: dk(11, 20), endDate: dez(14), cover: "https://exemplo.test/capa.jpg", notes: "SEGREDO" },
    { id: "b2", title: "Sapiens", status: "lendo" },
  ],
  "lib-read-log": [dk(11, 22), dez(10), dez(13)],
  "pomodoro-log": { [dk(11, 5)]: 25, [dez(3)]: 25, [dez(9)]: 50, [dez(10)]: 0 },
  "dieta-diary-v2": { [dez(2)]: { meals: { a: { followed: false }, b: { followed: true } } }, [dez(3)]: { meals: { a: { followed: false } } } },
  "core-saude-sleep": { [dez(1)]: 8, [dez(2)]: 7.5 },
  "sleep-log": { [dez(2)]: 8.5, [dez(3)]: 6 },
  "ritual-morning-checked": { [dez(1)]: ["cama"], [dez(2)]: [] },
  "skincare-morning-checked": { [dez(4)]: ["x"] },
  "skincare-night-checked": { [dez(4)]: ["y"], [dez(5)]: ["y"], [dez(6)]: [] },
  "estudos-sessoes": [{ data: dez(9), curso: "SEGREDO curso", minutos: 30 }],
  "estudos-aprendizados": { c1: [{ data: `${dez(12)}T01:00:00.000Z`, texto: "SEGREDO aprendi" }] },
  "pet-list": [{ id: "p1", name: "Thor", species: "Cachorro", breed: "", weight: "", birthday: "" }],
  [`pet-routine-${dez(3)}`]: { p1: { food: true, walk: true } },
  [`pet-routine-${dez(4)}`]: { p1: { food: true, walk: false } },
  [`pet-routine-${dez(5)}`]: { p1: { food: false } },
  "rel-moments": [{ id: "m1", person: "SEGREDO mãe", date: dez(25), description: "SEGREDO natal" }, { id: "m2", person: "SEGREDO tia", date: dez(25), description: "SEGREDO ceia", tipo: "conversa" }],
  "core-dias-anotados": [dk(9, 1), dez(30)],
  // o que nunca pode sair
  "mood-log": { [dez(27)]: { mood: 1, note: "SEGREDO humor" } },
  "journal-entries": { [dez(28)]: { gratitude: ["SEGREDO gratidão"], learned: "SEGREDO diário" } },
  "month-goals": { "2026-12": [{ text: "SEGREDO meta", done: true }] },
  "core-saude-measures": [{ date: dez(1), weight: 7777, note: "SEGREDO peso" }],
  "core-saude-supplement-log": { [dez(1)]: ["SEGREDO remédio"] },
  "detox-habits": [{ id: "d1", name: "SEGREDO cigarro", log: [dez(1)] }],
  "finance-notes": [{ id: "n1", text: "SEGREDO nota" }],
};

describe("a conta cheia: cada campo, conferido à mão", () => {
  it("dezembro de 2026, aberto no dia 1º às 10h", () => {
    const d = montar(CHEIA)!;
    expect(d.nome).toBe("Carol <b>"); // cru: quem desenha escapa
    expect(d.mes).toEqual({
      ano: 2026, mesIdx: 11, mes: "dezembro", diasNoMes: 31, poucoUso: false,
      dias: [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 13, 14, 15, 18, 20, 22, 25, 26, 27, 28, 29, 30, 31], // 8 e 12: nada
      diasComRegistro: 23, registros: d.mes.registros,
      porSemana: [{ de: 1, ate: 6 }, { de: 7, ate: 13 }, { de: 14, ate: 20 }, { de: 21, ate: 27 }, { de: 28, ate: 31 }],
      financas: {
        lancamentos: 13, gastos: 12, entradas: 1, dias: [2, 4, 5, 7, 9, 11, 13, 15, 18, 20, 22, 26, 29],
        fechouNoAzul: true, pctQueSobrou: 57, mesesSeguidosNoAzul: 3, // 3000 − (120 + 1000 + 100 + 80); outubro e novembro também no azul
      },
      treino: { diasDeTreino: 4, dias: [1, 3, 5, 31] },
      rotina: {
        habitosFeitos: 5, habitoCampeao: { nome: "Skincare", vezes: 3, dias: [1, 2, 4] }, diasComHabito: [1, 2, 4],
        habitos: [{ nome: "Skincare", cor: "#2FA66A" }, { nome: "Ler", cor: "#FFC93C" }], marcasPorDia: { 1: [0, 1], 2: [0], 4: [0, 1] },
      },
      agua: { metaDeCopos: 8, diasNaMeta: 2, fracaoPorDia: [1, 0.75, 1.5, ...Array(28).fill(0)] },
      leitura: { livros: [{ titulo: "Torto Arado", autor: "Itamar Vieira Junior", capa: "https://exemplo.test/capa.jpg", dia: 14 }], lendo: null, dias: [10, 13, 14] },
      foco: { minutosPorDia: { 3: 25, 9: 50 } },
      dieta: { dias: [2] },
      limites: [0.8, 0.2, 1.2], limitesNomes: ["Delivery", "Lazer", "Mercado"], // os respeitados primeiro
      sono: { noitesNaMeta: [1, 2] },
      ritual: { manhas: [1] },
      mesAnterior: { diasNoMes: 30, leitura: [22], habitos: [29], treino: [25, 30], foco: [5], financas: [2, 5, 9, 13, 17, 21] },
      voltou: null,
      contas: { pagas: 4, total: 5 }, // aluguel, IPTU, a fatura do cartão e a internet; o curso não
      campea: { categoria: "delivery", vezes: 5 },
      categorias: [{ categoria: "delivery", vezes: 5 }, { categoria: "mercado", vezes: 3 }, { categoria: "lazer", vezes: 3 }],
      valores: { entrou: 3000, saiu: 1300, sobrou: 1700 },
      semGastar: { dias: [3, 10] }, // o dia 7 tem gasto anotado
      guardei: { dias: [6] }, // no dia 8 o desejo nasceu já com dinheiro
      skincare: { dias: [4, 5] },
      estudos: { dias: [9, 11] }, // 12/12 à 1h em Londres ainda é dia 11 aqui
      pet: { nome: "Thor", especie: "cachorro", especies: ["cachorro"], dias: [3, 4], passeios: [3] },
      bichos: ["cachorro"],
      momentos: { vezes: 2, dias: [25] },
    });
    expect(d.ano!.meses.map((m) => [m.mes, m.diasComRegistro])).toEqual([["outubro", 6], ["novembro", 10], ["dezembro", 23]]);
  });

  it("nada privado sai, e R$ só sai em `valores`", () => {
    const json = JSON.stringify(montar(CHEIA));
    expect(json).not.toMatch(/SEGREDO|7777/);
    const { valores, ...resto } = mes(CHEIA);
    expect(valores).not.toBeNull();
    expect(JSON.stringify(resto)).not.toMatch(/3000|1300|1700|900/);
  });
});

/* ------------------------------------------------------------------ 1. mês frio */

/** Quem não abre o app desde outubro: três meses no mesmo balde, carimbos parados. */
const SUMIDA: Conta = {
  "finance-expenses": [...de(1, 12).map((d) => gasto(10, d * 2, "mercado")), gasto(11, 3, "delivery"), gasto(12, 2, "delivery")],
  "finance-incomes": [entrada(10, 5, 900), entrada(12, 6, 100)],
  "finance-fixed-expenses": [ALUGUEL], "finance-fixed-expenses-mes": "2026-10",
  "finance-dueDays": [{ day: 5, color: "x", bills: [{ id: `fx-${ALUGUEL.id}`, name: "Aluguel", paid: true, value: 900, fixedId: ALUGUEL.id }, { id: nascido(12, 1), name: "Nova", paid: true }] }],
  "finance-dueDays-mes": "2026-10",
  "finance-installments": [{ ...CELULAR, startMonth: "2026-10", parcelaDoMes: 1, paidInstallments: 0 }],
  "finance-card-config": { nubank: { dueDay: 5 } },
};
/** Quem planejou janeiro na planilha dele, ainda em dezembro (a data que o formulário põe é "hoje"). */
const PREENCHIDA: Conta = {
  ...CHEIA,
  "finance-2027-janeiro-incomes": [entrada(12, 20, 3100, { description: "Salário de janeiro" })],
  "finance-2027-janeiro-expenses": [gasto(12, 20, "viagem", { description: "Passagem", value: 400 })],
  "finance-2027-janeiro-fixed": [{ ...ALUGUEL, id: nascido(12, 20), value: 950 }, { id: nascido(12, 21), description: "Academia", value: 90 }],
  "finance-2027-janeiro-dueDays": [{ day: 8, color: "x", bills: [{ id: nascido(12, 22), name: "Matrícula", paid: false }] }],
  "finance-2027-janeiro-notes": [{ id: nascido(12, 23), text: "nota" }],
  "finance-2027-janeiro-installments": [{ ...CELULAR, id: nascido(12, 24), startMonth: "2027-01", parcelaDoMes: 1, paidInstallments: 0 }],
};
/** Contas marcadas, mas o app nunca carimbou de que mês são os ✓. */
const SEM_CARIMBO: Conta = Object.fromEntries(Object.entries(CHEIA).filter(([k]) => !/^finance-(dueDays-mes|faturas-pagas|fixed-expenses)/.test(k)));
/** Cartão que fecha dia 25 e vence dia 5: a conta de dezembro é a fatura que fechou em novembro. */
const FATURA: Conta = {
  "finance-expenses": [gasto(12, 3, "mercado"), gasto(12, 27, "mercado", { paymentMethod: "credito", cardName: "inter", value: 70 })],
  "finance-2026-novembro-expenses": [gasto(11, 10, "mercado", { paymentMethod: "credito", cardName: "inter", value: 40 })],
  "finance-card-config": { inter: { closingDay: 25, dueDay: 5 } }, "finance-faturas-pagas": { "2026-12:inter": true },
};

/** Uma conta de Finanças sorteada: três meses, anotações atrasadas, empresa (existente e apagada), cartão, parcelas. */
function sorteada(semente: number): { s: Conta; agora: Date } {
  let x = Math.imul(semente + 1, 0x9e3779b1);
  const r = () => { x = (x + 0x6d2b79f5) | 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const entre = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  const um = <T,>(xs: T[]): T => xs[entre(0, xs.length - 1)];
  const agora = um([DIA_1, em(2027, 1, 1, 0), em(2027, 1, 9, 20), em(2027, 2, 2, 9)]);
  const perfil = (): Extra => (r() < 0.25 ? { perfil: um(["acme", "apagada"]) } : {});
  const quando = () => ({ m: entre(10, 12), d: entre(1, 28) });
  /** 1 em 4 foi anotado até 40 dias depois da data (nunca depois de agora) */
  const id = (m: number, d: number) => String(Math.min(em(2026, m, d + (r() < 0.25 ? entre(1, 40) : 0)).getTime(), agora.getTime() - 5000) - ++vez);
  const novoGasto = () => { const { m, d } = quando(); return { id: id(m, d), date: dk(m, d), value: entre(5, 90), category: um(["delivery", "mercado", "lazer", "entretenimento", "saude", "outros"]), ...perfil(), ...(r() < 0.3 ? { paymentMethod: "credito", cardName: um(["nubank", "inter"]) } : {}) }; };
  const novaEntrada = () => { const { m, d } = quando(); return { id: id(m, d), date: dk(m, d), value: entre(500, 4000), ...perfil() }; };
  const fixos = de(1, entre(0, 4)).map((n) => ({ id: nascido(entre(8, 12), entre(1, 28)), description: `Fixo ${n}`, value: entre(20, 700), category: "moradia", ...perfil(), ...(r() < 0.5 ? { pagoEm: um(["2026-10", "2026-11", "2026-12"]) } : {}) }));
  const contas = [...fixos.filter(() => r() < 0.5).map((f) => ({ id: `fx-${f.id}`, fixedId: f.id, name: "f", paid: r() < 0.6, value: f.value })), ...de(1, entre(0, 4)).map(() => ({ id: r() < 0.8 ? nascido(entre(9, 12), entre(1, 28)) : "legado", name: "c", paid: r() < 0.6, value: entre(10, 200), ...perfil() }))];
  const carimbo = um(["2026-10", "2026-11", "2026-12", "2026-12", "2026-12", undefined]);
  const s: Conta = {
    "finance-perfil-ativo": um(["pessoal", "pessoal", "acme", "__todos__", "apagada"]),
    "finance-perfis": [{ id: "acme", nome: "Acme" }],
    "finance-expenses": de(1, entre(0, 45)).map(novoGasto),
    "finance-incomes": de(1, entre(0, 6)).map(novaEntrada),
    "finance-fixed-expenses": fixos,
    "finance-dueDays": contas.length ? [{ day: 5, color: "x", bills: contas.slice(0, 2) }, { day: 20, color: "x", bills: contas.slice(2) }] : [],
    "finance-installments": de(1, entre(0, 3)).map(() => { const parcelaDoMes = entre(1, 5); return { ...CELULAR, id: nascido(entre(8, 12), 3), cardName: um(["nubank", "inter"]), installmentValue: entre(10, 90), totalInstallments: entre(3, 8), parcelaDoMes, paidInstallments: parcelaDoMes - 1, ...(carimbo ? { startMonth: carimbo } : { startMonth: undefined }), ...perfil() }; }),
    "finance-card-config": { nubank: { closingDay: 25, dueDay: 5 }, inter: { dueDay: entre(1, 28) } },
    "finance-faturas-pagas": Object.fromEntries(["2026-11", "2026-12", "2027-01"].flatMap((m) => ["nubank", "inter"].filter(() => r() < 0.5).map((c) => [`${m}:${c}`, true]))),
    "finance-category-budgets": { delivery: entre(20, 300), mercado: entre(20, 300), lazer: 0 },
    "saude-workout-log": de(1, entre(0, 10)).map(() => { const { m, d } = quando(); return dk(m, d); }),
    ...(carimbo ? { "finance-dueDays-mes": carimbo, "finance-fixed-expenses-mes": carimbo } : {}),
    ...(r() < 0.3 ? { "finance-2027-janeiro-expenses": [novoGasto()], "finance-2027-janeiro-fixed": [{ id: nascido(12, 9), description: "Fixo 1", value: 33 }] } : {}),
  };
  if (r() < 0.6) {
    const algunsDias = (n: number) => de(1, entre(0, n)).map(() => { const { m, d } = quando(); return dk(m, d); });
    Object.assign(s, { "skincare-night-checked": Object.fromEntries(algunsDias(30).map((d) => [d, ["x"]])), "pomodoro-log": Object.fromEntries(algunsDias(15).map((d) => [d, 25])), "core-dias-anotados": algunsDias(40) });
  }
  return { s: JSON.parse(JSON.stringify(s)), agora };
}

/** Toda chave que a virada pode tocar. */
const CHAVES_DA_VIRADA = [
  ...["expenses", "incomes", "fixed-expenses", "fixed-expenses-mes", "dueDays", "dueDays-mes", "installments", "notes"].map((x) => `finance-${x}`),
  ...[2025, 2026, 2027].flatMap((a) => de(0, 11).flatMap((m) => ["expenses", "incomes", "fixed", "dueDays", "installments", "notes"].map((x) => chaveArquivada(a, m, x)))),
];
const FRIAS: [string, Conta, Date][] = [
  ["a conta cheia, no dia 1º às 10h", CHEIA, DIA_1],
  ["a conta cheia, aberta só em fevereiro", CHEIA, em(2027, 2, 3)],
  ["quem não abre desde outubro", SUMIDA, DIA_1],
  ["janeiro já preenchido em dezembro", PREENCHIDA, DIA_1],
  ["contas sem carimbo de mês", SEM_CARIMBO, DIA_1],
  ["fatura que fecha num mês e vence no outro", FATURA, DIA_1],
];

describe("1. mês frio: quem abre pela notificação do dia 1º vê o mesmo que quem abre depois da virada", () => {
  const confere = (s: Conta, agora: Date) => {
    const virada = depoisDaVirada(s, agora);
    const lido = leitorDepoisDaVirada(leitorDe(congelar(s)), agora);
    for (const k of CHAVES_DA_VIRADA) expect([k, lido(k) ?? null]).toEqual([k, virada[k] ?? null]);
    for (const mesIdx of [9, 10, 11]) expect(montar(virada, { mesIdx, agora })).toEqual(montar(s, { mesIdx, agora }));
    return virada;
  };
  it.each(FRIAS)("%s", (_nome, s, agora) => { confere(s, agora); });
  it("80 contas sorteadas", () => {
    let viraram = 0;
    for (const n of de(1, 80)) { const { s, agora } = sorteada(n); if (JSON.stringify(confere(s, agora)) !== JSON.stringify(s)) viraram++; }
    expect(viraram).toBeGreaterThan(60); // senão o sorteio não testou nada
  });
  it("e não é por acaso: depois da virada o balde zerou, os ✓ sumiram e dezembro foi pro arquivo", () => {
    const depois = depoisDaVirada(CHEIA, DIA_1);
    expect(depois["finance-expenses"]).toEqual([]);
    expect((depois["finance-dueDays"] as { bills: { paid: boolean }[] }[]).flatMap((d) => d.bills.map((b) => b.paid))).toEqual([false, false, false]);
    expect(depois["finance-2026-dezembro-expenses"]).toHaveLength(12);
    expect(mes(depois).contas).toEqual({ pagas: 4, total: 5 });
    expect(mes(SUMIDA, { mesIdx: 9 }).contas).toEqual({ pagas: 1, total: 2 }); // a conta "Nova" nasceu em dezembro; a fatura não foi marcada
  });
  it("janeiro andando não muda dezembro: contas de janeiro pagas, gasto de janeiro, água de janeiro", () => {
    const depois = depoisDaVirada(CHEIA, DIA_1);
    const agora = em(2027, 1, 20);
    const andou: Conta = {
      ...depois, "finance-expenses": [{ ...gasto(12, 1, "delivery"), id: nascido(1, 9, 2027), date: dk(1, 9, 2027) }], "finance-incomes": [{ ...entrada(12, 1, 9999), id: nascido(1, 5, 2027), date: dk(1, 5, 2027) }],
      "finance-dueDays": (depois["finance-dueDays"] as { bills: object[] }[]).map((d) => ({ ...d, bills: d.bills.map((b) => ({ ...b, paid: true })) })),
      "finance-faturas-pagas": { "2026-12:nubank": true, "2027-01:nubank": true }, "water-log": { ...(CHEIA["water-log"] as object), [dk(1, 9, 2027)]: 20 },
    };
    expect(montar(andou, { agora })).toEqual(montar(CHEIA));
  });
});

/* ------------------------------------------------------------------ 2. o mesmo número de hoje */

describe("2. o mesmo número das telas de hoje: no azul, % que sobrou, meses seguidos, entrou/saiu/sobrou (e o pouco uso, que só pode perder gente)", () => {
  const confere = (s: Conta, ano: number, mesIdx: number, agora: Date) => {
    const d = montar(s, { ano, mesIdx, agora });
    const hoje = montarRetroOutubro(leitorDe(s), { ano, mesIdx, agora });
    if (!hoje || !d) { expect(hoje).toBeNull(); return null; }
    const azul = hoje.cards.find((c) => c.dados.tipo === "azul")?.dados as DadosAzul | undefined;
    if (!hoje.poucoDado) expect(d.mes.poucoUso).toBe(false); // ninguém entra no pouco uso
    expect(!!d.mes.financas?.fechouNoAzul).toBe(hoje.financas === "azul");
    expect(d.mes.financas?.pctQueSobrou ?? null).toBe(azul ? azul.meses[azul.meses.length - 1].pct : null);
    expect(d.mes.financas?.mesesSeguidosNoAzul ?? null).toBe(azul ? azul.meses.length : null);
    const perfil = (s["finance-perfil-ativo"] as string) || "pessoal";
    const av = avaliarFinancas(lerFinancasDoMes(ano, mesIdx, leitorDe(s), perfil, agora), diaDoMes(ano, mesIdx, 1).slice(0, 8), diaDoMes(ano, mesIdx, diasNoMes(ano, mesIdx)));
    expect([d.mes.valores?.entrou ?? 0, d.mes.valores?.saiu ?? 0]).toEqual([av.receitas, av.saiu]);
    expect(d.mes.valores?.sobrou ?? null).toBe(av.receitas > 0 && av.saiu > 0 && av.saldo > 0 ? av.saldo : null);
    return { ...hoje, saiuDoPouco: hoje.poucoDado && !d.mes.poucoUso };
  };
  const SEMENTES = Object.entries(exemplos).filter(([k]) => k.startsWith("SEMENTE_")) as [string, Conta][];
  it.each(SEMENTES)("a conta de exemplo %s (outubro)", (_nome, s) => { confere(s, 2026, 9, exemplos.AGORA_EXEMPLO); });
  it("a conta cheia e as sorteadas, depois da virada (com contas no azul, no vermelho e de pouco uso no meio)", () => {
    const vistos = { azul: 0, neutro: 0, pouco: 0, saiuDoPouco: 0 };
    confere(depoisDaVirada(CHEIA, DIA_1), 2026, 11, DIA_1);
    for (const n of de(1, 80)) {
      const { s, agora } = sorteada(n);
      if (s["finance-perfil-ativo"] === "apagada") continue; // a tela de hoje não volta pro pessoal (ver 4)
      const virada = depoisDaVirada(s, agora);
      for (const mesIdx of [9, 10, 11]) { const h = confere(virada, 2026, mesIdx, agora); if (h) { vistos[h.saiuDoPouco ? "saiuDoPouco" : h.poucoDado ? "pouco" : h.financas === "azul" ? "azul" : "neutro"]++; } }
    }
    expect(Math.min(...Object.values(vistos))).toBeGreaterThan(5);
  });
  describe("pouco uso: a régua do app (5 dias e 15 registros) somando o que o app não conta", () => {
    const pele = (dias: number[]): Conta => ({ "skincare-night-checked": porDia(dias, ["x"]) });
    /** [a tela de hoje diz que usou pouco? (null = ela nem abre), a prateleira diz?] */
    const ver = (s: Conta, o?: Opcoes) => [montarRetroOutubro(leitorDe(s), { ano: 2026, mesIdx: 11, agora: o?.agora ?? DIA_1 })?.poucoDado ?? null, mes(s, o).poucoUso];
    it("só skincare: 15 dias já não é pouco uso, 14 é (as telas de hoje nem conhecem a área)", () => {
      expect([ver(pele(de(1, 15))), ver(pele(de(1, 14)))]).toEqual([[null, false], [null, true]]);
    });
    it("as áreas somam entre si e com as do app; menos de 5 dias é pouco uso com qualquer número de registros", () => {
      const s = (dias: number[]): Conta => ({ ...pele(dias), "saude-workout-log": dias.map(dez), "pomodoro-log": porDia(dias, 25) });
      expect([ver(s(de(1, 5))), ver({ ...s(de(1, 4)), "dieta-diary-v2": porDia(de(1, 4), { meals: { a: { followed: true } } }) })]).toEqual([[true, false], [true, true]]);
    });
    it("quem começou do dia 22 em diante precisa de 8 dias; um dia de skincare no começo do mês já conta como começo", () => {
      const s = (dias: number[], cedo: number[] = []): Conta => ({ ...pele([...cedo, ...dias]), "saude-workout-log": dias.map(dez), "pomodoro-log": porDia(dias, 25) });
      expect([ver(s(de(25, 31))), ver(s(de(24, 31))), ver(s(de(26, 31), [3]))]).toEqual([[true, true], [true, false], [true, false]]);
    });
    it("o gasto de dezembro anotado em janeiro também tira do pouco uso", () => {
      const atrasados = de(5, 16).map((d) => ({ ...gasto(12, d), id: nascido(1, 2, 2027) }));
      const s = (n: number) => ({ "finance-2026-dezembro-expenses": gastos("mercado", 4), "finance-expenses": atrasados.slice(0, n) });
      const agora = em(2027, 1, 3);
      expect([ver(s(11), { agora }), ver(s(10), { agora })]).toEqual([[true, false], [true, true]]); // 15 e 14 registros
    });
    it("mas 'no azul' continua com a conta do app: skincare não prova que sobrou dinheiro", () => {
      const s = (n: number): Conta => ({ ...pele(de(1, 25)), "finance-incomes": [entrada(12, 5, 5000)], "finance-expenses": de(1, n).map((i) => gasto(12, 2 * i)) });
      const azul = (n: number) => { const m = mes(s(n)); return [m.poucoUso, m.financas!.fechouNoAzul]; };
      expect([azul(13), azul(14)]).toEqual([[false, false], [false, true]]); // com 14 registros de dinheiro o app ainda acha pouco; com 15, não
    });
  });
  it("pouco uso nunca sai no azul, mesmo com saldo positivo", () => {
    const m = mes({ "finance-incomes": [entrada(12, 30, 5000)], "finance-expenses": [gasto(12, 31)] });
    expect([m.poucoUso, m.financas!.fechouNoAzul, m.financas!.pctQueSobrou, m.financas!.mesesSeguidosNoAzul]).toEqual([true, false, null, null]);
    expect(m.valores).toEqual({ entrou: 5000, saiu: 10, sobrou: 4990 });
  });
  it("valores: sem entrada só há o que saiu; saiu mais do que entrou não tem sobra; sem nada é null", () => {
    expect(mes({ "finance-expenses": [gasto(12, 2)] }).valores).toEqual({ entrou: null, saiu: 10, sobrou: null });
    expect(mes({ "finance-incomes": [entrada(12, 2, 5)], "finance-expenses": [gasto(12, 2)] }).valores).toEqual({ entrou: 5, saiu: 10, sobrou: null });
    expect(mes({ "finance-incomes": [entrada(12, 2, 10)], "finance-expenses": [gasto(12, 2)] }).valores).toEqual({ entrou: 10, saiu: 10, sobrou: null });
    expect(mes({ "finance-incomes": [entrada(12, 2, 10)] }).valores).toEqual({ entrou: 10, saiu: null, sobrou: null });
    expect(mes({ "saude-workout-log": [dez(1)] }).valores).toBeNull();
  });
});

/* ------------------------------------------------------------------ 3. o dia do fato */

describe("3. o gasto de dezembro anotado em janeiro", () => {
  const agora = em(2027, 1, 4);
  const atrasado = { ...gasto(12, 28, "delivery"), id: nascido(1, 3, 2027) };
  const s: Conta = {
    "finance-2026-dezembro-expenses": gastos("delivery", 3), "finance-expenses": [atrasado],
    "finance-sem-gasto": { [dez(27)]: true, [dez(28)]: true },
  };
  it("volta pro dia 28 de dezembro: nos dias, na contagem e na campeã (que passa de 3 pra 4)", () => {
    const m = mes(s, { agora });
    expect(m.dias).toEqual([1, 2, 3, 27, 28]);
    expect(m.financas).toMatchObject({ lancamentos: 4, gastos: 4, dias: [1, 2, 3, 28] });
    expect(m.campea).toEqual({ categoria: "delivery", vezes: 4 });
    expect(mes({ ...s, "finance-expenses": [] }, { agora }).campea).toBeNull();
  });
  it("e desmente o 'não gastei nada' daquele dia", () => {
    expect(mes(s, { agora }).semGastar).toEqual({ dias: [27] });
  });
  it("o dinheiro segue Finanças: o valor dele conta em janeiro, onde ela anotou", () => {
    expect(mes(s, { agora }).valores).toEqual({ entrou: null, saiu: 30, sobrou: null });
  });
  it("não aparece em janeiro, e o de novembro anotado em dezembro vai pro mês anterior", () => {
    const jan = mes({ ...s, "saude-workout-log": [dk(1, 2, 2027)] }, { ano: 2027, mesIdx: 0, agora });
    expect([jan.dias, jan.financas, jan.mesAnterior!.financas]).toEqual([[2], null, [1, 2, 3, 28]]);
    const m = mes({ "finance-expenses": [{ ...gasto(11, 28), id: nascido(12, 3) }, gasto(12, 3)] });
    expect([m.financas!.dias, m.mesAnterior]).toEqual([[3], { diasNoMes: 30, financas: [28] }]);
  });
  it("o mesmo lançamento em duas listas conta uma vez; dois iguais com id diferente contam duas", () => {
    const g = gasto(12, 9);
    expect(mes({ "finance-2026-dezembro-expenses": [g], "finance-expenses": [g] }).financas!.lancamentos).toBe(1);
    expect(mes({ "finance-2026-dezembro-expenses": [g, { ...g, id: nascido(12, 9) }] }).financas!.lancamentos).toBe(2);
    // o atrasado gravado nas duas listas (dois aparelhos): a virada não junta, porque o lugar dele é janeiro
    expect(mes({ "finance-2026-dezembro-expenses": [atrasado], "finance-expenses": [atrasado] }, { agora }).financas!.lancamentos).toBe(1);
  });
});

/* ------------------------------------------------------------------ 4. empresa */

describe("4. a empresa separada do pessoal", () => {
  const acme = { perfil: "acme" };
  const s: Conta = {
    "finance-perfis": [{ id: "acme", nome: "Acme" }],
    "finance-expenses": [...gastos("delivery", 4), ...gastos("transporte", 9, 5).map((g) => ({ ...g, ...acme }))],
    "finance-incomes": [entrada(12, 5, 100), entrada(12, 20, 7000, acme)],
    "finance-dueDays": [{ day: 5, color: "x", bills: [{ id: nascido(9, 1), name: "a", paid: true }, { id: nascido(9, 2), name: "b", paid: true, ...acme }, { id: nascido(9, 3), name: "c", paid: false, ...acme }] }],
    "finance-dueDays-mes": "2026-12",
  };
  const ver = (ativo: string | undefined, extra: Conta = {}) => { esquecerPerfis(); const m = mes({ ...s, ...(ativo ? { "finance-perfil-ativo": ativo } : {}), ...extra }); return [m.financas!.lancamentos, m.valores!.entrou, m.campea?.categoria, m.contas]; };
  it("cada perfil vê só o que é dele; 'tudo junto' vê os dois", () => {
    expect(ver("pessoal")).toEqual([5, 100, "delivery", { pagas: 1, total: 1 }]);
    expect(ver(undefined)).toEqual(ver("pessoal"));
    expect(ver("acme")).toEqual([10, 7000, "transporte", { pagas: 1, total: 2 }]);
    expect(ver("__todos__")).toEqual([15, 7100, "transporte", { pagas: 2, total: 3 }]);
  });
  it("empresa apagada: os lançamentos dela voltam pro pessoal, e quem ficou com ela escolhida vê o pessoal", () => {
    expect(ver("pessoal", { "finance-perfis": [] })).toEqual([15, 7100, "transporte", { pagas: 2, total: 3 }]);
    expect(ver("acme", { "finance-perfis": [] })).toEqual([15, 7100, "transporte", { pagas: 2, total: 3 }]);
  });
  it("os limites são do pessoal: com a empresa aberta não existem, e gasto de empresa não enche pote", () => {
    const lim: Conta = { "finance-category-budgets": { delivery: 100 }, "finance-expenses": [...gastos("delivery", 9), gasto(12, 24, "delivery"), gasto(12, 25, "delivery", { ...acme, value: 900 })] };
    const limites = (ativo: string) => mes({ ...s, ...lim, "finance-perfil-ativo": ativo }).limites;
    expect([limites("pessoal"), limites("__todos__"), limites("acme")]).toEqual([[1], [1], null]);
  });
  it("'não gastei nada' olha os dois: gastou pela empresa, gastou", () => {
    expect(mes({ ...s, "finance-sem-gasto": porDia([12, 13, 14], true) }).semGastar).toEqual({ dias: [14] });
  });
});

/* ------------------------------------------------------------------ 5. o formato do mês */

describe("5. o mês: 28, 29 e 31 dias, quem começou no dia 20, o mês que não acabou", () => {
  const treinosDe = (a: number, m: number) => ({ "saude-workout-log": [dk(m, 1, a), dk(m, 28, a), dk(m, 29, a), dk(m, 31, a), dk(m + 1, 1, a)] });
  it.each([
    [2026, 2, 28, [1, 28], 28], // fevereiro de 2026 começa num domingo
    [2028, 2, 29, [1, 28, 29], 29],
    [2026, 10, 31, [1, 28, 29, 31], 31],
  ])("%i-%i tem %i dias", (a, m, total, dias) => {
    const agora = em(a, m + 1, 1, 10);
    const x = mes({ ...treinosDe(a, m), "water-log": { [dk(m, total, a)]: 8 }, "saude-lixo": 1 }, { ano: a, mesIdx: m - 1, agora });
    expect([x.diasNoMes, x.treino!.dias, x.agua!.fracaoPorDia.length, x.agua!.fracaoPorDia[total - 1]]).toEqual([total, dias, total, 1]);
    expect([x.porSemana[0].de, x.porSemana[x.porSemana.length - 1].ate]).toEqual([1, total]);
    x.porSemana.forEach((s, i) => { if (i) expect(s.de).toBe(x.porSemana[i - 1].ate + 1); });
  });
  it("quem começou no dia 20: os dias começam no 20, nada antes, e a conta é a dela (não 31)", () => {
    const m = mes({ "saude-workout-log": de(20, 31).map(dez), "water-log": porDia(de(20, 31), 8) });
    expect([m.dias, m.poucoUso, m.agua!.diasNaMeta, m.mesAnterior]).toEqual([de(20, 31), false, 12, null]);
    expect(m.agua!.fracaoPorDia.slice(0, 19)).toEqual(Array(19).fill(0));
  });
  it("quem começou no dia 25 e anotou 7 dias é pouco uso; 8 dias já não é (o critério do app)", () => {
    const conta = (dias: number[]) => ({ "saude-workout-log": dias.map(dez), "water-log": porDia(dias, 8), "rotina-habit-log": porDia(dias, ["Ler"]) });
    expect([mes(conta(de(25, 31))).poucoUso, mes(conta(de(24, 31))).poucoUso]).toEqual([true, false]);
  });
  it("mês que ainda não acabou (só o QA vê): vale até hoje", () => {
    const m = mes({ ...CHEIA }, { agora: em(2026, 12, 10, 9) });
    expect(Math.max(...m.dias)).toBe(10);
    expect([m.treino!.dias, m.leitura!.livros, m.leitura!.lendo!.titulo, m.momentos, m.guardei]).toEqual([[1, 3, 5], [], "Torto Arado", null, { dias: [6] }]);
    expect(m.financas!.dias).toEqual([2, 4, 5, 7, 9]);
  });
  it("mês sem nenhum registro, conta vazia e mês que não chegou: null", () => {
    expect([montar({}), montar({ "saude-workout-log": [dk(11, 3)] }), montar(CHEIA, { ano: 2027, mesIdx: 5 })]).toEqual([null, null, null]);
  });
});

/* ------------------------------------------------------------------ 6. cada área */

describe("6. cada área: com dado, sem dado e no limite", () => {
  /** um dia de treino, pra o mês existir e a área poder ser null */
  const BASE: Conta = { "saude-workout-log": [dez(1)] };
  const com = (s: Conta, o?: Opcoes) => mes({ ...BASE, ...s }, o);

  it("só uma área: todas as outras são null, nunca zero", () => {
    const { ano, mesIdx, mes: nome, diasNoMes: total, poucoUso, dias, diasComRegistro, registros, porSemana, treino, ...outras } = com({});
    expect([ano, mesIdx, nome, total, poucoUso, dias, diasComRegistro, registros, porSemana.length, treino]).toEqual([2026, 11, "dezembro", 31, true, [1], 1, 1, 5, { diasDeTreino: 1, dias: [1] }]);
    expect(Object.entries(outras).filter(([, v]) => v !== null)).toEqual([]);
  });

  describe("rotina", () => {
    it("campeão com 2 dias, não com 1; a soma é uma marca por hábito por dia", () => {
      expect(com({ "rotina-habit-log": porDia([3], ["Ler"]) }).rotina).toMatchObject({ habitosFeitos: 1, habitoCampeao: null });
      expect(com({ "rotina-habit-log": porDia([3, 4], ["Ler", "ler", "Correr"]) }).rotina).toMatchObject({ habitosFeitos: 4, habitoCampeao: { nome: "Ler", vezes: 2, dias: [3, 4] } });
    });
    it("os três formatos que o app já gravou, e o antigo da Home junto sem dobrar", () => {
      const r = com({ "rotina-habit-log": { [dez(3)]: { Ler: true, Correr: false }, [dez(4)]: 3, [dez(5)]: { 0: true } }, "core-rotina-habit-log": { [dez(3)]: ["Ler"], [dez(6)]: ["Ler"] } }).rotina!;
      expect(r).toEqual({ habitosFeitos: 2, habitoCampeao: { nome: "Ler", vezes: 2, dias: [3, 6] }, diasComHabito: [3, 6], habitos: [{ nome: "Ler", cor: CORES_DOS_HABITOS[0] }], marcasPorDia: { 3: [0], 6: [0] } });
    });
    it("seis hábitos: os cinco mais feitos com cor, o sexto cinza", () => {
      const nomes = ["f", "e", "d", "c", "b", "a"]; // "a" é o mais feito
      const log = Object.fromEntries(de(1, 6).map((d) => [dez(d), nomes.slice(d - 1)]));
      expect(com({ "rotina-habit-log": log }).rotina!.habitos).toEqual(["a", "b", "c", "d", "e", "f"].map((nome, i) => ({ nome, cor: [...CORES_DOS_HABITOS, COR_DOS_OUTROS_HABITOS][i] })));
    });
    it("número solto por dia (o formato mais antigo) não tem nome: sem rotina, mas o dia conta", () => {
      const m = com({ "rotina-habit-log": { [dez(9)]: 3 } });
      expect([m.rotina, m.dias]).toEqual([null, [1, 9]]);
    });
  });

  it("água: sem meta escolhida são 8 copos; 8 está na meta e 7 não; só zero é null", () => {
    expect(com({ "water-log": { [dez(1)]: 7, [dez(2)]: 8, [dez(3)]: 9 } }).agua).toMatchObject({ metaDeCopos: 8, diasNaMeta: 2 });
    expect(com({ "water-log": { [dez(1)]: 5 }, "core-saude-water-goal": 5 }).agua).toMatchObject({ metaDeCopos: 5, diasNaMeta: 1 });
    expect(com({ "water-log": { [dez(1)]: 3 } }).agua).toMatchObject({ diasNaMeta: 0 }); // bebeu e anotou: não bateu a meta, mas existe
    expect(com({ "water-log": { [dez(1)]: 0 } }).agua).toBeNull();
  });

  describe("leitura", () => {
    const lendo = (extra: Extra = {}) => ({ id: "l", title: "Sapiens", author: " Harari ", status: "lendo", ...extra });
    const leitura = (livros: unknown[], log: string[], o?: Opcoes) => com({ "lib-books": livros, "lib-read-log": log }, o).leitura;
    it("livros terminados em ordem, com o que ela escreveu; sem título é 'Sem título', sem capa não inventa", () => {
      expect(leitura([{ status: "lido", title: "B", endDate: dez(20) }, { status: "lido", title: " ", endDate: dez(3), cover: " " }, { status: "lido", title: "C" }, { status: "lido", title: "D", endDate: dk(11, 30) }], [])).toEqual({ livros: [{ titulo: "Sem título", dia: 3 }, { titulo: "B", dia: 20 }], lendo: null, dias: [3, 20] });
    });
    it("lendo: só sem livro terminado e com dia de leitura no mês", () => {
      expect(leitura([lendo()], [dez(3), dez(4)])).toEqual({ livros: [], lendo: { titulo: "Sapiens", autor: "Harari", dias: [3, 4] }, dias: [3, 4] });
      expect(leitura([lendo()], [])).toBeNull();
      expect(leitura([], [dez(3)])).toBeNull(); // leu, mas não há livro pra mostrar
      expect(leitura([lendo(), { status: "lido", title: "B", endDate: dez(9) }], [dez(3)])).toMatchObject({ lendo: null, dias: [3, 9] });
    });
    it("o livro certo: o que já estava aberto no mês, não o que ela abriu depois", () => {
      const depois = lendo({ id: "n", title: "De janeiro", startDate: dk(1, 2, 2027) });
      const terminou = { status: "lido", title: "Acabou em janeiro", startDate: dez(9), endDate: dk(1, 5, 2027) };
      expect(leitura([depois, terminou], [dez(10)], { agora: em(2027, 1, 9) })!.lendo!.titulo).toBe("Acabou em janeiro");
      expect(leitura([depois], [dez(10)], { agora: em(2027, 1, 9) })).toBeNull();
    });
    it("sem data de início, vale o que está em 'lendo' só até um mês depois (depois disso não dá pra saber)", () => {
      expect(leitura([lendo()], [dez(10)], { agora: em(2027, 1, 31) })!.lendo!.titulo).toBe("Sapiens");
      expect(leitura([lendo()], [dez(10)], { agora: em(2027, 2, 1) })).toBeNull();
    });
    it("o app guarda 61 dias de leitura: mês cortado no meio não vira uma contagem menor", () => {
      const agora = em(2027, 2, 10);
      const cheio = (primeiro: number) => [...de(primeiro, 31).map(dez), ...de(1, 61 - (32 - primeiro)).map((d) => (d <= 31 ? dk(1, d, 2027) : dk(2, d - 31, 2027)))];
      const comInicio = lendo({ startDate: dez(1) });
      expect(cheio(1)).toHaveLength(61);
      expect(leitura([comInicio], cheio(1), { agora })!.dias).toHaveLength(31); // começa no dia 1º: o mês está inteiro
      expect(leitura([comInicio], cheio(2), { agora })).toBeNull();
      expect(leitura([{ status: "lido", title: "B", endDate: dez(9) }], cheio(2), { agora })).toEqual({ livros: [{ titulo: "B", dia: 9 }], lendo: null, dias: null });
      expect(leitura([comInicio], cheio(2).slice(1, 60), { agora })!.dias).toHaveLength(29); // 59 dias: nada foi cortado
    });
  });

  it("foco, dieta e ritual: só o dia que teve", () => {
    const m = com({ "pomodoro-log": { [dez(2)]: 0, [dez(3)]: "25" }, "dieta-diary-v2": { [dez(4)]: { meals: { a: { followed: true } } }, [dez(5)]: { meals: { a: { notes: "x" } } }, [dez(6)]: {} }, "ritual-morning-checked": { [dez(7)]: ["a"], [dez(8)]: [] } });
    expect([m.foco, m.dieta, m.ritual, m.dias]).toEqual([{ minutosPorDia: { 3: 25 } }, { dias: [4] }, { manhas: [7] }, [1, 3, 4, 7]]);
    const nada = com({ "pomodoro-log": { [dez(2)]: 0 }, "dieta-diary-v2": { [dez(5)]: { meals: {} } }, "ritual-morning-checked": { [dez(8)]: [] } });
    expect([nada.foco, nada.dieta, nada.ritual, nada.dias]).toEqual([null, null, null, [1]]);
  });

  it("sono: a meta dela (padrão 8, entre 4 e 12), a maior marca da noite; anotou e não bateu ≠ não anotou", () => {
    const sono = (s: Conta) => com(s).sono;
    expect(sono({ "sleep-log": { [dez(1)]: 7.9, [dez(2)]: 8, [dez(3)]: 25 } })).toEqual({ noitesNaMeta: [2] });
    expect(sono({ "sleep-log": { [dez(1)]: 6 }, "core-saude-sleep": { [dez(1)]: 7 }, "core-saude-sleep-goal": 7 })).toEqual({ noitesNaMeta: [1] });
    expect(sono({ "sleep-log": { [dez(1)]: 3 }, "core-saude-sleep-goal": 1 })).toEqual({ noitesNaMeta: [] });
    expect(sono({ "sleep-log": { [dez(1)]: 0 } })).toBeNull();
  });

  describe("limites", () => {
    /** 9 gastos no começo do mês + 1 no dia `ultimo`; R$ 10 cada, tudo em delivery */
    const conta = (ultimo: number, tetos: Record<string, unknown>, extra: Conta = {}): Conta => ({ "finance-expenses": [...gastos("delivery", 9), gasto(12, ultimo, "delivery")], "finance-category-budgets": tetos, ...extra });
    it("mês anotado: 10 gastos e algum do dia 24 em diante", () => {
      expect(com(conta(24, { delivery: 200 }))).toMatchObject({ limites: [0.5], limitesNomes: ["Delivery"] });
      expect(com(conta(23, { delivery: 200 })).limites).toBeNull();
      expect(com({ ...conta(24, { delivery: 200 }), "finance-expenses": [...gastos("delivery", 8), gasto(12, 24)] }).limites).toBeNull();
    });
    it("no limite exato é dentro; 1 centavo a mais é fora; nenhum dentro = null", () => {
      expect(com(conta(24, { delivery: 100 })).limites).toEqual([1]);
      expect(com(conta(24, { delivery: 99.99 })).limites).toBeNull();
      expect(com(conta(24, { delivery: 50, mercado: 80 }))).toMatchObject({ limites: [0, 2], limitesNomes: ["Mercado", "Delivery"] });
      expect(com(conta(24, {})).limites).toBeNull();
      expect(com(conta(24, { delivery: 0 })).limites).toBeNull();
    });
    it("custo fixo e parcela enchem o pote da categoria deles; categoria excluída não aparece", () => {
      const s = conta(24, { moradia: 1000, eletronicos: 200, c_1: 50, c_2: 50 }, { "finance-fixed-expenses": [ALUGUEL], "finance-installments": [CELULAR], "finance-custom-categories": [{ value: "c_1", label: "Yoga", palette: 0 }, { value: "c_2", label: "Velha", palette: 0, archived: true }] });
      expect(com(s)).toMatchObject({ limites: [0.5, 0.9, 0], limitesNomes: ["Eletrônicos", "Moradia", "Yoga"] });
    });
    it("o teto é o de hoje: só vale pro mês que acabou de fechar", () => {
      expect(com(conta(24, { delivery: 200 }), { agora: em(2027, 1, 31) }).limites).toEqual([0.5]);
      expect(com(conta(24, { delivery: 200 }), { agora: em(2027, 2, 1) }).limites).toBeNull();
    });
  });

  describe("contas", () => {
    const conta = (id: string, paid: boolean, extra: Extra = {}) => ({ id, name: "x", paid, ...extra });
    const dias = (...bills: object[]) => ({ "finance-dueDays": [{ day: 5, color: "x", bills }], "finance-dueDays-mes": "2026-12" });
    it("pagas e total; nenhuma paga ou nenhuma conta = null", () => {
      expect(com(dias(conta(nascido(9, 1), true), conta(nascido(9, 1), false))).contas).toEqual({ pagas: 1, total: 2 });
      expect(com(dias(conta(nascido(9, 1), false))).contas).toBeNull();
      expect(com({}).contas).toBeNull();
    });
    it("conta que nasceu em janeiro não é de dezembro; a que foi paga em janeiro também não", () => {
      const depois = { ...depoisDaVirada({ ...BASE, ...dias(conta(nascido(9, 1), false), conta("legado", true)) }, DIA_1) };
      depois["finance-dueDays"] = [{ day: 5, color: "x", bills: [conta(nascido(9, 1), true), conta("legado", true), conta(nascido(1, 5, 2027), true)] }];
      expect(mes(depois, { agora: em(2027, 1, 6) }).contas).toEqual({ pagas: 1, total: 2 });
    });
    it("sem carimbo o app perde os ✓ na virada: null, e não 'uma fatura paga' no lugar", () => {
      expect(mes(SEM_CARIMBO).contas).toBeNull();
      expect(mes({ ...SEM_CARIMBO, "finance-faturas-pagas": { "2026-12:nubank": true } }).contas).toBeNull();
    });
    it("a fatura do cartão é uma conta do mês: sem ela, 'paguei todas' seria mentira", () => {
      const s = { ...dias(conta(nascido(9, 1), true)), "finance-expenses": [gasto(12, 3, "mercado", { paymentMethod: "credito", cardName: "inter" })], "finance-card-config": { inter: { dueDay: 9 } } };
      expect(com(s).contas).toEqual({ pagas: 1, total: 2 });
      expect(com({ ...s, "finance-faturas-pagas": { "2026-12:inter": true } }).contas).toEqual({ pagas: 2, total: 2 });
      expect(com({ ...s, "finance-faturas-pagas": { "2027-01:inter": true } }).contas).toEqual({ pagas: 1, total: 2 });
      expect(com({ ...s, "finance-card-config": {} }).contas).toEqual({ pagas: 1, total: 1 }); // sem vencimento cadastrado não há linha de fatura
    });
    it("custo fixo sem dia tem o ✓ dele; com dia, a conta é uma só; a 'fatura mais ou menos' do Montar é a fatura", () => {
      const fixo = (extra: Extra) => ({ id: nascido(9, 1), description: "x", value: 50, category: "assinaturas", ...extra });
      const [a, b, c] = [fixo({ pagoEm: "2026-12" }), fixo({ pagoEm: "2026-11" }), fixo({ day: 5 })];
      // com um gasto no mês, pro app guardar o retrato dos fixos
      const s = { "finance-expenses": [gasto(12, 3)], "finance-fixed-expenses": [a, b, c], "finance-fixed-expenses-mes": "2026-12", ...dias(conta(`fx-${c.id}`, true, { fixedId: c.id })) };
      expect(com(s).contas).toEqual({ pagas: 2, total: 3 });
      const estimativa = fixo({ faturaDoCartao: true, paymentMethod: "credito", cardName: "inter" });
      expect(com({ ...s, "finance-fixed-expenses": [estimativa], "finance-dueDays": [], "finance-card-config": { inter: { dueDay: 9 } }, "finance-faturas-pagas": { "2026-12:inter": true } }).contas).toEqual({ pagas: 1, total: 1 });
    });
  });

  describe("campeã e categorias", () => {
    const ver = (...g: object[]) => { const m = com({ "finance-expenses": g }); return [m.campea, m.categorias]; };
    const c = (categoria: string, vezes: number) => ({ categoria, vezes });
    it("4 vezes é campeã, 3 não; a lista existe nos dois casos", () => {
      expect(ver(...gastos("delivery", 4), ...gastos("pets", 1))).toEqual([c("delivery", 4), [c("delivery", 4), c("pets", 1)]]);
      expect(ver(...gastos("delivery", 3))).toEqual([null, [c("delivery", 3)]]);
    });
    it("no empate fica a primeira da lista; categoria que não aparece (saúde, a que ela criou) não tira a tela de ninguém", () => {
      expect(ver(...gastos("mercado", 5), ...gastos("delivery", 5))).toEqual([c("delivery", 5), [c("delivery", 5), c("mercado", 5)]]);
      expect(ver(...gastos("delivery", 5), ...gastos("saude", 9))[0]).toEqual(c("delivery", 5));
      expect(ver(...gastos("delivery", 5), ...gastos("c_terapia", 6))).toEqual([c("delivery", 5), [c("delivery", 5)]]);
      expect(ver(...gastos("delivery", 3), ...gastos("saude", 9))[0]).toBeNull();
    });
    it("lazer e entretenimento são o mesmo rolê; sem categoria é 'outros' e não aparece", () => {
      expect(ver(...gastos("lazer", 2), ...gastos("entretenimento", 3), ...gastos("mercado", 4))).toEqual([c("lazer", 5), [c("lazer", 5), c("mercado", 4)]]);
      expect(ver(...gastos("delivery", 4), ...gastos("", 9))).toEqual([c("delivery", 4), [c("delivery", 4)]]);
      expect(ver(...gastos("saude", 9))).toEqual([null, null]);
    });
  });

  it("não gastei: só a marca verdadeira; guardei: não conta o dia em que o desejo nasceu com dinheiro", () => {
    const m = com({ "finance-sem-gasto": { [dez(2)]: true, [dez(3)]: false, [dez(4)]: "sim" }, "conquistas-acoes-caderno": { poupar: [dez(9), dez(9), dez(10)], outra: [dez(20)] }, "finance-wishlist": [{ id: nascido(12, 9), savedAmount: 0 }, { id: nascido(12, 10), savedAmount: 5 }] });
    expect([m.semGastar, m.guardei, m.dias]).toEqual([{ dias: [2] }, { dias: [9] }, [1, 2, 9]]);
  });

  it("skincare e estudos: dias diferentes, manhã e noite no mesmo dia é um", () => {
    const m = com({ "skincare-morning-checked": porDia([3, 4], ["a"]), "skincare-night-checked": porDia([4, 5], ["b"]), "estudos-sessoes": [{ data: dez(8) }, { data: dez(8) }, { data: "torto" }], "estudos-aprendizados": { c: [{ data: dez(9) }] } });
    expect([m.skincare, m.estudos]).toEqual([{ dias: [3, 4, 5] }, { dias: [8, 9] }]);
  });

  it("pet: nome só com um pet; espécie só cachorro ou gato, e só se for a mesma; pet apagado não tem nem um nem outro", () => {
    const pet = (pets: [string, string, string][], rotina: Record<string, unknown>) => { const p = com({ "pet-list": pets.map(([id, name, species]) => ({ id, name, species })), [`pet-routine-${dez(6)}`]: rotina }).pet; return p && [p.nome, p.especie, p.dias, p.passeios]; };
    const feito = { food: true }, passeou = { food: false, walk: true };
    expect(pet([["1", "Mia", "gata"]], { 1: feito })).toEqual(["Mia", "gato", [6], []]);
    expect(pet([["1", "Mia", "gata"], ["2", "Thor", "Vira-lata"]], { 2: passeou })).toEqual(["Thor", "cachorro", [6], [6]]);
    expect(pet([["1", "Rex", "cão"], ["2", "Thor", "Vira-lata"]], { 1: feito, 2: feito })).toEqual([null, "cachorro", [6], []]);
    expect(pet([["1", "Mia", "gata"], ["2", "Thor", "Vira-lata"]], { 1: feito, 2: feito })).toEqual([null, null, [6], []]);
    expect(pet([["1", "Piu", "Calopsita"]], { 1: feito })).toEqual(["Piu", null, [6], []]);
    expect(pet([["1", "Mia", "gata"]], { 1: feito, 9: feito })).toEqual([null, null, [6], []]);
    expect(pet([["1", "Mia", "gata"]], { 1: { food: false } })).toBeNull();
  });

  it("pet: os bichos que têm figura; com cachorro e gato vão os dois, com ave ou sem espécie não vai nenhum", () => {
    const lista = (...especies: string[]) => especies.map((species, i) => ({ id: String(i + 1), name: `Bicho ${i + 1}`, species }));
    const cuidou = (especies: string[], ...ids: number[]) => com({ "pet-list": lista(...especies), [`pet-routine-${dez(6)}`]: Object.fromEntries(ids.map((id) => [id, { food: true }])) });
    expect(cuidou(["gata", "Vira-lata"], 1, 2).pet!.especies).toEqual(["cachorro", "gato"]);
    expect(cuidou(["gata", "Vira-lata"], 1).pet!.especies).toEqual(["gato"]);
    expect(cuidou(["Calopsita"], 1).pet!.especies).toEqual([]);
    expect(cuidou(["Calopsita", "cão"], 1, 2).pet!.especies).toEqual(["cachorro"]);
    // o gasto com pet olha a casa toda, e não precisa de cuidado marcado
    expect(cuidou(["gata", "Vira-lata"], 1).bichos).toEqual(["cachorro", "gato"]);
    const semCuidado = com({ "pet-list": lista("gata"), "finance-sem-gasto": { [dez(2)]: true } });
    expect([semCuidado.pet, semCuidado.bichos]).toEqual([null, ["gato"]]);
    expect(com({ "pet-list": lista("", "coelho") }).bichos).toEqual([]);
    expect(com({}).bichos).toBeNull();
  });

  it("momentos: cada um conta, o dia uma vez; data com hora é o dia no relógio dela", () => {
    expect(com({ "rel-moments": [{ date: dez(9) }, { date: `${dez(10)}T02:30:00.000Z` }, { date: "" }, null] }).momentos).toEqual({ vezes: 2, dias: [9] });
  });

  it("mês anterior: as áreas que tiveram algo e quantos dias ele tem; janeiro olha dezembro do outro ano", () => {
    expect(com({}).mesAnterior).toBeNull();
    const jan = mes({ "saude-workout-log": [dez(30), dk(1, 7, 2027)], "lib-read-log": [dez(9)], "lib-books": [{ status: "lido", title: "B", endDate: dez(20) }] }, { ano: 2027, mesIdx: 0, agora: em(2027, 2, 1) });
    expect(jan.mesAnterior).toEqual({ diasNoMes: 31, treino: [30], leitura: [9, 20] });
    expect(jan.leitura).toBeNull();
  });

  it("os dias: quem só fez uma coisa que a peça não mostra (diário, humor, detox) tem o dia, sem dizer do quê", () => {
    const m = mes({ "journal-entries": { [dez(2)]: { learned: "x" } }, "core-mood-log": { [dez(3)]: { value: 4 } }, "core-dias-anotados": [dez(4)] });
    expect(m.dias).toEqual([2, 3, 4]);
    expect(Object.entries(m).filter(([k, v]) => v !== null && !["ano", "mesIdx", "mes", "diasNoMes", "poucoUso", "dias", "diasComRegistro", "registros", "porSemana"].includes(k))).toEqual([]);
  });
  it("dias anotados: só de 26/09 em diante (antes disso a lista é de quando o app abriu)", () => {
    expect(mes({ "core-dias-anotados": [dk(9, 25), dk(9, 26), dk(9, 27)] }, { mesIdx: 8, agora: em(2026, 10, 1) }).dias).toEqual([26, 27]);
  });

  it("o nome: o da Home, o do cadastro, o da conta; sem nenhum, null", () => {
    const nome = (s: Conta, metadados?: OpcoesDaPrateleira["metadados"]) => montar({ ...BASE, ...s }, { metadados })!.nome;
    expect([nome({ "core-user-name": " Ana ", "user-name": "Bia" }), nome({ "user-name": "Bia" }, { full_name: "Carol" }), nome({}, { full_name: "Carol" }), nome({}, null), nome({})]).toEqual(["Ana", "Bia", "Carol", null, null]);
  });
});

/* ------------------------------------------------------------------ 6b. sumi, mas voltei */

describe("sumi, mas voltei: só quando é notícia de verdade", () => {
  /** o dia contado a partir de dezembro: 5 é 05/12, 0 é 30/11, -29 é 01/11, -60 é 01/10 */
  const data = (d: number) => localDayKey(em(2026, 12, d));
  const mapa = (dias: number[], v: unknown) => Object.fromEntries(dias.map((d) => [data(d), v]));
  /** três áreas por dia (pra não ser pouco uso) e a lista geral do app */
  const conta = (dias: number[], geral = dias): Conta => ({ "saude-workout-log": dias.map(data), "rotina-habit-log": mapa(dias, ["Ler"]), "water-log": mapa(dias, 8), "core-dias-anotados": geral.map(data) });
  const antes = [-28, -25, -23, -20, -18, -15, -13, -10, -9]; // novembro, quase dia sim, dia não, até o dia 21
  const depois = [5, 6, 8, 9, 12, 14, 18, 20, 23, 27, 30];
  const voltou = (s: Conta, o?: Opcoes) => mes(s, o).voltou;
  const DIA_5 = { dia: 5 };

  it("usava em novembro, sumiu do dia 22 ao dia 4 e voltou no dia 5: só o dia da volta sai, hoje ou daqui a semanas", () => {
    expect([voltou(conta([...antes, ...depois])), voltou(conta([...antes, ...depois]), { agora: em(2027, 1, 20) })]).toEqual([DIA_5, DIA_5]);
  });
  it("10 dias sem nada é sumiço, 9 não; a semana de férias de quem usa todo dia, menos ainda", () => {
    const ate = (ultimo: number) => voltou(conta([...antes.filter((d) => d < ultimo), ultimo, ...depois]));
    expect([ate(-6), ate(-5)]).toEqual([DIA_5, null]);
    expect(voltou(conta([...de(-28, 9), ...de(17, 31)]))).toBeNull(); // todo dia, menos do 10 ao 16
  });
  it("quem costuma parar 6 dias só 'sumiu' com o dobro disso", () => {
    const deSeteEmSete = (ultimo: number) => voltou(conta([ultimo - 21, ultimo - 14, ultimo - 7, ultimo, ...depois]));
    expect([deSeteEmSete(-8), deSeteEmSete(-7)]).toEqual([DIA_5, null]); // 12 dias parada; 11
  });
  it("tem que ter usado antes, 3 dias nos 30 antes de sumir: começar não é voltar", () => {
    expect([voltou(conta([-20, -15, -9, ...depois])), voltou(conta([-15, -9, ...depois])), voltou(conta(depois))]).toEqual([DIA_5, null, null]);
    expect([voltou(conta([-53, -39, -24, ...depois])), voltou(conta([-54, -39, -24, ...depois]))]).toEqual([DIA_5, null]); // o primeiro caiu fora dos 30
  });
  it("tem que ter ficado: 5 dias, o 5º em até 14, sem outra pausa de 7 e com registro nos últimos 10 do mês", () => {
    const v = (...d: number[]) => voltou(conta([...antes, ...d]));
    expect([v(5, 9, 13, 17, 18, 24), v(5, 9, 13, 17, 19, 24)]).toEqual([DIA_5, null]); // o 5º no 14º dia; no 15º
    expect([v(5, 6, 7, 8, 9, 16, 22), v(5, 6, 7, 8, 9, 17, 22)]).toEqual([DIA_5, null]); // parou 6 dias no meio; 7
    expect([v(5, 6, 8, 11, 15, 22), v(5, 6, 8, 11, 15, 21)]).toEqual([DIA_5, null]); // último no 22; no 21
    expect([voltou(conta([...de(-28, 3), 20, 22, 25, 30, 31])), voltou(conta([...de(-28, 3), 20, 22, 25, 30]))]).toEqual([{ dia: 20 }, null]); // 5 dias; 4
  });
  it("sem a lista geral do app, um dia vazio não prova nada: null", () => {
    const dias = [...antes, ...depois];
    expect([voltou(conta(dias, [])), voltou(conta(dias, depois)), voltou(conta(dias, [...antes.slice(-2), ...depois])), voltou(conta(dias, [...antes.slice(-3), ...depois]))]).toEqual([null, null, null, DIA_5]);
  });
  it("antes de 26/09/2026 a lista é a semente dos dias em que o app só abriu: não serve de prova", () => {
    const so = (...dias: string[]): Conta => ({ "saude-workout-log": dias, "core-dias-anotados": dias });
    const outubro = de(9, 31).map((d) => dk(10, d));
    const ver = (...setembro: number[]) => voltou(so(...setembro.map((d) => dk(9, d)), ...outubro), { mesIdx: 9, agora: em(2026, 11, 1) });
    expect([ver(26, 27, 28), ver(25, 26, 27)]).toEqual([{ dia: 9 }, null]);
  });
  it("qualquer registro no meio desmente o sumiço: diário, skincare, o gasto daquele dia anotado depois, ou algo que só a lista geral viu", () => {
    const s = conta([...antes, ...depois]), dia = dk(11, 27);
    expect(voltou({ ...s, "journal-entries": { [dia]: { learned: "x" } } })).toBeNull();
    expect(voltou({ ...s, "skincare-night-checked": { [dia]: ["x"] } })).toBeNull();
    expect(voltou({ ...s, "finance-expenses": [{ ...gasto(11, 27), id: nascido(12, 6) }] })).toBeNull();
    expect(voltou(conta([...antes, ...depois], [...antes, -3, ...depois]))).toBeNull();
  });
  it("sumiu novembro inteiro: vale. Mais de 3 meses: não dá pra ver o que ela fazia antes", () => {
    expect(voltou(conta([-60, -58, -55, -50, -47, -45, ...depois]))).toEqual(DIA_5); // usou até 16/10
    const abril = (...cedo: string[]): Conta => { const dias = [...cedo, ...de(5, 30).map((d) => dk(4, d, 2027))]; return { "saude-workout-log": dias, "core-dias-anotados": dias }; };
    const o = { ano: 2027, mesIdx: 3, agora: em(2027, 5, 1) };
    expect([voltou(abril(...de(5, 9).map((d) => dk(1, d, 2027))), o), voltou(abril(...de(5, 9).map(dez)), o)]).toEqual([DIA_5, null]);
  });
  it("nunca no pouco uso, e a volta é só do mês em que aconteceu", () => {
    const dias = [...antes, ...depois].map(data);
    const m = mes({ "saude-workout-log": dias, "core-dias-anotados": dias });
    expect([m.poucoUso, m.voltou]).toEqual([true, null]);
    const seguiu = conta([-60, -58, -55, ...de(-28, 31)]); // voltou em 02/11 e não parou mais
    expect([voltou(seguiu, { mesIdx: 10 }), voltou(seguiu)]).toEqual([{ dia: 2 }, null]);
  });
});

/* ------------------------------------------------------------------ 7. o ano */

describe("7. o ano: só em dezembro, com 2 meses ou mais de registro", () => {
  const treinos = (...meses: number[]) => ({ "saude-workout-log": meses.map((m) => dk(m, m)) });
  it("um item por mês com registro; mês vazio não entra e não deixa buraco", () => {
    expect(montar(treinos(12))!.ano).toBeNull();
    const a = montar(treinos(3, 11, 12))!.ano!;
    expect([a.ano, a.diasComRegistro, a.meses.map((m) => [m.mesIdx, m.mes, m.diasComRegistro])]).toEqual([2026, 3, [[2, "março", 1], [10, "novembro", 1], [11, "dezembro", 1]]]);
    expect(montar(treinos(...de(1, 12)))!.ano!.meses).toHaveLength(12);
  });
  it("em novembro não há ano, e o de outro ano não entra", () => {
    expect(montar(treinos(3, 11), { mesIdx: 10, agora: em(2026, 12, 1) })!.ano).toBeNull();
    expect(montar({ "saude-workout-log": [dk(12, 9, 2025), dez(1)] })!.ano).toBeNull();
  });
  it("cada mês do ano é o mesmo que a retrospectiva daquele mês, e não escolhe objeto nenhum", () => {
    for (const s of [CHEIA, SUMIDA, PREENCHIDA, sorteada(7).s]) {
      const a = montar({ ...s, "finance-perfil-ativo": "pessoal" })!.ano!;
      for (const m of a.meses) {
        expect(m.dados).toEqual(montar({ ...s, "finance-perfil-ativo": "pessoal" }, { mesIdx: m.mesIdx })!.mes);
        expect(m.objetos).toBeUndefined();
      }
    }
  });
  it("o gasto de março anotado em dezembro é de março também aqui", () => {
    const a = montar({ "finance-expenses": [{ ...gasto(3, 9), id: nascido(12, 3) }, gasto(12, 3)] })!.ano!;
    expect(a.meses.map((m) => [m.mes, m.dados.dias])).toEqual([["março", [9]], ["dezembro", [3]]]);
  });
});

/* ------------------------------------------------------------------ 8. conta torta */

describe("8. registro torto não derruba nem inventa", () => {
  it("lixo em toda chave: sai o que presta", () => {
    const lixo = [null, 0, "x", [], {}, [null, 1, "x", []], { [dez(3)]: null }, { x: { y: 1 } }];
    const chaves = [...Object.keys(CHEIA).filter((k) => k !== "saude-workout-log"), "finance-perfis", "finance-custom-categories", "core-rotina-habit-log", "core-mood-log", "finance-2026-dezembro-dueDays", "finance-2026-dezembro-fixed"];
    for (const v of lixo) {
      const m = mes({ ...Object.fromEntries(chaves.map((k) => [k, v])), "saude-workout-log": [dez(1), null, 5, "x"] });
      expect([m.treino, m.financas, m.contas, m.valores]).toEqual([{ diasDeTreino: 1, dias: [1] }, null, null, null]);
    }
  });
});

/* ------------------------------------------------------------------ 9. quem desenha */

describe("9. o motor de verdade lê tudo que sai daqui", () => {
  /** de onde tem que vir o número da linha pequena de cada tela */
  const NUMERO: Record<string, (m: MesDaPrateleira, d: DadosDaPrateleira) => number> = {
    campea: (m) => (m.campea ?? m.categorias![0]).vezes, broto: (m) => m.dias[0], contas: (m) => m.contas!.pagas, azul: (m) => m.financas!.mesesSeguidosNoAzul, semgastar: (m) => m.semGastar!.dias.length, guardei: (m) => m.guardei!.dias.length,
    treino: (m) => m.treino!.diasDeTreino, habito: (m) => m.rotina!.habitoCampeao!.vezes, agua: (m) => m.agua!.diasNaMeta, foco: (m) => Object.values(m.foco!.minutosPorDia).filter((min) => min > 0).length,
    skincare: (m) => m.skincare!.dias.length, estudos: (m) => m.estudos!.dias.length, sono: (m) => m.sono!.noitesNaMeta.length, ritual: (m) => m.ritual!.manhas.length, pet: (m) => m.pet!.dias.length,
    momentos: (m) => m.momentos!.vezes, leitura: (m) => m.leitura!.livros.length, voltei: (m) => m.voltou!.dia, ano: (_m, d) => d.ano!.diasComRegistro,
  };
  /** Lê cada frase e cada linha de cada tela, em cada opção e estado. Devolve as telas que escreveram número. */
  const leTudo = (d: DadosDaPrateleira): string[] => {
    const telas = motor.roteiro(d, {});
    expect([telas[0].id, telas.some((t) => t.id === "resumo"), telas.every((t) => t.duracaoMs > 0)]).toEqual(["abertura", true, true]);
    const comNumero: string[] = [];
    for (const { id } of telas) for (const estado of [{}, { valores: true }, { esconderNome: true, esconderTitulos: true }]) for (let i = 0, n = 1; i < n; i++) {
      const { frase, linha, opcoes } = motor.textos(d, id, { ...estado, frase: { [id]: i } });
      n = opcoes;
      expect(`${frase} | ${linha ?? ""}`).not.toMatch(/undefined|NaN|null|Infinity|\[object|SEGREDO/);
      if (!("valores" in estado)) expect(`${frase} | ${linha ?? ""}`).not.toContain("R$");
      const numero = linha?.match(/\d+/)?.[0];
      if (!NUMERO[id] || !numero) continue;
      expect([id, linha, +numero]).toEqual([id, linha, NUMERO[id](d.mes, d)]);
      comNumero.push(id);
    }
    return comNumero;
  };
  it("a conta cheia, as da virada e cada chave dela sozinha", () => {
    for (const s of [CHEIA, SUMIDA, PREENCHIDA, SEM_CARIMBO, FATURA, ...Object.entries(CHEIA).map(([k, v]) => ({ [k]: v }))]) for (const mesIdx of [9, 10, 11]) { const d = montar(s, { mesIdx }); if (d) leTudo(d); }
  });
  it("cada área em dose de virar tela", () => {
    const n = de(1, 16), anotou = [...de(1, 25).map((d) => dk(11, d)), ...de(12, 28).map(dez)];
    const contas: Conta[] = [
      CHEIA, { "finance-sem-gasto": porDia(n, true) }, { "conquistas-acoes-caderno": { poupar: n.map(dez) } }, { "saude-workout-log": anotou, "core-dias-anotados": anotou }, { "rotina-habit-log": porDia(n, ["Ler 10 páginas"]) },
      { "core-saude-water": porDia(n, 9) }, { "pomodoro-log": porDia(n, 50) }, { "skincare-night-checked": porDia(n, ["x"]) }, { "estudos-sessoes": n.map((d) => ({ data: dez(d), curso: "SEGREDO", minutos: 30 })) }, { "sleep-log": porDia(n, 9), "ritual-morning-checked": porDia(n, ["x"]) },
      { "pet-list": CHEIA["pet-list"], ...Object.fromEntries(n.map((d) => [`pet-routine-${dez(d)}`, { p1: { food: true } }])) }, { "rel-moments": n.map((d) => ({ id: `m${d}`, person: "SEGREDO", date: dez(d), description: "SEGREDO" })) },
      { "lib-books": n.map((d) => ({ id: `b${d}`, title: `Livro ${d}`, status: "lido", endDate: dez(d) })) }, { "finance-expenses": gastos("delivery", 16) },
      { "saude-workout-log": n.map(dez), "finance-dueDays": CHEIA["finance-dueDays"], "finance-dueDays-mes": "2026-12" },
      { "saude-workout-log": [dez(20)] }, // quem usou pouco: a tela do começo
    ];
    const telas = new Set(contas.flatMap((s) => leTudo(montar(s)!)));
    // sono e ritual podem ficar sem tela (o motor ainda não tem o objeto deles)
    expect(Object.keys(NUMERO).filter((id) => !telas.has(id) && id !== "sono" && id !== "ritual")).toEqual([]);
  });
  it("80 contas sorteadas", () => {
    for (const n of de(1, 80)) { const { s, agora } = sorteada(n); const d = montar(s, { agora }); if (d) leTudo(d); }
  });
});
