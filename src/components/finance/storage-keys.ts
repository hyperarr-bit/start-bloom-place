import { doPerfil, perfilAtivoLocal } from "@/lib/finance-perfil";
import { variaveisDoMesLidas } from "@/lib/finance-fatura";
import { mesIdDe } from "@/lib/finance-parcelas";
import { queJaContam } from "@/lib/finance-previsto";
// Shared finance storage key utilities.
//
// IMPORTANT: All app data is stored in localStorage under a per-user prefix
// (`u:{userId}:{key}`) to prevent cross-account leakage on shared browsers.
// The helpers below accept a `userId` argument to build the right key.

export const monthNames = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

export const getCurrentMonthName = () => monthNames[new Date().getMonth()];
export const getCurrentYear = () => new Date().getFullYear();

export const getMonthKey = (month: string) =>
  month.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export const getMonthIndex = (month: string) => monthNames.indexOf(month);

export const isCurrentMonth = (month: string) => month === getCurrentMonthName();

/**
 * Migrate old format keys (finance-month-{monthkey}-*) to year-prefixed format.
 * Runs once per session. Old keys are removed after migration.
 *
 * NOTE: This migration only touches non-prefixed legacy keys. Per-user
 * namespaced keys (`u:...`) are written by the user-data hook and do not need
 * to be migrated here.
 */
const MIGRATION_FLAG = "finance-keys-migrated-v2";

export const migrateOldKeys = () => {
  if (typeof window === "undefined") return;
  if (localStorage.getItem(MIGRATION_FLAG)) return;

  const currentYear = getCurrentYear();
  const currentMonthIdx = new Date().getMonth();

  const oldKeyPattern = /^finance-month-([a-z]+)-(.+)$/;
  const keysToMigrate: { oldKey: string; newKey: string }[] = [];

  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key) continue;
    const match = key.match(oldKeyPattern);
    if (!match) continue;

    const monthKey = match[1];
    const suffix = match[2];

    const monthIdx = monthNames.findIndex(m => getMonthKey(m) === monthKey);
    if (monthIdx === -1) continue;

    const year = monthIdx > currentMonthIdx ? currentYear - 1 : currentYear;
    const newKey = `finance-${year}-${monthKey}-${suffix}`;
    keysToMigrate.push({ oldKey: key, newKey });
  }

  for (const { oldKey, newKey } of keysToMigrate) {
    const value = localStorage.getItem(oldKey);
    if (value && !localStorage.getItem(newKey)) {
      localStorage.setItem(newKey, value);
    }
    localStorage.removeItem(oldKey);
  }

  localStorage.setItem(MIGRATION_FLAG, "1");
};

migrateOldKeys();

/**
 * Returns the LOGICAL storage key prefix for a given month and year.
 * These are the keys used inside `useUserData` (Supabase) — they are NOT the
 * physical localStorage keys. To read from localStorage directly, wrap each
 * key with `userKeyOf(userId, key)`.
 */
export const getFinanceStorageKeys = (month: string, year?: number) => {
  const targetYear = year ?? getCurrentYear();
  const isNow = isCurrentMonth(month) && targetYear === getCurrentYear();

  if (isNow) {
    return {
      incomes: "finance-incomes",
      expenses: "finance-expenses",
      fixed: "finance-fixed-expenses",
      dueDays: "finance-dueDays",
      notes: "finance-notes",
      installments: "finance-installments",
    };
  }

  const key = getMonthKey(month);
  return {
    incomes: `finance-${targetYear}-${key}-incomes`,
    expenses: `finance-${targetYear}-${key}-expenses`,
    fixed: `finance-${targetYear}-${key}-fixed`,
    dueDays: `finance-${targetYear}-${key}-dueDays`,
    notes: `finance-${targetYear}-${key}-notes`,
    installments: `finance-${targetYear}-${key}-installments`,
  };
};

/**
 * Build the physical localStorage key for a given user + logical key.
 * Returns null when no user is provided (caller should treat as "no data").
 */
export const userKeyOf = (userId: string | null | undefined, logicalKey: string): string | null => {
  if (!userId) return null;
  return `u:${userId}:${logicalKey}`;
};

const readJsonForUser = (userId: string | null | undefined, logicalKey: string): any => {
  // Demo (/preview/:module): não há usuário e os dados moram num store em
  // memória exposto pelo PreviewUserDataProvider. Sem este fallback, os
  // leitores diretos de localStorage (gráficos do Dashboard, comparação de
  // meses, virada de mês) renderizam vazios na demo.
  if (!userId && typeof window !== "undefined" && (window as any).__PREVIEW_SEEDS__) {
    const v = (window as any).__PREVIEW_SEEDS__[logicalKey];
    return v === undefined ? null : v;
  }
  const k = userKeyOf(userId, logicalKey);
  if (!k) return null;
  try {
    const raw = localStorage.getItem(k);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
};

const writeJsonForUser = (userId: string | null | undefined, logicalKey: string, value: any) => {
  const k = userKeyOf(userId, logicalKey);
  if (!k) return;
  try { localStorage.setItem(k, JSON.stringify(value)); } catch {}
};

/**
 * Read month totals from localStorage for the given user.
 * Returns zeros when no user / no data.
 */
/**
 * 03/09: os totais seguem o PERFIL ATIVO (PF/PJ) por padrão — Dashboard,
 * comparação de meses, retrospectiva e Pergunte ao CORE somavam a empresa
 * junto com o pessoal. `perfil` explícito (ou PERFIL_TODOS) sobrepõe.
 * Leitores de cópia/arquivo (virada de mês) usam readMonthData, que segue cru.
 */
export const getMonthTotals = (month: string, userId: string | null | undefined, year?: number, perfil?: string) => {
  const targetYear = year ?? getCurrentYear();
  const keys = getFinanceStorageKeys(month, targetYear);
  const p = perfil ?? perfilAtivoLocal(userId);

  const incomes = doPerfil(readJsonForUser(userId, keys.incomes) || [], p);
  const fixed = doPerfil(readJsonForUser(userId, keys.fixed) || [], p);
  const installments = doPerfil(readJsonForUser(userId, keys.installments) || [], p);
  // (07/11, bug "dois-numeros") variáveis pela REGRA DA FATURA, como a tela: a chave do mês + a do anterior
  // (lib/finance-fatura `variaveisDoMesLidas`). Somar a chave crua dava outro número pro mesmo mês na Comparação
  // e no Balanço. Sem cartão com fechamento cadastrado, é a soma crua de sempre.
  const variaveis = variaveisDoMesLidas(mesIdDe(month, targetYear), (chave) => readJsonForUser(userId, chave), p);

  return {
    // (v1029) mês de hoje: receita com data depois de hoje só no dia (lib/finance-previsto)
    receitas: queJaContam(incomes as any[], new Date(), mesIdDe(month, targetYear)).reduce((s: number, i: any) => s + (i.value || 0), 0),
    custosFixos: fixed.reduce((s: number, e: any) => s + (e.value || 0), 0),
    custosVariaveis: variaveis.total,
    dividas: installments.reduce(
      /* A PARCELA DO MÊS, não a dívida inteira (05/11, PDF de cliente: o balanço anual caía -5.260 com a fatura em 830).
         Mesma regra de `valorDaParcelaNoMes` e `mesDeInicio`, escrita aqui porque lib/finance-parcelas importa deste arquivo. */
      (s: number, i: any) => {
        const k = Number.isInteger(i.parcelaDoMes) && i.parcelaDoMes >= 1 ? i.parcelaDoMes : (i.paidInstallments || 0) + 1;
        const mesDaData = typeof i.date === "string" ? i.date.slice(0, 7) : "";
        const ehMes = (v: unknown) => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
        const naoComecou = k === 1 && !i.levada && ehMes(mesDaData) && ehMes(i.startMonth) && mesDaData > i.startMonth;
        return s + (k <= (i.totalInstallments || 0) && !naoComecou ? i.installmentValue || 0 : 0);
      }, 0
    ),
  };
};

// Helpers re-exported for callers that need to read/write raw arrays.
export const readMonthData = (userId: string | null | undefined, logicalKey: string) =>
  readJsonForUser(userId, logicalKey);
export const writeMonthData = (userId: string | null | undefined, logicalKey: string, value: any) =>
  writeJsonForUser(userId, logicalKey, value);

/**
 * Anos que têm algum lançamento ARQUIVADO (`finance-{ano}-{mes}-*`), pra quem
 * monta uma lista de meses atravessando anos (Comparação Mensal, 09/09 —
 * pedido de cliente: comparar dezembro de 2025 com janeiro de 2026).
 *
 * Varre as chaves do usuário no aparelho (e as seeds da demo quando não há
 * usuário). Custo desprezível — algumas centenas de chaves — e de propósito
 * SEM olhar o perfil: a lista de opções não pode encolher quando a pessoa
 * troca de chip PF/PJ. Lista vazia `[]` não conta: mês arquivado sem nada não
 * é motivo pra oferecer o ano inteiro.
 */
export const anosComLancamentos = (userId: string | null | undefined): number[] => {
  const anos = new Set<number>();
  const padrao = /^finance-(\d{4})-[a-z]+-(incomes|expenses|fixed|installments)$/;
  const considerar = (logica: string, valor: unknown) => {
    const m = logica.match(padrao);
    if (m && Array.isArray(valor) && valor.length > 0) anos.add(Number(m[1]));
  };
  try {
    if (typeof window === "undefined") return [];
    const seeds = (window as any).__PREVIEW_SEEDS__;
    if (!userId && seeds) {
      for (const k of Object.keys(seeds)) considerar(k, seeds[k]);
      return [...anos].sort((a, b) => a - b);
    }
    const prefixo = userKeyOf(userId, "");
    if (!prefixo) return [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(prefixo)) continue;
      const logica = k.slice(prefixo.length);
      if (!padrao.test(logica)) continue;
      try { considerar(logica, JSON.parse(localStorage.getItem(k) || "null")); } catch { /* chave corrompida: ignora */ }
    }
  } catch { /* sem localStorage: sem anos */ }
  return [...anos].sort((a, b) => a - b);
};
