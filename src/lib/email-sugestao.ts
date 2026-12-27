/**
 * SUGESTÃO DE E-MAIL DIGITADO ERRADO (saiu de src/landing/regras.ts no v1029, sem mudar nada da regra): a landing,
 * a folha de pagamento web e, agora, as telas do app que pedem e-mail (Entrar, /auth, cadastro do funil) mostram
 * "Você quis dizer fulana@gmail.com?" tocável embaixo do campo. Nunca bloqueia.
 *
 * 26/12: `finalQueNaoExiste` é a exceção, e só nas telas de compra: ".comg", ".con", ".com.brv" não recebem e-mail nenhum. A página aceitava, a
 * compra ia pra uma conta que ninguém abre e o app, no e-mail certo, mostrava o preço de quem ainda não comprou.
 */

/** Os erros de domínio que mais aparecem (sugestão tocável embaixo do campo; nunca bloqueia). */
const DOMINIO_ERRADO: Record<string, string> = {
  "gmial.com": "gmail.com", "gmal.com": "gmail.com", "gmai.com": "gmail.com", "gamil.com": "gmail.com", "gnail.com": "gmail.com",
  "gmail.co": "gmail.com", "gmail.con": "gmail.com", "gmail.cm": "gmail.com", "gmail.om": "gmail.com", "gmaill.com": "gmail.com",
  "gmail.com.br": "gmail.com", "gimail.com": "gmail.com", "gmeil.com": "gmail.com",
  "hotmal.com": "hotmail.com", "hotmial.com": "hotmail.com", "hotmai.com": "hotmail.com", "hotmail.co": "hotmail.com",
  "hotmail.con": "hotmail.com", "hotmil.com": "hotmail.com", "hormail.com": "hotmail.com", "hotamil.com": "hotmail.com",
  "outlok.com": "outlook.com", "outloo.com": "outlook.com", "outlook.con": "outlook.com", "outllok.com": "outlook.com",
  "iclod.com": "icloud.com", "icloud.con": "icloud.com", "icoud.com": "icloud.com", "icluod.com": "icloud.com",
  "yaho.com.br": "yahoo.com.br", "yahoo.com.b": "yahoo.com.br", "yahooo.com.br": "yahoo.com.br", "ail.com": "gmail.com",
};

/** Lista fechada de propósito: só o erro de digitação de ".com" e ".br". Final de verdade nunca cai aqui (.co, .cm, .om, .cam, .bom existem). */
const COM_TROCADO = new Set(["con", "cim", "vom", "xom", "cpm", "cmo", "ocm", "coom", "ccom"]);
/** ".comg" → "comg" · ".com.brv" → "brv" · final possível → null */
export function finalQueNaoExiste(email: string): string | null {
  const dom = email.trim().toLowerCase().split("@").pop() ?? "", fim = dom.includes(".") ? dom.slice(dom.lastIndexOf(".") + 1) : "";
  return /^com[a-z0-9]{1,2}$/.test(fim) || /^br[a-z0-9]{1,2}$/.test(fim) || COM_TROCADO.has(fim) ? fim : null;
}
const comFinalCerto = (dom: string, fim: string) => dom.slice(0, -fim.length) + (fim === "combr" ? "com.br" : fim.startsWith("br") ? "br" : "com");

/** uma letra a mais, a menos, trocada, ou duas vizinhas invertidas */
function aUmaLetra(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}
const PROVEDORES: ReadonlyArray<[string, readonly string[]]> = [["gmail", ["com"]], ["hotmail", ["com"]], ["outlook", ["com"]], ["icloud", ["com"]], ["yahoo", ["com", "com.br"]]];
/** vizinhos de uma letra que existem de verdade */
const EXISTEM = new Set(["mail", "email", "ymail", "cloud", ...PROVEDORES.map(([n]) => n)]);

function dominioCerto(dom: string): string | null {
  if (DOMINIO_ERRADO[dom]) return DOMINIO_ERRADO[dom];
  const fim = finalQueNaoExiste(`x@${dom}`);
  if (fim) { const d = comFinalCerto(dom, fim); return dominioCerto(d) ?? d; }
  const ponto = dom.indexOf("."), nome = dom.slice(0, ponto), resto = dom.slice(ponto + 1);
  if (ponto < 1 || EXISTEM.has(nome)) return null;
  const p = PROVEDORES.find(([n, finais]) => finais.includes(resto) && aUmaLetra(nome, n));
  return p ? `${p[0]}.${resto}` : null;
}

/** "fulana@gmial.com" → "fulana@gmail.com" (null = nada a sugerir). */
export function sugestaoDeEmail(bruto: string): string | null {
  const e = bruto.trim().toLowerCase();
  const i = e.lastIndexOf("@");
  if (i < 1) return null;
  const certo = dominioCerto(e.slice(i + 1));
  return certo ? `${e.slice(0, i)}@${certo}` : null;
}
