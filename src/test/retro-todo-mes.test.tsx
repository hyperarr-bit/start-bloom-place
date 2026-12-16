/**
 * A RETROSPECTIVA NOVA VALE PRA TODO MÊS (16/12). Ela nasceu presa em outubro/2026 e, em dezembro, a de novembro
 * abriu na ANTIGA. Aqui: a mesma conta de exemplo deslocada mês a mês (out/2026 → dez/2027), com a trava, o nome do
 * mês em cada card/tela, a virada do ano e os meses de 6 semanas (o dia 30 caía em cima dos números de baixo).
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, screen, act, fireEvent } from "@testing-library/react";
import { CardDeCompartilhar } from "@/components/compartilhar/cards";
import { montarRetroTelaCheia } from "@/components/compartilhar/retro-tela-cheia-dados";
import { diaDoMes, diasNoMes, nomeDoMes } from "@/components/compartilhar/textos";
import { semanasDoMes } from "@/components/compartilhar/calendario";
import { CHAVE_FORCA_RETRO_OUTUBRO, _zerarRetroOutubroRemoto, mesJaAcabou, registrarRetroOutubroRemoto, retroNovaAtiva } from "@/lib/retro-outubro";
import { CHAVE_FORCA_TELA_CHEIA } from "@/components/compartilhar/retro-tela-cheia";
import { SEMENTE_COMPLETA, SEMENTE_POUCO_1, SEMENTE_POUCO_3, leitorDe } from "@/pages/dev/retro-outubro-exemplo";

vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<typeof import("@/lib/analytics")>()), trackEvent: () => {}, trackEventBeacon: () => {} }));
vi.mock("@/components/conquistas/video/suporte", () => ({ suporteVideo: async () => null }));

const MESES = Array.from({ length: 15 }, (_, k) => ({ ano: 2026 + Math.floor((9 + k) / 12), mesIdx: (9 + k) % 12 }));
const NOMES = Array.from({ length: 12 }, (_, i) => nomeDoMes(i));
type Mes = { ano: number; mesIdx: number };

/** A conta de exemplo (que é de outubro/2026) com todas as datas no mês pedido; o dia 31 vira o último dia. */
const noMes = (semente: Record<string, unknown>, { ano, mesIdx }: Mes): Record<string, unknown> => {
  const k = ano * 12 + mesIdx - (2026 * 12 + 9);
  const mover = (a: number, m: number) => { const t = a * 12 + m + k; return { a: Math.floor(t / 12), m: t % 12 }; };
  const texto = JSON.stringify(semente)
    .replace(/\b(20\d\d)-(\d\d)-(\d\d)\b/g, (_, a, m, d) => { const n = mover(+a, +m - 1); return diaDoMes(n.a, n.m, Math.min(+d, diasNoMes(n.a, n.m))); })
    .replace(/finance-(20\d\d)-([a-zç]+)-/g, (_, a, nome) => { const n = mover(+a, NOMES.indexOf(nome)); return `finance-${n.a}-${NOMES[n.m]}-`; });
  return JSON.parse(texto);
};
const dia1Seguinte = ({ ano, mesIdx }: Mes) => new Date(ano, mesIdx + 1, 1, 10);
const montar = (s: Record<string, unknown>, m: Mes) => montarRetroTelaCheia(leitorDe(noMes(s, m)), { ...m, agora: dia1Seguinte(m) })!;
/** Os nomes de mês escritos por extenso num texto (as abreviações dos chips, "SET", não entram). */
const mesesCitados = (t: string) => NOMES.filter((n) => new RegExp(`(^|[^a-zà-ú])${n}`, "i").test(t.replace(/([a-zà-ú.,])([A-Z])/g, "$1 $2")));

afterEach(() => {
  cleanup();
  _zerarRetroOutubroRemoto();
  localStorage.removeItem(CHAVE_FORCA_RETRO_OUTUBRO);
  localStorage.removeItem(CHAVE_FORCA_TELA_CHEIA);
});

describe("1. a trava: de outubro/2026 em diante, sem data pra acabar", () => {
  it("todo mês de out/2026 a dez/2027 abre na nova a partir do dia 1º seguinte, 00:00 — e não um minuto antes", () => {
    for (const { ano, mesIdx } of MESES) {
      expect(retroNovaAtiva(ano, mesIdx, new Date(ano, mesIdx + 1, 1, 0, 0)), `${ano}-${mesIdx + 1}`).toBe(true);
      expect(retroNovaAtiva(ano, mesIdx, new Date(ano, mesIdx + 1, 0, 23, 59)), `${ano}-${mesIdx + 1} antes`).toBe(false);
    }
  });
  it("o caso do dono: em 16/12/2026, novembro é a nova", () => {
    expect(retroNovaAtiva(2026, 10, new Date(2026, 11, 16, 12))).toBe(true);
  });
  it("virada do ano: dezembro/2026 fecha em 01/01/2027", () => {
    expect(mesJaAcabou(2026, 11, new Date(2026, 11, 31, 23, 59))).toBe(false);
    expect(mesJaAcabou(2026, 11, new Date(2027, 0, 1, 0, 1))).toBe(true);
  });
  it("setembro/2026 e antes ficam na antiga, inclusive com a força de QA", () => {
    localStorage.setItem(CHAVE_FORCA_RETRO_OUTUBRO, "on");
    for (const [ano, mesIdx] of [[2026, 8], [2026, 0], [2025, 11], [2025, 10]]) expect(retroNovaAtiva(ano, mesIdx, new Date(2027, 0, 5)), `${ano}-${mesIdx + 1}`).toBe(false);
  });
  it("a chave remota continua desligando todos os meses (o botão de voltar atrás)", () => {
    localStorage.setItem(CHAVE_FORCA_RETRO_OUTUBRO, "off");
    for (const { ano, mesIdx } of MESES) expect(retroNovaAtiva(ano, mesIdx, new Date(2028, 5, 1))).toBe(false);
    localStorage.removeItem(CHAVE_FORCA_RETRO_OUTUBRO);
    registrarRetroOutubroRemoto({ current: { metadata: { retro_outubro: "off" } } });
    for (const { ano, mesIdx } of MESES) expect(retroNovaAtiva(ano, mesIdx, new Date(2028, 5, 1))).toBe(false);
  });
});

describe("2. o nome do mês em cada card: só o mês aberto (e o seguinte, no fechamento)", () => {
  for (const m of MESES) {
    const nome = nomeDoMes(m.mesIdx);
    const seguinte = NOMES[(m.mesIdx + 1) % 12];
    it(`${nome}/${m.ano}`, () => {
      for (const semente of [SEMENTE_COMPLETA, SEMENTE_POUCO_1, SEMENTE_POUCO_3]) {
        const r = montar(semente, m);
        expect([r.ano, r.mesIdx]).toEqual([m.ano, m.mesIdx]);
        expect(r.cards.length).toBeGreaterThan(2);
        for (const c of r.cards) {
          // Finanças lista os meses da sequência no azul ("ABRIL · MAIO"): esses podem aparecer
          const daSequencia = c.dados.tipo === "azul" ? c.dados.meses.map((x) => nomeDoMes(+x.mes.slice(5) - 1)) : [];
          for (const formato of ["stories", "feed"] as const) {
            const { container, unmount } = render(<CardDeCompartilhar dados={c.dados} formato={formato} />);
            for (const citado of mesesCitados(container.textContent ?? "")) expect([nome, seguinte, ...daSequencia], `${c.id}/${formato}: "${container.textContent}"`).toContain(citado);
            unmount();
          }
        }
      }
      const abertura = render(<CardDeCompartilhar dados={montar(SEMENTE_COMPLETA, m).cards[0].dados} formato="stories" />);
      expect(abertura.container.textContent).toContain(`Seu ${nome},`);
    });
  }
});

describe("3. a tela", () => {
  const abrir = async (semente: Record<string, unknown>, m: Mes) => {
    const { RetroOutubro } = await import("@/components/compartilhar/RetroOutubro");
    const ler = leitorDe(noMes(semente, m));
    render(<RetroOutubro ler={ler} {...m} agora={dia1Seguinte(m)} onClose={() => {}} />);
    await act(async () => { await Promise.resolve(); });
  };
  const DEZEMBRO = { ano: 2026, mesIdx: 11 };
  it("mês sem registro: o nome certo e 'Começar <mês seguinte>' — em dezembro, janeiro", async () => {
    await abrir({}, { ano: 2026, mesIdx: 10 });
    expect(document.body.textContent).toMatch(/Novembro ainda não tem/);
    expect(screen.getByTestId("retro-vazio-ok").textContent).toBe("Começar dezembro");
    cleanup();
    await abrir({}, DEZEMBRO);
    expect(document.body.textContent).toMatch(/Dezembro ainda não tem/);
    expect(document.body.textContent).toMatch(/Janeiro pode começar/);
    expect(screen.getByTestId("retro-vazio-ok").textContent).toBe("Começar janeiro");
    expect(document.body.textContent).not.toMatch(/outubro|novembro/i);
  });
  it("dezembro com pouco uso (tela clássica): o último card é 'Até janeiro' e 'Janeiro pode continuar'", async () => {
    localStorage.setItem(CHAVE_FORCA_TELA_CHEIA, "off");
    await abrir(SEMENTE_POUCO_1, DEZEMBRO);
    fireEvent.click(screen.getByTestId("retro-proximo"));
    fireEvent.click(screen.getByTestId("retro-proximo"));
    expect(screen.getByTestId("retro-rotulo").textContent).toMatch(/Até janeiro/);
    expect(document.body.textContent).toMatch(/Janeiro pode continuar/);
  });
  it("dezembro em tela cheia: abre com o nome do mês, sem citar outubro", async () => {
    await abrir(SEMENTE_COMPLETA, DEZEMBRO);
    const tela = screen.getByTestId("retro-outubro");
    expect(tela.getAttribute("data-modo")).not.toBeNull();
    expect(tela.textContent).toMatch(/Seu dezembro,/);
    expect(tela.textContent).not.toMatch(/outubro|novembro/i);
  });
});

describe("4. meses de 6 semanas cabem no card de Stories; os de 5 ficam como eram", () => {
  const alturaDaCelula = (id: "agua", m: Mes) => {
    const c = montar(SEMENTE_COMPLETA, m).cards.find((x) => x.id === id)!;
    const { container } = render(<CardDeCompartilhar dados={c.dados} formato="stories" />);
    return parseFloat((container.querySelector("[data-cel='1']") as HTMLElement).style.height);
  };
  it("novembro/2026 tem 6 linhas, outubro e dezembro têm 5", () => {
    expect([9, 10, 11].map((i) => semanasDoMes(2026, i).length)).toEqual([5, 6, 5]);
  });
  it("água: as 6 linhas ocupam no máximo a altura das 5 de outubro", () => {
    const out = alturaDaCelula("agua", { ano: 2026, mesIdx: 9 });
    const nov = alturaDaCelula("agua", { ano: 2026, mesIdx: 10 });
    expect(out).toBeCloseTo((912 / 7) * 0.74, 3);
    expect(nov * 6).toBeLessThanOrEqual(out * 5);
  });
  it("o título da abertura: 134 em outubro; menor em novembro e dezembro, que furavam a margem", () => {
    const tamanho = (m: Mes) => {
      const { container } = render(<CardDeCompartilhar dados={montar(SEMENTE_COMPLETA, m).cards[0].dados} formato="stories" />);
      return [...container.querySelectorAll<HTMLElement>("div")].find((e) => e.textContent?.trim() === `Seu ${nomeDoMes(m.mesIdx)},` && e.style.fontSize)?.style.fontSize;
    };
    expect([9, 10, 11].map((mesIdx) => tamanho({ ano: 2026, mesIdx }))).toEqual(["134px", "126px", "126px"]);
  });
});
