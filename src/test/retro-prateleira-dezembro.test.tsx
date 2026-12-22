/**
 * DEZEMBRO ABRE NO DIA 31 (22/12) — com a prateleira ligada, e só dezembro: é nesse dia que todo mundo posta a
 * retrospectiva do ano. Com a chave desligada, e nos outros meses, tudo como sempre (dia 1º do mês seguinte).
 * O aviso das 10h está em retro-prateleira-aviso.test.ts.
 */
process.env.TZ = "America/Sao_Paulo";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/hooks/use-auth", () => {
  const user = { id: "u-dez", user_metadata: {} };
  return { useAuth: () => ({ user, session: null, loading: false }), useAuthOpcional: () => ({ user }) };
});
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: vi.fn() },
    auth: { getUser: async () => ({ data: { user: null } }), getSession: async () => ({ data: { session: null } }) },
    from: () => ({ insert: async () => ({}), upsert: async () => ({}), select: () => ({ eq: async () => ({ data: [] }) }) }),
  },
}));
vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<typeof import("@/lib/analytics")>()), trackEvent: vi.fn(), trackEventBeacon: vi.fn() }));
vi.mock("@/lib/avaliacao", () => ({ pedirAvaliacaoSePuder: vi.fn(), pedirAvaliacaoDepoisDaRetro: vi.fn() }));
vi.mock("@/components/conquistas/video/suporte", () => ({ suporteVideo: async () => null }));
vi.mock("@/components/compartilhar/prateleira/motor-embutido", async () => await import("./helpers/motor-falso"));
vi.mock("@/components/compartilhar/prateleira/montar-dados", async (orig) => {
  const de = await orig<typeof import("@/components/compartilhar/prateleira/montar-dados")>();
  return { montarDadosDaPrateleira: vi.fn(de.montarDadosDaPrateleira) };
});

import { trackEvent } from "@/lib/analytics";
import { _esquecerMotor } from "@/components/compartilhar/prateleira/carregar-motor";
import { _zerarPrateleiraRemota, abreEm, CHAVE_ULTIMA_PRATELEIRA, mesDaPorta, retroPrateleiraAtiva } from "@/components/compartilhar/prateleira/chave";
import { montarDadosDaPrateleira } from "@/components/compartilhar/prateleira/montar-dados";
import { RetrospectivaNaHome } from "@/components/wrapped/RetrospectivaNaHome";
import { WrappedBanner } from "@/components/wrapped/WrappedBanner";
import { UserDataContext, type UserDataContextType } from "@/hooks/use-user-data";
import { mesAnterior } from "@/lib/retrospectiva";
import Retrospectiva from "@/pages/Retrospectiva";
import { ligarCanvasDeMentira } from "./helpers/canvas-de-mentira";

type Chave = "ligada" | "desligada";
/** a chave como ela chega no app: guardada no aparelho (a força de QA abriria qualquer mês) */
const daLoja = (v: Chave) => { localStorage.setItem(CHAVE_ULTIMA_PRATELEIRA, v === "ligada" ? "on" : "off"); };
const em = (ano: number, mes: number, dia: number, hora = 11, min = 0) => new Date(ano, mes - 1, dia, hora, min);

const gasto = (data: string, i: number) => ({ id: `g-${data}-${i}`, date: data, value: 20 + i, description: "Mercado", category: "mercado", paymentMethod: "pix" });
const dias = (mes: string, quais: number[]) => quais.map((d, i) => gasto(`${mes}-${String(d).padStart(2, "0")}`, i));
const CONTA: Record<string, unknown> = {
  "finance-2026-outubro-expenses": dias("2026-10", [2, 5, 9, 14, 20, 27]),
  "finance-2026-novembro-expenses": dias("2026-11", [1, 3, 8, 12, 19, 25]),
  "finance-expenses": dias("2026-12", [1, 4, 8, 13, 18, 22, 27]),
};

type Loja = { trocar: (d: Record<string, unknown>) => void; ler: () => Record<string, unknown> };
const loja = {} as Loja;
const Provedor = ({ inicial = CONTA, children }: { inicial?: Record<string, unknown>; children?: ReactNode }) => {
  const [store, setStore] = useState(inicial);
  const get = useCallback(<T,>(k: string, fb: T): T => (k in store ? (store[k] as T) : fb), [store]);
  const set = useCallback((k: string, v: unknown) => setStore((p) => ({ ...p, [k]: v })), []);
  loja.trocar = (d) => setStore((p) => ({ ...p, ...d }));
  loja.ler = () => store;
  const valor = useMemo<UserDataContextType>(() => ({ get, set, loaded: true, isGuest: false, fetchKey: async () => null }), [get, set]);
  return <UserDataContext.Provider value={valor}>{children}</UserDataContext.Provider>;
};
const tela = (filho: ReactNode, rota = "/home", inicial = CONTA) => <MemoryRouter initialEntries={[rota]}><Provedor inicial={inicial}>{filho}</Provedor></MemoryRouter>;
const mesDe = (testid: string): string | null => {
  const e = screen.queryByTestId(testid);
  return e ? /(novembro|dezembro|janeiro|outubro)/i.exec(e.textContent ?? "")![1].toLowerCase() : null;
};

beforeEach(() => {
  localStorage.clear(); _zerarPrateleiraRemota(); _esquecerMotor();
  vi.useFakeTimers({ toFake: ["Date"] });
  ligarCanvasDeMentira();
  vi.stubGlobal("fetch", async () => { throw new Error("sem rede"); });
  vi.mocked(trackEvent).mockClear(); vi.mocked(montarDadosDaPrateleira).mockClear();
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("a regra", () => {
  it("chave desligada: em todo dia de 2026 e 2027 a porta é a do mês passado, e dezembro só abre em 01/01", () => {
    daLoja("desligada");
    for (let d = em(2026, 1, 1); d.getFullYear() < 2028; d.setDate(d.getDate() + 1)) expect(mesDaPorta(d), d.toDateString()).toEqual(mesAnterior(d));
    expect(abreEm(2026, 11)).toEqual(new Date(2027, 0, 1));
    expect(retroPrateleiraAtiva(2026, 11, em(2027, 1, 5))).toBe(false);
  });
  it("chave ligada: só o dia 31/12 muda; o resto do ano é igual", () => {
    daLoja("ligada");
    const diferentes: string[] = [];
    for (let d = em(2026, 1, 1); d.getFullYear() < 2028; d.setDate(d.getDate() + 1)) {
      const m = mesDaPorta(d), a = mesAnterior(d);
      if (m.ano !== a.ano || m.mesIdx !== a.mesIdx) { diferentes.push(d.toDateString()); expect(m).toEqual({ ano: d.getFullYear(), mesIdx: 11 }); }
    }
    expect(diferentes).toEqual(["Thu Dec 31 2026", "Fri Dec 31 2027"]);
  });
  it("chave ligada: dezembro vale da 0h do dia 31; os outros meses, da 0h do dia 1º seguinte", () => {
    daLoja("ligada");
    expect(retroPrateleiraAtiva(2026, 11, em(2026, 12, 30, 23, 59))).toBe(false);
    expect(retroPrateleiraAtiva(2026, 11, em(2026, 12, 31, 0, 0))).toBe(true);
    for (const [ano, mesIdx] of [[2026, 9], [2026, 10], [2027, 0], [2027, 1], [2027, 10]]) {
      expect(retroPrateleiraAtiva(ano, mesIdx, new Date(ano, mesIdx + 1, 0, 23, 59)), `${mesIdx + 1}/${ano}`).toBe(false);
      expect(retroPrateleiraAtiva(ano, mesIdx, new Date(ano, mesIdx + 1, 1, 0, 0)), `${mesIdx + 1}/${ano}`).toBe(true);
    }
  });
});

describe("as duas portas", () => {
  // quando                                   ligada: Home, Finanças      desligada: Home, Finanças
  const CASOS: [string, Date, [string | null, string], [string | null, string]][] = [
    ["30/11", em(2026, 11, 30), [null, "outubro"], [null, "outubro"]],
    ["01/12", em(2026, 12, 1), ["novembro", "novembro"], ["novembro", "novembro"]],
    ["10/12", em(2026, 12, 10), ["novembro", "novembro"], ["novembro", "novembro"]],
    ["11/12", em(2026, 12, 11), [null, "novembro"], [null, "novembro"]],
    ["30/12", em(2026, 12, 30), [null, "novembro"], [null, "novembro"]],
    ["31/12 09h", em(2026, 12, 31, 9), ["dezembro", "dezembro"], [null, "novembro"]],
    ["31/12 11h", em(2026, 12, 31, 11), ["dezembro", "dezembro"], [null, "novembro"]],
    ["01/01", em(2027, 1, 1), ["dezembro", "dezembro"], ["dezembro", "dezembro"]],
    ["10/01", em(2027, 1, 10), ["dezembro", "dezembro"], ["dezembro", "dezembro"]],
    ["11/01", em(2027, 1, 11), [null, "dezembro"], [null, "dezembro"]],
  ];
  for (const [nome, quando, ligada, desligada] of CASOS) for (const v of ["ligada", "desligada"] as Chave[]) {
    it(`${nome}, chave ${v}`, () => {
      daLoja(v);
      vi.setSystemTime(quando);
      render(tela(<><RetrospectivaNaHome /><WrappedBanner /></>));
      expect([mesDe("retrospectiva-na-home"), mesDe("wrapped-banner")]).toEqual(v === "ligada" ? ligada : desligada);
      for (const id of ["retrospectiva-na-home", "wrapped-banner"]) {
        const estilo = screen.queryByTestId(id)?.getAttribute("data-estilo");
        if (estilo !== undefined) expect(estilo, id).toBe(v === "ligada" ? "croche" : "novo");
      }
    });
  }

  for (const [nome, Porta, testid] of [["Home", RetrospectivaNaHome, "retrospectiva-na-home"], ["Finanças", WrappedBanner, "wrapped-banner"]] as const) {
    it(`${nome}: quem dispensou no dia 31 não vê de novo no dia 1º; quem não dispensou, vê`, async () => {
      daLoja("ligada");
      for (const dispensa of [true, false]) {
        vi.setSystemTime(em(2026, 12, 31));
        const { rerender } = render(tela(<Porta key="31" />));
        if (dispensa) fireEvent.click(screen.getByLabelText("Dispensar retrospectiva"));
        expect(!!screen.queryByTestId(testid)).toBe(!dispensa);
        await waitFor(() => expect(Object.keys(loja.ler()).some((k) => /dispensada|dismissed/.test(k))).toBe(dispensa));
        vi.setSystemTime(em(2027, 1, 1));
        rerender(tela(<Porta key="1" />));
        expect(mesDe(testid)).toBe(dispensa ? null : "dezembro");
        cleanup();
      }
    });
  }
  it("o cartão em crochê já chama o motor enquanto a pessoa olha (o toque não espera); com a chave desligada, nada é baixado", async () => {
    for (const v of ["ligada", "desligada"] as Chave[]) {
      daLoja(v); _esquecerMotor();
      const pedidos = vi.fn(async (_url: string) => { throw new Error("sem rede"); });
      vi.stubGlobal("fetch", pedidos);
      vi.setSystemTime(em(2027, 1, 1));
      render(tela(<RetrospectivaNaHome />));
      expect(pedidos).not.toHaveBeenCalled();
      if (v === "ligada") await waitFor(() => expect(pedidos.mock.calls.map(([u]) => String(u))).toContainEqual(expect.stringContaining("/retro/versao.json")), { timeout: 4000 });
      else { await new Promise((r) => setTimeout(r, 1500)); expect(pedidos).not.toHaveBeenCalled(); }
      cleanup();
    }
  });
  it("Finanças: ter dispensado novembro não esconde dezembro no dia 31", () => {
    daLoja("ligada");
    for (const [dia, mes] of [[30, null], [31, "dezembro"]] as const) {
      vi.setSystemTime(em(2026, 12, dia));
      render(tela(<WrappedBanner />, "/financas", { ...CONTA, "wrapped-banner-dismissed": "Novembro" }));
      expect(mesDe("wrapped-banner"), `${dia}/12`).toBe(mes);
      cleanup();
    }
  });
});

describe("a página", () => {
  const prateleira = () => screen.findByTestId("retro-prateleira", undefined, { timeout: 4000 });
  const lista = () => [...document.querySelectorAll("button[data-estilo]")].map((b) => /RETROSPECTIVA · (\w{3})/.exec(b.textContent ?? "")![1]);
  const abriu = () => vi.mocked(trackEvent).mock.calls.filter(([n]) => n === "wrapped_open").map(([, d]) => d as Record<string, unknown>);

  it("31/12, ligada: o aviso abre dezembro na prateleira, e ele é o primeiro da lista", async () => {
    daLoja("ligada");
    vi.setSystemTime(em(2026, 12, 31));
    render(tela(<Retrospectiva />, "/retrospectiva?mes=Dezembro"));
    expect((await prateleira()).getAttribute("aria-label")).toBe("Retrospectiva de dezembro");
    expect(abriu()).toEqual([expect.objectContaining({ month: "Dezembro", origem: "notif", versao: "prateleira" })]);
    fireEvent.click(screen.getByTestId("retro-fechar"));
    await waitFor(() => expect(lista()).toEqual(["DEZ", "NOV", "OUT"]));
    // de outubro em diante, a lista também é de crochê, e o mais novo leva a frase do cartão da Home
    expect([...document.querySelectorAll("button[data-estilo]")].map((b) => b.getAttribute("data-estilo"))).toEqual(["croche", "croche", "croche"]);
    expect(document.querySelector("button[data-estilo]")!.textContent).toContain("Dezembrovirou crochê.");
    expect(document.body.textContent).toContain("A retrospectiva do mês fica pronta no dia 1º. Te avisamos quando chegar.");
  });
  it("31/12, desligada: dezembro não existe ainda, nem pelo endereço", () => {
    daLoja("desligada");
    vi.setSystemTime(em(2026, 12, 31));
    render(tela(<Retrospectiva />, "/retrospectiva?mes=Dezembro"));
    expect(lista()).toEqual(["NOV", "OUT"]);
    expect(screen.queryByTestId("retro-prateleira")).toBeNull();
    expect(document.querySelector('button[data-estilo="croche"]')).toBeNull();
    expect(document.querySelector("button[data-estilo]")!.textContent).toContain("Novembro, do seu jeito.");
    expect(document.body.textContent).toContain("A retrospectiva do mês fica pronta no dia 1º.");
  });
  it("30/12: ninguém vê dezembro; com a chave ligada a lista diz o dia certo", () => {
    vi.setSystemTime(em(2026, 12, 30));
    for (const [v, texto] of [["ligada", "A de dezembro fica pronta no dia 31. Te avisamos quando chegar."], ["desligada", "A retrospectiva do mês fica pronta no dia 1º. Te avisamos quando chegar."]] as const) {
      daLoja(v);
      render(tela(<Retrospectiva />, "/retrospectiva"));
      expect(lista(), v).toEqual(["NOV", "OUT"]);
      expect(document.body.textContent).toContain(texto);
      cleanup();
    }
  });
  it("abriu no dia 31, reabriu no dia 1º: os dados são os de agora (o que ela anotou à noite entra)", async () => {
    daLoja("ligada");
    vi.setSystemTime(em(2026, 12, 31, 9));
    render(tela(<Retrospectiva />, "/retrospectiva?mes=Dezembro"));
    await prateleira();
    const dados = () => vi.mocked(montarDadosDaPrateleira).mock.results.at(-1)!.value;
    expect(dados().mes.financas.dias).not.toContain(31);
    // com ela aberta, o que muda não refaz a conta
    const contas = vi.mocked(montarDadosDaPrateleira).mock.calls.length;
    act(() => loja.trocar({ "finance-expenses": [...(CONTA["finance-expenses"] as unknown[]), gasto("2026-12-31", 9)] }));
    expect(vi.mocked(montarDadosDaPrateleira).mock.calls).toHaveLength(contas);
    fireEvent.click(screen.getByTestId("retro-fechar"));
    await waitFor(() => expect(lista()[0]).toBe("DEZ"));
    vi.setSystemTime(em(2027, 1, 1, 9));
    fireEvent.click(document.querySelector("button[data-estilo]")!);
    await prateleira();
    expect(dados().mes.financas.dias).toContain(31);
  });
  it("31/12 com o botão de emergência do site: a reserva de dezembro é a tela cheia, a mesma do dia 1º (não a antiga)", async () => {
    vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => ({ desligado: true }) }));
    daLoja("ligada");
    vi.setSystemTime(em(2026, 12, 31));
    render(tela(<Retrospectiva />, "/retrospectiva?mes=Dezembro"));
    expect((await screen.findByTestId("retro-outubro", undefined, { timeout: 4000 })).textContent).toMatch(/dezembro/i);
    expect(screen.queryByTestId("retro-prateleira")).toBeNull();
  });
});
