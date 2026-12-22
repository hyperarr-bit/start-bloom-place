import { isNativeShell } from "@/lib/native-shell";
import { trackEvent } from "@/lib/analytics";
import { userKeyOf } from "@/components/finance/storage-keys";
import { ehCaminhoDeDemo } from "@/lib/caminho-demo";
import { erroNaSessao, momentoRuimRecente } from "@/lib/momento-ruim";
import { avaliacaoV14Ligada } from "@/lib/avaliacao-v14";
import { avaliacaoTesteDia2Ligada } from "@/lib/avaliacao-teste-dia2";
import { diaBRT } from "@/lib/aparelho";
import type { TesteParaAvaliacao } from "@/lib/revenuecat";

/**
 * PEDIDO DE AVALIAÇÃO NA PLAY (14/08).
 *
 * Por que existe: o app nunca pediu avaliação. Estava esperando a pessoa sair
 * sozinha, achar a ficha na Play Store e escrever — o que quase ninguém faz.
 * Resultado: um punhado de avaliações, e as duas com texto eram 3 estrelas
 * reclamando de bug (copo de água e "áreas não clicáveis"), ambas consertadas
 * nesta mesma versão. Com tão poucas notas, cada uma pesa muito.
 *
 * REGRAS DO GOOGLE QUE ESTE ARQUIVO RESPEITA (elas não são sugestão — quebrar
 * derruba o app da loja):
 *
 *  1. NÃO perguntar nada antes ("está gostando?", "daria 5 estrelas?"). O
 *     filtro de sentimento que todo mundo faz é proibido. Aqui o pedido é
 *     direto e sem pergunta.
 *  2. NÃO ter botão fixo de "avaliar". A cota do Google pode simplesmente não
 *     exibir a caixa, e um botão que às vezes não faz nada é experiência
 *     quebrada. Por isso este módulo não exporta nada para pôr em menu.
 *  3. NÃO insistir. O Google já limita por cota, mas a cota é opaca e não
 *     avisa quando estourou — então a trava é nossa: um pedido a cada 90
 *     dias, no máximo 3 na vida do aparelho.
 *
 * A ESTRATÉGIA: pedir em MOMENTO DE VALOR, nunca no meio de uma tarefa e
 * nunca logo após a compra (aí a pessoa pagou mas ainda não recebeu nada).
 * Ver `pedirAvaliacaoSePuder` para os gatilhos.
 */

const CHAVE_ULTIMA = "core-avaliacao-ultima";
const CHAVE_TOTAL = "core-avaliacao-total";
const DIAS_ENTRE_PEDIDOS = 90;
/** iPhone (22/12, dono: "quero chegar em 4,8"): 30 dias. Medido em 22/12: dos 860 pagantes que salvaram algo a partir do
 *  2º dia, 789 já viram o pedido, e a janela de 90 dias segurava todos eles até março. A Apple mostra no máximo 3× por
 *  ano, só pra quem ainda não avaliou, e recomenda ao menos 1 ou 2 semanas entre pedidos. As 3 na vida continuam. */
const DIAS_ENTRE_PEDIDOS_IPHONE = 30;
const MAXIMO_NA_VIDA = 3;

/** Momentos em que vale pedir — todos são "acabei de conseguir algo". */
export type MotivoAvaliacao =
  | "desafio_concluido"
  | "sequencia_habito"
  | "extrato_importado"
  | "meta_batida"
  // Conta marcada como paga no calendário de finanças — o módulo onde os
  // pagantes passam 3× mais tempo que em qualquer outro (301 min/14d).
  | "conta_paga"
  // Retrospectiva do mês aberta e assistida — função citada nominalmente
  // na avaliação 5★ do Rafael C. ("sensação muito boa").
  | "retrospectiva"
  // Primeiro gasto lançado na vida do aparelho (02/09): a primeira coisa
  // concreta que o app entregou. Nunca dispara sozinho — vem SEMPRE depois
  // da folha ConviteAvaliacao, e só se a pessoa tocou em "Deixar minha
  // nota". Ver `reservarConvitePrimeiroGasto`.
  | "primeiro_gasto"
  // MORTO NO FUNIL EM 28/08: a aposta BitePal de pedir no pico do funil
  // disparou 985 pedidos em 48h pra quem nunca tinha usado o app e queimava
  // a janela de 90 dias do aparelho ANTES da pessoa virar pagante.
  // CORREÇÃO DA PREMISSA (02/09, com o Console já atualizado): não rendeu
  // "~1 avaliação" — rendeu 63 em 3 dias (27–29/08, média 4,9; 76% das de
  // agosto). O Console atrasa 1–2 dias e a decisão foi tomada olhando um
  // número que ainda não existia.
  // VOLTOU EM 03/09, com a trava que faltava: o `primeiro_gasto` só alcançou
  // 5 aparelhos em 2 dias (exige conta criada + 1º gasto no mesmo dia) e as
  // avaliações ficaram em 1–2/dia. O funil é o único lugar com volume — mas
  // agora quem chama a caixa do Google é a PESSOA, tocando na folha de
  // convite. Quem recusa não gasta a janela de 90 dias, que era a única
  // objeção legítima do commit que matou o gatilho.
  | "plano_pronto"
  // iPhone (23/09): convite depois de uma ação de valor de quem PAGA e VOLTOU
  // (2+ dias de uso). Ver `reservarConviteDeValor`.
  | "momento_valor"
  // 10/10 (1.0.14, atrás de AVALIACAO_V14): os momentos da MISSÃO EM DOSES —
  // quem dispara é a missão (agente dela), por `pedirAvaliacaoPorMissao`.
  | MotivoDaMissao;

/** Os momentos da missão em doses que podem pedir nota (10/10). */
export type MotivoDaMissao = "missao_dose_concluida" | "missao_completa" | "plano_amanha_definido";
export const MOTIVOS_DA_MISSAO: ReadonlySet<string> = new Set<MotivoDaMissao>(["missao_dose_concluida", "missao_completa", "plano_amanha_definido"]);

const lerNumero = (chave: string): number => {
  try {
    return Number(localStorage.getItem(chave) ?? 0) || 0;
  } catch {
    return 0;
  }
};

/** iPhone? Lê o global do Capacitor direto (mesmo motivo do native-shell: nada
 *  de import novo no caminho da web, e os testes antigos mockam o native-shell). */
export const noIPhone = (): boolean => {
  try {
    const c = (window as { Capacitor?: { getPlatform?: () => string } }).Capacitor;
    return c?.getPlatform?.() === "ios";
  } catch {
    return false;
  }
};

/* ─────────────────────────────────────────────────────────────────────────
 * iPHONE: NOTA SÓ DE QUEM PAGA E VOLTOU (23/09, ordem do dono).
 *
 * Medido 17–23/09: 1.659 pedidos de avaliação no iPhone, 1.608 (97%) no
 * "plano pronto" do funil — ninguém ali tinha pago nem usado o app, e 1.560
 * nunca pagaram. O cliente que usa foi pedido 51 vezes. As notas baixas
 * vinham de quem instalou pelo anúncio, fez o quiz, foi pedido pra avaliar e
 * caiu no paywall.
 *
 * Regra nova, SÓ no iPhone (o Android segue como estava):
 *   - nada de pedido no funil;
 *   - o momento de valor (motivo "momento_valor") só vale pra quem PAGA
 *     (fora do trial), usou o app em 2+ dias diferentes, e ACABOU de
 *     concluir uma ação de valor (lançar gasto, treino, hábito, conta, água…);
 *   - uma semana entre reservas e 90 dias depois de um pedido real (o
 *     "Agora não" da folha antiga não conta mais: era recusa da folha, não da Apple).
 *
 * 1.0.16 (17/10, dono): a NOSSA folha "Deixar minha nota / Agora não" saiu do
 * iPhone — 13–17/10: 43 vistas, 41 "Agora não", 2 aceites. No lugar, com as
 * MESMAS regras de quem e quando, o pedido é a caixinha nativa da Apple
 * (SKStoreReviewController, o mesmo dos motivos diretos). Ver
 * `pedirAvaliacaoDeValor`. O evento app_avaliacao_convite deixa de existir
 * no iPhone; fica o app_avaliacao_pedida com motivo "momento_valor".
 * ───────────────────────────────────────────────────────────────────────── */
const CHAVE_DIAS_DE_USO = "core-dias-de-uso";
const CHAVE_RECUSAS_VALOR = "core-avaliacao-valor-recusas";
export const DIAS_MINIMOS_PRA_CONVIDAR = 2;

/** Os momentos em que o iPhone pede a caixinha direto (03/10): os de uso do Android — nunca o funil nem o 1º gasto.
 *  10/10: + os da missão em doses (só chegam aqui por `pedirAvaliacaoPorMissao`, atrás da chave AVALIACAO_V14). */
export const MOTIVOS_DIRETOS_NO_IPHONE = new Set<MotivoAvaliacao>([
  "sequencia_habito", "conta_paga", "retrospectiva", "extrato_importado", "meta_batida", "desafio_concluido",
  "missao_dose_concluida", "missao_completa", "plano_amanha_definido",
  // 1.0.16: o momento de valor (pagante + 2 dias) — só chega aqui por `pedirAvaliacaoDeValor`.
  "momento_valor",
]);

/** Ações que contam como "acabei de conseguir algo" → rótulo da folha. */
export const ACOES_DE_VALOR: Record<string, string> = {
  first_transaction: "Gasto lançado",
  first_bill: "Conta registrada",
  first_income: "Receita lançada",
  first_fixed_expense: "Gasto fixo salvo",
  first_workout: "Treino registrado",
  first_habit: "Hábito marcado",
  first_water_log: "Água registrada",
  first_meal: "Refeição registrada",
  first_task: "Tarefa salva",
  first_schedule: "Rotina atualizada",
  first_goal: "Meta salva",
  first_investment: "Investimento salvo",
};

const hojeLocal = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const lerDias = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE_DIAS_DE_USO) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
};

/** Marca hoje como dia de uso (distintos, últimos 60). Devolve quantos dias. */
export function registrarDiaDeUso(agora = new Date()): number {
  const hoje = hojeLocal(agora);
  const dias = lerDias();
  if (!dias.includes(hoje)) {
    dias.push(hoje);
    try { localStorage.setItem(CHAVE_DIAS_DE_USO, JSON.stringify(dias.slice(-60))); } catch { /* modo privado */ }
  }
  return Math.min(dias.length, 60);
}

export const diasDeUso = (): number => lerDias().length;

/** A regra pura — sem efeito colateral, testável. */
export function deveConvidarNoMomentoDeValor(o: {
  iphone: boolean; acao: string | null | undefined; pagante: boolean; emTrial: boolean; dias: number;
  podePedir: boolean; conviteRecente: boolean;
}): boolean {
  if (!o.iphone) return false;
  if (!o.acao || !(o.acao in ACOES_DE_VALOR)) return false;
  if (!o.pagante || o.emTrial) return false;
  if (o.dias < DIAS_MINIMOS_PRA_CONVIDAR) return false;
  // 1.0.16: sem a trava de 2 "Agora não" — era da NOSSA folha, que saiu; quem recusou a folha nunca recusou a
  // Apple, e a caixinha já é limitada (3/ano pela Apple; 90 dias e 3 na vida por nós).
  return o.podePedir && !o.conviteRecente;
}

/** Reserva o convite de momento de valor (marca a semana ANTES de a folha abrir). */
export function reservarConviteDeValor(acao: string | null | undefined, { pagante, emTrial }: { pagante: boolean; emTrial: boolean }): boolean {
  const ok = deveConvidarNoMomentoDeValor({
    iphone: noIPhone(), acao, pagante, emTrial, dias: diasDeUso(),
    podePedir: podePedirAvaliacao(), conviteRecente: conviteRecente(),
  });
  if (ok) marcarConvite("core-avaliacao-convite-valor");
  return ok;
}

/**
 * 1.0.16 (iPhone): o momento de valor pede a CAIXINHA da Apple direto — sem a
 * folha nossa na frente. Mesmas regras (`reservarConviteDeValor`: pagante,
 * fora do trial, 2+ dias de uso, ação de valor, semana entre reservas, 90
 * dias/3 na vida). Devolve se a caixinha foi pedida.
 */
export async function pedirAvaliacaoDeValor(acao: string | null | undefined, o: { pagante: boolean; emTrial: boolean }): Promise<boolean> {
  if (!reservarConviteDeValor(acao, o)) return false;
  return pedirAvaliacaoSePuder("momento_valor", { pagante: true, publico: "pagante" });
}

/* ─────────────────────────────────────────────────────────────────────────
 * iPHONE: O TESTE QUE VOLTOU NO DIA 2 TAMBÉM É PEDIDO (1.0.18, dono 22/10).
 *
 * A regra de 23/09 (só pagante) derrubou o volume de ~2,1/dia pra ~0,37/dia (47 notas no iPhone, 4,6). A
 * mudança: quem está no TESTE GRÁTIS com a renovação LIGADA e VOLTOU — está usando o app num dia BRT
 * diferente do da compra do teste E pelo menos 20 h depois dela — também é pedido, no MESMO momento de
 * valor (ação concluída, `ACOES_DE_VALOR`) e com as MESMAS travas (2+ dias de uso, semana entre reservas,
 * 90 dias e 3 na vida, momento ruim, /preview). Quem cancelou o teste (sem renovação) NÃO entra. Só a
 * caixinha nativa da Apple (SKStoreReviewController) — nada de folha nossa nem pergunta antes (5.6.1/5.6.3),
 * e nunca no funil/paywall/1ª abertura nem por cima de outra tela (ver `outraTelaNaFrente` e
 * `rotaDoMomentoDeValorTeste`, que o ConviteDeValor confere). Atrás da chave `avaliacao_teste_dia2`
 * (lib/avaliacao-teste-dia2, padrão "off"). Android: nada muda. Evento: app_avaliacao_pedida com
 * `publico: "teste_dia2"` (o do pagante leva `publico: "pagante"`).
 * ───────────────────────────────────────────────────────────────────────── */
export type PublicoAvaliacao = "pagante" | "teste_dia2";
export const HORAS_MINIMAS_TESTE_DIA2 = 20;

/** As telas onde o pedido do teste pode aparecer: os módulos e a Home (um segmento só — /hoje/demo, funis,
 *  paywall, /planos, /assinatura, /auth, /bem-vindo, /missao… ficam de fora). /treino fica de fora como no pagante. */
const ROTAS_DO_PEDIDO_DO_TESTE: ReadonlySet<string> = new Set([
  "home", "hoje", "financas", "rotina", "saude", "dieta", "estudos", "beleza", "casa", "carreira",
  "desenvolvimento", "detox", "pet", "relacionamentos", "viagens", "hiperfoco", "biblioteca", "modulos",
]);
export function rotaDoMomentoDeValorTeste(caminho: string): boolean {
  const partes = caminho.split("?")[0].split("/").filter(Boolean);
  return partes.length === 1 && ROTAS_DO_PEDIDO_DO_TESTE.has(partes[0]);
}

/** Qualquer outra camada na tela: guias (tour, cartões, intro, doses, dias 2–3, convite do dia, plano de amanhã,
 *  lembrete), festas/adesivos (`data-momento`), folhas e diálogos, o card da recusa e a tela de cobrança, o sino. */
export const SELETOR_OUTRA_TELA =
  '[data-camada-guia], [data-momento], [role="dialog"], [role="alertdialog"], [data-testid="card-recusa"], [data-testid="cobranca-tela-cheia"], [data-testid^="ios-sino"]';
export function outraTelaNaFrente(): boolean {
  try {
    if (document.documentElement.hasAttribute("data-missao-dose")) return true;
    return !!document.querySelector(SELETOR_OUTRA_TELA);
  } catch {
    return true;
  }
}

/** A regra pura do teste no dia 2 — sem efeito colateral, testável. */
export function deveConvidarTesteNoDia2(o: {
  ligada: boolean; iphone: boolean; acao: string | null | undefined; teste: TesteParaAvaliacao | null;
  agora: number; dias: number; podePedir: boolean; conviteRecente: boolean;
}): boolean {
  if (!o.ligada || !o.iphone) return false;
  if (!o.acao || !(o.acao in ACOES_DE_VALOR)) return false;
  const t = o.teste;
  if (!t || !t.ativo || t.cancelado || !t.inicioMs) return false;
  if (o.agora - t.inicioMs < HORAS_MINIMAS_TESTE_DIA2 * 3600_000) return false;
  if (diaBRT(new Date(o.agora)) === diaBRT(new Date(t.inicioMs))) return false;
  if (o.dias < DIAS_MINIMOS_PRA_CONVIDAR) return false;
  return o.podePedir && !o.conviteRecente;
}

/**
 * O pedido do teste no dia 2 (chamado pelo ConviteDeValor quando o do pagante não vale). Lê o teste na loja
 * (RevenueCat: ativo, cancelado, início) só depois das travas baratas; `aindaPode` é conferido de novo depois
 * dessa leitura (a tela pode ter mudado). Reserva a semana ANTES de pedir. Devolve se a caixinha foi pedida.
 */
export async function pedirAvaliacaoTesteDia2(
  acao: string | null | undefined,
  { aindaPode = () => true, lerTeste }: { aindaPode?: () => boolean; lerTeste?: () => Promise<TesteParaAvaliacao | null> } = {},
): Promise<boolean> {
  if (!avaliacaoTesteDia2Ligada() || !noIPhone()) return false;
  if (!acao || !(acao in ACOES_DE_VALOR)) return false;
  if (diasDeUso() < DIAS_MINIMOS_PRA_CONVIDAR || !podePedirAvaliacao() || conviteRecente()) return false;
  let teste: TesteParaAvaliacao | null = null;
  try {
    teste = lerTeste ? await lerTeste() : await (await import("@/lib/revenuecat")).testeParaAvaliacao();
  } catch { return false; }
  if (!aindaPode()) return false;
  const ok = deveConvidarTesteNoDia2({
    ligada: avaliacaoTesteDia2Ligada(), iphone: noIPhone(), acao, teste, agora: Date.now(), dias: diasDeUso(),
    podePedir: podePedirAvaliacao(), conviteRecente: conviteRecente(),
  });
  if (!ok) return false;
  marcarConvite("core-avaliacao-convite-teste-dia2");
  return pedirAvaliacaoSePuder("momento_valor", { forte: true, publico: "teste_dia2" });
}

/** "Agora não" da folha antiga de valor. 1.0.16: a folha saiu do iPhone e a contagem não barra mais nada
 *  (a chave fica só pra não quebrar quem lê/limpa o aparelho). */
export function registrarRecusaDeValor(): void {
  try { localStorage.setItem(CHAVE_RECUSAS_VALOR, String(lerNumero(CHAVE_RECUSAS_VALOR) + 1)); } catch { /* noop */ }
}

/**
 * As travas que valem pra QUALQUER pedido — sem efeito colateral nenhum.
 *
 * Existe separada porque a folha de convite (ConviteAvaliacao) precisa saber
 * ANTES de aparecer se o toque no botão vai dar em alguma coisa: botão que
 * às vezes não faz nada é exatamente a experiência quebrada que a regra 2
 * evita. (A cota do próprio Google continua opaca — mas num aparelho que
 * nunca foi perguntado ela está inteira.)
 */
export function podePedirAvaliacao(): boolean {
  // Só no app da loja: na web a caixa não existe (e o plugin rejeita).
  if (!isNativeShell()) return false;
  // (22/12) app no fundo: ninguém vê a caixinha, mas o pedido contaria 1 dos 3 e fecharia a janela. 12 dias no iPhone:
  // ~15 de 259 pedidos caíram colados na saída do app (salvou e saiu antes do 1,5 s).
  try { if (document.visibilityState === "hidden") return false; } catch { /* noop */ }
  // Na DEMO do funil os módulos são os REAIS (/preview) — sem este guard, o
  // turista de 30s marcando a conta de exemplo seria convidado a avaliar: o
  // exato erro do pedido-no-funil que morreu em 28/08.
  try { if (ehCaminhoDeDemo(window.location.pathname)) return false; } catch { /* noop */ }
  // 10/10: quem acabou de ver "seu pagamento não passou", abriu o cancelamento ou
  // recebeu o presente de 69,90 (24 h), ou teve erro nesta sessão, não é pedido —
  // a nota vem baixa e a cota é de 3/ano. Ver lib/momento-ruim.
  if (momentoRuimRecente() || erroNaSessao()) return false;
  if (lerNumero(CHAVE_TOTAL) >= MAXIMO_NA_VIDA) return false;
  const ultima = lerNumero(CHAVE_ULTIMA);
  const dias = ultima ? (Date.now() - ultima) / 86_400_000 : Infinity;
  return dias >= (noIPhone() ? DIAS_ENTRE_PEDIDOS_IPHONE : DIAS_ENTRE_PEDIDOS);
}

const CHAVE_PRIMEIRO_GASTO = "core-avaliacao-primeiro-gasto";
const CHAVE_CONVITE_FUNIL = "core-avaliacao-convite-funil";
/** Carimbo do último convite MOSTRADO (qualquer motivo). A cota do Google já
 *  é protegida por `podePedirAvaliacao`, mas ela só conta pedido REAL — duas
 *  folhas seguidas em dias diferentes passariam pelas duas e viveriam como
 *  insistência. Uma semana entre convites resolve sem tabela nova. */
const CHAVE_CONVITE_EM = "core-avaliacao-convite-em";
const ESPERA_ENTRE_CONVITES_MS = 7 * 24 * 3600_000;

const conviteRecente = (): boolean => {
  const quando = lerNumero(CHAVE_CONVITE_EM);
  return quando > 0 && Date.now() - quando < ESPERA_ENTRE_CONVITES_MS;
};

const marcarConvite = (chave: string) => {
  try {
    localStorage.setItem(chave, "1");
    localStorage.setItem(CHAVE_CONVITE_EM, String(Date.now()));
  } catch { /* modo privado */ }
};

/**
 * Reserva o convite do FIM DO FUNIL — uma vez por aparelho.
 *
 * Onde: o passo em que o plano aparece montado, antes de qualquer preço. É o
 * pico da jornada e o único ponto do app com volume de verdade (o funil vê
 * ~300 pessoas/dia; o primeiro gasto, 2–5).
 *
 * O que este portão NÃO faz, e é o ponto: não gasta a janela de 90 dias. A
 * folha só CONVIDA; `pedirAvaliacaoSePuder` (e portanto a cota) só roda se a
 * pessoa tocar em "Deixar minha nota". Quem toca em "Agora não" continua
 * inteiro pros momentos de valor de quem vira usuário de verdade.
 */
export function reservarConviteDoFunil(): boolean {
  if (noIPhone()) return false; // 23/09: no iPhone, nada de pedido no funil
  if (!podePedirAvaliacao()) return false;
  if (lerNumero(CHAVE_CONVITE_FUNIL)) return false;
  if (conviteRecente()) return false;
  marcarConvite(CHAVE_CONVITE_FUNIL);
  return true;
}

/**
 * Esta pessoa já lançou algum gasto — no mês corrente ou em qualquer mês
 * arquivado (`finance-{ano}-{mes}-expenses`), variável ou fixo, em qualquer
 * perfil (PF/PJ)? Lê o localStorage direto: é a mesma fonte que a tela lê,
 * hidratada do servidor no login — quem já usava o CORE em outro aparelho
 * chega aqui com o histórico e NÃO é tratado como novato.
 *
 * @param exceto id do gasto que acabou de ser salvo — dependendo de quando o
 *   estado persiste, ele já pode estar no disco na hora desta leitura, e um
 *   gasto não pode ser "anterior" a si mesmo.
 */
export function jaLancouGastoAntes(userId: string | null | undefined, exceto?: string): boolean {
  const prefixo = userKeyOf(userId, "finance-");
  if (!prefixo) return false;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const chave = localStorage.key(i);
      if (!chave || !chave.startsWith(prefixo)) continue;
      if (!/^(\d{4}-[^-]+-)?(fixed-)?expenses$/.test(chave.slice(prefixo.length))) continue;
      const lista = JSON.parse(localStorage.getItem(chave) ?? "null");
      if (Array.isArray(lista) && lista.some((g) => g && g.id !== exceto)) return true;
    }
  } catch { /* JSON estranho ou modo privado: na dúvida, não é novato */ return true; }
  return false;
}

/**
 * Reserva a única chance de convidar no primeiro gasto — uma por aparelho.
 *
 * Devolve `true` só quando vale mostrar a folha: app da loja, cota nossa
 * livre, conta logada, nunca convidado antes neste aparelho e nenhum gasto
 * anterior em nenhum mês. Marca a chance como usada ANTES de a folha abrir —
 * fechar o app com ela na tela não pode fazê-la voltar na reabertura.
 *
 * O que NÃO faz: gastar a janela de 90 dias. Essa só é consumida se a pessoa
 * tocar em "Deixar minha nota" (aí `pedirAvaliacaoSePuder` grava). Quem
 * recusa continua elegível pros momentos de valor de sempre.
 */
export function reservarConvitePrimeiroGasto(userId: string | null | undefined, gastoId?: string): boolean {
  if (!userId) return false;
  // iPhone (23/09): o 1º gasto é no dia da compra, muitas vezes no trial —
  // lá o convite é só o de momento de valor (paga + 2 dias de uso).
  if (noIPhone()) return false;
  if (!podePedirAvaliacao()) return false;
  if (lerNumero(CHAVE_PRIMEIRO_GASTO)) return false;
  if (conviteRecente()) return false;
  if (jaLancouGastoAntes(userId, gastoId)) return false;
  marcarConvite(CHAVE_PRIMEIRO_GASTO);
  return true;
}

/**
 * Pede a avaliação se — e só se — for uma boa hora.
 *
 * Devolve `true` quando o pedido foi realmente disparado. Nunca lança: se o
 * plugin falhar (build antiga, Play Services fora), a chamada é silenciosa.
 * O chamador não deve mudar de tela por causa disso; a caixa do Google aparece
 * por cima e some sozinha.
 *
 * @param pagante quem já comprou tem prioridade — passou pelo produto inteiro
 *   e tem opinião formada. Quem está no gratuito só é convidado depois de dois
 *   momentos de valor (`vezes`), pra não pedir nota de quem mal usou.
 * @param forte pico único da jornada (ex.: diagnóstico do funil) — dispensa a
 *   regra das duas vezes, porque esse momento só acontece uma vez e é
 *   exatamente onde os concorrentes colhem as avaliações deles.
 */
export async function pedirAvaliacaoSePuder(
  motivo: MotivoAvaliacao,
  { pagante = false, vezes = 1, forte = false, tocouParaAvaliar = false, publico }: { pagante?: boolean; vezes?: number; forte?: boolean; tocouParaAvaliar?: boolean; publico?: PublicoAvaliacao } = {},
): Promise<boolean> {
  if (!pagante && !forte && vezes < 2) return false;
  /* iPHONE (03/10, dono: "vê como a Play faz e faz igual"): a caixinha da Apple volta nos MESMOS momentos de uso do
   * Android (sequência, conta paga, retrospectiva, extrato…) — e continua FORA do funil (plano pronto e 1º gasto seguem
   * desligados: 97% dos pedidos de 17–23/09 iam pra quem nunca usou). A trava a mais do iPhone: 2+ dias de uso — quem
   * está no teste grátis só é pedido depois de VOLTAR num 2º dia (a Apple mostra no máx 3×/ano; não gastar no 1º dia).
   * Medido 26/09–02/10: a folha de convite do iPhone teve 4 vistas e 0 aceites; o Android, com pedido direto, ~370. */
  if (noIPhone() && !tocouParaAvaliar) {
    if (!MOTIVOS_DIRETOS_NO_IPHONE.has(motivo)) return false;
    if (diasDeUso() < DIAS_MINIMOS_PRA_CONVIDAR) return false;
  }
  /* iPHONE, TOQUE EXPLÍCITO (18/09): a caixinha da Apple (SKStoreReviewController)
   * é uma SUGESTÃO — a Apple decide se mostra, no máximo 3× por ano, e não
   * avisa quando não mostra. 454 pedidos em 7 dias no iPhone renderam poucas
   * notas. Quando a pessoa TOCOU em "Deixar minha nota", ela quer avaliar:
   * abre a página de avaliação da App Store direto (permitido: é ação dela). */
  if (tocouParaAvaliar) {
    try {
      const { Capacitor } = await import("@capacitor/core");
      if (Capacitor.getPlatform() === "ios") {
        const total = lerNumero(CHAVE_TOTAL);
        trackEvent("app_avaliacao_pedida", { motivo, pagante, vezes, ordem: total + 1, loja_direto: true });
        // 10/10: conta no total da vida também (antes só a caixinha contava — a
        // régua de 3 pedidos valia só pra metade dos caminhos).
        try { localStorage.setItem(CHAVE_ULTIMA, String(Date.now())); localStorage.setItem(CHAVE_TOTAL, String(total + 1)); } catch { /* noop */ }
        window.location.href = URL_AVALIAR_IOS;
        return true;
      }
    } catch { /* cai na caixinha */ }
  }
  // shell, /preview, 3 na vida, 90 dias — as travas comuns moram numa função
  // só, pra folha de convite conferir as mesmas antes de aparecer.
  if (!podePedirAvaliacao()) return false;
  const total = lerNumero(CHAVE_TOTAL);

  try {
    const { InAppReview } = await import("@capacitor-community/in-app-review");
    // Grava ANTES de abrir: se a pessoa fechar o app com a caixa na tela, o
    // pedido já aconteceu do ponto de vista dela — sem isso, reabrir o app
    // dispararia de novo e viraria a insistência que a regra 3 evita.
    try {
      localStorage.setItem(CHAVE_ULTIMA, String(Date.now()));
      localStorage.setItem(CHAVE_TOTAL, String(total + 1));
    } catch { /* modo privado: segue, o Google ainda tem a cota dele */ }

    trackEvent("app_avaliacao_pedida", { motivo, pagante, vezes, ordem: total + 1, ...(publico ? { publico } : {}) });
    await InAppReview.requestReview();
    return true;
  } catch {
    // Plugin ausente ou Play Services indisponível. Sem alarde: avaliação
    // nunca pode atrapalhar o que a pessoa estava fazendo.
    return false;
  }
}

/* v106 (05/09): pedido DIRETO no "plano pronto", uma vez por aparelho — a folha de convite (vc98) convertia 6%. Portado do v105. */
const CHAVE_PLANO_PRONTO = "core-avaliacao-plano-pronto";

/**
 * O pedido DIRETO no "plano pronto" (v105, 05/09) — a caixa do Google, sem
 * folha nossa na frente. Uma vez por aparelho.
 *
 * A EVIDÊNCIA (por que a folha de convite perdeu): na central, a folha
 * ConviteAvaliacao na variante do plano teve 107 vistas, 4 aceites (3,7%) e
 * 99 recusas em 03–04/09. O pedido direto no MESMO momento, enquanto viveu
 * (27–29/08), colheu 63 avaliações em 3 dias. A folha protegia a janela de
 * 90 dias de quem recusava — mas 96% recusavam, e a janela protegida não
 * virou avaliação em lugar nenhum (o primeiro_gasto segue em 1–2/dia).
 *
 * As travas: `podePedirAvaliacao()` (só no shell, nunca em /preview, 3 na
 * vida, 90 dias) e a chave do aparelho — marcada ANTES de abrir, pra fechar
 * o app com a caixa na tela não fazê-la voltar. Quando as travas comuns
 * barram, a chance do aparelho NÃO é gasta: o momento pode voltar a valer
 * quando a janela abrir.
 *
 * Devolve `true` só quando a caixa foi realmente pedida.
 */
export async function pedirAvaliacaoPlanoPronto(): Promise<boolean> {
  if (noIPhone()) return false; // 23/09: 97% das notas do iPhone vinham daqui, de quem nunca usou
  if (!podePedirAvaliacao()) return false;
  if (lerNumero(CHAVE_PLANO_PRONTO)) return false;
  try { localStorage.setItem(CHAVE_PLANO_PRONTO, "1"); } catch { /* modo privado */ }
  return pedirAvaliacaoSePuder("plano_pronto", { forte: true });
}

/** A tela de trás (a lista dos meses) termina de aparecer antes de a caixinha abrir. */
export const ATRASO_DEPOIS_DA_RETRO_MS = 1200;

/**
 * A retrospectiva NOVA (tela cheia, out/2026 em diante) pede a nota DEPOIS de fechar, e só de quem viu até o último card.
 *
 * O pedido morava só na antiga (MonthlyWrapped, aos 12 s); a nova saiu sem. (Os poucos pedidos de 01–03/12 não vêm
 * daqui: quase todo iPhone ainda abria a antiga, e o que barrava era a janela de 90 dias.) Nunca por cima da
 * retrospectiva (tem vídeo e folha de compartilhar) nem do que ficou atrás dela: em 1,2 s dá tempo de abrir outro mês,
 * e quem está sem acesso tem o paywall ali; o aviso de pagamento recusado também. Com outra tela na frente não pede e
 * não gasta nada. As outras travas são as de sempre, em `pedirAvaliacaoSePuder`.
 */
export function pedirAvaliacaoDepoisDaRetro(chegouAoFim: boolean): void {
  if (!chegouAoFim) return;
  window.setTimeout(() => {
    // [data-tela] = a retrospectiva antiga aberta (não é role="dialog")
    if (outraTelaNaFrente() || document.querySelector("[data-tela]")) return;
    void pedirAvaliacaoSePuder("retrospectiva", { forte: true });
  }, ATRASO_DEPOIS_DA_RETRO_MS);
}

/* ─────────────────────────────────────────────────────────────────────────
 * 1.0.14 (10/10): MISSÃO EM DOSES + "AVALIAR O CORE" NO MENU — ver lib/avaliacao-v14.
 * ───────────────────────────────────────────────────────────────────────── */

export const URL_AVALIAR_IOS = "itms-apps://itunes.apple.com/app/id6806913181?action=write-review";
export const URL_AVALIAR_ANDROID = "https://play.google.com/store/apps/details?id=br.com.coreaplicativo.app";
/** A comemoração da missão (anel, confete) leva ~1 s; a caixinha só depois dela. */
export const ATRASO_DEPOIS_DA_COMEMORACAO_MS = 1500;

/**
 * O pedido que a MISSÃO EM DOSES faz (quem chama é o agente da missão, no fim
 * da comemoração de cada passo / do plano de amanhã / da missão completa).
 *
 * Travas, além das de sempre (`pedirAvaliacaoSePuder`: shell, /preview, 3 na
 * vida, 90 dias, momento ruim): a chave AVALIACAO_V14 e 2+ dias de uso NAS
 * DUAS lojas — o passo do dia 1 é cedo demais pra qualquer um; voltar no dia 2
 * é o momento (44% de quem volta no dia 2 paga). Espera 1,5 s depois da
 * comemoração. Devolve se a caixinha foi pedida.
 */
export function pedirAvaliacaoPorMissao(motivo: MotivoDaMissao, { pagante = false }: { pagante?: boolean } = {}): Promise<boolean> {
  if (!avaliacaoV14Ligada()) return Promise.resolve(false);
  if (!MOTIVOS_DA_MISSAO.has(motivo)) return Promise.resolve(false);
  if (registrarDiaDeUso() < DIAS_MINIMOS_PRA_CONVIDAR) return Promise.resolve(false);
  if (!podePedirAvaliacao()) return Promise.resolve(false);
  return new Promise<boolean>((resolver) => {
    setTimeout(() => {
      pedirAvaliacaoSePuder(motivo, { pagante, forte: true }).then(resolver, () => resolver(false));
    }, ATRASO_DEPOIS_DA_COMEMORACAO_MS);
  });
}

/**
 * "Avaliar o CORE" em Ajustes (menu da conta) — ação da PESSOA, nunca a caixinha
 * (a diretriz do Google proíbe botão que às vezes não faz nada; a da Apple só
 * mostra quando quer). iPhone: a tela de escrever a avaliação na App Store;
 * Android: a ficha na Play. Conta no total/última como um pedido (quem acabou
 * de avaliar pelo menu não precisa ser pedido de novo por 90 dias).
 */
export function abrirPaginaDeAvaliacao(origem = "menu"): boolean {
  if (!isNativeShell()) return false;
  const iphone = noIPhone();
  const total = lerNumero(CHAVE_TOTAL);
  trackEvent("app_avaliacao_pedida", { motivo: "menu", origem, loja_direto: true, ordem: total + 1, loja: iphone ? "ios" : "android" });
  try { localStorage.setItem(CHAVE_ULTIMA, String(Date.now())); localStorage.setItem(CHAVE_TOTAL, String(total + 1)); } catch { /* noop */ }
  try {
    if (iphone) window.location.href = URL_AVALIAR_IOS;
    else window.open(URL_AVALIAR_ANDROID, "_blank", "noopener");
    return true;
  } catch {
    return false;
  }
}
