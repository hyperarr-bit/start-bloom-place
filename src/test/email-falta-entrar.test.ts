import { describe, expect, it } from "vitest";
import { ASSUNTO, emailImpossivel, htmlFaltaEntrar, quemFaltaEntrar, textoFaltaEntrar } from "../../supabase/functions/email-falta-entrar/publico";
import { finalQueNaoExiste } from "@/lib/email-sugestao";

const H = 36e5, agora = Date.parse("2026-12-27T12:00:00Z");
const ha = (horas: number) => agora - horas * H;

describe("e-mail pra quem pagou e nunca entrou", () => {
  it("só quem comprou entre 1 e 14 dias atrás, nunca entrou e ainda não recebeu; a compra mais nova primeiro", () => {
    const compras = new Map([["agora-ha-pouco", ha(3)], ["antiga", ha(24 * 15)], ["semana", ha(24 * 7)], ["ontem", ha(25)], ["entrou", ha(48)], ["ja-recebeu", ha(48)]]);
    expect(quemFaltaEntrar({ compras, agora, entraram: new Set(["entrou"]), jaReceberam: new Set(["ja-recebeu"]) })).toEqual(["ontem", "semana"]);
    expect(quemFaltaEntrar({ compras: new Map(), agora, entraram: new Set(), jaReceberam: new Set() })).toEqual([]);
  });
  it("não manda pra final de e-mail que não existe: a mesma regra do site", () => {
    for (const e of ["a@gmail.com", "a@gmail.comm", "a@gmail.con", "a@yahoo.com.br", "a@yahoo.com.brv", "a@empresa.company", "a@x.co", "a@hotmail.coml", "a@uol.com.br", "a@gmail.combr"])
      expect([e, emailImpossivel(e)]).toEqual([e, finalQueNaoExiste(e) !== null]);
    expect(emailImpossivel("sem-dominio")).toBe(true);
  });
  it("diz que já está pago, ensina a entrar com o e-mail da compra e não vende nada", () => {
    const html = htmlFaltaEntrar(`ana"<b>@gmail.com`), texto = textoFaltaEntrar("ana@gmail.com");
    expect(ASSUNTO).toBe("Seu CORE já está pago. Falta só entrar no app");
    expect(html).toContain("ana&quot;&lt;b&gt;@gmail.com");
    expect(html).not.toContain(`ana"<b>`);
    for (const t of [html, texto]) {
      expect(t).toMatch(/Já tenho conta\? Entrar/);
      expect(t).toMatch(/código de 8 números/);
      expect(t).toMatch(/Não use ["“]Continuar com a Apple["”] nem ["“]Continuar com Google["”]/); // abrem outra conta, sem a compra
      expect(t).toContain("Toque uma vez e espere a tela trocar"); // o 2º toque cai no botão da Apple/Google, que ainda não aparece
      expect(t).toMatch(/não (compre|pague) de novo/i);
      expect(t).toContain("responder este e-mail");
      expect(t).not.toMatch(/R\$|desconto|avalia|estrela|reembols/i);
    }
  });
});
