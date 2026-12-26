import { useMemo, useEffect, useRef, useState } from "react";
import { useUserData } from "@/hooks/use-user-data";
import { CHAVE_NOME_DA_HOME, nomeDaHome, nomeParaMigrar } from "@/lib/nome-da-pessoa";
import { semanaAtualId } from "@/lib/utils";
import { doPerfil, doPerfilDueDays, PERFIL_PESSOAL } from "@/lib/finance-perfil";
import { somaParcelasDoMes, type Parcela } from "@/lib/finance-parcelas";
import { computeLooseBillsOutflow, computeMonthlyBalance, computeMonthlyOutflow } from "@/lib/finance-totals";
import { variaveisDoMesLidas } from "@/lib/finance-fatura";
import { queJaContam } from "@/lib/finance-previsto";
import { mesCorrenteId } from "@/lib/virada-contas";
import { CHAVE_KCAL, CHAVE_META_KCAL_ANTIGA, CHAVE_META_KCAL_MODO, META_KCAL_PADRAO, consumoDoDia, nomeDoDiaDieta } from "@/lib/dieta-consumo";
import { CHAVE_MACROS, type MacrosPlano } from "@/lib/dieta-macros";
import {
  CHAVE_PENDENCIAS_PREFS, normalizarPrefs, pesoCobradoHoje, scoreDosBlocos, tiposCobradosHoje, tiposDosModulosOcultos,
  type BlocoDoScore, type PendenciasPrefs, type TipoPendencia,
} from "@/lib/home-pendencias";
import { moduloOcultaPendenciasLigado } from "@/lib/tour-home";
import { CHAVE_ORIGEM_CONTA, contaEhNova, criadoEmDaContaHomeNova, homeNovaLigada, lerMarcadorOrigem } from "@/lib/home-nova";
import { modulosDaMissaoQueContam, pendenciasDeNovato, tiposAdotados, tiposDoNovato } from "@/lib/pendencias-novato";
import { dosesEmVigor } from "@/lib/remedios";
import { EVENTO_MISSAO_DOSES, lerMissao } from "@/lib/missao-doses";
import { TIPOS_DO_SCORE_SITE_NOVO, scoreDaContaNovaNoSite, webHomeNovaLigada } from "@/lib/web-home-nova";

/**
 * Os seis registros diários de 5 pontos do Score do Dia (humor, gasto, peso,
 * sono, gratidão, ideia), "feito hoje" ou não. Existem pra que "Pendências de
 * hoje" cobre EXATAMENTE o que o score cobra — cliente pagante (10/09) zerou
 * a lista e o score ficou em 95 sem dizer o que faltava. É a mesma variável
 * que soma os pontos, não um recálculo.
 */
export interface RegistrosHoje {
  humor: boolean;
  gasto: boolean;
  peso: boolean;
  sono: boolean;
  gratidao: boolean;
  ideia: boolean;
}

export interface LifeHubData {
  dayScore: number;
  streak: number;
  monthBalance: number;
  nextBillName: string | null;
  /** dias até a conta mais próxima vencer (0 = hoje); null sem conta em aberto */
  nextBillDaysUntil: number | null;
  nextBillDate: string | null;
  todayWorkoutGroup: string | null;
  workoutDone: boolean;
  workoutTime: string | null;
  /** "descanso" = hoje não é dia ativo; "vazio" = nenhum dia da semana tem
   *  exercício ou grupo (aí sim "Configurar treino da semana" faz sentido);
   *  "treino" = tem treino hoje. */
  workoutStatus?: "treino" | "descanso" | "vazio";
  caloriesConsumed: number;
  caloriesGoal: number;
  mealsLogged: number;
  mealsTotal: number;
  waterGlasses: number;
  waterGoal: number;
  sleepHours: number | null;
  supplementsTaken: number;
  supplementsTotal: number;
  currentBook: string | null;
  readingProgress: number;
  /** mexeu na página de algum livro hoje (lib-read-log) */
  leuHoje?: boolean;
  booksReadThisYear: number;
  tasksCompleted: number;
  tasksTotal: number;
  habits: { name: string; done: boolean }[];
  userName: string;
  /** Opcional só porque fixtures montam LifeHubData na mão (score-do-dia.test);
   *  o hook preenche SEMPRE. Sem isso a timeline não cria as linhas novas. */
  registrosHoje?: RegistrosHoje;
  /** 10/10 — Pendências personalizáveis (lib/home-pendencias): as prefs da
   *  pessoa e os TIPOS que a lista e o score cobram hoje (os não ocultos; peso
   *  só quando a frequência manda). Ausente (fixtures antigas) = cobra tudo. */
  pendenciasPrefs?: PendenciasPrefs;
  pendenciasCobradas?: TipoPendencia[];
  /** 10/10 — os tipos que um MÓDULO OCULTO na Home levou junto (só com MODULO_OCULTA_PENDENCIAS ligada). */
  pendenciasPorModulo?: TipoPendencia[];
  /** 1.0.19 (novato polido, dono 26/10: "o score só contar o que tá lá") — SÓ na conta nova nos primeiros 7 dias com a
   *  Home nova ligada (lib/pendencias-novato): os tipos que a lista MOSTRA (adotados + missão + ligados − ocultos). Aí
   *  `pendenciasCobradas` e o `dayScore` já vêm restritos a eles; ausente = a conta de sempre. */
  pendenciasNovato?: TipoPendencia[];
  /** 1.0.19: com `pendenciasNovato`, o que seria cobrado SEM a regra do novato — os 3 resumos da página 1 (metricasDoDia)
   *  continuam os de sempre (Hábitos · Água · Refeições), como no desenho aprovado. */
  pendenciasCobradasSemNovato?: TipoPendencia[];
}

const NADA_REGISTRADO: RegistrosHoje = { humor: false, gasto: false, peso: false, sono: false, gratidao: false, ideia: false };

// Use LOCAL date (not UTC) — toISOString() shifts to UTC and breaks streak
// counting in the evening for users in negative timezones (e.g. BR UTC-3 after 21h).
const localDateStr = (d: Date = new Date()) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const todayStr = () => localDateStr();

const weekDayMap: Record<number, string> = {
  0: "DOMINGO", 1: "SEGUNDA", 2: "TERÇA", 3: "QUARTA",
  4: "QUINTA", 5: "SEXTA", 6: "SÁBADO"
};

export function useLifeHubData(): LifeHubData {
  const { get, set, loaded } = useUserData();
  const streakHandled = useRef(false);
  // 1.0.19 (novato polido): a missão em doses mora no aparelho — a troca do módulo do dia 2 relê a régua do novato
  const [versaoDaMissao, setVersaoDaMissao] = useState(0);
  useEffect(() => {
    const reler = () => setVersaoDaMissao((v) => v + 1);
    window.addEventListener(EVENTO_MISSAO_DOSES, reler);
    return () => window.removeEventListener(EVENTO_MISSAO_DOSES, reler);
  }, []);

  /* 1.0.17: o cadastro do iPhone gravava o nome só em "user-name" e a saudação caía no começo do e-mail.
   * Com a conta carregada, copia UMA vez o nome antigo pra chave da Home (lib/nome-da-pessoa). Escrita de
   * sistema: não conta como registro do dia. */
  useEffect(() => {
    if (!loaded) return;
    const n = nomeParaMigrar(get);
    if (n) set(CHAVE_NOME_DA_HOME, n, { system: true });
  }, [loaded, get, set]);

  // Handle streak as a side-effect — wait for Supabase to fully load (not just
  // local cache hydration) so we don't overwrite a fresher server value.
  useEffect(() => {
    if (!loaded || streakHandled.current) return;
    // Defer one tick so the Supabase background refresh in useUserData has a
    // chance to merge in before we read/write streak data.
    const t = setTimeout(() => {
      if (streakHandled.current) return;
      streakHandled.current = true;

      const tStr = todayStr();
      const streakData = get<any>("core-hub-streak", { count: 0, lastDate: "" });
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const yesterdayStr = localDateStr(yesterday);

      if (streakData.lastDate === tStr) {
        // already counted today
      } else if (streakData.lastDate === yesterdayStr) {
        set("core-hub-streak", { count: (streakData.count || 0) + 1, lastDate: tStr });
      } else {
        set("core-hub-streak", { count: 1, lastDate: tStr });
      }
    }, 800);
    return () => clearTimeout(t);
  }, [loaded, get, set]);

  return useMemo(() => {
    // Return safe defaults until Supabase data is loaded
    if (!loaded) {
      return {
        dayScore: 0, streak: 0, monthBalance: 0,
        nextBillName: null, nextBillDate: null, nextBillDaysUntil: null,
        todayWorkoutGroup: null, workoutDone: false, workoutTime: null, workoutStatus: "vazio",
        caloriesConsumed: 0, caloriesGoal: 2000, mealsLogged: 0, mealsTotal: 4,
        waterGlasses: 0, waterGoal: 8, sleepHours: null,
        supplementsTaken: 0, supplementsTotal: 0,
        currentBook: null, readingProgress: 0, leuHoje: false, booksReadThisYear: 0,
        tasksCompleted: 0, tasksTotal: 0, habits: [], userName: "",
        registrosHoje: NADA_REGISTRADO,
      };
    }

    const tStr = todayStr();

    // Finance — read from the same keys used by the Finanças module
    // 03/09: a Home soma só o perfil ativo (PF/PJ) — reclamação de cliente
    const perfil = get<string>("finance-perfil-ativo", PERFIL_PESSOAL) || PERFIL_PESSOAL;
    const incomes = doPerfil(get<any[]>("finance-incomes", []), perfil);
    const variableExpenses = doPerfil(get<any[]>("finance-expenses", []), perfil);
    const fixedExpenses = doPerfil(get<any[]>("finance-fixed-expenses", []), perfil);
    // (v1029) receita com data depois de hoje neste mês só soma no dia (lib/finance-previsto) — o saldo da Home = o do módulo
    const totalIncome = queJaContam(incomes).reduce((s: number, i: any) => s + (Number(i.value) || Number(i.amount) || 0), 0);
    /* (07/11, bug "dois-numeros") as variáveis do mês pela REGRA DA FATURA, como o módulo (lib/finance-fatura): compra
       no crédito depois do fechamento é da fatura do mês que vem; a do mês passado depois do fechamento de lá conta
       aqui. A Home somava o balde cru e dava outro saldo. `variableExpenses` (cru) segue só pro "gasto de hoje". */
    const totalVariableExpense = variaveisDoMesLidas(mesCorrenteId(), (k) => get<unknown>(k, undefined), perfil).total;
    const totalFixedExpense = fixedExpenses.reduce((s: number, e: any) => s + (Number(e.value) || Number(e.amount) || 0), 0);
    /* SALDO DA HOME = SALDO DO FINANÇAS (29/09, varredura). A Home fazia a conta
       própria (receitas − variáveis − fixos) e esquecia as PARCELAS do mês: com
       um celular em 12× de R$ 150, o card "Finanças" da Home dizia R$ 3.677,60 e o
       módulo R$ 3.527,60. Regra da casa (lib/finance-totals): despesas do mês =
       fixas + variáveis + parcelas do mês — nenhuma tela com fórmula própria. */
    const parcelasBrutas = get<unknown>("finance-installments", []);
    const parcelasDoMes = somaParcelasDoMes(doPerfil(Array.isArray(parcelasBrutas) ? parcelasBrutas : [], perfil) as Parcela[]);
    const dueDays = doPerfilDueDays(get<any[]>("finance-dueDays", []), perfil);
    // (17/10) + contas avulsas do MEU MÊS, como no módulo
    const monthBalance = computeMonthlyBalance(totalIncome, computeMonthlyOutflow(totalVariableExpense, totalFixedExpense, parcelasDoMes, computeLooseBillsOutflow(dueDays, fixedExpenses)));
    /* MÊS DE VERDADE, NÃO DE 30 DIAS (26/09, auditoria da virada). A conta
       seguinte era `30 - hoje + dia`: em 31/10 a conta do dia 1º "vencia
       hoje", em 28/02 "vencia em 3 dias" (é amanhã), e a do dia 31 num mês
       de 30 dias nunca chegava. Agora o dia é limitado ao fim de cada mês
       (como o calendário MEU MÊS mostra) e a conta de dias usa o tamanho
       real do mês. Conta do mês que já passou do dia continua contando pela
       ocorrência do mês seguinte, como antes. */
    const agoraHub = new Date();
    const today = agoraHub.getDate();
    const diasNoMes = new Date(agoraHub.getFullYear(), agoraHub.getMonth() + 1, 0).getDate();
    const diasNoProximo = new Date(agoraHub.getFullYear(), agoraHub.getMonth() + 2, 0).getDate();
    let nextBill: any = null;
    dueDays.forEach((d: any) => {
      const unpaid = (d.bills || []).filter((b: any) => !b.paid);
      unpaid.forEach((b: any) => {
        const diaNoMes = Math.min(Number(d.day), diasNoMes);
        const daysUntil = diaNoMes >= today
          ? diaNoMes - today
          : diasNoMes - today + Math.min(Number(d.day), diasNoProximo);
        if (!nextBill || daysUntil < nextBill._daysUntil) {
          nextBill = { ...b, _daysUntil: daysUntil, _day: d.day };
        }
      });
    });

    // Workout — read from actual keys used by Treino page
    const workoutPlan = get<any>("saude-workouts-v2", {});
    const activeDays = get<string[]>("treino-active-days", []);
    const todayDayName = weekDayMap[new Date().getDay()];
    const todayPlan = workoutPlan[todayDayName];

    /* "Configurei tudo nos treinos mas não saiu o 'Configurar treino da
     * semana' das pendências" (cliente pagante, 11/09). Dois descompassos com
     * o próprio módulo Treino (Treino.tsx, getDayStatus): lá um dia está
     * configurado quando tem EXERCÍCIO, e dia fora de `treino-active-days`
     * é "Descanso". Aqui, "configurado" exigia GRUPO MUSCULAR — quem monta
     * os exercícios sem marcar o grupo (caminho normal do formulário) ficava
     * pendente pra sempre; e dia de descanso caía no mesmo "Configurar", como
     * se o plano não existisse. Agora: grupo se tiver, senão "Treino de hoje"
     * com a contagem de exercícios; descanso é descanso; e "Configurar" só
     * quando NENHUM dia da semana tem exercício ou grupo. */
    const diaTemTreino = (d: any): boolean =>
      !!d && ((Array.isArray(d.muscles) && d.muscles.length > 0)
        || (Array.isArray(d.exercises) && d.exercises.length > 0)
        || (typeof d.muscle === "string" && d.muscle !== "" && d.muscle !== "Descanso"));
    const semanaVazia = !Object.values(workoutPlan || {}).some(diaTemTreino);
    const hojeAtivo = activeDays.includes(todayDayName);

    let todayGroup: string | null = null;
    if (hojeAtivo && diaTemTreino(todayPlan)) {
      if (todayPlan.muscles && todayPlan.muscles.length > 0) {
        todayGroup = todayPlan.muscles.join(" + ");
      } else if (todayPlan.muscle && todayPlan.muscle !== "Descanso") {
        todayGroup = todayPlan.muscle;
      } else {
        const n = todayPlan.exercises.length;
        todayGroup = `${n} exercício${n > 1 ? "s" : ""}`;
      }
    }
    const workoutStatus: "treino" | "descanso" | "vazio" =
      todayGroup ? "treino" : semanaVazia ? "vazio" : "descanso";

    const workoutLog = get<string[]>("saude-workout-log", []);
    const workoutDone = workoutLog.includes(tStr);

    // Diet
    const dietMeals = get<any[]>("core-dieta-meals", []);
    const todayLog = get<any>("core-dieta-log", {});
    const todayMeals = todayLog[tStr] || {};
    // 4 é o fallback de quem NÃO montou plano nenhum na Dieta. Quem montou
    // um plano de 3 refeições é cobrado por 3 (ver o bloco do score, 10/09).
    const mealsTotal = dietMeals.length || 4;
    // FIX 16/07: o diário REAL da Dieta (dieta-diary-v2) também conta —
    // core-dieta-log só recebia a ação rápida do hub
    const dietaDiary = get<any>("dieta-diary-v2", {});
    const diaryMealsHoje = dietaDiary[tStr]?.meals && typeof dietaDiary[tStr].meals === "object"
      ? Object.values(dietaDiary[tStr].meals).filter((m: any) => m?.followed).length
      : 0;
    const mealsLogged = Math.max(Object.keys(todayMeals).length, diaryMealsHoje);
    /* 09/10 (chamado iPhone: "widget de calorias fica em 0/2000 apesar de inserir
     * as refeições"): as kcal somam o log DO DIA + as refeições do diário da Dieta
     * marcadas como seguidas que ainda não estão no log (as kcal vêm do cardápio,
     * `saude-meals-kcal`), sem contar duas vezes; e a meta é o total planejado no
     * cardápio do dia, não um 2000 cravado. Mesma conta nos widgets (lib/dieta-consumo). */
    const diaDieta = nomeDoDiaDieta(agoraHub);
    const consumoHoje = consumoDoDia({
      log: todayMeals,
      diario: dietaDiary[tStr],
      kcalPlano: get<Record<string, Record<string, unknown>>>(CHAVE_KCAL, {})[diaDieta],
      macrosPlano: get<MacrosPlano>(CHAVE_MACROS, {})[diaDieta],
      metaAntiga: get<number>(CHAVE_META_KCAL_ANTIGA, META_KCAL_PADRAO),
      modoMeta: get<string>(CHAVE_META_KCAL_MODO, "auto"),
    });
    const caloriesConsumed = consumoHoje.kcal;
    const caloriesGoal = consumoHoje.meta;

    // Health — FIX 16/07 (pendência de água eterna): os MÓDULOS gravam em
    // water-log/sleep-log; as chaves core-saude-* só recebiam as ações
    // rápidas do hub. Lê as duas famílias e fica com o melhor valor do dia.
    const waterLog = get<any>("core-saude-water", {});
    const waterLogModulo = get<any>("water-log", {});
    const waterGlasses = Math.max(Number(waterLog[tStr]) || 0, Number(waterLogModulo[tStr]) || 0);
    const waterGoal = get<number>("core-saude-water-goal", 8);
    const sleepLog = get<any>("core-saude-sleep", {});
    const sleepLogModulo = get<any>("sleep-log", {});
    const sleepHours = sleepLog[tStr] || sleepLogModulo[tStr] || null;
    // 07/11: remédio de 8 em 8 são 3 linhas (3 doses do dia); tratamento com "até quando" já passado não conta
    const supplementsBrutos = get<any[]>("core-saude-supplements", []);
    const supplements = dosesEmVigor((Array.isArray(supplementsBrutos) ? supplementsBrutos : []).filter((s) => s && typeof s === "object"));
    const supplementLog = get<any>("core-saude-supplement-log", {});
    const todaySups = supplementLog[tStr] || [];
    // nunca mais que as doses do dia (11/11: com o horário mudado, a de antes e a nova podem cair no mesmo dia)
    const supplementsTaken = Array.isArray(todaySups) ? Math.min(todaySups.length, supplements.length) : 0;

    // Library
    const books = get<any[]>("lib-books", []);
    const currentBook = books.find((b: any) => b.status === "lendo");
    /* "A porcentagem não anda" (cliente, 11/09): a Home lia `progress`, um
     * campo que a Biblioteca NUNCA grava — lá o progresso é currentPage/pages
     * (Biblioteca.tsx, barra do "Lendo agora"). Só a demo tinha `progress`
     * semeado, por isso parecia certo. Agora: páginas quando existem, senão o
     * `progress` (que o widget antigo da Home gravava), senão 0.
     * "Não marca como lido": a linha "Continuar «livro»" nunca ficava feita
     * porque não existia registro diário de leitura. `lib-read-log` guarda os
     * dias em que a pessoa mexeu na página (Biblioteca ou widget). */
    const readingProgress = currentBook
      ? (Number(currentBook.pages) > 0
          ? Math.min(100, Math.round((Number(currentBook.currentPage) || 0) / Number(currentBook.pages) * 100))
          : Math.min(100, Math.max(0, Number(currentBook.progress) || 0)))
      : 0;
    const readLog = get<string[]>("lib-read-log", []);
    const leuHoje = Array.isArray(readLog) && readLog.includes(tStr);
    const booksRead = books.filter((b: any) => b.status === "lido").length;

    // Tasks / Habits — FIX 16/07 ("adicionar hábito" eterno no hub): a fonte
    // real é rotina-habits + rotina-habits-checked (Record<DIA, boolean[]>
    // em MAIÚSCULO, paralelo à lista — convenção da Rotina). As chaves
    // core-rotina-* nunca foram escritas por módulo nenhum.
    const habitsLegado = get<any[]>("core-rotina-habits", []);
    const habits = get<any[]>("rotina-habits", habitsLegado);
    const DIAS_ROTINA = ["SEGUNDA", "TERÇA", "QUARTA", "QUINTA", "SEXTA", "SÁBADO", "DOMINGO"];
    const agora = new Date();
    const diaHoje = DIAS_ROTINA[agora.getDay() === 0 ? 6 : agora.getDay() - 1];
    // A grade é indexada por DIA DA SEMANA e nunca zerava: o check de terça
    // PASSADA contava como de hoje ("80% dos hábitos feitos" fantasma —
    // 22/07). Só confia na grade se ela for DESTA semana (carimbo).
    const habitsChecked = get<Record<string, boolean[]>>("rotina-habits-checked", {});
    const semanaDosChecks = get<string>("rotina-habits-week", "");
    const gradeDaSemana = semanaDosChecks === semanaAtualId();
    const checksHoje = gradeDaSemana && Array.isArray(habitsChecked[diaHoje]) ? habitsChecked[diaHoje] : [];
    const habitLog = get<any>("core-rotina-habit-log", {});
    const todayHabits = habitLog[tStr] || {};
    const mappedHabits = habits.slice(0, 5).map((h: any, i: number) => ({
      name: typeof h === "string" ? h : h.name || "Hábito",
      done: !!checksHoje[i] || !!todayHabits[h.id || h.name || h],
    }));
    const tasksTotal = mappedHabits.length;
    const tasksCompleted = mappedHabits.filter(h => h.done).length;

    // Streak — read only, side-effect handled in useEffect above
    const streakData = get<any>("core-hub-streak", { count: 0, lastDate: "" });
    const streak = streakData.count || 0;

    /*
     * SCORE DO DIA — 12 blocos que somam EXATAMENTE 100:
     *   treino 15 + hábitos 20 + água 15 + refeições 10 + leitura 5 + humor 5
     *   + gratidão 5 + ideia 5 + peso 5 + suplementos 5 + sono 5 + gasto 5.
     *
     * "Fiz tudo mas só vai até os 95%" (cliente pagante, 10/09). Ela tinha
     * razão: três blocos só EXISTIAM pra quem tinha cadastro em outro módulo
     * (suplemento na Saúde, livro "lendo" na Biblioteca, plano de 4 refeições
     * na Dieta). Quem não usava aquilo perdia os pontos sem ter o que fazer —
     * o teto real era 95, 90 ou menos, e o app ainda chamava isso de "dia
     * completo". Mesma regra que o FinancialHealth já aplica desde 27/07:
     * quem não usa uma coisa não é penalizado por ela.
     *
     * A régua pra decidir bloco a bloco: a Home cobra isso da pessoa (aparece
     * na timeline/ações rápidas) mesmo sem cadastro?
     *  - SIM → o bloco fica cobrável sempre (água, hábitos, humor, gratidão,
     *    ideia, peso, sono, gasto: qualquer um registra hoje sem configurar
     *    nada antes; e sem hábito a Home mostra "Adicionar hábitos diários"
     *    como pendência, então hábitos continua 0/20 até cadastrar).
     *  - NÃO → sem cadastro, pontuação cheia (suplementos, leitura; treino já
     *    era assim: dia sem treino programado = 15).
     * "Fez tudo o que a tela mostra" tem que dar 100 — o teste
     * src/test/score-do-dia.test.tsx prova nos dois extremos.
     */
    /* 10/10 — PENDÊNCIAS PERSONALIZÁVEIS (lib/home-pendencias): cada bloco
     * vira {tipo, pontos, max}; o que a pessoa escondeu em "Não mostrar isso"
     * sai da conta e os blocos que sobram são reescalados pra 100. Com nada
     * escondido, max = 100 e o score é a soma de sempre, ponto por ponto. */
    const pendenciasPrefs = normalizarPrefs(get<unknown>(CHAVE_PENDENCIAS_PREFS, null));
    const blocos: BlocoDoScore[] = [];
    const bloco = (tipo: TipoPendencia, pontos: number, max: number) => blocos.push({ tipo, pontos: Math.min(max, pontos), max });

    // Treino (15pts) — feito, ou não há treino programado hoje (descanso /
    // sem plano): não existe o que cobrar. Já era assim.
    bloco("treino", workoutDone || !todayGroup ? 15 : 0, 15);

    // Hábitos (20pts) — cobrável sempre: sem hábito a Home pede pra cadastrar
    // ("Adicionar hábitos diários" fica pendente na timeline), então é a única
    // ausência de cadastro que NÃO vira ponto cheio. É o coração da Rotina.
    bloco("habitos", tasksTotal > 0 ? Math.round((tasksCompleted / tasksTotal) * 20) : 0, 20);

    // Água (15pts) — meta sempre existe (8 copos por padrão), sempre cobrável.
    bloco("agua", Math.min(15, Math.round((waterGlasses / waterGoal) * 15)), 15);

    // Refeições (10pts) — dividido pelo número REAL do plano: plano de 3
    // refeições, 3 registradas = 10 (antes dava round(3/4*10) = 8, a cliente
    // nunca fechava). Sem plano nenhum continua cobrando 4. O teto de 10
    // evita que 5 registros num plano de 3 valham 17 e mascarem outro bloco.
    bloco("refeicoes", mealsTotal > 0 ? Math.min(10, Math.round((mealsLogged / mealsTotal) * 10)) : 0, 10);

    // Leitura (5pts) — sem livro em leitura não existe o que cobrar: 5.
    // Com livro "lendo", vale pelo `lib-read-log` de hoje (11/09): a linha
    // "Continuar «livro»" das pendências nunca ficava feita e o score dava o
    // ponto de graça — a lista e o número discordavam. Agora os dois leem a
    // mesma coisa: mexeu na página hoje (Biblioteca ou widget) = 5.
    bloco("leitura", !currentBook || leuHoje ? 5 : 0, 5);

    // Humor registrado (5pts) — registro diário, sem cadastro prévio: sempre
    // cobrável. FIX 16/07: Rotina grava em mood-log e o Dev. Pessoal em
    // dp-mood-log; qualquer um dos três conta
    const moodLog = get<Record<string, any>>("core-mood-log", {});
    const moodRotina = get<Record<string, any>>("mood-log", {});
    const moodDp = get<Record<string, any>>("dp-mood-log", {});
    // As flags `*Hoje` abaixo são as MESMAS que a timeline recebe em
    // `registrosHoje`: o score soma por elas e a pendência aparece por elas.
    const humorHoje = !!(moodLog[tStr] || moodRotina[tStr] || moodDp[tStr]);
    bloco("humor", humorHoje ? 5 : 0, 5);

    // Gratidão registrada (5pts) — registro diário, sempre cobrável.
    // FIX 16/07: dp-gratitude (módulo) também
    const gratLog = get<Record<string, string[]>>("core-gratitude-log", {});
    const gratDp = get<Record<string, string[]>>("dp-gratitude", {});
    const gratidaoHoje = (gratLog[tStr] || []).length > 0 || (gratDp[tStr] || []).length > 0;
    bloco("gratidao", gratidaoHoje ? 5 : 0, 5);

    // Ideia capturada hoje (5pts) — registro diário no Hiperfoco, sempre cobrável.
    const thoughtsAll = get<Record<string, any>>("hiperfoco-thoughts", {});
    const todayThoughts = thoughtsAll[tStr] || {};
    const hasThoughtToday = Object.values(todayThoughts).some((arr: any) => Array.isArray(arr) && arr.length > 0);
    bloco("ideia", hasThoughtToday ? 5 : 0, 5);

    // Peso registrado (5pts) — registro diário na Saúde (medidas), não exige
    // cadastro: qualquer um pesa hoje. Sempre cobrável — a cliente dos 95
    // tinha feito este. (10/10: ou 1x por semana, no dia escolhido — aí só é
    // cobrado nesse dia, e só se ainda não pesou na semana.)
    const measures = get<any[]>("core-saude-measures", []);
    const pesoHoje = measures.some((m: any) => m.date === tStr);
    bloco("peso", pesoHoje ? 5 : 0, 5);
    const pesoCobrado = pesoCobradoHoje(pendenciasPrefs, measures.map((m: any) => m?.date), agoraHub);

    // Suplementos (5pts) — sem suplemento cadastrado na Saúde vale 5. Não é
    // "de graça": é que não existe o que cobrar — a Home nem lista pendência
    // de suplemento pra quem não tem nenhum. Era o `if` que travava a
    // cliente em 95 (10/09). Com cadastro, proporção dos tomados hoje.
    bloco("suplementos", supplements.length > 0 ? Math.min(5, Math.round((supplementsTaken / supplements.length) * 5)) : 5, 5);

    // Sono registrado (5pts) — registro diário (Saúde ou ação rápida), sem
    // cadastro prévio: sempre cobrável.
    const sonoHoje = !!sleepHours;
    bloco("sono", sonoHoje ? 5 : 0, 5);

    // Gasto registrado hoje (5pts) — registro diário em Finanças, sem cadastro
    // prévio: sempre cobrável. (Segue o perfil ativo, como o saldo acima.)
    const todayExpenses = variableExpenses.filter((e: any) => e.date === tStr);
    const gastoHoje = todayExpenses.length > 0;
    bloco("gasto", gastoHoje ? 5 : 0, 5);

    /* 10/10 — MÓDULO OCULTO ⇒ PENDÊNCIAS DELE NÃO COBRADAS (lib/tour-home, chave
     * MODULO_OCULTA_PENDENCIAS). Lê a preferência que a grade da Home já grava
     * (`core-module-prefs.hidden`) — nada é copiado pra `ocultos`. Desligada,
     * a lista é vazia e a conta é a de sempre. */
    const modulosOcultos = moduloOcultaPendenciasLigado()
      ? (get<{ hidden?: unknown } | null>("core-module-prefs", null)?.hidden ?? [])
      : [];
    const pendenciasPorModulo = tiposDosModulosOcultos(modulosOcultos);
    /* 1.0.19 (dono 26/10) — SEM PONTOS "DE GRAÇA" PRA CONTA NOVA: a conta que começa na 1.0.19+ (marcador de origem
     * "nova", lib/home-nova) abria com ~25 pontos sem ter feito nada — treino sem plano (15), sem livro em leitura (5) e
     * sem suplemento cadastrado (5) contavam como feitos. Pra ela esses três blocos SAEM da conta enquanto não houver o
     * que cobrar (o resto se reescala pra 100, como no "Não mostrar isso": quem fez tudo o que a tela mostra fecha em
     * 100). Dia de descanso de quem TEM plano continua contando. Quem já usa (sem o marcador "nova") não muda nada. */
    const semPontosDeGraca = lerMarcadorOrigem(get<unknown>(CHAVE_ORIGEM_CONTA, null)) === "nova" || contaEhNova();
    const semCadastro: TipoPendencia[] = semPontosDeGraca
      ? [
          ...(!todayGroup && workoutStatus !== "descanso" ? (["treino"] as const) : []),
          ...(!currentBook ? (["leitura"] as const) : []),
          ...(supplements.length === 0 ? (["suplementos"] as const) : []),
        ]
      : [];
    const cobradosDeSempre = tiposCobradosHoje(pendenciasPrefs, pesoCobrado, [...pendenciasPorModulo, ...semCadastro]);
    /* 1.0.19 (novato polido, dono 26/10: "o score só contar o que tá lá") — na conta nova nos primeiros 7 dias, com a
     * Home nova ligada, o score conta SÓ os tipos que a lista mostra (lib/pendencias-novato: adotados + missão + ligados
     * à mão − ocultos). Fez tudo o que está lá = 100; ligou um tipo, ele entra nos dois; desligou, sai dos dois. Sem nenhum
     * tipo visível: 0 (nunca o "100 de graça" de quem escondeu tudo). Conta antiga/admin e a Home antiga: a conta de sempre. */
    const marcadorOrigem = get<{ em?: unknown } | null>(CHAVE_ORIGEM_CONTA, null);
    const criadoEm = criadoEmDaContaHomeNova() ?? (typeof marcadorOrigem?.em === "string" ? marcadorOrigem.em : null);
    const novato = semPontosDeGraca && homeNovaLigada(null, "nova") && pendenciasDeNovato({ origemNova: true, criadoEm });
    // 27/10 (lib/web-home-nova): conta nova do SITE — o score são os 3 cards da 1ª página (Gasto, Hábitos, Água), peso igual
    const siteNovo = !!novato && webHomeNovaLigada();
    const adotados = tiposAdotados(get);
    if (siteNovo) for (const t of TIPOS_DO_SCORE_SITE_NOVO) adotados.add(t);
    const permitidos = novato
      ? tiposDoNovato({ adotados, modulosDaMissao: modulosDaMissaoQueContam(lerMissao()), prefs: pendenciasPrefs })
      : null;
    const cobrados = permitidos ? new Set([...cobradosDeSempre].filter((t) => permitidos.has(t))) : cobradosDeSempre;
    const dayScore = siteNovo
      ? scoreDaContaNovaNoSite(blocos, pendenciasPrefs?.ocultos ?? [])
      : permitidos && cobrados.size === 0 ? 0 : scoreDosBlocos(blocos, cobrados);
    const userName = nomeDaHome(get);

    return {
      dayScore, streak, monthBalance,
      nextBillName: nextBill?.name || null, nextBillDate: nextBill?._day ? `dia ${nextBill._day}` : null,
      nextBillDaysUntil: nextBill ? nextBill._daysUntil : null,
      todayWorkoutGroup: todayGroup, workoutDone, workoutTime: null, workoutStatus,
      caloriesConsumed, caloriesGoal, mealsLogged, mealsTotal,
      waterGlasses, waterGoal, sleepHours,
      supplementsTaken, supplementsTotal: supplements.length,
      currentBook: currentBook?.title || null, readingProgress, leuHoje,
      booksReadThisYear: booksRead,
      tasksCompleted, tasksTotal, habits: mappedHabits, userName,
      registrosHoje: { humor: humorHoje, gasto: gastoHoje, peso: pesoHoje, sono: sonoHoje, gratidao: gratidaoHoje, ideia: hasThoughtToday },
      pendenciasPrefs, pendenciasCobradas: Array.from(cobrados), pendenciasPorModulo,
      ...(permitidos ? { pendenciasNovato: Array.from(permitidos), pendenciasCobradasSemNovato: Array.from(cobradosDeSempre) } : {}),
    };
    // versaoDaMissao: só força a releitura da missão do aparelho (a régua do novato)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [get, loaded, versaoDaMissao]);
}
