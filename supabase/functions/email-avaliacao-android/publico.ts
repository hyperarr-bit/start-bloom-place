/** Quem recebe o e-mail (regra pura, testada em src/test/email-avaliacao-android.test.ts). Critério só de USO, nunca de humor:
 *  pedir nota só pra quem gostou é proibido pelo Google. */
export function quemRecebe(o: {
  /** pessoa → em quantos dias diferentes usou o app no Android */
  dias: Map<string, number>;
  minimoDeDias: number;
  /** já viu a caixinha de nota dentro do app: não precisa do e-mail */
  jaPedidos: Set<string>;
  /** já recebeu este e-mail ou o do iPhone */
  jaReceberam: Set<string>;
  /** devolvemos o dinheiro e a pessoa não tem outro acesso */
  semAcesso: Set<string>;
}): string[] {
  return [...o.dias]
    .filter(([u, n]) => n >= o.minimoDeDias && !o.jaPedidos.has(u) && !o.jaReceberam.has(u) && !o.semAcesso.has(u))
    .map(([u]) => u);
}

export const LINK = "https://play.google.com/store/apps/details?id=br.com.coreaplicativo.app";
export const ASSUNTO = "Posso te pedir um favorzinho? 💛";

export function htmlDoPedido(): string {
  return [
    `<div style="font-family:Inter,Arial,sans-serif;font-size:15px;line-height:1.6;color:#1f1f23;max-width:480px">`,
    `<p>Oi, tudo bem?</p>`,
    `<p>Que bom ver você usando o CORE! Isso deixa a gente feliz de verdade 🥹</p>`,
    `<p>Somos um time pequeno, e cada avaliação na Play Store ajuda o CORE a chegar em mais gente que também quer colocar a vida em ordem.</p>`,
    `<p>Se puder tirar 30 segundinhos pra contar o que está achando, já ajuda demais:</p>`,
    `<p style="margin:24px 0 10px"><a href="${LINK}" style="display:inline-block;background:#1f1f23;color:#fff;text-decoration:none;font-weight:700;padding:13px 22px;border-radius:12px">⭐ Deixar minha avaliação</a></p>`,
    `<p style="color:#6b6b73;font-size:13px;margin:0 0 20px">O botão abre o CORE na Play Store. Aí é só tocar nas estrelas em “Avaliar este app”.</p>`,
    `<p>E se alguma coisa não estiver legal, é só responder este e-mail. A gente lê tudo e conserta.</p>`,
    `<p>Um abraço,<br/>Equipe CORE</p>`,
    `<p style="color:#6b6b73;font-size:13px">Já avaliou? Obrigado de coração, pode ignorar este e-mail 💛</p>`,
    `</div>`,
  ].join("");
}

export const textoDoPedido = (): string =>
  `Oi, tudo bem?\n\nQue bom ver você usando o CORE! Isso deixa a gente feliz de verdade 🥹\n\nSomos um time pequeno, e cada avaliação na Play Store ajuda o CORE a chegar em mais gente que também quer colocar a vida em ordem.\n\nSe puder tirar 30 segundinhos pra contar o que está achando, já ajuda demais:\n${LINK}\n\nO link abre o CORE na Play Store. Aí é só tocar nas estrelas em "Avaliar este app".\n\nE se alguma coisa não estiver legal, é só responder este e-mail. A gente lê tudo e conserta.\n\nUm abraço,\nEquipe CORE\n\nJá avaliou? Obrigado de coração, pode ignorar este e-mail 💛`;
