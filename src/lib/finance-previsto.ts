/**
 * PREVISTO (v1029, 20/11): receita/gasto com data FUTURA dentro do MÊS CORRENTE.
 *
 * Pedido nº 1 de Finanças (6 clientes): "os valores entram no saldo mesmo quando estão programados para uma
 * data futura". Mês futuro já ia pra planilha do mês dele (lib/finance-receita-futura). Faltava o resto do mês
 * corrente: salário do dia 30 lançado no dia 20 já somava no saldo do dia 20.
 *
 * REGRA (uma só pro app inteiro):
 *   - "previsto" = data (YYYY-MM-DD) DEPOIS de hoje e no MESMO mês de hoje. "Hoje" é o dia no fuso de Brasília.
 *   - SALDO ATUAL (saldo do mês, receitas, despesas, quanto posso gastar, limites, gráficos, relatórios,
 *     conquistas, retrospectiva, Home) conta SÓ o que já aconteceu. No dia da data ele passa a contar sozinho.
 *   - PROJEÇÃO DO FIM DO MÊS (previsaoDoMes) conta o previsto: é exatamente o "projetado".
 *   - Só a CONTA muda. Nada é regravado: o item fica na mesma chave, com a mesma data, e aparece na lista com
 *     o rótulo "Previsto".
 *   - Mês passado (arquivado) não tem previsto: tudo lá já aconteceu. Item sem data ou com data inválida conta
 *     (comportamento de sempre). Item de mês futuro que ficou no balde corrente (antes de 01/11) também conta
 *     como sempre — a regra é só pro mês corrente.
 */
import { reais } from "@/lib/dinheiro";

/** Hoje (YYYY-MM-DD) no fuso de Brasília. Sem Intl com fuso, cai no dia local. */
export const hojeBRT = (agora: Date = new Date()): string => {
  try {
    const partes = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(agora);
    const p = (t: string) => partes.find((x) => x.type === t)?.value ?? "";
    const s = `${p("year")}-${p("month")}-${p("day")}`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  } catch { /* Intl sem fuso */ }
  return `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, "0")}-${String(agora.getDate()).padStart(2, "0")}`;
};

/** "YYYY-MM" de hoje em Brasília. */
export const mesDeHojeBRT = (agora: Date = new Date()): string => hojeBRT(agora).slice(0, 7);

const dataDoItem = (item: unknown): string | null => {
  const d = (item as { date?: unknown } | null | undefined)?.date;
  if (typeof d !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d.trim());
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12 || Number(m[3]) < 1 || Number(m[3]) > 31) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
};

/** O item tem data futura dentro do mês corrente (Brasília)? */
export const ehPrevisto = (item: unknown, agora: Date = new Date()): boolean => {
  const data = dataDoItem(item);
  if (!data) return false;
  const hoje = hojeBRT(agora);
  return data.slice(0, 7) === hoje.slice(0, 7) && data > hoje;
};

/** Separa o que já conta no saldo (`valem`) do que é previsto. Mês que não é o de hoje: tudo vale. */
export const separarPrevistos = <T>(
  lista: T[] | null | undefined,
  agora: Date = new Date(),
  mesId?: string,
): { valem: T[]; previstos: T[] } => {
  const itens = Array.isArray(lista) ? lista : [];
  if (mesId && mesId !== mesDeHojeBRT(agora)) return { valem: itens, previstos: [] };
  const valem: T[] = [];
  const previstos: T[] = [];
  for (const i of itens) (ehPrevisto(i, agora) ? previstos : valem).push(i);
  return { valem, previstos };
};

/** Valor numérico de um lançamento (receita aceita `amount` antigo); lixo vale 0. */
export const valorDoLancamento = (i: unknown): number => {
  const o = i as { value?: unknown; amount?: unknown } | null | undefined;
  const v = Number(o?.value);
  if (o?.value !== null && o?.value !== undefined && Number.isFinite(v)) return v;
  const a = Number(o?.amount);
  return Number.isFinite(a) ? a : 0;
};

/** Só os que já contam (sem os previstos). */
export const queJaContam = <T>(lista: T[] | null | undefined, agora: Date = new Date(), mesId?: string): T[] =>
  separarPrevistos(lista, agora, mesId).valem;

/** Soma do que já conta. */
export const somaQueJaConta = (lista: unknown[] | null | undefined, agora: Date = new Date(), mesId?: string): number =>
  queJaContam(lista, agora, mesId).reduce<number>((s, i) => s + valorDoLancamento(i), 0);

/** Soma dos previstos (pra projeção do fim do mês). */
export const somaPrevista = (lista: unknown[] | null | undefined, agora: Date = new Date(), mesId?: string): number =>
  separarPrevistos(lista, agora, mesId).previstos.reduce<number>((s, i) => s + valorDoLancamento(i), 0);

/** A linha do toast ao anotar um previsto ("Previsto pro dia 30: entra no saldo nesse dia."), ou null. */
export const avisoDePrevisto = (item: unknown, agora: Date = new Date()): string | null => {
  if (!ehPrevisto(item, agora)) return null;
  const dia = Number(String((item as { date?: string }).date).slice(8, 10));
  return `Previsto pro dia ${dia}: entra no saldo nesse dia.`;
};

/** A receita prevista que entra primeiro (a de data mais próxima) + o total previsto do mês. null sem prevista. */
export const proximaReceitaPrevista = (
  incomes: unknown[] | null | undefined,
  agora: Date = new Date(),
): { descricao: string; valor: number; dia: number; total: number; quantas: number } | null => {
  const previstas = separarPrevistos(incomes, agora).previstos
    .filter((i) => valorDoLancamento(i) > 0)
    .sort((a, b) => String((a as { date?: string }).date).localeCompare(String((b as { date?: string }).date)));
  if (previstas.length === 0) return null;
  const p = previstas[0] as { description?: unknown; date?: string };
  return {
    descricao: String(p.description ?? "").trim(),
    valor: valorDoLancamento(p),
    dia: Number(String(p.date).slice(8, 10)),
    total: previstas.reduce<number>((s, i) => s + valorDoLancamento(i), 0),
    quantas: previstas.length,
  };
};

/** "Salário de R$ 3.000 entra dia 30. A partir desse dia, aqui aparece quanto dá pra gastar." (+ "e mais R$ X previstos") */
export const textoDaReceitaQueVem = (p: { descricao: string; valor: number; dia: number; total: number; quantas: number }): string => {
  const nome = p.descricao ? `${p.descricao[0].toUpperCase()}${p.descricao.slice(1)}` : "Sua receita";
  const mais = p.quantas > 1 ? ` (e mais R$ ${reais(p.total - p.valor)} previstos)` : "";
  return `${nome} de R$ ${reais(p.valor)} entra dia ${p.dia}${mais}. A partir desse dia, aqui aparece quanto dá pra gastar.`;
};
