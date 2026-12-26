/**
 * SUGESTÃO DE E-MAIL DIGITADO ERRADO (saiu de src/landing/regras.ts no v1029, sem mudar nada da regra): a landing,
 * a folha de pagamento web e, agora, as telas do app que pedem e-mail (Entrar, /auth, cadastro do funil) mostram
 * "Você quis dizer fulana@gmail.com?" tocável embaixo do campo. Nunca bloqueia.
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
  "yaho.com.br": "yahoo.com.br", "yahoo.com.b": "yahoo.com.br", "yahooo.com.br": "yahoo.com.br",
};

/** "fulana@gmial.com" → "fulana@gmail.com" (null = nada a sugerir). */
export function sugestaoDeEmail(bruto: string): string | null {
  const e = bruto.trim().toLowerCase();
  const i = e.lastIndexOf("@");
  if (i < 1) return null;
  const certo = DOMINIO_ERRADO[e.slice(i + 1)];
  return certo ? `${e.slice(0, i)}@${certo}` : null;
}
