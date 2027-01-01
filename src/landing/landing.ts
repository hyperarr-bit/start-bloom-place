/**
 * O COMPORTAMENTO DA LANDING NOVA (/organizar, 28/10 — desligada; ver o cabeçalho do /landing.html). Vanilla, sem
 * React: a página inteira já veio pintada no HTML; isto só liga os toques, a demo, a medição e o Pix.
 *
 *   topo      "Por onde você quer começar?" → marca a área, rola até a demo e abre a demo no módulo da área
 *   demo      iframe /organizar/demo?m=… (o app de verdade, mesma origem) — começa a baixar DEPOIS da 1ª pintura
 *             (load + ocioso; ou já no 1º toque numa área). Até a demo avisar "landing:pronta", a imagem leve do
 *             módulo ocupa a MESMA caixa (sem CLS). Pílulas e a grade dos 16 trocam o módulo por postMessage.
 *   oferta    braço "ano" (+ caixinha desmarcada "pra sempre") ou "sempre" (decidido no <head>); o Pix sai NA PÁGINA:
 *             "Gerando o seu Pix…" → QR + código JÁ COPIADO → "esta tela confirma sozinha" → pago → e-mail → conta →
 *             "Abrir meu CORE" + selos das lojas. Nenhum upsell.
 *   fixo      o botão do rodapé só aparece depois que a pessoa passou pela demo (e some com a oferta/fim na tela).
 *
 * PIX_REAL = false (protótipo): as ofertas LN_* ainda não existem nas funções no ar. Fora do domínio de produção o Pix
 * é SIMULADO (mesmas telas; "Já paguei" confirma; e-mail com "+existe" simula conta existente, código 12345678). No
 * domínio de produção com PIX_REAL false, o botão avisa que o pagamento desta página ainda não está ligado.
 *
 * Eventos (analytics_events, mesmo endpoint/chave anon do /missao; SÓ no domínio de produção; no dev ficam em
 * window.__eventosLanding). Todos levam landing_session_id, braco_titulo, braco_oferta, utm_*, ad ids, plataforma.
 *   landing_html {tela1_ms, ttfb_ms, forcados, divisao}   · landing_bloco {bloco}  (1x por bloco visto)
 *   landing_area {area, modulo}                           · landing_demo_aberta {modulo, via}
 *   (11/11) landing_topo_foto {} — tocou na tela de Finanças da 1ª tela (braço "anuncio" do AB_OFERTA_TOPO); todo evento da /oferta leva braco_topo_oferta
 *   (22/11) com o sorteio de preço (AB_PRECO_OFERTA on ou ?preco=), todo evento da /oferta leva braco_preco ("2790"|"4790"|"6790") + preco_forcado
 *   (09/12) landing_demo_parada {modulo, ms_desde_inicio} — a demo não ficou pronta em 8 s e o selo do celular virou "Tela real do app"
 *           (1× por página; só o layout de hoje, em toda visita). Quem paga pela Stripe no /organizar fica marcada "já comprou".
 *   (09/12, rodada 3) landing_demo_pronta ganha depois_de_parada: true quando a demo pinta DEPOIS do "Tela real do app" (sozinha ou pelo
 *           toque no celular parado, que tenta de novo); landing_cta {onde: "recarregar_pagamento"} = o pedaço do checkout do /organizar não
 *           carregou e ela tocou em "Toque pra recarregar" (o e-mail digitado volta no campo, a página volta no cartão).
 *   (09/12, rodada 4 — crítica r3; em toda visita) o relógio da demo parada só conta com o celular NA TELA: landing_demo_parada e
 *           landing_demo_pronta ganham ms_celular_na_tela (desde que o celular apareceu; null = nunca apareceu). Pix da Stripe guardado no
 *           aparelho: landing_stripe_volta {estado: pago|esperando|vencido|processando|erro, pi, min_desde_pix, mesma_aba, tem_email} (1× na
 *           chegada; depois_de_esperar: true quando muda com ela na página), landing_cta {onde: "ver_meu_pix"}, landing_ja_tem {via: "pix_volta"}.
 *           E-mail com domínio trocado no 1º toque em Pagar: landing_email_sugestao {etapa: "segurou"} → {aceitou: true|false}.
 *   landing_demo_pronta {modulo, ms_desde_html}           · landing_demo_modulo {modulo, via: pilula|grade|dentro|area}
 *   landing_demo_mexeu {modulo}                           · landing_demo_saida {destino}
 *   landing_oferta_vista {}                               · landing_caixinha {marcada}
 *   landing_cta {onde}                                    · landing_pix_gerado {oferta, valor, order_id, simulado}
 *   landing_pix_copiado {ok, via}                         · landing_pix_pago {oferta, valor, order_id}
 *   landing_email_pix {ok, via}                           · landing_email {via}   · landing_abrir_core {}
 *   landing_loja {loja, onde}                             · landing_erro {onde, msg}
 *   (29/10) landing_duvida_aberta {pergunta}              · landing_voltou {fase, ausente_s, com_pix}  (aba visível de novo, ≥5 s fora)
 *   (29/10) landing_ja_tem {via: marcador|servidor|email_pix} · landing_ja_tem_nao_fui_eu {}
 *   (29/10) todo evento leva landing_device_id (id aleatório estável do aparelho, cookie + localStorage — ./marcador.ts)
 *   (29/10) todo evento leva braco_checkout ("livre" | "email" — AB_CHECKOUT no <head>). No braço "email":
 *           landing_email_antes_visto {} (1x, junto da oferta) · landing_email_antes_ok {via: nova|mesma_conta|codigo}
 *           landing_email_antes_erro {motivo: vazio|invalido|sessao|outra_conta|falhou|tem_conta|codigo_errado|codigo_nao_enviado}
 *           landing_email_antes_sugestao {} (tocou no "Você quis dizer …?")
 *   (29/10) landing_lembrete_volta {toque: t12|t20h, order_id, restaurado: aba|link|nao} — chegou pelo e-mail de lembrete do Pix
 *   (30/10) todo evento leva braco_lp ("atual" | "v2" — AB_LP no <head>). landing_cta {onde:"topo"} = o botão da vitrine (v2);
 *           landing_demo_aberta {via: fundo|perto|botao|area|pilula|grade}; landing_erro {onde:"chunk_pagamento", tentativa}
 *   (30/10, crítica r1 do v3, só v2) landing_cta leva {fase}; landing_lojas_topo {} (toque em "App Store · Google Play · Computador"
 *           da 1ª tela → rola até "Sim, é um app de verdade"); landing_pix_venceu {order_id, via: relogio|recarga} (o relógio do QR
 *           chegou a zero / a pessoa voltou com o código já vencido — r3: 1× por pedido);
 *           landing_fita só com ≥ 60% por ≥ 500 ms (a rolagem suave do botão do topo não conta)
 * (30/10) NOS DOIS BRAÇOS, sem mudança visual: o pixel da Meta entra no 1º quadro + ocioso (≤ ~1,5 s; reserva 2,5 s) em vez de
 *   load + 800 ms (o PageView saía em 4–8 s num Android lento e a Meta contava "27% dos cliques não carregam"); o iframe da
 *   demo (4–5 MB) só começa DEPOIS do pixel (ou quando a demo entra ≥ 25% na tela, ou no 1º toque) — no braço v2, SÓ no toque
 *   ("Testar o app", pílula ou grade); o chunk do Pix tem 2ª chance + recarga (./carregar.ts).
 * BRAÇO v2 (30/10, html[data-lp="v2"]) = v3 "produto em uso" (SINTESE.md em novidades-guardadas/2026-10-30/lp-v3): 1ª tela com UM
 *   celular real (a Home do dia) + preço + botão "Quero organizar minha vida"; "Por dentro" com 3 painéis (os 16 no celular, Finanças
 *   com o card R$ 146, Rotina); a ordem dos blocos por CSS; o botão fixo aparece quando o botão do topo sai da tela; a tela do Pix
 *   com 3 passos + QR e código lado a lado + "Pagou? Volte aqui"; pós-compra com os selos das lojas primeiro, e-mail em caixa e o
 *   1º passo. O braço "atual" é a página de hoje, byte a byte (teste landing-v2.test.ts).
 * E-mail ANTES do Pix (29/10, braço "email"): o campo fica acima do botão (no HTML, escondido pelo CSS no braço "livre" —
 * a página do "livre" é IGUAL à de hoje). Ao tocar em pagar: e-mail → sessão anônima (updateUser) → Pix. E-mail que já
 * tem conta → código do e-mail → entra na conta → Pix nela (conta com vitalício → "Você já tem o CORE"). Na tela do QR,
 * no lugar do e-mail opcional: "Pagou e a página fechou? O acesso chega em <e-mail>".
 * "Já comprou" (29/10, ./marcador.ts): ao confirmar o pagamento grava um marcador (cookie de 400 dias no domínio + localStorage);
 * com ele a página abre com "Você já tem o CORE" + Abrir meu CORE + lojas no lugar da oferta. O servidor também recusa o
 * Pix (`ja_tem`) de quem já tem o CORE pra sempre. Quem nunca comprou vê a página IGUAL (nada muda no HTML nem no 1º render).
 * Pixel: PageView (no HTML) · ViewContent 1x na oferta · InitiateCheckout no Pix gerado · Purchase pelo pagamento.ts
 * (firePixPurchaseOnce, mesmo id da CAPI do servidor).
 * (31/10) "SEU 2027 ORGANIZADO" R$ 19,90 no pós-pago, NOS DOIS BRAÇOS (chave UPSELL_2027 no <head>, padrão "off" → html[data-u2027]
 *   só existe ligada; QA ?u2027=on|off, ?u2027=auto desfaz): quando a conta final fica pronta, o cartão mostra a oferta NO LUGAR de
 *   "Sua conta está pronta" (nunca no "Você já tem o CORE"); "Agora não"/Continuar → a conta pronta de sempre, com as lojas. O módulo
 *   (./upsell-2027.ts) só baixa com a chave ligada ou pelo link do e-mail de compra confirmada (?r=u2027, que reabre o MESMO Pix).
 *   Com a chave desligada e sem ?r=u2027, nada aqui roda (o braço atual fica igual). Sem pixel no upsell.
 * (06/11) A/B DA PÁGINA DA /oferta (AB_OFERTA_LP no <head> → html[data-lpo="atual"|"nova"]): todo evento da /oferta leva braco_lp_oferta +
 * lpo_forcado. "nova" = <template id="lpo-nova"> + ./oferta-nova.ts: blocos com os mesmos data-bloco, todo botão abre o checkout direto
 * (landing_cta {onde:"stripe", de:"topo"|"oferta"|"fim"|"fixo"}), sem demo. O checkout e o pós-compra são os mesmos.
 *
 * (02/11) A/B DA TELA DO PIX (AB_PIX no <head> → html[data-pix="atual"|"b"]; todo evento leva braco_pix). Braço "b" = "Recibo da
 *   marca" (htmlPixB; só a fase `qr`): marca + nº do pedido, preço, passo acima do botão, pílula de status, recibo (No banco aparece /
 *   Garantia / Acesso), QR dobrado, estado "voltou do banco" (landing_pix_volta_vista {order_id, via}; chips landing_pix_motivo
 *   {order_id, motivo} só com PIX_MOTIVO) e "Conferindo com o banco…" (2,5 min). O braço "atual" é a tela de hoje, byte a byte.
 *   MEDIÇÃO nos DOIS braços: landing_pix_saiu {s_na_tela, vez, order_id} (aba escondeu com QR sem pagar) · landing_voltou ganha
 *   {order_id, via: aba|recarga} (a volta por recarga era invisível) · landing_pix_ja_paguei {order_id, resultado: pago|nao} ·
 *   landing_pix_copiar_manual {order_id, ok} (o toque, separado do auto) · landing_pix_rolou {order_id} (1× por pedido, ≥ 40 px) ·
 *   landing_pix_abandono {s_total, saidas, order_id} (pagehide com QR sem pagar) · landing_pix_qr_aberto {order_id} (só b).
 */
import {

  EMAIL_OK, MODULO_DA_AREA, NOME_DO_MODULO, ROTULO_OFERTA, VALOR_OFERTA, URL_APP_STORE,
  bracoCheckoutDoHtml, bracoLpDoHtml, bracoLpOfertaDoHtml, bracoCkoDoHtml, bracoEmailOfertaDoHtml, bracoTopoOfertaDoHtml, bracoPixDoHtml, motivoPixDoHtml, NOME_NO_BANCO, CNPJ_NO_BANCO, checarEmailAntes, erroDoFinal, sugestaoDeEmail, voltaDoLembrete, upsell2027DoHtml, voltaDoEmailU2027, upsellPosDoHtml, ehPraSempreOferta,
  ESTADO_VAZIO, bracoOfertaDoHtml, bracoTituloDoHtml, ehArea, ehModuloLanding, estadoQueVolta, mmss, ofertaEscolhida, reais, urlPlay, venceEm,
  ehBracoPreco, type BracoPrecoOferta, estadoDoPixGuardado,
  type Area, type EstadoLanding, type MensagemDaDemo, type ModuloLanding, type OfertaLanding, type PixLanding, type PixU2027,
} from "./regras";
import { ligarOfertaNova, preaquecerStripe, sairDaOfertaNova } from "./oferta-nova";
import { lerEstadoU2027, lerU2027Guardado } from "./u2027-estado";
import { lerEstadoPresenteLp } from "./presente-estado";
import { esquecerCompra, esquecerPixStripe, esquecerPixVivo, fixarAparelho, gravarCookie, gravarPixStripe, gravarPixVivo, idDoAparelho, lerCompra, lerCookie, lerPixStripe, lerPixVivo, marcarCompra, temSessaoNoStorage, type MarcaCompra, type PixStripe } from "./marcador";
import { carregarComRetry, criarCarregadorCompartilhado } from "./carregar";
import { abrirIndique, capturarIndicador, faixaJaComprou, lerCompraIndique, type ApiIndique } from "./indique";
import { estiloIndique } from "@/lib/indique-estilo";
import { capturarAtribuicao, linkPlayAtribuido, linkAppleAtribuido, ondeLinkLoja } from "./atribuicao";
import { REF_OK, checkoutExtDoHtml, paginaDoHtml, pkStripeValida, reaisDeCentavos, urlCheckoutHotmart, urlHotmartValida } from "./hotmart";
import { ehPlano, reaisPlanos, textoParcela, vitalicioMenosQue3Meses, type Plano } from "./planos-regras";

// o Pix de verdade carrega sob demanda — declarado antes do observador dos blocos, que pode pré-aquecê-lo (com PIX_REAL).
// 30/10: com 2ª chance; o pré-aquecimento (recarregar=false) nunca recarrega a página — só o toque em pagar.
const pg = criarCarregadorCompartilhado(() => import("./pagamento"), {
  aoFalhar: (tentativa, erro) => evento("landing_erro", { onde: "chunk_pagamento", tentativa, msg: String(erro).slice(0, 120) }),
});

/** O Pix de verdade (asaas-pix com as ofertas LN_*). Só ligar DEPOIS do deploy das funções (RELATORIO). */
export const PIX_REAL = true; // 28/10 16h06: funções no ar com as ofertas LN_* (pix-reconcile v45, asaas-webhook v44, asaas-pix v46, pix-vincular v10)

const PRODUCAO = /(^|\.)coreaplicativo\.com\.br$/.test(location.hostname);
// fora do domínio de produção (dev, preview, testes) o Pix é SEMPRE simulado; no domínio, de verdade se PIX_REAL
const SIMULADO = !PRODUCAO;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const agora = () => Math.round(performance.now());
type Janela = Window & {
  __landingCliqueLoja?: (e: MouseEvent) => void;
  __landingSimularJaTem?: boolean;
  __landing?: { uma?: boolean; cko_forcado?: boolean; otp_forcado?: boolean; oem_forcado?: boolean; lpo_forcado?: boolean; lpo_link?: boolean; ab_lp_oferta?: string; lpo_stripe_cedo?: string; pagina?: string; checkout_ext?: string; hotmart_url?: string; hotmart_preco_centavos?: number; hotmart_parcelas?: string; hotmart_forcado?: boolean; vida_forcado?: boolean; stripe_pk?: string; stripe_preco_centavos?: number; stripe_parcelas?: string; stripe_parcelas_max?: number; stripe_pede_cpf?: boolean; braco_preco?: string; preco_forcado?: boolean; ab_preco_oferta?: string; org_stripe?: string; org_stripe_forcado?: boolean; preco_org?: string; preco_org_termometro?: boolean; preco_org_id?: string; braco_natal?: string; teste_34?: string; preco_org_forcado?: boolean; prazo?: string; ab_org_stripe?: string; up_oferta?: string; indique?: string; pos_app?: string; t?: string; oferta?: string; t_forcado?: boolean; oferta_forcada?: boolean; checkout_forcado?: boolean; lp_forcado?: boolean; pix_forcado?: boolean; divisao?: string | null; planos_forcado?: boolean; ab_planos?: string; planos_vitalicio_centavos?: number; planos_mensal_centavos?: number; planos_parcelas_max?: number; planos_pix_mensal?: boolean };
  __eventosLanding?: Record<string, unknown>[];
  /** 02/11 (dev/testes): voltou() = "voltei do banco" (≥ 5 s fora) sem trocar de aba; vencer() = o QR vence em 1,5 s */
  __landingSimular?: { pagar: () => void; pagarU2027?: () => void; voltou?: () => void; vencer?: () => void };
  /** 02/11 (dev/testes): o "Já paguei" simulado NÃO confirma (o caminho do Asaas atrasado / de quem não pagou) */
  __landingSimularPixNaoCaiu?: boolean;
  /** 31/10 (dev/testes): o Pix simulado do 2027 falha / sai pra outra conta / sem sessão (o link do e-mail noutro navegador) */
  __landingSimularU2027?: { falhar?: boolean; outraConta?: boolean; semSessao?: boolean; recusar?: boolean; tresDS?: boolean };
  /** 30/10: diagnóstico de tempo (medição de desempenho; nada vai pro banco por aqui) */
  __landingDiag?: { terceirosEm: number | null; demoEm: number | null; demoVia: string | null };
  fbq?: (...a: unknown[]) => void;
  gtag?: (...a: unknown[]) => void;
  TiktokAnalyticsObject?: string;
  requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number;
};
const w = window as Janela;
const listaDeEventos = (w.__eventosLanding = w.__eventosLanding || []); // a lista desta página (o teste cria outra a cada página)
const diag = { terceirosEm: null as number | null, demoEm: null as number | null, demoVia: null as string | null };
w.__landingDiag = diag;

/* ───────────────────────── a URL do anúncio fica no heap (o Instagram zera o storage, a URL não) ───────────────────────── */
const URL_DE_CHEGADA = location.href;
const BUSCA = new URLSearchParams(location.search);
/** 31/10 (dono testando no iPhone: "testei e não apareceu" — o celular lembrava a compra simulada de um teste antes e pulava
 *  pra conta pronta): só no simulado, ?zerar=1 apaga a compra, o Pix vivo e o resto desta página no aparelho e recarrega
 *  sem o parâmetro. Em produção não existe. */
if (SIMULADO && BUSCA.get("zerar") === "1") {
  try { esquecerCompra(); esquecerPixVivo(); } catch { /* noop */ }
  try { localStorage.clear(); sessionStorage.clear(); } catch { /* noop */ }
  try { for (const c of document.cookie.split(";")) { const n = c.split("=")[0].trim(); if (n) document.cookie = `${n}=; max-age=0; path=/`; } } catch { /* noop */ }
  BUSCA.delete("zerar");
  location.replace(`${location.pathname}${BUSCA.toString() ? `?${BUSCA}` : ""}${location.hash}`);
}
/** 31/10 (crítica r1 técnico MEDIA 4): só no simulado — ?simconta=ms atrasa a "conta pronta" (o finalizarConta de verdade
 *  leva 1–3 s), pra testar o caminho de produção do 2027 antecipado no navegador. Em produção não existe. */
const SIM_CONTA_MS = SIMULADO ? Math.min(20_000, Math.max(0, Number(BUSCA.get("simconta")) || 0)) : 0;
const brTitulo = bracoTituloDoHtml();
const brOferta = bracoOfertaDoHtml();
const brCheckout = bracoCheckoutDoHtml(); // 29/10: "livre" (o de hoje) | "email" (e-mail antes do Pix)
const brLp = bracoLpDoHtml(); // 30/10: "atual" (a página de hoje) | "v2" (vitrine)
const V2 = brLp === "v2";
const brPix = bracoPixDoHtml(); // 02/11: "atual" (a tela do Pix de hoje) | "b" ("Recibo da marca" — AB_PIX no <head>)
const PIXB = brPix === "b";
/* 04/11: /vida (a v3 num link próprio — ./hotmart.ts). PAGINA só existe na /vida; HOTMART = o botão vai pro checkout Hotmart
 * (chave CHECKOUT_HOTMART "on" e URL de verdade). No /organizar os dois ficam null/false e nada abaixo muda. */
const PAGINA = paginaDoHtml();
const EXT = PAGINA ? checkoutExtDoHtml() : null;
const HM_URL = String(w.__landing?.hotmart_url ?? "");
const HOTMART = PAGINA === "vida" && EXT === "hotmart" && urlHotmartValida(HM_URL);
const HM_PRECO = Number(w.__landing?.hotmart_preco_centavos) > 0 ? Number(w.__landing?.hotmart_preco_centavos) : 9790;
const HM_PARCELAS = typeof w.__landing?.hotmart_parcelas === "string" ? w.__landing.hotmart_parcelas : "";
/* 04/11: /oferta (Stripe, ./stripe-checkout.ts): a página atual a R$ 67,90 com o checkout em tela cheia. STRIPE só com a chave e a
 * pk de verdade (o <head> já mandou pro /organizar se não). EXTERNO = checkout de fora (Hotmart ou Stripe): some o Pix da página. */
const ST_PK = String(w.__landing?.stripe_pk ?? "");
const STRIPE = PAGINA === "oferta" && EXT === "stripe" && pkStripeValida(ST_PK);
/** 22/11 (ORGANIZAR_STRIPE no <head> → __landing.org_stripe "on"): a página do /organizar IDÊNTICA à de hoje (o e-mail no cartão do preço,
 *  a âncora, tudo), só o PAGAMENTO muda: o "Pagar R$ 27,90 no Pix" do cartão, com o e-mail válido, abre o MESMO checkout Stripe em tela
 *  cheia da /oferta já com o e-mail (Pix marcado ou cartão), a R$ 27,90 fixo (pedido com pagina "organizar"; o servidor só aceita 2790
 *  nela). Os eventos saem com pagina "organizar"; o pós-compra é o MESMO da /oferta (abrirCheckout). Só no braço "atual" do AB_LP e na
 *  oferta "sempre". Chave off: __landing.org_stripe não existe e nada disto roda. */
const ORG_STRIPE = PAGINA === null && w.__landing?.org_stripe === "on" && pkStripeValida(String(w.__landing?.stripe_pk ?? ""))
  && document.documentElement.getAttribute("data-lp") === "atual" && document.documentElement.getAttribute("data-oferta") === "sempre";
const ORG_STRIPE_FORCADO = !!w.__landing?.org_stripe_forcado;
/** 23/11 (dono: "troca o /tudo e o /organizar para 19,90"): o /organizar pagando pela Stripe vende a R$ 19,90 (o servidor cobra 1990 na
 *  página "organizar"). Só com ORG_STRIPE: o /simples, o /tiktok e o caminho do Asaas seguem 27,90 (o HTML é o mesmo, por isso a troca
 *  do texto é aqui, no navegador, e só nesta página). */
/** 14/12 (dono: campanha de Natal, "promoção limitada estilo Black", R$ 27,90 vitalício; o <head> do landing.html põe html[data-natal="on"]
 *  só com ?natal=1 — ou a aba que já chegou com ele —, só no /organizar e só até NATAL_ATE). Com o Natal, o /organizar pela Stripe vende a
 *  R$ 27,90 de verdade: o pedido vai pra linha "p2027" do servidor (stripe-lp27-criar cobra 2790; o webhook libera 2790 nela; a /2027 já
 *  vendeu por ela), com a ref "natal-<uuid>" (a marca da venda de Natal no stripe_order_created e no stripe_venda) e o pedido da aba e do
 *  aparelho guardados À PARTE do de 19,90 (prefixo "natal"; o Pix guardado leva a página) — um Pix de 19,90 nunca reabre no Natal, nem o
 *  contrário. O HTML já diz 27,90: a troca do texto pra 19,90 abaixo não roda. Os eventos landing_* saem com pagina "natal" (o funil
 *  "organizar" do /vendas não mistura). Sem o Natal: NADA muda (o mesmo 1990, "organizar", a mesma ref, as mesmas chaves). */
const NATAL = ORG_STRIPE && document.documentElement.getAttribute("data-natal") === "on";
/** 22/12 (dono: "Fechou"; o <script> PRECO_27 do landing.html põe html[data-p27="on"] a partir de 26/12, menos nos 2 de cada 10 aparelhos do
 *  termômetro, que seguem a 19,90 até 04/01): o /organizar a R$ 27,90 pelo MESMO caminho do Natal (linha "p2027" do servidor, sem deploy), com
 *  a página de sempre. A venda se separa pela ref ("vintesete-<uuid>"; no Ano Novo, "anonovo-<uuid>"). ANO_NOVO = ?ano-novo=1, a faixa do anúncio.
 *  Nos eventos, a pagina segue "organizar" nos dois preços (é a mesma página) e o preço vai em preco_org; no Ano Novo, pagina "anonovo". */
const P27 = ORG_STRIPE && !NATAL && document.documentElement.getAttribute("data-p27") === "on";
/** 26/12 (PRAZO no <head>): passou o último dia da oferta de 27,90 → html[data-p34="on"], R$ 34,90 pra todo mundo, na linha "org34" do servidor,
 *  com a ref "trintaquatro-<uuid>". A página é a de sempre, só o preço muda (o HTML diz 27,90: a troca do texto é a de baixo). */
const P34 = ORG_STRIPE && !NATAL && !P27 && document.documentElement.getAttribute("data-p34") === "on";
const ANO_NOVO = P27 && document.documentElement.getAttribute("data-ano-novo") === "on";
/** 28/12 (NATAL_DATA_DE_10 do <head>): o link de Natal com duas faixas. "natal" = a de Natal; "data" = a de Ano Novo com o último dia (aí a visita
 *  é a do link de Ano Novo em tudo: pagina "anonovo", ref "anonovo-<uuid>"). Vai em todo evento, pra comparar as duas; "" = fora do sorteio. */
const BRACO_NATAL = ORG_STRIPE && /^(natal|data)$/.test(String(w.__landing?.braco_natal ?? "")) ? String(w.__landing?.braco_natal) : "";
/** 29/12 (TESTE_34 do <head>): metade de quem chega por anúncio sem preço já vê a página de R$ 34,90. "34" ou "27" vai em todo evento, pra comparar
 *  os dois preços com as mesmas pessoas chegando; "" = fora do teste. */
const TESTE_34 = ORG_STRIPE && /^(34|27)$/.test(String(w.__landing?.teste_34 ?? "")) ? String(w.__landing?.teste_34) : "";
/** o /organizar que cobra R$ 27,90 (o Natal, o preço novo e o Ano Novo) */
const A_27 = NATAL || P27;
const PRECO_ORG_CENTAVOS = P34 ? 3490 : A_27 ? 2790 : 1990;
/** a linha da tabela de ofertas do servidor (supabase/functions/_shared/stripe-ofertas.ts) que cobra este pedido */
type PaginaOrg = "organizar" | "p2027" | "org34";
const PAGINA_ORG: PaginaOrg = P34 ? "org34" : A_27 ? "p2027" : "organizar";
/** o prefixo das chaves do pedido NA ABA (sessionStorage <prefixo>-stripe-ref / -pi) */
const PREFIXO_ORG = NATAL ? "natal" : ANO_NOVO ? "anonovo" : P27 ? "vintesete" : P34 ? "trintaquatro" : "organizar";
/** 22/12: o preço do /organizar nos eventos (só existe do dia da troca em diante; antes dele nenhum campo novo): o que a visita viu, se ela está
 *  na conta do termômetro (o sorteio por aparelho valeu) e se foi a prévia forçada do dono (?preco27=) */
const PRECO_ORG_EVENTO = ORG_STRIPE && !NATAL && ["1990", "2790", "3490"].includes(String(w.__landing?.preco_org))
  ? { preco_org: PRECO_ORG_CENTAVOS, preco_org_termometro: w.__landing?.preco_org_termometro === true, preco_org_forcado: w.__landing?.preco_org_forcado === true, ...(w.__landing?.prazo ? { prazo: String(w.__landing.prazo) } : {}) } : {};
if (document.documentElement.getAttribute("data-natal") === "on") {
  // a data do fim da promoção (NATAL_ATE do <head>) nas 3 linhas de Natal; o HTML já vem com a de hoje (25/12) se isto falhar
  try { const ate = String((window as unknown as { __natalAte?: unknown }).__natalAte ?? ""); if (/^\d{2}\/\d{2}$/.test(ate)) document.querySelectorAll("[data-natal-ate]").forEach((el) => { el.textContent = ate; }); } catch { /* noop */ }
}
if (ORG_STRIPE && !A_27) {
  VALOR_OFERTA.LN_sempre279 = PRECO_ORG_CENTAVOS / 100;
  const precoNoTexto = P34 ? "34,90" : "19,90";
  try {
    const andar = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = andar.nextNode(); n; n = andar.nextNode()) if (n.nodeValue && n.nodeValue.includes("27,90")) n.nodeValue = n.nodeValue.replace(/27,90/g, precoNoTexto);
    const desc = document.querySelector('meta[name="description"]');
    if (desc) desc.setAttribute("content", String(desc.getAttribute("content") ?? "").replace(/27,90/g, precoNoTexto));
  } catch { /* noop */ }
}
const ST_PRECO = Number(w.__landing?.stripe_preco_centavos) > 0 ? Number(w.__landing?.stripe_preco_centavos) : 6790;
const ST_PARCELAS = typeof w.__landing?.stripe_parcelas === "string" ? w.__landing.stripe_parcelas : "";
/* 18/11: /escolha (PLANOS_PAGINA no <head>): a página da /oferta com os 2 planos e o checkout próprio (./planos-checkout.ts). Só com a
 * chave e a pk de verdade (o <head> já mandou pra /oferta se não). Na /oferta, no /organizar e na /vida, PLANOS = false e nada muda. */
const PLANOS = PAGINA === "planos" && EXT === "stripe" && pkStripeValida(ST_PK);
const PL_VIT = Number(w.__landing?.planos_vitalicio_centavos) > 0 ? Number(w.__landing?.planos_vitalicio_centavos) : 9790;
const PL_MENSAL = Number(w.__landing?.planos_mensal_centavos) > 0 ? Number(w.__landing?.planos_mensal_centavos) : 3490;
const EXTERNO = HOTMART || STRIPE || PLANOS;
const PRECO_EXT = STRIPE ? ST_PRECO : PLANOS ? PL_VIT : HM_PRECO;
const PARCELAS_EXT = STRIPE ? ST_PARCELAS : PLANOS ? "" : HM_PARCELAS;
/** 04/11: o braço da /vida (AB_VIDA no <head>): "v3" (a LP v3) | "atual" (a página do /organizar com a Hotmart). Só na /vida. */
const BRACO_VIDA = PAGINA === "vida" ? (document.documentElement.getAttribute("data-vida") === "atual" ? "atual" : "v3") : null;
/** o botão da Hotmart do braço na tela (v2: "Quero organizar minha vida"; atual: "Quero organizar tudo") */
const ID_BOTAO_HM = V2 ? "lp-hotmart" : "lp-hotmart-atual";
const ROTULO_BOTAO_HM = V2 ? "Quero organizar minha vida" : "Quero organizar tudo";
/** 06/11: o braço da PÁGINA da /oferta (AB_OFERTA_LP no <head>). LPO_ATIVO = o teste está valendo (chave on ou ?lpo=): só aí o braço vai
 *  pra metadata do PI e pro Purchase do navegador. Com a chave off, a /oferta só ganha os 2 campos nos eventos landing_*. */
const BRACO_LP_OFERTA = PAGINA === "oferta" ? bracoLpOfertaDoHtml() : null;
const LPO_NOVA = STRIPE && BRACO_LP_OFERTA === "nova";
/** 11/11: /simples = a LP de uma tela (html[data-uma], posto no <head>). Por baixo é o /organizar no braço "atual" com a camada do
 *  checkout sempre valendo; aqui só muda: nada de demo de fundo, e o cartão do Pix só aparece do QR em diante (ver espelharUma). */
const UMA = w.__landing?.uma === true;
const LPO_FORCADO = !!w.__landing?.lpo_forcado;
/** 07/11: o /vitalicio é a página nova num link próprio (sempre "nova"): conta como teste ativo pra o braço ir pro PI e pro Purchase. */
const LPO_LINK = !!w.__landing?.lpo_link;
const LPO_ATIVO = STRIPE && (w.__landing?.ab_lp_oferta === "on" || LPO_FORCADO || LPO_LINK);
/** 11/11: o braço do E-MAIL da /oferta (AB_OFERTA_EMAIL no <head> → html[data-oem]): "pagina" = o campo de e-mail no cartão da oferta, acima
 *  do botão (o checkout abre já com ele); "atual" = o e-mail pedido dentro do checkout. Só na página de hoje (a "nova" não tem o cartão). */
const BRACO_EMAIL_OFERTA = STRIPE && !LPO_NOVA && document.documentElement.hasAttribute("data-oem") ? bracoEmailOfertaDoHtml() : null;
const OEM_PAGINA = BRACO_EMAIL_OFERTA === "pagina";
const OEM_FORCADO = !!w.__landing?.oem_forcado;
/** 11/11: o braço do TOPO da /oferta (AB_OFERTA_TOPO no <head> → html[data-otp]): "anuncio" = a tela de Finanças do anúncio na 1ª tela, logo
 *  abaixo do título (a pergunta desce); "atual" = a 1ª tela de hoje. Só na página de hoje. Sem o atributo (o <head> antigo em cache): nada. */
const BRACO_TOPO_OFERTA = STRIPE && !LPO_NOVA && document.documentElement.hasAttribute("data-otp") ? bracoTopoOfertaDoHtml() : null;
const OTP_FORCADO = !!w.__landing?.otp_forcado;
/** 22/11: o braço de PREÇO da /oferta (AB_PRECO_OFERTA no <head> → __landing.braco_preco "2790" | "4790" | "6790"). O <head> já pôs o mesmo
 *  valor em stripe_preco_centavos (ST_PRECO), então TODO texto de preço da página e do checkout sai dele. Vai em todo evento (braco_preco +
 *  preco_forcado) e no pedido do stripe-criar (o servidor só aceita os 3). Só na página de hoje. Sem o campo (chave off): null e NADA muda. */
const BRACO_PRECO = STRIPE && !LPO_NOVA && !LPO_LINK && ehBracoPreco(w.__landing?.braco_preco) && Number(w.__landing?.braco_preco) === ST_PRECO ? (w.__landing!.braco_preco as BracoPrecoOferta) : null;
const PRECO_FORCADO = !!w.__landing?.preco_forcado;
/** 22/11: braço mais barato que o de sempre (27,90 / 47,90): o presente de 24,90 e as caras do indique que citam 67,90 não valem nele */
const PRECO_MENOR = BRACO_PRECO !== null && BRACO_PRECO !== "6790";
/** 08/11: o braço do CHECKOUT do /organizar (CHECKOUT_ORG_V2 no <head> → html[data-cko]): "atual" (o Pix de hoje no cartão, idêntico) | "v2" (a camada
 *  ./checkout-organizar.ts, o MESMO Pix). Só no /organizar (PAGINA null): vai em todo evento (braco_cko + cko_forcado) e na atribuição da conta
 *  (finalizarConta). NÃO vai no Purchase nem na CAPI: o caminho de hoje não leva braço nenhum até lá (o Purchase sai do firePixPurchaseOnce,
 *  compartilhado com o /hoje e o app; a CAPI sai do servidor) — a venda se liga ao braço pelo order_id do landing_pix_gerado. */
const BRACO_CKO = PAGINA ? null : bracoCkoDoHtml();
const CKO_FORCADO = !!w.__landing?.cko_forcado;
/* ───────── 08/11: o CHECKOUT NOVO do /organizar (./checkout-organizar.ts — SÓ TELA; o dinheiro inteiro continua neste arquivo) ─────────
 * Com html[data-cko="v2"] (e a oferta "sempre"): os botões que rolavam até o cartão (topo do v2, fixo, fim, "Quero organizar minha vida" da
 * demo em tela cheia) e o "Pagar R$ 27,90 no Pix" do cartão abrem uma camada com a cara do checkout v2. O botão "Gerar Pix" dela chama o
 * MESMO gerar() (o e-mail antes do Pix, o código de 8 números, o gerarPix/asaas-pix LN_*, a cópia no toque, os mesmos eventos e pixel). A
 * camada mostra o formulário, o código e o "Gerando…"; quando o QR fica pronto (ou "já tem", ou pago) ela FECHA e a página já está no cartão,
 * com a tela de hoje (QR dos 2 braços do AB_PIX, confirmação, Purchase, conta, presente/2027) — o mesmo código, não uma cópia.
 * Com a chave off (data-cko="atual"), nada disto roda: ckoMod fica null e todo caminho abaixo é o de hoje. */
type ModCko = typeof import("./checkout-organizar");
let ckoMod: ModCko | null = null;
let carregandoCko: Promise<ModCko> | null = null;
let ckoFalhou = false;
let ckoVezes = 0;
const CKO_V2 = BRACO_CKO === "v2" && brOferta === "sempre"; // o banner diz "vitalício": a oferta "ano" (só por ?oferta=ano) fica no cartão
const ckoAberto = (): boolean => !!ckoMod && ckoMod.estaAberto();
const PIX_MOTIVO = motivoPixDoHtml(); // 02/11: chips "O que te travou?" no estado "voltou" do b (PIX_MOTIVO, padrão off)
const U2027 = upsell2027DoHtml(); // 31/10: o "Seu 2027" no pós-pago (chave UPSELL_2027 / ?u2027=on)
const VOLTA_U2027 = voltaDoEmailU2027(BUSCA); // 31/10: chegou pelo bloco do 2027 no e-mail de compra confirmada
type ModU2027 = typeof import("./upsell-2027");
let modU2027: ModU2027 | null = null;
let carregandoU2027: Promise<ModU2027> | null = null;
let u27Falhou = false;
let u27: import("./upsell-2027").Upsell2027 | null = null;
let u27Compra: string | null = null;
/** veio pelo link do e-mail (?r=u2027): o 2027 toma o cartão mesmo fora da "conta" (até Continuar) */
let u27Volta = false;
/** o cartão está mostrando o 2027 agora */
let u27Tela = false;
/** crítica r2 (dinheiro 1): o 2027 guardado no cookie (QR vivo / "Pronto") quando o estado do vitalício sumiu desta aba */
let u27Retomada: import("./regras").EstadoU2027 | null = null;
/**
 * 01/11: QUAL oferta o pós-pago mostra — chave UPSELL_POS no <head> (html[data-upsell-pos]): "2027" (padrão: tudo acima, igual)
 * | "presente" ("Leve alguém junto" R$ 14,90, ./upsell-presente.ts, no MESMO lugar e na mesma página própria). Uma oferta só:
 * com "presente" o módulo do 2027 nem baixa (salvo o link do e-mail de compra ?r=u2027 e a retomada de um QR do 2027 já aberto,
 * que são do 2027 por natureza). O instância fica em `u27` (a mesma interface), pra o resto da landing não mudar.
 */
const POS_PRESENTE = U2027 && upsellPosDoHtml() === "presente";
type ModPresente = typeof import("./upsell-presente");
let modPresente: ModPresente | null = null;
let carregandoPresente: Promise<ModPresente> | null = null;

/* ───────────────────────── sessão + eventos ───────────────────────── */
const novoId = () => { try { return crypto.randomUUID(); } catch { return `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`; } };
const ss = (k: string, v?: string): string | null => {
  try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch { /* noop */ }
  return v ?? null;
};
const sessao = ss("landing-sessao-v1") || ss("landing-sessao-v1", novoId())!;
const coreSid = ss("core_session_id") || ss("core_session_id", novoId())!;
// 22/12 (revisor, BAIXA): no termômetro vale o id que o <head> sorteou, mesmo se o guardado sumiu entre os dois (3G lento + Instagram)
if (typeof w.__landing?.preco_org_id === "string") fixarAparelho(w.__landing.preco_org_id);
const aparelho = idDoAparelho(); // 29/10: estável entre visitas (o landing_session_id morre com a aba)
const URL_EV = "https://itoylenzvahbscgjgtqf.supabase.co/rest/v1/analytics_events";
const KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Iml0b3lsZW56dmFoYnNjZ2pndHFmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQzMTc4NzUsImV4cCI6MjA4OTg5Mzg3NX0.G3bJEdD5B5lmc1cic6UYGeu2xv4XrbmZ9MA_afoYnLg";
const ua = navigator.userAgent || "";
const plataforma = /iPhone|iPad|iPod/i.test(ua) ? "ios" : /Android/i.test(ua) ? "android" : "web";
const inApp = /FBAN|FBAV|FB_IAB|FBIOS|Instagram/i.test(ua);
const pixForcado = !!w.__landing?.pix_forcado; // 02/11 r1: ?pix=b do dono/QA fica no aparelho — todo evento diz, não só o landing_html (a análise exclui)
const medicaoForçada = SIMULADO || ["lp_forcado", "pix_forcado", "oferta_forcada", "checkout_forcado", "t_forcado", "lpo_forcado", "oem_forcado", "otp_forcado", "planos_forcado", "preco_forcado", "org_stripe_forcado", "preco_org_forcado"].some(k => (w.__landing as Record<string, unknown> | undefined)?.[k] === true);
const storageAtrib = (() => { try { return localStorage; } catch { return null; } })();
const atrib = capturarAtribuicao(location.search, storageAtrib, Date.now(), medicaoForçada);
const contextoAtribuicao = () => ({ landing_session_id: sessao, landing_device_id: aparelho, braco_lp: brLp, braco_pix: brPix, forçado: medicaoForçada, atrib });

export function evento(nome: string, dados: Record<string, unknown> = {}): void {
  // O listener delegado registra uma vez também os links criados pelo checkout/upsells.
  if (nome === "landing_loja" && !dados.link_click_id) return;
  const corpo = { landing_medicao_v: 2, medicao_forcada: medicaoForçada, ...dados, ...(PAGINA ? { pagina: PAGINA, braco_checkout_ext: EXT, braco_vida: BRACO_VIDA } : {}), ...(BRACO_LP_OFERTA ? { braco_lp_oferta: BRACO_LP_OFERTA, lpo_forcado: LPO_FORCADO } : {}), ...(BRACO_EMAIL_OFERTA ? { braco_email_oferta: BRACO_EMAIL_OFERTA, oem_forcado: OEM_FORCADO } : {}), ...(BRACO_TOPO_OFERTA ? { braco_topo_oferta: BRACO_TOPO_OFERTA, otp_forcado: OTP_FORCADO } : {}), ...(BRACO_PRECO ? { braco_preco: BRACO_PRECO, preco_forcado: PRECO_FORCADO } : {}), ...(ORG_STRIPE ? { pagina: NATAL ? "natal" : ANO_NOVO ? "anonovo" : "organizar", braco_checkout_ext: "stripe", org_stripe_forcado: ORG_STRIPE_FORCADO, ...PRECO_ORG_EVENTO, ...(BRACO_NATAL ? { braco_natal: BRACO_NATAL } : {}), ...(TESTE_34 ? { teste_34: TESTE_34 } : {}) } : {}), ...(BRACO_CKO ? { braco_cko: BRACO_CKO, cko_forcado: CKO_FORCADO } : {}), landing_session_id: sessao, landing_device_id: aparelho, braco_titulo: brTitulo, braco_oferta: brOferta, braco_checkout: brCheckout, braco_lp: brLp, braco_pix: brPix, pix_forcado: pixForcado, plataforma, in_app: inApp, t_ms: agora(), ...atrib };
  listaDeEventos.push({ nome, ...corpo });
  if (!PRODUCAO) return;
  try {
    fetch(URL_EV, {
      method: "POST", keepalive: true,
      headers: { "Content-Type": "application/json", apikey: KEY, Authorization: `Bearer ${KEY}`, Prefer: "return=minimal" },
      body: JSON.stringify({ user_id: null, session_id: coreSid, event_name: nome, event_data: { ...corpo, path: location.pathname } }),
    }).catch(() => {});
  } catch { /* nunca derruba a página */ }
}
/* 23/11 (dono: "bota no /oferta"): pixel do TikTok SÓ na /oferta. A fila ttq nasce aqui (nenhum evento se perde); o events.js
 * entra no carregador adiado, junto do fbevents. Os mesmos eventos da Meta: ViewContent, InitiateCheckout e Purchase (no TikTok
 * "CompletePayment"), com o mesmo event_id (o Purchase leva o id do PI, pronto pra deduplicar com a API de eventos depois). */
export const TIKTOK_PIXEL_OFERTA = "DC2B4FBC77UDGJAO06IG";
const TT = PRODUCAO && PAGINA === "oferta" && /^[A-Z0-9]{12,30}$/.test(TIKTOK_PIXEL_OFERTA) && !document.documentElement.hasAttribute("data-desligada");
if (TT) {
  try {
    // o snippet oficial do TikTok, reescrito sem o append imediato do script (o load só roda no carregador adiado)
    const t = "ttq"; w.TiktokAnalyticsObject = t;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const q: any = (w.ttq = w.ttq || ([] as unknown as NonNullable<Window["ttq"]>));
    const metodos = ["page", "track", "identify", "instances", "debug", "on", "off", "once", "ready", "alias", "group", "enableCookie", "disableCookie", "holdConsent", "revokeConsent", "grantConsent"];
    for (const m of metodos) q[m] = (...a: unknown[]) => { q.push([m, ...a]); };
    q.load = (e: string) => {
      const u = "https://analytics.tiktok.com/i18n/pixel/events.js";
      q._i = q._i || {}; q._i[e] = []; q._i[e]._u = u; q._t = q._t || {}; q._t[e] = +new Date(); q._o = q._o || {}; q._o[e] = {};
      carregarScript(`${u}?sdkid=${e}&lib=${t}`);
    };
  } catch { /* nunca derruba a página */ }
}
const TT_EVENTO: Record<string, string> = { ViewContent: "ViewContent", InitiateCheckout: "InitiateCheckout", Purchase: "CompletePayment" };
/** Google Ads: avisa a compra 1 vez por pedido (o Google descarta a repetida pelo transaction_id). Vazio = desligado. */
const GOOGLE_COMPRA = "AW-18254888989/OVMICMWGydgdEJ2AzoBE";
const pixel = (ev: string, params: Record<string, unknown> = {}, eventID?: string) => {
  try { if (typeof w.fbq === "function") { if (eventID) w.fbq("track", ev, params, { eventID }); else w.fbq("track", ev, params); } } catch { /* noop */ }
  try {
    if (TT && TT_EVENTO[ev] && w.ttq) {
      const p = { value: params.value, currency: params.currency ?? "BRL", content_type: "product", content_id: "core_vitalicio", content_name: params.content_name };
      if (eventID) w.ttq.track(TT_EVENTO[ev], p, { event_id: eventID }); else w.ttq.track(TT_EVENTO[ev], p);
    }
  } catch { /* noop */ }
  try {
    if (GOOGLE_COMPRA && ev === "Purchase" && eventID && typeof w.gtag === "function") {
      w.gtag("event", "conversion", { send_to: GOOGLE_COMPRA, value: params.value, currency: "BRL", transaction_id: eventID });
    }
  } catch { /* noop */ }
};

/* 1ª tela: o HTML já pintou; o 1º frame depois deste script confirma */
requestAnimationFrame(() => {
  let ttfb: number | null = null;
  try { const n = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined; if (n) ttfb = Math.round(n.responseStart); } catch { /* noop */ }
  const m = w.__landing ?? {};
  evento("landing_html", { tela1_ms: agora(), ttfb_ms: ttfb, t_forcado: !!m.t_forcado, oferta_forcada: !!m.oferta_forcada, checkout_forcado: !!m.checkout_forcado, lp_forcado: !!m.lp_forcado, pix_forcado: !!m.pix_forcado, divisao: m.divisao ?? null, ...(PAGINA ? { hotmart_forcado: !!m.hotmart_forcado, vida_forcado: !!m.vida_forcado } : {}) });
});

/*
 * scripts de terceiros (pixel e Google): 30/10 — no 1º QUADRO + ocioso (teto ~1,5 s), com reserva aos 2,5 s. Antes era
 * load + 800 ms (reserva 6 s) e disputava a rede com a demo: num Android lento o PageView saía em 4–8 s e a Meta via
 * "27% dos cliques sem página" (lp-web/funil §2b). A 1ª tela já pintou antes deste módulo rodar; ~100 KB de JS do pixel
 * não a atrasam. Igual nos DOIS braços.
 */
const ocioso = (f: () => void, timeout: number) => { if (w.requestIdleCallback) w.requestIdleCallback(f, { timeout }); else window.setTimeout(f, 200); };
const carregarScript = (src: string, aoCarregar?: () => void) => {
  const s = document.createElement("script"); s.async = true; s.src = src;
  if (aoCarregar) { s.onload = aoCarregar; s.onerror = aoCarregar; }
  document.head.appendChild(s);
};
let terceiros = false;
/** quem quer começar DEPOIS do pixel (a demo do braço atual): corre quando o fbevents chegou, ou 2,5 s depois do pedido */
let pixelPronto = false;
const esperandoPixel: Array<() => void> = [];
const avisarPixel = () => { if (pixelPronto) return; pixelPronto = true; esperandoPixel.splice(0).forEach((f) => { try { f(); } catch { /* noop */ } }); };
const depoisDoPixel = (f: () => void) => { if (pixelPronto) f(); else esperandoPixel.push(f); };
const carregarTerceiros = () => {
  if (terceiros) return;
  terceiros = true;
  diag.terceirosEm = agora();
  if (!PRODUCAO) { avisarPixel(); return; }
  carregarScript("https://connect.facebook.net/en_US/fbevents.js", avisarPixel);
  if (TT && w.ttq) { try { (w.ttq as unknown as { load: (id: string) => void }).load(TIKTOK_PIXEL_OFERTA); w.ttq.page?.(); } catch { /* noop */ } }
  carregarScript("https://www.googletagmanager.com/gtag/js?id=AW-18254888989");
  window.setTimeout(avisarPixel, 2500);
};
requestAnimationFrame(() => ocioso(carregarTerceiros, 1500));
window.setTimeout(carregarTerceiros, 2500);

/* ───────────────────────── rolar ───────────────────────── */
/** suave = false: no arranque com Pix vivo/pago (crítica r1 pix 4: a pessoa via a 1ª tela e a página descendo por ~1 s) */
const rolarAte = (el: Element | null, bloco: ScrollLogicalPosition = "start", suave = true) => {
  if (!el) return;
  try { el.scrollIntoView({ behavior: suave ? "smooth" : "auto", block: bloco }); } catch { try { el.scrollIntoView(); } catch { /* sem rolagem (teste) */ } }
};

/* ───────────────────────── 2. a demo ───────────────────────── */
const celular = $("lp-celular");
const frame = $<HTMLIFrameElement>("lp-demo-frame");
const img = $<HTMLImageElement>("lp-demo-img");
const kicker = $("lp-demo-kicker");
/** 09/12 (crítica r1 meio-prova M1, SINTESE-LP §4.2): o print de reserva é um RECORTE @3x DA PRÓPRIA DEMO de hoje, com as sementes da landing
 *  (o "Quanto posso gastar hoje · R$ 146 por dia" do app), 1.156 px de largura (nítido até no iPhone de 430). Antes: prints de outubro, 720 px
 *  ampliados 1,4× e sem o "Quanto posso gastar hoje". Refazer: novidades-guardadas/2026-12-06/conversao/build-scripts-lp/poster-demo.mjs. */
const IMAGENS: Partial<Record<ModuloLanding, string>> = { financas: "/landing/demo-financas-3x.webp", rotina: "/landing/demo-rotina-3x.webp", treino: "/landing/demo-treino-3x.webp" };
/** 09/12 rodada 4 (crítica r3 técnico 1): os mesmos prints em AVIF (o <source> do <picture>; metade do peso do WebP e mais fiéis ao original).
 *  O <picture> escolhe o AVIF quando o navegador sabe ler; o WebP de cima é a reserva (iOS < 16) — os 2 trocam juntos. */
const IMAGENS_AVIF: Partial<Record<ModuloLanding, string>> = { financas: "/landing/demo-financas-3x.avif", rotina: "/landing/demo-rotina-3x.avif", treino: "/landing/demo-treino-3x.avif" };
const fonteAvif = document.getElementById("lp-demo-avif") as HTMLSourceElement | null;
/** 01/01: quem chega por /organizar?busca=planner procurou planner: a demonstração já abre em Rotina (o HTML dessa cópia já vem com o print de Rotina). */
const MODULO_INICIAL: ModuloLanding = document.documentElement.dataset.busca === "planner" && !V2 ? "rotina" : "financas";
let moduloAtual: ModuloLanding = MODULO_INICIAL;
let demoIniciada = false;
let demoPronta = false;
const tInicioDemo = { t: 0 };
/** 09/12 (crítica r1 meio-prova B6): o módulo do print que está no celular. Antes de a demo pintar, o título e a pílula marcada são os DELE
 *  (antes: tocar em "Pet" na grade trocava o título pra "Seu CORE · Pet" com o print de Finanças na tela). Só o braço de hoje (o v2 não usa). */
let moduloDoPrint: ModuloLanding = MODULO_INICIAL;
/** 09/12 (crítica r1 meio-prova M1): a demo que não fica pronta em 8 s deixa de girar "Abrindo o app…" pra sempre: o selo vira "Tela real do
 *  app", parado (o print É uma tela real do app; nada de prometer "toque, mexa"). Se ela pintar depois, entra por cima como sempre. Um toque
 *  numa área/pílula/grade volta a "Abrindo…" por mais 8 s (a demo está trocando de módulo).
 *  09/12 rodada 4 (crítica r3 meio-prova MÉDIA 1): os 8 s só contam com o CELULAR NA TELA (≥ 50% dele) e zeram quando ele sai — antes
 *  contavam do download. No iPhone (WebKit) o iframe fora da tela não roda o próximo quadro: a demo baixa e monta, mas só avisa "pronta"
 *  quando o celular aparece (o DemoDaLanding espera 2 quadros). Quem lia a 1ª tela por mais de 8 s caía no "Tela real do app" com a demo
 *  boa, e o landing_demo_parada diria que o iPhone trava ~3× mais que o Android (banco 07–08/12: de quem passa pelo celular, a demo está
 *  pronta pra 97,5% no iPhone e 98,5% no Android). O download continua cedo, como antes. */
const MS_DEMO_PARADA = 8000;
const seloDemo = celular.querySelector<HTMLElement>(".lp-demo-carregando");
let demoParada = false, timerParada: number | null = null, paradaMedida = false;
/** rodada 4: o celular está na tela (≥ 50% dele) AGORA? Sem IntersectionObserver (navegador velho): sim, como antes (conta desde o início). */
let celularNaTela = !("IntersectionObserver" in window);
/** rodada 4: quando o celular apareceu pela 1ª vez (qualquer pedaço) — vai como ms_celular_na_tela no landing_demo_pronta/_parada (null =
 *  ele nunca apareceu: no Android a demo costuma ficar pronta fora da tela; no iPhone, "pronta" chega logo depois de ele aparecer). O número é
 *  "desde que apareceu", não "tempo com ele na tela" (conferência final 09/12): na leitura, só null × não null. */
let celularApareceuEm: number | null = null;
const msCelularNaTela = (): number | null => (celularApareceuEm === null ? null : agora() - celularApareceuEm);
let olhoNoCelular: IntersectionObserver | null = null;
/** 09/12 rodada 3 (crítica r2 meio-prova 2): com a demo parada o subtítulo deixa de prometer "Toque, anote, mexa à vontade" (tocar não fazia
 *  nada): vira "Tela real do app, com dados de exemplo." SEM mudar a altura (o parágrafo segura a altura de antes: nada pula na frente dela).
 *  Volta o de sempre quando ela toca no celular (a demo tenta de novo) ou quando a demo pinta.
 *  rodada 4 (crítica r3 meio-prova 3): o subtítulo dos 16 também ("…pra ver ela funcionando aqui em cima." → "…pra ver ela aqui em cima."). */
const SUB_DEMO_PARADA = "Tela real do app, com dados de exemplo.";
const subDemo = document.querySelector<HTMLElement>('#demo > p.lp-p[data-so-lp="atual"]');
const SUB_16_PARADA = "Toque numa área pra ver ela aqui em cima.";
const sub16 = document.querySelector<HTMLElement>('#modulos > p.lp-p[data-so-lp="atual"]');
const textosDeSempre = new Map<HTMLElement, string | null>();

/** v2 (30/10 noite): a demo aberta pela landing v2 leva &lp=v2 (a tela cheia: sem a seta ← do módulo, overscroll contido). O atual pede a
 *  URL de sempre. 09/12: o número ("quanto posso gastar hoje" nos R$ 146 em qualquer dia do mês, lib/preview-seeds-financas-landing) vale
 *  nos DOIS — a demo da landing sempre usa as sementes da landing (o print de reserva do braço de hoje é recortado dela). */
const urlDemo = (m: ModuloLanding) => (V2 ? `/organizar/demo?m=${m}&lp=v2` : `/organizar/demo?m=${m}`);
/** v2: trocar a demo de módulo antes de ela ficar pronta SEM criar uma entrada no histórico (o "voltar" do celular é o fechar da tela cheia) */
const trocarSrc = (m: ModuloLanding) => {
  if (V2) { try { if (frame.contentWindow) { frame.contentWindow.location.replace(urlDemo(m)); return; } } catch { /* cai no src */ } }
  frame.src = urlDemo(m);
};
const cheiaModulo = document.getElementById("lp2-cheia-modulo");

function marcarModulo(m: ModuloLanding) {
  moduloAtual = m;
  celular.dataset.modulo = m;
  // o que o celular MOSTRA: a demo (pronta) ou o print (o módulo pedido só quando ele tem print) — no v2, sempre o pedido (como antes)
  const naTela = V2 || demoPronta ? m : moduloDoPrint;
  kicker.textContent = `Seu CORE · ${NOME_DO_MODULO[naTela]}`;
  if (cheiaModulo) cheiaModulo.textContent = NOME_DO_MODULO[m];
  if (!V2) document.querySelectorAll<HTMLButtonElement>(".lp-pilula[data-m]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.m === naTela)));
}

/** o selo do pé do celular (só o braço de hoje): girando enquanto a demo abre ("Abrindo Pet…" quando o módulo pedido não tem print); parado
 *  em "Tela real do app" depois de 8 s sem a demo */
function pintarSeloDemo() {
  if (V2 || !seloDemo) return;
  // rodada 3 (crítica r2 meio-prova 7): "Abrindo Pet…" (o módulo pedido não tem print) vai pro ALTO do celular — depois do toque na grade a
  // página para no topo da demo e o pé do celular fica fora da tela (com a barra ligada, o selo de baixo caía em y 747–778 numa tela de 690)
  celular.toggleAttribute("data-selo-alto", !demoParada && moduloAtual !== moduloDoPrint);
  pintarSubDemo();
  if (demoParada) { seloDemo.textContent = "Tela real do app"; return; }
  const txt = moduloAtual !== moduloDoPrint ? `Abrindo ${NOME_DO_MODULO[moduloAtual]}…` : "Abrindo o app…";
  if (seloDemo.textContent === txt && seloDemo.querySelector(".lp-gira")) return; // já está assim (o HTML de hoje): nada muda no DOM
  const gira = document.createElement("i"); gira.className = "lp-gira";
  seloDemo.textContent = "";
  seloDemo.append(gira, txt);
}
/** um texto que troca com a demo parada, na MESMA altura (o parágrafo segura a altura de antes: nada pula na frente dela) */
function trocarTexto(el: HTMLElement | null, parado: string, ligar: boolean) {
  if (!el) return;
  if (ligar) {
    if (textosDeSempre.has(el)) return;
    textosDeSempre.set(el, el.textContent);
    const alt = el.offsetHeight; // jsdom: 0 (sem layout) — nada a segurar
    if (alt) el.style.minHeight = `${alt}px`;
    el.textContent = parado;
  } else if (textosDeSempre.has(el)) {
    el.textContent = textosDeSempre.get(el) ?? "";
    textosDeSempre.delete(el);
    el.style.removeProperty("min-height");
    if (!el.getAttribute("style")) el.removeAttribute("style");
  }
}
/** os subtítulos da demo e dos 16 acompanham o selo: parada = sem prometer "toque, mexa" / "funcionando"; senão, os de sempre */
function pintarSubDemo() {
  const parada = demoParada && !demoPronta;
  trocarTexto(subDemo, SUB_DEMO_PARADA, parada);
  trocarTexto(sub16, SUB_16_PARADA, parada);
}
/** rodada 4: o relógio dos 8 s — só arma com a demo pedida, ainda não pronta nem parada, e o celular NA TELA (sai da tela: zera) */
function armarRelogioParada() {
  if (timerParada !== null) { window.clearTimeout(timerParada); timerParada = null; }
  if (V2 || demoPronta || demoParada || !demoIniciada || !celularNaTela) return;
  timerParada = window.setTimeout(() => {
    timerParada = null;
    if (demoPronta) return;
    demoParada = true;
    celular.setAttribute("data-parada", "");
    pintarSeloDemo();
    // 1× por página: quantas visitas ficam com o print parado DIANTE DELA (o denominador do conserto; a demo ainda pode pintar depois)
    if (!paradaMedida) { paradaMedida = true; evento("landing_demo_parada", { modulo: moduloAtual, ms_desde_inicio: agora() - tInicioDemo.t, ms_celular_na_tela: msCelularNaTela() }); }
  }, MS_DEMO_PARADA);
}
function vigiarDemoParada() {
  if (V2 || demoPronta) return;
  if (demoParada) { demoParada = false; celular.removeAttribute("data-parada"); }
  pintarSeloDemo();
  armarRelogioParada();
}
if (!V2 && "IntersectionObserver" in window) {
  olhoNoCelular = new IntersectionObserver((ens) => {
    for (const e of ens) {
      if (e.isIntersecting && celularApareceuEm === null) celularApareceuEm = agora();
      const naTela = e.isIntersecting && e.intersectionRatio >= 0.5;
      if (naTela === celularNaTela) continue;
      celularNaTela = naTela;
      if (naTela) armarRelogioParada(); // apareceu: começa a contar (se a demo ainda não pintou)
      else if (timerParada !== null) { window.clearTimeout(timerParada); timerParada = null; } // saiu antes dos 8 s: zera
    }
  }, { threshold: [0, 0.5] });
  olhoNoCelular.observe(celular);
}

function iniciarDemo(via: string) {
  if (demoIniciada) return;
  demoIniciada = true;
  tInicioDemo.t = agora();
  diag.demoEm = tInicioDemo.t; diag.demoVia = via;
  celular.setAttribute("data-abrindo", ""); // v2: aparece o "Abrindo o app…" na tela cheia (no atual o CSS não muda nada)
  frame.src = urlDemo(moduloAtual);
  if (!V2) evento("landing_demo_aberta", { modulo: moduloAtual, via }); // v2: o landing_demo_aberta {via: "tela_cheia"} sai a cada abertura (abrirCheia)
  vigiarDemoParada();
}

/* 09/12 rodada 3 (crítica r2 meio-prova 2): com a demo parada ("Tela real do app"), o toque no celular TENTA DE NOVO: o selo volta a
 * "Abrindo o app…" por mais 8 s. Se a página da demo já chegou (o load do iframe) há mais de 8 s e o app não ficou pronto, ela é pedida de
 * novo (dar o src outra vez); se ainda está chegando, não — recomeçar mataria um app quase pronto na rede lenta. Só o layout de hoje. */
let frameChegouEm: number | null = null;
frame.addEventListener("load", () => { if (frame.getAttribute("src")) frameChegouEm = agora(); });
celular.addEventListener("click", () => {
  if (V2 || demoPronta || !demoParada) return;
  if (frameChegouEm !== null && agora() - frameChegouEm > MS_DEMO_PARADA) { frameChegouEm = null; frame.src = urlDemo(moduloAtual); }
  vigiarDemoParada();
});

function abrirModulo(m: ModuloLanding, via: "area" | "pilula" | "grade") {
  const mudou = m !== moduloAtual;
  // a demo ainda não chegou: o print certo (se houver) — o título e a pílula seguem o que está na tela
  if (!demoPronta && IMAGENS[m]) {
    if (m !== moduloDoPrint) img.alt = `O módulo ${NOME_DO_MODULO[m]} do CORE com dados de exemplo`;
    if (fonteAvif && IMAGENS_AVIF[m]) fonteAvif.srcset = IMAGENS_AVIF[m]!; // rodada 4: o <source> do AVIF manda no <picture> — troca junto
    img.src = IMAGENS[m]!; moduloDoPrint = m;
  }
  marcarModulo(m);
  if (!demoPronta) {
    // a demo nasce (ou troca) no módulo novo; o selo volta a "Abrindo…" por mais 8 s
    if (demoIniciada && mudou) trocarSrc(m);
    if (demoIniciada) vigiarDemoParada(); else iniciarDemo(via);
  } else if (mudou) {
    try { frame.contentWindow?.postMessage({ tipo: "landing:modulo", m }, location.origin); } catch { /* noop */ }
  }
  if (mudou || via !== "area") evento("landing_demo_modulo", { modulo: m, via });
}

window.addEventListener("message", (e: MessageEvent) => {
  if (e.origin !== location.origin || e.source !== frame.contentWindow) return;
  const d = e.data as MensagemDaDemo | null;
  if (!d || typeof d !== "object") return;
  if (d.tipo === "landing:pronta") {
    if (!demoPronta) {
      demoPronta = true;
      celular.setAttribute("data-pronta", "");
      frame.removeAttribute("tabindex");
      if (timerParada !== null) { window.clearTimeout(timerParada); timerParada = null; }
      if (demoParada) { demoParada = false; celular.removeAttribute("data-parada"); }
      celular.removeAttribute("data-selo-alto");
      pintarSubDemo();
      // 09/12: com a demo na tela, o título e a pílula passam a ser os do módulo em que ela abriu (antes do pronto: os do print)
      if (!V2 && moduloAtual !== moduloDoPrint) marcarModulo(moduloAtual);
      // rodada 3: depois_de_parada = pintou depois do "Tela real do app" (quantas das paradas se recuperam, sozinhas ou pelo toque no celular)
      // rodada 4: ms_celular_na_tela = o tempo DESDE que o celular apareceu pela 1ª vez (null = pintou antes de o celular aparecer). NÃO é tempo com
      // o celular na tela: se ela saiu e voltou, o tempo fora conta junto. Na leitura, usar só null × não null (viu ou não viu o celular).
      evento("landing_demo_pronta", { modulo: d.modulo, ms_desde_html: agora(), ms_desde_inicio: agora() - tInicioDemo.t, ...(V2 ? {} : { ms_celular_na_tela: msCelularNaTela() }), ...(paradaMedida ? { depois_de_parada: true } : {}) });
      olhoNoCelular?.disconnect(); olhoNoCelular = null;
    }
  } else if (d.tipo === "landing:modulo-trocado" && ehModuloLanding(d.modulo)) {
    marcarModulo(d.modulo);
    evento("landing_demo_modulo", { modulo: d.modulo, via: "dentro" });
  } else if (d.tipo === "landing:oferta") {
    evento("landing_demo_saida", { destino: String(d.destino).slice(0, 80), modulo: moduloAtual });
    // v2: a seta ← do próprio módulo fecha a tela cheia (volta pra onde a pessoa estava); o resto (algo que só existe com conta) fecha
    // e leva ao cartão. A seta manda 2 avisos ("seta" e o destino dela): o 1º manda, o 2º cai no "já fechando".
    if (V2 && cheiaAberta) { if (d.destino === "seta") pedirFechar("seta_app"); else pedirFechar("oferta_app", () => rolarAte($("oferta"), "start", false)); }
    else rolarAte($("oferta"));
  } else if (d.tipo === "landing:mexeu" && ehModuloLanding(d.modulo)) {
    evento("landing_demo_mexeu", { modulo: d.modulo });
  }
});

/*
 * 30/10: quando a demo (o app inteiro, 4–5 MB) começa a baixar.
 *   atual: o mais cedo entre (a) o pixel carregou (ou 2,5 s depois do pedido) + ocioso — antes era load + ocioso, e a
 *          demo disputava a rede com o PageView; (b) a demo entrou ≥ 25% na tela; (c) o 1º toque (área/pílula/grade).
 *          Visualmente igual: a imagem leve do módulo ocupa a MESMA caixa até o iframe chegar, como hoje.
 *   v2:    SÓ no toque ("Testar o app", pílula ou grade). 61% nunca chegavam à demo e baixavam tudo mesmo assim.
 */
// (a) depois do pixel E do load: o iframe antes do `load` segurava o evento load da página em ~5 s na medição (a barra de
// progresso do navegador do Instagram ficaria girando) — no main de hoje a demo também só entra depois do load
const depoisDoLoad = (f: () => void) => { if (document.readyState === "complete") f(); else window.addEventListener("load", f, { once: true }); };
/* crítica r2 do upsell 2027 (técnico MEDIA 1, só com o 2027 ligado): quem já está no Pix/pago não precisa da demo de 4–5 MB — e,
 * no WebKit, o iframe navegando depois do pushState da página do 2027 comia o 1º Voltar. Com a chave off, igual a antes. */
const demoDeFundoServe = () => !(U2027 && estado.fase !== "oferta");
if (!V2 && !LPO_NOVA && !UMA) { // 06/11: a página nova da /oferta não tem demo; 11/11: nem o /simples
  depoisDoPixel(() => depoisDoLoad(() => ocioso(() => { if (demoDeFundoServe()) iniciarDemo("fundo"); }, 1500)));
  if ("IntersectionObserver" in window) {
    const perto = new IntersectionObserver((ens) => { if (ens.some((e) => e.isIntersecting) && demoDeFundoServe()) { iniciarDemo("perto"); perto.disconnect(); } }, { threshold: 0.25 });
    perto.observe($("demo"));
  }
}
document.getElementById("lp-demo-abrir")?.addEventListener("click", () => {
  evento("landing_cta", { onde: "testar_app" });
  if (V2) abrirCheia("financas", "botao"); else iniciarDemo("botao"); // o botão diz "Testar Finanças": abre Finanças mesmo depois de uma pílula
});

/*
 * ───────── v2 · A DEMO EM TELA CHEIA (30/10 noite, dono no iPhone: "a proporção do app ficou estranha") ─────────
 * Na página fica um cartão (celular em proporção real + "Testar Finanças aqui" + pílulas Rotina/Treino). O toque abre o app de verdade POR CIMA da
 * página: o próprio .lp-celular vira uma camada fixa de 100dvh (o iframe nunca muda de lugar no DOM — mover um iframe o recarrega),
 * com "← Voltar" + o módulo em cima e "R$ 27,90 · Vitalício · Pix | Quero organizar minha vida" embaixo.
 *   · abrir = history.pushState (mesma URL) + trava a página por baixo (body fixed em −y: sem pulo no WebKit, sem rolar por trás);
 *   · o voltar do celular/gesto (popstate) fecha; a seta e a barra de baixo fecham por history.back() (uma entrada só, nunca 2);
 *   · fechar devolve a página EXATAMENTE no y de antes (a barra de baixo leva ao cartão da oferta);
 *   · recarregar com a tela cheia aberta (o Instagram recarrega a aba) reabre no mesmo módulo e no mesmo y — menos com Pix vivo, pago
 *     ou "já tem": aí o cartão manda (y 0) e a marca sai do histórico;
 *   · o iframe só ganha src no 1º toque (como antes); depois de aberto continua vivo escondido — reabrir é instantâneo, no mesmo lugar.
 * Eventos: landing_demo_aberta {modulo, via: "tela_cheia", origem: botao|pilula|cartao|recarga|avancar, vez}
 *          landing_demo_fechada {ms, via: seta|voltar|comprar|seta_app|oferta_app|fase, modulo} · landing_cta {onde: "demo_tela_cheia", fase}
 */
const MARCA_CHEIA = "lpDemoCheia";
/** r2 (persona MÉDIA 1): enquanto a demo carrega, a tela cheia mostra SÓ o que não muda — o cabeçalho do módulo (nome + abas),
 *  recortado da própria demo &lp=v2 (sem a seta ←, sem o mês) — e esqueletos cinza no lugar dos cards. O print inteiro de antes
 *  (v3-financas) era de outro dia: saldo, despesas, "17 dias" e a ordem dos cards trocavam na frente da pessoa.
 *  ~10 KB cada; baixam quando o cartão da demo chega perto da tela (nunca o iframe). Módulo sem recorte = só os esqueletos. */
const CABECALHO_V2: Partial<Record<ModuloLanding, string>> = { financas: "/landing/v3-cheia-financas.webp", rotina: "/landing/v3-cheia-rotina.webp", treino: "/landing/v3-cheia-treino.webp" };
const cabecalhoImg = document.querySelector<HTMLImageElement>("#lp-celular .lp2-cheia-cab");
const pilulas = document.querySelector<HTMLElement>("#demo .lp-pilulas");
if (V2) {
  // r1 (técnico 4): no v2 as pílulas abrem a tela cheia (não são abas): grupo de botões, sem "escolhida"
  pilulas?.setAttribute("role", "group");
  pilulas?.querySelectorAll(".lp-pilula").forEach((b) => b.removeAttribute("aria-pressed"));
  // r1 (técnico 1): fechada, a camada (e o iframe vivo dentro dela) fica fora do teclado e do leitor de tela
  celular.setAttribute("inert", "");
  // r1 (persona 6): o apelido da avaliação é texto da página ("camvbs ·"), vindo do data-nome; vazio = some.
  // r2 (persona BAIXA 3): sem o espaço do fim — o gap do figcaption já separa (antes: espaço duplo entre "·" e a loja)
  document.querySelectorAll<HTMLElement>("#avaliacoes-v2 .lp2-aval-nome").forEach((el) => {
    const n = (el.getAttribute("data-nome") ?? "").trim();
    el.textContent = n ? `${n} ·` : "";
  });
  // r2: os recortes do cabeçalho baixam quando o cartão da demo chega perto (≤ 800 px) — no toque já estão no cache
  const cartaoDemo = document.getElementById("lp2-demo-cartao");
  const baixarCabecalhos = () => { for (const u of Object.values(CABECALHO_V2)) { try { const i = new Image(); i.decoding = "async"; i.src = u!; } catch { /* noop */ } } };
  if (cartaoDemo && "IntersectionObserver" in window) {
    const perto = new IntersectionObserver((ens) => { if (ens.some((e) => e.isIntersecting)) { perto.disconnect(); baixarCabecalhos(); } }, { rootMargin: "800px 0px" });
    perto.observe(cartaoDemo);
  }
}
/** a altura das 2 barras da tela cheia (safe-area e fonte do sistema mudam): o print encosta embaixo da de cima, o "Abrindo…" acima da de baixo */
const medirBarras = () => {
  const topo = celular.querySelector<HTMLElement>(".lp2-cheia-topo");
  const baixo = celular.querySelector<HTMLElement>(".lp2-cheia-baixo");
  if (topo?.offsetHeight) celular.style.setProperty("--lp2-topo-h", `${topo.offsetHeight}px`);
  if (baixo?.offsetHeight) celular.style.setProperty("--lp2-baixo-h", `${baixo.offsetHeight}px`);
};
if (V2) window.addEventListener("resize", () => { if (cheiaAberta) medirBarras(); }, { passive: true });
function mostrarPrint(m: ModuloLanding) {
  if (demoPronta || !cabecalhoImg) return;
  const p = CABECALHO_V2[m];
  if (!p) { celular.removeAttribute("data-tem-print"); cabecalhoImg.removeAttribute("src"); return; }
  if (cabecalhoImg.getAttribute("src") !== p) cabecalhoImg.src = p;
  celular.setAttribute("data-tem-print", "");
}
/* r2 (técnico BAIXA 1): aberta, a camada é a ÚNICA coisa da página no teclado — no WebKit o aria-modal não segura o Tab e o foco
 * ia pros <summary> das dúvidas por baixo. Os irmãos de cada ancestral da camada (até o body) ganham inert; ao fechar, só os que
 * NÓS marcamos perdem (quem já era inert continua). */
let inertesDaCheia: Element[] = [];
function isolarCamada() {
  soltarCamada();
  for (let el: Element | null = celular; el && el !== document.body && el.parentElement; el = el.parentElement) {
    for (const irmao of Array.from(el.parentElement.children)) {
      if (irmao === el || irmao.hasAttribute("inert") || irmao.tagName === "SCRIPT" || irmao.tagName === "STYLE") continue;
      irmao.setAttribute("inert", ""); inertesDaCheia.push(irmao);
    }
  }
}
function soltarCamada() { for (const el of inertesDaCheia) el.removeAttribute("inert"); inertesDaCheia = []; }
type EstadoHist = { [MARCA_CHEIA]?: 1; y?: number; m?: string } & Record<string, unknown>;
const estadoHist = (): EstadoHist | null => { try { const e = history.state; return e && typeof e === "object" ? (e as EstadoHist) : null; } catch { return null; } };
let cheiaAberta = false;
let cheiaDesde = 0;
let cheiaVezes = 0;
let yDaPagina = 0;
let fechandoVia: string | null = null;
let depoisDeFechar: (() => void) | null = null;
let reservaDoFechar: number | null = null;
let restauracaoAntes: ScrollRestoration | null = null;
/** r1 (técnico 3): um history.back() nosso ainda sem o popstate — a restauração de rolagem só volta ao do navegador DEPOIS dele */
let esperandoPop = false;
let timerRestauracao: number | null = null;
let quemAbriu: HTMLElement | null = null;
const cheiaVoltar = document.getElementById("lp2-cheia-voltar");
const cheiaComprar = document.getElementById("lp2-cheia-comprar");

function travarPagina(y: number) {
  const b = document.body.style;
  b.position = "fixed"; b.top = `-${y}px`; b.left = "0"; b.right = "0"; b.width = "100%"; b.overflow = "hidden";
}
function soltarPagina(y: number) {
  const b = document.body.style;
  b.position = ""; b.top = ""; b.left = ""; b.right = ""; b.width = ""; b.overflow = "";
  try { window.scrollTo(0, y); } catch { /* jsdom */ }
}

function abrirCheia(m: ModuloLanding, origem: "botao" | "pilula" | "cartao" | "recarga" | "avancar", y?: number) {
  if (!V2 || cheiaAberta) return;
  const mudou = m !== moduloAtual;
  marcarModulo(m);
  mostrarPrint(m);
  if (!demoIniciada) iniciarDemo(origem);
  else if (mudou) {
    if (demoPronta) { try { frame.contentWindow?.postMessage({ tipo: "landing:modulo", m }, location.origin); } catch { /* noop */ } }
    else trocarSrc(m);
  }
  yDaPagina = y ?? Math.round(window.scrollY || window.pageYOffset || 0);
  // a rolagem é nossa enquanto a camada existe (o navegador restaurando o y da entrada de baixo brigava com o "levar ao cartão")
  try { if (restauracaoAntes === null) restauracaoAntes = origem === "avancar" ? "auto" : history.scrollRestoration; history.scrollRestoration = "manual"; } /* "avancar": a entrada marcada já vem em "manual" — devolver "auto" pra recarga voltar no mesmo y */ catch { /* noop */ }
  // r2 (técnico MÉDIA): no "avançar" do navegador a entrada com a marca JÁ existe (é ela que voltou) — empilhar outra duplicava o
  // histórico (a seta voltava pra uma entrada ainda marcada: recarregar reabria a demo sozinha e sair pedia 2 "voltar"). Lá só
  // atualiza o y na própria entrada. Na recarga a entrada também já existe.
  const novoEstado = { ...(estadoHist() ?? {}), [MARCA_CHEIA]: 1, y: yDaPagina, m };
  if (origem === "avancar") { try { history.replaceState(novoEstado, ""); } catch { /* noop */ } }
  else if (origem !== "recarga") { try { history.pushState(novoEstado, ""); } catch { /* sem histórico: fecha só pelos botões */ } }
  travarPagina(yDaPagina);
  celular.removeAttribute("inert");
  isolarCamada();
  document.documentElement.setAttribute("data-demo-cheia", "");
  medirBarras();
  celular.setAttribute("role", "dialog"); celular.setAttribute("aria-modal", "true"); celular.setAttribute("aria-label", "Demonstração do CORE");
  cheiaAberta = true; cheiaDesde = agora(); cheiaVezes += 1;
  quemAbriu = origem === "recarga" || origem === "avancar" ? null : (document.activeElement as HTMLElement | null);
  atualizarRotulos();
  evento("landing_demo_aberta", { modulo: m, via: "tela_cheia", origem, vez: cheiaVezes });
  try { cheiaVoltar?.focus({ preventScroll: true }); } catch { /* noop */ }
}

/** Fecha JÁ (o histórico já voltou, ou não dá pra usar o histórico). */
function fecharCheia(via: string) {
  if (!cheiaAberta) return;
  cheiaAberta = false;
  fechandoVia = null;
  if (reservaDoFechar !== null) { window.clearTimeout(reservaDoFechar); reservaDoFechar = null; }
  document.documentElement.removeAttribute("data-demo-cheia");
  celular.removeAttribute("aria-modal");
  // r1 (técnico 1): o foco não fica no iframe escondido (no WebKit o toque não foca o botão: quemAbriu era o body)
  const focoDentro = !!document.activeElement && document.activeElement !== document.body && celular.contains(document.activeElement);
  celular.setAttribute("inert", "");
  soltarCamada();
  soltarPagina(yDaPagina);
  evento("landing_demo_fechada", { ms: agora() - cheiaDesde, via, modulo: moduloAtual });
  const depois = depoisDeFechar; depoisDeFechar = null;
  if (depois) depois();
  else if (quemAbriu && quemAbriu !== document.body && document.contains(quemAbriu)) { try { quemAbriu.focus({ preventScroll: true }); } catch { /* noop */ } }
  if (focoDentro || (document.activeElement && celular.contains(document.activeElement))) {
    const abrir = document.getElementById("lp-demo-abrir");
    try { if (!depois && abrir) abrir.focus({ preventScroll: true }); else (document.activeElement as HTMLElement | null)?.blur?.(); } catch { /* noop */ }
  }
  quemAbriu = null;
  devolverRestauracao();
}

/** Devolve a restauração de rolagem do navegador 400 ms depois que a volta do histórico terminou (o popstate do nosso back()
 *  chegou) — nunca antes: com "auto" ativo na chegada atrasada, o navegador restauraria o y antigo por cima do "levar ao cartão". */
function devolverRestauracao() {
  if (timerRestauracao !== null) { window.clearTimeout(timerRestauracao); timerRestauracao = null; }
  if (esperandoPop) return; // o popstate chama de novo
  timerRestauracao = window.setTimeout(() => {
    timerRestauracao = null;
    if (!cheiaAberta && !esperandoPop && restauracaoAntes !== null) { try { history.scrollRestoration = restauracaoAntes; } catch { /* noop */ } restauracaoAntes = null; }
  }, 400);
}
/** a camada do checkout vai abrir com a demo já fechada: a restauração que a demo guardou volta agora, sem esperar o timer (ver abrirCkoOrg) */
function devolverRestauracaoDaDemoJa() {
  if (cheiaAberta || restauracaoAntes === null) return;
  if (timerRestauracao !== null) { window.clearTimeout(timerRestauracao); timerRestauracao = null; }
  try { history.scrollRestoration = restauracaoAntes; } catch { /* noop */ }
  restauracaoAntes = null;
}
/** 08/11 (revisão, WebKit medido): depois de demo → "Quero organizar" → camada → X, o popstate chega com state null, mas o history.state
 *  da entrada em que a página fica ainda diz lpDemoCheia (a navegação do iframe da demo bagunça o histórico do WebKit). Com a demo fechada,
 *  essa marca é sobra: sem tirar, uma recarga (o Instagram recarrega) reabria a demo sozinha. Tira a marca (e o y/m dela), fica o resto. */
function limparSobraDaDemo() {
  if (cheiaAberta) return;
  const e = estadoHist();
  if (!e?.[MARCA_CHEIA]) return;
  const resto: Record<string, unknown> = { ...e };
  delete resto[MARCA_CHEIA]; delete resto.y; delete resto.m;
  try { history.replaceState(Object.keys(resto).length ? resto : null, ""); } catch { /* noop */ }
}
/** o back() nosso: espera o popstate (com teto de 3 s — um navegador que nunca o devolve não deixa a rolagem "manual" pra sempre) */
let tetoDoPop: number | null = null;
function voltarHistorico() {
  esperandoPop = true;
  if (tetoDoPop !== null) window.clearTimeout(tetoDoPop);
  tetoDoPop = window.setTimeout(() => { tetoDoPop = null; if (esperandoPop) { esperandoPop = false; if (!cheiaAberta) devolverRestauracao(); } }, 3000);
  try { history.back(); } catch (e) { esperandoPop = false; throw e; }
}

/** Fechar pela seta / barra de baixo / app: volta 1 entrada no histórico (a que o abrir criou) e o popstate fecha. */
function pedirFechar(via: string, depois?: () => void) {
  if (!cheiaAberta || fechandoVia) return;
  fechandoVia = via;
  depoisDeFechar = depois ?? null;
  if (estadoHist()?.[MARCA_CHEIA]) {
    try { voltarHistorico(); } catch { fecharCheia(via); return; }
    // reserva: um navegador que não devolve o popstate (ou demora) não prende ninguém na tela cheia
    reservaDoFechar = window.setTimeout(() => { reservaDoFechar = null; if (cheiaAberta) fecharCheia(via); }, 700);
  } else fecharCheia(via);
}

/** O Pix mudou de tela com a tela cheia aberta (pagou no banco e voltou com a demo aberta): fecha na hora, sem esperar o histórico. */
let pularProximoPop = false;
function fecharCheiaJa(via: string) {
  if (!cheiaAberta) return;
  if (estadoHist()?.[MARCA_CHEIA]) { pularProximoPop = true; try { voltarHistorico(); } catch { pularProximoPop = false; } }
  fecharCheia(via);
}

window.addEventListener("popstate", (e: PopStateEvent) => {
  if (!V2 || !document.contains(celular)) return; // !contains: uma página anterior deste mesmo documento (testes) não mexe na atual
  const marca = !!(e.state && typeof e.state === "object" && (e.state as EstadoHist)[MARCA_CHEIA]);
  if (esperandoPop) {
    esperandoPop = false;
    if (tetoDoPop !== null) { window.clearTimeout(tetoDoPop); tetoDoPop = null; }
    if (!cheiaAberta) devolverRestauracao(); // a reserva de 700 ms já fechou: agora sim
  }
  if (pularProximoPop) { pularProximoPop = false; if (!marca) return; }
  if (cheiaAberta && !marca) fecharCheia(fechandoVia ?? "voltar");
  else if (!cheiaAberta && marca && ehModuloLanding((e.state as EstadoHist).m)) abrirCheia((e.state as EstadoHist).m as ModuloLanding, "avancar", Math.round(window.scrollY || 0));
});
document.addEventListener("keydown", (e) => { if (cheiaAberta && e.key === "Escape" && document.contains(celular)) pedirFechar("seta"); });
cheiaVoltar?.addEventListener("click", () => pedirFechar("seta"));
cheiaComprar?.addEventListener("click", () => {
  evento("landing_cta", { onde: "demo_tela_cheia", fase: estado.fase });
  // 08/11: com o checkout novo valendo, a demo fecha e a camada abre (a página fica no lugar, por baixo)
  pedirFechar("comprar", () => { if (podeAbrirCko()) abrirCkoOrg("demo_tela_cheia"); else rolarAte($("oferta"), "start", false); });
});
document.getElementById("lp2-demo-cartao")?.addEventListener("click", () => { evento("landing_cta", { onde: "testar_app_cartao" }); abrirCheia("financas", "cartao"); });

/* ───────────────────────── 1. topo: a área ───────────────────────── */
// 11/11 (AB_OFERTA_TOPO, braço "anuncio"): o toque na tela de Finanças da 1ª tela leva à demo (que já abre em Finanças)
document.getElementById("lp-topo-foto")?.addEventListener("click", () => { evento("landing_topo_foto", {}); rolarAte($("demo")); });
document.querySelectorAll<HTMLButtonElement>(".lp-area").forEach((b) => {
  b.addEventListener("click", () => {
    const area = b.dataset.a as Area;
    if (!ehArea(area)) return;
    document.querySelectorAll<HTMLButtonElement>(".lp-area").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    const m = MODULO_DA_AREA[area];
    evento("landing_area", { area, modulo: m });
    abrirModulo(m, "area");
    window.setTimeout(() => rolarAte($("demo")), 120);
  });
});
document.querySelectorAll<HTMLButtonElement>(".lp-pilula[data-m]").forEach((b) => b.addEventListener("click", () => {
  if (!ehModuloLanding(b.dataset.m)) return;
  if (V2) { evento("landing_demo_modulo", { modulo: b.dataset.m, via: "pilula" }); abrirCheia(b.dataset.m, "pilula"); return; } // v2: a pílula abre a tela cheia já no módulo
  abrirModulo(b.dataset.m, "pilula");
}));
document.querySelectorAll<HTMLButtonElement>(".lp-mod[data-m]").forEach((b) => b.addEventListener("click", () => {
  if (!ehModuloLanding(b.dataset.m)) return;
  abrirModulo(b.dataset.m, "grade");
  rolarAte($("demo"));
}));
document.querySelectorAll<HTMLElement>("[data-ir]").forEach((b) => b.addEventListener("click", () => {
  const alvo = b.dataset.ir!;
  const onde = b.closest("#lp-fixo") ? "fixo" : b.closest("#fim") ? "fim" : b.closest("#topo-v2") || b.closest("#uma") ? "topo" : "outro";
  if (alvo === "oferta") evento("landing_cta", { onde, fase: estado.fase });
  if (alvo === "dentro-v2") evento("landing_lojas_topo", {}); // r1: "App Store · Google Play · Computador" da 1ª tela → rola até "Sim, é um app de verdade"
  // 08/11: com o checkout novo valendo (e a pessoa ainda na oferta), o botão que rolava até o cartão abre a camada
  if (alvo === "oferta" && podeAbrirCko()) { abrirCkoOrg(onde, b); return; }
  rolarAte($(alvo));
}));
// Captura antes dos listeners locais e da navegação; cobre links inseridos depois.
const cliqueLoja = (e: MouseEvent) => {
  if (e.type === "auxclick" && e.button !== 1) return;
  const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[data-loja]") : null;
  if (!a || !["android", "ios"].includes(a.dataset.loja || "")) return;
  try {
    const clickId = novoId(), onde = jaTem && a.closest("#lp-pix") ? "ja_tem" : ondeLinkLoja(a);
    const original = a.href;
    const contexto = { clickId, lp: brLp, pix: brPix, onde, path: location.pathname, forçado: medicaoForçada };
    a.href = a.dataset.loja === "android" ? linkPlayAtribuido(original, contexto) : linkAppleAtribuido(original, contexto);
    evento("landing_loja", { loja: a.dataset.loja, onde, link_click_id: clickId, referrer_medido: a.dataset.loja === "android" && a.href !== original, apple_campaign: a.dataset.loja === "ios" ? new URL(a.href).searchParams.get("ct") : undefined });
  } catch { /* medição nunca bloqueia a loja */ }
};
if (w.__landingCliqueLoja) {
  document.removeEventListener("click", w.__landingCliqueLoja, true);
  document.removeEventListener("auxclick", w.__landingCliqueLoja, true);
}
w.__landingCliqueLoja = cliqueLoja;
document.addEventListener("click", cliqueLoja, true);
document.addEventListener("auxclick", cliqueLoja, true);

/* ───────────────────────── o estado da compra (guardado: o banco fecha/recarrega a aba) ───────────────────────── */
const CHAVE_ESTADO = "landing-estado-v1";
const ehOferta = (o: string): o is OfertaLanding => Object.prototype.hasOwnProperty.call(VALOR_OFERTA, o);
let estadoHeap: EstadoLanding | null = null; // o Instagram zera o storage com a página viva
/* crítica r1 (pix 3, v2): o código vencido não some em silêncio — o cartão avisa e o pedido vencido segue sendo conferido por uns
 * minutos (quem pagou no minuto 29 e voltou no 31 não pode ver a oferta de novo e pagar 2×). Também na recarga: um Pix que
 * venceu há < 10 min deixa o aviso. */
let vencido: PixLanding | null = null;
let avisoOferta: string | null = null;
/* r3 (oferta M2 / pix 3): no braço livre o e-mail do QR é opcional — sem e-mail conhecido, o acesso NÃO chega em e-mail nenhum:
 * é esta tela que vira "pago" e pede o e-mail. A frase só promete o e-mail quando ele existe. */
const avisoVenceu = (emailConhecido: boolean) => emailConhecido
  ? "Esse código venceu. Se você já pagou, o acesso chega no seu e-mail em instantes. Se não, é só gerar outro."
  : "Esse código venceu. Se você já pagou, esta tela confirma sozinha em instantes. Se não, é só gerar outro.";
const JANELA_VENCIDO_MS = 10 * 60_000;
/** 02/11 r2: o Pix desta abertura veio do cookie (storage zerado) — a medição vê quantas vezes isso acontece e se a sessão sobreviveu */
let pixDoCookie: { semSessao: boolean; comEmail: boolean } | null = null;
const lerEstado = (): EstadoLanding => {
  let bruto: unknown = estadoHeap;
  if (!bruto) { try { bruto = JSON.parse(localStorage.getItem(CHAVE_ESTADO) || "null"); } catch { bruto = null; } }
  // r3 (pix 2): o localStorage sumiu (Instagram) mas o cookie do Pix vivo ficou → o mesmo QR reabre, sem um 2º Pix.
  // 02/11 r1 (técnico, AB_PIX): nos DOIS braços da tela do Pix (era só no v2) — a volta do banco por recarga com o storage zerado
  // caía na oferta e deixava gerar (e pagar) um 2º Pix; o visual do atual não muda.
  if (!bruto) {
    const c = lerPixVivo();
    if (c && ehOferta(c.oferta)) {
      // 02/11 r2 (técnico ALTA 1 / persona M2): o storage zerado levou a SESSÃO junto — sem ela o `check` nem é chamado (pagamento.ts)
      // e "confirma sozinha" era promessa vazia. Sem sessão o Pix reabre no modo do lembrete (doEmail: "o acesso chega no seu e-mail",
      // o webhook do servidor manda o acesso), com o e-mail que o cookie guardou (a linha "Acesso" continua mostrando ele).
      const semSessao = !temSessaoNoStorage();
      const pix: PixLanding = { orderId: c.orderId, qrCode: c.qrCode, qrCodeBase64: null, expiresAt: c.expiresAt, criadoEm: Date.now(), oferta: c.oferta, ...(semSessao ? { doEmail: true } : {}) };
      bruto = { ...ESTADO_VAZIO, fase: "qr", pix, salvoEm: Date.now(), ...(c.email ? { emailPix: c.email } : {}) } as EstadoLanding;
      pixDoCookie = { semSessao, comEmail: !!c.email };
    }
  }
  if (V2) {
    const e = bruto as Partial<EstadoLanding> | null;
    if (e && e.v === 1 && e.pix && !e.pago && typeof e.salvoEm === "number") {
      const fora = Date.now() - venceEm(e.pix);
      if (fora > 0 && fora < JANELA_VENCIDO_MS) {
        vencido = e.pix; avisoOferta = avisoVenceu(!!(e.emailPix || lerCompra()?.email));
        // r3 (oferta B3): quem volta com o código já morto também conta (1× por pedido nesta aba) — a régua vê quantos voltaram a um Pix vencido
        const chave = `landing-venceu-${e.pix.orderId}`;
        if (!ss(chave)) { ss(chave, "1"); evento("landing_pix_venceu", { order_id: e.pix.orderId, via: "recarga" }); }
      }
    }
  }
  return estadoQueVolta(bruto);
};
// 04/11: no braço Hotmart da /vida não existe Pix nesta página — um Pix do /organizar guardado no aparelho não aparece aqui
let estado: EstadoLanding = EXTERNO ? estadoQueVolta(null) : lerEstado();
/* 29/10: "Você já tem o CORE" no lugar da oferta (marcador do aparelho, ou o servidor disse `ja_tem`) */
let jaTem: MarcaCompra | null = null;
/** o "já tem" veio da saída do 2027 pelo link do e-mail (o "Não fui eu que comprei" não aparece: ela abriu o e-mail da compra) */
let jaTemDoLink = false;
/** 09/12 rodada 4: o Pix da Stripe guardado neste aparelho que a página está conferindo (a volta por outro caminho; ver "VOLTOU COM UM PIX") */
/** outroPreco (14/12): o Pix guardado é da OUTRA página (um de 19,90 do /organizar numa visita de Natal, ou um de Natal numa visita sem o
 *  Natal). Só o "pago" vale ("Você já tem o CORE"); esperando não vira faixa nem reabre (pagar aquele QR seria pagar o outro preço). */
let voltaPix: { ped: PixStripe; ate: number; timer: number | null; conferindo: boolean; outroPreco?: boolean; ultima?: boolean } | null = null;
// comprou antes do marcador existir (o estado do Pix ainda guarda a compra): marca agora
if (estado.pago) { try { if (!lerCompra()) marcarCompra({ oferta: estado.pago.oferta, email: estado.email ?? estado.emailPix }); } catch { /* noop */ } }

/* ───────────────────────── blocos vistos + botão fixo ───────────────────────── */
const fixo = $("lp-fixo");
let passouDaDemo = false;
/** v2: o botão do topo saiu da tela POR CIMA? (crítica r1: a trava "passou uma vez" deixava a barra ligada em cima da 1ª tela ao voltar) */
let topoSaiuPorCima = false;
const naTela = new Set<string>();
/* ── v2 (crítica r1, oferta M2 / pix M1): depois do Pix gerado ou pago a página não pode continuar "vendendo" — o botão do topo, o
 * fixo e o fim mudam de rótulo conforme a fase; com conta pronta (ou "já tem") o fixo some. ── */
/** a página está mostrando a conta (ou o 2027 de quem já pagou, inclusive pelo link do e-mail): nada de "vender" o vitalício */
const contaNaTela = (): boolean => !!jaTem || estado.fase === "conta" || ((u27Volta || !!u27Retomada) && u27Tela);
const rotuloCta = (): string => contaNaTela() ? "Ver minha conta" : estado.fase === "pago" ? "Liberar meu acesso" : estado.fase === "qr" ? "Voltar pro meu Pix" : "Quero organizar minha vida";
const porRotulo = (b: Element | null, t: string) => {
  if (!b) return;
  const n = b.firstChild;
  if (n && n.nodeType === Node.TEXT_NODE) n.textContent = b.querySelector("svg") ? `${t} ` : t; else b.prepend(`${t} `);
};
/** v2: a barra de baixo da tela cheia repete a barra fixa (preço/"Pix gerado · vale por" + o mesmo rótulo do botão) */
const barrasDePreco = (): HTMLElement[] => (V2 ? [fixo, document.querySelector<HTMLElement>(".lp2-cheia-baixo")].filter((x): x is HTMLElement => !!x) : []);
let rotulosDe = "";
function atualizarRotulos() {
  if (!V2) return;
  const t = rotuloCta();
  const chave = `${t}|${estado.fase === "qr" ? estado.pix?.orderId : ""}`;
  if (chave === rotulosDe) return; // o observador chama a cada bloco que entra/sai: só mexe no DOM quando a fase mudou
  rotulosDe = chave;
  porRotulo($("lp-cta-topo"), t);
  porRotulo(fixo.querySelector('button[data-so-lp="v2"]'), t);
  porRotulo(document.getElementById("lp2-cheia-comprar"), t);
  porRotulo(document.querySelector('#fim button[data-so-lp="v2"]'), t);
  const fim = $("fim");
  fim.dataset.fase = contaNaTela() ? "conta" : estado.fase;
  const fimP = fim.querySelector<HTMLElement>(HOTMART ? 'p[data-so-lp="v2"][data-so-ext="hotmart"]' : 'p[data-so-lp="v2"]');
  if (fimP) fimP.textContent = contaNaTela() ? "Sua conta está pronta." : estado.fase === "pago" ? "Pagamento confirmado. Falta só o seu e-mail." : estado.fase === "qr" ? "Seu Pix está logo acima." : HOTMART ? `Vitalício por ${reaisDeCentavos(HM_PRECO)} · Pix ou cartão` : `Vitalício por ${reais(VALOR_OFERTA.LN_sempre279)} · Pix na hora`; // 23/11: 19,90 no /organizar Stripe
  for (const barra of barrasDePreco()) {
    const fixoB = barra.querySelector<HTMLElement>(".lp2-fixo-p b"); const fixoS = barra.querySelector<HTMLElement>(".lp2-fixo-p span");
    if (!fixoB || !fixoS) continue;
    if (estado.fase === "qr" && estado.pix) { fixoB.textContent = "Pix gerado"; fixoS.textContent = `vale por ${mmss(Math.max(0, venceEm(estado.pix) - Date.now()))}`; }
    else if (HOTMART) { fixoB.textContent = reaisDeCentavos(HM_PRECO); fixoS.innerHTML = "Vitalício<i> · Pix ou cartão</i>"; }
    else { fixoB.textContent = reais(VALOR_OFERTA.LN_sempre279); fixoS.innerHTML = "Vitalício<i> · Pix</i>"; }
  }
}
const atualizarFixo = () => {
  const vendendo = estado.fase !== "conta" && !jaTem && !u27Tela;
  const mostrar = (V2 ? topoSaiuPorCima && vendendo && estado.fase !== "pago" : passouDaDemo && vendendo) && !naTela.has("oferta") && !naTela.has("fim");
  // 30/10: 2 botões (um por braço; o CSS esconde o do outro) — o tabIndex vai nos dois
  if (mostrar) { fixo.setAttribute("data-on", ""); fixo.removeAttribute("aria-hidden"); fixo.querySelectorAll("button").forEach((b) => { b.tabIndex = 0; }); }
  else { fixo.removeAttribute("data-on"); fixo.setAttribute("aria-hidden", "true"); fixo.querySelectorAll("button").forEach((b) => { b.tabIndex = -1; }); }
  atualizarRotulos();
};
const vistos = new Set<string>();
let ofertaVista = false;
let aoVerOferta: (() => void) | null = null; // 06/11: a /oferta baixa o Stripe.js aqui (o bloco da Stripe fica lá embaixo)
/** "viu a oferta" (1x): o evento da régua + ViewContent + pré-aquecimento do Pix. Atual: 15% do bloco #oferta na tela (como hoje).
 *  v2 (crítica r1 8.1): o BOTÃO DE PAGAR ≥ 50% visível — no v2 a oferta começa em y 684 e, em telas de 844+, 15% do bloco
 *  aparecia sem rolar (a régua inflava e a Meta recebia ViewContent de quem só abriu). */
const viuAOferta = (via?: string) => {
  if (ofertaVista) return;
  ofertaVista = true;
  evento("landing_oferta_vista", { via: via ?? (V2 ? "botao_50" : "bloco_15") }); // 08/11: "checkout" = a camada do checkout novo abriu antes de o cartão aparecer
  if (brCheckout === "email" && !EXTERNO) evento("landing_email_antes_visto", {}); // 05/11: o braço Hotmart da /vida (e a /oferta) não tem a caixa de e-mail
  pixel("ViewContent", { content_name: STRIPE ? "oferta_stripe" : PLANOS ? "planos" : HOTMART ? "vida_oferta" : "landing_oferta", value: EXTERNO ? PRECO_EXT / 100 : ORG_STRIPE ? PRECO_ORG_CENTAVOS / 100 : 27.9, currency: "BRL" });
  if (PIX_REAL && !SIMULADO && !EXTERNO) void pg(false).catch(() => null); // pré-aquece o Pix de verdade (sem recarregar a página se falhar)
  aoVerOferta?.();
};
if ("IntersectionObserver" in window) {
  if (V2) {
    const botaoPagar = EXTERNO ? $(ID_BOTAO_HM) : $("lp-pagar");
    new IntersectionObserver((ens) => { if (ens.some((e) => e.isIntersecting)) viuAOferta(); }, { threshold: 0.5 }).observe(botaoPagar);
    // crítica r2 2.5: o landing_bloco "oferta" do v2 também só com metade do bloco na tela (em 844+ os 15% apareciam sem rolar)
    new IntersectionObserver((ens, o) => { if (ens.some((e) => e.isIntersecting) && !vistos.has("oferta")) { vistos.add("oferta"); evento("landing_bloco", { bloco: "oferta", via: "50" }); o.disconnect(); } }, { threshold: 0.5 }).observe($("oferta"));
    // crítica r1 8.2 / v3: os painéis do "Por dentro" — qual foi visto (1x por painel, ≥ 60% na tela). O nome do evento continua
    // landing_fita (os painéis eram uma fita na v2; o painel do dashboard lê esse nome); a legenda é o título do painel.
    // crítica r1 (técnico 7.2): ≥ 60% por ≥ 500 ms — a rolagem suave do botão do topo cruzava os 3 painéis e contava "viu" sem olhar
    const telas = [...document.querySelectorAll<HTMLElement>("#dentro-v2 .lp2-foto")];
    const vistas = new Set<number>();
    const esperando = new Map<number, number>();
    const fita = new IntersectionObserver((ens) => {
      for (const en of ens) {
        const i = telas.indexOf(en.target as HTMLElement);
        if (i < 0 || vistas.has(i)) continue;
        if (en.isIntersecting) {
          if (!esperando.has(i)) esperando.set(i, window.setTimeout(() => {
            esperando.delete(i); vistas.add(i);
            // r3 (prova-e-meio 1.3): o painel 1 tem 2 títulos (um por braço do AB_TITULO; o CSS esconde o outro) — a legenda é o visível
            const h3 = en.target.querySelector(brTitulo === "b" ? "h3.lp2-h3-b, h3:not(.lp2-h3-a)" : "h3:not(.lp2-h3-b)");
            evento("landing_fita", { indice: i, legenda: [...(h3?.childNodes ?? [])].map((n) => n.textContent).join(" ").replace(/\s+/g, " ").trim().slice(0, 40) });
            if (vistas.size === telas.length) fita.disconnect();
          }, 500));
        } else { const t = esperando.get(i); if (t !== undefined) { window.clearTimeout(t); esperando.delete(i); } }
      }
    }, { threshold: 0.6 });
    telas.forEach((t) => fita.observe(t));
  }
  const obs = new IntersectionObserver((entradas) => {
    for (const en of entradas) {
      const bloco = (en.target as HTMLElement).dataset.bloco!;
      if (en.isIntersecting) {
        naTela.add(bloco);
        if (!vistos.has(bloco) && !(V2 && bloco === "oferta")) { vistos.add(bloco); evento("landing_bloco", { bloco }); } // v2: a oferta conta com ≥ 50% (abaixo)
        if (bloco === "oferta" && !V2) viuAOferta(); // no v2 é o botão de pagar ≥ 50% visível (abaixo)
      } else naTela.delete(bloco);
      // passou da demo = o fim da demo já subiu acima do meio da tela
      if (bloco === "demo" && !en.isIntersecting && en.boundingClientRect.top < 0) passouDaDemo = true;
      if (bloco === "modulos" && en.isIntersecting) passouDaDemo = true;
    }
    atualizarFixo();
  }, { threshold: 0.15 });
  document.querySelectorAll("[data-bloco]").forEach((el) => obs.observe(el));
  // v2: o botão fixo entra ENQUANTO o botão do topo está fora da tela por cima — e sai quando ele volta (crítica r1: liga e desliga)
  const ctaTopo = V2 ? document.getElementById("lp-cta-topo") : null;
  if (ctaTopo) {
    // r3 (primeira-tela B3): a barra também liga enquanto o botão ainda está ABAIXO da dobra (fonte do sistema +30%: o botão nasce
    // em 720–774 numa tela de 690 — a 1ª tela ficava com preço e sem botão até rolar); desliga assim que ele entra na tela
    const foraDaTela = (r: { top: number; bottom?: number }, alturaRaiz: number) => r.top < 0 || r.top >= alturaRaiz;
    new IntersectionObserver((ens) => {
      for (const en of ens) topoSaiuPorCima = !en.isIntersecting && foraDaTela(en.boundingClientRect, en.rootBounds?.height || window.innerHeight);
      atualizarFixo();
    }, { threshold: 0 }).observe(ctaTopo);
    // r2 (medição a +30%): com a fonte grande o botão do topo nasce ABAIXO da dobra; um salto de rolagem que pula o botão inteiro
    // (fora → fora) não gera entrada no observador e a barra nunca ligava. A rolagem confere a geometria (1x por quadro).
    let conferindo = false;
    window.addEventListener("scroll", () => {
      if (conferindo) return;
      conferindo = true;
      window.requestAnimationFrame(() => {
        conferindo = false;
        const b = ctaTopo.getBoundingClientRect();
        if (!b.height) return; // sem layout (jsdom): manda o observador
        const saiu = b.bottom < 0 || b.top >= window.innerHeight;
        if (saiu !== topoSaiuPorCima) { topoSaiuPorCima = saiu; atualizarFixo(); }
      });
    }, { passive: true });
  }
}

/* ───────────────────────── 6. oferta: caixinha ───────────────────────── */
const caixinha = $<HTMLInputElement>("lp-caixinha");
const pagarTxt = $("lp-pagar-txt");
const ofertaAtual = (): OfertaLanding => ofertaEscolhida(brOferta, !!caixinha?.checked);
// r2 (oferta 5 / pix 1, v2): com o aviso "Esse código venceu…" ligado, o botão diz o que o aviso manda fazer
const atualizarBotao = () => { pagarTxt.textContent = V2 && avisoOferta ? `Gerar outro Pix · ${reais(VALOR_OFERTA[ofertaAtual()])}` : `Pagar ${reais(VALOR_OFERTA[ofertaAtual()])} no Pix`; };
caixinha?.addEventListener("change", () => { atualizarBotao(); evento("landing_caixinha", { marcada: caixinha.checked }); });
atualizarBotao();

/* ───────────────────────── 7–8. o Pix e o depois ───────────────────────── */
const salvar = (novo: Partial<EstadoLanding>) => {
  estado = { ...estado, ...novo, salvoEm: Date.now() };
  estadoHeap = estado;
  try { localStorage.setItem(CHAVE_ESTADO, JSON.stringify(estado)); } catch { /* fica no heap */ }
  // r3 (pix 2): o Pix vivo também no cookie (até vencer); pago/vencido/oferta tiram o cookie. 02/11 r1: nos 2 braços (era só no v2)
  if (estado.fase === "qr" && estado.pix) gravarPixVivo({ orderId: estado.pix.orderId, qrCode: estado.pix.qrCode, expiresAt: new Date(venceEm(estado.pix)).toISOString(), oferta: estado.pix.oferta, email: estado.emailPix ?? null });
  else if (estado.fase !== "gerando") esquecerPixVivo();
  render();
};
/* r3 (pix 2): o navegador do Instagram zera o localStorage com a página viva (~5 s depois da chegada). O heap segura a
 * página, mas uma recarga depois disso voltava pra oferta. A cada volta pra aba (e a cada render do v2) a chave é re-semeada. */
const reSemear = () => {
  // 06/11: com o A/B da /oferta ativo, o id zerado voltaria sorteado de novo (a pessoa contaria 2× e poderia trocar de braço)
  // 22/12 (revisor, MÉDIA): o mesmo no termômetro do /organizar — sem isto, quem viu R$ 19,90 recarregava e via R$ 27,90, com outro Pix
  if (LPO_ATIVO || w.__landing?.preco_org_termometro === true || BRACO_NATAL || TESTE_34 || ORG_STRIPE || STRIPE) fixarAparelho(aparelho); // ORG_STRIPE e STRIPE, a /oferta (30/12): sem o id, quem viu R$ 27,90 voltava como aparelho novo e podia ser sorteado pros R$ 34,90
  if (TESTE_34) { try { if (localStorage.getItem("lp-teste34") === null) localStorage.setItem("lp-teste34", "1"); } catch { /* sem storage */ } } // sem a marca, a volta em outra aba saía do teste e via o outro preço
  if (!V2 || (estado.fase !== "qr" && estado.fase !== "pago")) return; // só onde há dinheiro em jogo (a conta pronta já vive no marcador)
  try { if (localStorage.getItem(CHAVE_ESTADO) === null) localStorage.setItem(CHAVE_ESTADO, JSON.stringify(estado)); } catch { /* sem storage */ }
};
document.addEventListener("visibilitychange", reSemear);
window.addEventListener("pageshow", reSemear);
window.addEventListener("pagehide", reSemear);
// 30/12 (revisor, MÉDIA): se a aba morre sem avisar depois do apagamento (~5 s), nenhum dos três eventos roda. Só enquanto esta for a página viva.
if (ORG_STRIPE || STRIPE) { const dela = w.__landing; for (const t of [6000, 15000, 30000]) setTimeout(() => { if (w.__landing === dela) reSemear(); }, t); }

const card = $("lp-card");
const caixa = $("lp-pix");
/** 11/11 (/simples): a página é só a 1ª tela; o cartão toma o lugar dela quando sai da oferta (código, "Gerando…", QR, pago, conta,
 *  "Você já tem"). O CSS do <head> lê html[data-uma-cartao] (sem :has — WebView antiga). Fora do /simples isto nunca roda. */
const espelharUma = () => { if (UMA) document.documentElement.toggleAttribute("data-uma-cartao", card.dataset.fase !== "oferta"); };
if (UMA && "MutationObserver" in window) new MutationObserver(espelharUma).observe(card, { attributes: true, attributeFilter: ["data-fase"] });
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const ICO_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
const ICO_COPIAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>';
const ICO_PIX = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5.2" y="5.2" width="13.6" height="13.6" rx="3.2" transform="rotate(45 12 12)" fill="none" stroke="currentColor" stroke-width="2.2"/><rect x="9.6" y="9.6" width="4.8" height="4.8" rx="1" transform="rotate(45 12 12)" fill="currentColor"/></svg>';
const ICO_SETA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';

let copiado: boolean | null = null;
let erroPix: string | null = null;
/** 09/12 rodada 3 (crítica r2 oferta-pix-pos 3): o pedaço do checkout do /organizar não carregou (abrirStripeOrganizar) — o aviso vira o texto +
 *  o botão "Toque pra recarregar." (guarda o e-mail na aba e recarrega; o clique é delegado no document) */
const CHAVE_RECARGA_ORG = "organizar-recarregar-pagamento";
const ERRO_CHUNK_ORG = "Não deu pra abrir o pagamento.";
let erroChunkOrg = false;
function htmlErroPagar(msg: string): string {
  return erroChunkOrg && msg === ERRO_CHUNK_ORG
    ? `${esc(msg)} <button type="button" class="lp-erro-recarregar" data-recarregar-pagamento>Toque pra recarregar.</button>`
    : esc(msg);
}
let erroEmail: string | null = null;
let aviso: string | null = null;
let faseConta: "email" | "salvando" | "codigo" | "entrando" = "email";
let emailDigitado = "";
let codigoPago = ""; // r2 (pix 3): o código digitado depois de pagar (sobrevive ao re-render do erro)

/* ───────────────────────── 02/11: a MEDIÇÃO da tela do Pix, NOS DOIS BRAÇOS (AB_PIX) ─────────────────────────
 * A perda está em quem gera o Pix, abre o banco e volta sem pagar (27% de quem gera, 29/10–02/11). Pra saber POR QUE um braço
 * ganha (e não só se ganhou), cada pedido conta: quantas vezes saiu pro banco e quanto tempo ficou na tela antes (landing_pix_saiu),
 * a volta (landing_voltou — também por recarga, que antes era invisível), o toque em "Já paguei" e se já estava pago
 * (landing_pix_ja_paguei), a cópia pelo botão separada da automática (landing_pix_copiar_manual), se rolou a tela procurando algo
 * (landing_pix_rolou), e a saída de vez com o QR na tela (landing_pix_abandono, no pagehide — o evento() já é keepalive).
 * Nada disso muda o visual do braço atual. Nenhum evento leva e-mail, uid ou token. */
const CHAVE_SAIU = "landing-pix-saiu-v1";
const COOKIE_SAIU = "core_ln_saiu"; // 02/11 r1 (técnico): o Instagram zera localStorage E sessionStorage na volta do banco — a marca também num cookie curto (30 min)
let qrDesde = 0; // desde quando o QR está na tela (ou desde a última volta)
let qrDesde0 = 0; // desde quando o QR deste pedido apareceu NESTA página (pro s_total do abandono)
let pedidoNaTela: string | null = null;
let saidas = 0; // quantas vezes este pedido já saiu da tela (aba escondida)
let idasBanco = 0; // 02/11 r2 (técnico M2): voltas de ≥ 5 s (= landing_voltou) — o "foi ao banco" limpo, sem o esconder rápido nem a saída final
let saiuRegistrado = false; // o hidden e o pagehide disparam juntos: 1 saída por vez
const rolouPedidos = new Set<string>();
let rolouBase: number | null = null;
/* 02/11 r2 (persona M3 / técnico B7): a "rolou" só conta depois de um toque/roda/tecla DE VERDADE — o fim de uma rolagem suave longa, a
 * barra do Instagram recolhendo e o teclado fechando também mexem no scrollY (o evento aparecia sem a pessoa rolar). */
let rolouInteragiu = false;
for (const ev of ["touchstart", "wheel", "pointerdown", "keydown"]) window.addEventListener(ev, () => { rolouInteragiu = true; }, { passive: true });
const qrAbertoPedidos = new Set<string>(); // o QR dobrado está aberto (b)
const qrAbertoAvisado = new Set<string>(); // landing_pix_qr_aberto já saiu pra este pedido (1×)
/** o QR deste pedido acabou de entrar na tela (gerado agora, ou a página abriu com ele vivo) */
function marcarQrNaTela(orderId: string) {
  const agoraMs = Date.now();
  if (pedidoNaTela !== orderId) { pedidoNaTela = orderId; saidas = 0; qrDesde0 = agoraMs; }
  qrDesde = agoraMs; saiuRegistrado = false;
  // a rolagem programada até o cartão ainda pode estar correndo: a linha de base da "rolou" só vale depois dela (e de um toque real)
  rolouBase = null; rolouInteragiu = false;
  window.setTimeout(() => { if (pedidoNaTela === orderId && estado.fase === "qr") rolouBase = window.scrollY; }, 800);
}
/** a aba escondeu (foi pro banco, pro Instagram…) com o QR na tela e sem pagar. `via:"pagehide"` = a página está indo embora sem ter
 *  escondido antes (recarga/navegação): manda o evento mas NÃO conta como ida ao banco (02/11 r2, técnico M2) */
function registrarSaida(via: "aba" | "pagehide") {
  if (estado.fase !== "qr" || !estado.pix || saiuRegistrado) return;
  if (pedidoNaTela !== estado.pix.orderId) marcarQrNaTela(estado.pix.orderId); // (zera saiuRegistrado — por isso a marca vem DEPOIS)
  saiuRegistrado = true; // crítico de completude 02/11: antes vinha antes do marcarQrNaTela e o pagehide da mesma saída mandava um 2º landing_pix_saiu
  if (via === "aba") saidas += 1;
  evento("landing_pix_saiu", { s_na_tela: Math.round((Date.now() - qrDesde) / 1000), vez: via === "aba" ? saidas : saidas + 1, via, order_id: estado.pix.orderId });
  // pra enxergar a volta por RECARGA (o Instagram recarrega a aba): a marca sobrevive no sessionStorage e no localStorage (+ cookie)
  // `cop`: o código já foi copiado (o b não volta a dizer "Copie o código" na recarga); `idas`: voltas de ≥ 5 s até aqui
  const marca = JSON.stringify({ order: estado.pix.orderId, em: Date.now(), saidas, idas: idasBanco, cop: copiado === true, desde: qrDesde0 });
  ss(CHAVE_SAIU, marca);
  try { localStorage.setItem(CHAVE_SAIU, marca); } catch { /* noop */ }
  gravarCookie(COOKIE_SAIU, marca, 30 * 60);
}
function lerSaida(): { order: string; em: number; saidas: number; idas?: number; cop?: boolean; desde?: number } | null {
  let bruto: string | null = ss(CHAVE_SAIU);
  if (!bruto) { try { bruto = localStorage.getItem(CHAVE_SAIU); } catch { bruto = null; } }
  if (!bruto) bruto = lerCookie(COOKIE_SAIU);
  try { const m = bruto ? JSON.parse(bruto) : null; return m && typeof m.order === "string" && typeof m.em === "number" ? m : null; } catch { return null; }
}
function esquecerSaida() { try { sessionStorage.removeItem(CHAVE_SAIU); } catch { /* noop */ } try { localStorage.removeItem(CHAVE_SAIU); } catch { /* noop */ } gravarCookie(COOKIE_SAIU, "", 0); }
window.addEventListener("scroll", () => {
  if (rolouBase === null || !rolouInteragiu || estado.fase !== "qr" || !estado.pix || rolouPedidos.has(estado.pix.orderId)) return;
  if (Math.abs(window.scrollY - rolouBase) < 40) return;
  rolouPedidos.add(estado.pix.orderId);
  evento("landing_pix_rolou", { order_id: estado.pix.orderId });
}, { passive: true });

/* ── 02/11: o estado do braço b (só visual; a conferência, o relógio e o "Já paguei" são os mesmos) ── */
/** a pessoa voltou do banco (≥ 5 s fora, ou por recarga) com este pedido ainda sem pagar: o cartão mostra o bloco "De volta?" */
let voltaVista: string | null = null;
/** 02/11 r2 (persona M2): como ela voltou — por recarga o título reconhece a volta ("De volta? Se já pagou…") */
let voltaVia: "aba" | "recarga" = "aba";
/** tocou "Já paguei" e o banco ainda não confirmou: "Conferindo com o banco…" por até 2,5 min, depois volta a "Esperando o Pix" com o aviso */
let conferindoDesde: number | null = null;
let conferindoTimer: number | null = null;
const CONFERINDO_MS = 150_000;
let motivoDado: string | null = null;


/* ── simulação (dev) ── */
const CODIGO_SIMULADO = "00020101021226870014br.gov.bcb.pix2565qrcode.exemplo.com/pix/v2/SIMULACAO-SEM-COBRANCA-CORE52040000530398654052790" + "5802BR5904CORE6009SAO PAULO62070503***6304ABCD";
const espera = (ms: number) => new Promise((ok) => window.setTimeout(ok, ms));

/** Copiar NO TOQUE (o navegador só deixa copiar dentro do gesto): ClipboardItem com promessa (Safari/Chrome); senão, writeText depois. */
function copiarNoToque(codigo: Promise<string>): Promise<{ ok: boolean; via: string }> {
  try {
    const CI = (window as unknown as { ClipboardItem?: new (i: Record<string, Promise<Blob>>) => unknown }).ClipboardItem;
    if (CI && navigator.clipboard?.write) {
      const blob = codigo.then((t) => new Blob([t], { type: "text/plain" }));
      void blob.catch(() => null); // r2 (visitante-frio 3): quando não há Pix ("já tem conta"), a promessa rejeita — o ClipboardItem não conta como handler e o console acusava "Error: sem pix"
      const item = new CI({ "text/plain": blob });
      return navigator.clipboard.write([item as ClipboardItem]).then(() => ({ ok: true, via: "item" }), () => copiarTexto(codigo).then((ok) => ({ ok, via: "texto" })));
    }
  } catch { /* plano B */ }
  return copiarTexto(codigo).then((ok) => ({ ok, via: "texto" }));
}
async function copiarTexto(c: Promise<string> | string): Promise<boolean> {
  let t = "";
  try { t = await c; } catch { return false; }
  try { await navigator.clipboard.writeText(t); return true; } catch { /* plano C */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = t; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select(); const ok = document.execCommand("copy"); ta.remove(); return ok;
  } catch { return false; }
}

/* ── 29/10: o e-mail ANTES do Pix (braço "email") ── */
const campoAntes = document.getElementById("lp-email-antes") as HTMLInputElement | null;
const erroAntesEl = document.getElementById("lp-email-antes-erro");
const sugestaoEl = document.getElementById("lp-email-antes-sugestao") as HTMLButtonElement | null;
/** e-mail que já tem conta: a pessoa entra com o código ANTES do Pix (nada pago ainda) */
let antes: { fase: "codigo" | "entrando"; email: string; erro: string | null } | null = null;
/** 09/12 rodada 4: o e-mail com cara de domínio trocado que já segurou 1 toque em Pagar (o 2º toque com ele segue) */
let emailSegurado: string | null = null;
/** 09/12 (conferência final, BAIXA): o e-mail em que ela já insistiu não segura de novo NESTA página — fechou a camada no X e tocou em Pagar de
 *  novo com o mesmo e-mail = abre direto (antes segurava outra vez: 1 toque a mais e outro "segurou" contado). Outra aba = página nova. */
const emailsInsistidos = new Set<string>();
let codigoAntes = "";
/* 08/11 (checkout novo do /organizar, CHECKOUT_ORG_V2): com a camada aberta, o campo de e-mail, o erro e a sugestão são os DELA (#cko-email,
 * #cko-email-erro, #cko-sug); fechada (e sempre com a chave off), os do cartão de hoje. Mesmas regras, mesmas mensagens, mesmos eventos. */
const campoEmailAgora = (): HTMLInputElement | null => (ckoAberto() ? document.getElementById("cko-email") as HTMLInputElement | null : campoAntes);
const erroEmailAgora = (): HTMLElement | null => (ckoAberto() ? document.getElementById("cko-email-erro") : erroAntesEl);
const sugestaoAgora = (): HTMLButtonElement | null => (ckoAberto() ? document.getElementById("cko-sug") as HTMLButtonElement | null : sugestaoEl);

function mostrarErroAntes(msg: string | null) {
  const erroEl = erroEmailAgora(), campo = campoEmailAgora();
  if (!erroEl || !campo) return;
  erroEl.textContent = msg ?? "";
  erroEl.hidden = !msg;
  if (msg) campo.setAttribute("aria-invalid", "true"); else campo.removeAttribute("aria-invalid");
}
function atualizarSugestao() {
  const sugEl = sugestaoAgora(), campo = campoEmailAgora();
  if (!sugEl || !campo) return;
  const s = sugestaoDeEmail(campo.value);
  sugEl.hidden = !s;
  if (s && sugEl.dataset.v === s) return; // igual: não reescreve (o blur do próprio toque na sugestão trocava o <b> debaixo do dedo e o clique sumia)
  sugEl.dataset.v = s ?? "";
  sugEl.innerHTML = s ? `Você quis dizer <b>${esc(s)}</b>?` : "";
}

type FalhaEmail = { existe: true } | { erro: string; motivo: string };
type PassoEmail = { ok: true; via: string } | FalhaEmail;
type Gerado = PixLanding | { jaTem: true; via: string } | { erro: string; onde: string };

/** o e-mail do campo → a sessão que vai pagar (simulado: "+existe"/"+jatem" = e-mail com conta; "+falha" = erro) */
function passoDoEmail(email: string): Promise<PassoEmail> {
  if (SIMULADO) {
    return espera(450).then(() => (/\+(existe|jatem)@/.test(email) ? { existe: true as const }
      : /\+falha@/.test(email) ? { erro: "Não consegui salvar seu e-mail agora. Tenta de novo em alguns segundos.", motivo: "falhou" }
        : { ok: true as const, via: "nova" }));
  }
  return pg().then((m) => m.emailAntesDoPix(email)).catch(() => ({ erro: "Não consegui salvar seu e-mail agora. Tenta de novo em alguns segundos.", motivo: "falhou" }));
}
function passoDoCodigo(email: string, codigo: string): Promise<PassoEmail> {
  if (SIMULADO) return espera(500).then(() => (codigo.trim() === "12345678" ? { ok: true as const, via: "codigo" } : { erro: "Código errado ou vencido. Confere no seu e-mail.", motivo: "codigo_errado" }));
  return pg().then((m) => m.entrarAntesDoPix(email, codigo)).catch(() => ({ erro: "Não consegui entrar agora. Tenta de novo em alguns segundos.", motivo: "falhou" }));
}
function criarPix(oferta: OfertaLanding, emailConhecido: string | null): Promise<Gerado> {
  if (SIMULADO) {
    return espera(700).then(() => (w.__landingSimularJaTem || /\+jatem@/.test(emailConhecido ?? "")
      ? { jaTem: true as const, via: "servidor" }
      : { orderId: `simulado-${Date.now().toString(36)}`, qrCode: CODIGO_SIMULADO, qrCodeBase64: null, expiresAt: null, criadoEm: Date.now(), oferta }));
  }
  return pg().then((m) => m.gerarPix(oferta, URL_DE_CHEGADA, emailConhecido, contextoAtribuicao())).catch((e) => ({ erro: "Não consegui gerar o Pix agora. Tenta de novo em alguns segundos.", onde: String(e).slice(0, 120) }));
}
async function mandarCodigo(email: string): Promise<boolean> {
  if (SIMULADO) { await espera(300); return true; }
  return pg().then((m) => m.pedirCodigo(email)).catch(() => false);
}

/**
 * O toque em pagar. Braço "livre": igual a sempre (Pix na hora). Braço "email": o e-mail do campo (ou o código, quando o
 * e-mail já tinha conta) vem antes, NA MESMA promessa — o código do Pix ainda vai pra área de transferência no toque.
 */
async function gerar(comCodigo: string | null = null): Promise<void> {
  if (estado.fase === "gerando" || antes?.fase === "entrando") return;
  const oferta = ofertaAtual();
  if (!SIMULADO && !PIX_REAL) {
    erroPix = "O pagamento por esta página ainda não está ligado.";
    evento("landing_erro", { onde: "pix_desligado" });
    render();
    return;
  }
  let emailAntes: string | null = null;
  if (brCheckout === "email") {
    if (antes && comCodigo !== null) emailAntes = antes.email;
    else {
      const ch = checarEmailAntes(campoEmailAgora()?.value ?? "");
      if ("motivo" in ch) {
        // r2 (oferta 4, v2): o rótulo do campo já diz "é por onde você entra no CORE" — o erro do vazio não repete a frase (1 linha)
        // 08/11: na camada do checkout novo o rótulo é o mesmo nos 2 braços do AB_LP — a mesma frase curta nos 2
        mostrarErroAntes((V2 || ckoAberto()) && ch.motivo === "vazio" ? "Falta o seu e-mail pra gerar o Pix." : ch.msg);
        evento("landing_email_antes_erro", { motivo: ch.motivo });
        if (ch.motivo === "final") atualizarSugestao(); // 26/12: ".comg" não segue; o "Você quis dizer…?" embaixo do campo corrige num toque
        try { campoEmailAgora()?.focus(); } catch { /* noop */ }
        return;
      }
      emailAntes = ch.email;
      mostrarErroAntes(null);
      // 09/12 rodada 4 (crítica r3 visitante-frio 1, em toda visita): domínio com cara de trocado ("@gmial.com") no 1º toque em Pagar ou no
      // "Ir" do teclado → a sugestão aparece onde ela vê (o teclado fecha, logo acima do botão) e o pagamento NÃO abre nesse toque. Antes a
      // camada abria por cima da sugestão com "Seu acesso chega em …@gmial.com" (o caminho do "paguei e não entrei"). O 2º toque com o MESMO
      // e-mail segue com o que ela digitou. Nada de e-mail no evento.
      const sg = sugestaoDeEmail(emailAntes);
      if (sg && sg !== emailAntes && emailSegurado !== emailAntes && !emailsInsistidos.has(emailAntes)) {
        emailSegurado = emailAntes;
        atualizarSugestao();
        try { campoEmailAgora()?.blur(); } catch { /* noop */ }
        const s = sugestaoAgora();
        if (s && !s.hidden) { try { s.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch { /* jsdom */ } }
        evento("landing_email_sugestao", { etapa: "segurou" });
        return;
      }
      if (sg && emailSegurado === emailAntes) { evento("landing_email_sugestao", { aceitou: false }); emailsInsistidos.add(emailAntes); } // insistiu no que digitou
      emailSegurado = null;
    }
  }
  // 22/11 (ORGANIZAR_STRIPE): com o e-mail já conferido no cartão (o mesmo campo, o mesmo erro, a mesma sugestão de hoje), o pagamento é o
  // checkout Stripe em tela cheia JÁ com o e-mail — a pessoa só escolhe Pix (marcado) ou cartão. Nada de pedir o e-mail 2×.
  if (ORG_STRIPE && comCodigo === null) {
    evento("landing_cta", { onde: "pagar", oferta });
    if (emailAntes) evento("landing_email_antes_ok", { via: "stripe" });
    abrirStripeOrganizar(emailAntes);
    return;
  }
  erroPix = null; copiado = null; avisoOferta = null;
  voltaVista = null; motivoDado = null; sairDoConferindo(); // 02/11 (b): um Pix novo começa limpo
  const anteriores = estado.pix && venceEm(estado.pix) > Date.now() ? [...estado.anteriores, estado.pix] : estado.anteriores;
  let t0 = Date.now();
  if (antes && comCodigo !== null) { antes = { ...antes, fase: "entrando", erro: null }; render(); }
  // Guarda o e-mail validado ANTES de importar o pagamento: uma recarga para
  // recuperar um chunk antigo volta à oferta preenchida, sem gerar outro Pix.
  else { salvar({ fase: "gerando", anteriores, ...(emailAntes ? { emailPix: emailAntes } : {}) }); if (!ckoAberto()) rolarAte(card, "start"); } // 08/11: com a camada aberta a página está travada por baixo
  evento("landing_cta", { onde: comCodigo !== null ? "pagar_codigo" : "pagar", oferta });
  const emailConhecido = emailAntes ?? estado.email ?? estado.emailPix ?? lerCompra()?.email ?? null;
  const passo: Promise<PassoEmail> = emailAntes === null ? Promise.resolve({ ok: true as const, via: "livre" })
    : comCodigo !== null ? passoDoCodigo(emailAntes, comCodigo) : passoDoEmail(emailAntes);
  const pedido: Promise<Gerado | FalhaEmail> = passo.then<Gerado | FalhaEmail>((p) => {
    if (!("ok" in p)) return p;
    if (emailAntes !== null) evento("landing_email_antes_ok", { via: p.via });
    if (antes) { antes = null; salvar({ fase: "gerando", anteriores }); if (!ckoAberto()) rolarAte(card, "start"); t0 = Date.now(); }
    return criarPix(oferta, emailConhecido);
  });
  // o código vai pra área de transferência AINDA no toque (a promessa resolve quando o QR chegar)
  const copia = copiarNoToque(pedido.then((p) => ("qrCode" in p ? p.qrCode : Promise.reject(new Error("sem pix")))));
  const r = await pedido;
  if ("existe" in r) {
    // 29/10: o e-mail já tem conta → código do e-mail ANTES do Pix (nada pago: entrar na conta dela é seguro)
    void copia.catch(() => null);
    if (!emailAntes) { salvar({ fase: "oferta" }); return; }
    const foi = await mandarCodigo(emailAntes);
    evento("landing_email_antes_erro", { motivo: foi ? "tem_conta" : "codigo_nao_enviado" });
    antes = { fase: "codigo", email: emailAntes, erro: foi ? null : "Não consegui mandar o código agora. Toque em “Mandar de novo”." };
    codigoAntes = "";
    salvar({ fase: "oferta" });
    if (!ckoAberto()) rolarAte(card, "start"); // 08/11: na camada, o código aparece nela
    return;
  }
  if ("motivo" in r) {
    void copia.catch(() => null);
    evento("landing_email_antes_erro", { motivo: r.motivo });
    if (antes) { antes = { ...antes, fase: "codigo", erro: r.erro }; render(); return; }
    salvar({ fase: "oferta" });
    mostrarErroAntes(r.erro);
    return;
  }
  // a animação "Gerando o seu Pix…" dura pelo menos 1,2 s (dá tempo de ler; o Pix rápido não pisca)
  const falta = 1200 - (Date.now() - t0);
  if (falta > 0) await espera(falta);
  if ("jaTem" in r) {
    // 29/10: o servidor diz que esta pessoa JÁ tem o CORE pra sempre — nada de Pix novo
    void copia.catch(() => null);
    mostrarJaTem("servidor", emailAntes);
    return;
  }
  if ("erro" in r) {
    erroPix = r.erro;
    evento("landing_erro", { onde: "pix_create", msg: r.onde });
    salvar({ fase: "oferta" });
    return;
  }
  const c = await copia;
  copiado = c.ok;
  salvar({ fase: "qr", pix: r, ...(emailAntes ? { emailPix: emailAntes } : {}) });
  marcarQrNaTela(r.orderId); esquecerSaida();
  evento("landing_pix_gerado", { oferta, valor: VALOR_OFERTA[oferta], order_id: r.orderId, simulado: SIMULADO, email_antes: !!emailAntes });
  evento("landing_pix_copiado", { ok: c.ok, via: c.via, auto: true, order_id: r.orderId });
  pixel("InitiateCheckout", { value: VALOR_OFERTA[oferta], currency: "BRL", content_name: oferta }, `ic-${r.orderId}`);
  conferirEmLoop();
}

if (brCheckout === "email" && campoAntes) {
  if (estado.emailPix && !campoAntes.value) campoAntes.value = estado.emailPix;
  campoAntes.addEventListener("input", () => { mostrarErroAntes(null); if (sugestaoEl && !sugestaoEl.hidden) atualizarSugestao(); });
  campoAntes.addEventListener("blur", atualizarSugestao);
  campoAntes.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); void gerar(); } });
  sugestaoEl?.addEventListener("click", () => {
    const v = sugestaoEl.dataset.v;
    if (!v) return;
    campoAntes.value = v;
    mostrarErroAntes(null);
    atualizarSugestao();
    evento("landing_email_antes_sugestao", {});
    if (emailSegurado) { emailSegurado = null; evento("landing_email_sugestao", { aceitou: true }); } // rodada 4: o toque segurado deu certo
  });
}

/* confirmação: a cada 3 s + na volta da aba (o banco) — reveza com os QRs anteriores ainda vivos */
let loop: number | null = null;
let vez = 0;
let conferindoPromessa: Promise<boolean> | null = null;
/** 02/11 r1 (técnico): com uma conferência em voo (o loop de 3 s), o "Já paguei" ESPERA a resposta dela em vez de receber `false` na hora
 * (a corrida mandava resultado:"nao" pra quem já estava pago e, no b, jogava a pessoa no "Conferindo com o banco…" sem precisar) */
function conferirUmaVez(): Promise<boolean> {
  if (!estado.pix || estado.fase !== "qr") return Promise.resolve(false);
  if (conferindoPromessa) return conferindoPromessa;
  if (SIMULADO) return Promise.resolve(false); // simulado: só o "Já paguei" (ou __landingSimular.pagar) confirma
  const alvoPix = estado.pix;
  conferindoPromessa = (async () => {
    try {
      const vivos = estado.anteriores.filter((a) => venceEm(a) > Date.now());
      const fila: PixLanding[] = vivos.length ? vivos.flatMap((v) => [alvoPix, v]) : [alvoPix];
      const alvo = fila[vez++ % fila.length];
      const m = await pg();
      if (await m.conferirPix(alvo, URL_DE_CHEGADA)) { pago(alvo); return true; }
    } catch { /* tenta de novo */ } finally { conferindoPromessa = null; }
    return false;
  })();
  return conferindoPromessa;
}
function conferirEmLoop() {
  if (loop) window.clearTimeout(loop);
  const passo = async () => {
    if (estado.fase !== "qr") return;
    await conferirUmaVez();
    // 09/12 rodada 3 (crítica r2 técnico 4, o gate que pisca): a página pode ter sumido durante o await (no jsdom desmontado, o laço de uma página
    // velha acusava "window is not defined" e a rodada saía com erro com todos os testes verdes). No navegador o window sempre existe.
    if (estado.fase === "qr" && typeof window !== "undefined") loop = window.setTimeout(passo, 3000);
  };
  loop = window.setTimeout(passo, 3000);
}
const aoVoltar = () => { if (document.visibilityState === "visible" && estado.fase === "qr") void conferirUmaVez(); };
document.addEventListener("visibilitychange", aoVoltar);
window.addEventListener("pageshow", aoVoltar);

/* r1 (pix 3, v2): o Pix que acabou de vencer segue sendo conferido a cada 5 s por até 10 min (o banco pode confirmar depois do relógio) */
let loopVencido: number | null = null;
function conferirVencidoEmLoop() {
  if (!V2 || SIMULADO) return;
  if (loopVencido) window.clearTimeout(loopVencido);
  const passo = async () => {
    const p = vencido;
    if (!p || estado.fase === "pago" || estado.fase === "conta" || jaTem) return;
    if (Date.now() - venceEm(p) > JANELA_VENCIDO_MS) { vencido = null; return; }
    try {
      const m = await pg(false);
      if (await m.conferirPix(p, URL_DE_CHEGADA)) { vencido = null; avisoOferta = null; pago(p); return; }
    } catch { /* tenta de novo */ }
    if (vencido === p) loopVencido = window.setTimeout(passo, 5000);
  };
  loopVencido = window.setTimeout(passo, 2000);
}

function pago(p: PixLanding) {
  if (estado.fase === "pago" || estado.fase === "conta") return;
  if (loop) window.clearTimeout(loop);
  if (loopVencido) window.clearTimeout(loopVencido);
  vencido = null; avisoOferta = null;
  aviso = null; // 02/11 r1 (persona): "Ainda não chegou. Confere no app do banco…" sobrevivia até "Sua conta está pronta" (nos 2 braços)
  sairDoConferindo(); voltaVista = null; esquecerSaida(); // 02/11 (b)
  evento("landing_pix_pago", { oferta: p.oferta, valor: VALOR_OFERTA[p.oferta], order_id: p.orderId, simulado: SIMULADO });
  marcarCompra({ oferta: p.oferta, email: estado.emailPix }); // 29/10: sobrevive ao localStorage zerado (cookie)
  if (U2027) void carregarPos().catch(() => null); // 31/10: o módulo do 2027 (01/11: ou do presente) chega antes da conta pronta (sem tela em branco)
  u27Antes = U2027 && !!estado.emailPix; // 31/10 (o "glitch"): com o e-mail já dado, a oferta entra direto (sem o cartão "pago")
  salvar({ fase: "pago", pago: p, anteriores: [] });
  rolarAte(card, "start");
  // deu o e-mail na tela do QR (ou pagou logada): segue sozinho pra conta
  if (estado.emailPix) void prontoComEmail(estado.emailPix, "pix");
  else if (!SIMULADO) void pg().then((m) => m.emailDaSessaoAtual()).then((e) => { if (e) void prontoComEmail(e, "ja_logada"); }).catch(() => null);
}
w.__landingSimular = {
  pagar: () => { if (SIMULADO && estado.pix && estado.fase === "qr") pago(estado.pix); },
  pagarU2027: () => { if (SIMULADO) u27?.simularPago(); }, // 31/10: o Pix do 2027 simulado
};

/** 02/11 (b): sai do "Conferindo com o banco…" (pagou, venceu, Pix novo, ou os 2,5 min acabaram) */
function sairDoConferindo() {
  conferindoDesde = null;
  if (conferindoTimer) { window.clearTimeout(conferindoTimer); conferindoTimer = null; }
}
const avisoNaoChegou = () => (estado.pix?.doEmail
  ? "Se você já pagou, o acesso chega no seu e-mail em instantes."
  : "Ainda não chegou. Confere no app do banco — quando cair, esta tela muda sozinha.");
async function jaPaguei() {
  evento("landing_cta", { onde: "ja_paguei" });
  const pedido = estado.pix?.orderId ?? null;
  let ok: boolean;
  if (SIMULADO) { await espera(600); ok = !w.__landingSimularPixNaoCaiu; if (ok && estado.pix) pago(estado.pix); }
  else ok = await conferirUmaVez();
  // 02/11 (medição, nos 2 braços): quantos "Já paguei" estavam mesmo pagos (a página não sabia) × quantos não (landing_cta fica: os painéis dependem dele)
  evento("landing_pix_ja_paguei", { order_id: pedido, resultado: ok ? "pago" : "nao" });
  if (ok) return;
  if (PIXB && estado.fase === "qr") {
    // b: "Conferindo com o banco… pode fechar esta página" (10% das confirmações levam 10+ min); depois de 2,5 min sem pago, o aviso de hoje
    aviso = null;
    sairDoConferindo();
    conferindoDesde = Date.now();
    conferindoTimer = window.setTimeout(() => { if (conferindoDesde === null || estado.fase !== "qr") return; sairDoConferindo(); aviso = avisoNaoChegou(); render(); }, CONFERINDO_MS);
    render();
    return;
  }
  aviso = avisoNaoChegou();
  render();
}

async function salvarEmailPix(email: string) {
  const limpo = email.trim().toLowerCase();
  if (!EMAIL_OK.test(limpo) || !estado.pix) return;
  let via: string | null = null;
  erroEmail = null;
  if (SIMULADO) {
    await espera(400);
    if (limpo.includes("+jatem")) { evento("landing_email_pix", { ok: false, via: "ja_tem" }); mostrarJaTem("email_pix", limpo); return; }
    via = limpo.includes("+existe") ? "destino" : "conta";
  } else {
    const r = await pg().then((m) => m.salvarEmailDoPix(estado.pix!, limpo)).catch(() => ({ erro: "Não consegui salvar agora." }));
    if ("jaTem" in r) { evento("landing_email_pix", { ok: false, via: "ja_tem" }); mostrarJaTem("email_pix", limpo); return; }
    if ("via" in r) via = r.via; else erroEmail = r.erro;
  }
  evento("landing_email_pix", { ok: !!via, via });
  if (via) salvar({ emailPix: limpo }); else render();
}

async function prontoComEmail(email: string, via: string) {
  const p = estado.pago;
  if (!p) return;
  if (SIMULADO && SIM_CONTA_MS) await espera(SIM_CONTA_MS);
  if (!SIMULADO) {
    try { await (await pg()).finalizarConta(p.orderId, { attr: atrib, braco_titulo: brTitulo, braco_oferta: brOferta, braco_checkout: brCheckout, braco_lp: brLp, ...(BRACO_CKO ? { braco_cko: BRACO_CKO } : {}), oferta: p.oferta, ...contextoAtribuicao() }); } catch { /* o e-mail é extra */ }
  }
  // 31/10: a conta FINAL está pronta (a sessão já é a dela — código do e-mail + pix-vincular já passaram): o 2027 aparece no
  // render da "conta" e o Pix dele é pré-aquecido ali (./upsell-2027.ts) — depois do e-mail, nunca antes
  if (U2027) { try { await carregarPos(); } catch { /* sem o módulo: a conta pronta de sempre */ } }
  evento("landing_email", { via });
  marcarCompra({ oferta: p.oferta, email });
  salvar({ fase: "conta", email });
  avisarContaU27?.(); // 31/10: o Pix do 2027 (pré-aquecido na oferta antecipada) pode ser gerado agora
}

async function criarConta(email: string) {
  const limpo = email.trim().toLowerCase();
  if (!EMAIL_OK.test(limpo)) { erroEmail = "Esse e-mail parece errado. Confere e tenta de novo."; render(); return; }
  emailDigitado = limpo; erroEmail = null; faseConta = "salvando"; codigoPago = ""; render();
  if (SIMULADO) {
    await espera(700);
    if (limpo.includes("+existe")) { faseConta = "codigo"; render(); return; }
    faseConta = "email"; await prontoComEmail(limpo, "nova"); return;
  }
  const m = await pg();
  // pagou com o e-mail de destino (conta que já existia) → o servidor já levou a compra; aqui entra com o código
  const r = await m.criarConta(limpo);
  if (r.ok === true) { faseConta = "email"; await prontoComEmail(limpo, "nova"); return; }
  if ("existe" in r) {
    evento("landing_email", { via: "existe" });
    const foi = await m.pedirCodigo(limpo);
    faseConta = "codigo";
    if (!foi) erroEmail = "Não consegui mandar o código agora. Tenta de novo em alguns segundos.";
    render(); return;
  }
  faseConta = "email"; erroEmail = r.erro; render();
}

async function entrarComCodigo(codigo: string) {
  faseConta = "entrando"; erroEmail = null; render();
  if (SIMULADO) {
    await espera(600);
    if (codigo.trim() !== "12345678") { faseConta = "codigo"; erroEmail = "Código errado. Confere no seu e-mail."; render(); return; }
    faseConta = "email"; await prontoComEmail(emailDigitado, "codigo"); return;
  }
  const r = await (await pg()).entrarComCodigo(emailDigitado, codigo);
  if (!r.ok) { faseConta = "codigo"; erroEmail = "Código errado ou vencido. Confere no seu e-mail."; render(); return; }
  aviso = r.aviso ?? null;
  faseConta = "email"; await prontoComEmail(emailDigitado, "codigo");
}

/* ── o QR (a imagem da Asaas; no simulado/sem imagem, desenhado aqui — só baixa nesse caso) ── */
async function desenharQr(alvo: HTMLElement, p: Pick<PixLanding, "qrCode" | "qrCodeBase64">) {
  if (p.qrCodeBase64) { alvo.innerHTML = `<img alt="QR code do Pix" width="116" height="116" src="${esc(p.qrCodeBase64)}" />`; return; }
  try {
    const [{ createElement }, { createRoot }, { QRCodeSVG }] = await Promise.all([import("react"), import("react-dom/client"), import("qrcode.react")]);
    createRoot(alvo).render(createElement(QRCodeSVG, { value: p.qrCode, size: 116, level: "M" }));
  } catch { /* sem QR desenhado: o código copia-e-cola continua */ }
}

let relogio: number | null = null;
/* ── v3 (v2): o miolo da "conta pronta" — e-mail em caixa, selos das lojas primeiro (48 px), site secundário (no computador, principal),
 * como entrar (sem senha: código por e-mail — a pessoa nunca criou senha), 1º passo, contato. Usado na conta pronta E no "Você já tem o CORE"
 * (crítica r1 pix 9: quem voltava depois de comprar via o desenho antigo). ── */
function miolContaV2(email: string): string {
  // r2 (pix 6): sem target=_blank — dentro do navegador do Instagram (WKWebView) um _blank pode não abrir nada; a página já está em "conta" (nada a perder ao navegar na mesma aba)
  const selos = `<div class="lp2-selos lp-selos"><a href="${URL_APP_STORE}" data-loja="ios"><img src="/selos/app-store.svg" alt="Baixar na App Store" width="144" height="48" /></a><a href="${esc(urlPlay("landing"))}" data-loja="android"><img src="/selos/google-play.png" alt="Disponível no Google Play" width="124" height="48" /></a></div>`;
  const site = `<div class="lp-form"><button type="button" class="${plataforma === "web" ? "lp-cta" : "lp2-btn2"}" id="lp-abrir">${plataforma === "web" ? `Abrir meu CORE ${ICO_SETA}` : "Ou abrir no site agora"}</button></div>`;
  return `
        ${email ? `<div class="lp2-email-caixa">${esc(email)}</div>` : ""}
        ${plataforma === "web" ? site + selos : selos + site}
        <p class="lp2-como-entrar">Pra entrar, toque em <b>Receber código</b>: ele chega ${email ? "neste e-mail" : "no seu e-mail"}. Os passos também vão por e-mail.</p>
        <div class="lp2-passo1"><b>1º passo:</b> anote o que entra e o que sai. O CORE mostra quanto você pode gastar hoje.</div>
        <p class="lp2-duvida-contato">Dúvida? contato@coreaplicativo.com.br</p>`;
}
/* 01/11 (dono: "o pessoal não lê… ela não clica em entrar"): o pós-compra dizia "entre com este e-mail" mas nunca QUAL
 * botão tocar no app — e o botão grande da 1ª tela do app é "Começar", que cria conta nova vazia. Das compradoras de
 * 25–31/10, 24% sumiram depois dos primeiros 15 min. Aqui o rodapé do app desenhado: errado apagado, certo circulado. */
function comoEntrarNoApp(email: string): string {
  return `<div class="lp-ce" data-testid="landing-como-entrar-app">
            <span class="lp-ce-tit">No app, toque aqui 👇</span>
            <div class="lp-ce-app" role="img" aria-label="No app, toque em Já tenho conta? Entrar, e não em Começar">
              <div class="lp-ce-comecar">Começar<span class="lp-ce-nao">✕ não é aqui</span></div>
              <div class="lp-ce-entrar">Já tenho conta? <span>Entrar</span></div>
              <div class="lp-ce-sim">✓ é aqui</div>
            </div>
            <p>Depois digite ${email ? `<strong>${esc(email)}</strong>` : "o e-mail da compra"} e o código de 8 números que chega nele. Sem senha, sem pagar de novo.</p>
          </div>`;
}
/** 29/10: o cartão "Você já tem o CORE" (a mesma cara da "Sua conta está pronta") no lugar da oferta. */
function renderJaTem(m: MarcaCompra) {
  card.dataset.fase = "conta";
  // crítica r1: quem saiu do 2027 pelo link do e-mail não lê "OFERTA ESPECIAL · HOJE" em cima do "Você já tem o CORE"
  if (jaTemDoLink) card.setAttribute("data-u27-link", ""); else card.removeAttribute("data-u27-link");
  const email = m.email ?? "";
  if (V2) {
    caixa.innerHTML = `
      <div class="lp-pago" data-testid="landing-ja-tem">
        <div class="lp-pago-check">${ICO_CHECK}</div>
        <h3>Você já tem o CORE</h3>
        <p>${email ? `Seu CORE já está liberado. ${plataforma === "web" ? "Entre com este e-mail, aqui ou no app:" : "Baixe o app e entre com este e-mail:"}` : "Seu CORE já está liberado. Entre com o e-mail que você usou na compra."}</p>
        ${miolContaV2(email)}
        ${jaTemDoLink ? "" : '<div class="lp-links"><button type="button" class="lp-link" id="lp-nao-fui-eu">Não fui eu que comprei</button></div>'}
      </div>`;
  } else caixa.innerHTML = `
      <div class="lp-pago" data-testid="landing-ja-tem">
        <div class="lp-pago-check">${ICO_CHECK}</div>
        <h3>Você já tem o CORE</h3>
        <p>${email ? `Seu CORE já está liberado. Entre com <b>${esc(email)}</b>.` : "Seu CORE já está liberado. Entre com o e-mail que você usou na compra."}</p>
        <div class="lp-form"><button type="button" class="lp-cta" id="lp-abrir">Abrir meu CORE ${ICO_SETA}</button></div>
        <div class="lp-loja-bloco">
          <b>Seu CORE também no celular</b>
          <p>Baixe na App Store ou Google Play e entre com ${email ? `este e-mail: <strong>${esc(email)}</strong>` : "o mesmo e-mail"}</p>
          <div class="lp-selos"><a href="${URL_APP_STORE}" target="_blank" rel="noopener" data-loja="ios"><img src="/selos/app-store.svg" alt="Baixar na App Store" width="120" height="40" /></a><a href="${esc(urlPlay("landing"))}" target="_blank" rel="noopener" data-loja="android"><img src="/selos/google-play.png" alt="Disponível no Google Play" width="103" height="40" /></a></div>
          ${comoEntrarNoApp(email)}
        </div>
        ${jaTemDoLink ? "" : '<div class="lp-links"><button type="button" class="lp-link" id="lp-nao-fui-eu">Não fui eu que comprei</button></div>'}
      </div>`;
  $("lp-abrir").addEventListener("click", () => { evento("landing_abrir_core", { via: "ja_tem" }); location.href = "/home"; });
  caixa.querySelectorAll<HTMLAnchorElement>("a[data-loja]").forEach((a) => a.addEventListener("click", () => evento("landing_loja", { loja: a.dataset.loja, onde: "ja_tem" })));
  // 09/12 rodada 3: "Não fui eu" também tira a faixa "Você já comprou" do topo (a da outra aba, no /organizar)
  document.getElementById("lp-nao-fui-eu")?.addEventListener("click", () => { evento("landing_ja_tem_nao_fui_eu", {}); esquecerCompra(); esquecerPixStripe(); jaTem = null; document.getElementById("pc-faixa")?.remove(); render(); });
  atualizarFixo();
}
/** r1 (pix 7, v2): o erro de gerar o Pix fica colado no botão de pagar (#lp-pagar-erro), não solto abaixo do CNPJ */
const erroNoBotao = (msg: string | null) => {
  const el = document.getElementById("lp-pagar-erro");
  if (!el) return false;
  el.textContent = msg ?? ""; el.hidden = !msg;
  return true;
};
/** r2 (oferta 5 / pix 1, v2): o aviso "Esse código venceu…" é a 1ª linha do cartão (antes de "Vitalício por"), não o rodapé depois do CNPJ —
 * quem volta do banco lê primeiro o que aconteceu. */
const avisoNoTopo = (msg: string | null) => {
  const corpo = card.querySelector(".lp-card-corpo");
  if (!corpo) return;
  let el = document.getElementById("lp2-aviso-topo");
  if (!msg) { el?.remove(); return; }
  if (!el) {
    el = document.createElement("p");
    el.id = "lp2-aviso-topo"; el.className = "lp-aviso lp2-aviso-topo"; el.setAttribute("role", "status"); el.dataset.testid = "landing-venceu";
    corpo.prepend(el);
  }
  el.textContent = msg;
};

function mostrarJaTem(via: "marcador" | "servidor" | "email_pix" | "pix_volta", email: string | null = null) {
  if (loop) window.clearTimeout(loop);
  if (via !== "marcador") marcarCompra({ email });
  jaTem = lerCompra() ?? { em: Date.now(), oferta: null, email };
  if (email && !jaTem.email) jaTem = { ...jaTem, email };
  evento("landing_ja_tem", { via });
  if (estado.fase !== "oferta") salvar({ fase: "oferta", pix: null, anteriores: [] }); else render();
}

/** 29/10 (braço "email"): o e-mail já tem conta → o código, ANTES do Pix. */
function renderCodigoAntes(a: NonNullable<typeof antes>) {
  card.dataset.fase = "codigo"; // o CSS esconde a oferta (qualquer fase ≠ "oferta")
  caixa.innerHTML = htmlCodigoAntes(a);
  ligarCodigoAntes();
  atualizarFixo();
}
/** 08/11: o HTML do código (o mesmo no cartão de hoje e na camada do checkout novo) */
function htmlCodigoAntes(a: NonNullable<typeof antes>): string {
  const entrando = a.fase === "entrando";
  return `
      <div class="lp-pago" data-testid="landing-email-tem-conta">
        <h3>Esse e-mail já tem conta</h3>
        <p>Mandamos um código pra <b>${esc(a.email)}</b>. Digite aqui e o Pix sai na sua conta.</p>
        <div class="lp-form">
          <label for="lp-codigo-antes">Código de 8 números</label>
          <input class="lp-campo grande" id="lp-codigo-antes" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="00000000" value="${esc(codigoAntes)}" />
          <button type="button" class="lp-cta" id="lp-entrar-pagar" ${codigoAntes.trim().length >= 8 && !entrando ? "" : "disabled"}>${entrando ? '<i class="lp-gira"></i>Entrando…' : `Entrar e pagar ${reais(VALOR_OFERTA[ofertaAtual()])}`}</button>
          ${a.erro ? `<p class="lp-erro" role="alert">${esc(a.erro)}</p>` : ""}
        </div>
        <div class="lp-links"><button type="button" class="lp-link" id="lp-outro-email">Usar outro e-mail</button><button type="button" class="lp-link" id="lp-reenviar">Mandar de novo</button></div>
      </div>`;
}
/** 08/11: os toques do código (no cartão ou na camada — os mesmos ids, nunca os 2 na tela ao mesmo tempo) */
function ligarCodigoAntes() {
  const c = $<HTMLInputElement>("lp-codigo-antes"); const b = $<HTMLButtonElement>("lp-entrar-pagar");
  c.addEventListener("input", () => { codigoAntes = c.value.replace(/\D/g, "").slice(0, 8); b.disabled = codigoAntes.length < 8 || antes?.fase === "entrando"; });
  c.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && !b.disabled) void gerar(codigoAntes); });
  b.addEventListener("click", () => { void gerar(codigoAntes); });
  $("lp-outro-email").addEventListener("click", () => {
    evento("landing_cta", { onde: "outro_email" });
    antes = null; codigoAntes = "";
    ckoMod?.definirEmail(""); // com a camada fechada também: senão a próxima abertura volta com o e-mail recusado (revisão 08/11)
    render();
    const campo = campoEmailAgora();
    if (campo) { campo.value = ""; try { campo.focus(); } catch { /* noop */ } }
  });
  $("lp-reenviar").addEventListener("click", async () => {
    if (!antes) return;
    evento("landing_cta", { onde: "reenviar_codigo" });
    const foi = await mandarCodigo(antes.email);
    if (antes) { antes = { ...antes, erro: foi ? null : "Não consegui mandar o código agora. Tenta de novo em alguns segundos." }; render(); }
  });
}

/*
 * CRÍTICA r1 4.1 (30/10, v2): a cada troca de "tela" do cartão (gerando → QR, erro, código do e-mail, pago, conta) a página
 * ROLA até o cartão. No v2 a ordem dos blocos é por CSS `order`, e o scroll anchoring do navegador (desligado no CSS,
 * overflow-anchor: none) empurrava a página ~580 px quando o QR aparecia — a pessoa via "Já paguei" sem QR. Com a âncora
 * desligada, a rolagem explícita garante o QR/passos/Copiar no topo da tela. No atual nada muda (o DOM já está na ordem visual).
 */
/* ───────────────────────── 02/11: a tela do Pix do braço b — "Recibo da marca" ─────────────────────────
 * Conceito 3 (novidades-guardadas/2026-11-02/pix-b/conceito-3) + os enxertos dos 4 juízes: o passo vira o título ACIMA do botão;
 * "confirma sozinha" na pílula (com a variante doEmail); rótulo "No banco aparece" com o nome + "É o nome da nossa empresa · CNPJ"
 * (o mesmo CNPJ que o Mercado Pago imprime); "cobra 1 vez só" junto do preço (o Inter mostra "Pagamento recorrente" em laranja);
 * sem explicar "Asaas"/"recorrente" (dono 02/11: "não precisa dessa mensagem"); "Acesso vitalício" no rótulo (dono 02/11); "De volta? Se ficou alguma dúvida:" (nunca "não pagou":
 * 10% das confirmações levam 10+ min); chips por chave própria; "Ver QR code" ↔ "Esconder QR"; "Conferindo com o banco…" com saída
 * em 2,5 min; magenta só no ponto da pílula. A fase `pago` é a de hoje nos 2 braços. Ids de hoje mantidos: #lp-copiar, #lp-ja-paguei,
 * #lp-validade, #lp-qr, [data-testid=landing-codigo], #lp-email-pix/#lp-email-pix-ok, #lp-mudar. */
const ICO_CHECK_B = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
const pedidoCurto = (orderId: string) => orderId.replace(/[^A-Za-z0-9]/g, "").slice(-6).toUpperCase();
const estadoPixB = (p: PixLanding): "qr" | "voltou" | "conferindo" => (conferindoDesde !== null ? "conferindo" : voltaVista === p.orderId ? "voltou" : "qr");
function htmlPixB(p: PixLanding): string {
  const est = estadoPixB(p);
  const emailConhecido = estado.emailPix ?? null;
  const promete = brCheckout === "email" || !!p.doEmail; // hoje (checkout "email") todo mundo cai aqui
  const rotulo = p.oferta === "LN_ano279" ? ROTULO_OFERTA[p.oferta] : "Acesso vitalício · cobra 1 vez só";
  /* r2 (persona A1/M1/M2, visual A1/M2): os 3 estados mudam SÓ o passo, o botão e a pílula — o recibo (No banco aparece / Garantia /
   * Acesso) fica INTEIRO nos 3, porque é ele que responde a quem voltou do banco sem pagar (38% das voltas), o alvo deste braço.
   *   qr          "Código Pix copiado." + botão PRETO + "Esperando o Pix · vale por".
   *   voltou      1ª linha pra quem pagou ("Pagou? Confirma em instantes." — por recarga: "De volta? Se já pagou…"), 2ª pra quem não
   *               ("O código continua copiado, se precisar." — nunca "não pagou": 10% das confirmações levam 10+ min); botão de CONTORNO
   *               (quem acabou de voltar não recebe "copiar de novo" como ação principal); "Falar com a gente" na linha dos links; chips do PIX_MOTIVO logo abaixo da pílula.
   *   conferindo  passo "Conferindo com o banco…", SEM botão (quem precisar copiar abre o QR), pílula "Pode fechar esta página" + o e-mail
   *               (1× só), sem "vale por" (a validade não interessa a quem já pagou). */
  const passo = est === "voltou"
    ? `<div class="lp-pixb-passo" data-testid="landing-pixb-passo"><b>${voltaVia === "recarga" ? "De volta? Se já pagou, confirma em instantes." : "Pagou? Confirma em instantes."}</b><span>${copiado ? "O código continua copiado, se precisar." : "Se precisar, é só copiar o código."}</span></div>`
    : est === "conferindo"
    ? `<div class="lp-pixb-passo" data-testid="landing-pixb-passo"><b>Conferindo com o banco…</b><span>Às vezes leva alguns minutos.</span></div>`
    : `<div class="lp-pixb-passo" data-testid="landing-pixb-passo"><b>${copiado ? "Código Pix copiado." : "Copie o código Pix."}</b><span>Abra o banco → Pix → Copia e Cola.</span></div>`;
  const botao = est === "conferindo" ? ""
    : `<button type="button" class="lp-pixb-cta${est === "voltou" ? " contorno" : ""}" id="lp-copiar">${ICO_COPIAR}<span>${copiado ? "Copiar de novo" : "Copiar código Pix"}</span></button>`;
  // a pílula em 2 linhas de propósito (em 390 "Esperando o Pix · confirma sozinha · vale por 29:59" não cabe numa): status + validade em cima,
  // "confirma sozinha" embaixo — a frase que segura quem sai pro banco, com a variante doEmail (sem sessão: o acesso chega pelo e-mail)
  const chega = emailConhecido ? `O acesso chega em <b>${esc(emailConhecido)}</b>` : promete ? "O acesso chega no seu e-mail" : "Esta tela confirma sozinha";
  const statusTxt = est === "conferindo" ? "Pode fechar esta página" : "Esperando o Pix";
  const vale = est === "conferindo" ? "" : `<span class="vale" id="lp-validade">vale por ${mmss(venceEm(p) - Date.now())}</span>`;
  const statusSub = est === "conferindo"
    ? `<small data-testid="landing-pixb-conferindo">${chega} assim que o Pix cair.</small>`
    : `<small>${p.doEmail ? `Quando o Pix cair, o acesso chega no seu <span style="white-space:nowrap">e-mail.</span>` : "Confirma sozinha. Pode ir ao banco e voltar."}</small>`; // r1: "pode fechar" só no conferindo (o Instagram zera o storage ao fechar)
  const chips = est === "voltou" && PIX_MOTIVO ? (motivoDado
    ? `<p class="lp-pixb-chips" data-testid="landing-pixb-motivo-ok"><span>Anotado. Obrigada!</span></p>`
    : `<div class="lp-pixb-chips" data-testid="landing-pixb-chips"><span>O que te travou?</span><button type="button" data-motivo="nome">O nome no banco</button><button type="button" data-motivo="valor">O valor</button><button type="button" data-motivo="depois">Deixo pra depois</button><button type="button" data-motivo="outro">Outra coisa</button></div>`) : "";
  const acesso = emailConhecido
    ? `<dd data-testid="landing-email-garantido">${esc(emailConhecido)}</dd>`
    : promete
    ? `<dd data-testid="landing-email-garantido">no seu e-mail</dd>`
    : `<dd><label for="lp-email-pix" class="lp-pixb-rotulo-campo">Seu e-mail, se quiser · pra entrar no app depois</label><div class="lp-linha"><input class="lp-campo" id="lp-email-pix" type="email" inputmode="email" autocomplete="email" autocapitalize="none" placeholder="voce@email.com" /><button type="button" class="lp-mini" id="lp-email-pix-ok" disabled>Salvar</button></div>${erroEmail ? `<p class="lp-erro" role="alert">${esc(erroEmail)}</p>` : ""}</dd>`;
  return `
      <div class="lp-pixb" data-testid="landing-pixb" data-estado="${est}">
        <div class="lp-pixb-topo"><span class="lp-pixb-marca">CORE</span><span class="lp-pixb-pedido">Pedido ${esc(pedidoCurto(p.orderId))}</span></div>
        <div class="lp-pixb-valor"><b>${reais(VALOR_OFERTA[p.oferta])}</b><span>${esc(rotulo)}</span></div>
        ${passo}
        ${botao}
        <div class="lp-pixb-status${est === "conferindo" ? " conferindo" : ""}" data-testid="landing-pixb-status"><span class="lado"><i class="pt"></i><span>${statusTxt}</span></span>${vale}${statusSub}</div>
        ${chips}
        ${aviso ? `<p class="lp-aviso" role="status">${esc(aviso)}</p>` : ""}
        <div class="lp-pixb-qr${qrAbertoPedidos.has(p.orderId) ? " aberto" : ""}" id="lp-qr-dobrado"><div class="lp-qr" id="lp-qr"></div><div class="lp-codigo" data-testid="landing-codigo">${esc(p.qrCode)}</div></div>
        <dl class="lp-pixb-linhas">
          <div class="lp-pixb-l" data-testid="landing-pixb-banco"><dt>No banco aparece</dt><dd>${esc(NOME_NO_BANCO)}<small><span>Nossa empresa · CNPJ ${CNPJ_NO_BANCO}</span></small></dd></div>
          <div class="lp-pixb-l"><dt>Garantia</dt><dd>7 dias · devolvemos 100% no Pix</dd></div>
          <div class="lp-pixb-l"><dt>Acesso</dt>${acesso}</div>
        </dl>
        <div class="lp-links"><button type="button" class="lp-link" id="lp-ver-qr">${qrAbertoPedidos.has(p.orderId) ? "Esconder QR" : "Ver QR code"}</button><button type="button" class="lp-link" id="lp-ja-paguei"${est === "conferindo" ? " disabled" : ""}>${est === "conferindo" ? "Conferindo…" : "Já paguei"}</button>${brOferta === "ano" ? `<button type="button" class="lp-link" id="lp-mudar">Mudar o plano</button>` : ""}${est === "voltou" ? `<a class="lp-link" href="mailto:contato@coreaplicativo.com.br" id="lp-pixb-falar">Falar com a gente</a>` : ""}</div>
      </div>`;
}

let telaRenderizada: string | null = null;
function render() {
  renderDoCartao();
  espelharUma();
  const camada = sincronizarCko(); // 08/11: a camada do checkout novo mostra a fase (ou fecha); null = sem camada (sempre, com a chave off)
  if (!V2) return;
  reSemear();
  const tela = `${estado.fase}|${antes ? "codigo" : ""}|${erroPix ? "erro" : ""}|${jaTem ? "jatem" : ""}|${avisoOferta ? "venceu" : ""}${u27Tela && u27 ? `|u27-${u27.etapa()}` : ""}`;
  if (tela === telaRenderizada) return;
  const primeira = telaRenderizada === null;
  telaRenderizada = tela;
  if (camada === "aberta") return; // a página está travada por baixo da camada: nada a rolar (o cartão vai pro topo quando ela fechar)
  if (primeira && tela === "oferta||||") return; // a página abrindo na oferta: nada a rolar
  if (cheiaAberta) fecharCheiaJa("fase"); // a tela do cartão mudou (ex.: pagou no banco com a demo aberta) — a página precisa estar solta pra rolar
  rolarAte(card, "start", !primeira); // no arranque (Pix vivo / pago / conta): direto, sem a página "descendo" (r1 pix 4)
}
function renderDoCartao() {
  if (relogio) { window.clearInterval(relogio); relogio = null; }
  u27Tela = u2027Toma(); // 31/10: o "Seu 2027" toma o cartão (chave ligada + conta pronta, ou o link do e-mail)
  paginaDoU2027();
  if (u27Tela) { atualizarFixo(); return; }
  if (u27) card.removeAttribute("data-u27");
  if (jaTem && (estado.fase === "oferta" || estado.fase === "erro")) { renderJaTem(jaTem); return; }
  // 08/11: com a camada do checkout novo ABERTA o código fica nela (o cartão segue na oferta). Fechada (X no "Gerando…" ou no código, ou o
  // módulo da camada que não carregou), o código volta pro cartão como hoje — senão ele não aparecia em lugar nenhum
  if (antes && estado.fase === "oferta" && !ckoAberto()) { renderCodigoAntes(antes); return; }
  card.dataset.fase = estado.fase === "erro" ? "oferta" : estado.fase;
  const f = estado.fase;
  if (V2) { erroNoBotao(f === "oferta" ? erroPix : null); avisoNoTopo(f === "oferta" ? avisoOferta : null); atualizarBotao(); }
  if (f === "oferta") {
    caixa.innerHTML = erroPix && !(V2 && document.getElementById("lp-pagar-erro")) ? `<p class="lp-erro" role="alert">${htmlErroPagar(erroPix)}</p>` : "";
  } else if (f === "gerando") {
    caixa.innerHTML = htmlGerando();
  } else if (f === "qr" && estado.pix) {
    const p = estado.pix;
    if (U2027 && presenteNaTela()) void carregarPresente().catch(() => null); // 01/11: o módulo do presente já chega com o QR na tela
    else if (U2027) void carregarU2027().then((m) => m.preaquecerFolhasU27(estado.emailPix ?? estado.email ?? null, p.orderId)).catch(() => null); // 31/10 (o "glitch"): o módulo do 2027 já chega com o QR na tela (r2: e as folhas da página)
    // 30/10 (v2): 3 passos curtos no lugar da caixa verde + "Pagou? Volte aqui" (quem volta do banco paga 81%; quem não
    // paga sai ~4 s depois do QR — lp-web/funil §3c) + a garantia perto do código. O braço atual segue IGUAL.
    const passosV2 = V2 ? `
      <ol class="lp2-passos" data-testid="landing-passos">
        <li${copiado ? ' class="feito"' : ""}><span>${copiado ? "<b>Código Pix copiado.</b> Se precisar, toque em Copiar de novo." : "<b>Copie o código Pix</b> (botão abaixo)."}</span></li>
        <li><span>Abra o app do seu <b>banco</b> e vá em Pix.</span></li>
        <li><span>Escolha <b>Pix Copia e Cola</b>, cole o código e confirme.</span></li>
      </ol>` : "";
    const esperando = V2
      ? `<div class="lp2-volte" data-testid="landing-volte"><i class="lp-ponto"></i><span><b>Pagou? Volte aqui.</b>${p.doEmail ? " Quando o pagamento cair, o acesso chega no seu e-mail." : " O acesso abre na hora: esta tela confirma sozinha."}<span class="lp2-vale" id="lp-validade">Este código vale por ${mmss(venceEm(p) - Date.now())}</span></span></div>
         <p class="lp2-garantia-mini">${ICO_CHECK}<span>7 dias de garantia · devolvemos 100%</span></p>`
      : `<div class="lp-esperando"><i class="lp-ponto"></i><span><b>Esperando o pagamento</b>${p.doEmail ? "Quando o pagamento cair, o acesso chega no seu e-mail." : "Esta tela confirma sozinha quando o pagamento entrar."}</span></div>`;
    // v3 (v2): QR e código lado a lado (a tela inteira — passos, QR, Copiar e "Volte aqui" — cabe em 390×690 com o cartão no topo)
    const qrECodigo = V2
      ? `<div class="lp2-qr-linha"><div class="lp-qr" id="lp-qr"></div><div class="lp2-qr-lado"><p class="lp2-qr-dica">Ou leia o QR code com a câmera do banco, em outro aparelho.</p><div class="lp-codigo lp2-codigo" data-testid="landing-codigo">${esc(p.qrCode)}</div><button type="button" class="lp-copiar${copiado ? "" : " cheio"}" id="lp-copiar">${ICO_COPIAR}<span>${copiado ? "Copiar de novo" : "Copiar código Pix"}</span></button></div></div>`
      : `<div class="lp-qr-linha"><div class="lp-qr" id="lp-qr"></div><div class="lp-qr-dica">${copiado ? "Ou leia o <b>QR code</b> com a câmera do banco." : "<b>Copie o código</b> e cole no banco em Pix Copia e Cola."}<span class="lp-qr-nome">No banco, o CORE aparece como <b>${esc(NOME_NO_BANCO)}</b>.</span></div></div>
      <div class="lp-codigo" data-testid="landing-codigo">${esc(p.qrCode)}</div>
      <button type="button" class="lp-copiar${copiado ? "" : " cheio"}" id="lp-copiar">${ICO_COPIAR}<span>${copiado ? "Copiar de novo" : "Copiar código Pix"}</span></button>`;
    caixa.innerHTML = PIXB ? htmlPixB(p) : `
      <div class="lp-pix-valor"><b>${reais(VALOR_OFERTA[p.oferta])}</b><span>${esc(V2 && p.oferta === "LN_sempre279" ? "Vitalício · pagamento único" : !V2 && ehPraSempreOferta(p.oferta) ? "Pra sempre · 7 dias de garantia" : ROTULO_OFERTA[p.oferta])}</span></div>
      ${copiado && !V2 ? `<div class="lp-copiado" data-testid="landing-copiado">${ICO_CHECK}<span><b>Código Pix copiado</b>Agora abra o app do seu banco: Pix → Copia e Cola.</span></div>` : ""}
      ${passosV2}
      ${qrECodigo}
      ${esperando}
      ${V2 ? "" : `<div class="lp-validade" id="lp-validade">Este código vale por ${mmss(venceEm(p) - Date.now())}</div>`}
      ${aviso ? `<p class="lp-aviso" role="status">${esc(aviso)}</p>` : ""}
      <div class="lp-email-opc">${brCheckout === "email" || p.doEmail
        ? (estado.emailPix
          ? `<div class="lp-ok-linha" data-testid="landing-email-garantido">${ICO_CHECK}<span>Pagou e a página fechou? O acesso chega em <b>${esc(estado.emailPix)}</b>.</span></div>`
          : `<div class="lp-ok-linha" data-testid="landing-email-garantido">${ICO_CHECK}<span>Pagou e a página fechou? O acesso chega no seu e-mail.</span></div>`)
        : estado.emailPix
        ? `<div class="lp-ok-linha">${ICO_CHECK}<span>O acesso também vai pra <b>${esc(estado.emailPix)}</b>.</span></div>`
        : `<label for="lp-email-pix">${V2 ? "Seu e-mail (se quiser) · pra entrar no app depois" : 'Seu e-mail pra garantir o acesso <span style="font-weight:500">(opcional)</span>'}</label>
           <div class="lp-linha"><input class="lp-campo" id="lp-email-pix" type="email" inputmode="email" autocomplete="email" autocapitalize="none" placeholder="voce@email.com" /><button type="button" class="lp-mini" id="lp-email-pix-ok" disabled>Salvar</button></div>
           ${erroEmail ? `<p class="lp-erro" role="alert">${esc(erroEmail)}</p>` : ""}`}</div>
      <div class="lp-links"><button type="button" class="lp-link" id="lp-ja-paguei">${V2 ? "Já paguei e não mudou?" : "Já paguei"}</button>${brOferta === "ano" ? `<button type="button" class="lp-link" id="lp-mudar">Mudar o plano</button>` : ""}</div>`;
    void desenharQr($("lp-qr"), p);
    document.getElementById("lp-copiar")?.addEventListener("click", async () => { // r2: no b em "conferindo" o botão não existe
      const ok = await copiarTexto(p.qrCode);
      const antesJa = copiado;
      copiado = ok || copiado;
      evento("landing_pix_copiado", { ok, via: "botao", auto: false, order_id: p.orderId });
      evento("landing_pix_copiar_manual", { ok, order_id: p.orderId }); // 02/11 (medição, nos 2 braços): o toque, separado do auto:true
      if (copiado !== antesJa || !(V2 || PIXB)) render();
      // r2 (visitante-frio 1, v2): quem toca em "Copiar de novo" é quem duvida que copiou — o botão responde "Copiado ✓" por 1,5 s (sem re-render)
      if ((V2 || PIXB) && ok) {
        const rot = document.querySelector<HTMLElement>("#lp-copiar span");
        if (rot) { const antes = rot.textContent; rot.textContent = "Copiado ✓"; window.setTimeout(() => { if (rot.isConnected && rot.textContent === "Copiado ✓") rot.textContent = antes; }, 1500); }
      }
    });
    $("lp-ja-paguei").addEventListener("click", (ev) => {
      // 31/10 (crítica r1 compradora BAIXA 5, só com o 2027 ligado): o toque responde na hora — o corte pra página é a resposta
      if (U2027) { const b = ev.currentTarget as HTMLButtonElement; b.textContent = "Conferindo…"; b.disabled = true; }
      void jaPaguei();
    });
    // 29/10 (dono): no vitalício só existe 1 plano — o "Mudar o plano" só tirava a pessoa do Pix gerado; fica só no braço "ano" (caixinha)
    document.getElementById("lp-mudar")?.addEventListener("click", () => { evento("landing_cta", { onde: "mudar_plano" }); aviso = null; salvar({ fase: "oferta" }); });
    if (PIXB) {
      // r2 (persona A1): o "Ficou alguma dúvida? Ver" saiu — o recibo fica inteiro no estado voltou; "Falar com a gente" na linha dos links
      document.getElementById("lp-pixb-falar")?.addEventListener("click", () => evento("landing_pix_falar", { order_id: p.orderId }));
      // b: o QR + código dobrados em "Ver QR code" (quem lê em outro aparelho acha); 1 evento por pedido na 1ª abertura — os ~9% que pagam sem voltar não podem cair
      document.getElementById("lp-ver-qr")?.addEventListener("click", (ev) => {
        const caixaQr = document.getElementById("lp-qr-dobrado"); const b = ev.currentTarget as HTMLButtonElement;
        if (!caixaQr) return;
        const abriu = caixaQr.classList.toggle("aberto");
        b.textContent = abriu ? "Esconder QR" : "Ver QR code";
        if (abriu) qrAbertoPedidos.add(p.orderId); else qrAbertoPedidos.delete(p.orderId);
        if (abriu && !qrAbertoAvisado.has(p.orderId)) { qrAbertoAvisado.add(p.orderId); evento("landing_pix_qr_aberto", { order_id: p.orderId }); }
      });
      document.querySelectorAll<HTMLButtonElement>(".lp-pixb-chips button[data-motivo]").forEach((b) => b.addEventListener("click", () => {
        motivoDado = b.dataset.motivo ?? "outro";
        evento("landing_pix_motivo", { order_id: p.orderId, motivo: motivoDado });
        render();
      }));
    }
    const campo = document.getElementById("lp-email-pix") as HTMLInputElement | null;
    if (campo) {
      const btn = $<HTMLButtonElement>("lp-email-pix-ok");
      campo.addEventListener("input", () => { btn.disabled = !EMAIL_OK.test(campo.value.trim()); });
      const salvarDoCampo = () => { btn.disabled = true; btn.textContent = "…"; void salvarEmailPix(campo.value); };
      btn.addEventListener("click", salvarDoCampo);
      // r2 (pix 2): o "ir" do teclado também salva (a pessoa toca Enter e acha que salvou)
      campo.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && EMAIL_OK.test(campo.value.trim())) { ev.preventDefault(); salvarDoCampo(); } });
    }
    relogio = window.setInterval(() => {
      if (typeof document === "undefined" || !caixa.isConnected) { window.clearInterval(relogio!); return; } // a página foi trocada por baixo ou o ambiente de teste já fechou (só nos testes): o relógio velho cala
      const el = document.getElementById("lp-validade");
      const resta = venceEm(p) - Date.now();
      if (el) el.textContent = PIXB ? (resta > 0 ? `vale por ${mmss(resta)}` : "venceu") : resta > 0 ? `Este código vale por ${mmss(resta)}` : "Este código venceu.";
      if (resta > 0) for (const barra of barrasDePreco()) { const fv = barra.querySelector<HTMLElement>(".lp2-fixo-p span"); if (fv) fv.textContent = `vale por ${mmss(resta)}`; }
      if (resta <= 0) {
        window.clearInterval(relogio!);
        sairDoConferindo(); voltaVista = null; esquecerSaida(); // 02/11 (b)
        if (V2) { vencido = p; avisoOferta = avisoVenceu(!!(estado.emailPix || lerCompra()?.email)); try { ss(`landing-venceu-${p.orderId}`, "1"); } catch { /* noop */ } evento("landing_pix_venceu", { order_id: p.orderId, via: "relogio" }); }
        salvar({ fase: "oferta" });
        conferirVencidoEmLoop();
      }
    }, 1000);
  } else if (f === "pago" && u27Antes && estado.emailPix) {
    // 31/10: a oferta antecipada saiu ("Agora não") antes de a conta ficar pronta — o e-mail já foi dado: só espera a conta
    caixa.innerHTML = `<div class="lp-pago" data-testid="landing-preparando-conta"><div class="lp-pix-gerando"><b>Preparando sua conta…</b><div class="lp-progresso"><i></i></div></div></div>`;
  } else if (f === "pago") {
    const codigo = faseConta === "codigo" || faseConta === "entrando";
    // v3 (v2, braço livre): "Pronto! Falta o seu e-mail." — o e-mail é por onde a pessoa entra no app da loja (2 em 94 pagaram sem e-mail e não entraram)
    caixa.innerHTML = `
      <div class="lp-pago" data-testid="landing-pago">
        <div class="lp-pago-check">${ICO_CHECK}</div>
        <h3>${V2 && !codigo ? "Pronto! Falta o seu e&#8209;mail." : "Pagamento confirmado!"}</h3>
        <p>${codigo ? `Esse e-mail já tem conta. Mandamos um código pra <b>${esc(emailDigitado)}</b>.` : V2 ? "Pagamento confirmado. O e-mail é por onde você entra no CORE, no celular e no computador." : "Agora só falta o seu e-mail pra criar sua conta."}</p>
        <div class="lp-form">
          ${codigo
            ? `<label for="lp-codigo">Código de 8 números</label><input class="lp-campo grande" id="lp-codigo" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="00000000" value="${esc(codigoPago)}" />
               <button type="button" class="lp-cta" id="lp-entrar" ${codigoPago.trim().length >= 8 && faseConta !== "entrando" ? "" : "disabled"}>${faseConta === "entrando" ? '<i class="lp-gira"></i>' : ""}Entrar e liberar meu CORE</button>`
            : `<label for="lp-email">Seu e-mail</label><input class="lp-campo grande" id="lp-email" type="email" inputmode="email" autocomplete="email" autocapitalize="none" placeholder="voce@email.com" value="${esc(emailDigitado)}" />
               <button type="button" class="lp-cta" id="lp-criar" ${EMAIL_OK.test(emailDigitado) && faseConta !== "salvando" ? "" : "disabled"}>${faseConta === "salvando" ? '<i class="lp-gira"></i>Criando sua conta…' : `${V2 ? "Liberar meu acesso" : "Criar minha conta"} ${ICO_SETA}`}</button>`}
          ${erroEmail ? `<p class="lp-erro" role="alert">${esc(erroEmail)}</p>` : ""}
        </div>
      </div>`;
    if (codigo) {
      const c = $<HTMLInputElement>("lp-codigo"); const b = $<HTMLButtonElement>("lp-entrar");
      // r2 (pix 3): o digitado sobrevive ao re-render do erro ("Código errado…"), como no código ANTES do Pix
      c.addEventListener("input", () => { codigoPago = c.value.replace(/\D/g, "").slice(0, 8); b.disabled = codigoPago.length < 8; });
      c.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && !b.disabled) void entrarComCodigo(c.value); });
      b.addEventListener("click", () => { void entrarComCodigo(c.value); });
    } else {
      const e = $<HTMLInputElement>("lp-email"); const b = $<HTMLButtonElement>("lp-criar");
      e.addEventListener("input", () => { emailDigitado = e.value; b.disabled = !EMAIL_OK.test(e.value.trim()); });
      e.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && !b.disabled) void criarConta(e.value); });
      b.addEventListener("click", () => { void criarConta(e.value); });
    }
  } else if (f === "conta" && V2) {
    // v3: levar pro app da loja AGORA com o e-mail certo. Selos primeiro e grandes (quem abre o app da loja no dia 0 volta 43% no D1;
    // só no site, 15%), o site como secundário, o 1º passo em destaque (ação real no dia 0 → D1 49%). No computador, o site vem primeiro.
    const email = estado.email ?? "";
    caixa.innerHTML = `
      <div class="lp-pago" data-testid="landing-conta">
        <div class="lp-pago-check">${ICO_CHECK}</div>
        <h3>Sua conta está pronta.</h3>
        <p>${ehPraSempreTxt()} ${plataforma === "web" ? "Entre com este e-mail, aqui ou no app:" : "Baixe o app e entre com este e-mail:"}</p>
        ${aviso ? `<p class="lp-aviso" role="status">${esc(aviso)}</p>` : ""}
        ${miolContaV2(email)}
      </div>`;
    $("lp-abrir").addEventListener("click", () => { evento("landing_abrir_core", {}); location.href = "/home"; });
    caixa.querySelectorAll<HTMLAnchorElement>("a[data-loja]").forEach((a) => a.addEventListener("click", () => evento("landing_loja", { loja: a.dataset.loja, onde: "pos_compra" })));
  } else if (f === "conta") {
    const email = estado.email ?? "";
    caixa.innerHTML = `
      <div class="lp-pago" data-testid="landing-conta">
        <div class="lp-pago-check">${ICO_CHECK}</div>
        <h3>Sua conta está pronta</h3>
        <p>${ehPraSempreTxt()} Entre com <b>${esc(email)}</b>.</p>
        ${aviso ? `<p class="lp-aviso" role="status">${esc(aviso)}</p>` : ""}
        <div class="lp-form"><button type="button" class="lp-cta" id="lp-abrir">Abrir meu CORE ${ICO_SETA}</button></div>
        <div class="lp-loja-bloco">
          <b>Seu CORE também no celular</b>
          <p>Baixe na App Store ou Google Play e entre com este e-mail: <strong>${esc(email)}</strong></p>
          <div class="lp-selos"><a href="${URL_APP_STORE}" target="_blank" rel="noopener" data-loja="ios"><img src="/selos/app-store.svg" alt="Baixar na App Store" width="120" height="40" /></a><a href="${esc(urlPlay("landing"))}" target="_blank" rel="noopener" data-loja="android"><img src="/selos/google-play.png" alt="Disponível no Google Play" width="103" height="40" /></a></div>
          ${comoEntrarNoApp(email)}
        </div>
      </div>`;
    $("lp-abrir").addEventListener("click", () => { evento("landing_abrir_core", {}); location.href = "/home"; });
    caixa.querySelectorAll<HTMLAnchorElement>("a[data-loja]").forEach((a) => a.addEventListener("click", () => evento("landing_loja", { loja: a.dataset.loja, onde: "pos_compra" })));
  }
  atualizarFixo();
}
/** o "Gerando o seu Pix…" (o mesmo no cartão de hoje e na camada do checkout novo) */
function htmlGerando(): string {
  return `<div class="lp-pix-gerando" data-testid="landing-gerando"><span class="lp-pix-logo">${ICO_PIX}</span><b>Gerando o seu Pix…</b><div class="lp-progresso"><i></i></div><span>${V2 ? "Sem CPF. Leva 2 segundos." : "Sem CPF, sem cadastro. Leva 2 segundos."}</span></div>`;
}
const ehPraSempreTxt = () => (estado.pago && estado.pago.oferta !== "LN_ano279" ? (V2 ? "O CORE é seu pra sempre." : "Seu CORE é seu pra sempre.") : "Seu CORE está liberado por 1 ano.");

/* ───────── 08/11: a ligação com a camada do checkout novo (ver CKO_V2 lá em cima) ───────── */
/** a camada só abre com a pessoa ainda na oferta (sem Pix vivo, sem pago/conta, sem "já tem", sem o presente/2027 na tela) */
function podeAbrirCko(): boolean {
  return !ORG_STRIPE && CKO_V2 && !ckoFalhou && (estado.fase === "oferta" || estado.fase === "erro") && !jaTem && !u27Tela;
}
function carregarCko(): Promise<ModCko> {
  if (ckoMod) return Promise.resolve(ckoMod);
  if (!carregandoCko) {
    carregandoCko = carregarComRetry(() => import("./checkout-organizar"), {
      recarregar: false,
      aoFalhar: (tentativa, erro) => evento("landing_erro", { onde: "chunk_cko", tentativa, msg: String(erro).slice(0, 120) }),
    }).then((m) => { ckoMod = m; return m; }, (e) => { carregandoCko = null; throw e; });
  }
  return carregandoCko;
}
/** 08/11 (revisão): o teto do toque antes de o módulo da camada chegar. Passou disso (rede lenta no Instagram, import pendurado — o
 *  carregarComRetry só tenta de novo quando FALHA, nunca quando demora): o cartão de hoje volta, com o campo, e a página vai até ele. */
const TETO_CKO_MS = 3500;
/** desiste da camada nesta página: o cartão de hoje (com o campo de e-mail, pelo data-cko-falhou) vale até o fim; a página vai até ele */
function cairNoCartao() {
  ckoFalhou = true;
  document.documentElement.setAttribute("data-cko-falhou", "");
  rolarAte($("oferta"));
}
function abrirCkoOrg(de: string, botao: HTMLElement | null = null) {
  const t0 = agora();
  if (PIX_REAL && !SIMULADO) void pg(false).catch(() => null); // o Pix de verdade já vem baixando (sem recarregar a página se falhar)
  // o módulo ainda não chegou: o botão tocado responde NA HORA (aria-busy → o mesmo esmaecido do botão da Hotmart), até a camada abrir
  const ocupado = !ckoMod && botao ? botao : null;
  ocupado?.setAttribute("aria-busy", "true");
  // ...mas nunca mais que TETO_CKO_MS: o botão solta, o cartão de hoje volta e, se o módulo chegar depois, a camada NÃO abre por cima
  // (o podeAbrirCko() olha o ckoFalhou)
  const teto = ckoMod ? null : window.setTimeout(() => {
    ocupado?.removeAttribute("aria-busy");
    if (ckoMod || ckoFalhou) return; // chegou no mesmo instante, ou outro toque já desistiu (1 evento só)
    evento("landing_erro", { onde: "chunk_cko_lento", de, ms: agora() - t0 });
    cairNoCartao();
  }, TETO_CKO_MS);
  void carregarCko().then((m) => {
    if (teto !== null) window.clearTimeout(teto);
    ocupado?.removeAttribute("aria-busy");
    if (!podeAbrirCko() || m.estaAberto() || cheiaAberta) return;
    ckoVezes += 1;
    devolverRestauracaoCko(); // uma recarga com a camada aberta deixou a entrada em "manual": volta o "auto" antes de a camada guardar o dela
    viuAOferta("checkout"); // a camada mostra o preço: quem compra direto do botão fixo também "viu a oferta" (o ViewContent de hoje, 1×)
    // 08/11 (revisão, WebKit): a demo em tela cheia fechou pela reserva de 700 ms sem o popstate do back() dela — a entrada marcada da demo
    // ficou sendo a atual. Empilhar a camada por cima deixava o X da camada voltar pra ELA (a demo reabria sozinha) e o "voltar" seguinte
    // jogava a página pro topo. Aqui a camada TOMA o lugar dessa entrada (replaceState): o X e o voltar caem na entrada da página.
    const sobra = !cheiaAberta && !!estadoHist()?.[MARCA_CHEIA];
    // a demo acabou de fechar e ainda segura a restauração de rolagem em "manual" (devolve 400 ms depois do popstate — que no WebKit pode
    // nem vir): devolve JÁ, antes de a camada guardar a dela. Senão a camada guardava o "manual" da demo e, ao fechar, deixava a página
    // em "manual" pelo resto da sessão. A camada põe o "manual" dela logo em seguida.
    devolverRestauracaoDaDemoJa();
    m.abrirCko({
      de, vez: ckoVezes, ms: agora() - t0, precoTxt: reais(VALOR_OFERTA[ofertaAtual()]), pedeEmail: brCheckout === "email",
      emailInicial: (campoAntes?.value ?? "").trim(), aviso: avisoOferta, nomeNoBanco: NOME_NO_BANCO, cnpj: CNPJ_NO_BANCO,
      evento, aoGerar: () => { void gerar(); }, aoMontarForm: ligarCampoCko, aoFechar: aoFecharCko, trocarEntrada: sobra,
    });
    // render() inteiro (não só a camada): o cartão volta pra oferta ANTES de a camada mostrar o código de 8 números (fechou no meio dele) —
    // nunca 2 #lp-codigo-antes na página
    render();
  }, () => {
    if (teto !== null) window.clearTimeout(teto);
    ocupado?.removeAttribute("aria-busy");
    if (ckoFalhou) return; // o teto já devolveu o cartão (e já rolou até ele)
    // o módulo não veio (2 tentativas): o cartão volta a ser o de hoje (com o campo de e-mail) e a página vai até ele
    cairNoCartao();
  });
}
/** o campo de e-mail da camada: as MESMAS regras do campo do cartão (erro some ao digitar, sugestão de domínio, "Ir" = gerar) */
function ligarCampoCko(campo: HTMLInputElement | null, sug: HTMLButtonElement | null) {
  if (!campo) return;
  campo.addEventListener("input", () => { mostrarErroAntes(null); if (sug && !sug.hidden) atualizarSugestao(); });
  campo.addEventListener("blur", atualizarSugestao);
  campo.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); void gerar(); } });
  sug?.addEventListener("click", () => {
    const v = sug.dataset.v;
    if (!v) return;
    campo.value = v;
    ckoMod?.definirEmail(v);
    mostrarErroAntes(null);
    atualizarSugestao();
    evento("landing_email_antes_sugestao", {});
    if (emailSegurado) { emailSegurado = null; evento("landing_email_sugestao", { aceitou: true }); } // rodada 4 (a mesma regra do cartão)
  });
}
/** a camada fechou: pela pessoa (X/Esc/voltar) — se o Pix já está sendo gerado, a página vai até o cartão, onde o QR vai aparecer; pela
 *  landing (QR pronto, "já tem", pago) — o cartão no topo, já no quadro em que a camada some */
function aoFecharCko(via: string) {
  if (!card.isConnected) return; // uma página que já saiu do documento (só nos testes, que trocam o body) não mexe em nada
  limparSobraDaDemo();
  if (via === "x" || via === "esc" || via === "voltar") {
    if (antes && estado.fase === "oferta") {
      // fechou no código de 8 números (ou no "Entrando…"): o código — e o erro dele — volta pro cartão, e a página vai até ele
      render();
      rolarAte(card, "start", false);
      return;
    }
    if (estado.fase !== "oferta" && estado.fase !== "erro") rolarAte(card, "start", false);
    return;
  }
  rolarAte(card, "start", false);
  requestAnimationFrame(() => rolarAte(card, "start", false));
  // a entrada da camada sai do histórico por baixo (history.back): se a restauração de rolagem do navegador estiver "auto" (ex.: a demo em
  // tela cheia devolveu o "auto" com a camada aberta), o popstate pode jogar a página no y velho — o cartão volta pro topo depois dele
  const deNovo = () => { limparSobraDaDemo(); rolarAte(card, "start", false); requestAnimationFrame(() => rolarAte(card, "start", false)); };
  window.addEventListener("popstate", deNovo, { once: true });
  window.setTimeout(() => window.removeEventListener("popstate", deNovo), 1500);
}
/** a cada render: a camada aberta mostra a fase de hoje — ou fecha. null = sem camada aberta (sempre, com a chave off) */
function sincronizarCko(): "aberta" | "fechou" | null {
  if (!ckoMod || !ckoMod.estaAberto()) return null;
  const f = estado.fase;
  if (jaTem || u27Tela || f === "qr" || f === "pago" || f === "conta") {
    ckoMod.fecharCko(jaTem ? "ja_tem" : f === "qr" ? "pix" : "pago");
    return "fechou";
  }
  if (f === "gerando") ckoMod.mostrarGerando(htmlGerando());
  else if (antes) { ckoMod.mostrarCodigo(htmlCodigoAntes(antes)); ligarCodigoAntes(); }
  else ckoMod.mostrarFormulario(erroPix);
  return "aberta";
}
if (CKO_V2) {
  // o módulo da camada e o print do banner: logo depois do load (nunca antes da 1ª pintura; o braço "atual" não baixa nada novo). Antes
  // esperava também o pixel + 1,5 s de ócio e um toque no botão do topo do v2 (1ª tela) ficava ~1 s sem resposta.
  depoisDoLoad(() => ocioso(() => { void carregarCko().then((m) => m.preaquecerBannerCko(), () => null); }, 300));
  // o 1º dedo num botão que abre a camada já começa a baixar o módulo (o click vem ~100 ms depois)
  const cedo = (e: Event) => {
    const alvo = e.target as Element | null;
    if (ckoMod || ckoFalhou || !alvo?.closest?.('[data-ir="oferta"], #lp-pagar, #lp2-cheia-comprar')) return;
    void carregarCko().catch(() => null);
  };
  for (const ev of ["pointerdown", "touchstart"]) document.addEventListener(ev, cedo, { capture: true, passive: true });
}
/** a recarga com a camada aberta deixou a entrada em "manual" (ver o arranque, lá embaixo): o "auto" volta 400 ms depois do load — ou já, se a
 *  camada abrir antes disso */
let timerAutoCko: number | null = null;
function devolverRestauracaoCko() {
  if (timerAutoCko === null) return;
  window.clearTimeout(timerAutoCko); timerAutoCko = null;
  try { history.scrollRestoration = "auto"; } catch { /* noop */ }
}

$("lp-pagar").addEventListener("click", () => {
  if (podeAbrirCko()) { abrirCkoOrg("cartao", $("lp-pagar")); return; } // 08/11: no checkout novo o botão do cartão abre a camada (o landing_cta "pagar" sai no "Gerar Pix" dela)
  void gerar();
});

/* ───────────────────────── /vida: o checkout Hotmart (04/11, ./hotmart.ts) ───────────────────────── */
/* O preço do braço Hotmart sai de HOTMART_PRECO_CENTAVOS (o HTML já vem com o mesmo número escrito — sem piscar) e a linha das
 * parcelas de HOTMART_PARCELAS_TEXTO ("" = some, o <head> já escondeu antes de pintar). */
if (EXTERNO) {
  const r = reaisDeCentavos(PRECO_EXT);
  document.querySelectorAll<HTMLElement>("[data-hm-preco]").forEach((el) => {
    if (el.dataset.hmPreco === "partes") { const [int, cent] = r.split(","); el.innerHTML = `${esc(int)}<small>,${esc(cent)}</small>`; }
    else el.textContent = r;
  });
  document.querySelectorAll<HTMLElement>("[data-hm-parcelas]").forEach((el) => { if (PARCELAS_EXT) el.textContent = PARCELAS_EXT; else el.remove(); });
  atualizarRotulos();
}
const URL_HOTMART_INICIAR = "https://itoylenzvahbscgjgtqf.supabase.co/functions/v1/hotmart-iniciar";
/** o token da sessão do Supabase guardada neste navegador (a anônima da demo/compra, se houver) — sem baixar o supabase-js */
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
/** grava o pedido no servidor (hotmart-iniciar): a ref volta no sck do webhook e liga a compra à sessão, ao fbp/fbc e ao anúncio. */
function registrarPedidoHotmart(ref: string): Promise<boolean> {
  if (!PRODUCAO) return Promise.resolve(true); // fora do domínio: nada sai (o teste e o dev só veem o redirect)
  const token = tokenDaSessao();
  try {
    return fetch(URL_HOTMART_INICIAR, {
      method: "POST", keepalive: true,
      headers: { "Content-Type": "application/json", apikey: KEY, Authorization: `Bearer ${token ?? KEY}` },
      body: JSON.stringify({
        ref, fbp: lerCookie("_fbp"), fbc: lerCookie("_fbc"), fbclid: BUSCA.get("fbclid"), url: URL_DE_CHEGADA.slice(0, 500),
        landing_session_id: sessao, landing_device_id: aparelho, atrib, preco_centavos: HM_PRECO, braco_vida: BRACO_VIDA,
      }),
    }).then((r) => r.ok, () => false);
  } catch { return Promise.resolve(false); }
}
let indoHotmart = false;
/** test/QA: em vez de sair da página, guarda a URL (o jsdom não navega) */
type JanelaHm = Window & { __landingIrPara?: (url: string) => void };
async function irHotmart() {
  if (indoHotmart) return;
  indoHotmart = true;
  const botao = $(ID_BOTAO_HM);
  botao.setAttribute("aria-busy", "true");
  porRotulo(botao, "Abrindo o pagamento…");
  const ref = novoId();
  const email = (estado.email || estado.emailPix || lerCompra()?.email || "").trim() || null;
  const src = atrib.utm_content || atrib.ad_id || null;
  const url = urlCheckoutHotmart(HM_URL, { ref: REF_OK.test(ref) ? ref : novoId(), src, email });
  evento("landing_hotmart_redirect", { ref, src, com_email: !!email, valor: HM_PRECO / 100 });
  pixel("InitiateCheckout", { value: HM_PRECO / 100, currency: "BRL", content_name: "vida_hotmart" }, `ic-${ref}`);
  // o registro tem até 1,5 s (keepalive: segue mesmo depois de a página sair); falhar não segura a venda — o webhook acha pelo e-mail
  const ok = await Promise.race([registrarPedidoHotmart(ref), espera(1500).then(() => null)]);
  if (ok === false) evento("landing_erro", { onde: "hotmart_iniciar", msg: "registro_falhou" });
  const ir = (w as JanelaHm).__landingIrPara;
  if (ir) ir(url); else location.href = url;
  // voltou pela seta do navegador: o botão volta a funcionar (reserva de 4 s; o Safari com bfcache volta pelo pageshow, abaixo)
  window.setTimeout(soltarBotaoHotmart, 4000);
}
function soltarBotaoHotmart() {
  indoHotmart = false;
  const botao = document.getElementById(ID_BOTAO_HM);
  if (!botao) return;
  botao.removeAttribute("aria-busy");
  porRotulo(botao, ROTULO_BOTAO_HM);
}
// J (revisão): o Safari devolve a página do bfcache congelada — com "Abrindo o pagamento…" e os timers parados
if (HOTMART) window.addEventListener("pageshow", (e) => { if ((e as PageTransitionEvent).persisted) soltarBotaoHotmart(); });
if (HOTMART) document.getElementById(ID_BOTAO_HM)?.addEventListener("click", () => { evento("landing_cta", { onde: "hotmart", fase: estado.fase }); void irHotmart(); });

/* ───────────────────────── /oferta: o checkout Stripe em tela cheia (04/11, ./stripe-checkout.ts) ───────────────────────── */
type ModStripe = typeof import("./stripe-checkout");
let modStripe: Promise<ModStripe> | null = null;
/** 09/12 rodada 3 (crítica r2 oferta-pix-pos 3): a promessa que FALHOU não fica guardada — o próximo toque pede o pedaço de novo (antes, um
 *  pré-carregamento que falhava "envenenava" todo toque seguinte até recarregar). O navegador pode guardar a falha do import() mesmo assim
 *  (WebKit e Chromium, medido pela crítica): por isso o aviso do /organizar oferece recarregar (abrirStripeOrganizar). */
const carregarStripeCheckout = () => (modStripe ??= import("./stripe-checkout").catch((e: unknown) => { modStripe = null; throw e; }));
/** 06/11: com o teste ativo, o braço da página vai no Purchase do navegador (mesmo eventID) e na metadata do PI (pelo atrib, sem mexer no checkout) */
const pixelStripe: typeof pixel = LPO_ATIVO ? (ev, p = {}, id) => pixel(ev, ev === "Purchase" ? { ...p, braco_lp_oferta: BRACO_LP_OFERTA } : p, id) : pixel;
/** o navegador devolve a rolagem salva depois do Voltar e da recarga: sem o "manual" e a 2ª passada, ela ficaria no topo, longe do cartão */
const levarAoJaTem = () => {
  try { history.scrollRestoration = "manual"; } catch { /* noop */ }
  // 09/12 rodada 4 (crítica r3 oferta-pix-pos 3): com a faixa "Você já comprou ✓" presa no topo (86–90 px), a página para com o cartão logo
  // ABAIXO dela (antes a faixa cortava ao meio a tarja do cartão, só o pé das letras à vista). Sem a faixa (ou sem layout): como antes.
  const ir = () => {
    const of = $("oferta");
    const h = document.getElementById("pc-faixa")?.getBoundingClientRect().height ?? 0;
    if (!h || !of) { rolarAte(of, "start", false); return; }
    try { window.scrollTo({ top: Math.max(0, Math.round(of.getBoundingClientRect().top + (window.scrollY || 0) - h)), behavior: "auto" }); } catch { rolarAte(of, "start", false); }
  };
  ir();
  requestAnimationFrame(ir);
};
/** a camada do pagamento fechou (o "voltar" do navegador responde depois) → a página para no cartão "Você já tem o CORE" */
const irAoJaTemAoFechar = () => {
  const oc = document.getElementById("oc");
  if (!oc) return;
  const obs = new MutationObserver(() => { if (oc.hidden) { obs.disconnect(); levarAoJaTem(); } });
  obs.observe(oc, { attributes: true, attributeFilter: ["hidden"] });
};
/** 06/11: com o teste ativo, quem pagou fica marcada nos 2 braços (o checkout não marca). O "Você já tem o CORE" entra atrás da camada, e o X leva até ele. */
/** o e-mail da compra: guardado ao tocar em Pagar, porque na hora do "pago" o campo já saiu da tela (Pix: fase do QR; 3DS: a página recarregou). A aba guarda pra volta do banco e pra recarga com o QR na tela. */
const CHAVE_EMAIL_PAGANDO = "oferta-email-pagando";
let emailPagando: string | null = null;
const guardarEmailPagando = () => {
  emailPagando = document.querySelector<HTMLInputElement>("#oc-email")?.value.trim().toLowerCase() || null;
  try { if (emailPagando) sessionStorage.setItem(CHAVE_EMAIL_PAGANDO, emailPagando); } catch { /* fica no heap */ }
};
const lerEmailPagando = () => { if (emailPagando) return emailPagando; try { return sessionStorage.getItem(CHAVE_EMAIL_PAGANDO); } catch { return null; } };
const aoPagarStripe = () => {
  marcarCompra({ oferta: "stripe", email: lerEmailPagando() });
  try { sessionStorage.removeItem(CHAVE_EMAIL_PAGANDO); } catch { /* noop */ }
  jaTem = lerCompra();
  render();
  sairDaOfertaNova();
  irAoJaTemAoFechar();
};
const eventoStripe: typeof evento = LPO_NOVA || LPO_ATIVO
  ? (nome, dados) => { evento(nome, dados); if (nome === "landing_stripe_pagar") guardarEmailPagando(); if (nome === "landing_stripe_pago") { try { aoPagarStripe(); } catch { /* o Purchase vem logo depois: nada aqui pode impedir */ } } }
  : evento;
/* ── 15/11 (UPSELL_OFERTA "on", só a /oferta): o presente "Leve alguém junto" a R$ 24,90 no pós-pago. Off = nada daqui roda (opcoesStripe
 *    não leva `presente`, o pedido não leva salvar_cartao). Pagou no cartão → "Sim, adicionar" (1 toque, stripe-presente acao "cartao");
 *    no Pix → um Pix novo de 24,90 da Stripe. O valor é do servidor; aqui é só exibição. Sem Purchase pra Meta. ── */
/* ── 23/11 (INDIQUE_OFERTA "on", só a /oferta): o INDIQUE E GANHE no lugar do presente (./indique.ts). Ligado, o presente some (nem o
 *    cartão é salvo), o ?ref= da /oferta vai no pedido (atrib.indicador → metadata[indicador] do PI) e o pago abre a folha
 *    "Indique 2 amigas e seu CORE sai de graça". Off = nada da TELA roda; o ?ref= continua indo no pedido (críticas 17/11). ── */
/* ── 22/11 (POS_COMPRA_APP "on", só a /oferta): o pós-compra vira "Pronto! Seu CORE está liberado" + o passo a passo de entrar no
 *    app (./pos-compra-app.ts). Ligado, NADA de oferta/convite depois do pago: nem o indique, nem o presente. O ?ref= continua indo
 *    no pedido (a comissão de quem já mandou o link não se perde). Off = o pós-pago de hoje, idêntico. ── */
const POS_APP = STRIPE && w.__landing?.pos_app === "on" && !LPO_LINK;
const INDIQUE = STRIPE && w.__landing?.indique === "on" && !LPO_LINK && !POS_APP;
const UP_OFERTA = STRIPE && w.__landing?.up_oferta === "on" && !LPO_LINK && !INDIQUE && !POS_APP && !PRECO_MENOR; // 22/11: nunca nos braços 27,90/47,90 (o servidor do presente só aceita a compra de 67,90)
// recarregou a aba depois de pagar (Instagram, volta da loja): o passo a passo de entrar no app abre de novo (6 h, só esta aba).
// 09/12 (crítica r1 oferta-pix-pos M1): também no /organizar pela Stripe (o pós-compra dele é o mesmo, com a mesma chave "oferta-pos-compra")
// 09/12 rodada 3 (crítica r2 oferta-pix-pos 1, MÉDIA): no /organizar, quem já comprou e abre a página NOUTRA aba (35 de 39 compradoras que
// voltaram em 24 h, 06–08/12) caía no topo de venda e o "Você já tem o CORE" ficava 5,8 telas abaixo, sem barra. Agora ela vê no topo a
// MESMA faixa de quem fecha o "Pronto!" ("Você já comprou o CORE ✓ · Ver como entrar no app"); o toque abre o passo a passo. Nos 2 braços.
if (POS_APP || ORG_STRIPE) window.setTimeout(() => {
  let tem = false; try { tem = !!sessionStorage.getItem("oferta-pos-compra"); } catch { /* sem storage */ }
  const outraAba = ORG_STRIPE && !!jaTem && !jaTemDoLink && estado.fase === "oferta";
  if (!tem && !outraAba) return;
  void import("./pos-compra-app").then((m) => {
    const c = tem ? m.lerCompraPos() : null;
    if (c && !document.querySelector("[data-testid='pos-compra']")) m.abrirPosCompraTelaCheia({ ...c, evento }, "recarga");
    else if (outraAba && jaTem && !c) m.faixaPosCompra({ email: jaTem.email, pi: null, evento });
  }, () => evento("landing_erro", { onde: "chunk_pos_compra" }));
}, 0);
const VALOR_PRESENTE_OFERTA = 24.9;
type CompraPaga = import("./stripe-checkout").CompraPaga;
// críticas da subida 17/11: o ?ref= é lido e vai no pedido SEMPRE na /oferta da Stripe, mesmo com a chave INDIQUE_OFERTA off — esconder a
// tela (rollback "esconder a vitrine") nunca pode perder a comissão de um link que já está no WhatsApp. O stripe-criar filtra o formato e
// o webhook só grava com INDIQUE_WEB=on. Sem indicador na URL nem guardado, o pedido é o de sempre.
const INDICADOR = STRIPE && !LPO_LINK && !ORG_STRIPE ? capturarIndicador(location.search, storageAtrib, { ler: lerCookie, gravar: gravarCookie }) : null;
if (INDICADOR) evento("landing_indicado", { indicador: INDICADOR, tela: INDIQUE ? "on" : "off" });
const apiIndique = (): ApiIndique => SIMULADO
  ? { pedirLink: (c) => espera(600).then(() => ((w as unknown as { __landingSimularIndique?: { falhar?: boolean } }).__landingSimularIndique?.falhar
    ? { erro: "simulado" }
    : { codigo: "ANA7K2", link: "https://www.coreaplicativo.com.br/oferta?ref=ANA7K2", painel: `https://www.coreaplicativo.com.br/indique/simulado-${c.pi.slice(-6)}` })) }
  : {
    pedirLink: async (c) => {
      const r = await fetch("https://itoylenzvahbscgjgtqf.supabase.co/functions/v1/afiliados", {
        method: "POST", headers: { "Content-Type": "application/json", apikey: ANON_PRESENTE, Authorization: `Bearer ${ANON_PRESENTE}` },
        body: JSON.stringify({ action: "indique_link", ref: c.ref, pi: c.pi }),
      });
      const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
      if (r.ok && j.ok === true && typeof j.link === "string" && typeof j.painel === "string") return { codigo: String(j.codigo ?? ""), link: j.link, painel: j.painel, emailEnviado: j.email_enviado === true };
      return { erro: String(j.motivo ?? `http_${r.status}`) };
    },
  };
// 22/11: nos braços 27,90/47,90 sempre a cara "c" (as outras mostram "R$ 67,90 de volta", o preço de sempre)
const depsIndique = () => ({ api: apiIndique(), evento, copiar: (t: string) => copiarTexto(t), estilo: PRECO_MENOR ? "c" as const : estiloIndique() });
const abrirIndiqueOferta = (c: CompraPaga) => {
  abrirIndique({ ref: c.ref, pi: c.pi }, depsIndique());
};
// críticas 17/11: recarregou a aba depois de pagar → faixa no topo ("Você já comprou" · Como entrar no app · Seu link de indicação)
if (INDIQUE) window.setTimeout(() => {
  const c = lerCompraIndique();
  if (c) faixaJaComprou(c, depsIndique(), "/como-entrar");
}, 0);
const postarPresente = async (corpo: Record<string, unknown>): Promise<Record<string, unknown>> => {
  const r = await fetch("https://itoylenzvahbscgjgtqf.supabase.co/functions/v1/stripe-presente", {
    method: "POST", headers: { "Content-Type": "application/json", apikey: ANON_PRESENTE, Authorization: `Bearer ${ANON_PRESENTE}` }, body: JSON.stringify(corpo),
  });
  const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  return r.ok ? j : { ...j, ok: false };
};
const ANON_PRESENTE = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Iml0b3lsZW56dmFoYnNjZ2pndHFmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQzMTc4NzUsImV4cCI6MjA4OTg5Mzg3NX0.G3bJEdD5B5lmc1cic6UYGeu2xv4XrbmZ9MA_afoYnLg";
type ApiOfertaPresente = import("./upsell-presente").ApiPresente & { cobrar: () => Promise<import("./upsell-presente").ResultadoUmToque> };
const CODIGO_SIMULADO_PRESENTE_OFERTA = "00020101021226870014br.gov.bcb.pix2565qr.stripe.com/pix/SIMULADO-PRESENTE-SEM-COBRANCA5204000053039865405" + "24.905802BR5904CORE6009SAO PAULO62070503***6304ABCD";
function apiPresenteOferta(c: CompraPaga): ApiOfertaPresente {
  if (SIMULADO) {
    const sim = () => w.__landingSimularU2027 ?? {};
    return {
      simulado: true,
      cobrar: () => espera(1200).then(() => (sim().recusar ? { recusado: true as const } : sim().falhar ? { erro: "simulado" } : { pago: true as const, pedido: `pi_sim_presente_${c.pi.slice(-6)}`, codigo: null, de: null })),
      gerar: () => espera(600).then(() => (sim().falhar
        ? { erro: "Não consegui gerar o Pix agora. Tenta de novo em alguns segundos.", onde: "simulado" }
        : { orderId: `pi_sim_presente_${c.pi.slice(-6)}`, qrCode: CODIGO_SIMULADO_PRESENTE_OFERTA, qrCodeBase64: null, expiresAt: new Date(Date.now() + 24 * 3600e3).toISOString(), donoIgual: true })),
      conferir: async () => ({ pago: false, codigo: null }),
      buscar: (pedido) => espera(500).then(() => ({ codigo: `SMPX${pedido.toUpperCase().replace(/[^A-HJKMNP-Z2-9]/g, "").slice(-4).padStart(4, "X")}`, de: null })),
      gravarNome: async () => true,
    };
  }
  const prova = { ref: c.ref, pi: c.pi };
  const estadoAgora = () => postarPresente({ acao: "estado", ...prova }).catch(() => ({ ok: false }) as Record<string, unknown>);
  const pagoDe = (j: Record<string, unknown>) => ({ pago: true as const, pedido: String(j.pedido ?? ""), codigo: typeof j.codigo === "string" ? j.codigo : null, de: typeof j.de === "string" ? j.de : null });
  return {
    simulado: false,
    cobrar: async () => {
      const j = await postarPresente({ acao: "cartao", ...prova }).catch(() => ({ ok: false, motivo: "rede" }) as Record<string, unknown>);
      if (j.ok === true && j.pago === true) return pagoDe(j);
      if (j.recusado === true) return { recusado: true as const };
      if (["sem_cartao", "cartao_nao_salvo", "outro_cliente", "pix_vivo", "login"].includes(String(j.motivo))) return { semCartao: true as const };
      if (j.motivo === "sem_conta") return { erro: "sem_conta" };
      if (j.ok === true && (j.acao === true || j.processando === true)) {
        // o banco pediu 3DS: o Stripe.js da MESMA camada termina; depois o servidor diz se pagou
        if (j.acao === true && typeof j.client_secret === "string") {
          const m = await carregarStripeCheckout();
          const s = m.stripeDaCamada();
          // revisão B3: sem o Stripe.js não é recusa do banco — mensagem neutra (o "tente de novo")
          if (!s?.handleNextAction) return { erro: "sem_stripe" };
          const r = await s.handleNextAction({ clientSecret: j.client_secret }).catch(() => ({ error: { code: "falhou" } }));
          if (r.error) return { recusado: true as const };
        }
        for (let i = 0; i < 4; i++) {
          const e = await estadoAgora();
          if (e.ok === true && e.pago === true) return pagoDe(e);
          await espera(1500);
        }
        return { erro: "sem_confirmacao" };
      }
      return { erro: String(j.motivo ?? "falhou") };
    },
    gerar: async () => {
      const j = await postarPresente({ acao: "pix", ...prova }).catch(() => ({ ok: false }) as Record<string, unknown>);
      if (j.ok === true && j.pago === true) { const p = pagoDe(j); return { presentePago: true as const, pedido: p.pedido, codigo: p.codigo ?? "", de: p.de }; }
      const px = j.pix as { orderId?: string; qrCode?: string; expiresAt?: string } | undefined;
      if (j.ok === true && px?.orderId && px.qrCode && px.expiresAt) return { orderId: px.orderId, qrCode: px.qrCode, qrCodeBase64: null, expiresAt: px.expiresAt, donoIgual: true };
      return { erro: "Não consegui gerar o Pix agora. Tenta de novo em alguns segundos.", onde: String(j.motivo ?? "stripe_presente") };
    },
    conferir: async () => { const e = await estadoAgora(); return { pago: e.ok === true && e.pago === true, codigo: typeof e.codigo === "string" ? e.codigo : null }; },
    buscar: async () => { const e = await estadoAgora(); return e.ok === true && typeof e.codigo === "string" ? { codigo: e.codigo, de: typeof e.de === "string" ? e.de : null } : null; },
    gravarNome: async (pedido, nome) => { const j = await postarPresente({ acao: "nome", ...prova, pedido, nome }).catch(() => ({ ok: false })); return (j as { ok?: boolean }).ok === true; },
  };
}
let presenteOferta: import("./upsell-2027").Upsell2027 | null = null;
/** revisão B5: a compra fica na aba (sessionStorage) — a recarga depois de pagar reabre o presente onde parou (oferta, QR ou cartão) */
const CHAVE_COMPRA_PRESENTE = "oferta-presente-compra";
/** revisão 2 (B-novo-1): a recarga só reabre o presente nas primeiras horas (uma aba velha do Instagram não traz a oferta de volta) */
const REABRE_PRESENTE_MS = 3 * 3600e3;
const guardarCompraPresente = (c: CompraPaga) => {
  try {
    const ja = JSON.parse(sessionStorage.getItem(CHAVE_COMPRA_PRESENTE) || "null") as { pi?: string; em?: number } | null;
    sessionStorage.setItem(CHAVE_COMPRA_PRESENTE, JSON.stringify({ ...c, em: ja?.pi === c.pi && typeof ja.em === "number" ? ja.em : Date.now() }));
  } catch { /* heap */ }
};
const lerCompraPresente = (): CompraPaga | null => {
  try {
    const c = JSON.parse(sessionStorage.getItem(CHAVE_COMPRA_PRESENTE) || "null") as (CompraPaga & { em?: number }) | null;
    if (!c || typeof c.pi !== "string" || !/^pi_/.test(c.pi) || typeof c.ref !== "string") return null;
    if (typeof c.em !== "number" || Date.now() - c.em > REABRE_PRESENTE_MS) return null;
    return c;
  } catch { return null; }
};
let presenteOfertaPago = false;
let abrindoPresente: string | null = null;
const abrirPresenteOferta = (c: CompraPaga) => {
  if (abrindoPresente === c.pi) return; // a recarga e o pago podem chamar juntos: 1 página só
  abrindoPresente = c.pi;
  guardarCompraPresente(c);
  void carregarComRetry(() => import("./upsell-presente"), { recarregar: false }).then((m) => {
    if (presenteOferta) return;
    const api = apiPresenteOferta(c);
    const fora = document.createElement("div");
    const rotulo = c.cartao?.final ? `${c.cartao.marca ? `${c.cartao.marca.charAt(0).toUpperCase()}${c.cartao.marca.slice(1)} ` : ""}•••• ${c.cartao.final}` : null;
    const u = m.criarUpsellPresente(c.pi, {
      caixa: fora, card: fora, api, evento, copiarNoToque, copiarTexto: (x) => copiarTexto(x), desenharQr: (alvo, p) => desenharQr(alvo, p),
      email: () => c.email,
      valorPago: () => ST_PRECO / 100,
      aoTerminar: () => {
        presenteOferta = null;
        // "Agora não": a linha de "dá pra dar depois" só quando a entrada da página Você existe (nunca mandar procurar o que não há)
        if (!presenteOfertaPago) void import("@/lib/presente-entrada").then((pe) => { if (pe.entradaLigadaAqui()) void carregarStripeCheckout().then((sc) => sc.notaNoPago(pe.NOTA_DEPOIS)); }).catch(() => null);
      },
      aoMudar: () => { if (presenteOferta?.etapa() === "pronto") presenteOfertaPago = true; },
      faixaConfirmada: () => "o CORE é seu pra sempre",
      valor: VALOR_PRESENTE_OFERTA, ancora: ST_PRECO / 100, semHistorico: true,
      extraEvento: { pagina: "oferta", valor: Math.round(VALOR_PRESENTE_OFERTA * 100) },
      umToque: c.metodo === "card" ? { rotulo, cobrar: api.cobrar } : undefined,
    });
    if (!u.ativo()) return;
    presenteOferta = u;
    u.render();
    // revisão A2: a compra principal não ficou ligada a uma conta (o webhook ignorou) → o presente sai da tela, sem cobrar nada
    if (!SIMULADO) void postarPresente({ acao: "estado", ref: c.ref, pi: c.pi }).then((e) => { if (e.motivo === "sem_conta" && presenteOferta === u) { evento("landing_presente_sem_acesso", { motivo: "sem_conta", pagina: "oferta" }); presenteOferta = null; u.parar(); } }).catch(() => null);
  }, () => { abrindoPresente = null; evento("landing_erro", { onde: "chunk_presente_oferta" }); }); // revisão 2 (B-novo-2): a falha não prende a marca
};
if (UP_OFERTA) window.setTimeout(() => {
  const c = lerCompraPresente();
  if (c && !presenteOferta && lerEstadoPresenteLp(c.pi).etapa !== "fim") abrirPresenteOferta(c);
}, 0);
const opcoesStripe = () => ({
  ...(UP_OFERTA ? { presente: { abrir: abrirPresenteOferta } } : {}),
  ...(INDIQUE ? { indique: { abrir: abrirIndiqueOferta } } : {}),
  ...(BRACO_PRECO ? { bracoPreco: Number(BRACO_PRECO) } : {}),
  ...(POS_APP ? { posApp: true } : {}),
  pk: ST_PK, precoCentavos: ST_PRECO, parcelasMax: Number(w.__landing?.stripe_parcelas_max) || 12, producao: PRODUCAO, pedeCpf: w.__landing?.stripe_pede_cpf === true,
  evento: eventoStripe, pixel: pixelStripe, atrib: { ...atrib, ...(LPO_ATIVO ? { braco_lp_oferta: String(BRACO_LP_OFERTA) } : {}), ...(INDICADOR ? { indicador: INDICADOR } : {}) }, sessao, aparelho, urlChegada: URL_DE_CHEGADA, fbclid: BUSCA.get("fbclid"),
});
/** 09/12 (crítica r1 oferta-pix-pos M1 / técnico B; em toda visita, fora de qualquer teste): quem paga pela Stripe no /organizar fica marcada
 *  como "já comprou" (cookie de 400 dias + localStorage, ./marcador.ts) — a MESMA regra da /oferta (aoPagarStripe). Fechou o "Pronto!",
 *  recarregou ou abriu noutra aba: "Você já tem o CORE" com App Store, Google Play e "Já tenho conta? Entrar", e a barra fixa para de vender.
 *  Antes, só a faixa "Você já comprou ✓" até recarregar; depois a página vendia de novo (06–08/12: 15% dos compradores voltaram em 24 h). */
const aoPagarStripeOrg = () => {
  const doCartao = (document.getElementById("lp-email-antes") as HTMLInputElement | null)?.value.trim().toLowerCase() || null;
  marcarCompra({ oferta: "stripe", email: lerEmailPagando() ?? doCartao });
  esquecerPixStripe(); // rodada 4: o Pix guardado no aparelho já pagou (a volta é pelo marcador de compra)
  pararVoltaPix();
  try { sessionStorage.removeItem(CHAVE_EMAIL_PAGANDO); } catch { /* noop */ }
  jaTem = lerCompra();
  render();
  irAoJaTemAoFechar();
};
const eventoOrganizar: typeof evento = (nome, dados) => {
  evento(nome, dados);
  if (nome === "landing_stripe_pagar") guardarEmailPagando();
  if (nome === "landing_stripe_pago") { try { aoPagarStripeOrg(); } catch { /* o Purchase vem logo depois: nada aqui pode impedir */ } }
};
/** 22/12 (revisor): o pedido que o checkout desta página abre — o preço, a linha do servidor e o prefixo das chaves na aba. É sempre o da
 *  página, menos na volta do banco (3DS) que atravessou uma troca de preço (saiu às 23h58 a 19,90, voltou às 00h01 numa página de 27,90):
 *  aí vale o pedido da SAÍDA, senão o cartão aprovado virava "Pagamento recebido?" e o recusado ficava preso no erro. */
const pedidoOrg: { prefixo: string; pagina: PaginaOrg; centavos: number } = { prefixo: PREFIXO_ORG, pagina: PAGINA_ORG, centavos: PRECO_ORG_CENTAVOS };
/** 26/12 (revisor): na página de 34,90, o Pix de 27,90 gerado antes da meia-noite ainda vale: enquanto ele viver, o pedido desta visita é ELE (faixa
 *  "Seu Pix de R$ 27,90 está esperando" e o mesmo QR). Vencido, pago ou com outro e-mail: volta o pedido da página, a 34,90. */
const pedidoDaPagina = (): void => { Object.assign(pedidoOrg, { prefixo: PREFIXO_ORG, pagina: PAGINA_ORG, centavos: PRECO_ORG_CENTAVOS }); };
const pixDaOferta = (ped: { ref: string; pagina?: string; em: number }): boolean => P34 && ped.pagina === "p2027" && Date.now() - ped.em < 35 * 60e3; // Pix de 27,90 vencido não reabre depois da virada
function pedidoDoPixDaOferta(ref: string): void {
  const prefixo = ["natal", "anonovo", "vintesete"].find((x) => ref.startsWith(`${x}-`)) ?? "vintesete";
  Object.assign(pedidoOrg, { prefixo, pagina: "p2027", centavos: 2790 });
}
function pedidoDaVoltaDoBanco(pi: string): void {
  for (const prefixo of ["organizar", "natal", "vintesete", "anonovo", "trintaquatro"]) {
    let guardado: unknown = null;
    try { guardado = (JSON.parse(sessionStorage.getItem(`${prefixo}-stripe-pi`) || "null") as { pi?: unknown } | null)?.pi; } catch { /* sem storage: fica o da página */ }
    if (guardado !== pi) continue;
    Object.assign(pedidoOrg, prefixo === "organizar" ? { prefixo, pagina: "organizar", centavos: 1990 } : prefixo === "trintaquatro" ? { prefixo, pagina: "org34", centavos: 3490 } : { prefixo, pagina: "p2027", centavos: 2790 });
    return;
  }
}
/** 22/11 (ORGANIZAR_STRIPE): as opções do checkout Stripe do /organizar — só 27,90, Pix marcado + cartão à vista (sem parcelas, sem CPF),
 *  o Pix "copiar primeiro" no Android e a medição da carteira (Apple/Google Pay — só mede, nada aparece). Sem presente, sem indique. */
const opcoesOrganizar = () => ({
  pk: String(w.__landing?.stripe_pk ?? ""), precoCentavos: pedidoOrg.centavos, pagina: pedidoOrg.pagina, storagePrefix: pedidoOrg.prefixo, parcelasMax: 1, pedeCpf: false,
  ...(pedidoOrg.pagina !== "organizar" ? { prefixoRef: pedidoOrg.prefixo } : {}), // 14/12: a ref do Natal nasce "natal-<uuid>" (a marca no servidor); 22/12: "vintesete-" e "anonovo-"; a 19,90, a ref de sempre
  pixCopiaPrimeiro: true, medirCarteira: true, producao: PRODUCAO, posApp: true, // 22/11 (dono): pós-compra = só o caminho pro app
  evento: eventoOrganizar, pixel, atrib: { ...atrib }, sessao, aparelho, urlChegada: URL_DE_CHEGADA, fbclid: BUSCA.get("fbclid"),
  // 09/12 rodada 4 (crítica r3 oferta-pix-pos MÉDIA): o Pix gerado fica no aparelho (24 h; o e-mail só no localStorage) — a volta por outro caminho reconhece
  aoTrocarEmailDoPix: (p: { pi: string; email: string }) => { const g = lerPixStripe(); if (g?.pi === p.pi) gravarPixStripe({ ...g, email: p.email }, g.em); },
  aoGerarPix: (p: { ref: string; pi: string; email: string }) => gravarPixStripe(pedidoOrg.pagina !== "organizar" ? { ...p, pagina: pedidoOrg.pagina } : p), // 14/12: o de 27,90 leva a página (26/12: e o de 34,90)
  // 28/12: o e-mail já tem o CORE pra sempre → nada é cobrado e a oferta vira o "Você já tem o CORE" (o mesmo cartão do Pix de antes)
  aoJaTer: (email: string) => { mostrarJaTem("servidor", email); if (document.getElementById("oc")?.hidden) levarAoJaTem(); else irAoJaTemAoFechar(); },
});
/** 09/12 rodada 3 (crítica r2 oferta-pix-pos 3): o pedaço do checkout não carregou. "Tente de novo" nunca funcionava (o import() que falhou
 *  fica guardado, também pelo navegador): o aviso agora é um botão "Toque pra recarregar" que guarda o e-mail digitado NA ABA e recarrega; na
 *  volta o e-mail está no campo e a página no cartão (no fim do arquivo). Raro: 0 chunk_stripe_organizar em 02–08/12. O texto e o botão:
 *  htmlErroPagar (perto do erroPix). */
function abrirStripeOrganizar(email: string | null): void {
  if (erroChunkOrg) { erroChunkOrg = false; erroPix = null; render(); }
  // rodada 4 (crítica r3 oferta-pix-pos MÉDIA): com um Pix guardado neste aparelho (e o servidor não disse "pago" nem "vencido"), a camada abre
  // NELE — a mesma ref e o mesmo PI: o servidor devolve o mesmo QR (ou o pago), nunca um pedido novo. A camada assume a espera (o vigiar dela).
  const daOferta = !voltaPix && pedidoOrg.pagina !== PAGINA_ORG ? lerPixStripe() : null; // 34,90: o Pix de 27,90 que esta visita já reabriu
  const guardado = voltaPix && !voltaPix.outroPreco ? voltaPix.ped : daOferta; // 14/12: um Pix de OUTRO preço (19,90 × Natal 27,90) nunca reabre aqui
  // 09/12 (conferência final, MÉDIA): só reabre o Pix guardado se o e-mail de agora for o DELE. Trocou o e-mail (ou o guardado não tem e
  // digitou um) → pedido novo, senão ela pagava o QR velho, o acesso saía no e-mail velho e o "Pronto!" mandava entrar com o novo.
  const normal = (x: string | null | undefined) => (x ?? "").trim().toLowerCase();
  const trocouEmail = !!(guardado && ((email && normal(guardado.email) !== normal(email)) || (daOferta && !pixDaOferta(daOferta))));
  // 29/12 (TESTE_34): numa visita de 27,90, o Pix de 34,90 que este aparelho já gerou continua sendo perguntado com a camada aberta (pagou ele = o "Pronto!")
  if (!voltaPix?.outroPreco || voltaPix.ped.pagina !== "org34") pararVoltaPix();
  document.getElementById("pc-faixa-pix")?.remove();
  void carregarStripeCheckout().then((m) => {
    if (guardado && trocouEmail) { m.esquecerPedidoNaAba(pedidoOrg.prefixo, guardado.ref); pedidoDaPagina(); evento("landing_stripe_volta_email_trocado", {}); }
    else if (guardado) m.semearPedidoNaAba(pedidoOrg.prefixo, guardado);
    return m.abrirCheckout(email ? { ...opcoesOrganizar(), emailInicial: email } : opcoesOrganizar());
  })
    .catch(() => { evento("landing_erro", { onde: "chunk_stripe_organizar" }); erroChunkOrg = true; erroPix = ERRO_CHUNK_ORG; render(); });
}
document.addEventListener("click", (e) => {
  const b = (e.target as Element | null)?.closest?.("[data-recarregar-pagamento]");
  if (!b) return;
  const email = (document.getElementById("lp-email-antes") as HTMLInputElement | null)?.value.trim() ?? "";
  try { sessionStorage.setItem(CHAVE_RECARGA_ORG, JSON.stringify({ email, em: Date.now() })); } catch { /* sem storage: recarrega mesmo assim */ }
  evento("landing_cta", { onde: "recarregar_pagamento" });
  try { location.reload(); } catch { /* jsdom */ }
});
if (ORG_STRIPE) {
  // voltou de um 3DS por redirecionamento (?payment_intent=…&redirect_status=…): reabre o checkout no estado certo (a mesma regra da /oferta)
  if (BUSCA.get("payment_intent") && BUSCA.get("redirect_status")) {
    try {
      const limpa = new URL(location.href);
      for (const k of ["payment_intent", "payment_intent_client_secret", "redirect_status"]) limpa.searchParams.delete(k);
      history.replaceState(history.state, "", `${limpa.pathname}${limpa.search}${limpa.hash}`);
    } catch { /* noop */ }
    const voltaDoBanco = { pi: String(BUSCA.get("payment_intent")), status: String(BUSCA.get("redirect_status")) };
    pedidoDaVoltaDoBanco(voltaDoBanco.pi);
    void carregarStripeCheckout().then((m) => m.abrirCheckout({ ...opcoesOrganizar(), voltaDoBanco }));
  }
  // rodada 3: a falha do pré-carregamento não vira erro solto ("Unhandled Promise Rejection"); o toque em Pagar pede de novo e mostra o aviso
  ocioso(() => { void carregarStripeCheckout().then((m) => m.preaquecerStripe(String(w.__landing?.stripe_pk ?? ""), PRODUCAO)).catch(() => null); }, 3000);
}
/* ── 11/11: braço "pagina" (AB_OFERTA_EMAIL): o e-mail no cartão da oferta, acima do botão. Sem e-mail válido o checkout não abre (o erro fica
 *    embaixo do campo); com ele, o checkout abre já preenchido. O e-mail nunca vai em evento. A aba guarda o que foi digitado (recarga / volta do banco). ── */
const CHAVE_EMAIL_OFERTA = "oferta-email-pagina";
const campoOferta = OEM_PAGINA ? (document.getElementById("lp-email-of") as HTMLInputElement | null) : null;
const erroOfertaEl = document.getElementById("lp-email-of-erro");
const sugOfertaEl = document.getElementById("lp-email-of-sugestao") as HTMLButtonElement | null;
const emailOfertaMedido = { comecou: false, valido: false };
function erroEmailOferta(msg: string | null) {
  if (!campoOferta || !erroOfertaEl) return;
  erroOfertaEl.textContent = msg ?? "";
  erroOfertaEl.hidden = !msg;
  if (msg) campoOferta.setAttribute("aria-invalid", "true"); else campoOferta.removeAttribute("aria-invalid");
}
function sugerirEmailOferta() {
  if (!campoOferta || !sugOfertaEl) return;
  const sg = sugestaoDeEmail(campoOferta.value);
  sugOfertaEl.hidden = !sg;
  if (sg && sugOfertaEl.dataset.v === sg) return; // a mesma razão do atualizarSugestao
  sugOfertaEl.dataset.v = sg ?? "";
  sugOfertaEl.innerHTML = sg ? `Você quis dizer <b>${esc(sg)}</b>?` : "";
}
/** começou a digitar / ficou válido: 1× por carga da página */
function medirEmailOferta() {
  if (!campoOferta) return;
  const v = campoOferta.value.trim().toLowerCase();
  if (v && !emailOfertaMedido.comecou) { emailOfertaMedido.comecou = true; evento("landing_oferta_email_comecou", {}); }
  if (EMAIL_OK.test(v)) {
    if (!emailOfertaMedido.valido) { emailOfertaMedido.valido = true; evento("landing_oferta_email_valido", {}); }
    try { sessionStorage.setItem(CHAVE_EMAIL_OFERTA, v); } catch { /* fica só no campo */ }
  }
}
/** o e-mail do cartão, conferido. null = o checkout não abre: o erro aparece embaixo do campo, que ganha o foco */
function emailDaOferta(): string | null {
  if (!campoOferta) return null;
  const email = campoOferta.value.trim().toLowerCase();
  const final = erroDoFinal(email); // 26/12: ".comg", ".con"
  const motivo = !email ? "vazio" : !EMAIL_OK.test(email) ? "invalido" : final ? "final" : null;
  if (!motivo) { erroEmailOferta(null); return email; }
  erroEmailOferta(motivo === "vazio" ? "Digite seu e-mail pra continuar: é por ele que você entra no CORE." : final ?? "Confira o e-mail: parece que falta alguma coisa.");
  evento("landing_email_antes_erro", { motivo, onde: "oferta_pagina" });
  try { campoOferta.focus({ preventScroll: true }); campoOferta.scrollIntoView({ block: "center", behavior: "smooth" }); } catch { /* jsdom */ }
  return null;
}
if (STRIPE) {
  const abrirStripe = (de?: string) => {
    evento("landing_cta", { onde: "stripe", fase: estado.fase, ...(de ? { de } : {}) });
    let emailInicial: string | null = null;
    if (OEM_PAGINA && campoOferta) { emailInicial = emailDaOferta(); if (!emailInicial) return; }
    void carregarStripeCheckout().then((m) => m.abrirCheckout(emailInicial ? { ...opcoesStripe(), emailInicial } : opcoesStripe()));
  };
  if (campoOferta) {
    try { const guardado = sessionStorage.getItem(CHAVE_EMAIL_OFERTA); if (guardado && EMAIL_OK.test(guardado)) campoOferta.value = guardado; } catch { /* noop */ }
    campoOferta.addEventListener("input", () => { erroEmailOferta(null); sugerirEmailOferta(); medirEmailOferta(); });
    campoOferta.addEventListener("blur", sugerirEmailOferta);
    campoOferta.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); campoOferta.blur(); abrirStripe("email"); } });
    sugOfertaEl?.addEventListener("click", () => {
      const v = sugOfertaEl.dataset.v; if (!v) return;
      campoOferta.value = v; sugOfertaEl.hidden = true; erroEmailOferta(null);
      evento("landing_email_antes_sugestao", { onde: "oferta_pagina" }); medirEmailOferta();
    });
  }
  document.getElementById(ID_BOTAO_HM)?.addEventListener("click", () => abrirStripe());
  if (LPO_NOVA) {
    ligarOfertaNova({ abrir: abrirStripe });
    // 06/11 (só com LPO_STRIPE_CEDO "on"): só o download, nunca antes do load; a tag <script> continua sendo a do checkout, que não muda
    if (PRODUCAO && w.__landing?.lpo_stripe_cedo === "on") depoisDoPixel(() => depoisDoLoad(() => ocioso(preaquecerStripe, 1000)));
  }
  // voltou de um 3DS por redirecionamento (?payment_intent=…&redirect_status=…): reabre o checkout no estado certo
  if (BUSCA.get("payment_intent") && BUSCA.get("redirect_status")) {
    // 3 (revisão): lido o retorno do banco, a URL fica limpa (recarregar não reabre a "volta" de novo)
    try {
      const limpa = new URL(location.href);
      for (const k of ["payment_intent", "payment_intent_client_secret", "redirect_status"]) limpa.searchParams.delete(k);
      history.replaceState(history.state, "", `${limpa.pathname}${limpa.search}${limpa.hash}`);
    } catch { /* noop */ }
    const voltaDoBanco = { pi: String(BUSCA.get("payment_intent")), status: String(BUSCA.get("redirect_status")) };
    void carregarStripeCheckout().then((m) => m.abrirCheckout({ ...opcoesStripe(), voltaDoBanco }));
  }
  // pré-aquece o módulo quando a oferta aparece (o toque abre na hora)
  ocioso(() => { void carregarStripeCheckout(); }, 4000);
  // 06/11 (dono): o Stripe.js em segundo plano logo depois da 1ª tela, sem esperar a oferta (metade esperava mais de 3,8 s depois do toque)
  ocioso(() => { void carregarStripeCheckout().then((m) => m.preaquecerStripe(ST_PK, PRODUCAO)); }, 3000);
  aoVerOferta = () => ocioso(() => { void carregarStripeCheckout().then((m) => m.preaquecerStripe(ST_PK, PRODUCAO)); }, 2000);
  if (ofertaVista) aoVerOferta();
}

/* ───────────────────────── 18/11: /escolha — os 2 planos (./planos-checkout.ts, chave PLANOS_PAGINA no <head>) ─────────────────────────
 * O cartão da oferta vira "Escolha seu plano" (Vitalício em destaque, com as parcelas; Mensal com "cancele quando quiser"). O botão de
 * sempre (#lp-hotmart-atual) abre o checkout em tela cheia JÁ no plano marcado (dá pra trocar lá dentro). O ?ref= do indique vai no
 * pedido (atrib.indicador → metadata da compra); o pós-pago do vitalício abre a folha do indique (a mesma da /oferta).
 * Fora da /escolha (PLANOS false) nada daqui roda. */
type ModPlanos = typeof import("./planos-checkout");
let modPlanos: Promise<ModPlanos> | null = null;
const carregarPlanos = () => (modPlanos ??= import("./planos-checkout"));
const INDICADOR_PLANOS = PLANOS ? capturarIndicador(location.search, storageAtrib, { ler: lerCookie, gravar: gravarCookie }) : null;
if (INDICADOR_PLANOS) evento("landing_indicado", { indicador: INDICADOR_PLANOS, tela: "planos" });
const CHAVE_PLANO = "planos-plano";
let planoPagina: Plano = "vitalicio";
if (PLANOS) {
  try { const g = sessionStorage.getItem(CHAVE_PLANO); if (ehPlano(g)) planoPagina = g; } catch { /* noop */ }
  // as peças da /escolha (o <template id="pl-tpl">): o script logo depois dele já pôs no lugar; se não rodou (HTML injetado), põe aqui
  const tpl = document.getElementById("pl-tpl") as HTMLTemplateElement | null;
  if (tpl && !tpl.hasAttribute("data-feito")) {
    tpl.setAttribute("data-feito", "");
    for (const el of [...(tpl.content.cloneNode(true) as DocumentFragment).children]) {
      const alvo = document.querySelector(el.getAttribute("data-pl-depois") ?? "");
      if (alvo) alvo.after(el);
    }
  }
  const plMax = Math.max(1, Math.min(12, Number(w.__landing?.planos_parcelas_max) || 12));
  document.querySelectorAll<HTMLElement>("[data-pl-preco]").forEach((el) => { el.textContent = reaisPlanos(el.dataset.plPreco === "mensal" ? PL_MENSAL : PL_VIT); });
  document.querySelectorAll<HTMLElement>("[data-pl-parcela]").forEach((el) => { if (plMax > 1) el.textContent = `ou ${textoParcela(PL_VIT, plMax)}`; else el.remove(); });
  if (!vitalicioMenosQue3Meses(PL_VIT, PL_MENSAL)) document.querySelector(".pl-compara")?.remove();
  const botoesPlano = [...document.querySelectorAll<HTMLButtonElement>("[data-plano]")];
  const marcarPlano = (p: Plano) => {
    planoPagina = p;
    try { sessionStorage.setItem(CHAVE_PLANO, p); } catch { /* noop */ }
    botoesPlano.forEach((b) => { const sim = b.dataset.plano === p; b.setAttribute("aria-checked", String(sim)); b.tabIndex = sim ? 0 : -1; });
  };
  marcarPlano(planoPagina);
  botoesPlano.forEach((b, i) => {
    b.addEventListener("click", () => { const p = b.dataset.plano as Plano; if (p === planoPagina) return; marcarPlano(p); evento("landing_plano", { plano: p, onde: "cartao", via: "toque" }); });
    b.addEventListener("keydown", (ev) => {
      if (!/^Arrow(Left|Right|Up|Down)$/.test(ev.key)) return;
      ev.preventDefault();
      const outro = botoesPlano[(i + 1) % botoesPlano.length];
      outro.focus(); outro.click();
    });
  });
  const opcoesPlanos = (extra: Partial<import("./planos-checkout").OpcoesPlanos> = {}): import("./planos-checkout").OpcoesPlanos => ({
    pk: ST_PK, producao: PRODUCAO, plano: planoPagina, vitalicioCentavos: PL_VIT, mensalCentavos: PL_MENSAL, parcelasMax: plMax,
    pixMensal: w.__landing?.planos_pix_mensal === true,
    evento, pixel, atrib: { ...atrib, ...(INDICADOR_PLANOS ? { indicador: INDICADOR_PLANOS } : {}) }, sessao, aparelho, urlChegada: URL_DE_CHEGADA, fbclid: BUSCA.get("fbclid"),
    indique: { abrir: (c) => abrirIndique({ ref: c.ref, pi: c.pi }, depsIndique()) },
    ...extra,
  });
  document.getElementById(ID_BOTAO_HM)?.addEventListener("click", () => {
    evento("landing_cta", { onde: "planos", plano: planoPagina, fase: estado.fase });
    void carregarPlanos().then((m) => m.abrirPlanos(opcoesPlanos()), () => evento("landing_erro", { onde: "chunk_planos" }));
  });
  // voltou de um 3DS por redirecionamento (?payment_intent=…&redirect_status=…): reabre o checkout no estado certo, com a URL limpa
  if (BUSCA.get("payment_intent") && BUSCA.get("redirect_status")) {
    try {
      const limpa = new URL(location.href);
      for (const k of ["payment_intent", "payment_intent_client_secret", "redirect_status"]) limpa.searchParams.delete(k);
      history.replaceState(history.state, "", `${limpa.pathname}${limpa.search}${limpa.hash}`);
    } catch { /* noop */ }
    const voltaDoBanco = { pi: String(BUSCA.get("payment_intent")), status: String(BUSCA.get("redirect_status")) };
    void carregarPlanos().then((m) => m.abrirPlanos(opcoesPlanos({ voltaDoBanco })));
  }
  ocioso(() => { void carregarPlanos(); }, 4000);
  aoVerOferta = () => ocioso(() => { void carregarPlanos().then((m) => m.preaquecerPlanos(ST_PK, PRODUCAO)); }, 2000);
  if (ofertaVista) aoVerOferta();
}

/* ───────────────────────── 31/10: "Seu 2027 organizado" no pós-pago (./upsell-2027.ts, só com a chave ou o link do e-mail) ───────────────────────── */
function carregarU2027(): Promise<ModU2027> {
  if (modU2027) return Promise.resolve(modU2027);
  if (!carregandoU2027) {
    carregandoU2027 = carregarComRetry(() => import("./upsell-2027"), { recarregar: false })
      .then((m) => { modU2027 = m; return m; })
      .catch((e) => { carregandoU2027 = null; u27Falhou = true; evento("landing_erro", { onde: "chunk_u2027", msg: String(e).slice(0, 120) }); throw e; });
  }
  return carregandoU2027;
}
/** 01/11: o presente toma o lugar do 2027 NESTA tela? (a chave; o link do e-mail do 2027 e a retomada de um QR do 2027 seguem no 2027) */
function presenteNaTela(): boolean {
  return POS_PRESENTE && !(u27Volta && VOLTA_U2027) && !u27Retomada;
}
function carregarPresente(): Promise<ModPresente> {
  if (modPresente) return Promise.resolve(modPresente);
  if (!carregandoPresente) {
    carregandoPresente = carregarComRetry(() => import("./upsell-presente"), { recarregar: false })
      .then((m) => { modPresente = m; return m; })
      .catch((e) => { carregandoPresente = null; u27Falhou = true; evento("landing_erro", { onde: "chunk_presente", msg: String(e).slice(0, 120) }); throw e; });
  }
  return carregandoPresente;
}
/** o módulo da oferta desta tela (com UPSELL_POS "2027", o carregarU2027 de sempre) */
const carregarPos = (): Promise<unknown> => (presenteNaTela() ? carregarPresente() : carregarU2027());
const CODIGO_SIMULADO_PRESENTE = "00020101021226870014br.gov.bcb.pix2565qrcode.exemplo.com/pix/v2/SIMULACAO-SEM-COBRANCA-CORE-PRESENTE5204000053039865405" + "14.905802BR5904CORE6009SAO PAULO62070503***6304ABCD";
const apiPresente = (): import("./upsell-presente").ApiPresente => SIMULADO
  ? {
    simulado: true,
    gerar: (compra) => espera(600).then(() => (w.__landingSimularU2027?.falhar
      ? { erro: "Não consegui gerar o Pix agora. Tenta de novo em alguns segundos.", onde: "simulado" }
      : { orderId: `simulado-pv-${compra.slice(-8)}`, qrCode: CODIGO_SIMULADO_PRESENTE, qrCodeBase64: null, expiresAt: new Date(Date.now() + 24 * 3600e3).toISOString(), donoIgual: !w.__landingSimularU2027?.outraConta })),
    conferir: async () => ({ pago: false, codigo: null }),
    buscar: (pedido) => espera(500).then(() => ({ codigo: `SMPX${pedido.toUpperCase().replace(/[^A-HJKMNP-Z2-9]/g, "").slice(-4).padStart(4, "X")}`, de: null })),
    gravarNome: async () => true,
  }
  : {
    simulado: false,
    gerar: (compra) => pg(false).then((m) => m.gerarPixPresente(compra)),
    conferir: (pix: PixU2027) => pg(false).then((m) => m.conferirPixPresente(pix, u27Compra ?? "")),
    buscar: (pedido) => pg(false).then((m) => m.buscarPresenteLp(pedido)).catch(() => null),
    gravarNome: (pedido, nome) => pg(false).then((m) => m.nomePresenteLp(pedido, nome)).catch(() => false),
  };
/**
 * 01/11: o PRESENTE toma o cartão (no lugar do 2027). Nunca pra quem não comprou o CORE pra sempre (o LN_ano279 é de 1 ano) —
 * aí é a conta pronta de sempre, sem oferta nenhuma. O resto (carregando sem piscar, a página própria) é o mesmo do 2027.
 */
function presenteToma(compra: string): boolean {
  if (!estado.pago || estado.pago.orderId !== compra || !ehPraSempreOferta(estado.pago.oferta)) return false;
  if (!(u27 && u27Compra === compra) && lerEstadoPresenteLp(compra).etapa === "fim") return false;
  if (!modPresente) {
    const carregando = () => {
      card.dataset.fase = "conta";
      caixa.innerHTML = `<div class="lp-pago" data-testid="presente-carregando"><div class="lp-pix-gerando"><b>Pagamento confirmado</b><div class="lp-progresso"><i></i></div></div></div>`;
    };
    if (!(estado.fase === "pago" && u27Antes) || u27AntesDaRecarga) carregando();
    else window.setTimeout(() => { if (!modPresente && estado.fase === "pago" && u27Antes) carregando(); }, 400);
    void carregarPresente().then(() => render(), () => render());
    return true;
  }
  if (!u27 || u27Compra !== compra) {
    u27?.parar();
    u27Compra = compra;
    u27 = modPresente.criarUpsellPresente(compra, {
      caixa, card, api: apiPresente(), evento, copiarNoToque, copiarTexto: (c) => copiarTexto(c), desenharQr: (alvo, p) => desenharQr(alvo, p),
      email: () => estado.email ?? estado.emailPix ?? lerCompra()?.email ?? null,
      valorPago: () => (estado.pago ? VALOR_OFERTA[estado.pago.oferta] ?? null : null),
      aoTerminar: () => { render(); rolarAte(card, "start"); },
      aoMudar: () => { atualizarFixo(); rolarAte(card, "start"); },
      contaPronta: esperarContaU27,
      faixaConfirmada: () => "o CORE é seu pra sempre",
    });
  }
  if (!u27.ativo()) return false;
  return u27.render();
}
const CODIGO_SIMULADO_U27 = "00020101021226870014br.gov.bcb.pix2565qrcode.exemplo.com/pix/v2/SIMULACAO-SEM-COBRANCA-CORE-2027520400005303986540519.90" + "5802BR5904CORE6009SAO PAULO62070503***6304ABCD";
const apiU2027 = (): import("./upsell-2027").ApiU2027 => SIMULADO
  ? {
    simulado: true,
    gerar: (compra) => espera(600).then(() => (w.__landingSimularU2027?.semSessao
      ? { erro: "Esse código venceu.", onde: "sem_sessao" }
      : w.__landingSimularU2027?.falhar
      ? { erro: "Não consegui gerar o Pix agora. Tenta de novo em alguns segundos.", onde: "simulado" }
      : { orderId: `simulado-u27-${compra.slice(-8)}`, qrCode: CODIGO_SIMULADO_U27, qrCodeBase64: null, expiresAt: new Date(Date.now() + 24 * 3600e3).toISOString(), donoIgual: !w.__landingSimularU2027?.outraConta, comEmail: true })),
    conferir: async () => false,
  }
  : {
    simulado: false,
    gerar: (compra) => pg(false).then((m) => m.gerarPixU2027(compra)),
    conferir: (pix: PixU2027) => pg(false).then((m) => m.conferirPixU2027(pix)),
  };
/**
 * 31/10 (upsell-tela-cheia, o "glitch" que o dono viu no celular): pagou com o e-mail já dado (braço "email" do checkout, ou
 * o e-mail salvo na tela do QR) → a fase "pago" pintava o cartão "Pronto! Falta o seu e-mail / Pagamento confirmado" por um
 * instante (o finalizarConta + o módulo do 2027) e SÓ DEPOIS a oferta entrava: parecia que pulou. Agora, com o 2027 ligado
 * e o e-mail conhecido, a oferta toma o cartão JÁ no pago; o Pix do 2027 espera a conta final (contaPronta) por dentro.
 */
let u27Antes = false;
/** a oferta antecipada voltou por uma RECARGA (não há QR na tela pra ficar parado: o "Pagamento confirmado" entra já) */
let u27AntesDaRecarga = false;
let avisarContaU27: (() => void) | null = null;
const contaProntaU27 = new Promise<void>((ok) => { avisarContaU27 = ok; });
/** só a oferta ANTECIPADA (no pago, conta ainda sendo finalizada) espera; o link do e-mail, a retomada e a conta pronta, não */
const esperarContaU27 = (): Promise<void> => (u27Antes && estado.fase === "pago" ? contaProntaU27 : Promise.resolve());
/** A compra que o 2027 está oferecendo agora (null = nada do 2027 nesta tela). */
function u2027DaTela(): string | null {
  if (u27Volta && VOLTA_U2027) return VOLTA_U2027.compra;
  if (U2027 && (estado.fase === "conta" || (estado.fase === "pago" && u27Antes)) && estado.pago && !jaTem) return estado.pago.orderId;
  // crítica r2 (dinheiro 1): o Instagram zerou o localStorage com o QR do 2027 aberto — o estado do vitalício morreu (e o marcador
  // virou "já tem"), mas o cookie do 2027 diz qual compra é: o MESMO QR (ou o "Pronto") volta, nunca "Você já tem o CORE" sem ele
  if (U2027 && !estado.pago && u27Retomada) return u27Retomada.compra;
  return null;
}
/**
 * Crítica r2 (compradora 5): com o 2027 na tela, a caixa "7 dias pra testar tudo" (do vitalício) não fica embaixo dele — ela
 * lia como garantia do 2027. E pelo link do e-mail (ou na retomada) a página de venda do vitalício some inteira: só o cartão.
 * Só existe com o 2027 em jogo (a página sem a chave e sem ?r=u2027 nunca ganha o atributo nem o estilo).
 */
function paginaDoU2027(): void {
  const modo = u27Tela ? (((u27Volta && VOLTA_U2027) || u27Retomada) ? "link" : "pos") : (jaTemDoLink ? "link" : null);
  const html = document.documentElement;
  if (!modo) { html.removeAttribute("data-u27-pag"); return; }
  if (!document.getElementById("lp-u27-pag-css")) {
    const st = document.createElement("style");
    st.id = "lp-u27-pag-css";
    st.textContent = 'html[data-u27-pag] #oferta .lp-garantia{display:none}html[data-u27-pag="link"] main.lp>:not(.lp-barra):not(#oferta),html[data-u27-pag="link"] #fim{display:none!important}';
    document.head.appendChild(st);
  }
  html.setAttribute("data-u27-pag", modo);
}
function u2027Toma(): boolean {
  const compra = u2027DaTela();
  if (!compra || u27Falhou) return false;
  if (presenteNaTela()) return presenteToma(compra); // 01/11: UPSELL_POS = "presente" (com "2027", nada muda daqui pra baixo)
  // "Agora não" / Continuar desta compra (outra visita): direto a conta pronta, sem baixar nada
  if (!u27Volta && !(u27 && u27Compra === compra) && lerEstadoU2027(compra).etapa === "fim") return false;
  if (!modU2027) {
    // 31/10 (o "glitch"): no pago antecipado o cartão fica como está (o QR) até o módulo chegar — ele já vem baixando desde
    // que o QR apareceu; nada de "Pagamento confirmado" com barrinha piscando antes da oferta
    const carregando = () => {
      card.dataset.fase = "conta";
      caixa.innerHTML = `<div class="lp-pago" data-testid="u2027-carregando"><div class="lp-pix-gerando"><b>Pagamento confirmado</b><div class="lp-progresso"><i></i></div></div></div>`;
    };
    if (!(estado.fase === "pago" && u27Antes) || u27AntesDaRecarga) carregando();
    // rede lenta: o QR parado depois do "Já paguei" parece que nada aconteceu — passou de 1,2 s, mostra que confirmou
    // crítica r1 (técnico BAIXA 6): 400 ms (1,2 s parecia travado)
    else window.setTimeout(() => { if (!modU2027 && estado.fase === "pago" && u27Antes) carregando(); }, 400);
    void carregarU2027().then(() => render(), () => render());
    return true;
  }
  if (!u27 || u27Compra !== compra) {
    u27?.parar();
    u27Compra = compra;
    u27 = modU2027.criarUpsell2027(compra, {
      caixa, card, api: apiU2027(), evento, copiarNoToque, copiarTexto: (c) => copiarTexto(c), desenharQr: (alvo, p) => desenharQr(alvo, p),
      email: () => estado.email ?? estado.emailPix ?? lerCompra()?.email ?? null,
      // crítica r2: "O CORE é seu pra sempre." nos 2 braços (o atual dizia "Seu CORE é seu pra sempre."; a conta pronta do atual não muda)
      linhaConfirmada: () => (estado.pago ? `${estado.pago.oferta !== "LN_ano279" ? "O CORE é seu pra sempre." : "O CORE está liberado por 1 ano."} O acesso também vai pro seu e-mail.` : "Seu CORE já está pago. O acesso está no e-mail da compra."),
      valorPago: () => (estado.pago ? VALOR_OFERTA[estado.pago.oferta] ?? null : null),
      aoTerminar: () => { saidaDoLinkU2027(); u27Volta = false; render(); rolarAte(card, "start"); },
      aoMudar: () => { atualizarFixo(); rolarAte(card, "start"); },
      contaPronta: esperarContaU27,
      faixaConfirmada: () => (estado.pago ? (estado.pago.oferta !== "LN_ano279" ? "o CORE é seu pra sempre" : "o CORE é seu por 1 ano") : "o seu CORE já está pago"),
    });
    if (u27Volta && VOLTA_U2027) u27.voltaDoEmail(VOLTA_U2027.pix);
    else if (u27Retomada && u27Retomada.compra === compra) u27.retomar();
  }
  if (!u27.ativo()) { saidaDoLinkU2027(); u27Volta = false; return false; }
  return u27.render();
}
/**
 * Crítica r1 (ALTA): saiu do 2027 que chegou pelo LINK DO E-MAIL (Continuar / Agora não / Ver minha conta) num navegador sem a
 * compra (Mail → Safari) → "Você já tem o CORE" (lojas + "entre com o e-mail da compra"), NUNCA o cartão de venda do vitalício
 * ("Só hoje · R$ 27,90 · Pagar"). Grava o marcador de compra: a recarga e as próximas visitas também ficam na conta.
 */
function saidaDoLinkU2027(): void {
  const doLink = u27Volta && !!VOLTA_U2027;
  if ((!doLink && !u27Retomada) || estado.pago) return;
  u27Retomada = null; // crítica r2: a retomada (cookie) sai do mesmo jeito — "Você já tem o CORE", sem "Não fui eu que comprei"
  jaTemDoLink = true;
  if (jaTem) return;
  marcarCompra({});
  jaTem = lerCompra() ?? { em: Date.now(), oferta: null, email: null };
  jaTemDoLink = true;
  evento("landing_ja_tem", { via: doLink ? "link_u2027" : "retomada_u2027" });
}

/* r3 (oferta M1 / pix M1 / visitante-frio M1 — WebKit, 70% do tráfego): toda abertura que leva ao cartão (Pix vivo, pago, conta,
 * "já tem", código vencido com aviso) rolava até ele ANTES de os prints do "Por dentro" ganharem src; no WebKit um <img> sem src
 * não reserva altura e, quando o src chegava, +786 px entravam ACIMA do cartão (cartão em 204/786 px). O CSS agora reserva a
 * altura do celular (height, não max-height) e, por garantia, nos primeiros 6 s qualquer crescimento da página re-encosta o
 * cartão no topo — até a pessoa tocar/rolar por conta própria. */
const cartaoNoArranque = V2 && (estado.fase !== "oferta" || !!avisoOferta || !!lerCompra());
if (cartaoNoArranque) {
  // r1 (pix M2, v2): no Chromium a restauração de rolagem da recarga vencia o rolarAte e deixava o QR fora da tela. r3: também com
  // o aviso do vencido e com o "já tem" (antes só com fase ≠ oferta)
  try { history.scrollRestoration = "manual"; } catch { /* noop */ }
  if (typeof ResizeObserver !== "undefined") {
    let interagiu = false;
    const marcar = () => { interagiu = true; };
    for (const ev of ["touchstart", "wheel", "keydown", "pointerdown"]) window.addEventListener(ev, marcar, { passive: true, once: true });
    const fim = Date.now() + 6000;
    const ro = new ResizeObserver(() => {
      if (interagiu || Date.now() > fim || (estado.fase === "oferta" && !avisoOferta && !jaTem)) { ro.disconnect(); return; }
      if (Math.abs(card.getBoundingClientRect().top) > 1) rolarAte(card, "start", false);
    });
    ro.observe(document.body);
    window.setTimeout(() => ro.disconnect(), 6500);
  }
}

/* crítica r2 (dinheiro 1): o localStorage foi zerado (Instagram) com o QR do 2027 aberto ou já no "Pronto" — o cookie do 2027
 * traz a MESMA tela de volta (antes do "já tem", que pintaria "Você já tem o CORE" sem o código). */
if (U2027 && !VOLTA_U2027 && !estado.pago && (estado.fase === "oferta" || estado.fase === "erro")) {
  u27Retomada = lerU2027Guardado();
  if (u27Retomada) jaTemDoLink = true; // a saída dela é "Você já tem o CORE" sem "Não fui eu que comprei"
}

/* 29/10: o aparelho já comprou (cookie/localStorage) e a página voltou na oferta → "Você já tem o CORE" */
if (estado.fase === "oferta") { const m = lerCompra(); if (m) { jaTem = m; mostrarJaTem("marcador"); } }
/* 09/12 rodada 3 (crítica r2 oferta-pix-pos 3): voltou do "Toque pra recarregar" (o pedaço do checkout não tinha carregado): o e-mail que ela
 * digitou volta no campo e a página para no cartão, como no toque da barra. Só nesta aba e nos 10 min seguintes. */
if (ORG_STRIPE) {
  let volta: { email?: unknown; em?: unknown } | null = null;
  try { volta = JSON.parse(sessionStorage.getItem(CHAVE_RECARGA_ORG) || "null"); sessionStorage.removeItem(CHAVE_RECARGA_ORG); } catch { /* sem storage */ }
  if (volta && typeof volta.em === "number" && Date.now() - volta.em < 10 * 60e3 && estado.fase === "oferta" && !jaTem) {
    const campoVolta = document.getElementById("lp-email-antes") as HTMLInputElement | null;
    if (campoVolta && typeof volta.email === "string" && volta.email) campoVolta.value = volta.email;
    try { history.scrollRestoration = "manual"; } catch { /* noop */ }
    window.setTimeout(() => rolarAte($("oferta"), "start", false), 60);
  }
}
/* ── 09/12 rodada 4 (crítica r3 oferta-pix-pos MÉDIA; em toda visita do /organizar pela Stripe, fora do A/B): VOLTOU COM UM PIX GERADO NESTE
 * APARELHO. Quem paga no banco e volta por outro caminho (a aba recriada pelo Instagram, o anúncio de novo, a recarga) caía na página de venda
 * sem sinal da compra, e o "Pagar" abria um pedido NOVO (06–08/12: 27 compradoras voltaram em até 30 min; 10 nunca tiveram o pago visto pela
 * página; 3 tocaram em Pagar de novo; 2 geraram outro Pix). Com o Pix guardado (./marcador.ts, 24 h) e sem o marcador de compra, a página
 * pergunta ao stripe-status (o mesmo do checkout: só status/pago/método, nada de e-mail):
 *   pago       → marca "já comprou" ("Você já tem o CORE", a barra para) e abre o "Pronto!" em tela cheia (1×: é o 1º pós-compra que ela vê);
 *                fechar = a faixa "Você já comprou o CORE ✓" de sempre.
 *   esperando  → a ref e o PI voltam pra aba (o "Pagar" do cartão cai no MESMO Pix, nunca num pedido novo) + a faixa "Seu Pix de R$ 19,90 está
 *                esperando · Ver meu Pix" no topo; enquanto ela fica na página, a cada 5 s e na volta pra aba: pagou → o "Pronto!"; venceu → sai.
 *   vencido    → apaga o guardado.
 * Em todos, o e-mail volta pro campo (a recarga voltava com ele vazio). Evento: landing_stripe_volta {estado, pi, min_desde_pix, mesma_aba,
 * tem_email} (1× na chegada; depois_de_esperar: true quando muda com ela na página) e landing_cta {onde: "ver_meu_pix"}. O Purchase do navegador
 * NÃO sai aqui (a CAPI do servidor manda o dela; o "Ver meu Pix" que confirma dentro da camada segue o de sempre, com o mesmo eventID). ── */
function aoVoltarAbaPix() { if (document.visibilityState === "visible") void conferirVoltaPix(false); }
function pararVoltaPix() {
  if (voltaPix?.timer != null) window.clearInterval(voltaPix.timer);
  voltaPix = null;
  document.removeEventListener("visibilitychange", aoVoltarAbaPix);
}
async function conferirVoltaPix(primeira: boolean): Promise<void> {
  const v = voltaPix;
  if (!v || v.conferindo) return;
  // o QR já venceu há tempo: pergunta uma última vez (a aba pode ter dormido com a faixa "Seu Pix está esperando" na tela) e para
  if (!primeira && Date.now() > v.ate) { if (v.outroPreco || v.ultima) { pararVoltaPix(); return; } v.ultima = true; }
  v.conferindo = true;
  let mod: ModStripe | null = null;
  try { mod = await carregarStripeCheckout(); } catch { mod = null; }
  const r = mod ? await mod.consultarPedido({ ref: v.ped.ref, pi: v.ped.pi }, PRODUCAO) : null;
  v.conferindo = false;
  if (voltaPix !== v || jaTem || estado.fase !== "oferta") return; // parou enquanto perguntava (abriu a camada, pagou nela…)
  const e = estadoDoPixGuardado(r);
  if (v.outroPreco) {
    // 14/12: o Pix guardado é do outro preço. Pago → a mesma volta de sempre ("Você já tem o CORE" + "Pronto!"). Qualquer outra coisa: a página
    // segue na oferta DESTA visita, sem faixa, sem semear o pedido na aba; o guardado fica (a visita do preço dele ainda o reconhece).
    // 22/12 (revisor): ainda esperando → a página continua perguntando EM SILÊNCIO (a cada 5 s e na volta pra aba), senão quem gerou o Pix de
    // 19,90 às 23h50 e pagou depois da virada via a página vender de novo. Só para se vencer (ou aos 35 min); falha de rede e "processando" não param,
    // nem na 1ª pergunta.
    if (primeira) evento("landing_stripe_volta", { estado: e, pi: v.ped.pi, min_desde_pix: Math.max(0, Math.round((Date.now() - v.ped.em) / 60e3)), mesma_aba: false, tem_email: !!v.ped.email, outro_preco: true });
    else if (e === "pago" || e === "vencido") evento("landing_stripe_volta", { estado: e, pi: v.ped.pi, depois_de_esperar: true, outro_preco: true });
    if (e === "vencido") { pararVoltaPix(); return; }
    if (e !== "pago") {
      if (primeira) {
        v.timer = window.setInterval(() => { void conferirVoltaPix(false); }, 5000);
        document.addEventListener("visibilitychange", aoVoltarAbaPix);
      }
      return;
    }
  } else if (primeira) {
    let mesmaAba = false; try { mesmaAba = sessionStorage.getItem(`${pedidoOrg.prefixo}-stripe-ref`) === v.ped.ref; } catch { /* sem storage */ }
    evento("landing_stripe_volta", { estado: e, pi: v.ped.pi, min_desde_pix: Math.max(0, Math.round((Date.now() - v.ped.em) / 60e3)), mesma_aba: mesmaAba, tem_email: !!v.ped.email });
  } else if (e === "pago" || e === "vencido") evento("landing_stripe_volta", { estado: e, pi: v.ped.pi, depois_de_esperar: true });
  if (e === "pago") {
    pararVoltaPix();
    esquecerPixStripe();
    marcarCompra({ oferta: "stripe", email: v.ped.email });
    mostrarJaTem("pix_volta", v.ped.email); // landing_ja_tem {via: "pix_volta"}; o cartão vira "Você já tem o CORE" e a barra para de vender
    if (mod?.estaAberto()) document.getElementById("oc-x")?.click(); // 29/12: a camada aberta mostrava OUTRO Pix; fecha, pra ninguém pagar duas vezes
    void import("./pos-compra-app").then((pc) => pc.abrirPosCompraTelaCheia({ email: v.ped.email, pi: v.ped.pi, evento }, "pix_volta"), () => evento("landing_erro", { onde: "chunk_pos_compra" }));
  } else if (e === "vencido") {
    pararVoltaPix();
    esquecerPixStripe();
    if (pedidoOrg.pagina !== PAGINA_ORG) { mod?.esquecerPedidoNaAba(pedidoOrg.prefixo, v.ped.ref); pedidoDaPagina(); } // o Pix da oferta venceu: o próximo pedido nasce novo, no preço da página
    document.getElementById("pc-faixa-pix")?.remove();
  } else if (e === "esperando" && primeira && mod) {
    mod.semearPedidoNaAba(pedidoOrg.prefixo, v.ped); // o "Pagar" do cartão também cai neste Pix
    const ped = v.ped;
    void import("./pos-compra-app").then((pc) => {
      if (voltaPix !== v || jaTem || estado.fase !== "oferta") return;
      pc.faixaPixEsperando({ preco: reais(pedidoOrg.centavos / 100), aoTocar: () => {
        evento("landing_cta", { onde: "ver_meu_pix" });
        const noCampo = (document.getElementById("lp-email-antes") as HTMLInputElement | null)?.value.trim().toLowerCase() ?? "";
        abrirStripeOrganizar(ped.email && EMAIL_OK.test(noCampo) ? noCampo : ped.email);
      } });
    }, () => evento("landing_erro", { onde: "chunk_pos_compra" }));
    v.timer = window.setInterval(() => { void conferirVoltaPix(false); }, 5000);
    document.addEventListener("visibilitychange", aoVoltarAbaPix);
  }
  // processando / erro: nada aparece agora; o guardado fica (a próxima visita pergunta de novo) e um "Pagar" nesta visita abre a camada NELE (a
  // camada pergunta ao servidor e mostra o certo: o mesmo QR, o pago ou o formulário no mesmo pedido) — nunca um pedido novo às cegas
}
if (ORG_STRIPE && estado.fase === "oferta" && !jaTem && !jaTemDoLink && !u27Retomada && !(BUSCA.get("payment_intent") && BUSCA.get("redirect_status"))) {
  const ped = lerPixStripe();
  let compraNaAba = false; try { compraNaAba = !!sessionStorage.getItem("oferta-pos-compra"); } catch { /* sem storage */ }
  if (ped && !compraNaAba) {
    const campo = document.getElementById("lp-email-antes") as HTMLInputElement | null;
    if (campo && !campo.value && ped.email) campo.value = ped.email;
    if (pixDaOferta(ped)) pedidoDoPixDaOferta(ped.ref);
    voltaPix = { ped, ate: ped.em + 35 * 60e3, timer: null, conferindo: false, ...((ped.pagina ?? "organizar") !== pedidoOrg.pagina ? { outroPreco: true } : {}) };
    void conferirVoltaPix(true);
  }
}
/* 06/11: quem já comprou neste aparelho vê o "Você já tem o CORE" da página de hoje (o braço nos eventos continua o sorteado). Chave off e braço atual: igual ao ar */
if ((LPO_NOVA || LPO_ATIVO) && jaTem) { sairDaOfertaNova(); levarAoJaTem(); }
if (u27Retomada) {
  evento("landing_u2027_retomado", { etapa: u27Retomada.etapa, order_id: u27Retomada.compra });
  try { history.scrollRestoration = "manual"; } catch { /* noop */ }
  render();
  window.setTimeout(() => rolarAte(card, "start", false), 60);
}

/* 29/10: chegou pelo e-mail de lembrete do Pix (?r=t12|t20h): o Pix ainda vivo reabre (mesmo nesta aba nova) */
{
  const volta = voltaDoLembrete(BUSCA);
  if (volta) {
    let restaurado = "nao";
    if (estado.pix && volta.pedido && estado.pix.orderId === volta.pedido && estado.fase === "qr") restaurado = "aba";
    else if (volta.pix && estado.fase === "oferta" && !jaTem) {
      restaurado = "link";
      estado = { ...estado, fase: "qr", pix: volta.pix, salvoEm: Date.now() };
      estadoHeap = estado;
      try { localStorage.setItem(CHAVE_ESTADO, JSON.stringify(estado)); } catch { /* fica no heap */ }
    }
    evento("landing_lembrete_volta", { toque: volta.toque, order_id: volta.pedido, restaurado });
    if (restaurado === "nao" && estado.fase === "oferta") window.setTimeout(() => rolarAte($("oferta")), 300);
  }
}

/* 31/10: chegou pelo bloco do 2027 no e-mail de compra confirmada (?r=u2027): o MESMO Pix reabre no cartão */
if (VOLTA_U2027) {
  u27Volta = true;
  if (estado.fase === "oferta" || estado.fase === "erro") {
    try { history.scrollRestoration = "manual"; } catch { /* noop */ }
    render();
    window.setTimeout(() => rolarAte(card, "start", false), 60);
  }
} else if (U2027 && (estado.fase === "pago" || estado.fase === "conta")) void carregarPos().catch(() => null);

/* voltou com Pix aberto (o banco recarregou a aba) / já pago: a tela certa */
if (estado.fase === "qr") {
  copiado = null; conferirEmLoop(); if (estado.pix) marcarQrNaTela(estado.pix.orderId);
  // 02/11 r2 (medição, nos 2 braços): o QR veio do cookie (storage zerado) — quantas vezes acontece e se a sessão sobreviveu (sem ela: doEmail)
  if (pixDoCookie && estado.pix) evento("landing_pix_restaurado", { order_id: estado.pix.orderId, sem_sessao: pixDoCookie.semSessao, com_email: pixDoCookie.comEmail });
}
/* 31/10 (crítica r1 técnico BAIXA 5, só com o 2027 ligado): recarregou no meio da conta sendo finalizada, com o e-mail já
 * dado — a oferta antecipada volta e a conta termina sozinha (antes: o cartão pedia o e-mail de novo, campo vazio) */
if (U2027 && estado.fase === "pago" && estado.pago && estado.emailPix && !VOLTA_U2027) {
  u27Antes = true; u27AntesDaRecarga = true;
  void prontoComEmail(estado.emailPix, "recarga");
}
if (estado.fase !== "oferta") {
  // r1 (pix M2, v2): no Chromium a restauração de rolagem da recarga vencia o rolarAte e deixava o QR fora da tela
  if (V2) { try { history.scrollRestoration = "manual"; } catch { /* noop */ } }
  render();
  if (estado.fase === "pago" || estado.fase === "conta") window.setTimeout(() => rolarAte(card, "start", !V2), 50);
  if (V2) window.addEventListener("load", () => rolarAte(card, "start", false), { once: true });
}
if (V2 && avisoOferta && estado.fase === "oferta" && !jaTem) { render(); conferirVencidoEmLoop(); } // o Pix venceu há pouco: o aviso fica, e a conferência segue

/* 08/11: a aba recarregou com a camada do checkout novo aberta (o Instagram recarrega; a volta do banco no meio do "Gerando…"). A camada NÃO
 * reabre e a marca sai do histórico. Com ela aberta o body estava fixo (o navegador guardou y 0) e a entrada estava em "manual": sem isto a
 * página voltava no topo, longe do cartão, e ficava presa no "manual" pro resto da sessão. Agora: na oferta, a página vai até o cartão (ela
 * estava pagando: o botão está ali); com Pix vivo/pago/conta/"já tem", até o cartão também. O e-mail digitado volta pro campo (a próxima
 * abertura já vem preenchida). O "auto" volta 400 ms depois do load — menos quando a própria página quer o "manual" (cartão no arranque do v2,
 * a retomada do 2027). */
{
  const h = estadoHist() as (EstadoHist & { ckoOrg?: number; ckoY?: number; ckoEmail?: string }) | null;
  if (h?.ckoOrg) {
    try { const resto: Record<string, unknown> = { ...h }; delete resto.ckoOrg; delete resto.ckoY; delete resto.ckoEmail; history.replaceState(resto, ""); } catch { /* noop */ }
    if (typeof h.ckoEmail === "string" && h.ckoEmail && campoAntes && !campoAntes.value) campoAntes.value = h.ckoEmail.slice(0, 254);
    const naOferta = (estado.fase === "oferta" || estado.fase === "erro") && !jaTem;
    const alvo = naOferta ? $("oferta") : card;
    const yVolta = typeof h.ckoY === "number" && h.ckoY > 0 ? h.ckoY : 0;
    const paginaQuerManual = cartaoNoArranque || !!u27Retomada || VOLTA_U2027 || (V2 && estado.fase !== "oferta");
    try { history.scrollRestoration = "manual"; } catch { /* noop */ } // nesta carga a posição é nossa (a do navegador seria y 0)
    const levar = () => { if (ckoAberto() || cheiaAberta) return; if (alvo) rolarAte(alvo, "start", false); else window.scrollTo(0, yVolta); };
    depoisDoLoad(() => {
      levar();
      requestAnimationFrame(levar);
      if (!paginaQuerManual) timerAutoCko = window.setTimeout(() => { timerAutoCko = null; if (!ckoAberto()) { try { history.scrollRestoration = "auto"; } catch { /* noop */ } } }, 400);
    });
  }
}

/* v2 (30/10 noite): a aba recarregou com a demo em tela cheia aberta (o Instagram recarrega) → reabre no mesmo módulo, com a página
 * parada no mesmo y por baixo. Com Pix vivo, pago, aviso de vencido ou "já tem" o cartão manda (y 0): a marca sai do histórico. */
{
  const h = V2 ? estadoHist() : null;
  if (h?.[MARCA_CHEIA]) {
    if (estado.fase === "oferta" && !jaTem && !avisoOferta && ehModuloLanding(h.m)) abrirCheia(h.m, "recarga", typeof h.y === "number" ? h.y : 0);
    else { try { const resto: EstadoHist = { ...h }; delete resto[MARCA_CHEIA]; history.replaceState(resto, ""); } catch { /* noop */ } }
  }
}

/* ───────────────────────── medição invisível (29/10) ───────────────────────── */
/* qual dúvida abre: 1x por pergunta por visita */
const duvidasAbertas = new Set<string>();
document.querySelectorAll<HTMLDetailsElement>("details").forEach((d) => d.addEventListener("toggle", () => {
  if (!d.open) return;
  const pergunta = (d.querySelector("summary")?.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (!pergunta || duvidasAbertas.has(pergunta)) return;
  duvidasAbertas.add(pergunta);
  evento("landing_duvida_aberta", { pergunta });
}));

/* a volta pra aba (foi ao banco, ao Instagram…): ≥5 s fora */
let saiuEm: number | null = document.visibilityState === "hidden" ? Date.now() : null;
const faseAgora = () => (jaTem && estado.fase === "oferta" ? "ja_tem" : estado.fase);
/** 02/11 (b): a pessoa voltou do banco com este pedido ainda sem pagar → o cartão mostra "De volta? Se ficou alguma dúvida:" */
const voltaNoB = (via: "aba" | "recarga") => {
  if (!PIXB || estado.fase !== "qr" || !estado.pix || conferindoDesde !== null) return;
  if (voltaVista === estado.pix.orderId) return; // já está na tela (2ª volta): nada a repetir
  voltaVista = estado.pix.orderId; voltaVia = via;
  evento("landing_pix_volta_vista", { order_id: estado.pix.orderId, via });
  render();
};
const voltou = () => {
  if (saiuEm === null) return;
  const fora = Date.now() - saiuEm;
  saiuEm = null;
  if (fora < 5000) return;
  if (estado.fase === "qr" && estado.pix) idasBanco += 1; // r2 (técnico M2): "foi ao banco" = volta de ≥ 5 s, nunca o landing_pix_saiu cru
  evento("landing_voltou", { fase: faseAgora(), ausente_s: Math.round(fora / 1000), com_pix: estado.fase === "qr", order_id: estado.fase === "qr" ? estado.pix?.orderId ?? null : null, via: "aba" });
  voltaNoB("aba");
};
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") { saiuEm = Date.now(); registrarSaida("aba"); }
  else { voltou(); saiuRegistrado = false; qrDesde = Date.now(); if (estado.fase === "qr") esquecerSaida(); }
});
window.addEventListener("pagehide", () => {
  saiuEm = Date.now();
  const estaSaidaJaContou = saiuRegistrado; // o hidden desta MESMA saída já somou +1 em `saidas` — a saída final não é ida ao banco (r2, técnico M2)
  registrarSaida("pagehide");
  // 02/11 (medição, nos 2 braços): saiu de vez com o QR na tela e sem pagar — o evento() manda com keepalive. Lido cru conta a recarga
  // (a página nova manda landing_pix_abandono_cancelado) e, no iPhone, o Instagram nem sempre dispara o pagehide: na análise o abandono
  // é "último evento do pedido sem pago"; este evento só complementa com s_total / saidas / idas_banco.
  if (estado.fase === "qr" && estado.pix) evento("landing_pix_abandono", { s_total: Math.round((Date.now() - qrDesde0) / 1000), saidas: Math.max(0, saidas - (estaSaidaJaContou ? 1 : 0)), idas_banco: idasBanco, order_id: estado.pix.orderId });
});
window.addEventListener("pageshow", (e) => { if ((e as PageTransitionEvent).persisted) { voltou(); saiuRegistrado = false; qrDesde = Date.now(); } });
/* 02/11 (medição, nos 2 braços): a volta por RECARGA — o Instagram recarrega a aba na volta do banco e o visibilitychange não vê;
 * antes essa pessoa caía em "nunca voltou". A marca gravada na saída (sessionStorage + localStorage) diz que era o mesmo pedido. */
{
  const m = estado.fase === "qr" && estado.pix ? lerSaida() : null;
  if (m && estado.pix && m.order === estado.pix.orderId) {
    esquecerSaida();
    saidas = Math.max(saidas, Number(m.saidas) || 0);
    idasBanco = Math.max(idasBanco, Number(m.idas) || 0);
    if (typeof m.desde === "number" && m.desde > 0 && m.desde < qrDesde0) qrDesde0 = m.desde; // o s_total do abandono continua de onde parou
    // r2 (persona M2): o código já tinha sido copiado antes da recarga — só o b lê (o atual segue a tela de hoje: "Copiar código Pix" na recarga)
    const copiouAntes = PIXB && m.cop === true && copiado === null;
    if (copiouAntes) copiado = true;
    const fora = Date.now() - m.em;
    // r1 (técnico/visual): a página velha mandou landing_pix_abandono no pagehide da recarga — este evento o desmente (a análise também
    // pode ler "abandono = último evento do pedido, sem landing_voltou/landing_pix_pago/subscription depois")
    evento("landing_pix_abandono_cancelado", { order_id: estado.pix.orderId, ausente_s: Math.round(fora / 1000) });
    if (fora >= 5000) {
      idasBanco += 1;
      evento("landing_voltou", { fase: "qr", ausente_s: Math.round(fora / 1000), com_pix: true, order_id: estado.pix.orderId, via: "recarga" });
      voltaNoB("recarga");
    } else if (copiouAntes) render();
  }
}
if (SIMULADO && w.__landingSimular) {
  w.__landingSimular.voltou = () => { saiuEm = Date.now() - 8000; voltou(); };
  w.__landingSimular.vencer = () => { if (estado.pix && estado.fase === "qr") salvar({ pix: { ...estado.pix, expiresAt: new Date(Date.now() + 1500).toISOString() } }); };
}
