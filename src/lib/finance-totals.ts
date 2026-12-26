/**
 * Fonte única dos números agregados do módulo Finanças.
 *
 * Regra da casa: "despesas do mês" = fixas + variáveis + parcelas do mês +
 * contas AVULSAS do mês (17/10, ver computeLooseBillsOutflow).
 * Todas as telas (Dashboard, Relatórios, Saúde Financeira, barra de resumo)
 * derivam saldo e taxa de poupança DESTAS funções — nenhum componente pode
 * ter fórmula própria, senão as telas divergem (ex.: Relatórios -75,2% vs
 * Saúde -89,1% pro mesmo mês, bug corrigido em 07/2026).
 */

import { cartaoDoId } from "@/lib/finance-faturas";

/** Saída mensal total: custos fixos + variáveis + parcelas + contas avulsas
 *  do mês. `looseBills` é OBRIGATÓRIO de propósito (17/10): quem soma a saída
 *  tem que decidir de onde vêm as avulsas daquele mês
 *  (computeLooseBillsOutflow) — esquecer = a conta paga sumir de novo. */
export const computeMonthlyOutflow = (
  totalVariableExpenses: number,
  totalFixedExpenses: number,
  monthlyInstallments: number,
  looseBills: number,
): number => totalVariableExpenses + totalFixedExpenses + monthlyInstallments + looseBills;

/** Taxa de poupança (%) sobre a saída mensal total. */
export const computeSavingsRate = (totalIncome: number, monthlyOutflow: number): number =>
  totalIncome > 0 ? ((totalIncome - monthlyOutflow) / totalIncome) * 100 : 0;

/** Saldo do mês: renda − saída mensal total. */
export const computeMonthlyBalance = (totalIncome: number, monthlyOutflow: number): number =>
  totalIncome - monthlyOutflow;

/** Contas em aberto: valor real quando cadastrado; média dos fixos como
 *  fallback pra conta sem valor. Usado pelo Dashboard E pelo Pergunte ao CORE
 *  — os dois têm que falar o mesmo número. */
export const computeUnpaidBillsEstimate = (dueDays: any[], fixedExpenses: any[]): number => {
  const fixedTotal = fixedExpenses.reduce((s: number, e: any) => s + (e.value || 0), 0);
  const avgBillValue = fixedExpenses.length > 0 ? fixedTotal / fixedExpenses.length : 0;
  const unpaid = (dueDays ?? []).flatMap((d: any) => (Array.isArray(d?.bills) ? d.bills.filter((b: any) => !b?.paid) : []));
  return unpaid.reduce(
    (s: number, b: any) => s + (typeof b?.value === "number" && b.value > 0 ? b.value : avgBillValue), 0);
};

/** A conta já está em OUTRO termo da saída? A gerada por um custo fixo
 *  (`fixedId` de um fixo que existe) está em "fixos"; a fatura do cartão
 *  (gasto + parcela) está em "variáveis"/"parcelas". Conta com `fixedId` de
 *  um fixo apagado é avulsa (o fixo não a conta mais). */
const jaNaSaidaPorOutroTermo = (b: any, fixos: Set<unknown>) =>
  (b?.fixedId && fixos.has(b.fixedId)) || cartaoDoId(b?.id) !== null;

const contasAvulsas = (dueDays: any[], fixedExpenses: any[]): any[] => {
  const fixos = new Set((fixedExpenses ?? []).map((f: any) => f?.id).filter(Boolean));
  return (dueDays ?? []).flatMap((d: any) =>
    Array.isArray(d?.bills) ? d.bills.filter((b: any) => b && !jaNaSaidaPorOutroTermo(b, fixos)) : []);
};

const temValor = (b: any) => typeof b?.value === "number" && b.value > 0;

/**
 * CONTA AVULSA DO MÊS = SAÍDA DO MÊS (17/10, achado do dono testando).
 *
 * A conta lançada direto no calendário do MEU MÊS (Netflix, IPVA, boleto),
 * sem custo fixo por trás, só era RESERVADA no "quanto posso gastar" enquanto
 * estava em aberto e nunca entrava no "Saldo do mês". Marcar como paga só
 * invertia a flag: saía da reserva e não virava gasto — o dinheiro sumia de
 * todas as contas e o "quanto posso gastar" SUBIA depois de pagar.
 *
 * Agora ela é tratada como os custos fixos: entra na saída do mês desde que é
 * criada, paga ou não. O ✓ de pago só mexe em alertas e lembretes.
 *
 * Só a conta COM valor: sem valor não há número pra pôr no "Saiu" (a média
 * dos fixos é chute, e chute não entra em saldo). A sem valor continua
 * reservada no "quanto posso gastar" — ver computeUnpaidOutsideOutflow.
 *
 * `dueDays` é o balde DO MÊS que se está somando (mês corrente =
 * `finance-dueDays`; outro mês = a chave dele). Conta de outro mês nunca entra.
 */
export const computeLooseBillsOutflow = (dueDays: any[], fixedExpenses: any[]): number =>
  contasAvulsas(dueDays, fixedExpenses).reduce((s: number, b: any) => s + (temValor(b) ? b.value : 0), 0);

/** As MESMAS contas que computeLooseBillsOutflow soma, uma a uma e com o dia em que vencem (07/11, bug
 *  "relatorio-fatura"): o RELATÓRIOS lista cada uma como linha própria, em vez de escondê-las dentro do
 *  "dia a dia". A soma dos `value` desta lista é sempre igual a computeLooseBillsOutflow. */
export const listarContasAvulsasDoMes = (dueDays: any[], fixedExpenses: any[]): { day: number; bill: any }[] => {
  const fixos = new Set((fixedExpenses ?? []).map((f: any) => f?.id).filter(Boolean));
  return (dueDays ?? []).flatMap((d: any) =>
    (Array.isArray(d?.bills) ? d.bills : [])
      .filter((b: any) => b && !jaNaSaidaPorOutroTermo(b, fixos) && temValor(b))
      .map((bill: any) => ({ day: d?.day, bill })));
};

/** Avulsas de um mês que NÃO é o corrente (arquivo do mês passado, planilha
 *  de mês futuro). Conta nascida de custo fixo (`fixedId`) nunca entra aqui:
 *  o retrato dos fixos daquele mês pode não existir (antes de 26/09 ninguém
 *  arquivava fixos; mês futuro usa fixo PROJETADO, com outro id) e a conta
 *  viraria "avulsa órfã" — o aluguel contado como conta solta. */
export const computeArchivedLooseBillsOutflow = (dueDays: any[], fixedExpenses: any[]): number =>
  computeLooseBillsOutflow(
    (dueDays ?? []).map((d: any) => ({ ...d, bills: Array.isArray(d?.bills) ? d.bills.filter((b: any) => !b?.fixedId) : [] })),
    fixedExpenses,
  );

/** A RESERVA de contas: só o que AINDA NÃO está na saída do mês.
 *  - (26/09) conta de custo fixo e fatura do cartão já entram em
 *    computeMonthlyOutflow — descontar de novo tirava o mesmo dinheiro duas
 *    vezes (um fixo de R$ 100 derrubava o disponível em R$ 200);
 *  - (17/10) a avulsa COM valor também já está na saída
 *    (computeLooseBillsOutflow), paga ou não.
 *  Sobra a avulsa SEM valor: reservada pela média dos fixos (a mesma
 *  estimativa do "A vencer"), PAGA OU NÃO — pagar não devolve dinheiro, então
 *  o ✓ não pode fazer o "quanto posso gastar" subir. Pra parar de reservar o
 *  chute, a pessoa põe o valor na conta.
 *  O total de contas a pagar (pra MOSTRAR) continua em computeUnpaidBillsEstimate. */
export const computeUnpaidOutsideOutflow = (dueDays: any[], fixedExpenses: any[]): number => {
  const semValor = contasAvulsas(dueDays, fixedExpenses).filter((b: any) => !temValor(b));
  if (semValor.length === 0) return 0;
  const fixedTotal = (fixedExpenses ?? []).reduce((s: number, e: any) => s + (e?.value || 0), 0);
  const avgBillValue = (fixedExpenses ?? []).length > 0 ? fixedTotal / fixedExpenses.length : 0;
  return semValor.length * avgBillValue;
};

/** "Quanto posso gastar hoje": saldo atual − reserva (avulsas sem valor),
 *  dividido pelos dias que faltam no mês CONTANDO HOJE (hoje também é dia de
 *  gastar; sem o +1, no último dia do mês dividia por 0 e mostrava tudo). */
export const computeDailyBudget = (
  totalIncome: number,
  monthlyOutflow: number,
  dueDays: any[],
  fixedExpenses: any[],
  now: Date = new Date(),
  gastoPrevisto: number = 0,
) => {
  const day = now.getDate();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const remainingDays = daysInMonth - day + 1;
  const unpaidBillsEstimate = computeUnpaidOutsideOutflow(dueDays, fixedExpenses);
  const currentBalance = totalIncome - monthlyOutflow;
  /* (v1029, lib/finance-previsto) o GASTO PREVISTO (data depois de hoje neste mês) não está no saldo atual, mas o
     dinheiro já tem destino: fica RESERVADO aqui, como a conta sem valor. A RECEITA prevista não entra — só no dia. */
  const gastoPrevistoReservado = Number.isFinite(gastoPrevisto) ? Math.max(0, gastoPrevisto) : 0;
  const availableReal = currentBalance - unpaidBillsEstimate - gastoPrevistoReservado;
  const perDay = availableReal / remainingDays;
  return { availableReal, perDay, remainingDays, unpaidBillsEstimate, gastoPrevistoReservado, currentBalance, cantSpend: availableReal <= 0 };
};

/** 1.0.22 (28/10): a COR do "quanto posso gastar hoje" (verde/laranja/vermelho), tirada de dentro do Dashboard pra
 *  a versão compacta do topo do MEU FINANCEIRO (components/finance/PodeGastarCompacto) pintar igual. A conta é a de
 *  sempre: "bom" quando o por-dia passa de 80% do ideal (renda − fixos ÷ dias do mês). Não muda número nenhum. */
export const statusDoPodeGastar = (
  base: { cantSpend: boolean; perDay: number },
  totalIncome: number,
  fixedExpenses: any[],
  now: Date = new Date(),
): "good" | "warning" | "danger" => {
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const fixedCostsRecorded = (fixedExpenses ?? []).reduce((s: number, e: any) => s + (e?.value || 0), 0);
  const idealPerDay = totalIncome > 0 ? (totalIncome - fixedCostsRecorded) / daysInMonth : 0;
  return base.cantSpend ? "danger" : base.perDay > idealPerDay * 0.8 ? "good" : "warning";
};

/**
 * PREVISÃO DO FIM DO MÊS (07/11, bug "pergunte-ritmo") — a conta saiu de dentro do Dashboard pra cá, pro
 * Pergunte ao CORE ("Tô melhor que mês passado?") usar a MESMA. O Pergunte multiplicava a saída inteira
 * (aluguel, parcelas e avulsas junto) pelos dias do mês: no dia 7, com aluguel de R$ 2.000, "fecha em
 * ~R$ 9.000" enquanto o Dashboard dizia "sobra R$ 571".
 *
 * Só as VARIÁVEIS seguem o ritmo do dia. Fixos, parcelas (valor fixo do mês) e contas avulsas com valor
 * (17/10) já estão inteiros em `monthlyOutflow` e entram uma vez. A avulsa SEM valor ainda não está na
 * saída: entra pela estimativa de computeUnpaidOutsideOutflow (o mesmo número do "quanto posso gastar").
 *
 * (07/11, bug "previsao-fatura") A FATURA QUE VEIO DO MÊS PASSADO (lib/finance-fatura, variaveisMes.doMesAnterior:
 * a compra no crédito depois do fechamento do mês anterior) também é valor fechado: entra uma vez, não é ritmo.
 * Sem tirá-la, em 1º/11 a TV de R$ 1.000 de 28/10 virava "R$ 1.000 por dia" e o mês "fechava em R$ 30.000".
 * Sem cartão com fechamento/vencimento ela é 0 e a conta é a de sempre.
 */
export const previsaoDoMes = ({
  totalIncome, monthlyOutflow, fixedExpenses, monthlyInstallments, dueDays, faturaDoMesAnterior = 0, agora = new Date(),
  receitaPrevista = 0, gastoPrevisto = 0,
}: {
  totalIncome: number;
  /** A saída do mês (computeMonthlyOutflow) — fixos + variáveis + parcelas + avulsas. */
  monthlyOutflow: number;
  fixedExpenses: any[];
  monthlyInstallments: number;
  dueDays: any[];
  /** A parte das variáveis que veio da fatura do mês anterior (soma de variaveisMes.doMesAnterior) — já dentro de
   *  monthlyOutflow; fica fora do ritmo do dia. */
  faturaDoMesAnterior?: number;
  agora?: Date;
  /** (v1029, lib/finance-previsto) Receita/gasto com data depois de hoje neste mês: ficam FORA do saldo atual
   *  (`totalIncome`/`monthlyOutflow`) e entram AQUI, inteiros, uma vez — o projetado é exatamente pra isso.
   *  O gasto previsto não vira ritmo do dia (é valor marcado, como a fatura do mês passado). */
  receitaPrevista?: number;
  gastoPrevisto?: number;
}) => {
  const day = agora.getDate();
  const daysInMonth = new Date(agora.getFullYear(), agora.getMonth() + 1, 0).getDate();
  const remainingDays = daysInMonth - day;
  const fixedCostsRecorded = (fixedExpenses ?? []).reduce((s: number, e: any) => s + (e?.value || 0), 0);
  const faturaAnterior = Number.isFinite(faturaDoMesAnterior) ? Math.max(0, faturaDoMesAnterior) : 0;
  const variableSpent = Math.max(0, monthlyOutflow - fixedCostsRecorded - monthlyInstallments - computeLooseBillsOutflow(dueDays, fixedExpenses) - faturaAnterior);
  const dailyVariableRate = day > 0 ? variableSpent / day : 0;
  const projectedVariableRemaining = dailyVariableRate * remainingDays;
  const unpaidBillsEstimate = computeUnpaidOutsideOutflow(dueDays, fixedExpenses);
  /** Quanto o mês fecha de saída nesse ritmo. */
  const receitaFutura = Number.isFinite(receitaPrevista) ? Math.max(0, receitaPrevista) : 0;
  const gastoFuturo = Number.isFinite(gastoPrevisto) ? Math.max(0, gastoPrevisto) : 0;
  const saidaProjetada = monthlyOutflow + unpaidBillsEstimate + projectedVariableRemaining + gastoFuturo;
  return {
    day, daysInMonth, remainingDays, fixedCostsRecorded, variableSpent, dailyVariableRate,
    projectedVariableRemaining, unpaidBillsEstimate, saidaProjetada,
    receitaPrevista: receitaFutura, gastoPrevisto: gastoFuturo,
    projectedBalance: totalIncome + receitaFutura - saidaProjetada,
    totalAlreadySpent: monthlyOutflow,
  };
};
