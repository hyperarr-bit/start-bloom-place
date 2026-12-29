/**
 * /oferta (04/11) — o CHECKOUT STRIPE EM TELA CHEIA, por cima da página (a pessoa nunca sai do site). Só baixa no toque em comprar
 * (ou ocioso, depois da 1ª pintura) e só na /oferta com a chave CHECKOUT_STRIPE "on" e a pk de verdade (o <head> decide).
 *
 *   abrir   camada fixa (role=dialog, aria-modal, foco preso, scroll de trás travado), uma entrada no histórico (o "voltar" do
 *           navegador / o X / Esc fecham sem sair do site), resumo "CORE · Acesso vitalício · R$ 67,90 · pagamento único" + 3
 *           provas, e-mail (obrigatório, com a correção de domínio da landing), NOSSOS botões Pix | Cartão (Pix marcado) e o botão
 *           de pagar, que diz o que vai acontecer: "Gerar Pix de R$ 67,90" ou "Pagar R$ 67,90". Fica travado até o método carregar.
 *   valor   SEMPRE do servidor: stripe-criar cria/atualiza o PaymentIntent (6790 BRL) e devolve só o client_secret.
 *   Pix     (06/11) NÃO passa pelo Payment Element (o texto dele era "Um código QR será exibido para você escanear").
 *           confirmPixPayment(handleActions:false) → next_action.pix_display_qr_code → QR + copia-e-cola NO NOSSO layout;
 *           espera pelo stripe-status (a cada 3 s e na volta pra aba). O webhook libera o acesso (sem depender desta aba).
 *   cartão  (06/11) Payment Element SÓ de cartão. O PI tem card + pix e, com client_secret, o Element mostraria os dois: por isso ele
 *           nasce SEM intent (mode:"payment", allowedPaymentMethodTypes:["card"], paymentMethodCreation:"manual"), vira um
 *           PaymentMethod (createPaymentMethod) e confirmPayment({clientSecret, confirmParams:{payment_method}, redirect:"if_required"})
 *           confirma no PI do servidor (3DS na mesma tela; banco que exige redirecionamento volta pra
 *           /oferta?payment_intent=…&redirect_status=…, que reabre aqui). O amount do Element é só exibição. O stripe-criar não mudou.
 *           ATENÇÃO: paymentMethodCreation "manual" não aceita parcelas (doc da Stripe). A volta dos 12x precisa trocar isto.
 *           Campo País: fields.billingDetails.address "if_required" (some o que é opcional; não precisa mandar no confirmar).
 *   trocar  (06/11, chave PIX_TROCA_CARTAO, DESLIGADA) "Prefiro pagar com cartão" na tela do Pix. O Pix continua pagável até vencer e a doc da
 *           Stripe só fala em confirmar outro método DEPOIS do vencimento; antes, o caminho documentado é cancelar o PI. Cancelar exige a
 *           chave secreta: o stripe-criar precisa aceitar `trocar_pix`. Sem isso a página fica no Pix (nunca abre o cartão com QR vivo).
 *   carregar (06/11) Stripe.js em segundo plano quando a oferta aparece (preaquecerStripe); ao abrir, stripe-criar e Stripe.js em paralelo.
 *   pago    lojas primeiro, "Já tenho conta? Entrar" (não "Começar"), guia PDF, contato. Pixel Purchase com eventID = id do PI
 *           (a CAPI do servidor manda o mesmo event_id → a Meta conta 1).
 *
 * MEDIÇÃO (06/11; nenhum evento leva e-mail; o braço do teste vem de graça, o evento() da landing põe em todos):
 *   landing_stripe_carregou {ms}          Pix pronto pra gerar (Stripe.js + PI)      landing_stripe_cartao_pronto {ms}  o Element de cartão pronto
 *   landing_stripe_metodo {metodo, via}   SÓ toque de verdade, via "toque" (antes disparava sozinho ao carregar: histórico sem `via` não é escolha)
 *   landing_stripe_email_comecou / _valido   1× por pedido                           landing_stripe_pagar_travado  tocou com o método carregando
 *   landing_stripe_pagar_erro {metodo, etapa, tipo, code}   erro ao tocar em pagar (etapa: criar | validar | cartao | pix | confirmar | excecao)
 *   landing_stripe_saiu {via, fase, metodo, email, carregou, s_aberto, vez} / landing_stripe_voltou {s_fora, fase}   saiu com o checkout aberto
 *   landing_stripe_fechado {via}          agora também o "voltar" do navegador
 *   landing_stripe_carteira {...}         só com MEDIR_CARTEIRA "on" (abaixo)
 *   landing_stripe_pix_trocou {ok, motivo}   só com PIX_TROCA_CARTAO "on"
 *   landing_stripe_ja_tem {metodo}        28/12: tocou em pagar com um e-mail que já tem o CORE pra sempre (nada foi cobrado)
 *
 * 23/11 (/tudo): duas opções NOVAS e opcionais — montarEm (o formulário dentro de um elemento da página, sem camada) e
 * layout "cakto" (a estrutura do checkout da Cakto, com Nome completo só pra Stripe). Sem elas, tudo acima vale igual
 * (src/test/tudo-checkout.test.ts confere o padrão e o inline).
 *
 * Testes e QA: window.__ofertaApi (no lugar das funções) e window.__stripeFalso (no lugar do Stripe.js). Fora do domínio de
 * produção, sem eles, tudo é SIMULADO (um Element de cartão de mentira) — nada sai pra Stripe.
 */
import { EMAIL_OK, URL_APP_STORE, erroDoFinal, sugestaoDeEmail, urlPlay } from "./regras";
import { reaisDeCentavos } from "./hotmart";
import { faixaPosCompra, montarPosCompra } from "./pos-compra-app";
import { cpfValido, mascararCpf, soDigitosCpf } from "../../supabase/functions/_shared/cpf";

export type Evento = (nome: string, dados?: Record<string, unknown>) => void;
export type Pixel = (ev: string, params?: Record<string, unknown>, eventID?: string) => void;
export type OpcoesCheckout = {
  pk: string; precoCentavos: number; parcelasMax: number; producao: boolean;
  /** STRIPE_PEDE_CPF no <head> (nota fiscal): o campo de CPF abaixo do e-mail */
  pedeCpf?: boolean;
  /** Opt-in web journey; defaults preserve the existing /oferta checkout. */
  somentePix?: boolean;
  /** "novo" = o desenho da /pra-sempre e /completo. 23/11 "cakto" (/tudo): a ESTRUTURA do checkout da Cakto — produto com miniatura,
   *  Nome completo + Email (rótulo em cima), "Forma de Pagamento" com 2 botões quadrados (PIX | Cartão de Crédito), Nome no cartão,
   *  "Resumo do pedido" com Total, "Pagar com Pix" / "Pagar com Cartão de Crédito", "Compra segura". O nome vai SÓ pra Stripe
   *  (billing_details.name), nunca pro nosso servidor nem pra evento. Mesma máquina de estados do Pix/cartão.
   *  23/11 "cartao" (/2027): o pagamento DENTRO do cartão do preço da página — SÓ o e-mail ("Seu e-mail · é com ele que você entra
   *  no app"), Pix | Cartão de crédito com bolinha e ícone, "Pagar R$ X no Pix" / "Pagar R$ X no cartão" e 1 linha de depois de
   *  pagar. Sem resumo nem provas (o cartão da página já tem o preço e os ✅). Billing só com o e-mail, como o padrão. */
  layout?: "novo" | "cakto" | "cartao";
  /** 23/11 (/tudo): o checkout DENTRO deste elemento da página (inline), não numa camada por cima: sem fundo, sem travar a rolagem,
   *  sem entrada no histórico, sem X/Esc, sem foco puxado. O InitiateCheckout sai no 1º toque/foco dentro dele (não ao montar).
   *  Sem isto: a camada de sempre, nada muda. */
  montarEm?: HTMLElement;
  storagePrefix?: string;
  /** 14/12 (Natal no /organizar): a ref NOVA desta aba nasce "<prefixoRef>-<uuid>" (a marca da venda no stripe_order_created/stripe_venda).
   *  Só letras minúsculas (até 12). Sem isto: a ref de sempre (só o uuid). */
  prefixoRef?: string;
  /** Server-owned catalog key; no client amount is trusted by stripe-criar. */
  pagina?: "oferta" | "lp27" | "tudo" | "dia" | "organizar" | "p2027" | "org34";
  /** 22/11 (AB_PRECO_OFERTA, só /oferta): o braço de preço (2790 | 4790 | 6790). Vai no pedido como braco_preco (o servidor só aceita os 3 e
   *  grava na metadata do PI); em produção a página confere que o PI veio com ESTE valor antes de deixar pagar. Sem isto: nada muda. */
  bracoPreco?: number;
  /** liga a medição da carteira sem mexer em MEDIR_CARTEIRA (testes; e 22/11 o /organizar-Stripe, ORGANIZAR_STRIPE). Só mede: nada aparece */
  medirCarteira?: boolean;
  /** 22/11 (/organizar-Stripe): no ANDROID, a tela do Pix gerado põe "Copiar código Pix" como o botão principal grande + 3 passos curtos.
   *  No iPhone (e no computador) fica a tela de sempre. Sem isto: nada muda. */
  pixCopiaPrimeiro?: boolean | "sempre";
  /** só testes: mostra o "Prefiro pagar com cartão" sem mexer em PIX_TROCA_CARTAO */
  trocaCartao?: boolean;
  evento: Evento; pixel: Pixel; atrib: Record<string, string>; sessao: string; aparelho: string; urlChegada: string; fbclid: string | null;
  voltaDoBanco?: { pi: string; status: string };
  /** 11/11 (AB_OFERTA_EMAIL, braço "pagina"): o e-mail já digitado no cartão da oferta. O formulário abre com ele numa linha ("Trocar" devolve o campo). */
  emailInicial?: string;
  /** 15/11 (UPSELL_OFERTA "on"): o presente de 24,90 no pós-pago. Só com isto o pedido leva `salvar_cartao` (o servidor salva o cartão
   *  pro 1 toque) e o pago chama `abrir` (a página do presente entra POR CIMA da tela de pago de sempre, que fica embaixo). Sem isto: nada muda. */
  presente?: { abrir: (c: CompraPaga) => void };
  /** 23/11 (INDIQUE_OFERTA "on"): o indique e ganhe no pós-pago (no lugar do presente — quem chama nunca passa os dois). O pago chama
   *  `abrir` (a folha sobe POR CIMA da tela de pago de sempre). Não muda nada no pedido. Sem isto: nada muda. */
  indique?: { abrir: (c: CompraPaga) => void };
  /** 22/11 (POS_COMPRA_APP "on"): o pago vira "Pronto! Seu CORE está liberado" + o passo a passo de entrar no app
   *  (./pos-compra-app.ts), sem presente nem indique. Sem isto: o pago de sempre. */
  posApp?: boolean;
  /** 09/12 rodada 4 (só o /organizar): o Pix acabou de ser gerado — a página guarda a ref e o PI no APARELHO (./marcador.ts gravarPixStripe)
   *  pra reconhecer quem paga no banco e volta por outro caminho. A ref nunca vai em evento. Sem isto: nada muda. */
  aoGerarPix?: (p: { ref: string; pi: string; email: string }) => void;
  /** 27/12: o servidor confirmou a troca do e-mail do Pix velho (a página atualiza o que guardou no aparelho) */
  aoTrocarEmailDoPix?: (p: { pi: string; email: string }) => void;
  /** 28/12: na hora de pagar o servidor disse que este e-mail já tem o CORE pra sempre (nada foi cobrado): a camada fecha e a página mostra o
   *  "Você já tem o CORE" dela. Sem isto (ou com montarEm): o aviso sai embaixo do e-mail, no próprio checkout. */
  aoJaTer?: (email: string) => void;
};
/** 15/11: a compra que acabou de pagar (pro presente): a ref e o PI são a prova pro servidor (a mesma do stripe-status) */
export type CompraPaga = { ref: string; pi: string; metodo: string; email: string | null; cartao: { marca: string | null; final: string | null } | null };

export type RespostaCriar = { amount?: number; currency?: string; pagina?: string; ok: boolean; clientSecret?: string; pi?: string; erro?: string; status?: string; pix?: PixQr | null; /** 28/12: o e-mail já tem o CORE pra sempre (o servidor não cobra de novo) */ jaTem?: boolean };
export type RespostaStatus = { ok: boolean; status?: string; pago?: boolean; metodo?: string | null };
export type ApiOferta = {
  criar: (corpo: Record<string, unknown>) => Promise<RespostaCriar>;
  status: (corpo: { ref: string; pi: string }) => Promise<RespostaStatus>;
};
type PixQr = { data?: string; image_url_png?: string; expires_at?: number; hosted_instructions_url?: string };
type IntentoStripe = { id?: string; status?: string; next_action?: { type?: string; pix_display_qr_code?: PixQr } | null; payment_method_types?: string[] };
type ResultadoStripe = { error?: { message?: string; type?: string; code?: string }; paymentIntent?: IntentoStripe };
type ErroStripe = { message?: string; type?: string; code?: string };
type ElementoPagamento = { mount: (el: HTMLElement | string) => void; on: (ev: string, cb: (e: { value?: { type?: string }; complete?: boolean; error?: ErroStripe }) => void) => void; destroy?: () => void };
type Elementos = { create: (tipo: "payment", o?: Record<string, unknown>) => ElementoPagamento; submit: () => Promise<{ error?: ErroStripe }> };
type PedidoCarteira = { canMakePayment: () => Promise<{ applePay?: boolean; googlePay?: boolean } | null> };
export type StripeLike = {
  elements: (o: Record<string, unknown>) => Elementos;
  createPaymentMethod: (o: Record<string, unknown>) => Promise<{ error?: ErroStripe; paymentMethod?: { id: string; card?: { brand?: string; last4?: string } } }>;
  /** 15/11: o 3DS do presente de 1 toque (Stripe.js handleNextAction) */
  handleNextAction?: (o: { clientSecret: string }) => Promise<ResultadoStripe>;
  paymentRequest?: (o: Record<string, unknown>) => PedidoCarteira;
  confirmPayment: (o: Record<string, unknown>) => Promise<ResultadoStripe>;
  confirmPixPayment: (clientSecret: string, dados?: Record<string, unknown>, opcoes?: Record<string, unknown>) => Promise<ResultadoStripe>;
};
type Janela = Window & { __ofertaApi?: ApiOferta; __stripeFalso?: StripeLike; Stripe?: (pk: string, o?: Record<string, unknown>) => StripeLike };
const w = window as Janela;

const FUNCOES = "https://itoylenzvahbscgjgtqf.supabase.co/functions/v1";
const ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Iml0b3lsZW56dmFoYnNjZ2pndHFmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQzMTc4NzUsImV4cCI6MjA4OTg5Mzg3NX0.G3bJEdD5B5lmc1cic6UYGeu2xv4XrbmZ9MA_afoYnLg";
const GUIA = "https://www.coreaplicativo.com.br/guia/core-comece-aqui.pdf";
const chaveRef = () => `${opc?.storagePrefix ?? "oferta"}-stripe-ref`;
const chavePi = () => `${opc?.storagePrefix ?? "oferta"}-stripe-pi`;
/**
 * 06/11: APPLE PAY e GOOGLE PAY, SÓ MEDIÇÃO. "on" = landing_stripe_carteira diz quantos aparelhos teriam a carteira, sem mostrar nada
 * (o Element segue com wallets "never"). Antes de ligar: registrar o domínio na Stripe e abrir o Permissions-Policy `payment=()` do
 * vercel.json (senão o Google Pay pode responder "não" pra todo mundo, e o número sai falso).
 */
const MEDIR_CARTEIRA = "off" as "on" | "off";
/**
 * 06/11: "Prefiro pagar com cartão" na tela do Pix. SÓ ligar DEPOIS do deploy do stripe-criar com `trocar_pix` (cancela o PI do Pix e
 * devolve outro da mesma ref). Ligada antes disso não cobra 2×: o servidor devolve o mesmo PI, a página percebe e fica no Pix.
 */
const PIX_TROCA_CARTAO = "off" as "on" | "off";
/** Stripe.js sem responder: desiste em 12 s (metade carrega em 3,8 s; o pior caso medido foi 19 s, e aí "Tentar de novo" resolve) */
const STRIPE_JS_TETO_MS = 12_000;
/** se o Element não avisar que carregou (ele nasce invisível enquanto o Pix está marcado), o Cartão não pode ficar travado pra sempre */
const CARTAO_FOLGA_MS = 8000;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const novoId = () => { try { return crypto.randomUUID(); } catch { return `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`; } };

/** o PaymentIntent desta ref (sessionStorage, junto da ref): a recarga reaproveita o mesmo (e o mesmo QR do Pix) */
function piDaAba(ref: string): string | null {
  try { const j = JSON.parse(sessionStorage.getItem(chavePi()) || "null") as { ref?: string; pi?: string } | null; return j && j.ref === ref && typeof j.pi === "string" && /^pi_/.test(j.pi) ? j.pi : null; } catch { return null; }
}
function guardarPi(ref: string, pi: string) { try { sessionStorage.setItem(chavePi(), JSON.stringify({ ref, pi })); } catch { /* heap */ } }
/** rodada 2 (/2027, SÓ no layout "cartao"): o e-mail do pedido desta aba, junto da ref (sessionStorage `<prefixo>-stripe-email`).
 *  A recarga com o Pix gerado (ou já pago) volta com o MESMO e-mail: a tela do Pix e a de pago mostram ele escrito.
 *  As outras páginas não guardam nada (emailDaAba devolve "" e guardarEmail não faz nada fora do "cartao"). */
const chaveEmail = () => `${opc?.storagePrefix ?? "oferta"}-stripe-email`;
const guardaEmail = () => opc?.layout === "cartao";
function emailDaAba(ref: string): string {
  if (!guardaEmail()) return "";
  try { const j = JSON.parse(sessionStorage.getItem(chaveEmail()) || "null") as { ref?: string; email?: string } | null; return j && j.ref === ref && typeof j.email === "string" && EMAIL_OK.test(j.email) ? j.email : ""; } catch { return ""; }
}
function guardarEmail(ref: string, email: string) { if (!guardaEmail() || !EMAIL_OK.test(email)) return; try { sessionStorage.setItem(chaveEmail(), JSON.stringify({ ref, email })); } catch { /* heap */ } }
/** a ref do pedido nesta aba (a mesma se a pessoa fecha e reabre — o servidor não cria 2 PaymentIntents) */
function refDaAba(): string {
  try { const r = sessionStorage.getItem(chaveRef()); if (r && /^[A-Za-z0-9-]{8,64}$/.test(r)) return r; } catch { /* noop */ }
  const pre = opc?.prefixoRef && /^[a-z]{1,12}$/.test(opc.prefixoRef) ? opc.prefixoRef : null;
  const r = pre ? `${pre}-${novoId()}` : novoId();
  try { sessionStorage.setItem(chaveRef(), r); } catch { /* fica no heap */ }
  return r;
}

/* ───────────────────────── a API (as edge functions) ───────────────────────── */
function tokenDaSessao(): string | null {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !/^sb-.*-auth-token$/.test(k)) continue;
      const t = (JSON.parse(localStorage.getItem(k) || "null") as { access_token?: unknown } | null)?.access_token;
      if (typeof t === "string" && t.length > 20) return t;
    }
  } catch { /* sem storage */ }
  return null;
}
const postar = async (fn: string, corpo: Record<string, unknown>): Promise<Record<string, unknown>> => {
  const token = tokenDaSessao();
  const r = await fetch(`${FUNCOES}/${fn}`, { method: "POST", headers: { "Content-Type": "application/json", apikey: ANON, Authorization: `Bearer ${token ?? ANON}` }, body: JSON.stringify(corpo) });
  const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  return r.ok ? j : { ...j, ok: false };
};
const apiReal: ApiOferta = {
  criar: async (c) => { const j = await postar(c.pagina === "lp27" || c.pagina === "tudo" || c.pagina === "dia" || c.pagina === "p2027" || c.pagina === "org34" ? "stripe-lp27-criar" : "stripe-criar", c); return { amount: j.amount as number | undefined, currency: j.currency as string | undefined, pagina: j.pagina as string | undefined, ok: j.ok === true, clientSecret: j.client_secret as string | undefined, pi: j.pi as string | undefined, erro: j.erro as string | undefined, status: j.status as string | undefined, pix: (j.pix as PixQr | null | undefined) ?? null, jaTem: j.ja_tem === true }; },
  status: async (c) => { const j = await postar("stripe-status", c); return { ok: j.ok === true, status: j.status as string | undefined, pago: j.pago === true, metodo: (j.metodo as string | null) ?? null }; },
};
/** fora do domínio de produção: nada sai pra Stripe. O Pix simulado "cai" 6 s depois de gerado. */
function apiSimulada(): ApiOferta {
  let pagoEm: number | null = null;
  (window as unknown as { __ofertaSimPagar?: () => void }).__ofertaSimPagar = () => { pagoEm = Date.now(); };
  return {
    criar: async (c) => ({ ...(c.trocar_pix || c.pi === "pi_sim2" ? { ok: true, clientSecret: "pi_sim2_secret_sim", pi: "pi_sim2" } : { ok: true, clientSecret: "pi_sim_secret_sim", pi: "pi_sim" }), ...(c.braco_preco ? { amount: Number(c.braco_preco), currency: "brl" } : {}) }),
    status: async () => ({ ok: true, status: pagoEm && Date.now() >= pagoEm ? "succeeded" : "requires_action", pago: !!pagoEm && Date.now() >= pagoEm }),
  };
}
const QR_SIM = "00020101021226870014br.gov.bcb.pix2565qr.stripe.com/pix/SIMULADO5204000053039865406" + "67.905802BR5904CORE6009SAO PAULO62070503***6304ABCD";
/** 22/11: o QR simulado com o valor do braço (só dev/prints; 6790 = o mesmo texto de sempre) */
const qrSim = () => (opc && opc.precoCentavos !== 6790 ? QR_SIM.replace("67.90", (opc.precoCentavos / 100).toFixed(2)) : QR_SIM);
/** um Element de cartão de mentira (dev/prints): os campos desenhados, sem País e sem parcelas */
function stripeSimulado(): StripeLike {
  let pronto: (() => void) | undefined;
  const el: ElementoPagamento = {
    mount: (alvo) => {
      const n = typeof alvo === "string" ? document.querySelector<HTMLElement>(alvo)! : alvo;
      n.innerHTML = `<div class="oc-sim" data-testid="oferta-pe-simulado"><label>Número do cartão<input placeholder="1234 1234 1234 1234" inputmode="numeric" /></label><div class="oc-sim-2"><label>Validade<input placeholder="MM / AA" /></label><label>CVC<input placeholder="CVC" /></label></div></div>`;
      window.setTimeout(() => pronto?.(), 0);
    },
    on: (ev, cb) => { if (ev === "ready") pronto = () => cb({}); },
  };
  return {
    elements: () => ({ create: () => el, submit: async () => ({}) }),
    createPaymentMethod: async () => ({ paymentMethod: { id: "pm_sim", card: { brand: "visa", last4: "4242" } } }),
    handleNextAction: async () => ({ paymentIntent: { id: "pi_sim_presente", status: "succeeded" } }),
    confirmPayment: async () => ({ paymentIntent: { id: "pi_sim", status: "succeeded" } }),
    confirmPixPayment: async () => ({ paymentIntent: { id: "pi_sim", status: "requires_action", next_action: { type: "pix_display_qr_code", pix_display_qr_code: { data: qrSim(), expires_at: Math.floor(Date.now() / 1000) + 1800 } } } }),
  };
}

let carregandoStripe: Promise<StripeLike> | null = null;
let tetoStripe: number | null = null;
const soltarTeto = () => { if (tetoStripe !== null) { window.clearTimeout(tetoStripe); tetoStripe = null; } };
/** Stripe.js de https://js.stripe.com/v3 (a Stripe exige carregar de lá; só na /oferta, só no checkout) */
function stripeDeVerdade(pk: string): Promise<StripeLike> {
  if (carregandoStripe) return carregandoStripe;
  carregandoStripe = new Promise<StripeLike>((ok, falha) => {
    if (w.Stripe) return ok(w.Stripe(pk, { locale: "pt-BR" }));
    // a landing também pode ter pedido o script: reaproveita em vez de baixar 2×
    const ja = document.querySelector<HTMLScriptElement>('script[src^="https://js.stripe.com/v3"]');
    const s = ja ?? document.createElement("script");
    // falhou: a tag sai e a promessa não fica guardada, senão o "Tentar de novo" repetiria a falha pra sempre
    const desistir = () => { soltarTeto(); s.remove(); carregandoStripe = null; falha(new Error("stripe.js não carregou")); };
    s.addEventListener("load", () => { soltarTeto(); if (w.Stripe) ok(w.Stripe(pk, { locale: "pt-BR" })); else desistir(); });
    s.addEventListener("error", desistir);
    tetoStripe = window.setTimeout(desistir, STRIPE_JS_TETO_MS); // sem load nem error (rede pendurada), a pessoa não pode ficar em "Carregando…"
    if (ja) return;
    s.src = "https://js.stripe.com/v3"; s.async = true;
    document.head.appendChild(s);
  });
  return carregandoStripe;
}

/** 06/11: chamado quando a oferta aparece, ocioso (depois da 1ª tela). Só produção; falhou = tenta de novo ao abrir. */
export function preaquecerStripe(pk: string, producao: boolean): void {
  if (!producao || w.__stripeFalso) return;
  for (const href of ["https://api.stripe.com", "https://m.stripe.network"]) {
    if (document.head.querySelector(`link[rel="preconnect"][href="${href}"]`)) continue;
    const l = document.createElement("link"); l.rel = "preconnect"; l.href = href; l.crossOrigin = "anonymous"; document.head.appendChild(l);
  }
  void stripeDeVerdade(pk).catch(() => null);
}

/* ───────────────────────── a camada ───────────────────────── */
/** 18/11: exportado só pra /escolha (./planos-checkout.ts) usar a MESMA cara do checkout da /oferta (nada aqui muda) */
export const CSS = `
.oc{position:fixed;inset:0;z-index:300;background:#fff;display:flex;flex-direction:column;height:100vh;height:100dvh;overscroll-behavior:contain;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:var(--tx,#1c1a1f);animation:oc-sobe .22s ease}
.oc[hidden]{display:none!important}
@keyframes oc-sobe{from{transform:translateY(16px);opacity:0}to{transform:none;opacity:1}}
@media (prefers-reduced-motion:reduce){.oc{animation:none}}
.oc-barra{flex:none;display:flex;align-items:center;justify-content:space-between;gap:8px;height:52px;padding:0 8px 0 16px;border-bottom:1px solid var(--borda,#ebe8ee);padding-top:env(safe-area-inset-top)}
.oc-barra b{font-size:15px;font-weight:900;letter-spacing:.14em}
.oc-barra span{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;color:var(--suave,#6b6670)}
.oc-x{width:44px;height:44px;border:0;background:none;border-radius:12px;font-size:26px;line-height:1;color:var(--tx,#1c1a1f)}
.oc-corpo{flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:18px 20px calc(28px + env(safe-area-inset-bottom))}
.oc-in{max-width:440px;margin:0 auto}
.oc-resumo{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:14px 16px;border-radius:16px;background:var(--papel,#f7f5f8)}
.oc-resumo h2{margin:0;font-size:16px;font-weight:800;letter-spacing:-.01em}
.oc-resumo p{margin:3px 0 0;font-size:13px;color:var(--suave,#6b6670)}
.oc-preco{font-size:24px;font-weight:850;letter-spacing:-.02em;white-space:nowrap}
.oc-provas{list-style:none;margin:12px 0 0;padding:0;display:grid;gap:6px;font-size:13.5px;color:var(--suave,#6b6670)}
.oc-provas li{display:flex;gap:8px;align-items:center}
.oc-provas li::before{content:"✓";color:var(--verde,#16a34a);font-weight:900}
.oc-rot{display:block;margin:18px 0 6px;font-size:14px;font-weight:700}
.oc-rot span{font-weight:500;color:var(--suave,#6b6670)}
.oc-campo{width:100%;height:50px;border-radius:12px;border:1.5px solid #d9d4dd;padding:0 14px;font-size:16px;font-family:inherit;background:#fff;color:inherit}
.oc-campo:focus{outline:none;border-color:var(--magenta,#d6338a);box-shadow:0 0 0 3px rgba(214,51,138,.15)}
.oc-sug{margin:6px 0 0;padding:0;border:0;background:none;font-size:13.5px;color:var(--magenta,#d6338a);font-weight:700;text-align:left}
.oc-erro{margin:8px 0 0;font-size:13.5px;color:#b42318;font-weight:600}
.oc-email-ok{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:18px 0 0;padding:11px 14px;border-radius:12px;border:1.5px solid #ebe8ee;font-size:13px;line-height:1.3;color:var(--suave,#6b6670)}
.oc-email-ok span{min-width:0;overflow-wrap:anywhere}
.oc-email-ok b{display:block;font-size:15px;font-weight:700;color:var(--tx,#1c1a1f)}
.oc-email-ok button{flex:none;min-height:44px;margin:-8px 0;padding:0 0 0 10px;border:0;background:none;font-family:inherit;font-size:14px;font-weight:700;color:var(--magenta,#d6338a)}
.oc-email-caixa[hidden]{display:none}
.oc-metodos{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:18px}
.oc-metodo{display:flex;align-items:center;justify-content:center;gap:9px;min-height:60px;padding:0 10px;border-radius:14px;border:1.5px solid #d9d4dd;background:#fff;color:inherit;font-family:inherit;font-size:16.5px;font-weight:800}
.oc-metodo svg{flex:none;width:21px;height:21px}
.oc-metodo[aria-checked="true"]{border:2px solid var(--magenta,#d6338a);background:#fdf2f8;color:var(--magenta,#d6338a)}
.oc-metodo:focus-visible{outline:none;box-shadow:0 0 0 3px rgba(214,51,138,.2)}
.oc-pagamento{position:relative}
.oc-painel-pix{margin-top:12px;padding:14px 16px;border-radius:14px;background:var(--papel,#f7f5f8)}
.oc-painel-pix[hidden]{display:none}
.oc-painel-pix b{display:block;font-size:15px;font-weight:800}
.oc-painel-pix p{margin:4px 0 0;font-size:14px;line-height:1.4;color:var(--suave,#6b6670)}
.oc-pe{margin-top:14px}
.oc-pe[data-oculto]{position:absolute;left:0;right:0;top:0;height:0;margin:0;overflow:hidden;visibility:hidden}
.oc-pe-carregando{display:grid;place-items:center;height:120px;font-size:13.5px;color:var(--suave,#6b6670)}
.oc-pe-carregando[hidden]{display:none}
.oc-cta{width:100%;min-height:56px;margin-top:18px;border:0;border-radius:16px;background:var(--grafite,#262626);color:#fff;font-size:17px;font-weight:800;font-family:inherit;box-shadow:0 8px 20px -6px rgba(0,0,0,.35)}
.oc-cta[aria-busy="true"]{opacity:.7;pointer-events:none}
.oc-cta[aria-disabled="true"]{opacity:.55}
.oc-miuda{margin:12px 0 0;text-align:center;font-size:12px;color:var(--suave,#6b6670)}
.oc-sim{border:1.5px solid #e4e0e7;border-radius:14px;padding:12px}
.oc-sim label{display:block;font-size:12.5px;font-weight:600;color:var(--suave,#6b6670)}
.oc-sim-2{margin-top:8px}
.oc-sim input,.oc-sim select{display:block;width:100%;height:44px;margin-top:4px;border-radius:10px;border:1.5px solid #e4e0e7;padding:0 12px;font:inherit;font-size:15px;background:#fff}
.oc-sim-2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.oc-pix{text-align:center}
.oc-pix h2{margin:6px 0 0;font-size:22px;font-weight:850;letter-spacing:-.02em}
.oc-pix>p{margin:6px 0 0;font-size:14.5px;color:var(--suave,#6b6670)}
.oc-pilula{display:inline-flex;align-items:center;gap:8px;margin-top:12px;padding:7px 12px;border-radius:99px;background:#fff7e6;color:#8a5a00;font-size:13px;font-weight:700}
.oc-pilula i{width:8px;height:8px;border-radius:50%;background:#f59e0b;animation:oc-pisca 1.2s infinite}
@keyframes oc-pisca{50%{opacity:.3}}
.oc-qr{display:grid;place-items:center;margin:16px auto 0;width:212px;height:212px;border:1.5px solid #ebe8ee;border-radius:16px;background:#fff}
.oc-qr img,.oc-qr svg{width:180px;height:180px}
.oc-copia{display:flex;gap:8px;margin-top:14px}
.oc-copia input{flex:1;min-width:0;height:48px;border-radius:12px;border:1.5px solid #e4e0e7;padding:0 12px;font-size:13px;font-family:ui-monospace,Menlo,monospace;background:var(--papel,#f7f5f8);color:inherit}
.oc-copia button{flex:none;height:48px;padding:0 16px;border-radius:12px;border:0;background:var(--magenta,#d6338a);color:#fff;font:inherit;font-weight:800;font-size:14.5px}
.oc-trocar{display:block;min-height:44px;margin:10px auto 0;padding:0 12px;border:0;background:none;font-family:inherit;font-size:14.5px;font-weight:700;color:var(--tx,#1c1a1f);text-decoration:underline}
.oc-trocar[aria-busy="true"]{opacity:.6;pointer-events:none}
.oc-copiar-grande{margin-top:16px}
.oc-copia-cod{margin:10px 0 0;font-size:12px;color:var(--suave,#6b6670);font-family:ui-monospace,Menlo,monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.oc-passos3{list-style:none;margin:16px 0 0;padding:0;display:grid;gap:8px;text-align:left}
.oc-passos3 li{display:flex;align-items:center;gap:10px;font-size:15px;font-weight:600;color:var(--tx,#1c1a1f)}
.oc-passos3 li i{flex:none;display:grid;place-items:center;width:26px;height:26px;border-radius:50%;background:var(--magenta-suave,#fdf0f6);color:var(--magenta,#d6338a);font-style:normal;font-weight:900;font-size:13px}
.oc-qr-menor{margin-top:16px}
.oc-qr-menor summary{font-size:14px;font-weight:700;color:var(--suave,#6b6670);cursor:pointer}
.oc-passos{text-align:left;margin:16px 0 0;padding:0 0 0 20px;font-size:14px;line-height:1.5;color:var(--tx,#1c1a1f)}
.oc-pago{text-align:center}
.oc-check{width:68px;height:68px;margin:6px auto 0;border-radius:50%;display:grid;place-items:center;background:var(--verde,#16a34a);color:#fff;box-shadow:0 0 0 10px var(--verde-suave,#ecfdf3)}
.oc-check svg{width:34px;height:34px}
.oc-pago h2{margin:18px 0 0;font-size:24px;font-weight:850;letter-spacing:-.025em}
.oc-pago>p{margin:8px 0 0;font-size:15px;line-height:1.45;color:var(--suave,#6b6670)}
.oc-selos{display:flex;justify-content:center;gap:10px;margin-top:18px;flex-wrap:wrap}
.oc-selos img{height:48px;width:auto;display:block}
.oc-ce{margin-top:16px;padding:13px;border-radius:14px;border:1.5px solid #f0d6e5}
.oc-ce b.t{display:block;margin:0 0 9px;font-size:14px}
.oc-ce-app{display:flex;flex-direction:column;align-items:center;gap:6px;padding:13px 12px 9px;border-radius:12px;background:#f1eeea}
.oc-ce-comecar{position:relative;display:flex;align-items:center;justify-content:center;width:100%;height:42px;border-radius:999px;background:#bdb8bf;color:#fff;font-size:15px;font-weight:800}
.oc-ce-nao{position:absolute;right:-4px;top:-9px;padding:2px 8px;border-radius:999px;background:#fff;border:1.5px solid #f0c4c8;color:#c62f3c;font-size:11px;font-weight:800}
.oc-ce-entrar{padding:7px 14px;border-radius:999px;background:#fff;border:2.5px solid var(--magenta,#d6338a);box-shadow:0 0 0 5px rgba(214,51,138,.12);font-size:14px;color:#4f5a64;white-space:nowrap}
.oc-ce-entrar span{color:#16121c;font-weight:800}
.oc-ce-sim{font-size:11.5px;font-weight:800;color:var(--magenta,#d6338a)}
.oc-ce p{margin:9px 0 0;font-size:13.5px;line-height:1.4;color:var(--suave,#6b6670)}
.oc-guia{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:14px;padding:13px 14px;border-radius:14px;border:1px solid #ebe8ee;text-align:left}
.oc-guia b{display:block;font-size:15px}.oc-guia span{display:block;font-size:13px;color:var(--suave,#6b6670);margin-top:2px}
.oc-guia a{flex:none;background:var(--grafite,#262626);color:#fff;text-decoration:none;font-size:14px;font-weight:800;padding:11px 14px;border-radius:10px}
.oc-contato{margin:14px 0 0;font-size:13px;color:var(--suave,#6b6670)}
.oc-contato a{color:inherit;font-weight:700}
`;

const ICO_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
const ICO_CADEADO = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';

const ICO_PIX = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.8 21.2 12 12 21.2 2.8 12z"/><path d="M7.4 12H9l3-3 3 3h1.6M9 12l3 3 3-3"/></svg>';
const ICO_CARTAO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19"/></svg>';

type Fase = "form" | "pix" | "aguardando" | "pago" | "recebido";
type Metodo = "pix" | "card";
/** o CPF fica SÓ na memória desta página (nada de storage, evento ou log) e vai só pro stripe-criar */
/** rodada 3: `pixDesde` = quando o QR chegou NESTA aba (Date.now() do aparelho) — a validade de 30 min conta a partir daqui, pelo mesmo
 *  relógio (relógio adiantado ou atrasado não derruba o Pix). Pix que voltou na recarga não tem (vale o que o servidor disser). */
type Estado = { fase: Fase; ref: string; pi: string | null; clientSecret: string | null; metodo: string; pix: PixQr | null; pixDesde?: number; email: string; cpf: string; nome?: string; titular?: string };

/** rodada 3 (/2027, layout "cartao", V2-B15): "e-mail" nunca quebra no hífen ("e-" numa linha, "mail" na outra). `.nw` é da página. */
const EMAIL_NW = '<span class="nw">e-mail</span>';
/** 09/12 (crítica r1 da conversão, oferta-pix-pos B3): o mesmo, fora do layout "cartao" (a camada de tela cheia do /organizar e da /oferta não tem
 *  o `.nw` da página): "Vale até HH:MM. O acesso também chega no seu e- / mail." partia no hífen em 390, nos 2 motores.
 *  09/12 rodada 3 (crítica r2 oferta-pix-pos 2): "seu e-mail" junto — com só o "e-mail" preso, em 390 o "e-mail." ficava sozinho na última linha. */
const EMAIL_SEM_QUEBRA = '<span style="white-space:nowrap">seu e-mail</span>';
/** rodada 3 (/2027, layout "cartao", cliente fria + W2-B3): a hora no relógio e no fuso DO APARELHO, do jeito brasileiro ("01h13") */
const horaCurta = (ms: number): string => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }).replace(":", "h");
/** rodada 3 (T2): até quando o Pix vale, no relógio do aparelho — gerado nesta aba: 30 min desde que chegou; voltou na recarga: o carimbo da
 *  Stripe, só se ele ainda estiver no futuro pro relógio do aparelho (celular adiantado: sem hora, em vez de uma hora que parece vencida) */
const fimDoPix = (p: PixQr | null | undefined, desde?: number): number | null => (desde ? desde + 30 * 60_000 : p?.expires_at && p.expires_at * 1000 > Date.now() ? p.expires_at * 1000 : null);

let raiz: HTMLElement | null = null;
let opc: OpcoesCheckout | null = null;
let api: ApiOferta | null = null;
let stripe: StripeLike | null = null;
let elementos: Elementos | null = null;
let elementoCartao: ElementoPagamento | null = null;
let est: Estado | null = null;
/** braço "pagina": o último e-mail que veio do cartão da oferta */
let ultimoEmailInicial: string | null = null;
/** cada abertura do formulário é uma montagem: o que chegar atrasado de uma montagem velha não mexe na tela nova */
let montagem = 0;
/** Stripe.js + PI prontos = o Pix pode ser gerado */
let pixPronto = false;
/** o Element de cartão avisou que carregou */
let cartaoPronto = false;
/** a carga falhou: o botão vira "Tentar de novo" (cartaoFalhou: só no Cartão; o Pix segue valendo) */
let cargaFalhou = false;
let cartaoFalhou = false;
let abertoEm = 0;
let saidas = 0;
let saiuEm: number | null = null;
let fechandoPelaTela = false;
let carteiraMedida = false;
let trocandoPix = false;
const emailMedido = { comecou: "", valido: "" };
let aberta = false;
/** 23/11 (montarEm): o checkout está dentro da página, não numa camada */
let inline = false;
let yAntes = 0;
let focoAntes: HTMLElement | null = null;
let consulta: number | null = null;
let pagando = false;
let comHistorico = false;
let ultimaCriacao: RespostaCriar | null = null;
/** 28/12: a última resposta do servidor foi "este e-mail já tem o CORE pra sempre" */
let jaTemNoPedido = false;
/** 15/11: a marca e o final do cartão que pagou (só pro texto "no mesmo cartão Visa •••• 4242" do presente) */
let cartaoUsado: { marca: string | null; final: string | null } | null = null;
const icNoHeap = new Set<string>();
let vigiaDesde = 0;
/** revisão 2 (4): respostas ok:false SEGUIDAS na espera do cartão (1 erro isolado não basta) */
let semConfirmar = 0;
/** 3 (revisão): sem resposta em ~2 min na espera do cartão/banco → para e mostra "Pagamento recebido?" */
const VIGIA_MAX_MS = 120_000;

/** a camada está aberta? (testes) */
export const estaAberto = () => aberta;
export const faseAtual = () => est?.fase ?? null;

function travar() {
  yAntes = window.scrollY || 0;
  const b = document.body.style;
  b.position = "fixed"; b.top = `-${yAntes}px`; b.left = "0"; b.right = "0"; b.width = "100%"; b.overflow = "hidden";
  document.documentElement.setAttribute("data-checkout-aberto", "");
}
function soltar() {
  const b = document.body.style;
  b.position = ""; b.top = ""; b.left = ""; b.right = ""; b.width = ""; b.overflow = "";
  document.documentElement.removeAttribute("data-checkout-aberto");
  try { window.scrollTo(0, yAntes); } catch { /* jsdom */ }
}

/** 23/11 (montarEm): só entra na página quando o checkout é inline; as regras só pegam .oc-inline (a camada não muda) */
const CSS_INLINE = `
.oc.oc-inline{position:relative;inset:auto;z-index:auto;height:auto;display:block;background:transparent;animation:none;overscroll-behavior:auto}
.oc.oc-inline .oc-corpo{overflow:visible;padding:0}
.oc.oc-inline .oc-in{max-width:none}
.oc.oc-inline.pc-raiz{padding:22px 16px 26px;border-radius:20px}
`;

/** 23/11: o checkout dentro de um elemento da página (sem dialog, sem foco preso, sem Esc) */
function montarInline(o: OpcoesCheckout, alvo: HTMLElement): HTMLElement {
  if (!document.getElementById("oc-estilo")) { const st = document.createElement("style"); st.id = "oc-estilo"; st.textContent = CSS; document.head.appendChild(st); }
  if (!document.getElementById("oc-estilo-inline")) { const st = document.createElement("style"); st.id = "oc-estilo-inline"; st.textContent = CSS_INLINE; document.head.appendChild(st); }
  const el = document.createElement("div");
  el.className = `oc oc-inline${o.layout === "cakto" ? " oc-cakto" : o.layout === "novo" ? " oc-novo" : o.layout === "cartao" ? " oc-cartao" : ""}`; el.id = "oc";
  el.setAttribute("role", "region"); el.setAttribute("aria-labelledby", "oc-tit");
  el.innerHTML = `<div class="oc-corpo"><div class="oc-in" id="oc-in"></div></div>`;
  alvo.replaceChildren(el);
  return el;
}

function montarCamada(o: OpcoesCheckout): HTMLElement {
  if (o.montarEm) return montarInline(o, o.montarEm);
  if (!document.getElementById("oc-estilo")) { const st = document.createElement("style"); st.id = "oc-estilo"; st.textContent = CSS; document.head.appendChild(st); }
  const el = document.createElement("div");
  el.className = o.layout === "novo" ? "oc oc-novo" : "oc"; el.id = "oc";
  el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-labelledby", "oc-tit");
  el.innerHTML = `
    <div class="oc-barra"><b>CORE</b><span>${ICO_CADEADO}Pagamento seguro</span><button type="button" class="oc-x" id="oc-x" aria-label="Fechar o pagamento">×</button></div>
    <div class="oc-corpo"><div class="oc-in" id="oc-in"></div></div>`;
  document.body.appendChild(el);
  el.querySelector("#oc-x")!.addEventListener("click", () => pedirFechar("x"));
  el.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); pedirFechar("esc"); return; }
    if (e.key !== "Tab") return;
    const foc = [...el.querySelectorAll<HTMLElement>("button, input, select, a[href], iframe, [tabindex]:not([tabindex='-1'])")].filter((x) => !x.hasAttribute("disabled") && x.offsetParent !== null || x === document.activeElement);
    if (!foc.length) return;
    const pri = foc[0], ult = foc[foc.length - 1];
    if (e.shiftKey && document.activeElement === pri) { e.preventDefault(); ult.focus(); }
    else if (!e.shiftKey && document.activeElement === ult) { e.preventDefault(); pri.focus(); }
  });
  void o;
  return el;
}

const preco = () => reaisDeCentavos(opc!.precoCentavos);

function telaForm() {
  const o = opc!;
  const alvo = raiz!.querySelector<HTMLElement>("#oc-in")!;
  // 11/11 (braço "pagina"): o e-mail veio do cartão da oferta — aqui vira uma linha, e o campo fica guardado atrás do "Trocar"
  // 23/11 (layout "cartao"): o e-mail que já veio da página fica no próprio campo (sem a linha "Trocar")
  const emailPronto = o.layout !== "cakto" && o.layout !== "cartao" && !!o.emailInicial && EMAIL_OK.test(est!.email.trim().toLowerCase());
  alvo.innerHTML = o.layout === "cakto" ? htmlCakto() : o.layout === "cartao" ? htmlCartao() : `
    <div class="oc-resumo" data-testid="oferta-resumo"><div><h2 id="oc-tit">CORE · Acesso vitalício</h2><p>Pagamento único · nada é cobrado depois</p></div><div class="oc-preco">${esc(preco())}</div></div>
    <ul class="oc-provas"><li>As 16 áreas da vida num app só</li><li>iPhone, Android e computador, com a mesma conta</li><li>7 dias de garantia: não gostou, devolvemos 100%</li></ul>
    ${emailPronto ? `<div class="oc-email-ok" id="oc-email-ok" data-testid="oferta-email-ok"><span>Seu acesso chega em<b>${esc(est!.email.trim().toLowerCase())}</b></span><button type="button" id="oc-email-trocar">Trocar</button></div>` : ""}
    <div class="oc-email-caixa" id="oc-email-caixa"${emailPronto ? " hidden" : ""}>
    <label class="oc-rot" for="oc-email">Seu e-mail <span>· é por onde você entra no CORE</span></label>
    <input class="oc-campo" id="oc-email" type="email" inputmode="email" autocomplete="email" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="254" placeholder="voce@email.com" value="${esc(est!.email)}" />
    <button type="button" class="oc-sug" id="oc-sug" hidden></button>
    <p class="oc-erro" id="oc-email-erro" role="alert" hidden></p>
    </div>
    ${o.pedeCpf ? `<label class="oc-rot" for="oc-cpf">CPF <span>· pra nota fiscal</span></label>
    <input class="oc-campo" id="oc-cpf" type="text" inputmode="numeric" autocomplete="off" placeholder="000.000.000-00" value="${esc(mascararCpf(est!.cpf))}" />
    <p class="oc-erro" id="oc-cpf-erro" role="alert" hidden></p>` : ""}
    <div class="oc-metodos" role="radiogroup" aria-label="Forma de pagamento">
      <button type="button" class="oc-metodo" role="radio" data-metodo="pix" aria-checked="false">${ICO_PIX}Pix</button>
      <button type="button" class="oc-metodo" role="radio" data-metodo="card" aria-checked="false">${ICO_CARTAO}Cartão</button>
    </div>
    <div class="oc-pagamento">
      <div class="oc-painel-pix" id="oc-painel-pix" data-testid="oferta-painel-pix"><b>Pix copia e cola</b><p>Aprovado na hora. Você copia o código e paga no app do seu banco.</p></div>
      <div class="oc-pe-carregando" id="oc-pe-carregando" hidden>Carregando o pagamento…</div>
      <div class="oc-pe" id="oc-pe" data-oculto></div>
    </div>
    <p class="oc-erro" id="oc-erro" role="alert" hidden></p>
    <button type="button" class="oc-cta" id="oc-pagar"></button>
    <p class="oc-miuda">Pix ou cartão${o.parcelasMax > 1 ? ` em até ${o.parcelasMax}x` : ""} · processado pela Stripe · CORE · CNPJ 55.041.112/0001-82</p>`;
  if (o.somentePix) {
    est!.metodo = "pix";
    alvo.querySelector(".oc-metodos")?.remove();
    alvo.querySelector(".oc-miuda")!.textContent = "Pagamento único por Pix · processado pela Stripe · CORE · CNPJ 55.041.112/0001-82";
  }
  if (o.layout === "novo") montarLayoutNovo(alvo);
  const campo = alvo.querySelector<HTMLInputElement>("#oc-email")!;
  const sug = alvo.querySelector<HTMLButtonElement>("#oc-sug")!;
  const atualizarSug = () => {
    const s = sugestaoDeEmail(campo.value);
    if (s) { sug.hidden = false; sug.textContent = `Você quis dizer ${s}?`; sug.dataset.s = s; } else { sug.hidden = true; delete sug.dataset.s; }
  };
  // rodada 3 (T2-BAIXA 1, layout "cartao"): mexeu no campo com a pergunta "Você quis dizer…?" aberta → a pergunta sai e o Pagar volta
  // (o "Sim" nunca manda uma sugestão calculada pra um e-mail que não está mais no campo)
  campo.addEventListener("input", () => { est!.email = campo.value; erroEmail(null); atualizarSug(); medirEmail(); if (o.layout === "cartao") fecharPergunta(); });
  campo.addEventListener("blur", atualizarSug);
  sug.addEventListener("click", () => { campo.value = sug.dataset.s ?? campo.value; est!.email = campo.value; sug.hidden = true; erroEmail(null); o.evento("landing_email_antes_sugestao", { onde: "stripe" }); medirEmail(); });
  alvo.querySelector("#oc-email-trocar")?.addEventListener("click", () => { o.evento("landing_stripe_email_trocar", {}); mostrarCampoEmail(); campo.focus(); });
  if (emailPronto) medirEmail();
  // 23/11 (layout "cakto"): o nome e o nome no cartão ficam SÓ na memória da página (nada de storage/evento) e vão só pra Stripe
  const nome = alvo.querySelector<HTMLInputElement>("#oc-nome");
  nome?.addEventListener("input", () => { est!.nome = nome.value; erroNome(null); });
  const titular = alvo.querySelector<HTMLInputElement>("#oc-titular");
  titular?.addEventListener("input", () => { est!.titular = titular.value; });
  const cpf = alvo.querySelector<HTMLInputElement>("#oc-cpf");
  cpf?.addEventListener("input", () => { const m = mascararCpf(cpf.value); if (cpf.value !== m) cpf.value = m; est!.cpf = soDigitosCpf(m); erroCpf(null); });
  alvo.querySelector("#oc-pagar")!.addEventListener("click", () => { void tocouPagar(); });
  const botoes = [...alvo.querySelectorAll<HTMLButtonElement>("[data-metodo]")];
  botoes.forEach((b, i) => {
    b.addEventListener("click", () => tocouMetodo(b.dataset.metodo as Metodo));
    // radiogroup: as setas trocam (e o foco vai junto)
    b.addEventListener("keydown", (e) => {
      if (!/^Arrow(Left|Right|Up|Down)$/.test(e.key)) return;
      e.preventDefault();
      const outro = botoes[(i + 1) % botoes.length];
      outro.focus(); tocouMetodo(outro.dataset.metodo as Metodo);
    });
  });
  mostrarMetodo();
  void montarElemento();
}


/** 23/11 (/tudo): a estrutura do checkout da Cakto, com os MESMOS ids da camada (a lógica de e-mail, método, Element e pagar é a mesma) */
function htmlCakto(): string {
  const e = est!;
  return `
    <div class="ck-produto" data-testid="oferta-resumo"><img src="/tudo/icone-app-256.webp" width="64" height="64" alt="" /><div><h2 id="oc-tit">CORE · Acesso vitalício</h2><p>App pra iPhone, Android e computador</p></div></div>
    <label class="ck-rot" for="oc-nome">Nome completo</label>
    <input class="ck-campo" id="oc-nome" type="text" autocomplete="name" autocapitalize="words" maxlength="120" placeholder="Preencha seu nome" value="${esc(e.nome ?? "")}" />
    <p class="oc-erro" id="oc-nome-erro" role="alert" hidden></p>
    <div class="oc-email-caixa" id="oc-email-caixa">
    <label class="ck-rot" for="oc-email">E-mail</label>
    <input class="ck-campo" id="oc-email" type="email" inputmode="email" autocomplete="email" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="254" placeholder="Preencha seu e-mail" value="${esc(e.email)}" />
    <button type="button" class="oc-sug" id="oc-sug" hidden></button>
    <p class="oc-erro" id="oc-email-erro" role="alert" hidden></p>
    <p class="ck-dica">É com este e-mail que você entra no app.</p>
    </div>
    <h3 class="ck-titulo">Forma de Pagamento</h3>
    <div class="oc-metodos ck-metodos" role="radiogroup" aria-label="Forma de pagamento">
      <button type="button" class="ck-metodo" role="radio" data-metodo="pix" aria-checked="false">${ICO_PIX}<span>PIX</span></button>
      <button type="button" class="ck-metodo" role="radio" data-metodo="card" aria-checked="false">${ICO_CARTAO}<span>Cartão de Crédito</span></button>
    </div>
    <div class="oc-pagamento">
      <div class="oc-painel-pix ck-painel-pix" id="oc-painel-pix" data-testid="oferta-painel-pix"><b>Pix aprovado na hora</b><p>Toque em “Pagar com Pix”: o código copia e cola e o QR aparecem aqui mesmo.</p></div>
      <div class="oc-pe-carregando" id="oc-pe-carregando" hidden>Carregando o cartão…</div>
      <div class="oc-pe" id="oc-pe" data-oculto></div>
      <div class="ck-titular" id="ck-titular" hidden><label class="ck-rot" for="oc-titular">Nome no cartão</label><input class="ck-campo" id="oc-titular" type="text" autocomplete="cc-name" autocapitalize="characters" maxlength="120" placeholder="Nome como está no cartão" value="${esc(e.titular ?? "")}" /></div>
    </div>
    <h3 class="ck-titulo">Resumo do pedido</h3>
    <div class="ck-resumo"><div class="ck-linha"><span>CORE · Acesso vitalício</span><span>${esc(preco())}</span></div><div class="ck-linha ck-miuda"><span>Pagamento único</span><span>sem mensalidade</span></div><hr /><div class="ck-linha ck-total"><span>Total</span><strong>${esc(preco())}</strong></div></div>
    <p class="oc-erro" id="oc-erro" role="alert" hidden></p>
    <button type="button" class="oc-cta ck-pagar" id="oc-pagar"></button>
    <p class="ck-segura">${ICO_CADEADO}Compra segura · Garantia de 7 dias</p>
    <p class="oc-miuda ck-termos">Ao prosseguir, você concorda com os <a href="/termos" target="_blank" rel="noopener">Termos de uso</a> e a <a href="/privacidade" target="_blank" rel="noopener">Privacidade</a> do CORE. Não gostou em 7 dias? Devolvemos 100%.</p>
    <p class="ck-processado">Processado pela Stripe · CORE · CNPJ 55.041.112/0001-82</p>`;
}

/** 23/11 (/2027, layout "cartao"): o pagamento dentro do cartão do preço — só o e-mail, Pix | Cartão de crédito (bolinha + ícone), o
 *  botão que diz o valor e o método, e 1 linha de depois de pagar. Os MESMOS ids da camada (a lógica de e-mail, método, Element e
 *  pagar é a mesma). O título fica escondido (é a página que mostra o preço; o #oc-tit só nomeia a região pro leitor de tela). */
function htmlCartao(): string {
  const e = est!;
  return `
    <h3 class="ct-sr" id="oc-tit">Pagamento</h3>
    <label class="ct-rot" for="oc-email">Seu ${EMAIL_NW} <span>· é com ele que você entra no app</span></label>
    <input class="ct-campo" id="oc-email" type="email" inputmode="email" autocomplete="email" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="254" placeholder="seuemail@gmail.com" value="${esc(e.email)}" />
    <button type="button" class="oc-sug" id="oc-sug" hidden></button>
    <p class="oc-erro" id="oc-email-erro" role="alert" hidden></p>
    <div class="oc-metodos ct-metodos" role="radiogroup" aria-label="Forma de pagamento">
      <button type="button" class="ct-metodo" role="radio" data-metodo="pix" aria-checked="false"><span class="ct-bol" aria-hidden="true"></span>${ICO_PIX}<span class="ct-m">Pix<small>na hora</small></span></button>
      <button type="button" class="ct-metodo" role="radio" data-metodo="card" aria-checked="false"><span class="ct-bol" aria-hidden="true"></span>${ICO_CARTAO}<span class="ct-m">Cartão<small>de crédito</small></span></button>
    </div>
    <div class="oc-pagamento">
      <div class="oc-pe-carregando" id="oc-pe-carregando" hidden>Carregando o cartão…</div>
      <div class="oc-pe" id="oc-pe" data-oculto></div>
    </div>
    <p class="oc-erro" id="oc-erro" role="alert" hidden></p>
    <button type="button" class="ct-pagar" id="oc-pagar"></button>
    <p class="ct-depois">Depois de pagar: baixe o CORE e toque em <b>“Já tenho conta? Entrar”</b> com este ${EMAIL_NW}.</p>`;
}

/** The reviewed checkout design, using the same payment state machine and server confirmation. */
function montarLayoutNovo(alvo: HTMLElement) {
  alvo.querySelector(".oc-resumo")?.remove();
  alvo.querySelector(".oc-provas")?.remove();
  const form = document.createElement("section"); form.className = "oc-form-card";
  while (alvo.firstChild) form.appendChild(alvo.firstChild);
  form.insertAdjacentHTML("afterbegin", `<h2 id="oc-tit">Seu acesso ao CORE.</h2><p class="oc-form-intro">${opc?.somentePix ? "Informe seu e-mail para continuar com o Pix." : "Informe seu e-mail e escolha como pagar."}</p><h3 class="oc-step"><span>1</span> Seu acesso</h3>`);
  (form.querySelector(".oc-metodos") ?? form.querySelector(".oc-pagamento"))!.insertAdjacentHTML("beforebegin", `<h3 class="oc-step"><span>2</span> ${opc?.somentePix ? "Pagamento por Pix" : "Forma de pagamento"}</h3>`);
  form.querySelector("#oc-pagar")!.insertAdjacentHTML("beforebegin", `<div class="oc-total"><span>Total a pagar</span><strong>${esc(preco())}</strong></div>`);
  const aside = document.createElement("aside");aside.className = "oc-order-card";
  aside.innerHTML = `<div class="oc-product-row"><img src="/completo/icone-app-512.webp" width="56" height="56" alt=""/><div><span class="oc-eyebrow">SEU APP. SUA VIDA.</span><h2>CORE completo</h2><p>Acesso vitalício · 16 módulos</p></div></div><div class="oc-total"><span>Total da compra</span><strong>${esc(preco())}</strong></div><p class="oc-once">Pagamento único. Sem renovação.</p><h3>Você recebe acesso a:</h3><ul><li>Todos os 16 módulos: finanças, rotina e mais 14 áreas</li><li>CORE no iPhone, Android e computador</li><li>Acesso vitalício, com uma única conta</li></ul><div class="oc-guarantee">${ICO_CADEADO}<div><strong>7 dias de garantia</strong><p>Se não for para você, devolvemos 100% do valor.</p></div></div>`;
  const grid = document.createElement("div");grid.className = "oc-new-grid";grid.append(aside,form);alvo.append(grid);
}

const metodoAtual = (): Metodo => (est?.metodo === "card" ? "card" : "pix");
const rotuloPagar = () => (opc?.layout === "cakto"
  ? (metodoAtual() === "pix" ? "Pagar com Pix" : "Pagar com Cartão de Crédito")
  : opc?.layout === "cartao" ? `Pagar ${preco()} ${metodoAtual() === "pix" ? "no Pix" : "no cartão"}`
  : metodoAtual() === "pix" ? `Gerar Pix de ${preco()}` : `Pagar ${preco()}`);
const metodoPronto = () => pixPronto && (metodoAtual() === "pix" || cartaoPronto);
const metodoFalhou = () => cargaFalhou || (metodoAtual() === "card" && cartaoFalhou);
const MSG_CARTAO_FALHOU = "O cartão não carregou. Tente de novo ou use o Pix.";

/** o botão de pagar conta a verdade: carregando (travado), falhou (tenta de novo) ou o que vai acontecer */
function atualizarPagar() {
  const b = raiz?.querySelector<HTMLButtonElement>("#oc-pagar");
  if (!b || pagando) return;
  const pronto = metodoPronto(), falhou = metodoFalhou();
  if (pronto || falhou) b.removeAttribute("aria-disabled"); else b.setAttribute("aria-disabled", "true");
  b.textContent = falhou ? "Tentar de novo" : pronto ? rotuloPagar() : "Carregando…";
  const espera = raiz?.querySelector<HTMLElement>("#oc-pe-carregando");
  if (espera) espera.hidden = !(metodoAtual() === "card" && !cartaoPronto && !falhou);
}

/** pinta o método marcado. O Element fica montado e só some da vista (display:none atrapalha o iframe da Stripe) */
function mostrarMetodo() {
  const m = metodoAtual();
  raiz?.querySelectorAll<HTMLButtonElement>("[data-metodo]").forEach((b) => { const sim = b.dataset.metodo === m; b.setAttribute("aria-checked", String(sim)); b.tabIndex = sim ? 0 : -1; });
  const painel = raiz?.querySelector<HTMLElement>("#oc-painel-pix");
  if (painel) painel.hidden = m !== "pix";
  raiz?.querySelector<HTMLElement>("#oc-pe")?.toggleAttribute("data-oculto", m !== "card" || !cartaoPronto);
  const titular = raiz?.querySelector<HTMLElement>("#ck-titular"); // só no layout "cakto"
  if (titular) titular.hidden = m !== "card" || !cartaoPronto;
  atualizarPagar();
}

function tocouMetodo(m: Metodo) {
  if (!est || pagando || metodoAtual() === m) return;
  est.metodo = m;
  erroGeral(m === "card" && cartaoFalhou ? MSG_CARTAO_FALHOU : null);
  opc?.evento("landing_stripe_metodo", { metodo: m, via: "toque" });
  mostrarMetodo();
  if (m !== "card" || cartaoPronto || cartaoFalhou) return;
  const minha = montagem;
  window.setTimeout(() => {
    if (minha !== montagem || cartaoPronto || cartaoFalhou || !pixPronto || !elementos) return;
    opc?.evento("landing_erro", { onde: "stripe_cartao_sem_ready" });
    cartaoPronto = true; mostrarMetodo();
  }, CARTAO_FOLGA_MS);
}

function tocouPagar() {
  if (pagando || !opc) return;
  if (metodoFalhou()) { erroGeral(null); void montarElemento(); return; }
  if (!metodoPronto()) { opc.evento("landing_stripe_pagar_travado", { metodo: metodoAtual() }); return; }
  return pagar();
}

/** rodada 2 (/2027, layout "cartao", V-M7): o e-mail que ela disse que está certo (a pergunta não volta pra ele) */
let emailConfirmado: string | null = null;
/** rodada 2 (V-M7): "Você quis dizer …@gmail.com?" no lugar do botão de pagar, com 2 botões grandes. Responder = continua o pagamento
 *  que ela já tinha pedido (o toque em Pagar). Nenhum evento leva o e-mail. */
function perguntarEmail(email: string, sugerido: string) {
  const alvo = raiz?.querySelector<HTMLElement>("#oc-in");
  const botao = alvo?.querySelector<HTMLButtonElement>("#oc-pagar");
  if (!alvo || !botao || !opc) return;
  alvo.querySelector("#ct-pergunta")?.remove();
  alvo.querySelector<HTMLElement>("#oc-sug")?.setAttribute("hidden", "");
  const caixa = document.createElement("div");
  caixa.className = "ct-pergunta"; caixa.id = "ct-pergunta"; caixa.setAttribute("role", "group"); caixa.setAttribute("aria-labelledby", "ct-pergunta-t"); caixa.setAttribute("data-testid", "email-pergunta");
  caixa.innerHTML = `<p id="ct-pergunta-t">Você quis dizer <b>${esc(sugerido)}</b>?</p><button type="button" class="ct-pergunta-sim" data-usar>Sim, usar o corrigido</button><button type="button" class="ct-pergunta-nao" data-manter>Não, está certo assim</button>`;
  botao.hidden = true;
  botao.insertAdjacentElement("beforebegin", caixa);
  opc.evento("landing_stripe_email_pergunta", {});
  const responder = (usar: boolean) => {
    const campo = alvo.querySelector<HTMLInputElement>("#oc-email");
    // rodada 3 (T2-BAIXA 1): a sugestão é a do que está no campo AGORA (não a de quando ela tocou em Pagar)
    const noCampo = (campo?.value ?? email).trim().toLowerCase();
    const sugestaoAgora = sugestaoDeEmail(noCampo);
    if (usar && campo) { const v = sugestaoAgora ?? noCampo; campo.value = v; if (est) est.email = v; }
    else emailConfirmado = noCampo;
    caixa.remove(); botao.hidden = false;
    opc?.evento("landing_stripe_email_pergunta_resposta", { escolha: usar ? "corrigido" : "manteve" });
    medirEmail();
    void tocouPagar();
  };
  caixa.querySelector("[data-usar]")!.addEventListener("click", () => responder(true));
  caixa.querySelector("[data-manter]")!.addEventListener("click", () => responder(false));
  try { caixa.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch { /* jsdom */ }
}

/** rodada 3 (T2-BAIXA 1): fecha a pergunta "Você quis dizer…?" (ela mexeu no campo) e devolve o botão de pagar */
function fecharPergunta() {
  const caixa = raiz?.querySelector("#ct-pergunta");
  if (!caixa) return;
  caixa.remove();
  const botao = raiz?.querySelector<HTMLButtonElement>("#oc-pagar");
  if (botao) botao.hidden = false;
}

/** rodada 2 (T-M1, /2027, layout "cartao"): depois do "Voltar"/"Corrigir" na tela do Pix, o Pix velho ainda vale 30 min. Se ela paga com
 *  um e-mail diferente do dele, a página pede ao servidor pra trocar o e-mail do PI velho (mesma ref, mesmo PI — o servidor já aceita
 *  trocar o e-mail de um Pix gerado): pago o velho, o acesso vai pro e-mail novo. O e-mail do Pix velho só muda quando o servidor RESPONDE
 *  que trocou (respondeu que não = fica o antigo).
 *  rodada 4 (T3): uma troca por vez (a próxima sai com o último e-mail pedido, quando a anterior responder) e com teto; sem resposta
 *  (rede caiu, teto) = `incerto`, e a tela de pago do Pix velho não afirma e-mail nenhum. */
function atualizarEmailDoPixVelho(email: string) {
  const velho = pixVelho;
  if (!velho || !api || !opc || !est || velho.pedido === email || (!velho.pedido && velho.email === email)) return;
  velho.pedido = email;
  if (!velho.pendente) void trocarEmailDoPixVelho(velho);
}
async function trocarEmailDoPixVelho(velho: PixVelho) {
  velho.pendente = true;
  try {
    for (;;) {
      if (!opc || !est || !api || pixVelho !== velho || !velho.pedido) return;
      const email = velho.pedido;
      if (email === velho.email && !velho.incerto) return;
      const r = await pedirComTeto({ ...corpoDoPedido(email), ref: velho.ref, pi: velho.pi });
      if (!r) { velho.incerto = true; opc?.evento("landing_stripe_pix_velho_email", { ok: false, motivo: "sem_resposta" }); }
      else {
        const trocou = r.ok && r.pi === velho.pi && (r.status === "requires_action" || r.status === "requires_payment_method");
        if (trocou) { velho.email = email; velho.incerto = false; try { opc?.aoTrocarEmailDoPix?.({ pi: velho.pi, email }); } catch { /* guardar no aparelho nunca segura nada */ } }
        opc?.evento("landing_stripe_pix_velho_email", trocou ? { ok: true } : { ok: false, motivo: r.ok && r.status === "succeeded" ? "ja_pago" : "recusou" });
      }
      if (velho.pedido === email) return;
    }
  } finally { velho.pendente = false; }
}
/** rodada 4: um pedido ao servidor com teto que separa "o servidor respondeu" (a resposta, mesmo com ok:false) de "não houve resposta" (null:
 *  a rede caiu ou passou do teto — o pedido pode ter chegado lá) */
function pedirComTeto(corpo: Record<string, unknown>): Promise<RespostaCriar | null> {
  let teto = 0;
  const estourou = new Promise<null>((ok) => { teto = window.setTimeout(() => ok(null), STRIPE_JS_TETO_MS); });
  return Promise.race([api!.criar(corpo).catch(() => null), estourou]).finally(() => window.clearTimeout(teto));
}

/** começou a digitar / ficou válido: 1× por pedido (nunca o e-mail no evento) */
function medirEmail() {
  if (!est || !opc) return;
  const v = est.email.trim().toLowerCase();
  if (v && emailMedido.comecou !== est.ref) { emailMedido.comecou = est.ref; opc.evento("landing_stripe_email_comecou", {}); }
  if (EMAIL_OK.test(v) && emailMedido.valido !== est.ref) { emailMedido.valido = est.ref; opc.evento("landing_stripe_email_valido", {}); }
}

/** erro da Stripe (ou do nosso servidor) depois do toque em pagar */
function erroAoPagar(etapa: string, e?: ErroStripe) {
  opc?.evento("landing_stripe_pagar_erro", { metodo: metodoAtual(), etapa, tipo: String(e?.type ?? "").slice(0, 40), code: String(e?.code ?? "").slice(0, 40) });
}

/** braço "pagina": tira a linha do e-mail pronto e devolve o campo (no "Trocar", e sempre que houver um erro pra mostrar nele) */
function mostrarCampoEmail() {
  raiz?.querySelector("#oc-email-ok")?.remove();
  const c = raiz?.querySelector<HTMLElement>("#oc-email-caixa");
  if (c) c.hidden = false;
}
/** rodada 3 (V2-B15): no layout "cartao" a mensagem sai com "e-mail" inteiro (sem quebrar no hífen); fora dele, o texto de sempre */
const pintarMensagem = (e: HTMLElement, m: string | null) => { if (m && opc?.layout === "cartao") e.innerHTML = esc(m).replace(/e-mail/g, EMAIL_NW); else e.textContent = m ?? ""; };
function erroEmail(m: string | null) { if (m) mostrarCampoEmail(); const e = raiz?.querySelector<HTMLElement>("#oc-email-erro"); if (e) { e.hidden = !m; pintarMensagem(e, m); } }
function erroNome(m: string | null) { const e = raiz?.querySelector<HTMLElement>("#oc-nome-erro"); if (e) { e.hidden = !m; e.textContent = m ?? ""; } }
function erroCpf(m: string | null) { const e = raiz?.querySelector<HTMLElement>("#oc-cpf-erro"); if (e) { e.hidden = !m; e.textContent = m ?? ""; } }
function erroGeral(m: string | null) { const e = raiz?.querySelector<HTMLElement>("#oc-erro"); if (e) { e.hidden = !m; pintarMensagem(e, m); } }

function corpoDoPedido(email: string | null, cpf: string | null = null, cartao = false): Record<string, unknown> {
  const o = opc!;
  return {
    ref: est!.ref, pi: est!.pi, email, pagina: o.pagina ?? "oferta", ...(cpf ? { cpf } : {}), ...(o.presente && cartao ? { salvar_cartao: true } : {}), // revisão A3: só quando ela paga no CARTÃO
    fbp: lerCookie("_fbp"), fbc: lerCookie("_fbc"), fbclid: o.fbclid, url: o.urlChegada.slice(0, 500),
    landing_session_id: o.sessao, landing_device_id: o.aparelho, atrib: o.atrib,
    ...(o.bracoPreco && (o.pagina ?? "oferta") === "oferta" ? { braco_preco: String(o.bracoPreco) } : {}),
  };
}

/** stripe-criar sem responder: desiste no mesmo teto do Stripe.js. A resposta atrasada é ignorada, e a nova tentativa cai no mesmo PI (mesma ref) */
function criarComTeto(corpo: Record<string, unknown>): Promise<RespostaCriar> {
  let teto = 0;
  const estourou = new Promise<RespostaCriar>((ok) => { teto = window.setTimeout(() => ok({ ok: false, erro: "teto" }), STRIPE_JS_TETO_MS); });
  return Promise.race([api!.criar(corpo).catch(() => ({ ok: false } as RespostaCriar)), estourou]).finally(() => window.clearTimeout(teto));
}

async function garantirIntento(email: string | null, cpf: string | null = null, cartao = false): Promise<boolean> {
  const o = opc!;
  const r = await criarComTeto(corpoDoPedido(email, cpf, cartao));
  jaTemNoPedido = r.jaTem === true;
  if (jaTemNoPedido) return false; // não é erro: quem chamou avisa (avisarQueJaTem)
  if (!r.ok || !r.clientSecret) { o.evento("landing_erro", { onde: "stripe_criar", msg: String(r.erro ?? "falhou").slice(0, 80) }); return false; }
  // A stale deployment must never silently charge the old 67.90 offer on the 27.90 LP.
  if (o.producao && (o.pagina === "lp27" || o.pagina === "tudo" || o.pagina === "dia" || o.pagina === "p2027" || o.pagina === "org34") && (r.amount !== o.precoCentavos || r.currency !== "brl" || r.pagina !== o.pagina)) { o.evento("landing_erro", { onde: "stripe_preco_divergente" }); return false; }
  // 22/11 (ORGANIZAR_STRIPE): o /organizar só paga se o servidor devolver o PI de 27,90 da página "organizar" (servidor velho = /oferta 67,90)
  if (o.producao && o.pagina === "organizar" && (r.amount !== o.precoCentavos || r.currency !== "brl" || r.pagina !== "organizar")) { o.evento("landing_erro", { onde: "stripe_preco_divergente" }); return false; }
  // 22/11 (AB_PRECO_OFERTA): com braço, o PI tem que vir com o MESMO valor que a página mostra (servidor velho ou travado = não paga)
  if (o.producao && o.bracoPreco && (r.amount !== o.bracoPreco || o.precoCentavos !== o.bracoPreco || r.currency !== "brl")) { o.evento("landing_erro", { onde: "stripe_preco_divergente" }); return false; }
  est!.clientSecret = r.clientSecret; est!.pi = r.pi ?? est!.pi;
  if (est!.pi) guardarPi(est!.ref, est!.pi);
  ultimaCriacao = r;
  return true;
}

function falhouCarga(msg: string) {
  cargaFalhou = true;
  erroGeral(msg);
  mostrarMetodo();
}

/** 23/11 (layout "cakto"): os campos da Stripe com a cara dos campos da Cakto (rótulo cinza em cima, caixa grande arredondada) */
const APARENCIA_CAKTO = {
  theme: "stripe", labels: "above",
  variables: { colorPrimary: "#0f6b55", colorText: "#1f2937", colorTextSecondary: "#4b5563", colorDanger: "#b42318", borderRadius: "14px", fontFamily: "Inter, -apple-system, Segoe UI, Roboto, sans-serif", fontSizeBase: "16px", spacingUnit: "4px" },
  rules: { ".Input": { padding: "15px 16px", border: "1.5px solid #e2e4e8", boxShadow: "none" }, ".Input:focus": { border: "1.5px solid #0f6b55", boxShadow: "0 0 0 3px rgba(15,107,85,.15)" }, ".Label": { fontSize: "15px", fontWeight: "500", color: "#4b5563", marginBottom: "8px" } },
};

/** 23/11 (layout "cartao", /2027): os campos da Stripe com a cara do campo de e-mail do cartão do preço (borda 1,5 px, canto 13, magenta) */
const APARENCIA_CARTAO = {
  theme: "stripe", labels: "above",
  variables: { colorPrimary: "#c92b78", colorText: "#1f1d22", colorTextSecondary: "#5c5560", colorDanger: "#b42318", borderRadius: "13px", fontFamily: "Inter, -apple-system, Segoe UI, Roboto, sans-serif", fontSizeBase: "16px", spacingUnit: "4px" },
  rules: { ".Input": { padding: "14px 15px", border: "1.5px solid #d9d1d6", boxShadow: "none" }, ".Input:focus": { border: "1.5px solid #c92b78", boxShadow: "0 0 0 3px rgba(201,43,120,.14)" }, ".Label": { fontSize: "14px", fontWeight: "600", color: "#1f1d22", marginBottom: "6px" } },
};

/** o Element de cartão: nasce sem intent e invisível, enquanto o Pix está marcado (quem toca em Cartão já encontra pronto) */
function montarCartao(s: StripeLike, minha: number, t0: number) {
  const o = opc!;
  const caixa = raiz?.querySelector<HTMLElement>("#oc-pe");
  if (!caixa) return;
  elementos = s.elements({
    mode: "payment", amount: o.precoCentavos, currency: "brl", allowedPaymentMethodTypes: ["card"], paymentMethodCreation: "manual", locale: "pt-BR",
    appearance: o.layout === "cakto" ? APARENCIA_CAKTO : o.layout === "cartao" ? APARENCIA_CARTAO : { theme: "stripe", variables: { colorPrimary: "#d6338a", colorText: "#1c1a1f", borderRadius: "12px", fontFamily: "Inter, -apple-system, Segoe UI, Roboto, sans-serif" } },
    fonts: [{ cssSrc: "https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap" }],
  });
  const pe = elementos.create("payment", { layout: { type: "tabs" }, fields: { billingDetails: { email: "never", address: "if_required" } }, wallets: { applePay: "never", googlePay: "never", link: "never" } });
  elementoCartao = pe;
  pe.on("ready", () => {
    if (minha !== montagem) return;
    cartaoPronto = true;
    o.evento("landing_stripe_cartao_pronto", { ms: Math.round(performance.now() - t0) });
    mostrarMetodo();
  });
  pe.on("loaderror", (e) => {
    if (minha !== montagem) return;
    cartaoFalhou = true;
    o.evento("landing_erro", { onde: "stripe_cartao", msg: String(e.error?.code ?? e.error?.type ?? "").slice(0, 40) });
    if (metodoAtual() === "card") erroGeral(MSG_CARTAO_FALHOU);
    mostrarMetodo();
  });
  pe.mount(caixa);
}

async function montarElemento() {
  const o = opc!;
  const minha = ++montagem;
  const t0 = performance.now();
  pixPronto = false; cartaoPronto = false; cargaFalhou = false; cartaoFalhou = false;
  try { elementoCartao?.destroy?.(); } catch { /* já saiu da tela */ }
  elementoCartao = null; elementos = null;
  mostrarMetodo();
  // 06/11: o PI e o Stripe.js ao mesmo tempo (antes, em fila); o Element de cartão não precisa do PI
  const intento = garantirIntento(null);
  const comStripe = (async () => {
    try {
      const s = w.__stripeFalso ?? (o.producao ? await stripeDeVerdade(o.pk) : stripeSimulado());
      if (minha !== montagem) return false;
      stripe = s;
    } catch { return false; }
    // erro síncrono no cartão não derruba o Pix: o Stripe.js está aqui, e o Pix só precisa dele
    try { if (!o.somentePix) montarCartao(stripe, minha, t0); }
    catch (e) {
      cartaoFalhou = true;
      o.evento("landing_erro", { onde: "stripe_cartao", msg: String((e as Error)?.name ?? "").slice(0, 40) });
      if (metodoAtual() === "card") erroGeral(MSG_CARTAO_FALHOU);
    }
    return true;
  })();
  const temIntento = await intento;
  if (minha !== montagem) return;
  if (!temIntento) { falhouCarga("Não consegui abrir o pagamento agora. Tente de novo em instantes."); return; }
  // 2 (revisão): a recarga reaproveitou o PI — Pix já gerado volta com o MESMO QR; já pago vai pro pago
  if (ultimaCriacao?.status === "succeeded") { mostrarPago(est!.metodo); return; }
  // rodada 3 (T2-MÉDIA 1): na recarga vale o servidor — se ele devolveu o Pix, o PI está esperando o Pix (o QR vive) e o Pix volta. O relógio
  // do aparelho não decide mais nada aqui (celular adiantado derrubava um QR válido). Pix que voltou na recarga não tem `pixDesde`.
  if (ultimaCriacao?.pix && (ultimaCriacao.pix.data || ultimaCriacao.pix.image_url_png)) { est!.pix = ultimaCriacao.pix; est!.pixDesde = undefined; est!.metodo = "pix"; est!.fase = "pix"; telaPix(); return; }
  const temStripe = await comStripe;
  if (minha !== montagem) return;
  if (!temStripe) { o.evento("landing_erro", { onde: "stripe_js" }); falhouCarga("O pagamento não carregou. Confira a internet e tente de novo."); return; }
  pixPronto = true;
  o.evento("landing_stripe_carregou", { ms: Math.round(performance.now() - t0) });
  mostrarMetodo();
  void medirCarteira(stripe!);
}

/** só medição (MEDIR_CARTEIRA): paymentRequest não desenha nada; nada aqui pode atrapalhar o pagamento */
async function medirCarteira(s: StripeLike) {
  const o = opc!;
  if (carteiraMedida || !(o.medirCarteira ?? MEDIR_CARTEIRA === "on") || !s.paymentRequest) return;
  carteiraMedida = true;
  let aparelho = "sem_api";
  try { const A = (window as unknown as { ApplePaySession?: { canMakePayments: () => boolean } }).ApplePaySession; if (A) aparelho = A.canMakePayments() ? "sim" : "nao"; } catch { aparelho = "erro"; }
  try {
    const pedido = s.paymentRequest({ country: "BR", currency: "brl", total: { label: "CORE", amount: o.precoCentavos } });
    const r = await Promise.race([pedido.canMakePayment(), new Promise<"demorou">((ok) => window.setTimeout(() => ok("demorou"), 4000))]);
    o.evento("landing_stripe_carteira", { apple_pay: r !== "demorou" && !!r?.applePay, google_pay: r !== "demorou" && !!r?.googlePay, apple_aparelho: aparelho, demorou: r === "demorou" });
  } catch { o.evento("landing_stripe_carteira", { apple_pay: false, google_pay: false, apple_aparelho: aparelho, erro: true }); }
}

/** 28/12: o e-mail digitado já tem o CORE pra sempre. Nada foi cobrado. Com `aoJaTer` a camada fecha e a página mostra o cartão dela. */
function avisarQueJaTem(email: string) {
  const o = opc!;
  if (est?.email !== email) return; // fechou e reabriu com outro e-mail enquanto o servidor respondia: a resposta é do e-mail de antes
  o.evento("landing_stripe_ja_tem", { metodo: metodoAtual() });
  if (!o.aoJaTer || inline) { erroEmail("Esse e-mail já tem o CORE pra sempre. É só entrar no app com ele, sem pagar de novo."); return; }
  ultimoEmailInicial = null; // "Não fui eu que comprei": a camada reabre com o e-mail da página, e não com este
  o.aoJaTer(email);
  if (aberta) pedirFechar("ja_tem");
}

async function pagar() {
  if (pagando || !opc || !est) return;
  const o = opc;
  // 23/11 (layout "cakto"): Nome completo obrigatório (vai só pra Stripe; nunca em evento — só o motivo do erro)
  let nome: string | null = null;
  if (o.layout === "cakto") {
    const campoNome = raiz!.querySelector<HTMLInputElement>("#oc-nome");
    nome = (campoNome?.value ?? "").trim().replace(/\s+/g, " ");
    if (nome.length < 2) { erroNome("Digite seu nome."); campoNome?.focus(); o.evento("landing_nome_erro", { motivo: "vazio" }); return; }
    est.nome = nome;
  }
  const campo = raiz!.querySelector<HTMLInputElement>("#oc-email")!;
  const email = campo.value.trim().toLowerCase();
  if (!email) { erroEmail("Digite seu e-mail: é por ele que você entra no CORE."); campo.focus(); o.evento("landing_email_antes_erro", { motivo: "vazio", onde: "stripe" }); return; }
  if (!EMAIL_OK.test(email)) { erroEmail("Confira o e-mail: parece que falta alguma coisa."); campo.focus(); o.evento("landing_email_antes_erro", { motivo: "invalido", onde: "stripe" }); return; }
  // 26/12: ".comg", ".con": o acesso iria pra uma conta que ninguém abre. O blur mostra o "Você quis dizer…?" (o campo pode ter vindo da página)
  const final = erroDoFinal(email);
  if (final) { erroEmail(final); campo.dispatchEvent(new Event("blur")); campo.focus(); o.evento("landing_email_antes_erro", { motivo: "final", onde: "stripe" }); return; }
  // rodada 2 (/2027, layout "cartao"): e-mail com cara de erro de digitação ("@gmial.com") → pergunta UMA vez antes de pagar
  if (o.layout === "cartao") {
    const s = sugestaoDeEmail(email);
    if (s && s !== email && emailConfirmado !== email) { perguntarEmail(email, s); return; }
  }
  // CPF (nota fiscal): só os dígitos, conferidos aqui e de novo no servidor; nunca vai pra evento/log (só o motivo do erro)
  let cpf: string | null = null;
  if (o.pedeCpf) {
    const campoCpf = raiz!.querySelector<HTMLInputElement>("#oc-cpf");
    cpf = soDigitosCpf(campoCpf?.value);
    if (!cpf) { erroCpf("Digite seu CPF (pra nota fiscal)."); campoCpf?.focus(); o.evento("landing_cpf_erro", { motivo: "vazio" }); return; }
    if (!cpfValido(cpf)) { erroCpf("Confira o CPF: os números não batem."); campoCpf?.focus(); o.evento("landing_cpf_erro", { motivo: "invalido" }); return; }
    est.cpf = cpf;
  }
  const metodo = metodoAtual();
  if (!stripe || !est.clientSecret || (metodo === "card" && !elementos)) { erroGeral("O pagamento ainda está carregando. Tente de novo em instantes."); return; }
  pagando = true;
  const botao = raiz!.querySelector<HTMLButtonElement>("#oc-pagar")!;
  botao.setAttribute("aria-busy", "true"); botao.textContent = "Processando…";
  erroGeral(null);
  // rodada 3: o e-mail que este pedido já tinha (o de um Pix gerado antes) — se o pedido já estiver pago, é ESSE que a tela de pago mostra
  const emailDoPedidoAntes = o.layout === "cartao" ? emailDaAba(est.ref) : "";
  est.email = email;
  // rodada 4 (T3-M2): o e-mail só fica gravado na aba DEPOIS de o servidor dizer que o pedido não está pago (guardarEmail: só no "cartao")
  // rodada 2 (T-M1, layout "cartao"): ela voltou do Pix e corrigiu o e-mail → o Pix velho (que ainda vale) passa a liberar no e-mail novo
  if (o.layout === "cartao" || pixVelho?.pedido) atualizarEmailDoPixVelho(email);
  try {
    o.evento("landing_stripe_pagar", { metodo });
    if (metodo === "pix") {
      const temIntento = await garantirIntento(email, cpf);
      if (jaTemNoPedido) { avisarQueJaTem(email); return; }
      if (!temIntento) { erroGeral("Não consegui registrar o pagamento. Tente de novo em instantes."); erroAoPagar("criar"); return; }
      // rodada 3 (T2-MÉDIA 1, layout "cartao"): o pedido JÁ está pago (ela pagou o Pix que estava no banco) → tela de pago, nunca confirmar de novo
      // rodada 4 (T3-M2): `await` — o botão fica em "Processando…" até a tela de pago (um 2º toque não entra)
      if (o.layout === "cartao" && ultimaCriacao?.status === "succeeded") return await jaEstavaPago(emailDoPedidoAntes);
      guardarEmail(est.ref, email);
      const r = await stripe.confirmPixPayment(est.clientSecret!, { payment_method: { billing_details: nome ? { email, name: nome } : { email } } }, { handleActions: false });
      if (r.error) { erroGeral(r.error.message ?? "Não deu pra gerar o Pix. Tente de novo."); o.evento("landing_erro", { onde: "stripe_pix", msg: String(r.error.code ?? "").slice(0, 40) }); erroAoPagar("pix", r.error); return; }
      const qr = r.paymentIntent?.next_action?.pix_display_qr_code;
      if (r.paymentIntent?.status === "succeeded") return mostrarPago("pix");
      if (!qr?.data && !qr?.image_url_png) { erroGeral("Não deu pra mostrar o Pix. Tente de novo."); erroAoPagar("pix", { code: "sem_qr" }); return; }
      est.pix = qr; est.pixDesde = Date.now(); est.fase = "pix"; // rodada 3: a validade conta daqui, no relógio do aparelho
      o.evento("landing_stripe_pix_gerado", { pi: est.pi, ...(pixCopiaPrimeiro() ? { layout_pix: "copia_primeiro" } : {}) });
      if (o.aoGerarPix && est.pi) { try { o.aoGerarPix({ ref: est.ref, pi: est.pi, email }); } catch { /* guardar no aparelho nunca segura o Pix */ } }
      telaPix();
      return;
    }
    // cartão: confere os campos antes de ir ao servidor; o PaymentMethod e o e-mail no PI vão juntos
    const sub = await elementos!.submit();
    if (sub?.error) { erroGeral(sub.error.message ?? "Confira os dados do pagamento."); erroAoPagar("validar", sub.error); return; }
    const [temIntento, criado] = await Promise.all([garantirIntento(email, cpf, true), stripe.createPaymentMethod({ elements: elementos, params: { billing_details: nome ? { email, name: (est.titular ?? "").trim() || nome } : { email } } })]);
    if (jaTemNoPedido) { avisarQueJaTem(email); return; }
    if (criado.error || !criado.paymentMethod) { erroGeral(criado.error?.message ?? "Confira os dados do cartão."); erroAoPagar("cartao", criado.error); return; }
    cartaoUsado = criado.paymentMethod.card ? { marca: criado.paymentMethod.card.brand ?? null, final: criado.paymentMethod.card.last4 ?? null } : null;
    if (!temIntento) { erroGeral("Não consegui registrar o pagamento. Tente de novo em instantes."); erroAoPagar("criar"); return; }
    // rodada 3 (T2-MÉDIA 1, layout "cartao"): nunca confirmar o cartão num pedido que JÁ foi pago (pelo Pix): vai pra tela de pago
    if (o.layout === "cartao" && ultimaCriacao?.status === "succeeded") return await jaEstavaPago(emailDoPedidoAntes);
    guardarEmail(est.ref, email);
    const retorno = new URL(location.href); retorno.search = ""; retorno.hash = "";
    for (const [k, v] of new URLSearchParams(location.search)) if (!/^(payment_intent|payment_intent_client_secret|redirect_status)$/.test(k)) retorno.searchParams.set(k, v);
    const r = await stripe.confirmPayment({ clientSecret: est.clientSecret, redirect: "if_required", confirmParams: { return_url: retorno.toString(), payment_method: criado.paymentMethod.id } });
    if (r.error) { erroGeral(r.error.message ?? "O pagamento não passou. Confira os dados ou tente outro cartão."); o.evento("landing_stripe_recusado", { tipo: String(r.error.type ?? ""), code: String(r.error.code ?? "") }); erroAoPagar("confirmar", r.error); return; }
    const st = r.paymentIntent?.status;
    if (st === "succeeded") return mostrarPago("card");
    est.fase = "aguardando"; telaAguardando(); vigiar();
  } catch (e) {
    // Stripe.js pode lançar (não só devolver error): antes o botão voltava sem explicar nada
    erroGeral("Não deu pra concluir agora. Tente de novo em instantes.");
    erroAoPagar("excecao", { code: String((e as Error)?.name ?? "") });
  } finally {
    pagando = false;
    const b = raiz?.querySelector<HTMLButtonElement>("#oc-pagar");
    if (b) b.removeAttribute("aria-busy");
    atualizarPagar();
  }
}

/** 22/11: a tela do Pix "copiar primeiro" (só com pixCopiaPrimeiro e só no Android). 23/11 (/tudo): "sempre" = em todo aparelho */
const pixCopiaPrimeiro = (): boolean => opc?.pixCopiaPrimeiro === "sempre" || (!!opc?.pixCopiaPrimeiro && /Android/i.test(navigator.userAgent || ""));

function telaPix() {
  const o = opc!, p = est!.pix!;
  const alvo = raiz!.querySelector<HTMLElement>("#oc-in")!;
  const vence = p.expires_at ? new Date(p.expires_at * 1000) : null;
  const hora = vence ? vence.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }) : null;
  // rodada 3 (layout "cartao", cliente fria + W2-B3): "Vale por 30 minutos (até 01h13)" — a hora no relógio e no fuso do aparelho; um Pix que
  // voltou na recarga diz só "Vale até 01h13". Fora do "cartao", o texto de sempre.
  const cartao = o.layout === "cartao";
  const fimCartao = cartao ? fimDoPix(p, est!.pixDesde) : null;
  const validade = cartao
    ? `<p data-testid="pix-validade">${fimCartao ? (est!.pixDesde ? `Vale por 30 minutos (até ${horaCurta(fimCartao)}). ` : `Vale até ${horaCurta(fimCartao)}. `) : ""}O acesso também chega no seu ${EMAIL_NW}.</p>`
    : hora ? `<p>Vale até ${esc(hora)}. O acesso também chega no ${EMAIL_SEM_QUEBRA}.</p>` : `<p>O acesso também chega no ${EMAIL_SEM_QUEBRA}.</p>`;
  const copiaPrimeiro = pixCopiaPrimeiro();
  alvo.innerHTML = copiaPrimeiro ? `
    <div class="oc-pix" data-testid="oferta-pix" data-layout="copia_primeiro">
      <div class="oc-resumo" style="text-align:left"><div><h2 id="oc-tit">CORE · Acesso vitalício</h2><p>Pix · pagamento único</p></div><div class="oc-preco">${esc(preco())}</div></div>
      <span class="oc-pilula"><i></i>Esperando o Pix · confirma sozinho</span>
      <button type="button" class="oc-cta oc-copiar-grande" id="oc-copiar" data-testid="oferta-pix-copiar">Copiar código Pix</button>
      <p class="oc-copia-cod" aria-hidden="true">${esc(p.data ?? "")}</p>
      <input id="oc-codigo" readonly value="${esc(p.data ?? "")}" aria-label="Pix copia e cola" style="position:absolute;left:-9999px;width:1px;height:1px;opacity:0" tabindex="-1" />
      <ol class="oc-passos3"><li><i>1</i>Abra o app do banco</li><li><i>2</i>Pix copia e cola</li><li><i>3</i>Volte aqui: libera sozinho</li></ol>
      <details class="oc-qr-menor"><summary>Ver QR code</summary><div class="oc-qr" id="oc-qr" aria-label="QR code do Pix">${p.image_url_png ? `<img alt="QR code do Pix" src="${esc(p.image_url_png)}" width="180" height="180" />` : ""}</div></details>
      ${validade}
    </div>` : `
    <div class="oc-pix" data-testid="oferta-pix">
      <div class="oc-resumo" style="text-align:left"><div><h2 id="oc-tit">CORE · Acesso vitalício</h2><p>Pix · pagamento único</p></div><div class="oc-preco">${esc(preco())}</div></div>
      <span class="oc-pilula"><i></i>Esperando o Pix · confirma sozinho</span>
      <div class="oc-qr" id="oc-qr" aria-label="QR code do Pix">${p.image_url_png ? `<img alt="QR code do Pix" src="${esc(p.image_url_png)}" width="180" height="180" />` : ""}</div>
      <div class="oc-copia"><input id="oc-codigo" readonly value="${esc(p.data ?? "")}" aria-label="Pix copia e cola" /><button type="button" id="oc-copiar">Copiar</button></div>
      <ol class="oc-passos"><li>Abra o app do seu banco e escolha <b>Pix copia e cola</b> (ou leia o QR).</li><li>Cole o código e confirme ${esc(preco())}.</li><li>Volte aqui: esta tela confirma sozinha.</li></ol>
      ${validade}
      ${!o.somentePix && (o.trocaCartao ?? PIX_TROCA_CARTAO === "on") ? `<p class="oc-erro" id="oc-erro" role="alert" hidden></p><button type="button" class="oc-trocar" id="oc-trocar">Prefiro pagar com cartão</button>` : ""}
    </div>`;
  alvo.querySelector("#oc-trocar")?.addEventListener("click", () => { void trocarPixPorCartao(); });
  // 23/11 (layout "cakto"): o topo da tela do Pix é o mesmo do formulário (miniatura + nome + preço)
  if (o.layout === "cakto") alvo.querySelector(".oc-pix > .oc-resumo")?.replaceWith(Object.assign(document.createElement("div"), { className: "ck-produto ck-produto-pix", innerHTML: `<img src="/tudo/icone-app-256.webp" width="64" height="64" alt="" /><div><h2 id="oc-tit">CORE · Acesso vitalício</h2><p>Pix · pagamento único · ${esc(preco())}</p></div>` }));
  // 23/11 (montarEm): dentro da página não há X — a saída do Pix gerado (outra forma de pagamento / e-mail errado) é um pedido novo
  if (inline) {
    // rodada 3/4 (layout "cartao"): o "Corrigir" do alto e este "Voltar" fazem a mesma coisa (voltarDoPix); aqui o texto fala da forma de pagamento
    const voltar = cartao ? "Voltar e escolher outra forma de pagamento" : "Voltar e escolher outra forma de pagamento / corrigir o e-mail";
    const nota = cartao ? `Se você já pagou este Pix, não pague de novo: o acesso chega no seu ${EMAIL_NW}.` : `Se você já pagou este Pix, não pague de novo: o acesso chega no ${EMAIL_SEM_QUEBRA}.`;
    alvo.querySelector(".oc-pix")!.insertAdjacentHTML("beforeend", `<button type="button" class="oc-trocar oc-voltar-pix" id="oc-voltar-pix">${voltar}</button><p class="oc-miuda">${nota}</p>`);
    alvo.querySelector("#oc-voltar-pix")!.addEventListener("click", voltarDoPix);
  }
  // rodada 2 (/2027, layout "cartao"): o e-mail do pedido escrito no alto da tela do Pix, com o "Corrigir" (= o "Voltar" de baixo)
  if (cartao && inline) { const linha = linhaDoEmailNoPix(); if (linha) alvo.querySelector(".oc-pix > .oc-resumo")?.insertAdjacentElement("afterend", linha); }
  if (!p.image_url_png && p.data) void desenharQr(alvo.querySelector<HTMLElement>("#oc-qr")!, p.data);
  alvo.querySelector("#oc-copiar")!.addEventListener("click", async () => {
    const b = alvo.querySelector<HTMLButtonElement>("#oc-copiar")!;
    let ok = false;
    try { await navigator.clipboard.writeText(p.data ?? ""); ok = true; } catch { const i = alvo.querySelector<HTMLInputElement>("#oc-codigo")!; i.select(); try { ok = document.execCommand("copy"); } catch { ok = false; } }
    b.textContent = ok ? (copiaPrimeiro ? "Código copiado ✓" : "Copiado ✓") : copiaPrimeiro ? "Toque e segure o código acima" : "Copie acima";
    o.evento("landing_pix_copiado", { ok, via: "stripe", ...(copiaPrimeiro ? { layout_pix: "copia_primeiro" } : {}) });
  });
  vigiar();
  rolarInline();
}

/** 23/11 (montarEm): "Voltar" na tela do Pix — esquece a ref e o PI desta aba e volta pro formulário com uma ref NOVA (outro PI no
 *  servidor). Não cancela o Pix antigo (a lp27 não tem trocar_pix): ele vence sozinho em 30 min; se for pago, o webhook libera igual. */
const voltarDoPix = () => pedidoNovoDepoisDoPix(null);
/** 26/12: `emailNovo` = ela fechou com o Pix gerado, corrigiu o e-mail NA PÁGINA e tocou em Pagar de novo. O pedido novo nasce no e-mail novo,
 *  e o Pix velho (o código pode estar copiado no banco) passa a liberar nele também. */
function pedidoNovoDepoisDoPix(emailNovo: string | null) {
  if (!opc || !est || est.fase !== "pix") return;
  pararVigia();
  try { sessionStorage.removeItem(chaveRef()); sessionStorage.removeItem(chavePi()); } catch { /* noop */ }
  const antigo = est;
  est = { fase: "form", ref: refDaAba(), pi: null, clientSecret: null, metodo: "pix", pix: null, email: emailNovo ?? antigo.email, cpf: antigo.cpf, nome: antigo.nome, titular: antigo.titular };
  ultimaCriacao = null;
  guardarEmail(est.ref, est.email.trim().toLowerCase()); // rodada 2: só no layout "cartao" (a recarga volta com o campo preenchido)
  opc.evento("landing_stripe_pix_voltou", { pi_antigo: antigo.pi, ...(emailNovo ? { motivo: "email_trocado" } : {}) });
  // rodada 2 (T-M1): o Pix velho guarda o e-mail que está no PI dele (o que a tela de pago mostra se ele for o pago)
  // rodada 3 (T2, layout "cartao"): até quando vigiar = 30 min DESDE QUE O QR CHEGOU (tempo decorrido no relógio do aparelho), não a hora absoluta
  const cartao = opc.layout === "cartao";
  const ateVelho = cartao ? (antigo.pixDesde ?? Date.now()) + 30 * 60_000 : (antigo.pix?.expires_at ? antigo.pix.expires_at * 1000 : Date.now() + 30 * 60_000);
  if (antigo.pi) vigiarPixVelho({ ref: antigo.ref, pi: antigo.pi, ate: ateVelho + 60_000, email: antigo.email.trim().toLowerCase() });
  if (emailNovo) atualizarEmailDoPixVelho(emailNovo);
  telaForm();
  // rodada 2/3/4 (/2027, layout "cartao", W2-B4 + cliente fria): o aviso diz pra que e-mail o Pix anterior libera e até que horas (no relógio
  // do aparelho): "O Pix anterior libera o acesso em x@y e vale até 01h13."
  const emailVelho = antigo.email.trim().toLowerCase();
  const fimVelho = cartao ? fimDoPix(antigo.pix, antigo.pixDesde) : null;
  const ate = fimVelho ? horaCurta(fimVelho) : null;
  const aviso = !cartao ? "Você já tinha gerado um Pix. Se já pagou, não pague de novo: o acesso chega no e-mail."
    : EMAIL_OK.test(emailVelho) ? `O Pix anterior libera o acesso em <b>${esc(emailVelho)}</b>${ate ? ` e vale até ${ate}` : ""}. Se você já pagou ele, não pague de novo.`
    : `O Pix anterior ainda vale${ate ? ` até ${ate}` : ""}. Se você já pagou ele, não pague de novo.`;
  if (pixVelho) raiz?.querySelector("#oc-in")?.insertAdjacentHTML("afterbegin", `<p class="oc-aviso-pix-velho" data-testid="aviso-pix-velho">${aviso}</p>`);
  rolarInline();
}

/** rodada 2/4 (/2027, layout "cartao"): a linha "O acesso vai pro e-mail x · Corrigir" do alto da tela do Pix. "Corrigir" = o "Voltar" de
 *  baixo (o formulário, com o e-mail no campo, a pergunta "Você quis dizer…?" e o aviso do Pix anterior). Rodada 4: sem campo de e-mail aqui. */
function linhaDoEmailNoPix(): HTMLElement | null {
  const email = (est?.email || "").trim().toLowerCase();
  if (!EMAIL_OK.test(email)) return null;
  const p = document.createElement("p");
  p.className = "ct-pix-email"; p.setAttribute("data-testid", "pix-email");
  p.innerHTML = `<span>O acesso vai pro ${EMAIL_NW} <b>${esc(email)}</b></span><button type="button" class="ct-pix-corrigir" data-corrigir-email>Corrigir</button>`;
  p.querySelector("[data-corrigir-email]")!.addEventListener("click", voltarDoPix);
  return p;
}

/** rodada 3 (T2-MÉDIA 1, layout "cartao"): o servidor disse que ESTE pedido já está pago (ela pagou o Pix que estava no banco) → a tela de
 *  pago, sem confirmar nada de novo. O e-mail é o que já estava no pedido; o método vem do servidor (quase sempre o Pix). */
async function jaEstavaPago(emailDoPedido: string) {
  if (!est || !api || !opc) return;
  opc.evento("landing_stripe_ja_estava_pago", { pi: est.pi });
  est.email = emailDoPedido; // desconhecido ("") = o pós-compra diz "o mesmo e-mail que você digitou na compra", sem chutar
  const st = est.pi ? await api.status({ ref: est.ref, pi: est.pi }).catch(() => null) : null;
  mostrarPago((st?.metodo as string) || "pix");
}

/** 23/11 (montarEm, revisão): depois do "Voltar", o Pix velho ainda vale (o código pode ter sido copiado). A cada 5 s até vencer:
 *  pagou → a página vai pro pago com a ref/PI dele (Purchase com o eventID do PI velho = o da CAPI). Sem isto o pago ficava invisível. */
/** `email` = o e-mail que o SERVIDOR confirmou no PI do Pix velho (muda só quando ele responde que trocou); `pedido` = a última troca pedida.
 *  rodada 4 (layout "cartao"): `pendente` = uma troca saiu e a resposta ainda não chegou; `incerto` = uma troca saiu e a resposta nunca
 *  chegou (rede caiu ou passou do teto) — aí a página não sabe qual e-mail está no PI e não chuta. */
type PixVelho = { ref: string; pi: string; ate: number; email: string; pedido?: string; pendente?: boolean; incerto?: boolean };
let pixVelho: PixVelho | null = null;
let consultaVelho: number | null = null;
function pararPixVelho() { if (consultaVelho !== null) { window.clearInterval(consultaVelho); consultaVelho = null; } pixVelho = null; }
function vigiarPixVelho(v: PixVelho) {
  pararPixVelho();
  pixVelho = v;
  const uma = async () => {
    const velho = pixVelho;
    if (!velho || !est || !api) return;
    if (Date.now() > velho.ate) { pararPixVelho(); return; }
    const r = await api.status({ ref: velho.ref, pi: velho.pi }).catch(() => null);
    if (!r?.pago || pixVelho !== velho || !est || (est.fase !== "form" && est.fase !== "pix")) return;
    const cartao = opc?.layout === "cartao" || !!velho.pedido; // 26/12: fora do "cartao", só quando a página pediu a troca do e-mail
    // rodada 4 (layout "cartao"): com uma troca de e-mail a caminho, espera a resposta dela (tem teto) antes da tela de pago
    if (cartao && velho.pendente) return;
    pararVigia();
    est.ref = velho.ref; est.pi = velho.pi;
    // rodada 2 (T-M1) / rodada 4 (layout "cartao"): a tela de pago mostra o e-mail que o SERVIDOR confirmou nesse pagamento (é pra ele que o
    // acesso vai); se a resposta de uma troca se perdeu, nenhum e-mail ("o mesmo e-mail que você digitou na compra") — nunca um suposto
    if (cartao && velho.email) est.email = velho.incerto ? "" : velho.email;
    opc?.evento("landing_stripe_pix_velho_pago", { pi: velho.pi });
    mostrarPago("pix");
  };
  consultaVelho = window.setInterval(() => { void uma(); }, 5000);
}

/** 23/11 (montarEm): a tela trocou dentro da página (Pix, confirmando, pago) → o topo do checkout aparece. Na camada: nada. */
function rolarInline() {
  if (!inline || !raiz) return;
  try { raiz.scrollIntoView({ block: "start", behavior: "smooth" }); } catch { /* jsdom */ }
}

/**
 * Sair do Pix pro cartão. O formulário só abre com a PROVA de que o Pix antigo morreu: outro PI, sem Pix. Qualquer outra resposta (servidor
 * antigo, falha, cancelamento recusado) deixa a pessoa no Pix que vale, senão daria pra pagar o QR e o cartão.
 */
async function trocarPixPorCartao() {
  if (!opc || !est?.pi || est.fase !== "pix" || trocandoPix) return;
  const o = opc, velho = est.pi;
  const b = raiz?.querySelector<HTMLButtonElement>("#oc-trocar");
  trocandoPix = true;
  b?.setAttribute("aria-busy", "true");
  erroGeral(null);
  const r = await api!.criar({ ...corpoDoPedido(null), trocar_pix: true }).catch(() => ({ ok: false } as RespostaCriar));
  trocandoPix = false;
  b?.removeAttribute("aria-busy");
  if (!est || est.fase !== "pix") return; // o Pix caiu enquanto esperava: a tela de pago já está lá
  if (r.ok && r.status === "succeeded") { o.evento("landing_stripe_pix_trocou", { ok: false, motivo: "ja_pago" }); mostrarPago("pix"); return; }
  const trocou = r.ok && !!r.clientSecret && !!r.pi && r.pi !== velho && !r.pix;
  o.evento("landing_stripe_pix_trocou", { ok: trocou, motivo: trocou ? null : r.ok ? "mesmo_pi" : "falhou" });
  if (!trocou) { erroGeral("Não deu pra trocar agora. Este Pix continua valendo."); return; }
  pararVigia();
  est.pi = r.pi!; est.clientSecret = r.clientSecret!; est.pix = null; est.fase = "form"; est.metodo = "card";
  guardarPi(est.ref, est.pi);
  telaForm();
  raiz?.querySelector<HTMLElement>(".oc-corpo")?.scrollTo?.(0, 0);
}

async function desenharQr(alvo: HTMLElement, valor: string) {
  try {
    const [{ createElement }, { createRoot }, { QRCodeSVG }] = await Promise.all([import("react"), import("react-dom/client"), import("qrcode.react")]);
    createRoot(alvo).render(createElement(QRCodeSVG, { value: valor, size: 180, level: "M" }));
  } catch { /* o copia-e-cola continua */ }
}

/** 3 (revisão): a volta do banco sem confirmação daqui (outro navegador, ref perdida, ou 2 min sem resposta) — nunca "Confirmando…" pra sempre */
function telaRecebido() {
  if (!est || !raiz) return;
  est.fase = "recebido";
  pararVigia();
  opc?.evento("landing_stripe_recebido_sem_confirmar", { pi: est.pi });
  raiz.querySelector<HTMLElement>("#oc-in")!.innerHTML = `
    <div class="oc-pago" data-testid="oferta-recebido">
      <h2 id="oc-tit">${opc?.layout === "novo" ? "Ainda não conseguimos confirmar" : "Pagamento recebido?"}</h2>
      <p>${opc?.layout === "novo" ? "Confira o status no seu banco antes de tentar pagar novamente. Quando o pagamento for confirmado, as instruções de acesso chegam por e-mail." : "O acesso chega no seu e-mail em até 1 minuto. Enquanto isso, baixe o app:"}</p>
      <div class="oc-selos"><a href="${URL_APP_STORE}" data-loja="ios"><img src="/selos/app-store.svg" alt="Baixar na App Store" width="144" height="48" /></a><a href="${esc(urlPlay("oferta"))}" data-loja="android"><img src="/selos/google-play.png" alt="Disponível no Google Play" width="124" height="48" /></a></div>
      <p class="oc-contato">No app, toque em <b>“Já tenho conta? Entrar”</b> com o e-mail da compra. Não chegou? <a href="mailto:contato@coreaplicativo.com.br">contato@coreaplicativo.com.br</a></p>
    </div>`;
  rolarInline();
}

function telaAguardando() {
  const alvo = raiz!.querySelector<HTMLElement>("#oc-in")!;
  alvo.innerHTML = `<div class="oc-pix" data-testid="oferta-aguardando"><h2 id="oc-tit">Confirmando o pagamento…</h2><span class="oc-pilula"><i></i>Só um instante</span><p>Não feche esta tela. O acesso também chega no ${EMAIL_SEM_QUEBRA}.</p></div>`;
  rolarInline();
}

/** pergunta ao servidor se o PaymentIntent pagou (a cada 3 s, e na volta pra aba) */
function vigiar() {
  if (consulta !== null) return;
  vigiaDesde = Date.now();
  semConfirmar = 0;
  const uma = async () => {
    if (!est?.pi || est.fase === "pago" || est.fase === "recebido") return;
    const pi = est.pi;
    const pixDaVez = est.pix; // rodada 3 (T2-BAIXA 2): a resposta só vale pro Pix que estava na tela quando a pergunta saiu
    const r = await api!.status({ ref: est.ref, pi }).catch(() => null);
    if (!est || est.pi !== pi) return; // 23/11: o pedido mudou enquanto perguntava (o "Voltar" do Pix): a resposta é do PI velho
    if (r?.pago) return mostrarPago((r.metodo as string) || est.metodo);
    // rodada 2 (T-M2, /2027, layout "cartao"): o Pix venceu → sai do "Esperando o Pix" e volta pro formulário (mesmo pedido)
    // rodada 3 (T2): o servidor decide (requires_payment_method) ou passaram 31 min DESDE QUE O QR CHEGOU nesta aba (tempo decorrido, imune a
    // relógio errado); e uma resposta atrasada, pedida antes de um Pix NOVO do mesmo pedido, não derruba o novo
    if (opc?.layout === "cartao" && est.fase === "pix" && est.pix === pixDaVez && (r?.status === "requires_payment_method" || pixVencidoPeloRelogio(est.pixDesde))) return pixVenceu();
    semConfirmar = r?.ok === false ? semConfirmar + 1 : 0;
    if (est.fase === "aguardando" && (semConfirmar >= 3 || Date.now() - vigiaDesde > VIGIA_MAX_MS)) telaRecebido();
  };
  consulta = window.setInterval(() => { void uma(); }, 3000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void uma(); });
  void uma();
}
function pararVigia() { if (consulta !== null) { window.clearInterval(consulta); consulta = null; } }

/** rodada 2 (T-M2): o Pix vale 30 min (stripe-criar, expires_after_seconds 1800). O sinal principal é o do servidor (o PI volta pra
 *  "requires_payment_method" quando o Pix vence).
 *  rodada 3 (T2-MÉDIA 1): o relógio do aparelho só entra como TEMPO DECORRIDO desde que o QR chegou nesta aba (+1 min de folga) — antes
 *  comparava a hora do celular com o carimbo da Stripe, e um celular adiantado derrubava um QR ainda válido. Pix que voltou na recarga
 *  (sem `pixDesde`) só vence pelo servidor. */
const FOLGA_PIX_VENCIDO_MS = 60_000;
const MSG_PIX_VENCEU = "Esse Pix venceu. Toque em Pagar pra gerar outro.";
const pixVencidoPeloRelogio = (desde: number | undefined): boolean => !!desde && Date.now() - desde > 30 * 60_000 + FOLGA_PIX_VENCIDO_MS;
/** volta pro formulário com o MESMO pedido (mesma ref e mesmo PI): o próximo "Pagar" gera outro QR no mesmo PaymentIntent — nada é cobrado
 *  de novo (um PI só paga uma vez). */
function pixVenceu() {
  if (!opc || !est || est.fase !== "pix") return;
  pararVigia();
  opc.evento("landing_stripe_pix_vencido", { pi: est.pi });
  est.fase = "form"; est.pix = null; est.pixDesde = undefined; est.metodo = "pix";
  telaForm();
  erroGeral(MSG_PIX_VENCEU);
  rolarInline();
}

function mostrarPago(metodo: string) {
  if (!opc || !est || est.fase === "pago") return;
  const o = opc;
  est.fase = "pago";
  pararVigia();
  pararPixVelho();
  // o Pix caiu com a camada fechada: ela volta, já no "pago"
  if (!aberta && raiz && !inline) {
    raiz.hidden = false; aberta = true; travar();
    try { history.pushState({ ofertaCheckout: 1 }, ""); comHistorico = true; } catch { comHistorico = false; }
    window.addEventListener("popstate", aoVoltarNavegador);
    vigiarSaida(true);
  }
  try { sessionStorage.removeItem(chaveRef()); sessionStorage.removeItem(chavePi()); if (guardaEmail()) sessionStorage.removeItem(chaveEmail()); } catch { /* noop */ }
  o.evento("landing_stripe_pago", { metodo, pi: est.pi });
  if (est.pi) o.pixel("Purchase", { value: o.precoCentavos / 100, currency: "BRL", content_name: "oferta_stripe" }, est.pi);
  telaPago();
  if (o.posApp) return; // 22/11: pós-compra = só o caminho pro app (nada por cima)
  // 15/11 (UPSELL_OFERTA): o presente entra por cima; a tela de pago de sempre fica embaixo (é o "depois" dele). Nada aqui pode quebrar o pago.
  if (o.presente && est.pi) {
    try { o.presente.abrir({ ref: est.ref, pi: est.pi, metodo, email: est.email || null, cartao: metodo === "card" ? cartaoUsado : null }); } catch { /* fica o pago */ }
  } else if (o.indique && est.pi) {
    try { o.indique.abrir({ ref: est.ref, pi: est.pi, metodo, email: est.email || null, cartao: null }); } catch { /* fica o pago */ }
  }
}
/** 15/11: o Stripe.js desta camada (o 3DS do presente de 1 toque usa o MESMO) */
export const stripeDaCamada = (): StripeLike | null => stripe;
/** 15/11: uma linha pequena no fim da tela de pago (ex.: "Dá pra dar de presente depois…"). Só se a tela de pago está aí. */
export function notaNoPago(texto: string): void {
  const alvo = raiz?.querySelector<HTMLElement>("[data-testid='oferta-pago']");
  if (!alvo || alvo.querySelector("[data-nota-presente]")) return;
  const p = document.createElement("p");
  p.className = "oc-contato"; p.setAttribute("data-nota-presente", ""); p.textContent = texto;
  alvo.appendChild(p);
}

/** só desenha: reabrir depois de pago volta aqui, sem evento nem Purchase de novo */
function telaPago() {
  const o = opc!;
  const e = est!.email;
  const alvo = raiz!.querySelector<HTMLElement>("#oc-in")!;
  if (o.posApp) {
    try {
      montarPosCompra(alvo, { email: e || null, pi: est!.pi, evento: o.evento }, { pele: raiz });
      const selo = raiz!.querySelector<HTMLElement>(".oc-barra span"); if (selo) selo.textContent = "Compra confirmada ✓";
      raiz!.querySelector<HTMLElement>(".oc-corpo")!.scrollTop = 0; rolarInline(); return;
    }
    catch { /* nada pode deixar a tela de pago em branco: cai no pago de sempre */ }
  }
  alvo.innerHTML = `
    <div class="oc-pago" data-testid="oferta-pago">
      <div class="oc-check">${ICO_CHECK}</div>
      <h2 id="oc-tit">Compra confirmada!</h2>
      <p>Seu acesso chega no ${e ? `e-mail <b>${esc(e)}</b>` : "e-mail da compra"} em até 1 minuto. Agora é só baixar o app:</p>
      <div class="oc-selos"><a href="${URL_APP_STORE}" data-loja="ios"><img src="/selos/app-store.svg" alt="Baixar na App Store" width="144" height="48" /></a><a href="${esc(urlPlay("oferta"))}" data-loja="android"><img src="/selos/google-play.png" alt="Disponível no Google Play" width="124" height="48" /></a></div>
      <div class="oc-ce"><b class="t">No app, toque aqui 👇</b>
        <div class="oc-ce-app" role="img" aria-label="No app, toque em Já tenho conta? Entrar, e não em Começar"><div class="oc-ce-comecar">Começar<span class="oc-ce-nao">✕ não é aqui</span></div><div class="oc-ce-entrar">Já tenho conta? <span>Entrar</span></div><div class="oc-ce-sim">✓ é aqui</div></div>
        <p>Toque em <b>“Já tenho conta? Entrar”</b> (não em “Começar”), digite ${e ? `<b>${esc(e)}</b>` : "o e-mail da compra"} e o código de 8 números que chega nele.</p></div>
      <div class="oc-guia"><div><b>📖 Guia com fotos</b><span>Como entrar, primeiros passos e dicas.</span></div><a href="${GUIA}" data-guia>Abrir o guia</a></div>
      <p class="oc-contato">Dúvida? <a href="mailto:contato@coreaplicativo.com.br">contato@coreaplicativo.com.br</a></p>
    </div>`;
  alvo.querySelectorAll<HTMLAnchorElement>("a[data-loja]").forEach((a) => a.addEventListener("click", () => o.evento("landing_loja", { loja: a.dataset.loja, onde: "stripe_pago" })));
  raiz!.querySelector<HTMLElement>(".oc-corpo")!.scrollTop = 0;
  rolarInline();
}

function lerCookie(nome: string): string | null {
  try { for (const par of (document.cookie || "").split(";")) { const i = par.indexOf("="); if (i > 0 && par.slice(0, i).trim() === nome) return decodeURIComponent(par.slice(i + 1).trim()); } } catch { /* noop */ }
  return null;
}

/* ───────────────────────── abrir / fechar ───────────────────────── */
const aoVoltarNavegador = () => {
  if (!aberta) return;
  if (!fechandoPelaTela) opc?.evento("landing_stripe_fechado", { via: "voltar", fase: est?.fase ?? null });
  comHistorico = false; fecharJa("voltar");
};

/** saiu com o checkout aberto, sem usar o X. No Instagram o pagehide nem sempre vem: a aba escondida é o sinal que sobra. */
function saiuDaTela(via: string) {
  if (!aberta || saiuEm !== null || !est || est.fase === "pago") return;
  saiuEm = Date.now(); saidas += 1;
  const v = est.email.trim().toLowerCase();
  opc?.evento("landing_stripe_saiu", { via, fase: est.fase, metodo: metodoAtual(), email: !v ? "vazio" : EMAIL_OK.test(v) ? "valido" : "digitou", carregou: pixPronto, s_aberto: Math.round((Date.now() - abertoEm) / 1000), vez: saidas });
}
const aoMudarVisibilidade = () => {
  if (document.visibilityState === "hidden") { saiuDaTela("oculta"); return; }
  if (saiuEm === null) return;
  if (aberta) opc?.evento("landing_stripe_voltou", { s_fora: Math.round((Date.now() - saiuEm) / 1000), fase: est?.fase ?? null });
  saiuEm = null;
};
const aoSairDaPagina = () => saiuDaTela("pagehide");
function vigiarSaida(ligar: boolean) {
  if (ligar) { document.addEventListener("visibilitychange", aoMudarVisibilidade); window.addEventListener("pagehide", aoSairDaPagina); }
  else { document.removeEventListener("visibilitychange", aoMudarVisibilidade); window.removeEventListener("pagehide", aoSairDaPagina); }
}

export async function abrirCheckout(o: OpcoesCheckout): Promise<void> {
  if (aberta) return;
  opc = o;
  api = w.__ofertaApi ?? (o.producao ? apiReal : (api ?? apiSimulada()));
  inline = !!o.montarEm;
  if (!inline) focoAntes = document.activeElement as HTMLElement | null;
  if (!raiz || !document.body.contains(raiz)) raiz = montarCamada(o);
  raiz.hidden = false;
  aberta = true;
  // 23/11 (montarEm): dentro da página não trava a rolagem, não mexe no histórico e não mede "saiu com o checkout aberto"
  if (!inline) {
    travar();
    try { history.pushState({ ofertaCheckout: 1 }, ""); comHistorico = true; } catch { comHistorico = false; }
    window.addEventListener("popstate", aoVoltarNavegador);
  }
  abertoEm = Date.now(); saiuEm = null; saidas = 0;
  if (!inline) vigiarSaida(true);
  // rodada 2: no layout "cartao" o e-mail do pedido desta aba volta junto (recarga com o Pix gerado ou já pago); fora dele, "" como sempre
  if (!est) { const ref = refDaAba(); est = { fase: "form", ref, pi: piDaAba(ref), clientSecret: null, metodo: "pix", pix: null, email: emailDaAba(ref), cpf: "" }; }
  // só quando o e-mail do cartão da oferta mudou: quem trocou o e-mail aqui dentro, fechou e reabriu continua com o que escolheu
  if (o.emailInicial && est.fase === "form" && o.emailInicial !== ultimoEmailInicial) { est.email = o.emailInicial; ultimoEmailInicial = o.emailInicial; }
  // 26/12: com o Pix gerado, o e-mail corrigido na página era ignorado: reabria o Pix antigo e o acesso ia pro e-mail errado, sem nada na tela dizer
  const corrigido = !inline && !o.voltaDoBanco && est.fase === "pix" && o.emailInicial !== ultimoEmailInicial ? (o.emailInicial ?? "").trim().toLowerCase() : "";
  const trocouNoPix = !!est.email && EMAIL_OK.test(corrigido) && corrigido !== est.email.trim().toLowerCase();
  if (o.voltaDoBanco) {
    est.pi = o.voltaDoBanco.pi;
    est.fase = "aguardando"; telaAguardando();
    const r = await api.status({ ref: est.ref, pi: est.pi }).catch(() => null);
    if (r?.pago) mostrarPago(r.metodo ?? "card");
    else if (o.voltaDoBanco.status === "failed") { est.fase = "form"; est.metodo = "card"; telaForm(); erroGeral("O banco não aprovou. Tente de novo ou use o Pix."); }
    else if (!r || r.ok === false) telaRecebido(); // ref perdida / outro navegador: não dá pra conferir daqui
    else vigiar();
  } else if (trocouNoPix) { ultimoEmailInicial = o.emailInicial!; pedidoNovoDepoisDoPix(corrigido); }
  else if (est.fase === "pix" && est.pix) telaPix();
  else if (est.fase === "pago") telaPago();
  else if (est.fase === "aguardando") { telaAguardando(); vigiar(); }
  else telaForm();
  o.evento("landing_stripe_aberto", inline ? { fase: est.fase, inline: true } : { fase: est.fase });
  // 5 (revisão): InitiateCheckout 1× por ref (abrir e fechar várias vezes não infla)
  const chaveIc = `oferta-ic-${est.ref}`;
  const iniciar = () => {
    if (!est) return;
    let jaFoi = false; try { jaFoi = sessionStorage.getItem(chaveIc) === "1"; sessionStorage.setItem(chaveIc, "1"); } catch { /* heap */ }
    if (est.fase === "form" && !jaFoi && !icNoHeap.has(est.ref)) o.pixel("InitiateCheckout", { value: o.precoCentavos / 100, currency: "BRL", content_name: "oferta_stripe" }, `ic-${est.ref}`);
    icNoHeap.add(est.ref);
  };
  if (!inline) {
    iniciar();
    window.setTimeout(() => { raiz?.querySelector<HTMLElement>("#oc-email, #oc-copiar, #oc-x")?.focus(); }, 30);
    return;
  }
  // 23/11 (montarEm): o checkout já está na página; "começou a pagar" = o 1º toque ou foco dentro dele (1× por montagem)
  const alvo = raiz;
  const primeiro = () => {
    alvo.removeEventListener("focusin", primeiro); alvo.removeEventListener("pointerdown", primeiro);
    if (!est || est.fase !== "form") return;
    o.evento("landing_stripe_comecou", {});
    iniciar();
  };
  alvo.addEventListener("focusin", primeiro); alvo.addEventListener("pointerdown", primeiro);
}

/** 09/12 rodada 4 (crítica r3 oferta-pix-pos MÉDIA, /organizar): o pedido guardado no APARELHO ({ref, pi}) pagou? A mesma pergunta do
 *  vigiar (stripe-status, que só responde se o PI for daquela ref e só devolve status/pago/método). Fora do domínio: a mesma API simulada
 *  da camada (ou window.__ofertaApi nos testes e no QA). Sem resposta = null. */
export async function consultarPedido(ped: { ref: string; pi: string }, producao: boolean): Promise<RespostaStatus | null> {
  const a = w.__ofertaApi ?? (producao ? apiReal : (api ??= apiSimulada()));
  return a.status({ ref: ped.ref, pi: ped.pi }).catch(() => null);
}
/** 09/12 rodada 4: "Ver meu Pix" — abre a camada NO PEDIDO GUARDADO (a mesma ref e o mesmo PI): o servidor devolve o MESMO QR (ou "pago").
 *  Grava a ref e o PI na aba (como se ela nunca tivesse saído), então o "Pagar" do cartão também cai nele. Nada no fluxo do checkout muda. */
export function semearPedidoNaAba(prefixo: string, ped: { ref: string; pi: string }): void {
  try { sessionStorage.setItem(`${prefixo}-stripe-ref`, ped.ref); sessionStorage.setItem(`${prefixo}-stripe-pi`, JSON.stringify({ ref: ped.ref, pi: ped.pi })); } catch { /* o heap abaixo segura */ }
  // a camada ainda não abriu (ou abriu num formulário de pedido NOVO, sem Pix): o pedido guardado manda
  if (!est || (est.ref !== ped.ref && est.fase === "form" && !est.pix)) est = { fase: "form", ref: ped.ref, pi: ped.pi, clientSecret: null, metodo: "pix", pix: null, email: est?.email ?? "", cpf: est?.cpf ?? "" };
}

/** 09/12 (conferência final, MÉDIA): ela voltou com um Pix guardado e TROCOU o e-mail → esquece aquele pedido nesta aba (sessionStorage e, se
 *  for o da camada, o estado em memória) pra o próximo "Pagar" nascer numa ref nova, com o e-mail novo no PI. O Pix velho não é cancelado:
 *  vence sozinho em 30 min; se for pago, o webhook libera o e-mail que está nele. Pedido já pago fica como está. */
export function esquecerPedidoNaAba(prefixo: string, ref: string): void {
  try {
    if (sessionStorage.getItem(`${prefixo}-stripe-ref`) === ref) { sessionStorage.removeItem(`${prefixo}-stripe-ref`); sessionStorage.removeItem(`${prefixo}-stripe-pi`); }
  } catch { /* sem storage: o estado abaixo basta */ }
  if (est && est.ref === ref && est.fase !== "pago" && !aberta) { pararVigia(); est = null; ultimaCriacao = null; ultimoEmailInicial = null; } // 27/12: o pedido novo leva o e-mail do cartão, mesmo sendo o de antes
}

/** X / Esc: fecha pelo histórico (o "voltar" do navegador também fecha, sem sair do site) */
function pedirFechar(via: string) {
  opc?.evento("landing_stripe_fechado", { via, fase: est?.fase ?? null });
  fechandoPelaTela = true;
  if (comHistorico) {
    try {
      history.back();
      // 28/12, reserva: no iPhone o "voltar" às vezes é gasto no iframe da demo, e a camada ficava aberta até o 2º toque
      window.setTimeout(() => { if (aberta && fechandoPelaTela) { comHistorico = false; fecharJa(via); } }, 700);
      return;
    } catch { /* cai no fechar direto */ }
  }
  fecharJa(via);
}
function fecharJa(_via: string) {
  if (!aberta) return;
  aberta = false;
  fechandoPelaTela = false;
  window.removeEventListener("popstate", aoVoltarNavegador);
  vigiarSaida(false);
  if (est?.fase !== "pix" && est?.fase !== "aguardando") pararVigia(); // Pix na rua: continua vigiando (pagou com a camada fechada = abre o pago)
  if (raiz) raiz.hidden = true;
  soltar();
  focoAntes?.focus?.();
  // 22/11: fechou a camada depois de pagar → a faixa "Você já comprou ✓ · Ver como entrar no app" no topo da página
  if (opc?.posApp && est?.fase === "pago") { const o = opc, e = est; try { faixaPosCompra({ email: e.email || null, pi: e.pi, evento: o.evento }); } catch { /* noop */ } }
}

/** testes: zera o módulo entre páginas */
export function _zerar() { pararPixVelho(); inline = false; cartaoUsado = null; emailConfirmado = null; pararVigia(); raiz?.remove(); raiz = null; est = null; ultimoEmailInicial = null; ultimaCriacao = null; icNoHeap.clear(); aberta = false; opc = null; api = null; stripe = null; elementos = null; elementoCartao = null; montagem += 1; pixPronto = false; cartaoPronto = false; cargaFalhou = false; cartaoFalhou = false; carteiraMedida = false; emailMedido.comecou = ""; emailMedido.valido = ""; fechandoPelaTela = false; saiuEm = null; carregandoStripe = null; soltarTeto(); trocandoPix = false; window.removeEventListener("popstate", aoVoltarNavegador); vigiarSaida(false); soltar(); }
