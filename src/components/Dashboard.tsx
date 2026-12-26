import { LembreteDoLimite } from "@/components/finance/LembreteDoLimite";
import { reais } from "@/lib/dinheiro";
import { usePaletaGrafico } from "@/lib/paleta-grafico";
import { lazy, Suspense, useMemo, useState, type ReactNode } from "react";
import { trackEvent } from "@/lib/analytics";
import { EV_MAIS_GRAFICOS } from "@/lib/financas-painel-limpo";
import { EV_CARD_CONTA_ABRIR, cardsSimplesLigados, guardarForcaCardsDaUrl } from "@/lib/financas-cards-simples";
import { praHojeDoDia } from "@/lib/montar-financas";
import { localDayKey } from "@/lib/utils";
// Gráficos (recharts) num chunk próprio — ver components/finance/DashboardGraficos.tsx (22/09).
const GraficoCategorias = lazy(() => import("@/components/finance/DashboardGraficos").then((m) => ({ default: m.GraficoCategorias })));
const GraficoReceitasDespesas = lazy(() => import("@/components/finance/DashboardGraficos").then((m) => ({ default: m.GraficoReceitasDespesas })));
const GraficoPatrimonio = lazy(() => import("@/components/finance/DashboardGraficos").then((m) => ({ default: m.GraficoPatrimonio })));
import { AlertTriangle, Bell, CheckCircle, TrendingUp, TrendingDown, Calendar, DollarSign, Lightbulb, Clock, ArrowRight, Lock, ShoppingCart, CreditCard, Banknote, Smartphone, Receipt, Wallet, ChevronDown, ChevronRight } from "lucide-react";
import { getCurrentYear } from "@/components/finance/storage-keys";
import { totaisDoMes } from "@/components/finance/MonthComparison";
import { perfilAtivoLocal } from "@/lib/finance-perfil";
import { computeDailyBudget, previsaoDoMes, statusDoPodeGastar } from "@/lib/finance-totals";
import { ehPrevisto, proximaReceitaPrevista, textoDaReceitaQueVem } from "@/lib/finance-previsto";
import { useAuth } from "@/hooks/use-auth";
import { useMesCorrente, useVersaoDaVirada } from "@/hooks/use-virada-do-mes";
import { useFinanceCategories } from "@/lib/finance-categories";
import { Progress } from "@/components/ui/progress";

const ALL_MONTHS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

interface Expense {
  id: string;
  description: string;
  category: string;
  value: number;
  date: string;
}

interface DueDay {
  day: number;
  bills: { id: string; name: string; paid: boolean }[];
}

interface FixedExpense {
  id: string;
  description: string;
  category: string;
  value: number;
  paymentMethod: string;
  cardName?: string;
  day?: number;
}

interface Income {
  id: string;
  description: string;
  value: number;
  date?: string;
}

interface DashboardProps {
  totalIncome: number;
  totalExpenses: number;
  totalDebts: number;
  totalInvestments: number;
  /** Gastos variáveis que CONTAM no mês (regra da fatura — Index `variaveisMes.noMes`): categorias, top 5,
   *  forma de pagamento, fixos × variáveis. */
  expenses: Expense[];
  /** (07/11, crítica do "dois-numeros") O que ela LANÇOU no mês, pela data da compra (Index `expenses` cru):
   *  ÚLTIMAS TRANSAÇÕES e o "mês em uso" do elogio da poupança. A compra no crédito de ontem, depois do
   *  fechamento, é da fatura seguinte mas é a transação mais recente; a TV de outubro que vence agora não é.
   *  Mesma separação da retrospectiva (`lancados`). Sem ela, usa `expenses`. */
  lancados?: Expense[];
  fixedExpenses: FixedExpense[];
  dueDays: DueDay[];
  savingsRate: number;
  incomes: Income[];
  /** Parcelas do mês — já dentro de totalExpenses; a previsão precisa do valor
   *  separado pra não projetar parcela fixa como gasto variável diário. */
  monthlyInstallments?: number;
  /** (07/11, bug "previsao-fatura") A fatura do mês anterior que cai neste (Index variaveisMes.doMesAnterior) — já
   *  dentro de totalExpenses; a previsão a deixa fora do ritmo do dia. Sem cartão com fechamento, 0. */
  faturaDoMesAnterior?: number;
  /** (v1029, lib/finance-previsto) Receita e gasto com data depois de hoje neste mês: fora do saldo atual; a
   *  PREVISÃO DO FIM DO MÊS soma os dois e o QUANTO POSSO GASTAR reserva o gasto previsto. */
  receitaPrevista?: number;
  gastoPrevisto?: number;
  onNavigate?: (tab: string) => void;
  /** Perfil ativo (PF/PJ): sem ele o gráfico anual não recalculava ao trocar o chip (13/09). */
  perfil?: string;
  /**
   * 1.0.16 — PAINEL LIMPO (conta nova; régua e chave em lib/financas-painel-limpo). No topo: Quanto
   * posso gastar hoje → Alertas → `meuMes` → Gastos por categoria → `totalPorCartao` → `depoisDoTopo`
   * (o Desafio da semana); todo o resto (números, receitas × despesas, previsão, patrimônio,
   * progresso, método, fixos × variáveis, top 5, últimas, + `maisGraficos`) vai pro "Mais gráficos"
   * lá embaixo, fechado. Nada some. Sem `limpo`, o painel é o de sempre, na mesma ordem.
   */
  limpo?: boolean;
  meuMes?: ReactNode;
  totalPorCartao?: ReactNode;
  depoisDoTopo?: ReactNode;
  maisGraficos?: ReactNode;
  /** 17/10: o que ela gastou HOJE (variáveis que contam neste mês) — vira a linha "Sobram R$ X pra hoje" no QUANTO
   *  POSSO GASTAR HOJE (o que dava no começo do dia − o de hoje). No Dashboard de sempre a linha só aparece com gasto
   *  hoje (sem gasto, o card é o de sempre); no painel limpo, sempre ("nada gasto hoje ainda"). */
  gastoDeHoje?: number;
}

/** "Mais gráficos" (painel limpo): fechado toda vez que a tela abre; abrir manda
 *  `financas_mais_graficos_abrir`. Os cards de dentro ficam FORA da caixa do botão (irmãos dela),
 *  senão a medição por card (lib/medicao-cards) os veria como um card só. */
const MaisGraficos = ({ children }: { children: ReactNode }) => {
  const [aberto, setAberto] = useState(false);
  return (
    <div className="space-y-4">
      <button
        type="button"
        aria-expanded={aberto}
        aria-controls="financas-mais-graficos"
        onClick={() => { if (!aberto) trackEvent(EV_MAIS_GRAFICOS, {}); setAberto(!aberto); }}
        className="w-full bg-card rounded-lg border border-border px-4 py-3 flex items-center gap-3 text-left"
      >
        <span className="flex-1 min-w-0">
          <span className="block text-xs font-bold">📈 MAIS GRÁFICOS</span>
          <span className="block text-[11px] text-muted-foreground mt-0.5">
            {aberto ? "Toque pra esconder" : "Previsão do fim do mês, patrimônio, comparações e mais"}
          </span>
        </span>
        <ChevronDown className={`w-4 h-4 shrink-0 text-muted-foreground transition-transform ${aberto ? "rotate-180" : ""}`} />
      </button>
      {aberto && <div id="financas-mais-graficos" className="space-y-4" data-testid="mais-graficos">{children}</div>}
    </div>
  );
};

// 17/09: a paleta agora depende do tema — ver src/lib/paleta-grafico.ts (usePaletaGrafico dentro do componente)

const categoryLabels: Record<string, string> = {
  alimentacao: "Alimentação",
  restaurante: "Restaurante",
  mercado: "Mercado",
  transporte: "Transporte",
  combustivel: "Combustível",
  lazer: "Lazer",
  entretenimento: "Entretenimento",
  saude: "Saúde",
  farmacia: "Farmácia",
  educacao: "Educação",
  vestuario: "Vestuário",
  beleza: "Beleza",
  eletronicos: "Eletrônicos",
  servicos: "Serviços",
  delivery: "Delivery",
  presente: "Presentes",
  casa: "Casa",
  pets: "Pets",
  filhos: "Filhos",
  viagem: "Viagem",
  moradia: "Moradia",
  contas_casa: "Contas da Casa",
  condominio: "Condomínio",
  seguro: "Seguro",
  plano_saude: "Plano de Saúde",
  assinaturas: "Assinaturas",
  internet_telefone: "Internet/Telefone",
  academia: "Academia",
  transporte_fixo: "Transporte Fixo",
  fatura_cartao: "Fatura Cartão",
  financiamento: "Financiamento",
  pensao: "Pensão",
  outros: "Outros",
};

const paymentMethodLabels: Record<string, string> = {
  pix: "Pix",
  credito: "Crédito",
  debito: "Débito",
  dinheiro: "Dinheiro",
  boleto: "Boleto",
  transferencia: "Transferência",
};

const paymentMethodColors: Record<string, string> = {
  pix: "bg-green-400",
  credito: "bg-purple-400",
  debito: "bg-blue-400",
  dinheiro: "bg-yellow-400",
  boleto: "bg-orange-400",
  transferencia: "bg-teal-400",
};

const paymentMethodIcons: Record<string, typeof CreditCard> = {
  pix: Smartphone,
  credito: CreditCard,
  debito: Wallet,
  dinheiro: Banknote,
  boleto: Receipt,
  transferencia: ArrowRight,
};

export const Dashboard = ({
  totalIncome,
  totalExpenses,
  totalDebts,
  totalInvestments,
  expenses,
  lancados: lancadosProp,
  fixedExpenses,
  dueDays,
  savingsRate,
  incomes,
  monthlyInstallments = 0,
  faturaDoMesAnterior = 0,
  receitaPrevista = 0,
  gastoPrevisto = 0,
  onNavigate,
  perfil,
  limpo = false,
  meuMes,
  totalPorCartao,
  depoisDoTopo,
  maisGraficos,
  gastoDeHoje,
}: DashboardProps) => {
  const { cores: COLORS, positivo: COR_RECEITA, negativo: COR_DESPESA } = usePaletaGrafico();
  const lancados = lancadosProp ?? expenses;
  const { user } = useAuth();
  // categorias personalizadas: resolve nome/cor no gráfico e no top de gastos
  const { labelOf, barOf } = useFinanceCategories();
  const userId = user?.id ?? null;
  /* O GRÁFICO DO ANO NÃO CONGELA (26/09, auditoria da virada). O cálculo
     dependia só de ano/usuário/perfil: gasto novo, receita nova e a própria
     virada do mês (que arquiva setembro e muda o mês "atual") não
     recalculavam nada enquanto a aba estava aberta. Agora depende do mês
     corrente como estado, da versão da virada e dos dados do mês que a tela
     recebe (o que muda quando a pessoa lança algo). */
  const mesCorrente = useMesCorrente();
  const versaoDaVirada = useVersaoDaVirada();
  const currentYear = Number(mesCorrente.slice(0, 4)) || getCurrentYear();
  /* CARDS SIMPLES (desenho 17/10, lib/financas-cards-simples): QUANTO POSSO GASTAR HOJE e PREVISÃO DO FIM DO MÊS
     com as mesmas contas e apresentação mais simples. Ligado pra todo mundo (dono aprovou 17/10); `?cards-simples=off`
     (só no navegador) devolve o DOM e a ordem de antes, byte a byte. */
  const [simples] = useState(() => { guardarForcaCardsDaUrl(); return cardsSimplesLigados(); });
  const [contaPodeGastarAberta, setContaPodeGastarAberta] = useState(false);
  const [contaPrevisaoAberta, setContaPrevisaoAberta] = useState(false);

  // Compute annual data from actual monthly records (current year only)
  // Com as parcelas do mês (26/09): o gráfico somava só fixos + variáveis e o
  // "Saldo" ainda tirava a DÍVIDA INTEIRA restante dos parcelamentos em todo
  // mês. Mesma conta da Comparação mensal (totaisDoMes).
  const annualData = useMemo(() => {
    const p = perfil ?? perfilAtivoLocal(userId);
    return ALL_MONTHS.map((month, idx) => ({ month, ...totaisDoMes({ ano: currentYear, idx }, userId, p) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentYear, userId, perfil, mesCorrente, versaoDaVirada, incomes, expenses, fixedExpenses, monthlyInstallments, dueDays]);

  // Month progress data
  const monthProgress = useMemo(() => {
    const now = new Date();
    const day = now.getDate();
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const timePercent = Math.round((day / daysInMonth) * 100);
    const budgetPercent = totalIncome > 0 ? Math.round((totalExpenses / totalIncome) * 100) : 0;
    return { day, daysInMonth, timePercent, budgetPercent };
  }, [totalIncome, totalExpenses]);

  // Last 5 transactions. O fixo entrava com a data de HOJE e, com 5 fixos, as
  // 5 linhas eram sempre eles — o gasto de verdade nunca aparecia (26/09). Fixo
  // só entra depois do dia do vencimento, datado nesse dia; sem dia, fica fora.
  const lastTransactions = useMemo(() => {
    const hoje = new Date();
    const allTransactions = [
      ...lancados.map((e) => ({ ...e, type: "variable" as const })),
      ...fixedExpenses
        .filter((e) => Number.isInteger(e.day) && (e.day as number) >= 1 && (e.day as number) <= hoje.getDate())
        .map((e) => ({ ...e, date: localDayKey(new Date(hoje.getFullYear(), hoje.getMonth(), e.day as number)), type: "fixed" as const })),
    ];
    return allTransactions
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 5);
  }, [lancados, fixedExpenses]);

  // Payment method breakdown
  const paymentBreakdown = useMemo(() => {
    const grouped: Record<string, number> = {};
    expenses.forEach((e) => {
      const method = (e as any).paymentMethod || "dinheiro";
      grouped[method] = (grouped[method] || 0) + e.value;
    });
    fixedExpenses.forEach((e) => {
      const method = e.paymentMethod || "boleto";
      grouped[method] = (grouped[method] || 0) + e.value;
    });
    const total = Object.values(grouped).reduce((s, v) => s + v, 0);
    return Object.entries(grouped)
      .map(([method, value]) => ({
        method,
        value,
        percent: total > 0 ? Math.round((value / total) * 100) : 0,
      }))
      .sort((a, b) => b.value - a.value);
  }, [expenses, fixedExpenses]);

  // Fixed vs Variable totals
  const fixedTotal = useMemo(() => fixedExpenses.reduce((s, e) => s + e.value, 0), [fixedExpenses]);
  const variableTotal = useMemo(() => expenses.reduce((s, e) => s + e.value, 0), [expenses]);
  const totalCosts = fixedTotal + variableTotal;

  // Expense by category for pie chart
  const expensesByCategory = useMemo(() => {
    const grouped: Record<string, number> = {};
    expenses.forEach((e) => {
      const cat = e.category || "outros";
      grouped[cat] = (grouped[cat] || 0) + e.value;
    });
    fixedExpenses.forEach((e) => {
      const cat = e.category || "outros";
      grouped[cat] = (grouped[cat] || 0) + e.value;
    });
    return Object.entries(grouped)
      .map(([name, value]) => ({ name: categoryLabels[name] || labelOf(name), value }))
      .sort((a, b) => b.value - a.value);
  }, [expenses, fixedExpenses, labelOf]);

  // Bar chart data — only consecutive months up to current month
  const currentMonthIdx = Number(mesCorrente.slice(5, 7)) - 1;
  const monthlyBarData = useMemo(() => {
    return annualData
      .slice(0, currentMonthIdx + 1)
      .filter((d) => d.receitas > 0 || d.despesas > 0)
      .map((d) => ({
        month: d.month.substring(0, 3),
        Receitas: d.receitas,
        Despesas: d.despesas,
        Saldo: d.receitas - d.despesas,
      }));
  }, [annualData, currentMonthIdx]);

  // Patrimony evolution — real accumulated balance across months
  // Patrimônio = investments base + sum of monthly balances (receitas - fixos - variáveis)
  const patrimonyData = useMemo(() => {
    let accumulated = totalInvestments;
    const result: { month: string; Patrimônio: number }[] = [];
    for (let i = 0; i <= currentMonthIdx; i++) {
      const d = annualData[i];
      const hasData = d.receitas > 0 || d.despesas > 0;
      if (!hasData && result.length === 0) continue; // skip leading empty months
      const monthBalance = d.receitas - d.despesas;
      accumulated += monthBalance;
      result.push({ month: d.month.substring(0, 3), Patrimônio: Math.round(accumulated) });
    }
    return result;
  }, [annualData, totalInvestments, currentMonthIdx]);

  // Smart alerts
  const alerts = useMemo(() => {
    const list: { type: "warning" | "info" | "success"; icon: typeof AlertTriangle; text: string }[] = [];
    const now = new Date();
    const today = now.getDate();
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();

    // Contas: separa as ATRASADAS (dia já passou e não pagas) das próximas a vencer.
    const overdueNames: string[] = [];
    const upcomingAlerts: { type: "warning"; icon: typeof AlertTriangle; text: string }[] = [];
    dueDays.forEach((d) => {
      const billsArr = Array.isArray(d?.bills) ? d.bills : [];
      const unpaidBills = billsArr.filter((b) => !b?.paid);
      if (unpaidBills.length === 0) return;
      // "dia 31" num mês de 30 dias vence no dia 30 — como o MEU MÊS mostra e o aviso de véspera
      // agenda (16/10: a fatura do Montar aceita vencimento 29–31; antes dizia "amanhã" no dia 30)
      const dia = Math.min(Number(d.day), daysInMonth);
      if (!Number.isFinite(dia)) return;
      if (dia < today) {
        unpaidBills.forEach((b) => overdueNames.push(b.name));
        return;
      }
      const daysUntilDue = dia - today;
      if (daysUntilDue > 5) return;
      const names = unpaidBills.map((b) => b.name).join(", ");
      // "conta(s) vencem" é jeito de programador escrever. Alerta de dinheiro
      // atrasado é onde a pessoa mais repara — vale a concordância certa.
      const n = unpaidBills.length;
      const verbo = n === 1 ? "vence" : "vencem";
      const when = daysUntilDue === 0 ? `${verbo} hoje` : daysUntilDue === 1 ? `${verbo} amanhã` : `${verbo} em ${daysUntilDue} dias`;
      upcomingAlerts.push({ type: "warning", icon: Calendar, text: `${n} ${n === 1 ? "conta" : "contas"} ${when}: ${names}` });
    });
    // Atrasadas primeiro (mais urgente), depois as próximas a vencer.
    if (overdueNames.length > 0) {
      list.push({
        type: "warning",
        icon: AlertTriangle,
        text: `${overdueNames.length} ${overdueNames.length === 1 ? "conta atrasada" : "contas atrasadas"}: ${overdueNames.join(", ")}`,
      });
    }
    upcomingAlerts.forEach((a) => list.push(a));

    // Ritmo de gasto: só alerta quando as despesas ainda NÃO passaram a renda
    // (esse caso já tem alerta próprio) e o gasto está bem à frente do ritmo do mês.
    // (v1029) a renda do MÊS conta a receita prevista (salário do dia 30 anotado no dia 20): ritmo é sobre o mês
    const rendaDoMes = totalIncome + receitaPrevista;
    const incomeUsedPct = rendaDoMes > 0 ? (totalExpenses / rendaDoMes) * 100 : 0;
    const monthProgress = (today / daysInMonth) * 100;
    if (totalExpenses <= rendaDoMes && incomeUsedPct > monthProgress + 25 && today < daysInMonth - 2) {
      list.push({
        type: "warning",
        icon: AlertTriangle,
        text: `Você já usou ${incomeUsedPct.toFixed(0)}% da sua renda e o mês está só ${monthProgress.toFixed(0)}% completo. Segura o ritmo!`,
      });
    }

    // A taxa de poupança só faz sentido com o mês em uso (17/10, 1.0.16): a conta nova que acabou de montar as
    // Finanças (renda + contas fixas, zero ou um gasto variável) via "Excelente! Você está poupando 50% da sua
    // renda" no dia 1 — um elogio vazio, antes de qualquer gasto. O elogio/dica da poupança espera pelo menos
    // 5 gastos variáveis no mês ou 7 dias desde o primeiro; o aviso de "despesas maiores que a renda" não espera.
    // (07/11) Pelo que ela LANÇOU no mês (`lancados`), não pelo que conta na fatura: a TV de outubro que vence
    // agora não prova que o mês de agora está em uso.
    const datasDosGastos = lancados.map((e) => String(e?.date ?? "")).filter((d) => /^\d{4}-\d{2}-\d{2}/.test(d)).sort();
    const diasDesdeOPrimeiroGasto = datasDosGastos.length ? (Date.now() - new Date(`${datasDosGastos[0].slice(0, 10)}T12:00:00`).getTime()) / 86_400_000 : 0;
    const mesEmUso = lancados.length >= 5 || diasDesdeOPrimeiroGasto >= 7;
    if (totalIncome === 0 && totalExpenses === 0) {
      // Sem dados — não mostra alerta
    } else if (receitaPrevista > 0 && totalExpenses > totalIncome && totalExpenses <= rendaDoMes) {
      // (v1029) despesa > o que JÁ entrou, mas a receita prevista cobre: não é "despesa maior que a renda"
    } else if (savingsRate >= 20) {
      if (mesEmUso) list.push({ type: "success", icon: CheckCircle, text: `Excelente! Você está poupando ${savingsRate.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% da sua renda este mês.` });
    } else if (savingsRate > 0) {
      if (mesEmUso) list.push({ type: "info", icon: Lightbulb, text: `Sua taxa de poupança é ${savingsRate.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%. Tente chegar a 20%!` });
    } else if (totalExpenses > rendaDoMes) {
      list.push({ type: "warning", icon: TrendingDown, text: "Suas despesas estão maiores que sua renda. Revise seus gastos!" });
    }

    if (totalDebts > rendaDoMes * 2) {
      list.push({ type: "warning", icon: AlertTriangle, text: `Suas dívidas (R$ ${reais(totalDebts)}) são mais que o dobro da sua renda mensal.` });
    }

    return list.slice(0, 4);
  }, [dueDays, totalIncome, totalExpenses, savingsRate, totalDebts, lancados, receitaPrevista]);

  const balance = totalIncome - totalExpenses;

  // Forecast: predicted end-of-month balance
  // Logic: totalExpenses already includes fixedExpenses that are recorded.
  // We only need to project future variable spending + unpaid bills NOT yet in totalExpenses.
  const forecast = useMemo(() => {
    // (07/11, bug "pergunte-ritmo") a conta mora em lib/finance-totals `previsaoDoMes` — a mesma do Pergunte ao
    // CORE. Só as variáveis seguem o ritmo do dia (parcelas são valor fixo do mês; 17/10: nem as contas avulsas
    // do MEU MÊS, que já estão em totalExpenses); as contas sem valor entram pela estimativa
    // (computeUnpaidOutsideOutflow — conta de fixo e fatura já estão em totalExpenses, 26/09).
    // (07/11, bug "previsao-fatura") a fatura que veio do mês passado entra uma vez, não vira ritmo.
    return previsaoDoMes({ totalIncome, monthlyOutflow: totalExpenses, fixedExpenses, monthlyInstallments, dueDays, faturaDoMesAnterior, receitaPrevista, gastoPrevisto });
  }, [totalIncome, totalExpenses, fixedExpenses, dueDays, monthlyInstallments, faturaDoMesAnterior, receitaPrevista, gastoPrevisto]);

  // Daily budget: how much you can spend per day
  // Logic: saldo atual = income - totalExpenses (already spent, includes fixed recorded)
  // Only reserve future unpaid bills (NOT fixed costs already recorded/spent)
  const dailyBudget = useMemo(() => {
    // Cálculo compartilhado (lib/finance-totals) — o Pergunte ao CORE responde
    // com exatamente este número.
    const base = computeDailyBudget(totalIncome, totalExpenses, dueDays, fixedExpenses, new Date(), gastoPrevisto);
    const fixedCostsRecorded = fixedExpenses.reduce((s, e) => s + e.value, 0);
    // a cor mora em lib/finance-totals (1.0.22): a versão compacta do topo do MEU FINANCEIRO pinta igual
    const status = statusDoPodeGastar(base, totalIncome, fixedExpenses);
    return { ...base, status, fixedCostsRecorded };
  }, [totalIncome, totalExpenses, fixedExpenses, dueDays, gastoPrevisto]);

  /* "SOBRAM R$ X PRA HOJE" (17/10, dono, opção 3: pra todo mundo, discreta). O número grande refaz a média do
     mês com o gasto de hoje dentro (R$ 123 → 123 por um café: ninguém sente); esta linha é o que dava por dia NO
     COMEÇO de hoje menos o que ela já gastou hoje (123 − 12 = 111) — a conta única de lib/montar-financas
     `praHojeDoDia` (o balão do MEU MÊS da missão usa a mesma). No Dashboard de sempre, só com gasto HOJE. */
  const praHoje = useMemo(() => {
    if (typeof gastoDeHoje !== "number") return null;
    const p = praHojeDoDia(totalIncome, totalExpenses, gastoDeHoje, dueDays, fixedExpenses, new Date(), gastoPrevisto);
    return p && (limpo || p.gasto > 0) ? p : null;
  }, [limpo, gastoDeHoje, totalIncome, totalExpenses, dueDays, fixedExpenses, gastoPrevisto]);

  // Top 5 largest expenses
  const top5Expenses = useMemo(() => {
    const all = [
      ...expenses.map((e) => ({ id: e.id, description: e.description, value: e.value, category: e.category })),
      ...fixedExpenses.map((e) => ({ id: e.id, description: e.description, value: e.value, category: e.category })),
    ];
    return all.sort((a, b) => b.value - a.value).slice(0, 5);
  }, [expenses, fixedExpenses]);

  const categoryBarColors: Record<string, string> = {
    alimentacao: "bg-orange-400", restaurante: "bg-amber-400", mercado: "bg-lime-500",
    transporte: "bg-blue-400", combustivel: "bg-zinc-400", lazer: "bg-purple-400",
    entretenimento: "bg-pink-400", saude: "bg-green-400", farmacia: "bg-red-400",
    vestuario: "bg-fuchsia-400", beleza: "bg-rose-400", educacao: "bg-teal-400",
    eletronicos: "bg-cyan-400", servicos: "bg-slate-400", delivery: "bg-yellow-400",
    presente: "bg-violet-400", casa: "bg-stone-400", pets: "bg-emerald-400",
    filhos: "bg-sky-400", viagem: "bg-indigo-400", outros: "bg-gray-400",
    moradia: "bg-orange-400", contas_casa: "bg-yellow-400", condominio: "bg-amber-400",
    seguro: "bg-sky-400", plano_saude: "bg-green-400", assinaturas: "bg-purple-400",
    internet_telefone: "bg-blue-400", academia: "bg-lime-500", transporte_fixo: "bg-indigo-400",
    fatura_cartao: "bg-rose-400", financiamento: "bg-red-400", pensao: "bg-stone-400",
  };
  const categoryTextColors: Record<string, string> = {
    alimentacao: "text-orange-400", restaurante: "text-amber-400", mercado: "text-lime-500",
    transporte: "text-blue-400", combustivel: "text-zinc-400", lazer: "text-purple-400",
    entretenimento: "text-pink-400", saude: "text-green-400", farmacia: "text-red-400",
    vestuario: "text-fuchsia-400", beleza: "text-rose-400", educacao: "text-teal-400",
    eletronicos: "text-cyan-400", servicos: "text-slate-400", delivery: "text-yellow-400",
    presente: "text-violet-400", casa: "text-stone-400", pets: "text-emerald-400",
    filhos: "text-sky-400", viagem: "text-indigo-400", outros: "text-gray-400",
    moradia: "text-orange-400", contas_casa: "text-yellow-400", condominio: "text-amber-400",
    seguro: "text-sky-400", plano_saude: "text-green-400", assinaturas: "text-purple-400",
    internet_telefone: "text-blue-400", academia: "text-lime-500", transporte_fixo: "text-indigo-400",
    fatura_cartao: "text-rose-400", financiamento: "text-red-400", pensao: "text-stone-400",
  };


  // Budget bar color
  const getBudgetColor = () => {
    const { timePercent, budgetPercent } = monthProgress;
    if (budgetPercent > timePercent + 15) return "bg-red-400";
    if (budgetPercent > timePercent - 5) return "bg-orange-400";
    return "bg-green-400";
  };

  /* 1.0.16 — os blocos do painel com nome, pra o PAINEL LIMPO (conta nova, lib/financas-painel-limpo)
     poder reordenar. Sem `limpo`, a ordem e o DOM são exatamente os de antes. */
  const blocoNumeros = (
    <>
      {/* Quick Stats Row
          O valor NÃO pode quebrar em duas linhas: "R$" numa linha e o número
          na outra parece card estourado. Cabia num iPhone (430px de largura em
          CSS) e quebrava em Android comum — Samsung é 360px. Por isso o corpo
          escala com a largura da tela (clamp) em vez de tamanho fixo, o ícone
          encolhe no celular e o texto ganha min-w-0 pra poder espremer. */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-card rounded-lg border border-border p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Receitas</p>
              <p className="text-[clamp(0.95rem,4.4vw,1.25rem)] font-bold text-green-400 whitespace-nowrap">R$ {reais(totalIncome)}</p>
              {receitaPrevista > 0 && <p className="text-[10px] text-muted-foreground whitespace-nowrap" data-testid="receitas-previstas">+ R$ {reais(receitaPrevista)} previstos</p>}
            </div>
            <DollarSign className="w-6 h-6 sm:w-8 sm:h-8 shrink-0 text-green-400/30" />
          </div>
        </div>
        <div className="bg-card rounded-lg border border-border p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Despesas</p>
              <p className="text-[clamp(0.95rem,4.4vw,1.25rem)] font-bold text-red-400 whitespace-nowrap">R$ {reais(totalExpenses)}</p>
              {gastoPrevisto > 0 && <p className="text-[10px] text-muted-foreground whitespace-nowrap" data-testid="despesas-previstas">+ R$ {reais(gastoPrevisto)} previstos</p>}
            </div>
            <TrendingDown className="w-6 h-6 sm:w-8 sm:h-8 shrink-0 text-red-400/30" />
          </div>
        </div>
        <div className="bg-card rounded-lg border border-border p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Saldo do Mês</p>
              <p className={`text-[clamp(0.95rem,4.4vw,1.25rem)] font-bold whitespace-nowrap ${balance >= 0 ? "text-green-400" : "text-red-400"}`}>
                {balance >= 0 ? "+" : "-"}R$ {reais(Math.abs(balance))}
              </p>
            </div>
            {balance >= 0 ? <TrendingUp className="w-6 h-6 sm:w-8 sm:h-8 shrink-0 text-green-400/30" /> : <TrendingDown className="w-6 h-6 sm:w-8 sm:h-8 shrink-0 text-red-400/30" />}
          </div>
        </div>
        <div className="bg-card rounded-lg border border-border p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Investimentos</p>
              <p className="text-[clamp(0.95rem,4.4vw,1.25rem)] font-bold text-purple-400 whitespace-nowrap">R$ {reais(totalInvestments)}</p>
            </div>
            <TrendingUp className="w-6 h-6 sm:w-8 sm:h-8 shrink-0 text-purple-400/30" />
          </div>
        </div>
      </div>
    </>
  );
  const blocoAlertas = (
    <>
      {/* Alerts */}
      {alerts.length > 0 && (
        <div className="bg-card rounded-lg border border-border p-4">
          <h3 className="text-xs font-bold mb-3 flex items-center gap-2">
            <Bell className="w-4 h-4" />
            ALERTAS INTELIGENTES
          </h3>
          <div className="space-y-2">
            {alerts.map((alert, i) => (
              <div
                key={i}
                className={`flex items-start gap-2 p-2 rounded text-xs ${
                  alert.type === "warning"
                    ? "bg-orange-500/10 border border-orange-500/20"
                    : alert.type === "success"
                    ? "bg-green-500/10 border border-green-500/20"
                    : "bg-blue-500/10 border border-blue-500/20"
                }`}
              >
                <alert.icon
                  className={`w-4 h-4 mt-0.5 flex-shrink-0 ${
                    alert.type === "warning" ? "text-orange-400" : alert.type === "success" ? "text-green-400" : "text-blue-400"
                  }`}
                />
                <p>{alert.text}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
  const blocoCategorias = (
    <>
        {/* Expense Pie Chart */}
        <div className="bg-card rounded-lg border border-border p-4">
          <h3 className="text-xs font-bold mb-3">📊 GASTOS POR CATEGORIA</h3>
          {expensesByCategory.length > 0 ? (
            <div className="flex items-center gap-4">
              <Suspense fallback={<div style={{ width: "50%", height: 180 }} className="shrink-0" />}>
                <GraficoCategorias dados={expensesByCategory} cores={COLORS} />
              </Suspense>
              <div className="flex-1 space-y-1">
                {expensesByCategory.slice(0, 5).map((cat, i) => (
                  <div key={cat.name} className="flex items-center gap-2 text-xs">
                    <div className="w-3 h-3 rounded-full" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                    <span className="flex-1 truncate">{cat.name}</span>
                    <span className="text-muted-foreground">R$ {reais(cat.value)}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground text-center py-8">Sem despesas cadastradas</p>
          )}
        </div>
    </>
  );
  const blocoReceitasDespesas = (
    <>
        {/* Monthly Bar Chart */}
        <div className="bg-card rounded-lg border border-border p-4">
          <h3 className="text-xs font-bold mb-3">📈 RECEITAS VS DESPESAS</h3>
          {monthlyBarData.length > 0 ? (
            <Suspense fallback={<div style={{ height: 180 }} />}>
              <GraficoReceitasDespesas dados={monthlyBarData} corReceita={COR_RECEITA} corDespesa={COR_DESPESA} />
            </Suspense>
          ) : (
            <p className="text-sm text-muted-foreground text-center py-8">Preencha o orçamento anual para ver o gráfico</p>
          )}
        </div>
    </>
  );
  const blocoPatrimonio = (
    <>
      {/* Patrimony Evolution */}
      <div className="bg-card rounded-lg border border-border p-4">
        <h3 className="text-xs font-bold mb-3">💰 EVOLUÇÃO DO PATRIMÔNIO</h3>
        {patrimonyData.length > 0 ? (
          <Suspense fallback={<div style={{ height: 150 }} />}>
            <GraficoPatrimonio dados={patrimonyData} cor={COLORS[0]} />
          </Suspense>
        ) : (
          <p className="text-sm text-muted-foreground text-center py-8">Dados insuficientes</p>
        )}
      </div>
    </>
  );
  const blocoProgresso = (
    <>
      {/* Month Progress */}
      <div className="bg-card rounded-lg border border-border p-4">
        <h3 className="text-xs font-bold mb-3">⏳ PROGRESSO DO MÊS</h3>
        <p className="text-xs text-muted-foreground mb-3">
          Dia {monthProgress.day} de {monthProgress.daysInMonth} — {monthProgress.budgetPercent}% do orçamento usado
        </p>
        <div className="space-y-2">
          <div className="flex items-center gap-3">
            <span className="text-[10px] text-muted-foreground w-16">Tempo</span>
            <div className="flex-1 h-2 bg-secondary rounded-full overflow-hidden">
              <div className="h-full bg-blue-400 rounded-full transition-all" style={{ width: `${monthProgress.timePercent}%` }} />
            </div>
            <span className="text-[10px] tabular-nums text-muted-foreground w-10 text-right">{monthProgress.timePercent}%</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-[10px] text-muted-foreground w-16">Gastos</span>
            <div className="flex-1 h-2 bg-secondary rounded-full overflow-hidden">
              <div className={`h-full rounded-full transition-all ${getBudgetColor()}`} style={{ width: `${Math.min(monthProgress.budgetPercent, 100)}%` }} />
            </div>
            <span className="text-[10px] tabular-nums text-muted-foreground w-10 text-right">{monthProgress.budgetPercent}%</span>
          </div>
        </div>
      </div>
    </>
  );
  const blocoMetodo = (
    <>
      {/* Payment Method */}
      <div className="bg-card rounded-lg border border-border p-4">
        <h3 className="text-xs font-bold mb-3">💳 GASTO POR MÉTODO</h3>
        {paymentBreakdown.length > 0 ? (
          <div className="space-y-2.5">
            {paymentBreakdown.map((pm) => {
              const Icon = paymentMethodIcons[pm.method] || Wallet;
              return (
                <div key={pm.method} className="space-y-1">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Icon className="w-3.5 h-3.5 text-muted-foreground" />
                      <span className="text-xs">{paymentMethodLabels[pm.method] || pm.method}</span>
                    </div>
                    <span className="text-[10px] tabular-nums text-muted-foreground">
                      R$ {reais(pm.value)} ({pm.percent}%)
                    </span>
                  </div>
                  <div className="h-1.5 bg-secondary rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${paymentMethodColors[pm.method] || "bg-gray-400"}`}
                      style={{ width: `${pm.percent}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground text-center py-6">Sem dados de pagamento</p>
        )}
      </div>
    </>
  );
  const blocoFixosVariaveis = (
    <>
      {/* Fixed vs Variable */}
      <div className="bg-card rounded-lg border border-border p-4">
        <h3 className="text-xs font-bold mb-3">⚖️ FIXOS VS VARIÁVEIS</h3>
        <div className="grid grid-cols-2 gap-4 mb-3">
          <div>
            <p className="text-[10px] text-muted-foreground uppercase mb-1">Custos Fixos</p>
            <p className="text-lg font-bold tabular-nums text-orange-400">
              R$ {reais(fixedTotal)}
            </p>
            <p className="text-[10px] text-muted-foreground">
              {totalCosts > 0 ? Math.round((fixedTotal / totalCosts) * 100) : 0}% do total
            </p>
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase mb-1">Custos Variáveis</p>
            <p className="text-lg font-bold tabular-nums text-blue-400">
              R$ {reais(variableTotal)}
            </p>
            <p className="text-[10px] text-muted-foreground">
              {totalCosts > 0 ? Math.round((variableTotal / totalCosts) * 100) : 0}% do total
            </p>
          </div>
        </div>
        {totalCosts > 0 && (
          <div className="h-2 bg-secondary rounded-full overflow-hidden flex">
            <div className="h-full bg-orange-400 transition-all" style={{ width: `${Math.round((fixedTotal / totalCosts) * 100)}%` }} />
            <div className="h-full bg-blue-400 transition-all" style={{ width: `${Math.round((variableTotal / totalCosts) * 100)}%` }} />
          </div>
        )}
      </div>
    </>
  );
  const blocoTop5 = (
    <>
      {/* Top 5 Maiores Gastos */}
      <div className="bg-card rounded-lg border border-border p-4">
        <h3 className="text-xs font-bold mb-3">🏆 TOP 5 MAIORES GASTOS</h3>
        {top5Expenses.length > 0 ? (
          <div className="space-y-2">
            {top5Expenses.map((item, i) => {
              const barColor = categoryBarColors[item.category] || barOf(item.category);
              const textColor = categoryTextColors[item.category] || "text-muted-foreground";
              return (
                <div key={item.id} className="bg-secondary/30 rounded-lg px-3 py-2 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs truncate flex-1 mr-2">
                      <span className="font-bold mr-1.5">{i + 1}.</span>
                      {item.description}
                    </span>
                    <span className={`text-xs tabular-nums font-semibold flex-shrink-0 ${textColor}`}>
                      R$ {reais(item.value)}
                    </span>
                  </div>
                  <div className="h-1.5 bg-secondary rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${barColor}`}
                      style={{ width: `${top5Expenses[0] ? Math.round((item.value / top5Expenses[0].value) * 100) : 0}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground text-center py-6">Sem despesas cadastradas</p>
        )}
      </div>
    </>
  );
  const blocoUltimas = (
    <>
      {/* Últimas Transações */}
      <div className="bg-card rounded-lg border border-border p-4">
        <h3 className="text-xs font-bold mb-3">🧾 ÚLTIMAS TRANSAÇÕES</h3>
        {lastTransactions.length > 0 ? (
          <div className="space-y-2">
            {lastTransactions.map((t) => (
              <div key={t.id} className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-red-400 flex-shrink-0" />
                <span className="text-xs flex-1 truncate">{t.description}</span>
                {ehPrevisto(t) && (
                  <span data-testid="selo-previsto" className="shrink-0 px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground text-[10px] font-semibold" title="Data mais pra frente: entra no saldo no dia">Previsto</span>
                )}
                <span className="text-xs tabular-nums text-red-400 font-medium">
                  -R$ {reais(t.value)}
                </span>
                <span className="text-[10px] text-muted-foreground w-12 text-right">
                  {t.date.slice(8, 10)}/{t.date.slice(5, 7)}
                </span>
              </div>
            ))}
            {onNavigate && (
              <button
                onClick={() => onNavigate("financeiro")}
                className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1 mt-2 transition-colors"
              >
                Ver todas <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground text-center py-6">Sem transações registradas</p>
        )}
      </div>
    </>
  );
  /* CARDS SIMPLES (desenho 17/10): a mesma conta do `forecast`, apresentada como uma frase. As linhas ficam
     em "Ver a conta ›", com rótulo simples e sem explicação cinza. Não diz "contas pagas": a conta fixa entra
     mesmo sem pagar. */
  const RITMO_MINIMO = 5;
  const ritmoDia = Math.round(forecast.dailyVariableRate);
  const sobraNoFim = forecast.projectedBalance >= 0;
  const valorFim = reais(Math.abs(Math.round(forecast.projectedBalance)));
  const linhaConta = (rotulo: string, valor: ReactNode, opts: { classe?: string; total?: boolean } = {}) => (
    <div className={`flex justify-between gap-3 ${opts.total ? "border-t border-border pt-1.5 mt-1.5 font-semibold" : ""}`}>
      <span className={opts.total ? "" : "text-muted-foreground"}>{rotulo}</span>
      <span className={`tabular-nums whitespace-nowrap ${opts.classe ?? ""}`}>{valor}</span>
    </div>
  );
  const blocoPrevisaoSimples = (
    <div data-testid="previsao-simples" className={`rounded-lg border p-4 ${sobraNoFim ? "bg-green-500/5 border-green-500/20" : "bg-red-500/5 border-red-500/20"}`}>
      <h3 className="text-xs font-bold mb-2 flex items-center gap-2">
        <TrendingUp className="w-4 h-4" />
        PREVISÃO DO FIM DO MÊS
      </h3>
      {/* dono 17/10: herói como no outro card (rótulo → número grande → detalhe) — a frase numa linha só deixava um
          vazio à direita quando "no fim do mês" descia sozinho */}
      <div data-testid="previsao-frase">
        <p className="text-xs text-muted-foreground" data-testid="previsao-rotulo">Se continuar assim, no fim do mês</p>
        <p className={`text-3xl font-bold tabular-nums leading-none mt-1 ${sobraNoFim ? "text-green-400" : "text-red-400"}`} data-testid="previsao-valor">
          {sobraNoFim ? "sobra" : "falta"} R$ {valorFim}
        </p>
      </div>
      {/* dono 17/10: o ritmo só aparece a partir de R$ 5/dia (com um café só, "R$ 1 por dia" confunde) */}
      {ritmoDia >= RITMO_MINIMO && (
        <p className="text-[11px] text-muted-foreground mt-2" data-testid="previsao-ritmo">
          no seu ritmo de <span className="tabular-nums whitespace-nowrap">R$ {reais(ritmoDia)}</span> por dia
        </p>
      )}
      <button
        type="button"
        aria-expanded={contaPrevisaoAberta}
        data-testid="previsao-ver-conta"
        onClick={() => { if (!contaPrevisaoAberta) trackEvent(EV_CARD_CONTA_ABRIR, { card: "previsao" }); setContaPrevisaoAberta(!contaPrevisaoAberta); }}
        className="mt-3 flex items-center gap-0.5 text-xs font-medium text-muted-foreground hover:text-foreground"
      >
        Ver a conta <ChevronRight className={`w-3.5 h-3.5 transition-transform ${contaPrevisaoAberta ? "rotate-90" : ""}`} />
      </button>
      {contaPrevisaoAberta && (
        <div className="mt-2 space-y-1.5 text-[11px]" data-testid="previsao-conta">
          {linhaConta("Entrou", <>R$ {reais(totalIncome)}</>, { classe: "text-green-400" })}
          {linhaConta("Já saiu", <>−R$ {reais(Math.round(forecast.totalAlreadySpent))}</>, { classe: "text-red-400" })}
          {forecast.receitaPrevista > 0 && linhaConta("Receitas previstas", <>+R$ {reais(Math.round(forecast.receitaPrevista))}</>, { classe: "text-green-400" })}
          {forecast.gastoPrevisto > 0 && linhaConta("Gastos previstos", <>−R$ {reais(Math.round(forecast.gastoPrevisto))}</>, { classe: "text-orange-400" })}
          {forecast.unpaidBillsEstimate > 0 && linhaConta("Contas a vencer", <>−R$ {reais(Math.round(forecast.unpaidBillsEstimate))}</>, { classe: "text-orange-400" })}
          {linhaConta("Gastos até o fim do mês (estimativa)", <>−R$ {reais(Math.round(forecast.projectedVariableRemaining))}</>, { classe: "text-yellow-400" })}
          {linhaConta(sobraNoFim ? "Sobra no fim do mês" : "Falta no fim do mês", <>{sobraNoFim ? "+" : "−"}R$ {valorFim}</>, { total: true, classe: sobraNoFim ? "text-green-400" : "text-red-400" })}
        </div>
      )}
    </div>
  );
  const blocoPrevisaoDeSempre = (
    <>
        {/* Previsão de Saldo */}
        <div className={`rounded-lg border p-4 ${forecast.projectedBalance >= 0 ? "bg-green-500/5 border-green-500/20" : "bg-red-500/5 border-red-500/20"}`}>
          <h3 className="text-xs font-bold mb-2 flex items-center gap-2">
            <TrendingUp className="w-4 h-4" />
            PREVISÃO FIM DO MÊS
          </h3>
          <p className={`text-2xl font-bold tabular-nums ${forecast.projectedBalance >= 0 ? "text-green-400" : "text-red-400"}`}>
            {forecast.projectedBalance >= 0 ? "+" : "-"}R$ {reais(Math.abs(Math.round(forecast.projectedBalance)))}
          </p>
          <p className="text-[10px] text-muted-foreground mt-1">
            Custos fixos reservados integralmente. Projeção baseada no ritmo de gastos variáveis.
          </p>
          <div className="mt-3 space-y-2">
            <div className="text-[10px]">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Receita total</span>
                <span className="text-green-400 tabular-nums">R$ {reais(totalIncome)}</span>
              </div>
              <p className="text-[9px] text-muted-foreground/60">Soma de todos os ganhos registrados no mês</p>
            </div>
            <div className="text-[10px]">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Já gasto (fixos + variáveis)</span>
                <span className="text-red-400 tabular-nums">-R$ {reais(Math.round(forecast.totalAlreadySpent))}</span>
              </div>
              <p className="text-[9px] text-muted-foreground/60">Tudo que já saiu da conta: contas pagas, compras, etc.</p>
            </div>
            {(forecast.receitaPrevista > 0 || forecast.gastoPrevisto > 0) && (
              <div className="text-[10px]">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Previstos (data mais pra frente)</span>
                  <span className="tabular-nums">{forecast.receitaPrevista - forecast.gastoPrevisto >= 0 ? "+" : "-"}R$ {reais(Math.abs(Math.round(forecast.receitaPrevista - forecast.gastoPrevisto)))}</span>
                </div>
                <p className="text-[9px] text-muted-foreground/60">Receitas e gastos anotados com data mais pra frente neste mês</p>
              </div>
            )}
            {forecast.unpaidBillsEstimate > 0 && (
              <div className="text-[10px]">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Contas pendentes (estimativa)</span>
                  <span className="text-orange-400 tabular-nums">-R$ {reais(Math.round(forecast.unpaidBillsEstimate))}</span>
                </div>
                <p className="text-[9px] text-muted-foreground/60">Contas nos vencimentos que ainda não foram marcadas como pagas</p>
              </div>
            )}
            <div className="text-[10px]">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Projeção variável ({forecast.remainingDays}d × R$ {reais(Math.round(forecast.dailyVariableRate))})</span>
                <span className="text-yellow-400 tabular-nums">-R$ {reais(Math.round(forecast.projectedVariableRemaining))}</span>
              </div>
              <p className="text-[9px] text-muted-foreground/60">Estimativa do que você ainda vai gastar baseado no seu ritmo atual</p>
            </div>
            <div className="text-[10px] border-t border-border pt-1 mt-1">
              <div className="flex justify-between">
                <span className="text-muted-foreground font-medium">Saldo projetado</span>
                <span className={`tabular-nums font-bold ${forecast.projectedBalance >= 0 ? "text-green-400" : "text-red-400"}`}>
                  {forecast.projectedBalance >= 0 ? "+" : "-"}R$ {reais(Math.abs(Math.round(forecast.projectedBalance)))}
                </span>
              </div>
              <p className="text-[9px] text-muted-foreground/60">O que deve sobrar (ou faltar) no fim do mês</p>
            </div>
          </div>
        </div>
    </>
  );
  const blocoPrevisao = simples ? blocoPrevisaoSimples : blocoPrevisaoDeSempre;

  /* CARDS SIMPLES (desenho 17/10): a mesma conta do `dailyBudget`/`praHoje`, com o herói "R$ X por dia", a linha
     "Sobram R$ X pra hoje" com uma barrinha de quanto do dia já foi (só com gasto hoje), e a conta escondida em
     "Como chegamos nesse número ›" (Entra − Sai = Livre ÷ dias; "Disponível livre" só com conta reservada). */
  const corStatus = dailyBudget.status === "good" ? "text-green-400" : dailyBudget.status === "warning" ? "text-orange-400" : "text-red-400";
  const corBarra = dailyBudget.status === "good" ? "bg-green-400" : dailyBudget.status === "warning" ? "bg-orange-400" : "bg-red-400";
  const pctDoDia = praHoje && praHoje.doDia > 0 ? Math.min(100, Math.max(0, Math.round((praHoje.gasto / praHoje.doDia) * 100))) : 0;
  const temReserva = dailyBudget.unpaidBillsEstimate > 0 || dailyBudget.gastoPrevistoReservado > 0;
  const blocoPodeGastarSimples = (
    <div data-spotlight="pode-gastar" data-missao="posso-gastar" data-testid="pode-gastar-simples" data-livre={dailyBudget.availableReal} data-dias={dailyBudget.remainingDays} className={`rounded-lg border p-4 ${
      dailyBudget.status === "good" ? "bg-green-500/5 border-green-500/20" :
      dailyBudget.status === "warning" ? "bg-orange-500/5 border-orange-500/20" :
      "bg-red-500/5 border-red-500/20"
    }`}>
      <h3 className="text-xs font-bold mb-2 flex items-center gap-2">
        <Wallet className="w-4 h-4" />
        QUANTO POSSO GASTAR HOJE
      </h3>
      {dailyBudget.cantSpend ? (
        <>
          <p className="text-3xl font-bold tabular-nums text-red-400 leading-none">R$ 0</p>
          <p className="text-[11px] text-red-400 mt-2 flex items-start gap-1">
            <AlertTriangle className="w-3 h-3 mt-0.5 flex-shrink-0" />
            <span>Você não pode gastar — suas contas futuras consomem todo o saldo restante. Guarde o que puder.</span>
          </p>
        </>
      ) : (
        <p className="flex items-baseline gap-1.5">
          <span data-testid="pode-gastar-valor" className={`text-3xl font-bold tabular-nums leading-none ${corStatus}`}>
            R$ {reais(Math.round(dailyBudget.perDay))}
          </span>
          <span className="text-sm text-muted-foreground">por dia</span>
        </p>
      )}
      {praHoje && (
        <div className="mt-2.5" data-testid="sobram-pra-hoje">
          <p className="text-sm font-semibold leading-snug">
            {praHoje.sobra >= 0
              ? <>Sobram <span className="tabular-nums whitespace-nowrap">R$ {reais(praHoje.sobra)}</span> pra hoje</>
              : <>Hoje já passou <span className="tabular-nums whitespace-nowrap">R$ {reais(-praHoje.sobra)}</span> do que dava</>}
          </p>
          {praHoje.gasto > 0 && (
            <div
              className="mt-1.5 h-1.5 rounded-full bg-secondary overflow-hidden"
              role="progressbar"
              aria-label={`Já saiu R$ ${reais(praHoje.gasto)} dos R$ ${reais(praHoje.doDia)} do dia`}
              aria-valuenow={pctDoDia}
              aria-valuemin={0}
              aria-valuemax={100}
              data-testid="sobram-pra-hoje-barra"
            >
              <div className={`h-full rounded-full ${praHoje.sobra >= 0 ? corBarra : "bg-red-400"}`} style={{ width: `${pctDoDia}%` }} />
            </div>
          )}
          {/* dono 17/10: a frase miúda volta embaixo da barrinha */}
          <p className="text-[11px] text-muted-foreground mt-1" data-testid="sobram-pra-hoje-detalhe">
            {praHoje.gasto > 0 ? `já saiu R$\u00a0${reais(praHoje.gasto)} dos R$\u00a0${reais(praHoje.doDia)} do dia` : "nada gasto hoje ainda"}
          </p>
        </div>
      )}
      <p className="text-[11px] text-muted-foreground mt-1.5">
        {dailyBudget.remainingDays === 1 ? "Último dia do mês" : `${dailyBudget.remainingDays} dias até o fim do mês`}
      </p>
      {!dailyBudget.cantSpend && dailyBudget.status === "warning" && (
        <p className="text-[11px] text-orange-400 mt-1.5 flex items-center gap-1">
          <Lightbulb className="w-3 h-3" />
          Atenção: ritmo de gastos acima do ideal
        </p>
      )}
      <button
        type="button"
        aria-expanded={contaPodeGastarAberta}
        data-testid="pode-gastar-ver-conta"
        onClick={() => { if (!contaPodeGastarAberta) trackEvent(EV_CARD_CONTA_ABRIR, { card: "pode_gastar" }); setContaPodeGastarAberta(!contaPodeGastarAberta); }}
        className="mt-3 flex items-center gap-0.5 text-xs font-medium text-muted-foreground hover:text-foreground"
      >
        Como chegamos nesse número <ChevronRight className={`w-3.5 h-3.5 transition-transform ${contaPodeGastarAberta ? "rotate-90" : ""}`} />
      </button>
      {contaPodeGastarAberta && (
        <div className="mt-2 space-y-1.5 text-[11px]" data-testid="pode-gastar-conta">
          {linhaConta("Entra", <>R$ {reais(totalIncome)}</>, { classe: "text-green-400" })}
          {linhaConta("Sai", <>−R$ {reais(Math.round(totalExpenses))}</>, { classe: "text-red-400" })}
          {temReserva ? (
            <>
              {linhaConta("Saldo", <>= R$ {reais(Math.round(dailyBudget.currentBalance))}</>)}
              {dailyBudget.unpaidBillsEstimate > 0 && linhaConta("Contas sem valor (reserva)", <>−R$ {reais(Math.round(dailyBudget.unpaidBillsEstimate))}</>, { classe: "text-orange-400" })}
              {dailyBudget.gastoPrevistoReservado > 0 && linhaConta("Gastos previstos (reserva)", <>−R$ {reais(Math.round(dailyBudget.gastoPrevistoReservado))}</>, { classe: "text-orange-400" })}
              {linhaConta("Disponível livre", <>= R$ {reais(Math.round(Math.max(0, dailyBudget.availableReal)))}</>, { total: true, classe: dailyBudget.availableReal >= 0 ? "text-green-400" : "text-red-400" })}
            </>
          ) : (
            linhaConta("Livre", <>= R$ {reais(Math.round(Math.max(0, dailyBudget.availableReal)))}</>, { total: true, classe: dailyBudget.availableReal >= 0 ? "text-green-400" : "text-red-400" })
          )}
          {!dailyBudget.cantSpend && linhaConta(`÷ ${dailyBudget.remainingDays} ${dailyBudget.remainingDays === 1 ? "dia" : "dias"}`, <>= R$ {reais(Math.round(dailyBudget.perDay))} por dia</>)}
        </div>
      )}
      {/* o convite pro aviso diário, pequeno e discreto */}
      <LembreteDoLimite compacto />
    </div>
  );
  /* Sem renda anotada, o card não pode abrir dizendo "Você não pode gastar" pra quem ainda não contou quanto
     ganha — mostra o que falta pra calcular. Era só do painel limpo; 1.0.22 (28/10), com o card no TOPO do Dashboard
     pra todo mundo, vale pros dois (a conta não muda: sem renda não existe número honesto). */
  const semNadaAinda = totalIncome <= 0;
  /* (v1029) só tem receita PREVISTA (salário do dia 30 anotado no dia 20): ela existe, só não entrou — o card diz
     quando entra em vez de pedir "anotar minha renda". */
  const receitaQueVem = semNadaAinda ? proximaReceitaPrevista(incomes) : null;
  const blocoPodeGastar = receitaQueVem ? (
    <div className="bg-card rounded-lg border border-border p-4" data-testid="pode-gastar-previsto">
      <h3 className="text-xs font-bold mb-2 flex items-center gap-2">
        <Wallet className="w-4 h-4" />
        QUANTO POSSO GASTAR HOJE
      </h3>
      <p className="text-sm text-muted-foreground leading-snug">{textoDaReceitaQueVem(receitaQueVem)}</p>
    </div>
  ) : semNadaAinda ? (
    <div className="bg-card rounded-lg border border-border p-4" data-testid="pode-gastar-vazio">
      <h3 className="text-xs font-bold mb-2 flex items-center gap-2">
        <Wallet className="w-4 h-4" />
        QUANTO POSSO GASTAR HOJE
      </h3>
      <p className="text-sm text-muted-foreground leading-snug">
        {totalExpenses > 0
          ? <>Falta só quanto entra no mês: suas saídas (R$ {reais(Math.round(totalExpenses))}) já estão anotadas — com a renda, aqui aparece quanto dá pra gastar por dia.</>
          : <>Anota quanto entra no mês e suas contas fixas — aqui aparece quanto dá pra gastar por dia.</>}
      </p>
      {onNavigate && (
        <button
          type="button"
          onClick={() => onNavigate("financeiro")}
          className="mt-3 h-9 px-3 rounded-md bg-primary text-primary-foreground text-xs font-semibold inline-flex items-center gap-1"
        >
          Anotar minha renda <ArrowRight className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  ) : simples ? blocoPodeGastarSimples : (
    <>
        {/* Quanto Posso Gastar Hoje — `data-spotlight` é a âncora do "olha" da dose de Finanças da missão (1.0.16);
            `data-missao`, o do "olha" da intro do módulo (lib/intro-modulo); `data-livre`/`data-dias` (invisíveis) dão
            à intro a conta SEM arredondar, pra o "antes → depois" sair igual ao que o card mostrou (23/10) */}
        <div data-spotlight="pode-gastar" data-missao="posso-gastar" data-livre={dailyBudget.availableReal} data-dias={dailyBudget.remainingDays} className={`rounded-lg border p-4 ${
          dailyBudget.status === "good" ? "bg-green-500/5 border-green-500/20" :
          dailyBudget.status === "warning" ? "bg-orange-500/5 border-orange-500/20" :
          "bg-red-500/5 border-red-500/20"
        }`}>
          <h3 className="text-xs font-bold mb-2 flex items-center gap-2">
            <Wallet className="w-4 h-4" />
            QUANTO POSSO GASTAR HOJE
          </h3>
          {dailyBudget.cantSpend ? (
            <>
              <p className="text-2xl font-bold tabular-nums text-red-400">R$ 0</p>
              <p className="text-[10px] text-red-400 mt-2 flex items-start gap-1">
                <AlertTriangle className="w-3 h-3 mt-0.5 flex-shrink-0" />
                <span>Você não pode gastar — suas contas futuras consomem todo o saldo restante. Guarde o que puder.</span>
              </p>
            </>
          ) : (
            <p data-testid="pode-gastar-valor" className={`text-2xl font-bold tabular-nums ${
              dailyBudget.status === "good" ? "text-green-400" :
              dailyBudget.status === "warning" ? "text-orange-400" :
              "text-red-400"
            }`}>
              R$ {reais(Math.round(dailyBudget.perDay))}
            </p>
          )}
          {praHoje && (
            <p className="text-xs mt-1" data-testid="sobram-pra-hoje">
              <span className="font-semibold">
                {praHoje.sobra >= 0
                  ? <>Sobram <span className="tabular-nums whitespace-nowrap">R$ {reais(praHoje.sobra)}</span> pra hoje</>
                  : <>Hoje já passou <span className="tabular-nums whitespace-nowrap">R$ {reais(-praHoje.sobra)}</span> do que dava</>}
              </span>
              {/* 17/10: o detalhe na linha de baixo (numa linha só, "do dia" sobrava sozinho em 390 px) */}
              {" "}
              <span className="block text-muted-foreground" data-testid="sobram-pra-hoje-detalhe">
                {praHoje.gasto > 0 ? `já saiu R$\u00a0${reais(praHoje.gasto)} dos R$\u00a0${reais(praHoje.doDia)} do dia` : "nada gasto hoje ainda"}
              </span>
            </p>
          )}
          <p className="text-[10px] text-muted-foreground mt-1">
            {dailyBudget.remainingDays === 1 ? "Último dia do mês" : `${dailyBudget.remainingDays} dias restantes no mês, contando hoje`}
          </p>
          {/* 26/09: convite pro aviso diário, com o número na frente da pessoa */}
          <LembreteDoLimite />
          <div className="mt-3 space-y-2">
            <div className="text-[10px]">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Saldo atual</span>
                <span className="tabular-nums">R$ {reais(Math.round(dailyBudget.currentBalance))}</span>
              </div>
              <p className="text-[9px] text-muted-foreground/60">Receita menos tudo que sai no mês, contas pagas ou não</p>
            </div>
            {dailyBudget.unpaidBillsEstimate > 0 && (
              <div className="text-[10px]">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Contas sem valor (reserva)</span>
                  <span className="text-orange-400 tabular-nums">-R$ {reais(Math.round(dailyBudget.unpaidBillsEstimate))}</span>
                </div>
                <p className="text-[9px] text-muted-foreground/60">Estimativa pelas contas sem valor anotado — anote o valor pra usar o número certo</p>
              </div>
            )}
            {dailyBudget.gastoPrevistoReservado > 0 && (
              <div className="text-[10px]">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Gastos previstos (reserva)</span>
                  <span className="text-orange-400 tabular-nums">-R$ {reais(Math.round(dailyBudget.gastoPrevistoReservado))}</span>
                </div>
                <p className="text-[9px] text-muted-foreground/60">Gastos com data mais pra frente neste mês</p>
              </div>
            )}
            <div className="text-[10px] border-t border-border pt-1 mt-1">
              <div className="flex justify-between">
                <span className="text-muted-foreground font-medium">Disponível livre</span>
                <span className={`tabular-nums font-medium ${dailyBudget.availableReal >= 0 ? "text-green-400" : "text-red-400"}`}>
                  R$ {reais(Math.round(Math.max(0, dailyBudget.availableReal)))}
                </span>
              </div>
              <p className="text-[9px] text-muted-foreground/60">O que sobra depois de reservar para contas futuras</p>
            </div>
            {!dailyBudget.cantSpend && (
              <div className="text-[10px]">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">÷ {dailyBudget.remainingDays} {dailyBudget.remainingDays === 1 ? "dia" : "dias"}</span>
                  <span className="tabular-nums">= R$ {reais(Math.round(dailyBudget.perDay))}/dia</span>
                </div>
                <p className="text-[9px] text-muted-foreground/60">Disponível livre dividido pelos dias que faltam no mês</p>
              </div>
            )}
          </div>
          {!dailyBudget.cantSpend && dailyBudget.status === "warning" && (
            <p className="text-[10px] text-orange-400 mt-2 flex items-center gap-1">
              <Lightbulb className="w-3 h-3" />
              Atenção: ritmo de gastos acima do ideal
            </p>
          )}
        </div>
    </>
  );

  if (limpo) {
    return (
      <div className="space-y-4" data-painel="limpo">
        {blocoPodeGastar}
        {blocoAlertas}
        {meuMes}
        {blocoCategorias}
        {totalPorCartao}
        {depoisDoTopo}
        <MaisGraficos>
          {blocoNumeros}
          <div className="grid lg:grid-cols-2 gap-4">
            {blocoReceitasDespesas}
            {blocoPrevisao}
          </div>
          {blocoPatrimonio}
          {blocoProgresso}
          {blocoMetodo}
          {blocoFixosVariaveis}
          {blocoTop5}
          {blocoUltimas}
          {maisGraficos}
        </MaisGraficos>
      </div>
    );
  }

  /* 1.0.22 (28/10, dono): QUANTO POSSO GASTAR HOJE vai pro TOPO do Dashboard de sempre — era o último card (70% dos
     pagantes viam, 9% tocavam) e é a promessa dos anúncios e do lembrete do dia 2. O mesmo bloco, sem redesenho; a
     PREVISÃO DO FIM DO MÊS fica onde estava. `?cards-simples=off` continua devolvendo o card antigo (agora no topo).
     `depoisDoTopo` (o Desafio da semana, que o Index punha ACIMA do Dashboard) entra logo depois dele, como no painel limpo. */
  /* 29/10 (dono: "quebrou a ordem do dashboard"): os 4 números (Receitas, Despesas, Saldo, Investimentos) voltam pro
     topo; logo abaixo deles o QUANTO POSSO GASTAR HOJE (antes era o último card) e então o Desafio da semana.
     29/10 (1ª entrada da conta nova, painel limpo desligado): a MESMA ordem — "Dicas para começar" (ModuleTip, acima do
     Dashboard) → 4 números → QUANTO POSSO GASTAR HOJE (vazio: "Anotar minha renda") → Desafio da semana, que só aparece
     depois do 1º gasto (components/challenges/WeeklyChallenge). */
  return (
    <div className="space-y-4">
      {blocoNumeros}
      {blocoPodeGastar}
      {depoisDoTopo}
      {blocoAlertas}
      <div className="grid lg:grid-cols-2 gap-4">
        {blocoCategorias}
        {blocoReceitasDespesas}
      </div>
      {blocoPatrimonio}
      {blocoProgresso}
      {blocoMetodo}
      {blocoFixosVariaveis}
      {blocoTop5}
      {blocoUltimas}
      {blocoPrevisao}
    </div>
  );
};