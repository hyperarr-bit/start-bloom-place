import { blocoComoEntrarApp } from "../_shared/email-venda.ts";

const HORA = 36e5;
/** 1 dia pra pessoa entrar sozinha; depois de 14 dias o e-mail já soa estranho */
export const ESPERA_H = 24, JANELA_DIAS = 14;

/** Quem recebe (regra pura, testada em src/test/email-falta-entrar.test.ts): pagou no site e nunca abriu o app logado. A compra mais nova primeiro. */
export function quemFaltaEntrar(o: {
  /** pessoa → hora da compra paga e ativa */
  compras: Map<string, number>;
  agora: number;
  /** abriu o app logada ou entrou na conta alguma vez */
  entraram: Set<string>;
  jaReceberam: Set<string>;
}): string[] {
  return [...o.compras]
    .filter(([u, em]) => o.agora - em >= ESPERA_H * HORA && o.agora - em <= JANELA_DIAS * 24 * HORA && !o.entraram.has(u) && !o.jaReceberam.has(u))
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

export const ASSUNTO = "Seu CORE já está pago. Falta só entrar no app";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Os passos são os MESMOS do e-mail da compra (blocoComoEntrarApp): se o app mudar, muda nos dois. */
export function htmlFaltaEntrar(email: string): string {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#f6f3f5;font-family:-apple-system,Segoe UI,Roboto,Inter,sans-serif;color:#16121c;">
<div style="max-width:520px;margin:0 auto;padding:28px 20px;">
  <div style="background:#fff;border-radius:16px;padding:26px 22px;border:1px solid #e9e2e6;">
    <h1 style="font-size:22px;line-height:1.25;margin:0 0 8px;">Você já pagou. Falta só entrar no app.</h1>
    <p style="font-size:15px;line-height:1.5;margin:0 0 22px;color:#5b5560;">Oi! Vi aqui que a sua compra do CORE está ativa, mas você ainda não entrou. O acesso é seu pra sempre e está te esperando.</p>
    ${blocoComoEntrarApp(esc(email))}
    <p style="font-size:15px;line-height:1.5;margin:18px 0 0;color:#16121c;">Travou em alguma parte? <b>É só responder este e-mail</b> que a gente resolve com você.</p>
    <p style="font-size:15px;line-height:1.5;margin:14px 0 0;color:#16121c;">Equipe CORE</p>
  </div>
</div></body></html>`;
}

export const textoFaltaEntrar = (email: string): string =>
  `Oi! Vi aqui que a sua compra do CORE está ativa, mas você ainda não entrou. O acesso é seu pra sempre e está te esperando.\n\n1. Baixe o CORE na App Store ou no Google Play.\n2. Abra o app e toque em "Já tenho conta? Entrar" (no Android pode aparecer "Entrar na minha conta"). Toque uma vez e espere a tela trocar. Não toque em "Começar".\n3. Digite ${email} e toque em "Receber código". Não precisa de senha. Não use "Continuar com a Apple" nem "Continuar com Google": eles podem abrir outra conta, sem a sua compra.\n4. Chega outro e-mail do CORE com um código de 8 números. Digite no app. Não achou? Olhe em Spam ou Promoções.\n\nVocê já pagou: se aparecer uma tela de preço, não pague de novo.\n\nPasso a passo com fotos: https://www.coreaplicativo.com.br/como-entrar\n\nTravou? É só responder este e-mail que a gente resolve com você.\n\nEquipe CORE`;
