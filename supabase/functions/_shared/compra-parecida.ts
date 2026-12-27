/**
 * A COMPRA DO SITE COM O E-MAIL DIGITADO ERRADO (27/12).
 *
 * Quem erra uma letra do e-mail na compra paga, entra no app com o e-mail certo, cai numa conta vazia e vê o preço de novo.
 * Até aqui isso só se resolvia quando a pessoa reclamava e o suporte passava a compra de conta. Agora o check-subscription
 * procura sozinho, na hora em que a conta sem acesso abre o app.
 *
 * Só libera quando TUDO isto vale:
 *   · a conta que abriu não tem nenhum acesso e PROVOU que o e-mail é dela (Google, Apple ou código; senha não prova: `emailProvado`);
 *   · existe UMA compra do site (Stripe, vitalício, ativa) dos últimos 30 dias com e-mail quase igual (`emailParecido`);
 *   · na conta dessa compra ninguém entrou depois de pagar (`ninguemUsa`);
 *   · essa compra ainda não liberou outra conta (a trava em webhook_events: uma compra libera no máximo UMA conta a mais).
 * Achou duas compras, ou alguém já entrou na outra conta: não faz nada, fica pro suporte.
 *
 * A linha da compra NÃO sai de onde está: a conta certa ganha uma linha igual, com o mesmo pagamento e valor zero. Assim
 *   · se um dia forem duas pessoas parecidas de verdade, ninguém perde o que pagou;
 *   · a venda não conta duas vezes (os painéis ignoram valor zero);
 *   · o estorno desliga as duas, porque o stripe-webhook corta pelo pagamento.
 *
 * Desligar sem publicar: COMPRA_PARECIDA=off nas variáveis das funções.
 */
export type Parecido = "mesma_caixa" | "letra" | "numero" | "dominio" | "outro_provedor";

const GMAIL = new Set(["gmail.com", "googlemail.com", "gmail.com.br"]);
const PROVEDORES = new Set([
  ...GMAIL, "hotmail.com", "hotmail.com.br", "outlook.com", "outlook.com.br", "live.com", "msn.com",
  "icloud.com", "me.com", "mac.com", "yahoo.com", "yahoo.com.br", "ymail.com", "bol.com.br", "uol.com.br", "terra.com.br",
]);
/** nome que qualquer empresa tem: igual em dois domínios não quer dizer nada */
const DE_EMPRESA = /^(contato|gerencia|gerente|financeiro|administrativo|administracao|comercial|atendimento|escritorio|secretaria|recepcao|suporte|vendas|compras|diretoria|marketing)\d*$/;

const partes = (email: string): { nome: string; dominio: string } | null => {
  const e = email.trim().toLowerCase(), i = e.lastIndexOf("@");
  if (i < 1 || i === e.length - 1) return null;
  const dominio = e.slice(i + 1), nome = e.slice(0, i).split("+")[0];
  // o Gmail ignora os pontos: maria.silva e mariasilva são a mesma caixa
  return nome ? { nome: GMAIL.has(dominio) ? nome.replace(/\./g, "") : nome, dominio } : null;
};

/** Letra a mais, a menos, trocada, ou duas vizinhas invertidas. Passou de 2, devolve 3 (não interessa o quanto). */
export function distancia(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let antes: number[] = [], linha = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const nova = [i];
    for (let j = 1; j <= b.length; j++) {
      nova[j] = Math.min(linha[j] + 1, nova[j - 1] + 1, linha[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) nova[j] = Math.min(nova[j], antes[j - 2] + 1);
    }
    antes = linha; linha = nova;
  }
  return Math.min(linha[b.length], 3);
}

/** O e-mail da compra é o da conta com um erro de digitação? (null = não dá pra dizer) */
export function emailParecido(daConta: string, daCompra: string): Parecido | null {
  const a = partes(daConta), b = partes(daCompra);
  if (!a || !b) return null;
  const letras = Math.min(a.nome.length, b.nome.length);
  if (a.dominio === b.dominio || (GMAIL.has(a.dominio) && GMAIL.has(b.dominio))) {
    if (a.nome === b.nome) return "mesma_caixa";
    const d = distancia(a.nome, b.nome);
    if (letras < 6 || d > 2 || (d === 2 && letras < 9)) return null;
    // só o número muda (ana.paula12 e ana.paula13): pode ser outra pessoa
    return a.nome.replace(/\d/g, "") === b.nome.replace(/\d/g, "") ? "numero" : "letra";
  }
  if (a.nome !== b.nome || letras < 6 || DE_EMPRESA.test(a.nome)) return null;
  if (distancia(a.dominio, b.dominio) <= 2) return "dominio";
  return letras >= 8 && PROVEDORES.has(a.dominio) && PROVEDORES.has(b.dominio) ? "outro_provedor" : null;
}

const DIA = 86_400_000;
const JANELA_MS = 30 * DIA;
/** `numero` é o único caso em que duas pessoas de verdade se parecem: só vale pra compra recente */
const JANELA_NUMERO_MS = 2 * DIA;
const PRAZO_MS = 4000;
const DEZ_MIN = 600_000;
/** o banco não devolve mais que isto numa consulta: veio cheio, não dá pra saber se a compra achada é a única */
const LIMITE = 1000;
/** trava desta mesma conta, sem a linha: até aqui a outra chamada ainda pode estar gravando; depois disto ela morreu no meio */
const TRAVA_VELHA_MS = 30_000;

type Linha = {
  user_id?: string | null; customer_email?: string | null; created_at?: string | null; abacatepay_billing_id?: string | null;
  plan?: string | null; billing_period?: string | null; current_period_start?: string | null; current_period_end?: string | null;
};
// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = { from: (t: string) => any; auth: { admin: any } };
export type Conta = {
  id: string; email?: string | null; email_confirmed_at?: string | null;
  identities?: Array<{ provider?: string; identity_data?: { email?: string | null } | null }> | null;
};

const porGoogleOuApple = (conta: Conta): boolean => {
  const meu = (conta.email ?? "").trim().toLowerCase();
  return !!meu && (conta.identities ?? []).some((i) => (i.provider === "google" || i.provider === "apple") && (i.identity_data?.email ?? "").trim().toLowerCase() === meu);
};
/**
 * A pessoa provou que o e-mail é dela? Google e Apple provam; o código que chega na caixa também. Senha não prova: neste projeto o cadastro com
 * senha não confirma o e-mail, e qualquer um poderia criar a conta com o e-mail parecido de outra pessoa. O token já foi conferido por quem chama.
 */
export function emailProvado(conta: Conta, token = ""): boolean {
  if (!conta.email?.trim()) return false;
  if (porGoogleOuApple(conta)) return true;
  try {
    const { amr } = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return Array.isArray(amr) && amr.some((m: { method?: string }) => m?.method === "otp");
  } catch {
    return false;
  }
}

/** o trecho do nome como padrão de busca: caractere especial vale ele mesmo, e entre as letras pode ter um ponto (ana.silva = anasilva) */
const padrao = (s: string) => [...s].map((c) => c.replace(/[\\^$.|?*+()[\]{}-]/, "\\$&")).join("\\.?");
/** ninguém usa a conta da compra: nunca entraram, ou só a sessão que o próprio site abre pra cobrar (a conta nasce ali, minutos antes de pagar) */
const ninguemUsa = (u: { created_at?: string | null; last_sign_in_at?: string | null }, pago: number) =>
  !u.last_sign_in_at || (Date.parse(u.created_at ?? "") >= pago - DEZ_MIN && Date.parse(u.last_sign_in_at) <= pago);

/** A compra desta pessoa, ou null. `jaLiberou` = outra chamada acabou de liberar esta conta (o app pergunta 2x ao entrar). */
export async function acharCompraParecida(admin: Admin, conta: Conta, agora: number): Promise<{ linha: Linha; tipo: Parecido } | "jaLiberou" | null> {
  const eu = partes(conta.email ?? "");
  if (!eu || eu.nome.length < 6 || eu.dominio === "privaterelay.appleid.com") return null;
  // o começo OU o fim do nome tem que bater (um erro só estraga os dois se for a inversão bem no meio de um nome curto); a regra de verdade é a de cima
  const k = eu.nome.length >= 8 ? 4 : 3;
  const { data, error: naoLeu } = await admin.from("subscriptions")
    .select("user_id, customer_email, created_at, abacatepay_billing_id, plan, billing_period, current_period_start, current_period_end")
    .eq("payment_method", "stripe").eq("status", "active").eq("plan", "lifetime").gte("created_at", new Date(agora - JANELA_MS).toISOString())
    .filter("customer_email", "imatch", `^${padrao(eu.nome.slice(0, k))}|${padrao(eu.nome.slice(-k))}(\\+[^@]*)?@`).limit(LIMITE);
  if (data && data.length >= LIMITE) console.log("[COMPRA-PARECIDA] busca cheia: resgate parado pra este nome, apertar o padrão");
  if (naoLeu || !data || data.length >= LIMITE) return null;
  const linhas = (data as Linha[]).filter((l) => l.user_id && l.customer_email && l.abacatepay_billing_id);
  if (linhas.some((l) => l.user_id === conta.id)) return "jaLiberou";
  const achadas = new Map<string, { linha: Linha; tipo: Parecido }>();
  for (const linha of linhas) {
    const tipo = emailParecido(conta.email!, linha.customer_email!);
    const idade = agora - Date.parse(linha.created_at ?? "");
    if (tipo && !(tipo === "numero" && !(idade <= JANELA_NUMERO_MS))) achadas.set(linha.user_id!, { linha, tipo });
  }
  if (achadas.size !== 1) return null;
  const [achada] = achadas.values();
  const { data: dona, error } = await admin.auth.admin.getUserById(achada.linha.user_id);
  return error || !dona?.user || !ninguemUsa(dona.user, Date.parse(achada.linha.created_at ?? "")) ? null : achada;
}

/** true = vale reler a assinatura da conta (quem chama relê e decide). Erro ou demora = false: a tela segue como era. */
export async function liberarCompraParecida(admin: Admin, conta: Conta, a: { ligado: boolean; token?: string; agora?: number; prazoMs?: number; esperaMs?: number }): Promise<boolean> {
  if (!a.ligado || !conta.email || !conta.email_confirmed_at || !emailProvado(conta, a.token)) return false;
  const agora = a.agora ?? Date.now();
  const fazer = async (): Promise<boolean> => {
    const achada = await acharCompraParecida(admin, conta, agora);
    if (!achada) return false;
    if (achada === "jaLiberou") return true;
    const { linha, tipo } = achada;
    if (!porGoogleOuApple(conta)) {
      // o botão "Abrir o CORE" do site (porta-handoff) também dá sessão de código, sem ninguém ter aberto a caixa de e-mail
      const { data: link, error } = await admin.from("porta_handoff").select("codigo_hash").eq("user_id", conta.id).like("usado_por", "app:%").limit(1);
      if (error || link?.length) return false;
    }
    const trava = `compra-parecida:${linha.abacatepay_billing_id}`;
    const { error: ocupada } = await admin.from("webhook_events").insert({ id: trava, source: "compra-parecida", event: conta.id });
    if (ocupada) {
      // a outra chamada desta mesma conta está gravando agora, ou a compra já liberou outra conta
      await new Promise((ok) => setTimeout(ok, a.esperaMs ?? 500));
      const { data: dona } = await admin.from("webhook_events").select("event, processed_at").eq("id", trava).maybeSingle();
      if (dona?.event !== conta.id) return false;
      const { data: minha } = await admin.from("subscriptions").select("id").eq("user_id", conta.id).eq("abacatepay_billing_id", linha.abacatepay_billing_id).limit(1);
      if (minha?.length) return true;
      // trava nova sem a linha: a outra chamada ainda está gravando, e o app pergunta de novo. Velha: ela morreu no meio, grava agora
      if (!(agora - Date.parse(dona.processed_at ?? "") > TRAVA_VELHA_MS)) return false;
      // duas chamadas acharam a mesma trava velha: grava só quem renovar primeiro
      const { data: renovei } = await admin.from("webhook_events").update({ processed_at: new Date(agora).toISOString() }).eq("id", trava).eq("processed_at", dona.processed_at).select("id");
      if (!renovei?.length) return false;
    }
    const { error } = await admin.from("subscriptions").insert({
      user_id: conta.id, customer_email: conta.email!.trim().toLowerCase(), status: "active", payment_method: "stripe", amount_cents: 0,
      plan: linha.plan, billing_period: linha.billing_period, abacatepay_billing_id: linha.abacatepay_billing_id,
      current_period_start: linha.current_period_start, current_period_end: linha.current_period_end,
    });
    if (error) {
      await admin.from("webhook_events").delete().eq("id", trava).then(() => {}, () => {});
      return false;
    }
    // estornaram a compra bem nesta hora? a linha nova sai junto
    const { data: vale, error: naoSei } = await admin.from("subscriptions").select("id").eq("user_id", linha.user_id).eq("abacatepay_billing_id", linha.abacatepay_billing_id).eq("status", "active").limit(1);
    if (!naoSei && !vale?.length) {
      await admin.from("subscriptions").update({ status: "canceled" }).eq("user_id", conta.id).eq("abacatepay_billing_id", linha.abacatepay_billing_id);
      return false;
    }
    await admin.from("analytics_events").insert({ user_id: conta.id, event_name: "compra_parecida_liberou", event_data: { tipo, de: linha.user_id } }).then(() => {}, () => {});
    return true;
  };
  let relogio: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([fazer(), new Promise<boolean>((ok) => { relogio = setTimeout(() => ok(false), a.prazoMs ?? PRAZO_MS); })]);
  } catch {
    return false;
  } finally {
    clearTimeout(relogio);
  }
}
