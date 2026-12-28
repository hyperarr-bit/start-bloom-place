import { describe, expect, it } from "vitest";
import { filme, roteiro, textos } from "@/components/compartilhar/prateleira/motor/index.js";
import type { DadosDaPrateleira, MesDaPrateleira } from "@/components/compartilhar/prateleira/tipos";

const mes = (o: Partial<MesDaPrateleira>) => ({ ano: 2026, mesIdx: 11, mes: "dezembro", diasNoMes: 31, poucoUso: true, dias: [14, 19], diasComRegistro: 2, registros: 2, porSemana: [], financas: null, treino: null, rotina: null, agua: null, leitura: null, foco: null, dieta: null, limites: null, limitesNomes: null, sono: null, ritual: null, mesAnterior: null, ...o }) as MesDaPrateleira;
const dados = (o: Partial<MesDaPrateleira>, ano: DadosDaPrateleira["ano"] = null): DadosDaPrateleira => ({ nome: "Ana", mes: mes(o), ano });
const ids = (d: DadosDaPrateleira) => roteiro(d, {}).map((t) => t.id);
const comAno = (o: Partial<MesDaPrateleira>) => { const d = dados(o); return dados(o, { ano: 2026, diasComRegistro: 9, meses: [{ mesIdx: 10, mes: "novembro", diasComRegistro: 7, dados: mes({ mesIdx: 10, mes: "novembro" }) }, { mesIdx: 11, mes: "dezembro", diasComRegistro: 2, dados: d.mes }] }); };

describe("quem usou pouco também tem meio de retrospectiva", () => {
  it("primeiro mês: o começo e a área mais forte", () => {
    const d = dados({ treino: { diasDeTreino: 1, dias: [14] } });
    expect(ids(d)).toEqual(["abertura", "broto", "treino", "resumo", "meu2027"]);
    expect(filme(d)).toEqual(["abertura", "broto", "treino", "resumo"]);
    expect(textos(d, "broto", {}).linha).toBe("primeira anotação de dezembro: dia 14");
    expect(textos(d, "treino", {}).linha).toBe("1 dia de treino em dezembro");
  });
  it("só gastos soltos, sem campeã: a primeira categoria da lista, com o número dela", () => {
    const d = dados({ categorias: [{ categoria: "delivery", vezes: 2 }, { categoria: "mercado", vezes: 1 }] });
    expect(ids(d)).toEqual(["abertura", "broto", "campea", "resumo", "meu2027"]);
    expect(textos(d, "campea", {}).linha).toBe("2 pedidos de delivery em dezembro");
  });
  it("quem já vinha de antes não 'começou': as duas áreas mais fortes", () => {
    const o = { contas: { pagas: 1, total: 3 }, skincare: { dias: [3] } };
    expect(ids(comAno(o))).toEqual(["abertura", "contas", "skincare", "resumo", "ano", "meu2027"]);
    expect(ids(dados({ ...o, mesAnterior: { financas: [2], diasNoMes: 30 } }))).not.toContain("broto");
  });
  it("nada que vire figura: só o começo; e com um dia de água ninguém 'virou peixe'", () => {
    expect(ids(dados({}))).toEqual(["abertura", "broto", "resumo", "meu2027"]);
    expect(textos(dados({ agua: { metaDeCopos: 8, diasNaMeta: 1, fracaoPorDia: [1] } }), "agua", {}).frase).toBe("Já bebi água, tá?");
  });
  it("dá tempo de ler cada tela do meio", () => {
    const d = dados({ treino: { diasDeTreino: 1, dias: [14] } });
    for (const t of roteiro(d, {}).slice(1, 3)) expect(t.duracaoMs).toBeGreaterThanOrEqual(4200);
  });
  it("fora de dezembro não diz que a pessoa começou agora: só as áreas dela", () => {
    expect(ids(dados({ mesIdx: 10, mes: "novembro", diasNoMes: 30, treino: { diasDeTreino: 1, dias: [14] } }))).toEqual(["abertura", "treino", "resumo"]);
  });
  it("quem usou bem não muda: os mínimos de antes continuam", () => {
    expect(ids(dados({ poucoUso: false, treino: { diasDeTreino: 1, dias: [14] }, categorias: [{ categoria: "delivery", vezes: 2 }] }))).toEqual(["abertura", "resumo", "meu2027"]);
  });
});
