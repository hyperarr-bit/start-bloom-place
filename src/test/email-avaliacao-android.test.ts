import { describe, expect, it } from "vitest";
import { ASSUNTO, htmlDoPedido, LINK, quemRecebe, textoDoPedido } from "../../supabase/functions/email-avaliacao-android/publico";

const vazio = () => ({ jaPedidos: new Set<string>(), jaReceberam: new Set<string>(), semAcesso: new Set<string>() });

describe("e-mail pedindo avaliação no Google Play", () => {
  it("só recebe quem usou em 2+ dias, nunca viu o pedido no app, não recebeu e-mail e continua com acesso", () => {
    const dias = new Map([["um-dia", 1], ["ok", 2], ["ok-muito", 20], ["pedido-no-app", 9], ["ja-recebeu", 5], ["reembolsado", 4]]);
    expect(quemRecebe({ dias, minimoDeDias: 2, jaPedidos: new Set(["pedido-no-app"]), jaReceberam: new Set(["ja-recebeu"]), semAcesso: new Set(["reembolsado"]) }))
      .toEqual(["ok", "ok-muito"]);
    expect(quemRecebe({ dias: new Map(), minimoDeDias: 2, ...vazio() })).toEqual([]);
  });
  it("regra do Google: sem brinde, sem pedir 5 estrelas, sem 'se gostou'; leva pra ficha oficial do app", () => {
    for (const t of [htmlDoPedido(), textoDoPedido(), ASSUNTO]) {
      expect(t).not.toMatch(/5 estrelas|cinco estrelas|se (você )?(gostou|curtiu|está gostando)|desconto|brinde|ganh|cupom|sorteio|App Store|iPhone/i);
      expect(t).not.toContain("—");
    }
    expect(LINK).toBe("https://play.google.com/store/apps/details?id=br.com.coreaplicativo.app");
    expect(htmlDoPedido()).toContain(`href="${LINK}"`);
    expect(textoDoPedido()).toContain(LINK);
    // quem tem problema fala com a gente; quem já avaliou pode ignorar
    for (const t of [htmlDoPedido(), textoDoPedido()]) { expect(t).toContain("é só responder este e-mail"); expect(t).toContain("Já avaliou?"); }
  });
});
