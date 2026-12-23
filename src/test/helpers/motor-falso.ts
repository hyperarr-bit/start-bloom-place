/**
 * O MOTOR FALSO dos testes da tela cheia: pinta o fundo e escreve o id da tela. Os testes da tela conferem gesto, relógio
 * e botão; com um motor que não muda, trocar o desenho de verdade não mexe neles.
 */
import type { DesejoDaRetro, MotorDaPrateleira, Quadro, TelaDaRetro } from "@/components/compartilhar/prateleira/contrato";
import type { DadosDaPrateleira, EstadoDaPrateleira } from "@/components/compartilhar/prateleira/tipos";

const CREME = "#FFF6E9", TINTA = "#1E1B2E", NOITE = "#1F1B4D";
const FUNDOS: Record<string, string> = { abertura: CREME, financas: "#DCEBFF", contas: "#DDF3E6", habito: "#E6F6EA", treino: "#FFE3DA", agua: "#D9F1FB", leitura: "#FFF0C2", sono: NOITE, ano: "#E7DEF7", resumo: CREME, meu2027: "#FFE9D6" };

const DESEJOS: DesejoDaRetro[] = [
  { id: "dinheiro", rotulo: "guardar dinheiro", rota: "/financas" }, { id: "viajar", rotulo: "viajar", rota: null }, { id: "ler", rotulo: "ler mais", rota: "/biblioteca" },
  { id: "treinar", rotulo: "treinar", rota: "/treino" }, { id: "agua", rotulo: "beber mais água", rota: "/saude" }, { id: "dormir", rotulo: "dormir melhor", rota: "/saude" },
  { id: "casa", rotulo: "minha casa em ordem", rota: "/casa" }, { id: "dividas", rotulo: "sair das dívidas", rota: "/financas" }, { id: "estudar", rotulo: "estudar", rota: "/estudos" },
  { id: "pele", rotulo: "cuidar da pele", rota: "/beleza" }, { id: "familia", rotulo: "mais tempo com a família", rota: null }, { id: "emprego", rotulo: "emprego novo", rota: "/carreira" },
  { id: "pet", rotulo: "ter um pet", rota: "/pet" }, { id: "calma", rotulo: "mais calma", rota: null },
];

function idsDaPessoa(d: DadosDaPrateleira): string[] {
  const m = d.mes, ids: string[] = [];
  if (m.financas) ids.push(m.financas.fechouNoAzul ? "financas" : "notinha");
  if (m.contas && m.contas.pagas >= 2) ids.push("contas");
  if (m.rotina?.habitoCampeao) ids.push("habito");
  if (m.treino) ids.push("treino");
  if (m.agua) ids.push("agua");
  if (m.leitura) ids.push("leitura");
  if (m.sono) ids.push("sono");
  return m.poucoUso ? [] : ids.slice(0, 4);
}
const AREA: Record<string, string> = { financas: "financas", notinha: "financas", contas: "financas", habito: "habitos", treino: "treino", agua: "agua", leitura: "leitura", sono: "sono" };

export const motor: MotorDaPrateleira = {
  contrato: 1,
  versao: 0,
  configurar() { /* sem imagens */ },
  desejos: () => DESEJOS,
  MAX_DESEJOS: 5,
  sortear: ({ fora }) => DESEJOS.map((d) => d.id).filter((id) => !fora.includes(id)).slice(0, 3),
  roteiro(d): TelaDaRetro[] {
    const dezembro = d.mes.mesIdx === 11;
    const ids = ["abertura", ...idsDaPessoa(d), "resumo", ...(d.ano ? ["ano"] : []), ...(dezembro ? ["meu2027"] : [])]; // a ordem do de verdade: o mês, o ano, o que vem
    return ids.map((id) => ({
      id,
      duracaoMs: id === "abertura" ? 1800 : id === "resumo" ? 5500 : 4500,
      fundo: FUNDOS[id] ?? CREME,
      tom: id === "sono" ? "escuro" : "claro",
      area: AREA[id] ?? null,
      postavel: id !== "abertura",
      temValores: !!d.mes.valores && id === "resumo",
    }));
  },
  textos(d, tela, e: EstadoDaPrateleira) {
    const m = d.mes;
    if (tela === "abertura") return { frase: `${d.nome ? `${d.nome}, ` : ""}${m.mes}`, linha: null, opcoes: 1 };
    if (tela === "habito" && m.rotina?.habitoCampeao) return { frase: e.esconderNome ? `${m.rotina.habitoCampeao.vezes} dias do meu hábito` : `${m.rotina.habitoCampeao.vezes} dias de ${m.rotina.habitoCampeao.nome}`, linha: null, opcoes: 1 };
    if (tela === "meu2027") return { frase: "Meu 2027 vai ter", linha: (e.escolhas ?? []).join(", ") || null, opcoes: 1 };
    return { frase: tela, linha: null, opcoes: 1 };
  },
  preparar: () => Promise.resolve(),
  batidas: () => [600],
  assentou: () => 1.6,
  filme: (d) => ["abertura", ...idsDaPessoa(d).slice(0, 3), "resumo"],
  desenhar(ctx, d, q: Quadro) {
    const t = motor.roteiro(d, q.estado).find((x) => x.id === q.tela);
    if (!t) throw new Error(`tela desconhecida: ${q.tela}`);
    const L = q.largura, A = q.altura, p = Math.min(1, q.ms / 600);
    ctx.save();
    ctx.fillStyle = t.fundo;
    ctx.fillRect(0, 0, L, A);
    ctx.fillStyle = ctx.strokeStyle = t.tom === "claro" ? TINTA : CREME;
    ctx.globalAlpha = 0.18;
    ctx.lineWidth = 1;
    ctx.strokeRect(12.5, q.topoSeguro + 0.5, L - 25, A - q.topoSeguro - q.baseSegura - 1);
    ctx.globalAlpha = p;
    ctx.font = `700 ${Math.round(L * 0.08)}px Inter, system-ui, sans-serif`;
    ctx.textBaseline = "top";
    ctx.fillText(q.tela, 28, q.topoSeguro + 14 + (1 - p) * 20);
    ctx.fillRect(L * 0.06, A - q.baseSegura - 10, L * 0.88, 6);
    let mexendo = false;
    (q.estado.escolhas ?? []).forEach((id, i) => {
      if (q.tela !== "meu2027") return;
      const k = Math.max(0, Math.min(1, (q.ms - (q.estado.escolhidoEm?.[id] ?? 0)) / 500));
      if (k < 1) mexendo = true;
      const lado = L * 0.12;
      ctx.fillRect(L * 0.09 + i * L * 0.14, (A - q.baseSegura - 10 - lado) * k, lado, lado);
    });
    ctx.restore();
    return { emRepouso: q.ms >= 600 && !mexendo };
  },
};
