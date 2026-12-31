import { URL_APP_STORE_EMAIL, URL_COMO_ENTRAR, URL_PLAY_EMAIL } from "../_shared/email-venda.ts";

const HORA = 36e5;
/** 1 dia pra pessoa entrar sozinha; depois de 14 dias o e-mail já soa estranho */
export const ESPERA_H = 24, JANELA_DIAS = 14;
/** 30/12 (modo "cron"): o automático manda 1 h depois da compra e só olha as últimas 24 h; de madrugada espera as 7h (Brasília). */
export const AUTO_ESPERA_H = 1, AUTO_JANELA_H = 24, AUTO_LIMITE = 20;
export const horaDeMandar = (agora: number): boolean => new Date(agora - 3 * HORA).getUTCHours() >= 7;

/** Quem recebe (regra pura, testada em src/test/email-falta-entrar.test.ts): pagou no site e nunca abriu o app logado. A compra mais nova primeiro. */
export function quemFaltaEntrar(o: {
  /** pessoa → hora da compra paga e ativa */
  compras: Map<string, number>;
  agora: number;
  /** abriu o app logada ou entrou na conta alguma vez */
  entraram: Set<string>;
  jaReceberam: Set<string>;
  /** sem estes dois, vale o envio à mão (1 a 14 dias) */
  esperaH?: number;
  janelaH?: number;
}): string[] {
  const espera = (o.esperaH ?? ESPERA_H) * HORA, janela = (o.janelaH ?? JANELA_DIAS * 24) * HORA;
  return [...o.compras]
    .filter(([u, em]) => o.agora - em >= espera && o.agora - em <= janela && !o.entraram.has(u) && !o.jaReceberam.has(u))
    .sort((a, b) => b[1] - a[1])
    .map(([u]) => u);
}

/** Final que não recebe e-mail nenhum (.comm, .con, .com.brv): mandar só suja a reputação do domínio.
 *  Cópia da regra do site (`finalQueNaoExiste`, src/lib/email-sugestao.ts); o teste confere que as duas dão o mesmo. */
const COM_TROCADO = new Set(["con", "cim", "vom", "xom", "cpm", "cmo", "ocm", "coom", "ccom"]);
export function emailImpossivel(email: string): boolean {
  const dom = email.trim().toLowerCase().split("@").pop() ?? "", fim = dom.includes(".") ? dom.slice(dom.lastIndexOf(".") + 1) : "";
  return !fim || /^com[a-z0-9]{1,2}$/.test(fim) || /^br[a-z0-9]{1,2}$/.test(fim) || COM_TROCADO.has(fim);
}

export const ASSUNTO = "Seu CORE já está pago, mas você ainda não entrou. Veja como";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");


/** 30/12 (dono: "outro mais óbvio, explicando tudo que pode dar de errado"): 3 passos no alto e, embaixo, cada erro que já chegou
 *  no suporte. "Apague e baixe de novo" é de propósito: o funil guarda o passo por 30 dias (retomada.ts), fechar e abrir não volta pra
 *  primeira tela. Os nomes dos botões são os do app no ar; se o app mudar, muda aqui e no e-mail da compra (blocoComoEntrarApp). */
export const casos = (e: string): [string, string][] => [
  ["💳 Apareceu preço no app", "<b>Não pague de novo, você já pagou.</b> O app só não sabe ainda que é você.<br><b>iPhone:</b> role até o fim e toque em <b>“Já é cliente? Entre com seu e-mail”</b> ou <b>“Entrar com outra conta”</b>.<br><b>Android:</b> se no fim da tela tiver <b>“Entrar com outra conta”</b>, toque ali. Se não tiver, apague o app, baixe de novo e, na primeira tela, toque em <b>“Já tenho conta? Entrar”</b>."],
  ["👆 Toquei em “Começar”", "Esse botão é pra quem ainda não comprou, e o app fica voltando pro mesmo lugar. Apague o app, baixe de novo e, na primeira tela, toque em <b>“Já tenho conta? Entrar”</b>. Toque uma vez e espere a tela trocar. Você não perde nada: a compra está no seu e-mail."],
  ["📩 O código não chegou", "Procure por <b>CORE</b> no seu e-mail e olhe também em <b>Spam</b>, <b>Lixo eletrônico</b> e <b>Promoções</b>. O código vale 1 hora. Se passou disso, peça outro e use sempre o último."],
  ["❌ Diz que não achou minha compra", `Confira se você digitou o mesmo e-mail da compra, que é este:<br><b style="color:#d22d80;">${e}</b>`],
  ["🔑 Entrei com Google ou Apple e pediu pra pagar", "Não use “Continuar com a Apple” nem “Continuar com Google”: eles podem abrir <b>outra conta</b>, sem a sua compra. No fim da tela do preço, toque em <b>“Entrar com outra conta”</b>. Depois digite o e-mail da compra e toque em <b>“Receber código”</b>."],
  ["🔒 Está pedindo senha", "Você não precisa de senha. Toque em <b>“Receber código”</b>."],
  ["💻 Quero usar no computador", "Abra <b>www.coreaplicativo.com.br/entrar</b> e entre com o mesmo e-mail."],
];

export function htmlFaltaEntrar(email: string): string {
  const e = esc(email);
  const loja = (url: string, nome: string) => `<td style="padding:10px 8px 0 0;"><a href="${url}" style="display:inline-block;background:#16121c;color:#fff;text-decoration:none;font-size:14px;font-weight:700;padding:11px 16px;border-radius:10px;">${nome}</a></td>`;
  const caso = ([t, c]: [string, string]) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 12px;border:1.5px solid #e9e2e6;border-radius:14px;"><tr><td style="padding:14px 16px;"><div style="font-size:16px;font-weight:800;line-height:1.35;margin:0 0 6px;color:#16121c;">${t}</div><div style="font-size:15px;line-height:1.5;color:#3d3742;">${c}</div></td></tr></table>`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#f6f3f5;font-family:-apple-system,Segoe UI,Roboto,Inter,sans-serif;color:#16121c;">
<div style="max-width:520px;margin:0 auto;padding:28px 20px;">
  <div style="background:#fff;border-radius:16px;padding:26px 22px;border:1px solid #e9e2e6;">
    <h1 style="font-size:23px;line-height:1.25;margin:0 0 8px;">Você já pagou e ainda não entrou. Vamos resolver?</h1>
    <p style="font-size:15px;line-height:1.5;margin:0 0 18px;color:#5b5560;">O seu CORE está pago e é seu pra sempre. São 3 passos:</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff6fa;border:1.5px solid #e7a3c6;border-radius:14px;margin:0 0 22px;"><tr><td style="padding:16px;font-size:16px;line-height:1.6;">
      <b>1.</b> Abra o app e toque em <b>“Já tenho conta? Entrar”</b> (no Android pode ser <b>“Entrar na minha conta”</b>)<br>
      <b>2.</b> Digite <b style="color:#d22d80;">${e}</b> e toque em <b>“Receber código”</b><br>
      <b>3.</b> Chega outro e-mail com um <b>código de 8 números</b>. Digite no app
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>${loja(URL_APP_STORE_EMAIL, "&#63743; App Store")}${loja(URL_PLAY_EMAIL, "&#9654; Google Play")}</tr></table>
    </td></tr></table>
    <div style="font-size:13px;font-weight:800;letter-spacing:.06em;color:#d22d80;text-transform:uppercase;margin:0 0 12px;">Travou? Ache o seu caso</div>
    ${casos(e).map(caso).join("")}
    <div style="margin:4px 0 0;font-size:14px;line-height:1.5;color:#3d3742;">Quer ver com as fotos das telas? <a href="${URL_COMO_ENTRAR}?utm_source=email&amp;utm_medium=falta_entrar" style="color:#d22d80;font-weight:800;">Passo a passo com fotos</a></div>
    <div style="background:#16121c;border-radius:14px;padding:18px 16px;color:#fff;font-size:15px;line-height:1.5;margin-top:18px;"><b style="font-size:16px;">Nada disso resolveu?</b><br>É só responder este e-mail contando o que aparece na tela, ou mandar um print. A gente te ajuda a entrar.</div>
    <p style="font-size:15px;line-height:1.5;margin:18px 0 0;color:#16121c;">Equipe CORE</p>
  </div>
</div></body></html>`;
}

const semHtml = (s: string) => s.replace(/<br>/g, "\n").replace(/<[^>]+>/g, "");
export const textoFaltaEntrar = (email: string): string =>
  `Você já pagou e ainda não entrou. Vamos resolver?\n\nO seu CORE está pago e é seu pra sempre. São 3 passos:\n\n1. Abra o app e toque em “Já tenho conta? Entrar” (no Android pode ser “Entrar na minha conta”).\n2. Digite ${email} e toque em “Receber código”.\n3. Chega outro e-mail com um código de 8 números. Digite no app.\n\nApp Store: ${URL_APP_STORE_EMAIL}\nGoogle Play: ${URL_PLAY_EMAIL}\n\nTRAVOU? ACHE O SEU CASO\n\n${casos(email).map(([t, c]) => `${t}\n${semHtml(c)}`).join("\n\n")}\n\nPasso a passo com fotos: ${URL_COMO_ENTRAR}\n\nNada disso resolveu? É só responder este e-mail contando o que aparece na tela.\n\nEquipe CORE`;
