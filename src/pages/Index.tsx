import { lazy, Suspense, useState, useEffect, useMemo, useRef } from "react";
import { useAbasOcultas } from "@/hooks/use-abas-ocultas";
import { AbasOcultaveis } from "@/components/ui/abas-ocultaveis";
import { IconeDoModulo } from "@/components/modules/IconeDoModulo";
import { reais } from "@/lib/dinheiro";
import { localDayKey } from "@/lib/utils";
import { CHAVE_FINANCAS_VISTO } from "@/lib/reagendar";
import { useSetTrackedTab } from "@/hooks/use-module-tracker";
import { useScrollActiveTabIntoView } from "@/hooks/use-scroll-active-tab";
import { usePersistedState } from "@/hooks/use-persisted-state";
import { useLocation } from "react-router-dom";
import { useVoltarDoModulo } from "@/lib/volta-da-demo";
import { ModuleTip } from "@/components/ModuleTip";
import { CartoesDoModulo } from "@/components/cartoes-modulo/CartoesDoModulo";
import { cartoesFinancas } from "@/components/cartoes-modulo/cartoes-financas";
import { cartoesLigados, guardarForcasDaUrl } from "@/lib/tour-home";
import { guardarForcaDaIntro, introLigada } from "@/lib/intro-modulo";
import { IntroDoModulo } from "@/components/intro-modulo/IntroDoModulo";
import { ArrowLeft, DollarSign, Sparkles } from "lucide-react";
import { AskCore } from "@/components/ask/AskCore";

import { useUserData } from "@/hooks/use-user-data";
import { ThemeToggle } from "@/components/ThemeToggle";
import { MesDoCabecalho } from "@/components/MesDoCabecalho";
import { AcessoConhecerMais } from "@/components/intro-modulo/ConhecerMais";
import { IncomeTable } from "@/components/IncomeTable";
import { ExpenseTable } from "@/components/ExpenseTable";
import type { GastoDoConvite } from "@/components/avaliacao/ConviteAvaliacao";
import { reservarConvitePrimeiroGasto } from "@/lib/avaliacao";
import { FixedExpensesTable } from "@/components/FixedExpensesTable";
import { MonthCalendar } from "@/components/finance/MonthCalendar";
import { EmergencyFund, useReservaEmergencia, metaDaReserva } from "@/components/finance/EmergencyFund";
import { Calculator } from "@/components/Calculator";
import { Notes } from "@/components/Notes";
import { SpotlightOverlay } from "@/components/onboarding/SpotlightOverlay";
import { useModuleCompletionFlow } from "@/hooks/use-module-completion-flow";
import { useAuth } from "@/hooks/use-auth";

import { FinancialSummary } from "@/components/FinancialSummary";
import { InstallmentTracker } from "@/components/InstallmentTracker";
import { DividasEntrePessoas, totalQueDevoAPessoas, type DividaPessoal } from "@/components/finance/DividasEntrePessoas";
import { AnnualBudget } from "@/components/AnnualBudget";
import { MonthlyBudget } from "@/components/MonthlyBudget";
import { WishlistItems } from "@/components/WishlistItems";
import { InvestmentsTracker } from "@/components/InvestmentsTracker";
import { FinancialHealth } from "@/components/FinancialHealth";
import { AtalhoParaOutroModulo } from "@/components/sem-repeticao/AtalhoParaOutroModulo";
import { PedirLembretes } from "@/components/finance/PedirLembretes";
import { Dashboard } from "@/components/Dashboard";
import { Simulators } from "@/components/Simulators";

import { Reports } from "@/components/Reports";
import { MonthlySheet } from "@/components/MonthlySheet";
import { MonthTurnover } from "@/components/MonthTurnover";
import { CategoryBudgets } from "@/components/CategoryBudgets";
import { MonthComparison } from "@/components/finance/MonthComparison";
import { YearComparison } from "@/components/finance/YearComparison";
import { TrackedCard } from "@/components/admin/TrackedCard";
import { computeLooseBillsOutflow, computeMonthlyOutflow, computeSavingsRate, listarContasAvulsasDoMes } from "@/lib/finance-totals";
import { syncFixedExpensesToBills } from "@/lib/finance-sync";
import { usarListaDoPerfil, usarDueDaysDoPerfil, mesclarPerfil, mesclarPerfilDueDays, doPerfil, devolverAoPessoal, registrarPerfis, PERFIL_PESSOAL, PERFIL_TODOS, type Perfil } from "@/lib/finance-perfil";
import { type Parcela, viradaDeParcelas, mesesAnteriores, chaveArquivadaDeParcelas, somaParcelasDoMes, somarMeses, marcarParcelaDoMes, parcelaPagaNoMes, valorDaParcelaNoMes } from "@/lib/finance-parcelas";
import { variaveisDoMes } from "@/lib/finance-fatura";
import { somaPrevista, somaQueJaConta } from "@/lib/finance-previsto";
import { CHAVE_FATURAS_PAGAS, chaveDaFatura, ehEstimativaDaFatura, extrairFaturas, faturasAVencer, injetarFaturas, mesDeFechamento, parcelasDoMesPassado } from "@/lib/finance-faturas";
import { TotalPorCartao } from "@/components/finance/TotalPorCartao";
import { usePainelLimpo } from "@/hooks/use-painel-limpo";
import { useFinanceCards } from "@/lib/finance-cards";
import { chaveArquivada } from "@/lib/virada-do-mes";
import { guardarGastoNoMes, guardarReceitaNoMes } from "@/lib/finance-receita-futura";
import { mesCorrenteId } from "@/lib/virada-contas";
import { useVersaoDaVirada } from "@/hooks/use-virada-do-mes";
import { SeletorDePerfil } from "@/components/finance/SeletorDePerfil";
// 18/10 (velocidade do funil da missão): o convite de avaliação (só no 1º gasto de quem paga) e o banner da
// retrospectiva (só nos dias dela) baixam sob demanda — ~26 KB comprimidos a menos antes de Finanças abrir
const ConviteAvaliacao = lazy(() => import("@/components/avaliacao/ConviteAvaliacao").then((m) => ({ default: m.ConviteAvaliacao })));
const WrappedBanner = lazy(() => import("@/components/wrapped/WrappedBanner").then((m) => ({ default: m.WrappedBanner })));
import { QuizWelcome, ImportStarterHint } from "@/components/onboarding/QuizWelcome";
import { ImportExtrato } from "@/components/finance/ImportExtrato";
import { getQuizAnswers, GASTO_ANCHOR, VICTORY_PHRASE } from "@/lib/funnel";
import { WeeklyChallenge } from "@/components/challenges/WeeklyChallenge";
import { KitPrimeiroMes, KitHojeNoPainel } from "@/components/kit/KitPrimeiroMes";
import { useKitPrimeiroMes } from "@/hooks/use-kit-primeiro-mes";
import { areaDoKit } from "@/lib/plano-30-areas";
import type { DestinoDoKit } from "@/lib/kit-primeiro-mes";
import { ehCaminhoDeDemo } from "@/lib/caminho-demo";
import { useDemoDoFunil } from "@/lib/demo-do-funil";
import { MontarFinancas, useMontarFinancasNoModulo } from "@/components/finance/montar/MontarFinancas";
import { MONTAR_FINANCAS_NO_MODULO, gastoDoDia } from "@/lib/montar-financas";

const months = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];


interface PropsDoConteudo {
  /** Aba em que a pessoa estava quando a virada remontou a tela (26/09). */
  abaInicial?: string | null;
  aoTrocarAba?: (aba: string) => void;
}

/** 21/10 (plano de 30 dias por área, src/lib/plano-30-areas): `/financas?aba=<aba>` abre direto nessa aba — o mesmo
 *  `?aba=` que Rotina, Saúde e Treino já leem. Sem o parâmetro (ou com aba desconhecida), nada muda. */
// 28/10 (sem repetição): "viagem" fica no fim só pro link ANTIGO — abre o atalho "Abrir em Viagens" (a aba saiu da fileira)
export const ABAS_DE_FINANCAS_NA_URL = ["dashboard", "financeiro", "investimentos", "itens", "simuladores", "limites", "relatorios", "saude", "viagem"] as const;
const abaDaUrlDeFinancas = (): string | null => {
  try {
    const a = new URLSearchParams(window.location.search).get("aba");
    return a && (ABAS_DE_FINANCAS_NA_URL as readonly string[]).includes(a) ? a : null;
  } catch { return null; }
};

const IndexConteudo = ({ abaInicial, aoTrocarAba }: PropsDoConteudo) => {
  // A seta ←: no app, o hub; na demo, o mesmo destino do botão de baixo (P5, 30/09).
  const voltarDoModulo = useVoltarDoModulo();
  const location = useLocation();
  const isPreview = ehCaminhoDeDemo(location.pathname);
  // funil-demo (/experimente, 14/10): o Dashboard abre direto no dinheiro — sem Retrospectiva nem Desafio no topo
  const demoDoFunil = useDemoDoFunil();
  const { user, isSubscribed } = useAuth();
  const { get: getUserData, set: setUserData, isGuest, loaded: userDataLoaded } = useUserData();
  /* 1.0.16 — "Vamos montar suas Finanças" (lib/montar-financas). REGRA DO DONO (17/10): entrar em
     Finanças NÃO abre o quiz — "não quero que a pessoa clique em um módulo e apareça um quiz, é só se a
     pessoa escolher primeiro". Quem abre a tela é a MISSÃO do teste (1ª dose de quem escolheu
     dinheiro/"tudo", origem "missao"); a curiosidade ganha o tutorial do 1º gasto (outro ramo).
     `MONTAR_FINANCAS_NO_MODULO` = false: o hook responde "nao" na hora (sem tela em branco esperando o
     dado da conta) e os dois retornos lá embaixo ficam travados. O hook continua lendo o QA da URL. */
  const montar = useMontarFinancasNoModulo(isPreview, MONTAR_FINANCAS_NO_MODULO);
  /* 1.0.16 — PAINEL LIMPO do Dashboard (conta nova; lib/financas-painel-limpo). Decidido AQUI, na
     abertura do módulo (antes do 1º lançamento; não depende do Montar — quem passou por ele PELA MISSÃO
     entra pela marca da conta); cliente antigo: sempre o de hoje. */
  const painelLimpo = usePainelLimpo(isPreview);
  /* CONVITE NO PRIMEIRO GASTO (02/09) — ver ConviteAvaliacao. A reserva (uma
     por aparelho, só se nunca lançou nada, só se a cota permite) acontece
     AQUI, na hora do toque; a folha entra 1,2s depois, com a linha nova já
     visível na tabela — mesma coreografia do ✓ da conta paga. */
  const [convite, setConvite] = useState<GastoDoConvite | null>(null);
  // o convite (lazy) fica montado depois da 1ª vez: a folha fecha com a animação dela
  const [conviteMontado, setConviteMontado] = useState(false);
  useEffect(() => { if (convite) setConviteMontado(true); }, [convite]);
  const aoPrimeiroGasto = (gasto: GastoDoConvite) => {
    // 17/10 (teste sem rede no Android 132): antes de a conta chegar do servidor a lista de gastos
    // está vazia na tela — um gasto feito nesse meio-tempo NÃO é o 1º da vida de quem já tem histórico
    if (!userDataLoaded) return;
    if (!reservarConvitePrimeiroGasto(user?.id ?? null, gasto.id)) return;
    window.setTimeout(() => setConvite(gasto), 1200);
  };
  // Quem veio do funil chega com as respostas do quiz no aparelho — a 1ª
  // sessão usa isso (card de plano + copy do tutorial com o R$ da pessoa).
  const quiz = getQuizAnswers();
  const quizAnchor = GASTO_ANCHOR[quiz.gasto ?? ""] ?? null;
  const quizVictory = VICTORY_PHRASE[quiz.vitoria ?? ""];
  const { onModuleComplete: onFinanceTutorialComplete, CompletionDialog: FinanceCompletionDialog } = useModuleCompletionFlow("financas");
  const [activeTab, setActiveTab] = useState(
    () => abaInicial ?? abaDaUrlDeFinancas() ?? (getUserData<string>("spotlight-done-financas", "") !== "true" ? "financeiro" : "dashboard")
  );
  useEffect(() => { aoTrocarAba?.(activeTab); }, [activeTab, aoTrocarAba]);
  useScrollActiveTabIntoView(activeTab);
  useSetTrackedTab(activeTab);
  /* Mês aberto passa a carregar o ANO junto (01/09) — sem ele a planilha de
     um mês de 2024 abria lendo as chaves de 2026 e mostrava tudo vazio. */
  const [openMonth, setOpenMonth] = useState<{ month: string; year: number } | null>(null);
  const abrirMes = (month: string, year?: number) =>
    setOpenMonth({ month, year: year ?? new Date().getFullYear() });
  // Finanças virou a tela-raiz do app (pivot "só finanças"): o header dá acesso à
  const [askOpen, setAskOpen] = useState(false);

  const handleReplayFinanceTutorial = () => {
    setUserData("spotlight-done-financas", "");
    setActiveTab("financeiro");
    window.location.reload();
  };


  const [incomesTodos, setIncomesTodos] = usePersistedState("finance-incomes", [] as any[]);

  const [expensesTodos, setExpensesTodos] = usePersistedState("finance-expenses", [] as any[]);

  const [fixedExpensesTodos, setFixedExpensesTodos] = usePersistedState("finance-fixed-expenses", [] as any[]);

  const [dueDaysTodos, setDueDaysTodos] = usePersistedState("finance-dueDays", [
    { day: 5, color: "yellow", bills: [] as any[] },
    { day: 10, color: "slate", bills: [] as any[] },
    { day: 20, color: "indigo", bills: [] as any[] },
    { day: 30, color: "emerald", bills: [] as any[] },
  ]);

  const [notes, setNotes] = usePersistedState("finance-notes", [] as any[]);

  const [goals] = usePersistedState("finance-goals", [] as any[]);

  const [installmentsTodos, setInstallmentsTodos] = usePersistedState("finance-installments", [] as any[]);

  /* PARCELAS JÁ AVANÇADAS PRO MÊS DE AGORA (07/09, lib/finance-parcelas).
     Quem GRAVA a virada é o hook do App (use-virada-do-mes, escrita de
     sistema). Só que, se esta tela já estava montada quando ele rodou, o
     usePersistedState acima ficou com a lista de antes (hidrata uma vez).
     Recalcular aqui é puro e barato — e a primeira gravação da pessoa (pagar,
     editar) já sai com a lista avançada, porque o setter recebe esta. */
  const mesAgora = mesCorrenteId();
  const installmentsAvancados = useMemo(() => {
    const fontes = [mesAgora, ...mesesAnteriores(mesAgora, 24)].map((mes) => ({
      mes, itens: getUserData<Parcela[]>(chaveArquivadaDeParcelas(mes), []) || [],
    }));
    return viradaDeParcelas(installmentsTodos as Parcela[], mesAgora, fontes)?.lista ?? (installmentsTodos as Parcela[]);
  }, [installmentsTodos, mesAgora, getUserData]);

  /* Gastos variáveis do MÊS ANTERIOR: compra no crédito depois do fechamento
     do cartão cai na fatura deste mês (lib/finance-fatura). */
  const mesAnterior = somarMeses(mesAgora, -1);
  const expensesAnteriorTodos = getUserData<any[]>(
    chaveArquivada(Number(mesAnterior.slice(0, 4)), Number(mesAnterior.slice(5, 7)) - 1, "expenses"), [],
  ) || [];
  const { configOf, labelOf: labelDoCartao, cards: cartoes } = useFinanceCards();

  /* PERFIS PF/PJ (01/09, pedido por WhatsApp: "separar a questão da pf e pj...
     isso aqui é da empresa x isso aqui é da empresa y").

     A filtragem acontece AQUI, num lugar só. Cada lista vira [visíveis, setter
     que mescla de volta] e mantém o NOME de antes — por isso nada abaixo desta
     linha precisou mudar: tabelas, totais, calendário e dashboard continuam
     recebendo `expenses`/`incomes` como sempre, só que já do perfil escolhido.
     A regra de mesclagem (e o risco de apagar lançamento dos outros perfis)
     mora em @/lib/finance-perfil, com teste dedicado. */
  const [perfis, setPerfis] = usePersistedState<Perfil[]>("finance-perfis", []);
  const [perfilAtivo, setPerfilAtivo] = usePersistedState<string>("finance-perfil-ativo", PERFIL_PESSOAL);
  /* Perfil apagado noutro aparelho deixaria a tela filtrando por algo que não
     existe mais — Finanças vazia sem explicação. Cai no pessoal. */
  const perfilValido = perfilAtivo === PERFIL_PESSOAL || perfilAtivo === PERFIL_TODOS
    || perfis.some((p) => p.id === perfilAtivo) ? perfilAtivo : PERFIL_PESSOAL;
  // finance-perfil.ts precisa saber quais perfis existem pra tratar órfão de
  // empresa apagada como pessoal (13/09). Registra antes de filtrar.
  registrarPerfis(perfis);
  /* Apagar uma empresa: os lançamentos dela (mês corrente, em memória) voltam
     pro Pessoal DE VERDADE — e não só na leitura. Meses passados ficam com a
     etiqueta antiga, que `perfilDe` já resolve como pessoal. */
  const removerPerfil = (id: string) => {
    setIncomesTodos(devolverAoPessoal(incomesTodos, id));
    setExpensesTodos(devolverAoPessoal(expensesTodos, id));
    setFixedExpensesTodos(devolverAoPessoal(fixedExpensesTodos, id));
    setInstallmentsTodos(devolverAoPessoal(installmentsTodos as any[], id));
    setDueDaysTodos((dueDaysTodos as any[]).map((d: any) => ({ ...d, bills: devolverAoPessoal(Array.isArray(d?.bills) ? d.bills : [], id) })));
  };

  const [incomes, setIncomes] = usarListaDoPerfil(incomesTodos, setIncomesTodos, perfilValido);
  // receita com data de mês futuro vai pra planilha daquele mês (01/11, lib/finance-receita-futura)
  const guardarReceitaFutura = (receita: any) => guardarReceitaNoMes(receita, new Date(), getUserData, setUserData, perfilValido);
  const [expenses, setExpenses] = usarListaDoPerfil(expensesTodos, setExpensesTodos, perfilValido);
  // gasto também (07/11, bug "gasto-futuro"): no balde ele somava no mês do cadastro e, no dia 1º, sumia dele
  const guardarGastoFuturo = (gasto: any) => guardarGastoNoMes(gasto, new Date(), getUserData, setUserData, perfilValido);
  const [fixedExpenses, setFixedExpenses] = usarListaDoPerfil(fixedExpensesTodos, setFixedExpensesTodos, perfilValido);
  const [installments, setInstallments] = usarListaDoPerfil(installmentsAvancados as any[], setInstallmentsTodos, perfilValido);
  const expensesAnterior = doPerfil(expensesAnteriorTodos, perfilValido);
  /* 03/09 (reclamação de cliente): as CONTAS do mês também são do perfil.
     O calendário, o "a vencer" e o "quanto posso gastar" veem só as contas
     do perfil ativo; a escrita volta mesclada (finance-perfil.ts). */
  const [dueDays, setDueDays] = usarDueDaysDoPerfil(dueDaysTodos, setDueDaysTodos, perfilValido);

  /* FATURAS DO CARTÃO COMO CONTA DO MÊS (22/09, lib/finance-faturas). Uma
     linha "Fatura Nubank · R$ X" por cartão com vencimento cadastrado, DERIVADA
     dos gastos no crédito + parcelas + fixos do cartão e injetada nas contas
     do mês só pra tela. O que se grava é o "paguei" (`finance-faturas-pagas`);
     pagar a fatura marca as parcelas daquele cartão no mês como pagas — o
     pedido literal do chamado de 14/09. Nada disso entra nas despesas (os
     gastos que compõem a fatura já estão lá). */
  const [faturasPagas, setFaturasPagas] = usePersistedState<Record<string, boolean>>(CHAVE_FATURAS_PAGAS, {});
  /* A FATURA QUE VENCE NESTE MÊS (26/09, lib/finance-faturas
     `faturasAVencer`): no cartão que vence no mês seguinte ao fechamento
     (fecha 25, vence 5), a linha do dia 5 de outubro é a fatura que fechou em
     25/09 — antes era a que fecha em 25/10, parcial. Pra ela o app precisa
     dos gastos e das parcelas do mês ANTERIOR (e do retrasado, pelas compras
     depois do fechamento de lá). */
  const faturas = useMemo(() => {
    const doArquivo = (mes: string): any[] =>
      doPerfil(getUserData<any[]>(chaveArquivada(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 1, "expenses"), []) || [], perfilValido);
    const lerParcelas = (chave: string) => getUserData<Parcela[]>(chave, []) || [];
    return faturasAVencer({
      mes: mesAgora,
      gastosDoMes: (mes) => (mes === mesAgora ? expenses : mes === mesAnterior ? expensesAnterior : doArquivo(mes)),
      parcelasDoMes: (mes) => (mes === mesAgora ? installments as Parcela[] : doPerfil(parcelasDoMesPassado(mes, lerParcelas), perfilValido)),
      fixos: fixedExpenses, cards: cartoes.map((c) => c.value), configOf, labelOf: labelDoCartao, pagas: faturasPagas ?? {},
    });
  }, [mesAgora, mesAnterior, expenses, expensesAnterior, fixedExpenses, installments, cartoes, configOf, labelDoCartao, faturasPagas, getUserData, perfilValido]);
  const dueDaysComFaturas = useMemo(() => injetarFaturas(dueDays as any[], faturas), [dueDays, faturas]);
  /* 1.0.16 — A FATURA DO MONTAR É UMA SÓ NOS DOIS LUGARES. A estimativa ("Fatura do cartão", custo
     fixo marcado — lib/finance-faturas `ehEstimativaDaFatura`) não tem conta própria no MEU MÊS: a
     linha da fatura é a conta dela. Então o ✓ dela nos custos fixos (carimbo `pagoEm` do mês) e o
     "paguei" da linha andam juntos — marcou num, marca no outro. Fixo sem a marca: nada muda. */
  const cartaoTemVencimento = (card: unknown) => typeof card === "string" && !!configOf(card)?.dueDay;
  const comEstimativasMarcadas = (lista: any[], marcadas: { card: string; paga: boolean }[]): any[] => {
    if (!marcadas.length) return lista;
    let mudou = false;
    const nova = lista.map((f) => {
      const m = ehEstimativaDaFatura(f) ? marcadas.find((x) => x.card === f.cardName) : undefined;
      if (!m) return f;
      if (m.paga && f.pagoEm !== mesAgora) { mudou = true; return { ...f, pagoEm: mesAgora }; }
      if (!m.paga && f.pagoEm === mesAgora) { mudou = true; const { pagoEm: _p, ...resto } = f; return resto; }
      return f;
    });
    return mudou ? nova : lista;
  };
  /** O ✓ de um custo fixo mudou: se for a estimativa de um cartão com vencimento, a fatura acompanha. */
  const setFixedExpensesComFatura = (lista: any[]) => {
    const antes = new Map((fixedExpenses as any[]).map((f) => [f?.id, f]));
    const mudaram: { card: string; paga: boolean }[] = [];
    for (const f of Array.isArray(lista) ? lista : []) {
      if (!ehEstimativaDaFatura(f) || !cartaoTemVencimento(f.cardName)) continue;
      const a = antes.get(f.id);
      if (!a) continue;
      const pagaAgora = f.pagoEm === mesAgora;
      if ((a.pagoEm === mesAgora) !== pagaAgora && !mudaram.some((m) => m.card === f.cardName)) mudaram.push({ card: f.cardName, paga: pagaAgora });
    }
    setFixedExpenses(comEstimativasMarcadas(lista, mudaram));
    if (mudaram.length) marcarFaturas(mudaram);
  };
  const setDueDaysComFaturas = (lista: any[]) => {
    const { dueDays: reais, faturas: marcadas } = extrairFaturas(lista, dueDays as any[]);
    setDueDays(reais as any[]);
    if (!marcadas.length) return;
    /* SÓ A FATURA QUE MUDOU. Tocar em qualquer conta devolve TODAS as faturas da lista, com o estado
       delas. A estimativa já seguia só as que mudaram; o "paguei" ia com a lista inteira — e
       `marcarFaturas` remarca as parcelas do cartão a cada fatura "paga" que recebe: a parcela que a
       pessoa tinha DESMARCADO voltava a paga no ✓ da Luz (07/11, bug "parcela-sozinha"). Nada mudou
       nas faturas = nada a gravar em `finance-faturas-pagas`. */
    const mudaram = marcadas.filter((m) => (faturas.find((f) => f.card === m.card)?.paga ?? false) !== m.paga);
    if (!mudaram.length) return;
    const fixosNovos = comEstimativasMarcadas(fixedExpenses as any[], mudaram);
    if (fixosNovos !== fixedExpenses) setFixedExpenses(fixosNovos as any[]);
    marcarFaturas(mudaram);
  };
  /** "Paguei" das faturas: o `finance-faturas-pagas` + as parcelas daquele cartão no mês (22/09). */
  const marcarFaturas = (marcadas: { card: string; paga: boolean }[]) => {
    const pagas = { ...(faturasPagas ?? {}) };
    let parcelasNovas = installments as Parcela[];
    let mudouParcela = false;
    for (const m of marcadas) {
      const chave = chaveDaFatura(mesAgora, m.card);
      if (m.paga) {
        pagas[chave] = true;
        // (26/09) Só a fatura que FECHOU neste mês leva as parcelas deste mês.
        // A que vence agora mas fechou no mês passado (cartão "vence dia 5 do
        // mês seguinte") cobrou as parcelas de lá — as de agora vêm na próxima.
        if (mesDeFechamento(mesAgora, configOf(m.card)) !== mesAgora) continue;
        parcelasNovas = parcelasNovas.map((p) => {
          if (p.cardName !== m.card || valorDaParcelaNoMes(p) <= 0 || parcelaPagaNoMes(p)) return p;
          mudouParcela = true;
          return marcarParcelaDoMes(p, true, mesAgora);
        });
      } else {
        delete pagas[chave];
      }
    }
    setFaturasPagas(pagas);
    if (mudouParcela) setInstallments(parcelasNovas as any[]);
  };

  /* A PORTA DA CÓPIA DO MÊS — ligada pela primeira vez em 02/09.
     O MonthTurnover declarou esta prop em 08/08 e ninguém nunca a passou
     (`git log -S` confirma): toda cópia caía no localStorage e era engolida
     pela próxima gravação da tela — o relato de 01/09 ("repliquei e sumiu").
     A cópia entra sempre no perfil PESSOAL, independente do filtro ativo:
     o arquivo de um mês passado é anterior aos perfis, e aplicar a mesclagem
     do perfil da vez etiquetaria custo de casa como sendo da empresa. */
  const aplicarNoMesCorrente = (chave: string, valor: unknown): boolean => {
    switch (chave) {
      case "finance-incomes":
        setIncomesTodos(mesclarPerfil(incomesTodos, valor as any[], PERFIL_PESSOAL)); return true;
      case "finance-fixed-expenses":
        setFixedExpensesTodos(mesclarPerfil(fixedExpensesTodos, valor as any[], PERFIL_PESSOAL)); return true;
      case "finance-dueDays":
        setDueDaysTodos(mesclarPerfilDueDays(dueDaysTodos, valor as any[], PERFIL_PESSOAL)); return true;
      case "finance-notes":
        setNotes(valor as any[]); return true;
      default:
        return false; // sem dono em memória — o MonthTurnover persiste local+servidor
    }
  };

  // Limite do dia (26/09): quem abriu Finanças hoje não recebe o aviso de manhã.
  // Escrita de sistema (não conta como uso) e só uma vez por dia.
  useEffect(() => {
    if (!userDataLoaded || isPreview) return;
    const hoje = localDayKey();
    if (getUserData<string>(CHAVE_FINANCAS_VISTO, "") !== hoje) setUserData(CHAVE_FINANCAS_VISTO, hoje, { system: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userDataLoaded]);

  // muda quando uma estimativa da fatura ganha/perde o vencimento do cartão (o sync abaixo depende disso)
  const chaveDasEstimativas = (fixedExpensesTodos as any[]).filter(ehEstimativaDaFatura).map((f) => `${f.id}:${configOf(f.cardName)?.dueDay ?? ""}`).join("|");
  // Fase 2 do feedback da Aline: custo fixo com "dia" vira conta do mês
  // automaticamente (checkbox de pago + alertas + valor real no "a vencer").
  // O sync devolve null quando nada mudou — sem loop de render.
  useEffect(() => {
    if (!userDataLoaded) return;
    /* LISTA COMPLETA de propósito. O sync apaga toda conta cujo custo fixo
       não esteja na lista (finance-sync.ts): com a lista filtrada por perfil,
       trocar pra "Empresa X" apagaria as contas do Pessoal do calendário. */
    /* 1.0.16: a estimativa da fatura do Montar (num cartão com vencimento) NÃO vira conta própria,
       nem se a pessoa puser um "Dia" nela — a linha "Fatura Nubank · R$ X" é a conta dela; as duas no
       mesmo dia eram a mesma fatura duas vezes no MEU MÊS e nos alertas. */
    const fixosQueViramConta = (fixedExpensesTodos as any[]).filter((f) => !(ehEstimativaDaFatura(f) && cartaoTemVencimento(f.cardName)));
    const synced = syncFixedExpensesToBills(fixosQueViramConta, dueDaysTodos);
    if (synced) setDueDaysTodos(synced);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userDataLoaded, fixedExpensesTodos, dueDaysTodos, chaveDasEstimativas]);

  const [annualData, setAnnualData] = usePersistedState("finance-annual", 
    months.map((m) => ({
      month: m,
      receitas: 0,
      custosFixos: 0,
      custosVariaveis: 0,
      dividas: 0,
    }))
  );

  const [monthlyBudgets, setMonthlyBudgets] = usePersistedState("finance-monthly-budgets",
    months.map((m) => ({ month: m, value: 0, hasNote: false }))
  );

  const [wishlistItems, setWishlistItems] = usePersistedState("finance-wishlist", [] as any[]);

  const [investments, setInvestments] = usePersistedState("finance-investments", [] as any[]);

  const [trips, setTrips] = usePersistedState("finance-trips", [] as any[]);


  // Computed values
  /* (v1029, "valores entram no saldo mesmo programados pra data futura") receita com data DEPOIS de hoje neste mês
     é PREVISTA: aparece na lista com o rótulo e só soma no dia (lib/finance-previsto). A previsão do fim do mês
     conta o previsto (`receitaPrevista`/`gastoPrevisto`). O gasto previsto já sai de `variaveisMes.total`. */
  const totalIncome = somaQueJaConta(incomes);
  const receitaPrevista = somaPrevista(incomes);
  // Variáveis pela regra da FATURA (07/09): crédito depois do fechamento do
  // cartão sai deste mês e entra no seguinte; sem fechamento cadastrado a
  // conta é a de sempre (lib/finance-fatura).
  const variaveisMes = variaveisDoMes(expenses, expensesAnterior, mesAgora, configOf);
  // (07/11, bug "dois-numeros") `variaveisMes.noMes` é a lista que CONTA no mês: vai pro Dashboard (gráfico por
  // categoria, top 5, por pagamento), pros LIMITES e pro RELATÓRIOS (`despesasDoMes`), pra fechar com o "Despesas".
  // `expenses` cru segue só pras listas que EDITAM (tabela, importação) e pras que são por DATA (calendário, desafio da semana,
  // e no Dashboard `lancados`: ÚLTIMAS TRANSAÇÕES e o "mês em uso" do elogio da poupança).
  const totalVariableExpenses = variaveisMes.total;
  const gastoPrevisto = variaveisMes.totalPrevisto;
  /* (07/11, bug "previsao-fatura") A parte das variáveis que veio da FATURA DO MÊS PASSADO (crédito depois do
     fechamento de lá): valor fechado, entra uma vez. A PREVISÃO DO FIM DO MÊS (Dashboard, Pergunte ao CORE, lista
     de desejos) a deixa fora do ritmo do dia. Sem cartão com fechamento é 0. */
  const faturaDoMesAnterior = variaveisMes.doMesAnterior.reduce((s: number, g: any) => {
    const v = Number(g?.value);
    return s + (g?.value !== null && Number.isFinite(v) ? v : 0);
  }, 0);
  /* 17/10 — o que ela gastou HOJE (variáveis que contam neste mês): a linha "Sobram R$ X pra hoje" do card
     QUANTO POSSO GASTAR HOJE (Dashboard `gastoDeHoje`; no de sempre só aparece com gasto hoje). */
  const gastoDeHoje = gastoDoDia(variaveisMes.noMes);
  const totalFixedExpenses = fixedExpenses.reduce((sum: number, e: any) => sum + (e.value || 0), 0);
  const totalExpenses = totalVariableExpenses + totalFixedExpenses;
  const totalDebts = installments.reduce((sum: number, i: any) => sum + (i.totalInstallments - i.paidInstallments) * i.installmentValue, 0);
  /* 01/11 (card DÍVIDAS): o card passa a somar também o que a pessoa DEVE a outras pessoas (Dívidas e
     empréstimos, só o que está em aberto, no perfil da tela). `totalDebts` continua só parcelas — é ele
     que alimenta Dashboard, Saúde Financeira e o resto; este total é só pro card e pra barrinha de resumo. */
  const [dividasPessoas] = usePersistedState<DividaPessoal[]>("finance-dividas-pessoas", []);
  const devoAPessoas = totalQueDevoAPessoas(dividasPessoas, perfilValido);
  const totalDoCardDividas = totalDebts + devoAPessoas;
  const totalInvestments = investments.reduce((sum: number, i: any) => sum + i.currentValue, 0);
  // Parcelas do mês pela mesma função que a planilha do mês usa (um total só).
  const monthlyInstallments = somaParcelasDoMes(installments as Parcela[]);
  // "Despesas do mês" oficial (fixas + variáveis + parcelas) — é o número que
  // Dashboard, Relatórios, Saúde e a barra de resumo mostram. Fonte única em
  // lib/finance-totals; NÃO recalcular taxa/saldo em componente nenhum.
  // (17/10) + contas avulsas do MEU MÊS (com valor, pagas ou não): marcar
  // paga não pode mais fazer o dinheiro sumir.
  const contasAvulsasDoMes = computeLooseBillsOutflow(dueDays as any[], fixedExpenses);
  const monthlyOutflow = computeMonthlyOutflow(totalVariableExpenses, totalFixedExpenses, monthlyInstallments, contasAvulsasDoMes);

  /* Reserva de emergência DECLARADA pela pessoa (08/08). Enquanto ela não
     registrar, o app segue estimando como antes — ver FinancialHealth. */
  const [reservaEmergencia] = useReservaEmergencia();
  const irParaReserva = () => {
    document.getElementById("reserva-emergencia")?.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  const savingsRate = computeSavingsRate(totalIncome, monthlyOutflow);
  // O alvo da reserva é 6 meses de despesa. Antes vinha de uma meta chamada
  // "emergência" — do módulo Metas, removido em 31/03 — então era sempre o
  // fallback mesmo. Agora é explícito.
  const emergencyFundGoal = monthlyOutflow * 6;

  // Bills paid rate
  const allBills = dueDays.flatMap((d: any) => Array.isArray(d?.bills) ? d.bills : []);
  const billsPaidRate = allBills.length > 0 ? (allBills.filter((b: any) => b?.paid).length / allBills.length) * 100 : 100;

  // Goals progress
  const goalsProgress = goals.length > 0
    ? goals.reduce((sum: number, g: any) => sum + Math.min((g.currentValue / g.targetValue) * 100, 100), 0) / goals.length
    : 0;

  /* KIT PRIMEIRO MÊS (18/10): a aba só existe pra quem comprou o kit (chave
     core-kit-primeiro-mes) — sem cadeado nem anúncio pra quem não comprou. */
  const { kit: kitPrimeiroMes } = useKitPrimeiroMes();
  // 21/10: o plano de 30 dias de OUTRA área (Rotina, Saúde…) mora na /plano-30, não aqui — compra sem área = Dinheiro
  const temKit = !!kitPrimeiroMes && !isPreview && areaDoKit(kitPrimeiroMes) === "dinheiro";
  const irParaDoKit = (d: DestinoDoKit) => {
    setOpenMonth(null);
    setActiveTab(d.aba);
    window.scrollTo({ top: 0 });
    if (d.alvo) window.setTimeout(() => document.querySelector(d.alvo!)?.scrollIntoView({ behavior: "smooth", block: "center" }), 250);
  };

  // 1.0.22 (ocultar abas): a fileira é a AbasOcultaveis de todos os módulos — "Organizar abas" no fim (lib/abas-ocultas)
  const tabs = useMemo(() => [
    { id: "dashboard", label: "DASHBOARD", icon: "📊" },
    ...(temKit ? [{ id: "kit", label: "KIT 30 DIAS", icon: "📒" }] : []),
    { id: "financeiro", label: "MEU FINANCEIRO", icon: "💰", spotlight: "financeiro" },
    { id: "investimentos", label: "INVESTIMENTOS", icon: "📈" },
    { id: "itens", label: "DESEJOS", icon: "❤️" },
    // SEM REPETIÇÃO (28/10): a aba ✈️ VIAGEM era o MESMO componente/chave (`travel-trips-v2`) de Viagens › Budget e
    // tinha 0,4% de uso real — saiu da fileira. Quem chega nela (`?aba=viagem`, aba que estava aberta) vê o atalho.
    { id: "simuladores", label: "SIMULADORES", icon: "🧮" },
    { id: "limites", label: "LIMITES", icon: "🎯" },
    { id: "relatorios", label: "RELATÓRIOS", icon: "📋" },
    { id: "saude", label: "SAÚDE FINANCEIRA", icon: "💚" },
  ], [temKit]);
  const abasDeFinancas = useAbasOcultas("financas", tabs);

  // travado por MONTAR_FINANCAS_NO_MODULO (17/10, ver lá em cima): o módulo não abre o quiz sozinho
  if (MONTAR_FINANCAS_NO_MODULO && montar.estado === "decidindo") return <div className="min-h-screen bg-background" />;
  if (MONTAR_FINANCAS_NO_MODULO && montar.estado === "mostrar") {
    return (
      <MontarFinancas
        origem="modulo"
        onPronto={() => { montar.aoPronto(); setActiveTab("financeiro"); window.scrollTo?.(0, 0); }}
        onPular={montar.aoPular}
        onCeder={montar.aoCeder}
      />
    );
  }

  return (
    <div className="min-h-screen bg-background">
      {FinanceCompletionDialog}
      <SpotlightOverlay
        moduleKey="financas"
        onComplete={onFinanceTutorialComplete}
        steps={[
          
          // COPY DA MISSÃO, não do toque (27/07). A frase antiga dizia o QUE
          // lançar e o anel apontava pro "+", como se a tarefa fosse apertar
          // um botão. É o oposto: escreve, põe o valor, e AÍ salva. Cada passo
          // com formulário agora diz os três tempos, na ordem.
          { selector: '[data-spotlight="add-income"]', label: quizAnchor ? `Você disse que uns ${quizAnchor.month} somem todo mês. Bora achar esse dinheiro: escreva sua renda (salário, freela), o valor ao lado, e toque no + pra salvar.` : 'Bora montar seu painel! Escreva sua renda (salário, freela), o valor ao lado, e toque no + pra salvar.', advanceOnAction: "first_income", checkKey: "finance-incomes", onEnter: () => setActiveTab("financeiro") },
          { selector: '[data-spotlight="add-fixed"]', label: 'Agora um gasto fixo — aluguel, internet, aquela assinatura. Nome, valor, dia do vencimento, e salva no +.', advanceOnAction: "first_fixed_expense", checkKey: "finance-fixed-expenses", onEnter: () => setActiveTab("financeiro") },

          { selector: '[data-spotlight="add-bill"]', label: 'Esse é o MEU MÊS: o que você lança aparece no dia. Toque num dia e adicione uma conta que vence — o CORE te lembra.', advanceOnAction: "first_bill", checkKey: "finance-dueDays", checkValue: (v: any) => Array.isArray(v) && v.some((d: any) => Array.isArray(d?.bills) && d.bills.length > 0), onEnter: () => setActiveTab("financeiro") },
          { selector: '[data-spotlight="tab-investimentos"]', label: 'Guarda ou investe algo? Você acompanha por aqui.', onEnter: () => { setActiveTab("financeiro"); setTimeout(() => document.querySelector('[data-spotlight="tab-investimentos"]')?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" }), 150); } },
          { selector: '[data-spotlight="add-investment"]', label: 'Toque em Adicionar e cadastre seu primeiro aporte — dá pra pular se ainda não tiver.', advanceOnAction: "first_investment", checkKey: "finance-investments", skippable: true, placement: "above", onEnter: () => setActiveTab("investimentos") },
          { selector: '[data-spotlight="tab-itens"]', label: 'Quer comprar algo? Liste seus desejos e veja se cabe no bolso.', onEnter: () => { setActiveTab("investimentos"); setTimeout(() => document.querySelector('[data-spotlight="tab-itens"]')?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" }), 150); } },
          { selector: '[data-spotlight="add-wish"]', label: 'Toque em Adicionar Desejo e preencha o que você quer comprar — o CORE te diz se cabe.', advanceOnAction: "first_wish", checkKey: "finance-wishlist", skippable: true, placement: "above", onEnter: () => setActiveTab("itens") },
          { selector: '[data-spotlight="tab-limites"]', label: 'Toque em LIMITES — defina um teto de gasto por categoria.', onEnter: () => { setActiveTab("itens"); setTimeout(() => document.querySelector('[data-spotlight="tab-limites"]')?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" }), 150); } },
          // BECO SEM SAÍDA (27/07, bug do dono: "no passo 9 crie um limite não
          // tá passando para o 10 mesmo após ter adicionado"). Este passo só
          // sabia avançar pelo auto-avanço por DADO — e esse auto-avanço é
          // desligado no "Rever tutorial" (senão o tour de quem já tem dados
          // voa sozinho). Resultado: no replay o passo era intransponível.
          // Agora ele avança pela AÇÃO first_limit, que vale nos dois modos.
          { selector: '[data-spotlight="add-limit"]', label: 'Escolha uma categoria e defina quanto quer gastar nela no mês (ex: comida, lazer).', advanceOnClick: false, advanceOnAction: "first_limit", checkKey: "finance-category-budgets", checkValue: (v: any) => v && typeof v === "object" && Object.keys(v).length > 0, placement: "below", onEnter: () => setActiveTab("limites") },
          { selector: '[data-spotlight="tab-relatorios"]', label: 'Seus relatórios do mês saem prontos aqui — dá uma olhada.', onEnter: () => { setActiveTab("limites"); setTimeout(() => document.querySelector('[data-spotlight="tab-relatorios"]')?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" }), 150); } },
          { selector: '[data-spotlight="tab-saude"]', label: `E sua saúde financeira vira um índice simples. Pronto — seu painel pra ${quizVictory ?? "cuidar do seu dinheiro"} tá montado! 🎉`, onEnter: () => { setActiveTab("relatorios"); setTimeout(() => document.querySelector('[data-spotlight="tab-saude"]')?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" }), 150); } },
        ]}
      />
      {/* Header */}
      <header className="border-b border-border bg-card sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center gap-3">
          {/* Faxina 16/07: hambúrguer saiu — a seta leva pro hub (o menu de
              conta mora lá, no GreetingHeader). Na demo, pro mesmo lugar do
              botão de baixo dela (P5, 30/09 — antes ia pro /lp → /comecar). */}
          <button
            onClick={voltarDoModulo}
            aria-label={isPreview ? "Voltar" : "Todos os módulos"}
            className="hover:bg-muted rounded-md p-1 transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <IconeDoModulo id="financas" antes={<DollarSign className="w-5 h-5 text-amber-600 shrink-0" />} />
          <h1 className="text-base font-bold tracking-tight shrink-0">FINANÇAS</h1>
          {/* O mês numa linha só (MesDoCabecalho: "Out 2026" no celular, por extenso de 460 px pra cima; some a
              375 px — Finanças tem 3 botões). 17/10, print do dono a 390 px: o ✨ "completamente achatado" e
              "Outubro muito junto de Finanças" — os botões e o mês não encolhem mais (shrink-0) e o "Dicas" virou
              só o ícone, do tamanho do botão do tema. */}
          <div className="flex items-center gap-2 ml-auto pl-3 shrink-0">
            <MesDoCabecalho compacto />
            {/* Pergunte ao CORE — disponível em qualquer aba (a área de toque de 44 px é o ::before invisível) */}
            <button
              onClick={() => setAskOpen(true)}
              aria-label="Pergunte ao CORE"
              className="relative shrink-0 grid place-items-center w-9 h-9 rounded-xl transition-colors before:absolute before:-inset-1 before:content-['']" style={{ background: "hsl(var(--fixo-ia) / 0.1)", color: "hsl(var(--fixo-ia))" }}
            >
              <Sparkles className="w-4 h-4" />
            </button>
            <AcessoConhecerMais moduleId="financas" /><ThemeToggle />
          </div>
        </div>
        {/* Tabs (1.0.22: ocultar/organizar — components/ui/abas-ocultaveis) */}
        <AbasOcultaveis abas={abasDeFinancas} ativa={activeTab} onTrocar={setActiveTab} corrigirAbaDesconhecida={false} className="max-w-7xl mx-auto px-4 pb-2" />
      </header>

      <main className="max-w-7xl mx-auto px-4 py-5 space-y-5">
        {/* 10/10 — CARTÕES DE BOAS-VINDAS (CARTOES_MODULO, lib/tour-home): 1ª visita, fora da missão e do
            holofote; nunca na demo. Desligada, não existe o nó. */}
        {/* 16/10 — INTRO DO MÓDULO (INTRO_MODULO, lib/intro-modulo; ligada no app na 1.0.16): com ela ligada, a 1ª ação
            guiada substitui os cartões, que saem do fluxo (a porta única dos outros módulos é o BoasVindasDoModulo;
            Finanças monta os dois à mão). */}
        {!isPreview && (guardarForcaDaIntro(), introLigada())
          ? <IntroDoModulo moduleId="financas" />
          : !isPreview && (guardarForcasDaUrl(), cartoesLigados())
            ? <CartoesDoModulo config={cartoesFinancas({ irParaFinanceiro: () => setActiveTab("financeiro") })} />
            /* 28/10: Finanças ganha o "Dicas para começar" (lib/dicas-do-modulo) — inclusive no fluxo enxuto/modo 1.0.12 */
            : !isPreview && <ModuleTip moduleId="financas" />}
        {/* Compact summary bar - all tabs except dashboard and financeiro */}
        {activeTab !== "dashboard" && activeTab !== "financeiro" && activeTab !== "kit" && (
          /* 2×2 EM VEZ DE FAIXA ROLÁVEL (29/07, foto do dono: "essa parte que
             fala receitas, despesas, investimentos tá meio estranha").
             Eram 4 colunas com valores de 5 dígitos numa tela de 360px: cabia
             rolando, mas quem olha vê o último número cortado na borda e lê
             como tela quebrada — ninguém adivinha que aquilo rola de lado.
             Em duas linhas de dois, cada número tem largura inteira e nada se
             move. */
          <div className="bg-card rounded-lg border border-border px-3 py-2.5 grid grid-cols-2 gap-x-3 gap-y-2">
            <div className="flex items-baseline justify-between gap-2 min-w-0">
              <span className="text-[10px] text-muted-foreground shrink-0">Receitas</span>
              <span className="text-xs font-bold text-green-500 truncate">R$ {reais(totalIncome)}</span>
            </div>
            <div className="flex items-baseline justify-between gap-2 min-w-0">
              <span className="text-[10px] text-muted-foreground shrink-0">Despesas</span>
              <span className="text-xs font-bold text-red-400 truncate">R$ {reais(monthlyOutflow)}</span>
            </div>
            <div className="flex items-baseline justify-between gap-2 min-w-0">
              <span className="text-[10px] text-muted-foreground shrink-0">Dívidas</span>
              <span className="text-xs font-bold text-orange-400 truncate">R$ {reais(totalDoCardDividas)}</span>
            </div>
            <div className="flex items-baseline justify-between gap-2 min-w-0">
              <span className="text-[10px] text-muted-foreground shrink-0">Invest.</span>
              <span className="text-xs font-bold text-purple-400 truncate">R$ {reais(totalInvestments)}</span>
            </div>
          </div>
        )}

        {/* 1.0.16 — PAINEL LIMPO (conta nova, lib/financas-painel-limpo): os mais usados no topo, na
            ordem do dono, o Desafio da semana à vista e o resto no "Mais gráficos". Os pedaços que
            moram em outras abas (MEU MÊS, TOTAL POR CARTÃO) entram com os MESMOS dados e setters da aba
            MEU FINANCEIRO. O convite dos lembretes conta a fatura do cartão como conta a lembrar (é
            ela que o aviso de véspera traz). Cliente antigo: o bloco de baixo, idêntico ao de antes. */}
        {activeTab === "dashboard" && painelLimpo && (
          <>
            <Suspense fallback={null}><WrappedBanner /></Suspense>
            <PedirLembretes dueDays={dueDaysComFaturas as never} />
            <TrackedCard cardKey="dashboard" tab="dashboard">
              <Dashboard
                totalIncome={totalIncome}
                totalExpenses={monthlyOutflow}
                monthlyInstallments={monthlyInstallments}
                faturaDoMesAnterior={faturaDoMesAnterior}
                receitaPrevista={receitaPrevista}
                gastoPrevisto={gastoPrevisto}
                totalDebts={totalDebts}
                totalInvestments={totalInvestments}
                expenses={variaveisMes.noMes}
                lancados={expenses}
                fixedExpenses={fixedExpenses}
                dueDays={dueDaysComFaturas as any[]}
                savingsRate={savingsRate}
                incomes={incomes}
                onNavigate={(tab) => setActiveTab(tab)}
                perfil={perfilValido}
                limpo
                gastoDeHoje={gastoDeHoje}
                meuMes={
                  <TrackedCard cardKey="month-calendar" tab="dashboard">
                    <MonthCalendar
                      incomes={incomes}
                      expenses={expenses}
                      fixedExpenses={fixedExpenses}
                      dueDays={dueDaysComFaturas as any[]}
                      setDueDays={setDueDaysComFaturas}
                      installments={installments}
                      totalIncome={totalIncome}
                      monthlyOutflow={monthlyOutflow}
                      reserva={{
                        guardado: reservaEmergencia.guardado,
                        meta: metaDaReserva(monthlyOutflow, reservaEmergencia.meses),
                        registrada: reservaEmergencia.registrada,
                      }}
                      onAbrirReserva={() => { setActiveTab("financeiro"); window.setTimeout(irParaReserva, 250); }}
                    />
                  </TrackedCard>
                }
                totalPorCartao={
                  <TotalPorCartao
                    parcelas={installments as Parcela[]}
                    variableExpenses={expenses}
                    variableExpensesAnterior={expensesAnterior}
                    fixos={fixedExpenses}
                    mes={mesAgora}
                  />
                }
                depoisDoTopo={
                  <TrackedCard cardKey="weekly-challenge" tab="dashboard">
                    <WeeklyChallenge expenses={expenses} />
                  </TrackedCard>
                }
                maisGraficos={
                  <>
                    <TrackedCard cardKey="month-comparison" tab="dashboard">
                      <MonthComparison perfil={perfilValido} />
                    </TrackedCard>
                    <TrackedCard cardKey="year-comparison" tab="dashboard">
                      <YearComparison perfil={perfilValido} />
                    </TrackedCard>
                  </>
                }
              />
            </TrackedCard>
          </>
        )}

        {activeTab === "dashboard" && !painelLimpo && (
          <>
            {!demoDoFunil && <Suspense fallback={null}><WrappedBanner /></Suspense>}
            {/* Convite dos lembretes: entra ACIMA do dashboard e só quando já
                existe conta cadastrada — pedir permissão antes de haver o que
                lembrar queima a única chance no Android 13+. */}
            <PedirLembretes dueDays={dueDaysTodos as never} />
            {temKit && <KitHojeNoPainel abrirKit={() => { setActiveTab("kit"); window.scrollTo({ top: 0 }); }} />}
            {/* 1.0.22 (28/10): o DESAFIO DA SEMANA desce pra logo DEPOIS do QUANTO POSSO GASTAR HOJE (`depoisDoTopo`),
                que agora abre o Dashboard — o número da promessa é o 1º card da aba. */}
            <TrackedCard cardKey="dashboard" tab="dashboard">
              <Dashboard
                totalIncome={totalIncome}
                totalExpenses={monthlyOutflow}
                monthlyInstallments={monthlyInstallments}
                faturaDoMesAnterior={faturaDoMesAnterior}
                receitaPrevista={receitaPrevista}
                gastoPrevisto={gastoPrevisto}
                totalDebts={totalDebts}
                totalInvestments={totalInvestments}
                expenses={variaveisMes.noMes}
                lancados={expenses}
                fixedExpenses={fixedExpenses}
                dueDays={dueDaysComFaturas as any[]}
                savingsRate={savingsRate}
                incomes={incomes}
                onNavigate={(tab) => setActiveTab(tab)}
                perfil={perfilValido}
                gastoDeHoje={gastoDeHoje}
                depoisDoTopo={!demoDoFunil ? (
                  <TrackedCard cardKey="weekly-challenge" tab="dashboard">
                    <WeeklyChallenge expenses={expenses} />
                  </TrackedCard>
                ) : undefined}
            />
            </TrackedCard>
            <TrackedCard cardKey="month-comparison" tab="dashboard">
              <MonthComparison perfil={perfilValido} />
            </TrackedCard>
            {/* Comparação ANUAL logo abaixo da mensal (09/09, decisão do dono:
                card separado, não só a linha "vs ano anterior" do Balanço). */}
            <TrackedCard cardKey="year-comparison" tab="dashboard">
              <YearComparison perfil={perfilValido} />
            </TrackedCard>
          </>
        )}

        {activeTab === "financeiro" && (
          <>
            {openMonth ? (
              <MonthlySheet month={openMonth.month} year={openMonth.year} onClose={() => setOpenMonth(null)} />
            ) : (
              <>
                {/* 29/10 (dono): sem o QUANTO POSSO GASTAR HOJE compacto aqui — ele fica só no Dashboard, logo abaixo dos 4 números */}
                {getUserData<string>("spotlight-done-financas", "") !== "true" && (
                  <>
                    <QuizWelcome />
                    <ImportStarterHint
                      action={
                        <ImportExtrato
                          expenses={expenses}
                          incomes={incomes}
                          setExpenses={setExpenses}
                          setIncomes={setIncomes}
                        />
                      }
                    />
                  </>
                )}
                {/* Virada de mês NÃO existe na demo (06/08, relato do dono): o
                    visitante do funil abria MEU FINANCEIRO e levava "Julho
                    acabou — preparar agosto" com tudo zerado. Recap é ritual
                    de quem TEM mês anterior; a demo é vitrine. */}
                {/* Antes de tudo porque muda o significado de todo número
                    abaixo. Some inteiro pra quem não tem empresa — vira um
                    link de uma linha (ver o componente). */}
                {/* 15/09: a demo tem um perfil de empresa semeado — mostra o
                    seletor pra quem visita ver que existe PF × PJ. */}
                {(!isPreview || perfis.length > 0) && (
                  <SeletorDePerfil
                    perfis={perfis}
                    setPerfis={setPerfis}
                    onRemover={removerPerfil}
                    ativo={perfilValido}
                    setAtivo={setPerfilAtivo}
                  />
                )}
                {!isPreview && (
                  <TrackedCard cardKey="month-turnover" tab="financeiro">
                    <MonthTurnover onOpenMonth={abrirMes} aplicarNoMesCorrente={aplicarNoMesCorrente} />
                  </TrackedCard>
                )}
                <TrackedCard cardKey="summary" tab="financeiro">
                  <FinancialSummary
                    totalIncome={totalIncome}
                    totalExpenses={monthlyOutflow}
                    totalDebts={totalDoCardDividas}
                    totalInvestments={totalInvestments}
                    /* 01/11: a linha "Parcelas · Pessoas" embaixo do total ficou DESLIGADA (dono: alongava o card).
                       Pra ligar: partesDasDividas={{ parcelas: totalDebts, pessoas: devoAPessoas }} */
                  />
                </TrackedCard>
                <div className="grid lg:grid-cols-[1fr_280px] gap-4 min-w-0">
                  <div className="min-w-0">
                    <TrackedCard cardKey="incomes" tab="financeiro">
                      {/* id: alvo do "Anotar minha renda" do QUANTO POSSO GASTAR HOJE compacto (1.0.22) */}
                      <div id="fin-receitas" className="scroll-mt-20">
                      <IncomeTable incomes={incomes} setIncomes={setIncomes} guardarEmOutroMes={guardarReceitaFutura} prefillExample={getUserData<string>("spotlight-done-financas", "") !== "true" && incomes.length === 0} />
                      </div>
                    </TrackedCard>
                  </div>
                  <TrackedCard cardKey="calculator" tab="financeiro">
                    <Calculator />
                  </TrackedCard>
                </div>
                <div className="min-w-0">
                  <TrackedCard cardKey="fixed-expenses" tab="financeiro">
                    {/* 08/10: ✓ de paga direto na lista (a conta fx-<id> do MEU MÊS; sem Dia, o carimbo pagoEm do mês) */}
                    <FixedExpensesTable expenses={fixedExpenses} setExpenses={setFixedExpensesComFatura} dueDays={dueDays as any[]} setDueDays={setDueDays as (d: any[]) => void} mes={mesAgora} />
                  </TrackedCard>
                </div>
                <div className="grid lg:grid-cols-[1fr_280px] gap-4 min-w-0">
                  <div className="min-w-0">
                    <TrackedCard cardKey="expenses" tab="financeiro">
                      <ExpenseTable expenses={expenses} setExpenses={setExpenses} onPrimeiroGasto={aoPrimeiroGasto} guardarEmOutroMes={guardarGastoFuturo} mes={mesAgora} />
                    </TrackedCard>
                  </div>
                  <TrackedCard cardKey="notes" tab="financeiro">
                    <Notes notes={notes} setNotes={setNotes} />
                  </TrackedCard>
                </div>
                {/* MEU MÊS absorve os cards de "Contas a Vencer": mesma chave
                    finance-dueDays, mas integrada com despesas/rendas datadas
                    (feedback escrito da assinante de 11/07). */}
                <TrackedCard cardKey="month-calendar" tab="financeiro">
                  <MonthCalendar
                    incomes={incomes}
                    expenses={expenses}
                    fixedExpenses={fixedExpenses}
                    dueDays={dueDaysComFaturas as any[]}
                    setDueDays={setDueDaysComFaturas}
                    installments={installments}
                    totalIncome={totalIncome}
                    monthlyOutflow={monthlyOutflow}
                    reserva={{
                      guardado: reservaEmergencia.guardado,
                      meta: metaDaReserva(monthlyOutflow, reservaEmergencia.meses),
                      registrada: reservaEmergencia.registrada,
                    }}
                    onAbrirReserva={irParaReserva}
                  />
                </TrackedCard>
                {/* RESERVA logo abaixo do MEU MÊS (08/08). A pergunta que
                    chegou foi "onde eu registro minha reserva?" — antes ela
                    não existia como lugar, só como um número derivado na 9ª
                    aba. Fica colada no cartão do mês porque é ali que a pessoa
                    olha quando pensa em dinheiro do mês; o chip do MEU MÊS
                    rola até aqui. */}
                <TrackedCard cardKey="emergency-fund" tab="financeiro">
                  <div id="reserva-emergencia" className="scroll-mt-20">
                    <EmergencyFund despesaMensal={monthlyOutflow} />
                  </div>
                </TrackedCard>
                <TrackedCard cardKey="installments" tab="financeiro">
                  {/* id: alvo do dia 22 do Kit Primeiro Mês ("veja as parcelas do mês que vem") */}
                  <div id="parcelamentos" className="scroll-mt-20">
                    <InstallmentTracker
                      installments={installments}
                      setInstallments={setInstallments}
                      variableExpenses={expenses}
                      variableExpensesAnterior={expensesAnterior}
                      fixos={fixedExpenses}
                      mes={mesAgora}
                    />
                  </div>
                </TrackedCard>
                {/* Logo abaixo do parcelamento porque é a dúvida que nasce ali
                    ("e a dívida que não é do cartão?"), e longe o bastante do
                    topo pra deixar claro que não conversa com os totais. */}
                <TrackedCard cardKey="dividas-pessoas" tab="financeiro">
                  <DividasEntrePessoas
                    perfil={perfilValido}
                    perfis={perfis}
                    // juros de quem me deve viram receita do mês (22/09)
                    onReceita={(r) => setIncomes([...incomes, { id: `juros-${Date.now()}`, description: r.descricao, value: r.valor, date: r.data }])}
                  />
                </TrackedCard>
                <div className="grid lg:grid-cols-[1fr_200px] gap-4">
                  <TrackedCard cardKey="annual-budget" tab="financeiro">
                    <AnnualBudget perfil={perfilValido} />
                  </TrackedCard>
                  <TrackedCard cardKey="monthly-budget" tab="financeiro">
                    <MonthlyBudget budgets={monthlyBudgets} setBudgets={setMonthlyBudgets} onOpenMonth={abrirMes} />
                  </TrackedCard>
                </div>
              </>
            )}
          </>
        )}

        {activeTab === "kit" && temKit && (
          <KitPrimeiroMes irPara={irParaDoKit} parcelamentos={installments} />
        )}

        {activeTab === "investimentos" && (
          <TrackedCard cardKey="investments" tab="investimentos">
            <InvestmentsTracker investments={investments} setInvestments={setInvestments} />
          </TrackedCard>
        )}

        {activeTab === "itens" && (
          <TrackedCard cardKey="wishlist" tab="itens">
            <WishlistItems 
              items={wishlistItems} 
              setItems={setWishlistItems} 
              monthlyBudget={totalIncome}
              totalExpenses={totalExpenses}
              /* (v1029) a lista de desejos é PREVISÃO do fim do mês: os previstos entram separados, uma vez (lib/finance-previsto) */
              receitaPrevista={receitaPrevista}
              gastoPrevisto={gastoPrevisto}
              totalDebts={totalDebts}
              monthlyInstallments={monthlyInstallments}
              fixedExpenses={fixedExpenses}
              dueDays={dueDays}
              faturaDoMesAnterior={faturaDoMesAnterior}
            />
          </TrackedCard>
        )}

        {activeTab === "viagem" && (
          <AtalhoParaOutroModulo
            emoji="✈️"
            titulo="O orçamento de viagem mora em Viagens"
            texto="É o mesmo orçamento de antes, com as mesmas viagens e gastos — só ficou num lugar só: Viagens › Budget."
            rotulo="Abrir em Viagens"
            para="/viagens?aba=budget"
          />
        )}

        {activeTab === "simuladores" && (
          <TrackedCard cardKey="simulators" tab="simuladores">
            <Simulators />
          </TrackedCard>
        )}


        {activeTab === "limites" && (
          <TrackedCard cardKey="category-budgets" tab="limites">
            {/* 09/09: o perfil vai junto — os gastos já chegam filtrados, e o
                teto tem que ser do MESMO perfil (ver CategoryBudgets). */}
            {/* (07/11, bug "dois-numeros") os gastos que CONTAM no mês pela regra da fatura, como o total — com
                `expenses` cru a compra de 26/11 (fatura de dezembro) entrava no limite de novembro e a de 28/10
                (fatura de novembro) não. */}
            <CategoryBudgets expenses={[...variaveisMes.noMes, ...fixedExpenses]} perfil={perfilValido} perfis={perfis} />
          </TrackedCard>
        )}

        {activeTab === "relatorios" && (
          <TrackedCard cardKey="reports" tab="relatorios">
            {/* (07/11, bug "relatorio-fatura") `expenses` cru só pro ImportExtrato; os números saem de
                `despesasDoMes` (regra da fatura) + as contas avulsas — o mesmo que o `monthlyOutflow` soma. */}
            <Reports
              incomes={incomes}
              expenses={expenses}
              despesasDoMes={variaveisMes.noMes}
              contasAvulsas={listarContasAvulsasDoMes(dueDays as any[], fixedExpenses)}
              totalIncome={totalIncome}
              totalExpenses={monthlyOutflow}
              totalDebts={totalDebts}
              totalInvestments={totalInvestments}
              setIncomes={setIncomes}
              setExpenses={setExpenses}
            />
          </TrackedCard>
        )}

        {activeTab === "saude" && (
          <TrackedCard cardKey="financial-health" tab="saude">
            <FinancialHealth
              totalIncome={totalIncome}
              totalExpenses={totalVariableExpenses}
              totalFixedExpenses={totalFixedExpenses}
              monthlyInstallments={monthlyInstallments}
              looseBills={contasAvulsasDoMes}
              totalDebts={totalDebts}
              totalInvestments={totalInvestments}
              emergencyFundGoal={emergencyFundGoal}
              dueDays={dueDays}
              installments={installments}
              wishlistItems={wishlistItems}
              trips={trips}
              investments={investments}
              reservaDeclarada={reservaEmergencia}
            />
          </TrackedCard>
        )}
      </main>

      <AskCore
        open={askOpen}
        onOpenChange={setAskOpen}
        ctx={{
          totalIncome,
          monthlyOutflow,
          savingsRate,
          monthlyInstallments,
          faturaDoMesAnterior,
          receitaPrevista,
          gastoPrevisto,
          totalInvestments,
          totalDebts,
          // (07/11) a lista que CONTA no mês, a mesma dos LIMITES: "Como estão meus limites?" e "Onde tô
          // vacilando?" somam as categorias por ela — sem isso o mesmo limite tinha dois números.
          expenses: variaveisMes.noMes,
          fixedExpenses,
          dueDays,
          goals,
          investments,
        }}
      />
      {(convite || conviteMontado) && <Suspense fallback={null}><ConviteAvaliacao gasto={convite} pagante={isSubscribed} onFechar={() => setConvite(null)} /></Suspense>}
    </div>
  );
};

/*
 * A TELA RELÊ OS BALDES DEPOIS DA VIRADA DO MÊS (26/09, auditoria da virada).
 *
 * Este componente guarda os baldes de Finanças em `usePersistedState`, que
 * hidrata uma vez e não relê a chave. Quando Finanças é a primeira tela do
 * dia 1º (o aviso "seu limite de hoje" das 8h abre direto aqui), ele monta
 * com o cache de setembro antes de a virada rodar; sem remontar, mostrava
 * setembro somado em outubro e o primeiro toque gravava os ✓ de setembro
 * por cima do mês novo. A virada publica uma versão quando grava dado
 * (use-virada-do-mes, `useVersaoDaVirada`) e ela é a `key` daqui: o conteúdo
 * renasce lendo o store já virado, na mesma aba em que a pessoa estava.
 */
const Index = () => {
  const versao = useVersaoDaVirada();
  const versaoDaMontagem = useRef(versao);
  const ultimaAba = useRef<string | null>(null);
  const aoTrocarAba = useRef((aba: string) => { ultimaAba.current = aba; }).current;
  return (
    <IndexConteudo
      key={versao}
      abaInicial={versao !== versaoDaMontagem.current ? ultimaAba.current : null}
      aoTrocarAba={aoTrocarAba}
    />
  );
};

export default Index;
