import { isAndroid, isIOS, isNativeShell } from "./native-shell";
import { modo1012 } from "@/lib/modo-1012";
import { trackEvent } from "./analytics";
import { planejarCompromissos, type Compromisso } from "./compromissos";
import { planejarTarefas, type TarefaAgendavel } from "./tarefas";
import { missaoAtual } from "./teste-gratis";
import { CHAVE_LEMBRETE_TESTE } from "./teste-da-loja";
import {
  BASE_DIA2, ID_DIA2, assinaturaDoPlano, diaDaSemana1a7, gravarDia2, lerDia2, planejarLembreteDia2, porDiaDasFinancas, registrarAbertura, rotuloDeMinutos,
  type Leitor as LeitorDia2,
} from "./lembrete-dia2";
import {
  DIA_FIM_DA_MISSAO, doseCurta, MODULOS as MODULOS_DA_MISSAO, diaDaMissao as diaDaMissaoDoses, doseDeHojeDevida, ehUmPorDia, lerMissao,
  missaoCumprida as missaoCumpridaDoses, passoPendente, type ModuloDaMissao,
} from "./missao-doses";
import {
  BASE_SEMANA_PAGANTE, assinaturaDaSemana, diasCobertos, gravarSemanaDoPagante, lerSemanaDoPagante, planejarSemanaDoPagante,
} from "./semana-do-pagante";
import { localDayKey } from "./utils";
import { CHAVE_PREFS, lerPrefs } from "./prefs-notificacoes";
/* Os planejadores de Pet, Relações e Beleza descem SÓ quando o app da loja agenda (30/09):
   este arquivo mora no pedaço principal do site (a Missão do teste importa daqui) e o
   funil da web não precisa carregar a conta de avisos de três módulos. Aqui só os TIPOS. */
import type { DadosDosAvisosPet } from "./pet-avisos";
import type { ConsultaAgendavel } from "./consulta-avisos";
import type { DadosDasRelacoes } from "./relacoes-lembrete";
import type { DadosDoSkincare } from "./beleza-lembrete";
import type { DadosDoCabelo } from "./beleza-cabelo";
import type { Cuidado } from "./beleza-cuidados";
import type { LembreteValidade, ProdutoMeu } from "./beleza-produtos";
import { CHAVE_LEMBRETE_ROTINA_MANHA, lerLembreteRotinaManha, type DadosRotinaManha } from "./rotina-manha";
import { abreEm, retroPrateleiraAtiva } from "@/components/compartilhar/prateleira/chave";

/**
 * Notificações LOCAIS do app da loja (26/07).
 *
 * Locais, não push: a data de vencimento já está no aparelho, então avisar
 * não precisa de servidor, de Firebase nem de conexão. Push fica pra depois
 * (trial acabando, pagamento falhado) — aquilo sim precisa de servidor.
 *
 * Regras que valem pra todas:
 *  - UMA notificação por dia, agrupando o que vence junto. Três contas no
 *    mesmo dia viram um aviso, não três — quem recebe três desliga tudo.
 *  - id determinístico por data: reagendar SUBSTITUI em vez de duplicar.
 *  - nada é agendado pro passado, e nada além de 60 dias (o dado muda).
 */

const CANAL = "core-lembretes";
/** Silhueta em `res/drawable/ic_stat_core.xml`. Sem isto o Android desenha um "i" de sistema. */
const ICONE = "ic_stat_core";
/**
 * Grafite da marca — é a cor do disco que o Android pinta ATRÁS da silhueta.
 * Magenta aqui destoava: o "CORE" do ícone do app é grafite, o magenta é
 * acento de interface, não a assinatura.
 */
const COR_MARCA = "#1C1917";
/**
 * Faixas de id reservadas por tipo — permitem limpar um tipo sem tocar nos
 * outros, e são a ÚNICA marca que sobrevive dentro do sistema (o Android só
 * guarda o id, não sabe o que é "lembrete de treino").
 */
export type TipoDeLembrete = "contas" | "retrospectiva" | "rotina" | "treino" | "leitura" | "dieta" | "saude" | "aniversario" | "casa" | "compromisso" | "limite" | "sequencia" | "tarefa" | "pet" | "relacoes" | "beleza" | "cabelo" | "cuidados" | "validade" | "consulta" | "rotinaManha" | "outro";

/*
 * FAIXAS QUE SE ATROPELAVAM (26/09). 700000/800000/900000/910000 são das
 * régua avulsas lá embaixo (resgate do paywall, teste grátis, missão) — e
 * saúde (07/09) nasceu em 800000 e aniversário (11/09) em 900000. Cada
 * reagendamento dos remédios (toda abertura do app) limpava 800000–809999
 * e levava junto o D1/D2/D3 do teste grátis; os ids 800001–800003 dos
 * remédios ainda SOBRESCREVIAM os do teste. Aniversário (nasce desligado)
 * limpava 900000–909999 e apagava a missão pós-assinatura. Agora cada tipo
 * tem faixa própria e o teste `notificacoes-faixas` trava a sobreposição.
 * Os agendamentos antigos são limpos uma vez por limparLegado().
 */
const BASES: Record<Exclude<TipoDeLembrete, "outro">, number> = {
  contas: 100000,
  retrospectiva: 200000,
  rotina: 300000,
  treino: 400000,
  leitura: 500000,
  dieta: 600000,
  casa: 1000000,
  compromisso: 1100000, // 22/09: compromissos com hora da Rotina (lib/compromissos)
  limite: 1200000, // 26/09: "seu limite de hoje" (Finanças), de manhã
  saude: 1300000, // era 800000 (colidia com o teste grátis)
  aniversario: 1400000, // era 900000 (colidia com a missão)
  sequencia: 1500000, // 26/09: sequência de dias anotados (Conquistas), à noite
  tarefa: 1600000, // 28/09: tarefa de hoje com horário (Rotina/Carreira, lib/tarefas)
  pet: 1800000, // 29/09: vacina/vermífugo/antipulgas/consulta e remédio do pet (lib/pet-avisos)
  consulta: 1810000, // 13/10: consulta médica de Saúde — véspera 19h e 2 h antes (lib/consulta-avisos)
  rotinaManha: 1820000, // 17/10: "Rotina pronta em 3 toques" — 1 aviso de manhã com os hábitos do dia (lib/rotina-manha)
  relacoes: 1900000, // 29/09: aniversário NO DIA + "faz tempo que não fala com…" (Relações, lib/relacoes-lembrete)
  beleza: 1700000, // 28/09: skincare de manhã e de noite (Beleza, lib/beleza-lembrete)
  cabelo: 1710000, // 28/09 (Onda 1): dia de lavar do cronograma capilar + véspera (lib/beleza-cabelo)
  cuidados: 1720000, // 28/09 (Onda 1): "sobrancelha em 2 dias" — cuidado sem horário marcado (lib/beleza-cuidados)
  validade: 1730000, // 28/09 (Onda 1): produto de MEUS PRODUTOS que vence em 7 dias (lib/beleza-produtos)
};
/** Pra teste: as faixas dos tipos acima. */
export const BASES_LEMBRETES: Readonly<Record<string, number>> = BASES;
const BASE_CONTAS = BASES.contas;
const BASE_RETRO = BASES.retrospectiva;
const HORA_RETRO = 10; // 10h do dia em que ela abre: ninguém tem pressa

type Bill = { name?: string; paid?: boolean };
type DueDay = { day?: number; bills?: Bill[] };

/**
 * Acesso ao plugin — devolvido DENTRO DE UM OBJETO, e isso não é estilo.
 *
 * O plugin do Capacitor é um Proxy que transforma qualquer propriedade lida
 * numa chamada nativa. Retornar ele direto de uma função `async` faz o
 * JavaScript procurar `.then()` pra decidir se é uma promise — o proxy
 * "responde" que tem, o runtime chama, e o Android estoura com
 * `"LocalNotifications.then()" is not implemented`. A rejeição acontece no
 * `await plugin()`, ANTES de qualquer try/catch dos chamadores, então tudo
 * falhava em silêncio: nenhuma notificação era agendada e a tela de ajustes
 * ficava eternamente em "carregando". (Achado em 27/07 dirigindo o APK real
 * no emulador — no navegador nunca aparece, porque lá não há plugin nativo.)
 *
 * Embrulhar num objeto comum tira o proxy do caminho do `await`.
 */
type PluginLN = { LN: typeof import("@capacitor/local-notifications").LocalNotifications };

/* 01/10: a importação é feita UMA vez e compartilhada. Dois `import()` ao mesmo
 * tempo (a folha de avisos de Relações lendo a permissão enquanto o "ligar"
 * agenda) viravam duas cargas do mesmo plugin — e, no runner de testes, uma
 * delas vinha sem o mock. Uma promessa só resolve os dois lados. */
let carregandoPlugin: Promise<PluginLN | null> | null = null;
const plugin = async (): Promise<PluginLN | null> => {
  if (!isNativeShell()) return null;
  if (!carregandoPlugin) {
    carregandoPlugin = import("@capacitor/local-notifications")
      .then((mod) => ({ LN: mod.LocalNotifications }))
      .catch(() => { carregandoPlugin = null; return null; });
  }
  return carregandoPlugin;
};

/**
 * Estado bruto da permissão. "prompt" (nunca perguntado) e "denied"
 * (bloqueado) são situações MUITO diferentes: da primeira dá pra sair com um
 * toque, da segunda só indo nas configurações do Android. Colapsar as duas em
 * um booleano faz a tela de ajustes acusar de "bloqueado" quem nunca foi nem
 * perguntado — que é justamente quem ainda dá pra converter.
 */
export type EstadoPermissao = "granted" | "denied" | "prompt" | "indisponivel";

export async function estadoPermissao(): Promise<EstadoPermissao> {
  const p = await plugin();
  if (!p) return "indisponivel";
  const { LN } = p;
  try {
    const d = (await LN.checkPermissions()).display;
    return d === "granted" ? "granted" : d === "denied" ? "denied" : "prompt";
  } catch {
    return "indisponivel";
  }
}

/** true se o usuário já autorizou notificações. Não pede nada. */
export async function temPermissao(): Promise<boolean> {
  return (await estadoPermissao()) === "granted";
}

/**
 * Pede permissão. Chamar SÓ depois de a pessoa criar algo que gera lembrete
 * (a 1ª conta, o 1º hábito) — no Android 13+ a recusa é definitiva, e pedir
 * na abertura é jogar a única chance fora.
 */
export async function pedirPermissao(): Promise<boolean> {
  const p = await plugin();
  if (!p) return false;
  const { LN } = p;
  try {
    const atual = await LN.checkPermissions();
    if (atual.display === "granted") return true;
    if (atual.display === "denied") return false; // não insiste: o sistema não mostra de novo
    return (await LN.requestPermissions()).display === "granted";
  } catch {
    return false;
  }
}

/**
 * ALARME EXATO no Android (08/10 — chamado "não está chegando notificação" /
 * "o app não me recorda os lembretes", Samsung S23, Android 14).
 *
 * Todo lembrete é um alarme do AlarmManager. Sem a permissão SCHEDULE_EXACT_ALARM
 * (que o app nem declarava) o plugin cai no alarme INEXATO — e, sem
 * `allowWhileIdle`, num `set(RTC)` que nem acorda o aparelho: em Doze ou com a
 * Samsung "suspendendo" o app, o aviso das 21h sai quando a pessoa liga a
 * tela, se sair. Agora: (1) todo agendamento vai com `allowWhileIdle: true`
 * (acorda o aparelho mesmo inexato); (2) a permissão está declarada no
 * manifest; (3) no Android 14 ela nasce DESLIGADA e só a pessoa liga, numa
 * tela do sistema — estas duas funções leem o estado e abrem essa tela.
 * No iPhone (e na web) o estado é "indisponivel": lá não existe isso.
 */
export type EstadoAlarmeExato = "granted" | "denied" | "indisponivel";

export async function estadoAlarmeExato(): Promise<EstadoAlarmeExato> {
  if (!isAndroid()) return "indisponivel";
  const p = await plugin();
  if (!p) return "indisponivel";
  try {
    const r = await p.LN.checkExactNotificationSetting();
    return r.exact_alarm === "granted" ? "granted" : r.exact_alarm === "denied" ? "denied" : "indisponivel";
  } catch {
    return "indisponivel"; // Android < 12: alarme exato é sempre permitido, não há o que checar
  }
}

/** Abre a tela "Alarmes e lembretes" do Android pro CORE. Devolve o estado ao voltar (ou o atual, se não deu pra abrir). */
export async function abrirAjusteDeAlarmeExato(): Promise<EstadoAlarmeExato> {
  if (!isAndroid()) return "indisponivel";
  const p = await plugin();
  if (!p) return "indisponivel";
  try {
    trackEvent("notif_alarme_exato_abrir");
    const r = await p.LN.changeExactNotificationSetting();
    return r.exact_alarm === "granted" ? "granted" : r.exact_alarm === "denied" ? "denied" : "indisponivel";
  } catch {
    return estadoAlarmeExato();
  }
}

/* O schedule rejeitado (ex.: "Notifications not enabled on this device" quando
 * a pessoa desligou o canal "Lembretes do CORE" nas configurações) morria num
 * catch mudo — a central dizia "N avisos agendados" lendo o storage do plugin
 * e ninguém sabia que nada ia disparar. Um evento por processo, com o motivo. */
let falhaRegistrada = false;
const registrarFalhaDeAgendamento = (tipo: string, erro: unknown) => {
  if (falhaRegistrada) return;
  falhaRegistrada = true;
  try {
    const msg = erro instanceof Error ? erro.message : String((erro as { message?: unknown })?.message ?? erro ?? "?");
    trackEvent("notif_agendar_falhou", { tipo, motivo: msg.slice(0, 160) });
  } catch { /* telemetria nunca derruba o agendamento */ }
};

/** Canal do Android: sem ele a notificação sai sem som e sem controle próprio. */
async function garantirCanal(): Promise<void> {
  const p = await plugin();
  if (!p) return;
  const { LN } = p;
  try {
    await LN.createChannel({
      id: CANAL,
      name: "Lembretes do CORE",
      description: "Contas a vencer, hábitos e metas",
      importance: 4, // HIGH: aparece na tela, sem virar alarme
      visibility: 1,
    });
  } catch { /* canal já existe ou versão do Android não usa canais */ }
}

const doisDigitos = (n: number) => String(n).padStart(2, "0");

/**
 * Cancela só os agendamentos de UM tipo (uma faixa de id). É isso que deixa
 * a central desligar "contas" sem derrubar a retrospectiva junto.
 */
/**
 * Limpeza única das faixas ANTIGAS de saúde (800000) e aniversário (900000),
 * sem tocar nas régua que moram lá de verdade (teste grátis, missão): só sai
 * o que é reconhecidamente remédio/aniversário, pela rota e pelo emoji.
 */
async function limparLegado(base: number, rota: string, emoji: string): Promise<void> {
  const p = await plugin();
  if (!p) return;
  const { LN } = p;
  try {
    const pendentes = await LN.getPending();
    const antigos = (pendentes.notifications ?? []).filter((n) =>
      n.id >= base && n.id < base + 10000 &&
      ((n.extra as { rota?: string } | undefined)?.rota === rota || String(n.title ?? "").startsWith(emoji)));
    if (antigos.length) await LN.cancel({ notifications: antigos.map((n) => ({ id: n.id })) });
  } catch { /* nada pendente */ }
}

async function limparFaixa(base: number): Promise<void> {
  const p = await plugin();
  if (!p) return;
  const { LN } = p;
  try {
    const pendentes = await LN.getPending();
    const nossas = (pendentes.notifications ?? []).filter((n) => n.id >= base && n.id < base + 10000);
    if (nossas.length) await LN.cancel({ notifications: nossas.map((n) => ({ id: n.id })) });
  } catch { /* nada pendente */ }
}

/**
 * TETO DO IPHONE (07/11, remédio de 8 em 8 h). O iOS guarda no máximo 64 avisos
 * pendentes por app — o que passa disso é descartado em silêncio, e o app nunca
 * fica sabendo. Até aqui ninguém somava: um remédio de 6 em 6 h (44 avisos em 11
 * dias) mais três séries diárias (33) já estourava, e o que caía podia ser a conta
 * a vencer ou a consulta.
 *
 * As vagas são repartidas UMA vez, no fim da rodada, com o plano de todas as
 * séries na mão (comRodadaDoTeto). Contar o que estava pendente série a série
 * não funciona: com a fila cheia, os avisos velhos da rotina e do skincare
 * ocupavam as vagas e o remédio novo ficava com zero. Os avisos de longe que
 * ficam de fora voltam no próximo reagendamento, a cada abertura do app.
 * No Android o limite é 500 por app: não há rodada e nada é cortado.
 */
export const TETO_IPHONE = 64;
/** Remédio tem aviso garantido pelas próximas 48 h, aconteça o que acontecer com as vagas. */
export const PISO_REMEDIO_HORAS = 48;
/** O que tem data marcada e é pouco. O resto (fora o remédio) são as séries diárias. */
const TIPOS_COM_DATA: ReadonlySet<string> = new Set(["consulta", "compromisso", "tarefa", "aniversario", "casa"]);
const noIphone = (): boolean => { try { return isIOS(); } catch { return false; } };

export type PedidoDeAvisos = { tipo: Exclude<TipoDeLembrete, "outro">; rota: string; avisos: Planejado[] };

/**
 * Quem entra nas vagas, nesta ordem:
 *  1. o remédio das próximas 48 h (entra mesmo sem vaga: são os avisos mais
 *     próximos, e o iPhone guarda os 64 mais próximos);
 *  2. o que tem data marcada, o mais próximo primeiro (conta e retrospectiva
 *     são agendadas antes e já contam como ocupadas);
 *  3. o resto do remédio;
 *  4. o próximo aviso de cada série diária (reservado desde o começo, pra
 *     nenhuma delas calar por inteiro) e depois as séries diárias juntas, o mais
 *     próximo primeiro. É aqui que o corte cai: nos avisos mais distantes.
 *
 * PURA pra ser testável sem plugin.
 */
export function repartirVagas(pedidos: PedidoDeAvisos[], vagas: number, agora = new Date()): Map<string, Planejado[]> {
  type Item = { tipo: string; aviso: Planejado };
  const fila = (entra: (tipo: string) => boolean): Item[] => pedidos
    .filter((p) => entra(p.tipo))
    .flatMap((p) => p.avisos.map((aviso) => ({ tipo: p.tipo as string, aviso })))
    .sort((a, b) => a.aviso.quando.getTime() - b.aviso.quando.getTime());
  const remedios = fila((t) => t === "saude");
  const comData = fila((t) => TIPOS_COM_DATA.has(t));
  const diarias = fila((t) => t !== "saude" && !TIPOS_COM_DATA.has(t));
  const proximoDeCada = diarias.filter((item, i) => diarias.findIndex((x) => x.tipo === item.tipo) === i);

  const limitePiso = agora.getTime() + PISO_REMEDIO_HORAS * 3600e3;
  const piso = remedios.filter((r) => r.aviso.quando.getTime() <= limitePiso).slice(0, TETO_IPHONE);
  const escolhidos = new Set<Item>(piso);
  let livres = vagas - piso.length;
  const entrar = (lista: Item[], quantos: number) => {
    for (const item of lista) {
      if (quantos <= 0) break;
      if (escolhidos.has(item)) continue;
      escolhidos.add(item);
      quantos--;
      livres--;
    }
  };
  const reserva = Math.min(proximoDeCada.length, Math.max(0, livres));
  entrar(comData, livres - reserva);
  entrar(remedios, livres - reserva);
  entrar(proximoDeCada, livres);
  entrar(diarias, livres);

  const porTipo = new Map<string, Planejado[]>();
  for (const { tipo, aviso } of escolhidos) porTipo.set(tipo, [...(porTipo.get(tipo) ?? []), aviso]);
  return porTipo;
}

/** A rodada aberta: enquanto existe, as séries só anotam o pedido aqui. */
let pedidosDaRodada: PedidoDeAvisos[] | null = null;
const cortesRegistrados = new Set<string>();

/** Fecha a conta: troca os avisos das séries pedidas pelo que coube. Devolve quantos ficaram de cada tipo. */
async function armarPedidos(pedidos: PedidoDeAvisos[]): Promise<Record<string, number>> {
  const p = await plugin();
  if (!p || !pedidos.length) return {};
  const { LN } = p;
  const entregues: Record<string, number> = {};
  try {
    const pendentes = (await LN.getPending()).notifications ?? [];
    const nossas = pendentes.filter((n) => pedidos.some((x) => n.id >= BASES[x.tipo] && n.id < BASES[x.tipo] + 10000));
    const ocupadas = pendentes.length - nossas.length;
    const repartidos = repartirVagas(pedidos, TETO_IPHONE - ocupadas);
    if (nossas.length) await LN.cancel({ notifications: nossas.map((n) => ({ id: n.id })) });
    for (const { tipo, rota, avisos } of pedidos) {
      const lista = repartidos.get(tipo) ?? [];
      if (lista.length < avisos.length && !cortesRegistrados.has(tipo)) {
        cortesRegistrados.add(tipo);
        try { trackEvent("notif_teto_iphone", { tipo, cortados: avisos.length - lista.length, pendentes: ocupadas }); } catch { /* telemetria nunca derruba o agendamento */ }
      }
      entregues[tipo] = await armarSerie(p, tipo, rota, lista);
    }
  } catch (e) {
    registrarFalhaDeAgendamento("rodada", e);
  }
  return entregues;
}

/**
 * Roda o `planejar` (o reagendarTudo) com as séries só anotando o que querem e,
 * no fim, reparte as 64 vagas de uma vez. Nada é cancelado antes da conta: se
 * uma série estourar no meio, as que não chegaram a pedir seguem como estavam.
 * Fora do iPhone não faz nada: cada série agenda na hora, como sempre.
 */
export async function comRodadaDoTeto<T extends Record<string, number>>(planejar: () => Promise<T>): Promise<T> {
  if (!noIphone()) return planejar();
  const pedidos: PedidoDeAvisos[] = [];
  pedidosDaRodada = pedidos;
  try {
    const contagem = await planejar();
    pedidosDaRodada = null;
    return { ...contagem, ...(await armarPedidos(pedidos)) };
  } catch (e) {
    pedidosDaRodada = null;
    await armarPedidos(pedidos);
    throw e;
  }
}

/**
 * AVISOS DE CONTA NA VIRADA DO MÊS (26/09, auditoria da virada 30/09 → 01/10).
 *
 * Só o mês CORRENTE era agendado, e o aviso sai na VÉSPERA. Resultado: conta
 * que vence no dia 1º nunca tinha aviso — a véspera dela é sempre o último
 * dia do mês anterior, quando o app ainda só olhava o mês anterior; a do dia
 * 2 só avisava se o app fosse aberto no dia 1º antes da hora do aviso; e
 * quem ficava sem abrir o app na virada ficava sem aviso nenhum do mês novo.
 * Além disso `new Date(ano, mes, 31)` em setembro é 1º de outubro: a conta
 * "dia 31" avisava "vence amanhã, dia 31" num mês de 30 dias, e a "dia 30"
 * de fevereiro avisava em 1º de março, depois de vencida.
 *
 * Agora o plano cobre o mês corrente E o seguinte (neste, tudo em aberto: o ✓
 * expira na virada — lib/virada-contas), o dia é limitado ao último dia do
 * mês (como o calendário MEU MÊS já mostra) e contas que caem na mesma data
 * viram UM aviso. O id continua sendo BASE_CONTAS + MMDD da data de
 * vencimento, sempre na faixa [100000, 110000) — única dentro dos dois meses
 * do plano — e cada reagendamento limpa a faixa inteira antes (limparFaixa):
 * como as contas nunca usaram outra faixa desde a 1ª versão (26/07), não há
 * agendamento antigo fora dela pra limpar.
 */
export type ContasDoMes = { ano: number; mes: number; dueDays: DueDay[] | null | undefined };

export function planejarContas(meses: ContasDoMes[], hora = 9, agora = new Date()): (Planejado & { id: number })[] {
  const porData = new Map<string, { vencimento: Date; nomes: string[]; quantas: number }>();
  for (const { ano, mes, dueDays } of meses) {
    const ultimoDia = new Date(ano, mes + 1, 0).getDate();
    for (const d of dueDays ?? []) {
      const dia = Number(d?.day);
      if (!Number.isInteger(dia) || dia < 1 || dia > 31) continue;
      const naoPagas = (Array.isArray(d?.bills) ? d.bills : []).filter((b) => b && !b.paid);
      if (!naoPagas.length) continue;
      const vencimento = new Date(ano, mes, Math.min(dia, ultimoDia), hora, 0, 0, 0);
      const chave = `${vencimento.getFullYear()}-${vencimento.getMonth()}-${vencimento.getDate()}`;
      const grupo = porData.get(chave) ?? { vencimento, nomes: [], quantas: 0 };
      grupo.nomes.push(...(naoPagas.map((b) => b?.name).filter(Boolean) as string[]));
      grupo.quantas += naoPagas.length;
      porData.set(chave, grupo);
    }
  }

  const avisos: (Planejado & { id: number })[] = [];
  for (const { vencimento, nomes, quantas } of porData.values()) {
    // avisa na VÉSPERA, na hora escolhida na central
    const quando = new Date(vencimento.getFullYear(), vencimento.getMonth(), vencimento.getDate() - 1, hora, 0, 0, 0);
    if (quando.getTime() <= agora.getTime()) continue;                 // já passou
    if (quando.getTime() - agora.getTime() > 60 * 24 * 3600e3) continue; // longe demais
    const dia = doisDigitos(vencimento.getDate());
    avisos.push({
      id: BASE_CONTAS + Number(`${doisDigitos(vencimento.getMonth() + 1)}${dia}`),
      quando,
      // concordância de verdade: alerta de dinheiro é onde a pessoa mais repara
      title: quantas === 1 ? "1 conta vence amanhã" : `${quantas} contas vencem amanhã`,
      body: nomes.length
        ? `${nomes.slice(0, 3).join(", ")}${nomes.length > 3 ? ` e mais ${nomes.length - 3}` : ""} — dia ${dia}`
        : `Vencimento no dia ${dia}`,
    });
  }
  return avisos.sort((a, b) => a.quando.getTime() - b.quando.getTime());
}

/**
 * Reagenda os avisos de conta a vencer a partir do estado atual do módulo.
 * Idempotente: pode chamar a cada mudança que não duplica.
 *
 * `proximoMes` (26/09): as contas do mês SEGUINTE, já com a fatura que vence
 * nele — sem isso a conta do dia 1º nunca tinha aviso (ver planejarContas).
 *
 * Devolve quantos avisos ficaram agendados (0 = nada a avisar ou sem permissão).
 */
export async function agendarContas(
  dueDays: DueDay[] | null | undefined,
  opcoes?: { hora?: number; ligado?: boolean },
  proximoMes?: DueDay[] | null,
): Promise<number> {
  const p = await plugin();
  if (!p) return 0;
  const { LN } = p;
  if (!(await temPermissao())) return 0;
  await garantirCanal();
  await limparFaixa(BASE_CONTAS);
  if (opcoes?.ligado === false) return 0; // desligado na central: limpa e sai

  const horaAviso = Number.isInteger(opcoes?.hora) ? (opcoes!.hora as number) : 9;
  const agora = new Date();
  const seguinte = new Date(agora.getFullYear(), agora.getMonth() + 1, 1);
  const avisos = planejarContas([
    { ano: agora.getFullYear(), mes: agora.getMonth(), dueDays },
    ...(proximoMes ? [{ ano: seguinte.getFullYear(), mes: seguinte.getMonth(), dueDays: proximoMes }] : []),
  ], horaAviso, agora);

  if (!avisos.length) return 0;
  try {
    await LN.schedule({
      notifications: avisos.map((a) => ({
        id: a.id,
        title: a.title,
        body: a.body,
        schedule: { at: a.quando, allowWhileIdle: true },
        channelId: CANAL,
        smallIcon: ICONE, iconColor: COR_MARCA,
        extra: { rota: "/financas" },
      })),
    });
    return avisos.length;
  } catch {
    return 0;
  }
}

/**
 * A retrospectiva do mês, todo dia 1º às 10h. (22/12) A de dezembro, com a prateleira ligada, no dia 31 às 10h, no lugar
 * do dia 1º (é o mesmo aviso, com o mesmo número: nunca saem os dois).
 *
 * Agenda os próximos 3 meses de uma vez: notificação local não se reagenda
 * sozinha, e o app pode passar semanas fechado. Três é o equilíbrio — cobre
 * uma ausência longa sem encher a fila do sistema de coisa que talvez mude.
 *
 * O texto NÃO promete número nenhum ("você guardou X"): quando ela dispara, o
 * app está fechado e ninguém sabe o que a pessoa registrou. Prometer um dado
 * que a tela pode não ter é como se queima a confiança numa notificação.
 *
 * (22/12) O texto fica congelado no agendamento. Então só fala em crochê quem, ao tocar, vai abrir a prateleira (a chave
 * `retro_prateleira`); com ela desligada é o de sempre. A chave virou depois? `refazerAvisoDaRetrospectiva`.
 */
export async function agendarRetrospectiva(ligado = true): Promise<number> {
  const p = await plugin();
  if (!p) return 0;
  const { LN } = p;
  if (!(await temPermissao())) return 0;
  await garantirCanal();
  await limparFaixa(BASE_RETRO);
  if (!ligado) return 0;

  const agora = new Date();
  const avisos: { id: number; title: string; body: string; schedule: { at: Date; allowWhileIdle: boolean }; extra: { rota: string } }[] = [];

  for (let i = 1; i <= 3; i++) {
    // o mês que FECHA: o corrente e os dois seguintes
    const fechado = new Date(agora.getFullYear(), agora.getMonth() + i - 1, 1);
    const quando = abreEm(fechado.getFullYear(), fechado.getMonth());
    quando.setHours(HORA_RETRO, 0, 0, 0);
    if (quando.getTime() <= agora.getTime()) continue;
    const nome = MESES_CURTOS[fechado.getMonth()];
    const prateleira = retroPrateleiraAtiva(fechado.getFullYear(), fechado.getMonth(), quando);
    avisos.push({
      id: BASE_RETRO + Number(`${fechado.getFullYear() % 100}${doisDigitos(fechado.getMonth() + 1)}`),
      title: prateleira ? `Seu ${nome.toLowerCase()} virou crochê 🧶` : `Sua retrospectiva de ${nome} tá pronta 🎁`,
      body: prateleira ? "Vem ver o que coube na sua prateleira." : "Seu mês em números — dá 30 segundos pra ver.",
      schedule: { at: quando, allowWhileIdle: true },
      extra: { rota: `/retrospectiva?mes=${nome}` },
    });
  }

  if (!avisos.length) return 0;
  try {
    await LN.schedule({
      notifications: avisos.map((a) => ({ ...a, channelId: CANAL, smallIcon: ICONE, iconColor: COR_MARCA })),
    });
    return avisos.length;
  } catch {
    return 0;
  }
}

/**
 * (22/12) A chave da prateleira chegou da loja com os avisos já agendados: refaz os da retrospectiva com o texto certo
 * (chave.ts chama). Sem aviso dela pendente (a pessoa desligou, não deu permissão, ou ainda não agendou), não faz nada.
 */
export async function refazerAvisoDaRetrospectiva(): Promise<void> {
  const p = await plugin();
  if (!p) return;
  try {
    const { notifications } = await p.LN.getPending();
    if (notifications.some((n) => n.id >= BASE_RETRO && n.id < BASE_RETRO + 10000)) await agendarRetrospectiva();
  } catch { /* fica pro próximo reagendamento, na próxima abertura do app */ }
}

const MESES_CURTOS = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

/* ------------------------------------------------ lembretes diários (fase 2)
 *
 * Rotina, treino, leitura e dieta. Todos DESLIGADOS por padrão — ver o porquê
 * em `prefs-notificacoes.ts`.
 *
 * A limitação que molda tudo aqui: notificação local não roda lógica na hora
 * de disparar. O texto é congelado no agendamento. Então:
 *
 *  1. HOJE é o único dia sobre o qual sabemos algo — só ele pode ser pulado
 *     ("já treinou hoje") ou ganhar texto específico ("faltam 40 páginas").
 *  2. Os dias seguintes levam texto neutro, verdadeiro em qualquer cenário.
 *     Um aviso que diz "você não fez" pra quem fez destrói a confiança na
 *     notificação inteira, e a pessoa desliga tudo.
 *  3. O reagendamento acontece a cada mudança de dado com o app aberto — e
 *     marcar hábito, registrar treino ou virar página SÓ acontece com o app
 *     aberto. Então o aviso de hoje some no instante em que deixa de valer.
 */

/** Quantos dias à frente cada série cobre. 10 dias sobrevive a uma semana sem abrir o app. */
const HORIZONTE_DIAS = 10;

const DIAS_SEMANA = ["SEGUNDA", "TERÇA", "QUARTA", "QUINTA", "SEXTA", "SÁBADO", "DOMINGO"];
/** Índice 0=segunda, como o resto do app usa (JS conta domingo=0). */
const indiceSemana = (d: Date) => (d.getDay() === 0 ? 6 : d.getDay() - 1);

/** `id` opcional: quem precisa de mais de um aviso por dia (remédios) traz o
 *  seu; o padrão continua sendo um por dia, BASE + MMDD. `rota` e `largeBody`
 *  (28/09, tarefas): a série inteira vai pra uma rota, a não ser que o aviso
 *  traga a dele (tarefa da Carreira abre a Carreira); `largeBody` é o texto
 *  inteiro que o Android mostra ao expandir a notificação. */
type Planejado = { quando: Date; title: string; body: string; id?: number; rota?: string; largeBody?: string };

/** Agenda uma série já pronta na faixa do tipo, substituindo a anterior. No iPhone, passa pela conta das vagas. */
async function agendarSerie(tipo: Exclude<TipoDeLembrete, "outro">, rota: string, avisos: Planejado[]): Promise<number> {
  const p = await plugin();
  if (!p) return 0;
  if (!(await temPermissao())) return 0;
  await garantirCanal();
  const pedido = { tipo, rota, avisos };
  if (pedidosDaRodada) { pedidosDaRodada.push(pedido); return avisos.length; }
  if (noIphone()) return (await armarPedidos([pedido]))[tipo] ?? 0;
  await limparFaixa(BASES[tipo]);
  return armarSerie(p, tipo, rota, avisos);
}

async function armarSerie({ LN }: PluginLN, tipo: Exclude<TipoDeLembrete, "outro">, rota: string, lista: Planejado[]): Promise<number> {
  if (!lista.length) return 0;
  try {
    await LN.schedule({
      notifications: lista.map((a) => ({
        id: a.id ?? BASES[tipo] + Number(`${doisDigitos(a.quando.getMonth() + 1)}${doisDigitos(a.quando.getDate())}`),
        title: a.title,
        body: a.body,
        ...(a.largeBody ? { largeBody: a.largeBody } : {}),
        // allowWhileIdle (08/10): acorda o aparelho em Doze. Sem isso o plugin
        // usava AlarmManager.set(RTC) — inexato E sem despertar: o lembrete
        // das 21h esperava a pessoa ligar a tela. Ver `estadoAlarmeExato`.
        schedule: { at: a.quando, allowWhileIdle: true },
        channelId: CANAL,
        smallIcon: ICONE,
        iconColor: COR_MARCA,
        extra: { rota: a.rota ?? rota },
      })),
    });
    return lista.length;
  } catch (e) {
    registrarFalhaDeAgendamento(tipo, e);
    return 0;
  }
}

/** Os próximos N dias em que a notificação ainda cabe no futuro, na hora dada. */
function proximosDias(hora: number, dias = HORIZONTE_DIAS): Date[] {
  const agora = new Date();
  const out: Date[] = [];
  for (let i = 0; i <= dias; i++) {
    const d = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + i, hora, 0, 0, 0);
    if (d.getTime() > agora.getTime()) out.push(d);
  }
  return out;
}

const localDia = (d: Date) =>
  `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}-${doisDigitos(d.getDate())}`;

/**
 * ROTINA — o fechamento do dia.
 *
 * É o lembrete mais forte do app: a sequência é o que faz voltar. Mas só o
 * dia de HOJE pode citar a sequência, porque só dele sabemos que ainda está
 * de pé. Se hoje já foi marcado, o aviso de hoje simplesmente não existe.
 */
export async function agendarRotina(
  dados: { marcados: Set<string>; sequencia: number },
  opcoes: { hora: number; ligado: boolean },
): Promise<number> {
  if (!opcoes.ligado) { await limparFaixa(BASES.rotina); return 0; }
  const hoje = localDia(new Date());
  const avisos = proximosDias(opcoes.hora)
    .filter((d) => !(localDia(d) === hoje && dados.marcados.has(hoje)))
    .map((d, i) => {
      const ehHoje = localDia(d) === hoje;
      if (ehHoje && dados.sequencia >= 3) {
        return {
          quando: d,
          title: `${dados.sequencia} dias seguidos 🔥`,
          body: "Não deixa quebrar hoje — marca o que você fez.",
        };
      }
      return {
        quando: d,
        title: i === 0 && ehHoje ? "Bora fechar o dia?" : "Como foi seu dia?",
        body: "Marca os hábitos que você cumpriu na sua rotina.",
      };
    });
  return agendarSerie("rotina", "/rotina", avisos);
}

/* ─── Rotina de MANHÃ (17/10, 1.0.16 — "Rotina pronta em 3 toques", 3ª pergunta) ─────────
   A conta mora em lib/rotina-manha (pura): 1 aviso por dia, 15 min depois da hora de acordar, com os
   hábitos do dia (o que já foi marcado hoje sai; tudo marcado = sem aviso hoje). Nasce desligado: liga
   no "Sim" da pergunta (chave `rotina-lembrete-manha-prefs`) ou na central. O toque abre a Rotina. */
export async function agendarRotinaManha(dados: DadosRotinaManha): Promise<number> {
  if (!dados.prefs.ligado) { await limparFaixa(BASES.rotinaManha); return 0; }
  const { planejarRotinaManha } = await import("./rotina-manha");
  return agendarSerie("rotinaManha", "/rotina", planejarRotinaManha(dados, BASES.rotinaManha));
}

/**
 * TREINO — só nos dias que a pessoa marcou como dia de treino.
 *
 * Um lembrete de treino todo dia é ruído; nos dias certos é serviço. O grupo
 * muscular entra no texto porque é a informação que a pessoa iria abrir o app
 * pra ver de qualquer jeito.
 */
export async function agendarTreino(
  dados: { diasAtivos: string[]; musculosPorDia: Record<string, string[]>; diasComPlano: Set<string>; jaTreinouHoje: boolean },
  opcoes: { hora: number; ligado: boolean },
): Promise<number> {
  if (!opcoes.ligado) { await limparFaixa(BASES.treino); return 0; }
  const hoje = localDia(new Date());
  const avisos = proximosDias(opcoes.hora)
    .filter((d) => dados.diasAtivos.includes(DIAS_SEMANA[indiceSemana(d)]))
    // Dia marcado como ativo mas SEM nada montado é descanso na prática —
    // muita gente deixa os 7 dias ligados e configura 5. Avisar "hoje é dia
    // de treino" num sábado vazio é o tipo de aviso que faz desligar tudo.
    .filter((d) => dados.diasComPlano.has(DIAS_SEMANA[indiceSemana(d)]))
    .filter((d) => !(localDia(d) === hoje && dados.jaTreinouHoje))
    .map((d) => {
      const musculos = dados.musculosPorDia[DIAS_SEMANA[indiceSemana(d)]] ?? [];
      return {
        quando: d,
        title: musculos.length ? `Hoje é dia de ${musculos.slice(0, 2).join(" e ").toLowerCase()}` : "Hoje é dia de treino",
        body: "Seu treino já tá montado no CORE. É só seguir.",
      };
    });
  return agendarSerie("treino", "/treino", avisos);
}

/**
 * LEITURA — 3× por semana, e só se existe livro em andamento.
 *
 * Diário seria demais pra um hábito que ninguém pratica todo dia. As páginas
 * que faltam entram no texto: "faltam 40 páginas" move muito mais que
 * "continue lendo", porque transforma o resto do livro num número pequeno.
 */
export async function agendarLeitura(
  dados: { titulo: string; faltam: number } | null,
  opcoes: { hora: number; ligado: boolean },
): Promise<number> {
  if (!opcoes.ligado || !dados) { await limparFaixa(BASES.leitura); return 0; }
  const DIAS_DE_LEITURA = [0, 2, 4]; // segunda, quarta, sexta
  const avisos = proximosDias(opcoes.hora, 14)
    .filter((d) => DIAS_DE_LEITURA.includes(indiceSemana(d)))
    .map((d) => ({
      quando: d,
      title: dados.faltam > 0 ? `Faltam ${dados.faltam} páginas` : "Seu livro tá esperando",
      body: `${dados.titulo} — 10 minutos hoje já andam bem.`,
    }));
  return agendarSerie("leitura", "/biblioteca", avisos);
}

/** DIETA — fechar o diário do dia. Pula hoje se já foi preenchido. */
export async function agendarDieta(
  dados: { jaPreencheuHoje: boolean },
  opcoes: { hora: number; ligado: boolean },
): Promise<number> {
  if (!opcoes.ligado) { await limparFaixa(BASES.dieta); return 0; }
  const hoje = localDia(new Date());
  const avisos = proximosDias(opcoes.hora)
    .filter((d) => !(localDia(d) === hoje && dados.jaPreencheuHoje))
    .map((d) => ({
      quando: d,
      title: "Como foi a dieta hoje?",
      body: "Leva 20 segundos pra fechar o diário.",
    }));
  return agendarSerie("dieta", "/dieta", avisos);
}

/**
 * LIMITE DO DIA (26/09) — "seu limite de hoje já está calculado".
 *
 * O "quanto posso gastar hoje" é a tela mais forte do app, e o teste grátis
 * do iPhone morre no 2º dia (metade usa um dia só). Um toque de manhã dá o
 * motivo de abrir. O VALOR não vai no texto: a notificação congela no
 * agendamento e o número de ontem seria mentira hoje. Nasce desligado como
 * todo diário (ordem do dono); liga pela central ou pelo próprio card.
 * Pula hoje se Finanças já foi aberto; nada pra quem nunca usou Finanças.
 */
export function planejarLimiteDoDia(
  dados: { temFinancas: boolean; abriuFinancasHoje: boolean },
  hora = 8,
  agora = new Date(),
): Planejado[] {
  if (!dados.temFinancas) return [];
  const hoje = localDia(agora);
  const out: Planejado[] = [];
  for (let i = 0; i <= HORIZONTE_DIAS; i++) {
    const d = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + i, hora, 0, 0, 0);
    if (d.getTime() <= agora.getTime()) continue;
    if (localDia(d) === hoje && dados.abriuFinancasHoje) continue;
    const dia = d.getDay(); // 0 domingo … 5 sexta
    const title = dia === 1 ? "Semana nova, limite novo 👀" : dia === 5 ? "Sexta! Quanto dá pra gastar hoje? 👀" : "Seu limite de hoje já está calculado 👀";
    out.push({ quando: d, title, body: "Toca pra ver quanto você pode gastar hoje sem apertar o mês." });
  }
  return out;
}

export async function agendarLimiteDoDia(
  dados: { temFinancas: boolean; abriuFinancasHoje: boolean },
  opcoes: { hora: number; ligado: boolean },
): Promise<number> {
  if (!opcoes.ligado) { await limparFaixa(BASES.limite); return 0; }
  return agendarSerie("limite", "/financas", planejarLimiteDoDia(dados, opcoes.hora));
}

/**
 * SEQUÊNCIA (26/09) — "sua sequência de N dias acaba hoje". Nasce desligado
 * (diário só com o sim da pessoa); liga pelo card da sequência nas
 * Conquistas ou pela central. Hoje só se ainda não anotou nada. Os próximos
 * dias ficam agendados com texto que não depende do número (o app pode não
 * abrir até lá) e são refeitos a cada registro — anotar cancela o de hoje.
 */
export function planejarLembreteSequencia(
  dados: { dias: number; anotouHoje: boolean; acao: string; avisos?: Array<{ title: string; body: string }> },
  hora = 20,
  agora = new Date(),
  /** 1.0.16: o dia já tem um aviso de teste (920001/930001) — a sequência cede (no máximo 1 aviso de teste por dia) */
  pularDia?: (dia: string) => boolean,
): Planejado[] {
  if (dados.dias <= 0) return [];
  const hoje = localDia(agora);
  const out: Planejado[] = [];
  for (let i = 0; i <= HORIZONTE_DIAS; i++) {
    const d = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + i, hora, 0, 0, 0);
    if (d.getTime() <= agora.getTime()) continue;
    try { if (pularDia?.(localDayKey(d))) continue; } catch { /* na dúvida, agenda */ }
    // (02/10) a frase é a da PESSOA: hoje com a ação de hoje; os dias seguintes com a prevista pelo
    // dia da semana dela (lib/acao-do-dia.ts) — "Terça é dia de treino 🔥", não um texto fixo
    const previsto = dados.avisos?.[i];
    if (localDia(d) === hoje) {
      if (dados.anotouHoje) continue;
      out.push({
        quando: d,
        title: previsto?.title ?? `Sua sequência de ${dados.dias} ${dados.dias === 1 ? "dia" : "dias"} acaba hoje 🔥`,
        body: previsto?.body ?? `Falta 1 coisa: ${dados.acao}. Leva 10 segundos.`,
      });
    } else {
      out.push({ quando: d, title: previsto?.title ?? "Sua sequência tá te esperando 🔥", body: previsto?.body ?? "Anota 1 coisa do seu dia e ela continua." });
    }
  }
  return out;
}

export async function agendarLembreteSequencia(
  dados: { dias: number; anotouHoje: boolean; acao: string; avisos?: Array<{ title: string; body: string }> },
  opcoes: { hora: number; ligado: boolean },
): Promise<number> {
  if (!opcoes.ligado) { await limparFaixa(BASES.sequencia); return 0; }
  return agendarSerie("sequencia", "/conquistas", planejarLembreteSequencia(dados, opcoes.hora, new Date(), (dia) => diaComAvisoDoTeste(dia)));
}

/* ------------------------------------------------------ remédios (07/09) */

export type RemedioAgendavel = {
  id: string; nome: string; hora: string; tomadoHoje: boolean;
  /** 07/11: último dia desta dose ("AAAA-MM-DD") — depois dele o aviso não existe (lib/remedios, ultimoDiaDaDose) */
  ate?: string;
  /** 07/11: a dose de AMANHÃ já foi marcada (a das 00:00 tomada às 23:50 grava no dia em que acontece) */
  tomadoAmanha?: boolean;
  /** 07/11: momento da 1ª dose do tratamento ("AAAA-MM-DDTHH:MM") — antes dele não há aviso */
  desde?: string;
};

const diaValido = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
/** "2026-11-07T20:00" → ms (ou -Infinity: sem início, vale desde sempre) */
const msDoDesde = (v: unknown): number => {
  const m = typeof v === "string" ? /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(v) : null;
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], 0, 0).getTime() : -Infinity;
};

/** "Ômega 3", "Ômega 3 e Vitamina D", "A, B e C", "A, B, C e mais 2". */
const listarNomes = (nomes: string[]) => {
  const vis = nomes.slice(0, 3);
  const resto = nomes.length - vis.length;
  const base = vis.length <= 1 ? vis.join("") : `${vis.slice(0, -1).join(", ")} e ${vis[vis.length - 1]}`;
  return resto > 0 ? `${base} e mais ${resto}` : base;
};

/**
 * REMÉDIOS — na hora exata de cada um (07/09, avaliação da Play: "adicionem
 * notificação pra tomar remédio").
 *
 * Diferente dos outros diários, o horário aqui é POR ITEM e é o que a pessoa
 * digitou ao cadastrar (08:30, não uma hora cheia da central). Dois remédios
 * às 08:00 viram UM aviso ("Hora do Ômega 3 e Vitamina D") — a regra de um
 * aviso por horário vale aqui como em todo lugar.
 *
 * O aviso de hoje some pra quem já marcou o remédio como tomado. É a única
 * coisa que sabemos com certeza, e "hora do remédio" pra quem acabou de tomar
 * é o caminho mais curto pra pessoa desligar tudo.
 *
 * Ids: BASE + (índice do horário × 100) + (dia à frente). Cada horário
 * distinto ocupa 100 ids, cada dia 1 — cabem 99 horários na faixa de 10.000.
 * A série é limpa e refeita a cada mudança (limparFaixa), então apagar ou
 * editar um remédio nunca deixa aviso órfão no sistema.
 *
 * PURA (recebe `agora`) pra ser testável sem plugin.
 */
export function planejarRemedios(lista: RemedioAgendavel[], agora = new Date()): Planejado[] {
  const hoje = localDia(agora);
  const amanha = localDia(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + 1));
  const porHorario = new Map<string, RemedioAgendavel[]>();
  lista
    .filter((r) => r?.nome && /^\d{1,2}:\d{2}$/.test(r?.hora ?? ""))
    .forEach((r) => porHorario.set(r.hora, [...(porHorario.get(r.hora) ?? []), r]));
  const horarios = [...porHorario.keys()].sort().slice(0, 99);
  const avisos: Planejado[] = [];
  horarios.forEach((hora, idx) => {
    const [h, m] = hora.split(":").map(Number);
    for (let i = 0; i <= HORIZONTE_DIAS; i++) {
      const quando = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + i, h, m, 0, 0);
      if (quando.getTime() <= agora.getTime()) continue;
      const dia = localDia(quando);
      const ehHoje = dia === hoje;
      // (07/11) `ate` aqui é o último dia DESTA dose (lib/remedios, dosesEmVigor): depois dele ela sai do aviso;
      // antes do `desde` (a 1ª dose do tratamento) ela ainda não existe; a de amanhã já marcada também sai
      const nomes = (porHorario.get(hora) ?? [])
        .filter((r) => !(ehHoje && r.tomadoHoje) && !(dia === amanha && r.tomadoAmanha)
          && !(diaValido(r.ate) && dia > r.ate) && quando.getTime() >= msDoDesde(r.desde))
        .map((r) => r.nome);
      if (!nomes.length) continue;
      avisos.push({
        id: BASES.saude + idx * 100 + i,
        quando,
        title: `💊 Hora do ${listarNomes(nomes)}`,
        body: nomes.length === 1
          ? "Marca como tomado no CORE pra baixar o estoque."
          : "Marca cada um no CORE pra baixar o estoque.",
      });
    }
  });
  // (07/11) sem teto fixo: no Android cabe tudo; no iPhone a rodada dá ao remédio as vagas que sobrarem (repartirVagas)
  return avisos.sort((a, b) => a.quando.getTime() - b.quando.getTime());
}

export async function agendarRemedios(lista: RemedioAgendavel[], opcoes: { ligado: boolean }): Promise<number> {
  await limparLegado(800000, "/saude", "💊");
  if (!opcoes.ligado) { await limparFaixa(BASES.saude); return 0; }
  return agendarSerie("saude", "/saude", planejarRemedios(lista));
}

/* ─── Aniversário chegando (11/09, pedido de cliente: "falta 1 dia pra aniversário
   de tal pessoa") ──────────────────────────────────────────────────────────────
   Só a opção na central; nada de aba ou card. Lê as pessoas de Relações
   (`rel-people`, aniversário em YYYY-MM-DD) e avisa na VÉSPERA, na hora
   escolhida, até 60 dias à frente. Um aviso por dia: quem faz aniversário no
   mesmo dia entra junto no texto. Idade fica de fora do aviso de propósito —
   nem todo cadastro tem o ano certo. PURA (recebe `agora`) pra ser testável. */
export type PessoaAgendavel = { nome: string; aniversario: string };

export function planejarAniversarios(pessoas: PessoaAgendavel[], hora = 10, agora = new Date()): Planejado[] {
  const porDia = new Map<string, string[]>();
  for (const p of pessoas) {
    const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(p?.aniversario ?? "");
    if (!m || !p?.nome) continue;
    const mes = Number(m[1]) - 1, dia = Number(m[2]);
    // o próximo aniversário: este ano, ou o que vem se já passou
    for (const ano of [agora.getFullYear(), agora.getFullYear() + 1]) {
      const data = new Date(ano, mes, dia, hora, 0, 0, 0);
      if (data.getMonth() !== mes) continue; // 29/02 em ano comum: pula
      const vespera = new Date(data.getTime() - 24 * 3600e3);
      if (vespera.getTime() <= agora.getTime()) continue;
      if (vespera.getTime() - agora.getTime() > 60 * 24 * 3600e3) continue;
      const chave = vespera.toISOString();
      porDia.set(chave, [...(porDia.get(chave) ?? []), p.nome.trim()]);
      break;
    }
  }
  return [...porDia.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([chave, nomes]) => ({
      quando: new Date(chave),
      title: nomes.length === 1 ? `🎂 Amanhã é aniversário de ${nomes[0]}` : `🎂 Amanhã tem ${nomes.length} aniversários`,
      body: nomes.length === 1
        ? "Manda uma mensagem ou marca alguma coisa. Está em Relações."
        : `${nomes.slice(0, 3).join(", ")}${nomes.length > 3 ? ` e mais ${nomes.length - 3}` : ""}. Está em Relações.`,
    }));
}

export async function agendarAniversarios(pessoas: PessoaAgendavel[], opcoes: { hora?: number; ligado: boolean }): Promise<number> {
  await limparLegado(900000, "/relacionamentos", "🎂");
  if (!opcoes.ligado) { await limparFaixa(BASES.aniversario); return 0; }
  const hora = Number.isInteger(opcoes.hora) ? (opcoes.hora as number) : 10;
  return agendarSerie("aniversario", "/relacionamentos", planejarAniversarios(pessoas, hora));
}

/* ─── Manutenção da casa (11/09, mesmo pedido: "em casa se botar alguma
   manutenção... tá vencendo") ─────────────────────────────────────────────────
   Lê as tarefas de Casa (`casa-maint-tasks`: última vez feita + frequência em
   meses). Avisa NO DIA em que vence, na hora escolhida, até 60 dias à frente;
   o que já está vencido avisa uma vez, amanhã. Tarefa nunca feita não tem
   vencimento — fica de fora. Um aviso por dia, tarefas do mesmo dia juntas. */
export type ManutencaoAgendavel = { tarefa: string; ultimaVez: string; frequenciaMeses: number };

export function planejarManutencao(tarefas: ManutencaoAgendavel[], hora = 10, agora = new Date()): Planejado[] {
  const porDia = new Map<string, string[]>();
  const amanha = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + 1, hora, 0, 0, 0);
  for (const t of tarefas) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t?.ultimaVez ?? "");
    const meses = Number(t?.frequenciaMeses);
    if (!m || !t?.tarefa || !Number.isInteger(meses) || meses < 1) continue;
    // (26/09) dia limitado ao fim do mês-alvo: 31/08 + 1 mês vence 30/09, não
    // 01/10 (o `new Date` transbordava) — a mesma conta da tela de Casa.
    const alvo = new Date(Number(m[1]), Number(m[2]) - 1 + meses, 1);
    const ultimoDia = new Date(alvo.getFullYear(), alvo.getMonth() + 1, 0).getDate();
    const vence = new Date(alvo.getFullYear(), alvo.getMonth(), Math.min(Number(m[3]), ultimoDia), hora, 0, 0, 0);
    // vencida (ou vence hoje e a hora passou): um único lembrete, amanhã
    const quando = vence.getTime() <= agora.getTime() ? amanha : vence;
    if (quando.getTime() - agora.getTime() > 60 * 24 * 3600e3) continue;
    const chave = quando.toISOString();
    porDia.set(chave, [...(porDia.get(chave) ?? []), t.tarefa.trim()]);
  }
  return [...porDia.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([chave, nomes]) => ({
      quando: new Date(chave),
      title: nomes.length === 1 ? `🔧 Manutenção: ${nomes[0]}` : `🔧 ${nomes.length} manutenções da casa`,
      body: nomes.length === 1
        ? "Chegou a hora. Marca como feita em Casa e o próximo prazo se ajusta."
        : `${nomes.slice(0, 3).join(", ")}${nomes.length > 3 ? ` e mais ${nomes.length - 3}` : ""}. Marca como feitas em Casa.`,
    }));
}

export async function agendarManutencao(tarefas: ManutencaoAgendavel[], opcoes: { hora?: number; ligado: boolean }): Promise<number> {
  if (!opcoes.ligado) { await limparFaixa(BASES.casa); return 0; }
  const hora = Number.isInteger(opcoes.hora) ? (opcoes.hora as number) : 10;
  return agendarSerie("casa", "/casa", planejarManutencao(tarefas, hora));
}

/* ─── Compromissos com hora (22/09, dois chamados: "médico dia 29 às 9h, me
   avisar antes" e "jiu-jitsu seg/qua/sex, o app me lembra?") ─────────────────
   A conta mora em lib/compromissos (pura): um aviso por ocorrência, na
   antecedência escolhida em cada compromisso, com id explícito na faixa —
   dois compromissos no mesmo dia não podem dividir o id "BASE + MMDD". O
   toque abre a aba Meu mês da Rotina. */
export async function agendarCompromissos(lista: Compromisso[], opcoes: { ligado: boolean }): Promise<number> {
  if (!opcoes.ligado) { await limparFaixa(BASES.compromisso); return 0; }
  return agendarSerie("compromisso", "/rotina?aba=mes", planejarCompromissos(lista, BASES.compromisso));
}

/* ─── Tarefa de hoje com horário (28/09, três chamados: "notificar na hora do
   remédio, da água, das tarefas daquele horário", "tarefas com lembrete" e
   "pôr alarme e descrever mais coisas, ali em tarefas de hoje") ──────────────
   O MESMO sistema dos compromissos: a conta mora em lib/tarefas (pura), um
   aviso por tarefa pendente na antecedência escolhida, id explícito na faixa
   própria. Marcar como feita muda o dado → o useLembretes reagenda → a série
   é limpa e refeita sem ela, e o aviso pendente daquela tarefa some. O toque
   abre o módulo onde a lista mora (Rotina ou Carreira). */
export async function agendarTarefas(lista: TarefaAgendavel[], opcoes: { ligado: boolean }): Promise<number> {
  if (!opcoes.ligado) { await limparFaixa(BASES.tarefa); return 0; }
  return agendarSerie("tarefa", "/rotina", planejarTarefas(lista, BASES.tarefa));
}

/* ─── Cuidados do pet (29/09, módulo Pet refeito) ──────────────────────────────
   A conta mora em lib/pet-avisos (pura): no dia (e na véspera, se é coisa de
   marcar na clínica) da vacina, do vermífugo, do antipulgas, da consulta; o
   remédio na hora de cada dose. Nasce desligado; marcar como feito muda o
   dado → o useLembretes reagenda → o aviso some. */
export async function agendarPet(dados: DadosDosAvisosPet): Promise<number> {
  const { algumLigadoPet, planejarAvisosPet } = await import("./pet-avisos");
  if (!algumLigadoPet(dados.prefs)) { await limparFaixa(BASES.pet); return 0; }
  return agendarSerie("pet", "/pet", planejarAvisosPet(dados, BASES.pet));
}

/* ─── Consulta médica (13/10, chamado: "o app não me avisa da consulta") ───────
   A conta mora em lib/consulta-avisos (pura): véspera às 19h e 2 h antes (só
   com horário). Nasce LIGADO como os remédios; editar a data ou apagar a
   consulta muda o dado → o useLembretes reagenda → a série é refeita. O toque
   abre o LOG MÉDICO de Saúde. */
export async function agendarConsultas(lista: ConsultaAgendavel[], opcoes: { ligado: boolean }): Promise<number> {
  if (!opcoes.ligado) { await limparFaixa(BASES.consulta); return 0; }
  const { planejarAvisosConsulta } = await import("./consulta-avisos");
  return agendarSerie("consulta", "/saude?aba=log", planejarAvisosConsulta(lista, BASES.consulta));
}

/* ─── Relações: parabéns no dia e manter contato (29/09, Onda 1) ─────────────
   A conta mora em lib/relacoes-lembrete (pura). Os dois nascem desligados e
   se ligam na própria Relações (chave `rel-lembrete-prefs`). Registrar a
   conversa ("Falei hoje") muda o dado → o useLembretes reagenda → o aviso
   daquela pessoa sai. O toque abre Relações. */
export async function agendarRelacoes(dados: DadosDasRelacoes): Promise<number> {
  const { algumLembreteRelacoes, planejarRelacoes } = await import("./relacoes-lembrete");
  if (!algumLembreteRelacoes(dados.prefs)) { await limparFaixa(BASES.relacoes); return 0; }
  return agendarSerie("relacoes", "/relacionamentos", planejarRelacoes(dados, BASES.relacoes));
}

/* ─── Skincare de manhã e de noite (28/09, protótipo da Beleza: lembrete é o
   pedido funcional mais repetido nas avaliações de apps de pele) ─────────────
   A conta mora em lib/beleza-lembrete (pura): um aviso por período ligado, na
   hora escolhida, com os passos que a agenda da rotina diz pra aquele dia da
   semana. Marcar os passos de hoje muda o dado → o useLembretes reagenda → o
   aviso de hoje some. O toque abre a Beleza. */
export async function agendarSkincare(dados: DadosDoSkincare): Promise<number> {
  const { algumLigado, planejarSkincare } = await import("./beleza-lembrete");
  if (!algumLigado(dados.prefs)) { await limparFaixa(BASES.beleza); return 0; }
  return agendarSerie("beleza", "/beleza", planejarSkincare(dados, BASES.beleza));
}

/* ─── Cabelo: dia de lavar e véspera (28/09, Onda 1 da Beleza) ───────────────
   A conta mora em lib/beleza-cabelo (pura): a agenda do cronograma nos próximos
   10 dias, com a etapa da vez (a R espera 15 dias). FEITO muda a fila → muda a
   agenda → o reagendador refaz a série. O toque abre a aba CABELO. */
export async function agendarCabelo(dados: DadosDoCabelo): Promise<number> {
  const { lembreteCabeloLigado, planejarCabelo } = await import("./beleza-cabelo");
  if (!dados.plano || !lembreteCabeloLigado(dados.prefs)) { await limparFaixa(BASES.cabelo); return 0; }
  return agendarSerie("cabelo", "/beleza?aba=cabelo", planejarCabelo(dados, BASES.cabelo));
}

/* ─── Cuidados sem horário marcado (28/09, Onda 1 da Beleza) ─────────────────
   Um aviso por cuidado com o aviso LIGADO (nasce desligado), N dias antes da
   próxima data, às 09:00. Com horário marcado quem avisa é o compromisso da
   Rotina (faixa dos compromissos) — aqui não duplica. */
export async function agendarCuidados(lista: Cuidado[]): Promise<number> {
  const { algumAvisoDeCuidado, planejarCuidados } = await import("./beleza-cuidados");
  if (!algumAvisoDeCuidado(lista)) { await limparFaixa(BASES.cuidados); return 0; }
  return agendarSerie("cuidados", "/beleza?aba=cuidados", planejarCuidados(lista, BASES.cuidados));
}

/* ─── Validade dos produtos (28/09, Onda 1 da Beleza) ────────────────────────
   Nasce DESLIGADO. Ligado: 7 dias antes da data que vence primeiro (impressa ou
   depois de aberto), às 09:00. Toque abre MEUS PRODUTOS. */
export async function agendarValidade(produtos: ProdutoMeu[], prefs: LembreteValidade): Promise<number> {
  if (!prefs.ligado) { await limparFaixa(BASES.validade); return 0; }
  const { planejarValidade } = await import("./beleza-produtos");
  return agendarSerie("validade", "/beleza?aba=produtos", planejarValidade(produtos, prefs, BASES.validade));
}

/** De qual lembrete é este id — a faixa é a única marca que sobrevive no sistema. */
const tipoDoId = (id: number): TipoDeLembrete => {
  const achado = (Object.keys(BASES) as TipoDeLembrete[]).find(
    (t) => id >= BASES[t] && id < BASES[t] + 10000,
  );
  return achado ?? "outro";
};

/** Tudo o que está agendado — usado pela tela de ajustes e pelos testes. */
export async function listarAgendados(): Promise<
  { id: number; title: string; at?: string; tipo: TipoDeLembrete }[]
> {
  const p = await plugin();
  if (!p) return [];
  const { LN } = p;
  try {
    const pendentes = await LN.getPending();
    return (pendentes.notifications ?? []).map((n) => ({
      id: n.id,
      title: n.title ?? "",
      at: (n.schedule as { at?: Date } | undefined)?.at?.toISOString?.(),
      tipo: tipoDoId(n.id),
    }));
  } catch {
    return [];
  }
}

/** Desliga tudo — usado quando a pessoa recusa ou desativa nos ajustes. */
export async function cancelarTudo(): Promise<void> {
  const p = await plugin();
  if (!p) return;
  const { LN } = p;
  try {
    const p = await LN.getPending();
    if (p.notifications?.length) {
      await LN.cancel({ notifications: p.notifications.map((n) => ({ id: n.id })) });
    }
  } catch { /* nada pendente */ }
}

/** Abre o módulo certo quando a pessoa toca no aviso. */
export async function ligarToqueNaNotificacao(navegar: (rota: string) => void): Promise<() => void> {
  const p = await plugin();
  if (!p) return () => {};
  const { LN } = p;
  try {
    const ouvinte = await LN.addListener("localNotificationActionPerformed", (evento) => {
      const rota = (evento.notification?.extra as { rota?: string } | undefined)?.rota;
      // 02/09: até aqui o toque não deixava rastro — impossível saber se
      // alguma notificação trazia alguém de volta.
      const id = evento.notification?.id ?? null;
      // 03/10: o TIPO vai junto (pela faixa do id ou pelo `extra.tipo`) — "qual
      // notificação traz alguém de volta?" era irrespondível só com o id.
      const extra = (evento.notification?.extra ?? undefined) as { tipo?: string; em?: string } | undefined;
      trackEvent("notif_toque", { id, rota: rota ?? null, tipo: id === null ? "outro" : tipoDoAviso(id, extra), em: extra?.em ?? null });
      // 04/09: tocou na de 2h → a da manhã seguinte não precisa mais existir
      if (id === BASE_RESGATE + 1) { void LN.cancel({ notifications: [{ id: BASE_RESGATE + 2 }] }).catch(() => { /* noop */ }); }
      if (rota) navegar(rota);
    });
    // Revisão 02/09: quem registra tem que poder REMOVER — o App.tsx
    // reinstalava o ouvinte a cada navegação e o toque navegava (e agora
    // contava) N vezes.
    return () => { void ouvinte.remove(); };
  } catch { return () => {}; /* sem listener, o toque só abre o app */ }
}

/* ------------------------------------------------------ resgate do paywall */

const BASE_RESGATE = 700000;

/**
 * RESGATE DE QUEM ABANDONOU O PAYWALL (14/08).
 *
 * Todo dia ~120 pessoas veem a oferta no app e saem sem comprar — e não
 * recebem MAIS NADA: o cadastro é pós-compra, então não há e-mail. Mas há
 * algo melhor que e-mail: o app instalado. Estas duas notificações locais
 * (2h e 24h depois) são o único canal de volta que existe.
 *
 * Regras:
 *  - SÓ agenda se a permissão JÁ foi dada. Pedir permissão na cara do
 *    paywall trocaria conversão por notificação — nunca.
 *  - Reentrar no paywall REAGENDA (limparFaixa primeiro): a régua conta a
 *    partir da última vez que a pessoa viu a oferta.
 *  - Quem paga tem tudo cancelado na hora (PaywallFlow chama o cancelar nos
 *    dois desfechos de compra) — notificação de venda depois de vender é o
 *    jeito mais rápido de virar spam.
 *  - Copy sem pressão falsa: preço real, garantia real, zero "última chance".
 */
/**
 * A 2ª notificação cai na PRÓXIMA MANHÃ (09:30), não "24h depois" (04/09).
 * Medido: 26% dos abandonos do paywall são entre 21h e 5h, então "+24h"
 * caía de madrugada; o retorno espontâneo pica às 10h e 22 das 26 compras
 * na volta são entre 8h e 16h. Se a próxima 09:30 estiver a menos de 12h,
 * vai pra manhã seguinte (a de 2h já cobre o curto prazo).
 */
export function proximaManha(agora: Date): Date {
  const alvo = new Date(agora);
  alvo.setHours(9, 30, 0, 0);
  while (alvo.getTime() - agora.getTime() < 12 * 3600_000) alvo.setDate(alvo.getDate() + 1);
  return alvo;
}

/**
 * Copy da régua (04/09): NUNCA abre com preço — a versão com "R$ 97,90 uma
 * vez só" disparou pra 148 pessoas e rendeu 0 toques em pagar. E é segmentada:
 * quem TOCOU em pagar e não fechou (compra 1,6% na volta) recebe "reservado";
 * quem só viu (0,17%) recebe "ficou salvo".
 */
export function copyDoResgate(nomeArea: string | null | undefined, tocou: boolean, plano?: "vitalicio" | "mensal") {
  const daArea = nomeArea ? ` de ${nomeArea}` : "";
  // 20/09: sem plano dito, o texto é neutro — o padrão silencioso era
  // "vitalício", e no iPhone o plano longo virou assinatura anual.
  const oPlano = plano === "mensal" ? "Seu mês de CORE" : plano === "vitalicio" ? "Seu CORE vitalício" : "Seu plano do CORE";
  return {
    agora: tocou
      ? { title: `${oPlano} ficou reservado`, body: `Seu plano${daArea} está montado te esperando. É um toque pra abrir de novo.` }
      : { title: `Seu plano${daArea} ficou salvo`, body: "Tudo que você montou continua aqui. É só abrir e continuar de onde parou." },
    manha: tocou
      ? { title: "Ainda dá tempo de começar hoje", body: `${oPlano} continua reservado, do jeito que você deixou.` }
      : { title: "Ainda dá tempo de começar hoje", body: `Seu plano${daArea} te espera do jeito que você deixou.` },
  };
}

export async function agendarResgateDoPlano(
  nomeArea?: string | null,
  opts: { area?: string | null; tocou?: boolean; plano?: "vitalicio" | "mensal" } = {},
): Promise<void> {
  const p = await plugin();
  if (!p) return;
  if (!(await temPermissao())) return;
  await garantirCanal();
  await limparFaixa(BASE_RESGATE);
  const { LN } = p;
  const tocou = opts.tocou === true;
  const copy = copyDoResgate(nomeArea, tocou, opts.plano);
  const agora = new Date();
  const avisos = [
    { id: BASE_RESGATE + 1, at: new Date(agora.getTime() + 2 * 3600_000), ...copy.agora },
    { id: BASE_RESGATE + 2, at: proximaManha(agora), ...copy.manha },
  ];
  // 04/09: até aqui "quantas foram armadas" era estimativa — agora é evento.
  trackEvent("notif_resgate_armada", { area: opts.area ?? null, tocou, plano: opts.plano ?? null, manha_em_h: Math.round((avisos[1].at.getTime() - agora.getTime()) / 3600e3) });
  try {
    await LN.schedule({
      notifications: avisos.map((a) => ({
        id: a.id,
        title: a.title,
        body: a.body,
        schedule: { at: a.at, allowWhileIdle: true },
        channelId: CANAL,
        smallIcon: ICONE,
        iconColor: COR_MARCA,
        extra: { rota: "/app?step=offer" },
      })),
    });
  } catch { /* agendar aviso nunca pode quebrar o paywall */ }
}

export async function cancelarResgateDoPlano(): Promise<void> {
  await limparFaixa(BASE_RESGATE);
}

/* -------------------------------------- lembrete do teste grátis da loja */

/*
 * O LEMBRETE "ACABA AMANHÃ" do iPhone (20/09, ids 910000+) SAIU em 24/09 por
 * ordem do dono (os 6 primeiros testes que venceram cancelaram, 5 com o aviso
 * armado) — e VOLTOU em 01/10, por dado: as turmas SEM a promessa pioraram
 * (1.0.6: renovação ligada 44% × 56% com a promessa; cancelamento 84% × 43–47%
 * na turma de 26/09). A faixa 910000 fica reservada (avisos de builds ≤ 1.0.5
 * podem ter sobrado no aparelho); a versão nova mora em 920000.
 *
 * COMO FUNCIONA (01/10):
 *  - `pedirLembreteDoTeste` é chamada logo depois da compra em teste (PaywallIOS
 *    e gate): guarda o PEDIDO (`core-lembrete-teste`: fim do teste + preço) e,
 *    se a permissão de notificação já foi dada, agenda na hora. Sem permissão,
 *    NÃO abre diálogo nenhum entre a folha e o cadastro — a Missão dos 3 dias
 *    (B1) já pede a permissão no momento certo e chama `armarLembreteDoTeste
 *    SePuder`, que agenda o que ficou pendente.
 *  - `conferirTrialCartao` (boot, revenuecat.ts) sincroniza com a verdade do
 *    RevenueCat: fim REAL do teste → reagenda; teste cancelado (willRenew
 *    false) ou já virou cobrança → desarma. O aviso nunca chega pra quem
 *    cancelou nem depois de cobrar.
 *  - Horário: 36 h antes do fim, puxado pra 9h–20h30 do MESMO dia (sempre
 *    entre 24 h e 48 h antes do fim — a Apple exige cancelar com 24 h de
 *    antecedência; depois das 48 h "amanhã" seria mentira). Fuso do aparelho.
 *  - 16/10 (1.0.16): o TEXTO deixou de falar do fim do teste — virou aviso de
 *    uso (ver copyDoLembreteDoTeste). Horário e armar/desarmar ficam iguais.
 */
const BASE_LEMBRETE_TESTE = 920000;
// a chave (`core-lembrete-teste`) mora em lib/teste-da-loja: as boas-vindas da missão leem os dias do teste dela

/** O pedido do aviso (guardado no aparelho, `core-lembrete-teste`):
 *  · `inicioMs` (1.0.16): quando o teste começou (a compra) — é dele que sai o dia prometido no paywall;
 *  · `hora`: a hora (min desde 0h) que valeu no 1º agendamento — reabrir o app no dia seguinte não muda a hora;
 *  · `agendadoPara`: quando o aviso foi marcado pra tocar (ISO). Passou dessa hora = o aviso já saiu: nunca
 *    mais é refeito (antes, reabrir o app no dia prometido re-agendava pra "daqui a 10 min" — um 2º aviso);
 *  · `seq`: o lembrete da sequência (central de avisos) no último agendamento com o dado da conta — quem rearma
 *    sem a conta (o boot da loja) não desfaz a regra de não empilhar à noite;
 *  · `ass`: a assinatura do último agendamento (hora + texto + destino) — reabrir não re-agenda igual. */
export type PedidoDeLembreteDoTeste = { fimMs: number; precoAno: string; inicioMs?: number; hora?: number; agendadoPara?: string; seq?: { ligada: boolean; hora: number; manha?: number | null }; ass?: string };

/*
 * 1.0.16 (desenho 8, seção 4.6 — e defeitos 11 e 12): O AVISO CUMPRE A PROMESSA DO PAYWALL.
 *  - DIA: o paywall diz "Dia 2 (DD/MM) · a gente te avisa" (PaywallIOS.diaDoAviso = o dia da compra + N−2,
 *    N = dias do teste). O aviso sai NESSE dia do calendário — contado do início do teste e dos dias inteiros
 *    do teste (não de fim − 36 h: quem começava à tarde recebia na manhã do dia 3, 1 dia depois do prometido;
 *    nem de fim − 48 h cru: um fim da loja uns segundos antes das 72 h jogava o aviso pro dia 1).
 *  - HORA: a dela — a combinada no "Plano de amanhã"; senão a hora da 1ª abertura do dia em que o aviso foi
 *    armado (fica guardada: abrir o app no dia 2 de manhã não puxa o aviso pra "agora"), entre 09:00 e 20:30;
 *    nunca menos de 6 h depois do início nem menos de 24 h antes do fim. Com o lembrete da SEQUÊNCIA ligado
 *    (opt-in, à noite), o aviso não vai pra noite junto dele: vai pra hora de uso dela (ver horaSemEmpilhar).
 *  - Armado tarde (a permissão veio depois, e o aviso nunca tinha sido marcado): ainda vale se ainda é o dia
 *    prometido e falta ≥ 24 h — sai em 10 min, numa hora decente. Já marcado uma vez: nunca "em 10 min".
 */
export const DIA_MS = 24 * 3600e3;
export const HORA_MIN_AVISO = 9 * 60;
export const HORA_MAX_AVISO = 20 * 60 + 30;
const somarDiasLocal = (dia: string, n: number): string => {
  const [y, m, d] = dia.split("-").map(Number);
  return localDayKey(new Date(y, m - 1, d + n, 12, 0, 0, 0));
};
/** O dia (local, YYYY-MM-DD) que o paywall prometeu: o dia do início + (dias do teste − 2). Sem início
 *  (pedido de build antiga) ou teste < 3 dias: o dia de (fim − 48 h). */
export function diaDoAvisoDoTeste(fimMs: number, inicioMs?: number | null): string {
  // 1.0.21 modo 1.0.12: o dia do aviso é o da 1.0.12 (fim − 36 h, puxado pra 9h–20h30) — ver quandoLembrarDoTeste1012
  if (modo1012()) return localDayKey(alvoDoTeste1012(fimMs));
  if (inicioMs && fimMs > inicioMs) {
    const dias = Math.round((fimMs - inicioMs) / DIA_MS);
    if (dias >= 3) return somarDiasLocal(localDayKey(new Date(inicioMs)), dias - 2);
  }
  return localDayKey(new Date(fimMs - 2 * DIA_MS));
}

/**
 * 1.0.21 MODO 1.0.12 (dono 27/10: "o lembrete 'seu teste acaba amanhã' agendado como na 1.0.12"): a regra da 1.0.12
 * (c86bdb25, lib/notificacoes) — fim do teste − 36 h, puxado pra 9h00 (cedo) ou 20h30 (tarde). Teste de 3 dias começado
 * às 16h do dia 1 → dia 3 às 9h ("acaba amanhã" de verdade: o teste acaba no dia 4 às 16h). Armado tarde: em 10 min, se
 * ainda faltam ≥ 24 h e não é de noite. O texto continua o de hoje (sem "cancele"/"24 h antes").
 */
function alvoDoTeste1012(fimMs: number): Date {
  const alvo = new Date(fimMs - 36 * 3600e3);
  if (alvo.getHours() < 9) alvo.setHours(9, 0, 0, 0);
  else if (alvo.getHours() >= 21 || (alvo.getHours() === 20 && alvo.getMinutes() > 30)) alvo.setHours(20, 30, 0, 0);
  return alvo;
}
export function quandoLembrarDoTeste1012(fimMs: number, agora = Date.now(), semAtraso = false): Date | null {
  const alvo = alvoDoTeste1012(fimMs);
  if (alvo.getTime() > agora + 60e3) return alvo;
  if (semAtraso) return null;
  const logo = new Date(agora + 10 * 60e3);
  if (fimMs - logo.getTime() < 24 * 3600e3) return null;
  if (logo.getHours() < 9) { logo.setHours(9, 0, 0, 0); if (fimMs - logo.getTime() < 24 * 3600e3) return null; }
  else if (logo.getHours() >= 21 || (logo.getHours() === 20 && logo.getMinutes() > 30)) return null;
  return logo;
}

export function quandoLembrarDoTeste(fimMs: number, agora = Date.now(), opts: { horaMin?: number | null; inicioMs?: number | null; semAtraso?: boolean } = {}): Date | null {
  if (modo1012()) return quandoLembrarDoTeste1012(fimMs, agora, !!opts.semAtraso);
  const dia = diaDoAvisoDoTeste(fimMs, opts.inicioMs);
  const [y, m, d] = dia.split("-").map(Number);
  const hora = Math.min(HORA_MAX_AVISO, Math.max(HORA_MIN_AVISO, Math.round(opts.horaMin ?? 12 * 60)));
  const alvo = new Date(y, m - 1, d, Math.floor(hora / 60), hora % 60, 0, 0);
  const cedo = (opts.inicioMs ?? 0) + 6 * 3600e3;
  const tarde = fimMs - DIA_MS;
  const valeNoDia = (t: Date) => localDayKey(t) === dia && t.getTime() >= cedo && t.getTime() <= tarde
    && t.getHours() * 60 + t.getMinutes() >= HORA_MIN_AVISO && t.getHours() * 60 + t.getMinutes() <= HORA_MAX_AVISO;
  // o início cedo demais empurra pra 6 h depois (ainda no dia prometido, ainda na faixa)
  if (alvo.getTime() < cedo) alvo.setTime(cedo);
  if (alvo.getTime() > agora + 60e3 && valeNoDia(alvo)) return alvo;
  if (opts.semAtraso) return null;
  // armado tarde: ainda no dia prometido, dentro da faixa e com ≥ 24 h até o fim → em 10 min
  const logo = new Date(agora + 10 * 60e3);
  if (valeNoDia(logo)) return logo;
  if (logo.getTime() < new Date(y, m - 1, d, 9, 0).getTime()) {
    const nove = new Date(y, m - 1, d, 9, 0, 0, 0);
    if (nove.getTime() >= cedo && valeNoDia(nove)) return nove;
  }
  return null;
}

/**
 * 1 AVISO POR VEZ À NOITE (contrato com as Conquistas, 16/10): o lembrete da SEQUÊNCIA ("sua sequência acaba
 * hoje", opt-in, `prefs.sequencia`, 20h por padrão) já toca à noite. Com ele ligado, o aviso de teste do dia
 * (920001 / 930001) que cairia à noite (18h+) junto dele, ou a menos de 2 h dele, vai pra HORA DE USO dela (a
 * 1ª abertura do dia) — e, se ela também for à noite ou colada no da sequência, pro meio-dia. Sem o lembrete
 * da sequência ligado: a hora de sempre. Pura.
 */
export const NOITE_MIN = 18 * 60;
/* 17/10 (1.0.16, regra do dono): o aviso de teste também NÃO EMPILHA com o lembrete de manhã da Rotina (opt-in do
 * "Rotina pronta em 3 toques", faixa 1820000, 15 min depois de acordar): a menos de 2 h dele, vai pra hora de uso
 * dela, senão meio-dia (ou 15h, se o de manhã for perto do meio-dia). `manha` = minutos desde 0h, ou null (desligado). */
export function horaSemEmpilhar(hora: number | null, s: { ligada: boolean; hora: number; horaDeUso: number | null; manha?: number | null }): number | null {
  const manha = typeof s.manha === "number" ? s.manha : null;
  if (!s.ligada && manha === null) return hora;
  const seq = s.hora * 60;
  const comSequencia = (h: number) => s.ligada && (Math.abs(h - seq) < 120 || (h >= NOITE_MIN && seq >= NOITE_MIN));
  const comManha = (h: number) => manha !== null && Math.abs(h - manha) < 120;
  const empilha = (h: number) => comSequencia(h) || comManha(h);
  const h = hora ?? 12 * 60;
  if (!empilha(h)) return hora;
  for (const c of [s.horaDeUso, 12 * 60, 15 * 60]) if (c !== null && c !== undefined && !empilha(c)) return c;
  return 12 * 60;
}
/** O lembrete da sequência (prefs da central), o de manhã da Rotina (se ligado) e a hora de uso de hoje, prontos
 *  pro `horaSemEmpilhar`. */
export function sequenciaDosAvisos(get?: LeitorDia2): { ligada: boolean; hora: number; horaDeUso: number | null; manha: number | null } {
  let prefs = lerPrefs(null);
  try { prefs = lerPrefs(get?.(CHAVE_PREFS, null)); } catch { /* sem conta: o padrão (desligado) */ }
  let manha: number | null = null;
  try {
    const r = lerLembreteRotinaManha(get?.(CHAVE_LEMBRETE_ROTINA_MANHA, null));
    if (r.ligado) { const [hh, mm] = r.hora.split(":").map(Number); manha = hh * 60 + mm; }
  } catch { manha = null; }
  return { ligada: prefs.sequencia, hora: prefs.horaSequencia, horaDeUso: lerDia2()?.abertura?.min ?? null, manha };
}

/* 17/10 (1.0.16, regra do dono): NO MÁXIMO 1 AVISO DE TESTE POR DIA, CONTANDO O DA SEQUÊNCIA. O lembrete da sequência
 * (opt-in, à noite) cede o dia em que o aviso do teste (920001) ou o lembrete diário (930001) tocam — quem chega
 * primeiro no agendador não importa: o planejamento da sequência pula esses dias, e marcar um aviso de teste num dia
 * tira dali o da sequência que já estava marcado. */
export function diaComAvisoDoTeste(dia: string, agora = Date.now()): boolean {
  try {
    if (avisoDoTesteNoDia(dia, agora)) return true;
    const q = lerDia2()?.ultimo?.quando;
    return !!q && Date.parse(q) > agora && localDayKey(new Date(q)) === dia;
  } catch { return false; }
}
/** Tira o lembrete da sequência já marcado NESTE dia (o aviso de teste acabou de ficar com ele). */
async function cederSequenciaNoDia(dia: string): Promise<void> {
  const plug = await plugin();
  if (!plug) return;
  try {
    const pendentes = (await plug.LN.getPending()).notifications ?? [];
    const doDia = pendentes.filter((n) => {
      if (n.id < BASES.sequencia || n.id >= BASES.sequencia + 10000) return false;
      const at = (n.schedule as { at?: Date | string } | undefined)?.at;
      return !!at && localDayKey(new Date(at)) === dia;
    });
    if (doDia.length) await plug.LN.cancel({ notifications: doDia.map((n) => ({ id: n.id })) });
  } catch { /* sem lista de pendentes: o próximo planejamento da sequência resolve */ }
}

/*
 * O TEXTO (dono 16/10: nada de cancelar, preço nem "a Apple cobra antes"; o paywall promete "a gente te
 * avisa" e "Nada é cobrado sem aviso" — ESTE é o aviso, então ele diz que o teste termina e que o plano
 * começa, e em vez de empurrar a saída lembra o que a pessoa montou e chama pra dose do dia):
 *   "Seu teste grátis termina amanhã" · "Seu plano anual começa sozinho e tudo que você montou fica com
 *   você. Hoje: 📅 Rotina — 1 hábito, 20 s." (sem dose: "…Hoje dá pra gastar até R$ X." ou só "…com você.")
 * O toque abre o módulo da dose de hoje (ou a Home) — NUNCA /planos.
 */
export interface ContextoDoAviso { modulo?: ModuloDaMissao | null; porDia?: number | null; /** a dose de hoje (1..3): a 1ª é o quiz; as outras, a guiada simples */ n?: number }
export function copyDoLembreteDoTeste(c: ContextoDoAviso = {}) {
  const base = "Seu plano anual começa sozinho e tudo que você montou fica com você.";
  let resto = "";
  if (c.modulo) { const cfg = MODULOS_DA_MISSAO[c.modulo]; resto = ` Hoje: ${cfg.emoji} ${cfg.nome} — ${doseCurta(c.modulo, c.n ?? 2).texto}.`; }
  else if (c.porDia && c.porDia > 0) resto = ` Hoje dá pra gastar até R$ ${reaisInteiros(c.porDia)}.`;
  return { title: "Seu teste grátis termina amanhã", body: base + resto };
}
const reaisInteiros = (n: number): string => Math.floor(n).toLocaleString("pt-BR");

/** A dose da missão (braço A) no dia do aviso, se houver — lida da missão NOVA (missao-doses), não da antiga. */
export function doseNoDiaDoAviso(dia: string, hojeDia: string = localDayKey()): ModuloDaMissao | null {
  const m = lerMissao();
  if (!m || !ehUmPorDia(m)) return null;
  if (dia === hojeDia) return doseDeHojeDevida(m, hojeDia) ? passoPendente(m)?.modulo ?? null : null;
  if (!m.boasVindas || m.explorou || missaoCumpridaDoses(m) || diaDaMissaoDoses(m, dia) > DIA_FIM_DA_MISSAO) return null;
  return passoPendente(m)?.modulo ?? null;
}

const lerPedidoDeLembrete = (): PedidoDeLembreteDoTeste | null => {
  try {
    const p = JSON.parse(localStorage.getItem(CHAVE_LEMBRETE_TESTE) ?? "null") as PedidoDeLembreteDoTeste | null;
    return p && typeof p.fimMs === "number" && typeof p.precoAno === "string" ? p : null;
  } catch { return null; }
};
const guardarPedidoDeLembrete = (p: PedidoDeLembreteDoTeste | null): void => {
  try { if (p) localStorage.setItem(CHAVE_LEMBRETE_TESTE, JSON.stringify(p)); else localStorage.removeItem(CHAVE_LEMBRETE_TESTE); } catch { /* noop */ }
};
/** Pra teste e pro Meu acesso: o pedido pendente/armado, se houver. */
export const pedidoDeLembreteDoTeste = (): PedidoDeLembreteDoTeste | null => lerPedidoDeLembrete();

/** A hora do aviso: a combinada no "Plano de amanhã" (vale a escolha mais nova); senão a do 1º agendamento;
 *  senão a 1ª abertura de hoje; e sem empilhar com o lembrete da sequência à noite. */
function horaDoAviso(p: PedidoDeLembreteDoTeste, get?: LeitorDia2): number | null {
  const e = lerDia2();
  const escolhida = typeof e?.horaEscolhida === "number" ? e.horaEscolhida : null;
  const s = get || !p.seq ? sequenciaDosAvisos(get) : { ...p.seq, horaDeUso: e?.abertura?.min ?? null };
  return horaSemEmpilhar(escolhida ?? p.hora ?? e?.abertura?.min ?? null, s);
}

/** O aviso já tocou? (foi marcado pra uma hora que já passou) */
const avisoJaSaiu = (p: PedidoDeLembreteDoTeste, agora: number): boolean => !!p.agendadoPara && Date.parse(p.agendadoPara) <= agora;

/** Quando o aviso deste pedido toca (ou null): já marcado → nunca "em 10 min" (e, sem hora válida nova, fica a marcada). */
function quandoDoPedido(p: PedidoDeLembreteDoTeste, agora: number, get?: LeitorDia2): Date | null {
  const horaMin = horaDoAviso(p, get);
  if (p.agendadoPara) {
    const novo = quandoLembrarDoTeste(p.fimMs, agora, { horaMin, inicioMs: p.inicioMs, semAtraso: true });
    return novo ?? new Date(p.agendadoPara);
  }
  return quandoLembrarDoTeste(p.fimMs, agora, { horaMin, inicioMs: p.inicioMs });
}

/** O 920001 vai sair neste dia? (o lembrete diário 930001 cede o dia: 1 notificação de teste por dia) */
export function avisoDoTesteNoDia(dia: string, agora = Date.now(), get?: LeitorDia2): boolean {
  const p = lerPedidoDeLembrete();
  if (!p || p.fimMs <= agora) return false;
  if (p.agendadoPara) return localDayKey(new Date(p.agendadoPara)) === dia;
  const q = quandoDoPedido(p, agora, get);
  return !!q && localDayKey(q) === dia;
}

/** Agenda de fato (exige permissão já dada). Substitui o anterior. `get` (opcional, 1.0.16): os dados
 *  da conta — dão o "Hoje dá pra gastar até R$ X" quando não há dose da missão no dia, e as prefs da
 *  central (o lembrete da sequência). */
export async function agendarLembreteDoTeste(p: PedidoDeLembreteDoTeste, get?: LeitorDia2): Promise<boolean> {
  const plug = await plugin();
  if (!plug) return false;
  if (!(await temPermissao())) return false;
  const agora = Date.now();
  // já tocou: nada a refazer (nem um 2º aviso "em 10 min" pra quem reabre o app no dia prometido)
  if (avisoJaSaiu(p, agora)) return true;
  const at = quandoDoPedido(p, agora, get);
  if (!at) {
    await limparFaixa(BASE_LEMBRETE_TESTE);
    trackEvent("notif_lembrete_teste_armada", { ok: false, motivo: "tarde_demais", antes_do_fim_h: Math.round((p.fimMs - agora) / 3600e3) });
    return false;
  }
  const dia = localDayKey(at);
  const modulo = doseNoDiaDoAviso(dia);
  const nDaDose = modulo ? (() => { try { const m = lerMissao(); return m ? passoPendente(m)?.n ?? 2 : 2; } catch { return 2; } })() : undefined;
  const porDia = !modulo && get ? porDiaDasFinancas(get, at) : null;
  const copy = copyDoLembreteDoTeste({ modulo, porDia, n: nDaDose });
  const rota = modulo ? MODULOS_DA_MISSAO[modulo].rota : "/home";
  const ass = `${at.toISOString()}|${copy.title}|${copy.body}|${rota}`;
  if (p.ass === ass) return true; // o mesmo aviso já está no sistema
  await garantirCanal();
  await limparFaixa(BASE_LEMBRETE_TESTE);
  const { LN } = plug;
  try {
    await LN.schedule({
      notifications: [{
        id: BASE_LEMBRETE_TESTE + 1,
        title: copy.title,
        body: copy.body,
        schedule: { at, allowWhileIdle: true },
        channelId: CANAL,
        smallIcon: ICONE,
        iconColor: COR_MARCA,
        extra: { rota, tipo: "lembreteTeste" },
      }],
    });
    const seq = get ? (({ ligada, hora, manha }) => ({ ligada, hora, manha }))(sequenciaDosAvisos(get)) : p.seq;
    guardarPedidoDeLembrete({ ...p, ass, agendadoPara: at.toISOString(), hora: p.hora ?? at.getHours() * 60 + at.getMinutes(), ...(seq ? { seq } : {}) });
    await cederSequenciaNoDia(dia); // 1 aviso de teste por dia, contando o da sequência
    const diaCal = p.inicioMs ? Math.round((new Date(`${dia}T12:00:00`).getTime() - new Date(`${localDayKey(new Date(p.inicioMs))}T12:00:00`).getTime()) / DIA_MS) + 1 : null;
    trackEvent("notif_lembrete_teste_armada", { ok: true, em_h: Math.round((at.getTime() - agora) / 3600e3), antes_do_fim_h: Math.round((p.fimMs - at.getTime()) / 3600e3), dia_cal: diaCal, dose: modulo ?? null, tem_numero: !!porDia, refeito: !!p.agendadoPara });
    return true;
  } catch {
    trackEvent("notif_lembrete_teste_armada", { ok: false, motivo: "erro_agendar" });
    return false;
  }
}

/**
 * Logo depois da compra em teste: guarda o pedido e arma se já puder. Nunca
 * abre diálogo (quem pede a permissão é a Missão B1, no momento certo).
 */
export async function pedirLembreteDoTeste(p: PedidoDeLembreteDoTeste): Promise<"armado" | "pendente" | "sem_permissao" | "indisponivel"> {
  // 1.0.16: uma compra NOVA começa um pedido novo — o início é agora (é dele que sai o dia prometido) e nada do
  // agendamento de um pedido velho vale (hora, marcação, assinatura)
  p = { fimMs: p.fimMs, precoAno: p.precoAno, inicioMs: p.inicioMs ?? Date.now() };
  guardarPedidoDeLembrete(p);
  const estado = await estadoPermissao();
  if (estado === "indisponivel") { trackEvent("trial_aviso", { acao: "indisponivel" }); return "indisponivel"; }
  if (estado === "granted") {
    const ok = await agendarLembreteDoTeste(p);
    trackEvent("trial_aviso", { acao: ok ? "ja_permitido" : "falhou" });
    return ok ? "armado" : "sem_permissao";
  }
  trackEvent("trial_aviso", { acao: estado === "denied" ? "sem_permissao" : "pendente" });
  return estado === "denied" ? "sem_permissao" : "pendente";
}

/** Depois de a permissão ser decidida (Missão B1, central de avisos): arma o
 *  pedido que ficou pendente. Idempotente — reagendar substitui; o que já tocou não volta. */
export async function armarLembreteDoTesteSePuder(get?: LeitorDia2): Promise<boolean> {
  const p = lerPedidoDeLembrete();
  if (!p || p.fimMs <= Date.now()) return false;
  return agendarLembreteDoTeste(p, get);
}

/**
 * Sincroniza com a verdade da loja (boot): fim real do teste → reagenda com
 * a data certa; cancelou ou já cobrou → desarma. Chamada pelo conferirTrialCartao.
 */
export async function sincronizarLembreteDoTeste(estado: { emTeste: boolean; vaiRenovar: boolean; fimMs: number | null }): Promise<void> {
  if (!estado.emTeste || !estado.vaiRenovar) { await cancelarLembreteDoTeste(); return; }
  const p = lerPedidoDeLembrete();
  if (!p) return; // nunca prometeu (compra em build antiga): não inventa aviso
  const fimMs = estado.fimMs && estado.fimMs > Date.now() ? estado.fimMs : p.fimMs;
  if (fimMs !== p.fimMs) guardarPedidoDeLembrete({ ...p, fimMs, ass: undefined });
  await armarLembreteDoTesteSePuder();
}

export async function cancelarLembreteDoTeste(): Promise<void> {
  guardarPedidoDeLembrete(null);
  await limparFaixa(BASE_LEMBRETE_TESTE);
}

/* ------------------------------------- cartão recusado: +24 h e +72 h (10/10) */

/*
 * CARTÃO RECUSADO NA LOJA (1.0.14, atrás de COBRANCA_V14 — ver lib/cobranca-
 * recusada). Quem tem o cartão recusado só fica sabendo se ABRIR o app e ver a
 * faixa; 59% das cobranças falham e ~5% recuperam. Dois avisos locais, armados
 * quando o app detecta o problema (ids 940001 e 940002): 24 h e 72 h depois.
 * Cancelados quando a loja diz que a cobrança entrou (ou a pessoa cancelou).
 * `extra.tipo = "cobranca"` pros eventos notif_entregue/notif_toque, como os outros.
 */
const BASE_COBRANCA = 940000;
export const HORAS_DOS_AVISOS_DE_COBRANCA = [24, 72] as const;

export function copyDoAvisoDeCobranca(loja: string = isAndroid() ? "Google Play" : "App Store") {
  return {
    title: "Seu pagamento do CORE não passou",
    body: `Atualize o cartão na ${loja} pra não perder o acesso.`,
  };
}

/** Arma os dois avisos (substitui os anteriores). `marca` = billingIssueDetectedAt, pro evento. */
export async function agendarAvisosDeCobranca(marca: string, agora: number = Date.now()): Promise<boolean> {
  const plug = await plugin();
  if (!plug) return false;
  if (!(await temPermissao())) { trackEvent("notif_cobranca_armada", { ok: false, motivo: "sem_permissao" }); return false; }
  await garantirCanal();
  await limparFaixa(BASE_COBRANCA);
  const { LN } = plug;
  const copy = copyDoAvisoDeCobranca();
  try {
    await LN.schedule({
      notifications: HORAS_DOS_AVISOS_DE_COBRANCA.map((h, i) => ({
        id: BASE_COBRANCA + 1 + i,
        title: copy.title,
        body: copy.body,
        schedule: { at: new Date(agora + h * 3600e3), allowWhileIdle: true },
        channelId: CANAL,
        smallIcon: ICONE,
        iconColor: COR_MARCA,
        extra: { tipo: "cobranca", rota: "/home", em: marca },
      })),
    });
    trackEvent("notif_cobranca_armada", { ok: true, em_h: [...HORAS_DOS_AVISOS_DE_COBRANCA] });
    return true;
  } catch {
    trackEvent("notif_cobranca_armada", { ok: false, motivo: "erro_agendar" });
    return false;
  }
}

export async function cancelarAvisosDeCobranca(): Promise<void> {
  await limparFaixa(BASE_COBRANCA);
}

/*
 * RECUPERAÇÃO DO PAYWALL (1.0.14, atrás de RECUPERACAO_PAYWALL — lib/ofertas-saida;
 * estilo Enxovaly). Quem SAIU do paywall do funil sem iniciar o teste (o Voltar do
 * ComecarW, evento `paywall_saiu`) recebe dois avisos locais: +3 h ("Seu plano de
 * {área} ficou salvo — 3 dias grátis te esperando") e às 9h da manhã seguinte, com
 * texto diferente. Só se a permissão de notificação JÁ existir — aqui não se pede
 * nada. Cancelados quando o teste começa (qualquer compra no paywall). Na volta, a
 * retomada do funil já cai direto no paywall (pages/funis/w/retomada.ts).
 * `extra.tipo = "recuperacao_paywall"` → notif_toque tipo=recuperacao_paywall.
 */
const BASE_RECUPERACAO = 950000;
export const HORAS_ATE_A_RECUPERACAO = 3;
export const HORA_DA_MANHA_DA_RECUPERACAO = 9;

/** Os dois horários: +3 h e a próxima 9h da manhã DEPOIS do primeiro aviso. */
export function quandoRecuperacaoDoPaywall(agora: Date = new Date()): { tresHoras: Date; manha: Date } {
  const tresHoras = new Date(agora.getTime() + HORAS_ATE_A_RECUPERACAO * 3600e3);
  const manha = new Date(tresHoras.getFullYear(), tresHoras.getMonth(), tresHoras.getDate(), HORA_DA_MANHA_DA_RECUPERACAO, 0, 0, 0);
  if (manha.getTime() <= tresHoras.getTime()) manha.setDate(manha.getDate() + 1);
  return { tresHoras, manha };
}

export function copyDaRecuperacaoDoPaywall(area: string | null | undefined) {
  const plano = area ? `Seu plano de ${area}` : "Seu plano";
  return {
    tresHoras: { title: `${plano} ficou salvo`, body: "3 dias grátis te esperando — é só abrir e começar. Nada é cobrado hoje." },
    manha: { title: "Bom dia! Que tal começar hoje?", body: `${plano} está pronto do jeito que você deixou. 3 dias grátis, cancela quando quiser.` },
  };
}

export type ResultadoRecuperacao = { ok: true; quando: { tresHoras: Date; manha: Date } } | { ok: false; motivo: string };

/** Arma os dois avisos (substitui os anteriores). Nunca pede permissão. Emite recuperacao_paywall_armada {ok, motivo}. */
export async function agendarRecuperacaoDoPaywall(area: string | null | undefined, agora: Date = new Date()): Promise<ResultadoRecuperacao> {
  const falhou = (motivo: string): ResultadoRecuperacao => { trackEvent("recuperacao_paywall_armada", { ok: false, motivo }); return { ok: false, motivo }; };
  const plug = await plugin();
  if (!plug) return falhou("sem_plugin");
  if (!(await temPermissao())) return falhou("sem_permissao");
  await garantirCanal();
  await limparFaixa(BASE_RECUPERACAO);
  const quando = quandoRecuperacaoDoPaywall(agora);
  const copy = copyDaRecuperacaoDoPaywall(area);
  try {
    await plug.LN.schedule({
      notifications: [
        { id: BASE_RECUPERACAO + 1, ...copy.tresHoras, schedule: { at: quando.tresHoras, allowWhileIdle: true }, channelId: CANAL, smallIcon: ICONE, iconColor: COR_MARCA, extra: { tipo: "recuperacao_paywall", rota: "/app", em: quando.tresHoras.toISOString() } },
        { id: BASE_RECUPERACAO + 2, ...copy.manha, schedule: { at: quando.manha, allowWhileIdle: true }, channelId: CANAL, smallIcon: ICONE, iconColor: COR_MARCA, extra: { tipo: "recuperacao_paywall", rota: "/app", em: quando.manha.toISOString() } },
      ],
    });
  } catch { return falhou("erro_agendar"); }
  trackEvent("recuperacao_paywall_armada", { ok: true, em: [quando.tresHoras.toISOString(), quando.manha.toISOString()] });
  return { ok: true, quando };
}

export async function cancelarRecuperacaoDoPaywall(): Promise<void> {
  await limparFaixa(BASE_RECUPERACAO);
}

/* ------------------------------------------------------- régua do teste 3d */

const BASE_TESTE = 800000;

/**
 * RÉGUA DO TESTE GRÁTIS (16/08) — as três notificações que sustentam os 3
 * dias e fazem o paywall do D3 chegar em gente quente, não esquecida:
 *
 *   D1 (+20h) — cumpre a promessa da tela de notificações do funil: o
 *      primeiro lembrete é DA ÁREA que a pessoa escolheu, não genérico.
 *   D2 (+44h) — honestidade que protege a nota na loja: "amanhã fecha".
 *      Cobrança-surpresa é a mãe da avaliação 1 estrela (as nossas duas
 *      3★ vieram de surpresa/frustração).
 *   D3 (+68h) — a decisão, com o endowment na frente: o que ela construiu
 *      fica se ela ficar.
 *
 * Toque → /app?step=offer&d3=1 (o paywall do dia 3 com recap).
 * Compra cancela a faixa inteira (junto do resgate).
 */
const COPY_TESTE: Record<string, { d1t: string; d1b: string }> = {
  dinheiro: { d1t: "Suas contas estão no radar 👀", d1b: "A conta que você registrou já tem lembrete. Que tal anotar o gasto de hoje? Leva 10 segundos." },
  rotina: { d1t: "Dia 1 do seu hábito", d1b: "Marca o de hoje e a sequência começa — é ela que segura você no dia fraco." },
  corpo: { d1t: "Treino e dieta te esperando", d1b: "Registra o de hoje — dia 1 é o que separa essa tentativa das outras." },
  saude: { d1t: "Seu cuidado de hoje", d1b: "Água, sono, vitamina — marca o que você já fez hoje. 10 segundos." },
  metas: { d1t: "Sua meta saiu do papel ontem", d1b: "Dá o primeiro passo de hoje — progresso visível é o que mantém ela viva." },
};

/** Horário preferido da T3 do funil ("que horário funciona melhor?") →
 *  hora local do dia. A pergunta nunca é decorativa: o D1 e o D2 caem NESSE
 *  horário, não num offset cego. */
const HORA_PREFERIDA: Record<string, number> = { manha: 8.5, almoco: 12.5, noite: 19.5 };

/**
 * Pra onde o TOQUE de cada dia leva (corrigido 16/08). O D1 diz "anota o
 * gasto de hoje" e o D2 diz "olha o que você montou" — até hoje os dois
 * abriam o PAYWALL (/app?step=offer&d3=1): a notificação prometia uso e
 * entregava cobrança, a receita exata da avaliação 1★. Agora D1 e D2 abrem
 * o MÓDULO da área (onde a faixa da trilha continua o trabalho); só o D3,
 * que é o aviso da decisão, abre a oferta.
 */
const ROTA_DA_AREA: Record<string, string> = {
  dinheiro: "/financas",
  rotina: "/rotina",
  corpo: "/treino",
  saude: "/saude",
  metas: "/desenvolvimento",
};

export async function agendarReguaDoTeste(area: string | null, inicioMs: number, preferencia?: string | null): Promise<void> {
  const p = await plugin();
  if (!p) return;
  if (!(await temPermissao())) return;
  await garantirCanal();
  await limparFaixa(BASE_TESTE);
  const { LN } = p;
  const c = COPY_TESTE[area ?? ""] ?? COPY_TESTE.rotina;
  // D1 no horário que a pessoa escolheu (primeira ocorrência ≥ +16h do
  // início), D2 = D1 + 24h; sem preferência, offsets padrão (+20h/+44h).
  // D3 fica fixo em +68h: é o aviso da DECISÃO, tem que chegar antes do gate
  // fechar (+72h), não importa o gosto de horário.
  const hora = HORA_PREFERIDA[preferencia ?? ""];
  let d1 = inicioMs + 20 * 3600_000;
  if (hora != null) {
    const alvo = new Date(inicioMs + 16 * 3600_000);
    alvo.setHours(Math.floor(hora), Math.round((hora % 1) * 60), 0, 0);
    while (alvo.getTime() < inicioMs + 16 * 3600_000) alvo.setDate(alvo.getDate() + 1);
    d1 = alvo.getTime();
  }
  const d2 = hora != null ? d1 + 24 * 3600_000 : inicioMs + 44 * 3600_000;
  // D1/D2 abrem o MÓDULO (a trilha continua lá); só o D3 abre a decisão —
  // ver o comentário do ROTA_DA_AREA.
  const rotaModulo = ROTA_DA_AREA[area ?? ""] ?? "/home";
  // v53: copy de assinatura (24,90/mês · anual = R$ 13,32/mês) — preço real.
  const avisos = [
    { id: BASE_TESTE + 1, at: new Date(d1), title: c.d1t, body: c.d1b, rota: rotaModulo },
    { id: BASE_TESTE + 2, at: new Date(d2), title: "Amanhã seu teste fecha", body: "Olha o que você já montou no CORE. Se fizer sentido, a partir de R$ 13,32/mês no anual. Se não, sem drama.", rota: rotaModulo },
    { id: BASE_TESTE + 3, at: new Date(inicioMs + 68 * 3600_000), title: "Hoje é o dia de decidir", body: "Tudo que você construiu nos 3 dias fica salvo com a assinatura. A partir de R$ 13,32/mês.", rota: "/app?step=offer&d3=1" },
  ];
  try {
    await LN.schedule({
      notifications: avisos.map((a) => ({
        id: a.id, title: a.title, body: a.body,
        schedule: { at: a.at, allowWhileIdle: true },
        channelId: CANAL, smallIcon: ICONE, iconColor: COR_MARCA,
        extra: { rota: a.rota },
      })),
    });
  } catch { /* régua nunca derruba o funil */ }
}

export async function cancelarReguaDoTeste(): Promise<void> {
  await limparFaixa(BASE_TESTE);
}

/* ----------------------------------------------------- régua da MISSÃO
 * v61 (19/08): o trial do cartão tem 72h e o dado é brutal — 0 dos 8
 * cancelados voltaram depois do D0 (vs 55% dos ativos). Estes 2 toques
 * são a ponte do retorno: PROGRESSO + missão, nunca "seu trial acaba"
 * seco (RCD: progress email; Duolingo: cobrar quando há algo a proteger).
 * D1 abre o MÓDULO (não paywall — receita da avaliação 1★, ver
 * ROTA_DA_AREA). Push nosso = USO; aviso de cobrança é do Google. */
const BASE_MISSAO = 900000;

/**
 * QUANDO SAI O "DIA 2 DA SUA MISSÃO" (28/09) — pura, testável sem plugin.
 *
 * A Missão conta o dia em janelas de 24 h desde o início (diaDaMissao). O
 * aviso antigo caía no 1º horário preferido a +14 h: quem começava entre 8h30
 * e 18h30 recebia "Fechar o dia de hoje" ainda no DIA 1 — registrava, e o app
 * não contava nem comemorava o dia 2. Agora ele cai SEMPRE dentro do dia 2 da
 * Missão, [início + 24 h, início + 48 h), em hora decente (08:00–21:30):
 *   (a) o horário preferido, se a 1ª ocorrência dele a partir de +24 h vier
 *       até +36 h (e for hora decente);
 *   (b) senão, +24 h + 5 min, se for hora decente;
 *   (c) senão, o próximo 08:30 depois de +24 h (no pior caso, +35 h).
 */
const horaDecente = (d: Date): boolean => {
  const min = d.getHours() * 60 + d.getMinutes() + (d.getSeconds() * 1000 + d.getMilliseconds()) / 60_000;
  return min >= 8 * 60 && min <= 21 * 60 + 30;
};

export function quandoAvisarDia2(inicioMs: number, horaPreferida: number): Date {
  const comecoDia2 = inicioMs + 24 * 3600_000;
  const preferido = new Date(comecoDia2);
  preferido.setHours(Math.floor(horaPreferida), Math.round((horaPreferida % 1) * 60), 0, 0);
  while (preferido.getTime() < comecoDia2) preferido.setDate(preferido.getDate() + 1);
  if (preferido.getTime() <= inicioMs + 36 * 3600_000 && horaDecente(preferido)) return preferido;
  const logo = new Date(comecoDia2 + 5 * 60_000);
  if (horaDecente(logo)) return logo;
  const manha = new Date(comecoDia2);
  manha.setHours(8, 30, 0, 0);
  while (manha.getTime() <= comecoDia2) manha.setDate(manha.getDate() + 1);
  return manha;
}

export async function agendarReguaDaMissao(area: string | null, nomeArea: string, preferencia?: string | null): Promise<void> {
  // INSTRUMENTADA (20/08): a régua morria MUDA sem permissão — 9 de 13
  // trials sem rastro de lembrete e ninguém sabia se a régua existia. Agora
  // cada desfecho vira evento, e sem permissão ela PEDE na hora (o B1 é o
  // momento de máxima boa vontade: a pessoa acabou de assinar). A volta do
  // D1 é o jogo inteiro: 0/8 cancelados voltaram.
  const p = await plugin();
  if (!p) { trackEvent("regua_missao_armada", { ok: false, motivo: "sem_plugin", area }); return; }
  let permitido = await temPermissao();
  if (!permitido) permitido = await pedirPermissao();
  if (!permitido) { trackEvent("regua_missao_armada", { ok: false, motivo: "sem_permissao", area }); return; }
  // 01/10: a permissão acabou de ser decidida — o lembrete "acaba amanhã"
  // prometido no paywall (pedido guardado na compra) é armado aqui.
  void armarLembreteDoTesteSePuder().catch(() => { /* nunca segura a régua */ });
  await garantirCanal();
  await limparFaixa(BASE_MISSAO);
  const { LN } = p;
  // O relógio é o da MISSÃO (diaDaMissao conta de missao.inicio), não o do
  // toque: quem deixou as boas-vindas abertas e tocou horas depois continua
  // recebendo o aviso dentro do dia 2 dela.
  const inicioMs = missaoAtual()?.inicio ?? Date.now();
  const rotaModulo = ROTA_DA_AREA[area ?? ""] ?? "/home";
  // Dia 2 da Missão, no horário que a pessoa escolheu quando cabe (quandoAvisarDia2).
  const hora = HORA_PREFERIDA[preferencia ?? ""] ?? 8.5;
  const alvo = quandoAvisarDia2(inicioMs, hora);
  // Tocou só no dia 2 (ou depois) e a hora do aviso já passou: ela está no
  // app agora. Agendar no passado é recusado no iPhone e dispara na hora no
  // Android — nenhum dos dois é o aviso da volta.
  if (alvo.getTime() <= Date.now()) { trackEvent("regua_missao_armada", { ok: false, motivo: "dia2_passou", area }); return; }
  const avisos = [
    {
      id: BASE_MISSAO + 1, at: alvo,
      title: "Dia 2 da sua missão 🔥",
      body: `Ontem você começou ${nomeArea}. Fechar o dia de hoje leva 1 minuto.`,
      rota: rotaModulo,
    },
    // A VÉSPERA FOI REMOVIDA (22/08, ordem do dono após a raquel cancelar 4h
    // antes da cobrança guiada pelo aviso): nenhum concorrente (BitePal, Cal
    // AI) manda lembrete de cobrança — o Google já manda o e-mail obrigatório
    // dele. Nosso push é pra USO, não pra decisão de cobrança.
  ];
  try {
    await LN.schedule({
      notifications: avisos.map((a) => ({
        id: a.id, title: a.title, body: a.body,
        schedule: { at: a.at, allowWhileIdle: true },
        channelId: CANAL, smallIcon: ICONE, iconColor: COR_MARCA,
        extra: { rota: a.rota },
      })),
    });
    trackEvent("regua_missao_armada", { ok: true, area, preferencia: preferencia ?? "sem", dia2_em_h: Math.round((alvo.getTime() - inicioMs) / 360_000) / 10 });
  } catch (e) {
    // régua nunca derruba o app — mas o fracasso vira evento, não silêncio
    trackEvent("regua_missao_armada", { ok: false, motivo: "erro_agendar", area });
  }
}

export async function cancelarReguaDaMissao(): Promise<void> {
  await limparFaixa(BASE_MISSAO);
}

/* ─── PRÓXIMA DOSE EM 3 H (10/10, chave DIA1_CHEIO, braço B — lib/dia1-cheio) ─────
   "Agora não" no meio das 3 doses do dia 1: UMA notificação local, 3 h depois,
   na faixa da missão (id próprio, 900002 — a régua antiga usa 900001). Não sai
   se cair depois das 21:30 (o Lembrete do dia 2 cobre a manhã seguinte) e não
   PEDE permissão (quem pede é a folha do plano de amanhã). */
export const ID_PROXIMA_DOSE = BASE_MISSAO + 2;
export const PROXIMA_DOSE_EM_MS = 3 * 3600_000;
const PROXIMA_DOSE_ATE_MIN = 21 * 60 + 30;

/** Quando a próxima dose toca (ou null = tarde demais pra hoje). Pura, pra teste. */
export function quandoProximaDose(agora: Date = new Date(), emMs: number = PROXIMA_DOSE_EM_MS): Date | null {
  const alvo = new Date(agora.getTime() + emMs);
  if (alvo.getDate() !== agora.getDate() || alvo.getHours() * 60 + alvo.getMinutes() > PROXIMA_DOSE_ATE_MIN) return null;
  return alvo;
}

export type ResultadoProximaDose = { ok: true; quando: Date } | { ok: false; motivo: "sem_plugin" | "sem_permissao" | "tarde" | "erro_agendar" };

export async function agendarProximaDose(dose: { indice: number; nome: string; emoji: string; pedido: string; rota: string }, agora: Date = new Date()): Promise<ResultadoProximaDose> {
  const p = await plugin();
  if (!p) return { ok: false, motivo: "sem_plugin" };
  await cancelarProximaDose();
  if (!(await temPermissao())) return { ok: false, motivo: "sem_permissao" };
  const alvo = quandoProximaDose(agora);
  if (!alvo) return { ok: false, motivo: "tarde" };
  await garantirCanal();
  try {
    await p.LN.schedule({
      notifications: [{
        id: ID_PROXIMA_DOSE,
        title: "Sua próxima dose de 20 s está pronta",
        body: `${dose.emoji} ${dose.nome}: ${dose.pedido.toLowerCase()} — e a dose ${dose.indice} de 3 fica feita.`,
        schedule: { at: alvo, allowWhileIdle: true },
        channelId: CANAL, smallIcon: ICONE, iconColor: COR_MARCA,
        extra: { rota: dose.rota, tipo: "proxima_dose", em: alvo.toISOString() },
      }],
    });
  } catch { return { ok: false, motivo: "erro_agendar" }; }
  return { ok: true, quando: alvo };
}

export async function cancelarProximaDose(): Promise<void> {
  const p = await plugin();
  if (!p) return;
  try { await p.LN.cancel({ notifications: [{ id: ID_PROXIMA_DOSE }] }); } catch { /* nada pendente */ }
}

/** Pra teste: as faixas avulsas (régua) que nenhum tipo pode invadir. 910000
 *  é a faixa antiga do lembrete do teste, ainda reservada; 920000 é a nova (01/10);
 *  930000 é o Lembrete do dia 2 / 1ª semana (03/10, lib/lembrete-dia2); 940000 é
 *  o cartão recusado (10/10, +24 h/+72 h); 950000 é a recuperação do paywall (1.0.14);
 *  960000 é a semana do pagante (16/10, lib/semana-do-pagante). */
export const FAIXAS_AVULSAS = { resgate: BASE_RESGATE, teste: BASE_TESTE, missao: BASE_MISSAO, missaoAntiga: 910000, lembreteTeste: BASE_LEMBRETE_TESTE, dia2: BASE_DIA2, cobranca: BASE_COBRANCA, recuperacaoPaywall: BASE_RECUPERACAO, semanaPagante: BASE_SEMANA_PAGANTE } as const;

/** O tipo de QUALQUER aviso nosso (os tipos da central + as faixas avulsas), pros eventos de toque/entrega. */
export function tipoDoAviso(id: number, extra?: { tipo?: string } | null): string {
  if (extra?.tipo) return extra.tipo;
  const daCentral = tipoDoId(id);
  if (daCentral !== "outro") return daCentral;
  const avulsa = (Object.entries(FAIXAS_AVULSAS) as Array<[string, number]>).find(([, base]) => id >= base && id < base + 10000);
  return avulsa?.[0] ?? "outro";
}

/* ─── LEMBRETE DO DIA 2 / 1ª SEMANA (03/10, lib/lembrete-dia2) ─────────────────
   A conta (quando, texto, dia do uso) é pura e mora em lib/lembrete-dia2; aqui
   só o que toca o plugin. Chamado a cada ABERTURA do app (use-lembrete-dia2) e
   quando a missão ou os dados mudam: cancela o pendente da faixa e refaz pra
   amanhã. Nada aqui PEDE permissão — quem pede é a comemoração da missão ou a
   pré-folha, uma vez (pedirPermissaoDia2). */

export type ResultadoDia2 =
  | { ok: true; quando: Date; title: string; body: string; repetido: boolean }
  | { ok: false; motivo: string };

/** 1.0.16: o braço e o dia do CALENDÁRIO da missão no dia do aviso — pros eventos dos lembretes ("1 por dia, no dia prometido"). */
function camposDaMissao(dia: string): { dia_cal: number | null; braco: string | null } {
  try {
    const m = lerMissao();
    if (!m) return { dia_cal: null, braco: null };
    return { dia_cal: diaDaMissaoDoses(m, dia), braco: m.braco === "A" ? "um_por_dia" : m.braco === "B" ? "dia1_cheio" : null };
  } catch { return { dia_cal: null, braco: null }; }
}

export async function sincronizarLembreteDia2(
  get: LeitorDia2,
  p: { criadoEm?: string | null; area?: string | null; ligado?: boolean; agora?: Date } = {},
): Promise<ResultadoDia2> {
  const plug = await plugin();
  if (!plug) return { ok: false, motivo: "sem_plugin" };
  const agora = p.agora ?? new Date();
  const e = registrarAbertura(agora, p.criadoEm);
  // 1.0.16: com o lembrete da sequência ligado (à noite), o do dia não vai pra noite junto dele
  const seqAvisos = sequenciaDosAvisos(get);
  const plano = planejarLembreteDia2(get, e, { ligado: p.ligado !== false, missao: lerMissao(), area: p.area, agora, ajustarHora: (h) => horaSemEmpilhar(h, seqAvisos) ?? h });
  const estado = await estadoPermissao();
  if (estado !== "granted") {
    // sem permissão nada toca (no iPhone nem agenda) — o motivo fica guardado uma vez, sem inundar o banco
    const assinatura = `motivo:sem_permissao:${estado}`;
    if (e.ultimo?.assinatura !== assinatura) {
      gravarDia2({ ...e, ultimo: { assinatura, motivo: `sem_permissao_${estado}` } });
      trackEvent("lembrete_dia2_agendado", { ok: false, motivo: `sem_permissao_${estado}`, dia_do_uso: plano.ok === true ? plano.diaDoUso : null });
    }
    return { ok: false, motivo: `sem_permissao_${estado}` };
  }
  // 16/10: a semana do pagante anda junto (mesma abertura, mesma chave "Primeira semana") e
  // ganha o dia que cobre — uma notificação por dia, nunca duas.
  let cobertos: string[] = [];
  try { cobertos = await sincronizarSemanaDoPagante(get, { ligado: p.ligado !== false, agora }); } catch { /* nunca segura o dia 2 */ }
  // 1.0.16 (desenho 8, 4.6): o aviso do teste (920001) é refeito a cada abertura (texto com a dose do dia e o
  // número dela) e, no dia em que ele sai, o lembrete diário CEDE — 1 notificação de teste por dia
  try { await armarLembreteDoTesteSePuder(get); } catch { /* nunca segura o dia 2 */ }
  // 29/10 (dono): no modo 1.0.12 o lembrete da missão NÃO cede pro aviso do teste — na 1.0.12 os dois saíam
  // (a regra "cede" é da 1.0.16 e tirava o lembrete do dia 2 de ~43% dos testes, os que começam antes do meio-dia)
  if (!modo1012() && plano.ok === true && avisoDoTesteNoDia(localDayKey(plano.quando), agora.getTime(), get)) {
    const assinatura920 = `motivo:pulado_por_920:${localDayKey(plano.quando)}`;
    if (e.ultimo?.assinatura !== assinatura920) {
      await limparFaixa(BASE_DIA2);
      gravarDia2({ ...e, ultimo: { assinatura: assinatura920, motivo: "pulado_por_920" } });
      trackEvent("lembrete_dia2_agendado", { ok: false, motivo: "pulado_por_920", pulado_por_920: true, dia_do_uso: plano.diaDoUso, ...camposDaMissao(localDayKey(plano.quando)) });
    }
    return { ok: false, motivo: "pulado_por_920" };
  }
  if (plano.ok === true && cobertos.includes(localDayKey(plano.quando))) {
    const assinaturaCedida = "motivo:semana_do_pagante";
    if (e.ultimo?.assinatura !== assinaturaCedida) {
      await limparFaixa(BASE_DIA2);
      gravarDia2({ ...e, ultimo: { assinatura: assinaturaCedida, motivo: "semana_do_pagante" } });
      trackEvent("lembrete_dia2_agendado", { ok: false, motivo: "semana_do_pagante", dia_do_uso: plano.diaDoUso });
    }
    return { ok: false, motivo: "semana_do_pagante" };
  }
  const assinatura = assinaturaDoPlano(plano);
  // o mesmo plano já está no sistema (e ainda no futuro): nada a refazer
  if (e.ultimo?.assinatura === assinatura && (plano.ok === false || plano.quando.getTime() > agora.getTime())) {
    return plano.ok === true ? { ok: true, quando: plano.quando, title: plano.conteudo.title, body: plano.conteudo.body, repetido: true } : { ok: false, motivo: plano.motivo };
  }
  // a cada abertura o pendente sai: quem abriu antes da hora não precisa do aviso de hoje
  await limparFaixa(BASE_DIA2);
  if (plano.ok === false) {
    gravarDia2({ ...e, ultimo: { assinatura, motivo: plano.motivo } });
    trackEvent("lembrete_dia2_agendado", { ok: false, motivo: plano.motivo });
    return { ok: false, motivo: plano.motivo };
  }
  // já existe um aviso nosso (de outro tipo) a ≤ 2 min: ela já vai ser lembrada — não empilha
  const { LN } = plug;
  try {
    const pendentes = (await LN.getPending()).notifications ?? [];
    const colide = pendentes.some((n) => {
      if (n.id >= BASE_DIA2 && n.id < BASE_DIA2 + 10000) return false;
      const at = (n.schedule as { at?: Date | string } | undefined)?.at;
      const t = at ? new Date(at).getTime() : NaN;
      return Number.isFinite(t) && Math.abs(t - plano.quando.getTime()) <= 2 * 60_000;
    });
    if (colide) {
      const ass = `${assinatura}|ja_tem_aviso`;
      if (e.ultimo?.assinatura !== ass) {
        gravarDia2({ ...e, ultimo: { assinatura: ass, motivo: "ja_tem_aviso" } });
        trackEvent("lembrete_dia2_agendado", { ok: false, motivo: "ja_tem_aviso", hora: rotuloDeMinutos(plano.quando.getHours() * 60 + plano.quando.getMinutes()) });
      }
      return { ok: false, motivo: "ja_tem_aviso" };
    }
  } catch { /* sem lista de pendentes: segue e agenda */ }
  await garantirCanal();
  const { title, body, rota, modulo, temNumero } = plano.conteudo;
  try {
    await LN.schedule({
      notifications: [{
        id: ID_DIA2, title, body,
        schedule: { at: plano.quando, allowWhileIdle: true },
        channelId: CANAL, smallIcon: ICONE, iconColor: COR_MARCA,
        extra: { rota, tipo: "dia2", em: plano.quando.toISOString() },
      }],
    });
  } catch {
    trackEvent("lembrete_dia2_agendado", { ok: false, motivo: "erro_agendar" });
    return { ok: false, motivo: "erro_agendar" };
  }
  gravarDia2({ ...e, ultimo: { assinatura, quando: plano.quando.toISOString(), title, body } });
  await cederSequenciaNoDia(localDayKey(plano.quando)); // 1 aviso de teste por dia, contando o da sequência
  trackEvent("lembrete_dia2_agendado", {
    ok: true,
    dia_da_semana_1a7: diaDaSemana1a7(plano.quando),
    modulo,
    hora: rotuloDeMinutos(plano.quando.getHours() * 60 + plano.quando.getMinutes()),
    tem_numero: temNumero,
    dia_do_uso: plano.diaDoUso,
    missao: modulo === "missao",
    origem_hora: plano.origemHora,
    pulado_por_920: false,
    ...camposDaMissao(localDayKey(plano.quando)),
  });
  return { ok: true, quando: plano.quando, title, body, repetido: false };
}

/** Cancela o lembrete da semana (a central desligou / a pessoa saiu da conta) — e a semana do
 *  pagante junto: as duas obedecem à mesma chave "Primeira semana". */
export async function cancelarLembreteDia2(): Promise<void> {
  await limparFaixa(BASE_DIA2);
  await cancelarSemanaDoPagante();
}

/* ─── SEMANA DO PAGANTE (16/10, lib/semana-do-pagante) ──────────────────────────
   Os 7 avisos depois do pagamento, de uma vez (chegam mesmo pra quem não abre de novo).
   Chamada de dentro do sincronizarLembreteDia2 (cada abertura, a central de avisos) — só
   com a permissão JÁ dada; nada aqui pede permissão. Devolve os dias cobertos, que o
   lembrete do dia 2 cede. O estado nasce no boot pela verdade da loja
   (revenuecat.conferirTrialCartao → conferirSemanaDoPagante). */
export async function sincronizarSemanaDoPagante(
  get: LeitorDia2,
  p: { ligado?: boolean; agora?: Date } = {},
): Promise<string[]> {
  const plug = await plugin();
  if (!plug) return [];
  const agora = p.agora ?? new Date();
  const e = lerSemanaDoPagante();
  const plano = planejarSemanaDoPagante(get, e, { ligado: p.ligado !== false, agora });
  if (!e) { await limparFaixa(BASE_SEMANA_PAGANTE); return []; }
  const assinatura = assinaturaDaSemana(plano);
  // o mesmo plano já está no sistema: nada a refazer (o 1º aviso ainda é futuro, ou não há aviso)
  if (e.ultimo?.assinatura === assinatura) return diasCobertos(plano);
  await limparFaixa(BASE_SEMANA_PAGANTE);
  if (plano.ok === false) {
    gravarSemanaDoPagante({ ...e, ultimo: { assinatura } });
    trackEvent("semana_pagante_agendada", { ok: false, motivo: plano.motivo, confirmado: !!e.confirmado, origem: e.origem });
    return [];
  }
  await garantirCanal();
  const { LN } = plug;
  try {
    await LN.schedule({
      notifications: plano.avisos.map((a) => ({
        id: a.id, title: a.title, body: a.body,
        schedule: { at: a.quando, allowWhileIdle: true },
        channelId: CANAL, smallIcon: ICONE, iconColor: COR_MARCA,
        extra: { rota: a.rota, tipo: "semana_pagante", em: a.quando.toISOString(), dia: a.dia, modulo: a.modulo },
      })),
    });
  } catch {
    trackEvent("semana_pagante_agendada", { ok: false, motivo: "erro_agendar" });
    return [];
  }
  const dias = diasCobertos(plano);
  gravarSemanaDoPagante({ ...e, ultimo: { assinatura, dias } });
  trackEvent("semana_pagante_agendada", {
    ok: true,
    avisos: plano.avisos.length,
    dias: plano.avisos.map((a) => a.dia),
    modulos: plano.avisos.map((a) => a.modulo),
    hora: rotuloDeMinutos(plano.avisos[0].quando.getHours() * 60 + plano.avisos[0].quando.getMinutes()),
    tem_numero: plano.avisos.some((a) => a.temNumero),
    confirmado: !!e.confirmado,
    origem: e.origem,
  });
  return dias;
}

/** Desarma os avisos (o estado fica: religar a chave volta a armar o que ainda cabe). */
export async function cancelarSemanaDoPagante(): Promise<void> {
  await limparFaixa(BASE_SEMANA_PAGANTE);
  const e = lerSemanaDoPagante();
  if (e?.ultimo) gravarSemanaDoPagante({ ...e, ultimo: undefined });
}

/**
 * Pede a permissão UMA vez, num momento de valor (a comemoração da missão com a
 * hora combinada, ou a pré-folha depois do 1º registro). Negou ou adiou: não
 * insiste. Concedida → o "acaba amanhã" prometido no paywall do iPhone é armado
 * aqui também (o pedido ficou guardado na compra).
 */
export async function pedirPermissaoDia2(origem: "missao" | "pre_folha"): Promise<"concedeu" | "negou" | "ja_tinha" | "ja_pedida" | "indisponivel"> {
  const estado = await estadoPermissao();
  if (estado === "indisponivel") return "indisponivel";
  if (estado === "granted") return "ja_tinha";
  const e = lerDia2() ?? registrarAbertura();
  if (estado === "denied") {
    if (!e.permissao) gravarDia2({ ...e, permissao: { dia: localDayKey(), resultado: "negada_antes", origem } });
    return "negou";
  }
  if (e.permissao) return "ja_pedida"; // já perguntamos (ou ela adiou): não insiste
  const ok = await pedirPermissao();
  gravarDia2({ ...e, permissao: { dia: localDayKey(), resultado: ok ? "concedeu" : "negou", origem } });
  trackEvent("lembrete_dia2_permissao", { resultado: ok ? "concedeu" : "negou", origem });
  if (ok) void armarLembreteDoTesteSePuder().catch(() => { /* nunca segura */ });
  return ok ? "concedeu" : "negou";
}

/** "Agora não" na pré-folha: conta como a única vez — não voltamos a perguntar. */
export function adiarPermissaoDia2(origem: "pre_folha" | "missao"): void {
  const e = lerDia2() ?? registrarAbertura();
  if (e.permissao) return;
  gravarDia2({ ...e, permissao: { dia: localDayKey(), resultado: "agora_nao", origem } });
  trackEvent("lembrete_dia2_permissao", { resultado: "agora_nao", origem });
}

/* ─── ENTREGA (03/10): hoje não sabemos se as notificações CHEGAM ─────────────
   Na abertura, o que está na bandeja do sistema vira `notif_entregue` (tipo/id),
   uma vez cada (a bandeja guarda o aviso até a pessoa limpar). Com o `notif_toque`
   fecha a conta: quantas chegaram × quantas trouxeram alguém. */
const CHAVE_ENTREGUES = "core-notif-entregues";

export async function registrarEntregues(): Promise<number> {
  const plug = await plugin();
  if (!plug) return 0;
  const { LN } = plug;
  try {
    const entregues = (await LN.getDeliveredNotifications()).notifications ?? [];
    if (!entregues.length) return 0;
    let vistas: string[] = [];
    try { vistas = JSON.parse(localStorage.getItem(CHAVE_ENTREGUES) ?? "[]") as string[]; if (!Array.isArray(vistas)) vistas = []; } catch { vistas = []; }
    let novas = 0;
    for (const n of entregues) {
      const extra = (n.extra ?? undefined) as { tipo?: string; em?: string; rota?: string } | undefined;
      const chave = `${n.id}|${extra?.em ?? n.title ?? ""}`;
      if (vistas.includes(chave)) continue;
      vistas.push(chave);
      novas += 1;
      trackEvent("notif_entregue", { id: n.id, tipo: tipoDoAviso(n.id, extra), rota: extra?.rota ?? null, em: extra?.em ?? null });
    }
    try { localStorage.setItem(CHAVE_ENTREGUES, JSON.stringify(vistas.slice(-80))); } catch { /* noop */ }
    return novas;
  } catch {
    return 0; // plugin sem o método (web, build antigo): nada a registrar
  }
}
