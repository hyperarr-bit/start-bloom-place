/**
 * MAIS NOTAS NO iPHONE SEM PERDER QUALIDADE (22/12, dono: "quero chegar em 4,8").
 *
 * 1. No iPhone a janela entre pedidos cai de 90 pra 30 dias (a Apple já limita a 3 por ano e só mostra pra quem não
 *    avaliou). Android segue em 90. As 3 na vida continuam nas duas lojas.
 * 2. A retrospectiva NOVA pede a nota: depois de fechar, e só de quem viu até o último card (o pedido morava só na antiga).
 * 3. O pedido nunca sai com outra tela na frente (paywall, outro mês, pagamento recusado) nem com o app no fundo — e
 *    nesses casos não gasta um dos 3 (revisão de fora, 22/12: os 4 aconteciam na primeira versão).
 */
import { useState, type ReactNode } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, screen, fireEvent, act } from "@testing-library/react";
import { SEMENTE_COMPLETA, AGORA_EXEMPLO, MES_EXEMPLO, leitorDe } from "@/pages/dev/retro-outubro-exemplo";

const m = vi.hoisted(() => ({ nativo: true, plataforma: "ios", requestReview: vi.fn(async () => {}), eventos: [] as { nome: string; dados: Record<string, unknown> }[] }));
vi.mock("@/lib/native-shell", async (orig) => ({ ...(await orig<typeof import("@/lib/native-shell")>()), isNativeShell: () => m.nativo }));
vi.mock("@/lib/analytics", async (orig) => ({
  ...(await orig<typeof import("@/lib/analytics")>()),
  trackEvent: (nome: string, dados: Record<string, unknown> = {}) => { m.eventos.push({ nome, dados }); },
  trackEventBeacon: (nome: string, dados: Record<string, unknown> = {}) => { m.eventos.push({ nome, dados }); },
}));
vi.mock("@capacitor-community/in-app-review", () => ({ InAppReview: { requestReview: m.requestReview } }));
vi.mock("@/components/conquistas/video/suporte", () => ({ suporteVideo: async () => null }));

import { ATRASO_DEPOIS_DA_RETRO_MS, pedirAvaliacaoDeValor, podePedirAvaliacao, registrarDiaDeUso } from "@/lib/avaliacao";
import { anotarPeloEvento, limparMomentoRuim } from "@/lib/momento-ruim";

const DIA = 86_400_000;
const loja = (p: "ios" | "android" | null) => {
  m.nativo = p !== null; m.plataforma = p ?? "web";
  if (p) (window as unknown as { Capacitor: unknown }).Capacitor = { getPlatform: () => p, isNativePlatform: () => true };
  else delete (window as unknown as { Capacitor?: unknown }).Capacitor;
};
const pedidoHa = (dias: number) => localStorage.setItem("core-avaliacao-ultima", String(Date.now() - dias * DIA));
const doisDias = () => { registrarDiaDeUso(new Date(2026, 11, 20, 10)); registrarDiaDeUso(new Date(2026, 11, 21, 10)); };
const pedidos = () => m.eventos.filter((e) => e.nome === "app_avaliacao_pedida");
/** Nada foi pedido e nada foi gasto: nem 1 dos 3, nem a janela de 30 dias, nem a semana entre convites. */
const nadaGasto = () => {
  expect(m.requestReview).not.toHaveBeenCalled();
  expect(pedidos()).toHaveLength(0);
  for (const k of ["core-avaliacao-ultima", "core-avaliacao-total", "core-avaliacao-convite-em"]) expect(localStorage.getItem(k), k).toBeNull();
};
const appNoFundo = (sim: boolean) => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (sim ? "hidden" : "visible") });
  document.dispatchEvent(new Event("visibilitychange"));
};

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); limparMomentoRuim();
  m.requestReview.mockClear(); m.eventos.length = 0; loja("ios");
  window.history.replaceState({}, "", "/retrospectiva");
});
afterEach(() => { cleanup(); vi.useRealTimers(); loja(null); delete (document as unknown as { visibilityState?: unknown }).visibilityState; });

describe("a janela entre dois pedidos", () => {
  it("iPhone: 29 dias ainda não, 30 dias já pode", () => {
    pedidoHa(29); expect(podePedirAvaliacao()).toBe(false);
    pedidoHa(30.01); expect(podePedirAvaliacao()).toBe(true);
  });
  it("Android segue em 90 dias", () => {
    loja("android");
    pedidoHa(31); expect(podePedirAvaliacao()).toBe(false);
    pedidoHa(90.01); expect(podePedirAvaliacao()).toBe(true);
  });
  it("3 na vida continua valendo no iPhone, mesmo depois de 30 dias", () => {
    pedidoHa(200); localStorage.setItem("core-avaliacao-total", "3");
    expect(podePedirAvaliacao()).toBe(false);
  });
});

describe("a retrospectiva nova pede a nota depois de fechar", () => {
  /** Como na página de verdade: fechar tira a retrospectiva da tela e mostra a lista dos meses (com o que estiver atrás). */
  const abrir = async (atras: ReactNode = null) => {
    const { RetroOutubro } = await import("@/components/compartilhar/RetroOutubro");
    const onClose = vi.fn();
    const onProximoPasso = vi.fn();
    const ler = leitorDe(SEMENTE_COMPLETA);
    const Pagina = () => {
      const [aberta, setAberta] = useState(true);
      return (
        <>
          {atras}
          {aberta
            ? <RetroOutubro ler={ler} {...MES_EXEMPLO} agora={AGORA_EXEMPLO} onClose={() => { onClose(); setAberta(false); }} onProximoPasso={(r) => { onProximoPasso(r); setAberta(false); }} />
            : <button type="button" data-testid="abrir-outro-mes" onClick={() => setAberta(true)}>Outubro</button>}
        </>
      );
    };
    render(<Pagina />);
    await act(async () => { await Promise.resolve(); });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    return { onClose, onProximoPasso };
  };
  const irAteOFim = () => { for (let k = 0; k < 20 && !screen.queryByTestId("retro-proximo-passo"); k++) fireEvent.click(screen.getByTestId("retro-proximo")); expect(screen.getByTestId("retro-proximo-passo")).toBeTruthy(); };
  const espera = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
  /** Espera em 2 tempos: 1º a retrospectiva SAI da tela, só depois corre o prazo (num pulo só ela ainda estaria no DOM e
   *  o "não pediu" viria da trava de outra tela, não da regra que o teste quer provar). */
  const sair = async (botao = "retro-fechar") => { fireEvent.click(screen.getByTestId(botao)); await espera(400); expect(screen.queryByTestId("retro-outubro")).toBeNull(); };
  const verTudoEFechar = async () => { irAteOFim(); await sair(); };
  const passaOPrazo = () => espera(ATRASO_DEPOIS_DA_RETRO_MS + 1500);

  it("viu até o último card e fechou: 1 pedido, só depois de sair da tela", async () => {
    doisDias();
    const { onClose } = await abrir();
    irAteOFim();
    await espera(3000);
    expect(m.requestReview).not.toHaveBeenCalled(); // nunca por cima da retrospectiva
    fireEvent.click(screen.getByTestId("retro-fechar"));
    await espera(400);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("retro-outubro")).toBeNull(); // saiu mesmo da tela
    expect(m.requestReview).not.toHaveBeenCalled();
    await espera(ATRASO_DEPOIS_DA_RETRO_MS + 50);
    expect(m.requestReview).toHaveBeenCalledTimes(1);
    expect(pedidos()[0].dados).toMatchObject({ motivo: "retrospectiva", ordem: 1 });
  });
  it("fechou no meio: não pede", async () => {
    doisDias();
    const { onClose } = await abrir();
    fireEvent.click(screen.getByTestId("retro-proximo"));
    await sair(); await passaOPrazo();
    expect(onClose).toHaveBeenCalledTimes(1);
    nadaGasto();
  });
  it("tocou em 'registrar algo hoje': vai fazer alguma coisa, não pede", async () => {
    doisDias();
    const { onProximoPasso } = await abrir();
    irAteOFim();
    await sair("retro-proximo-passo"); await passaOPrazo();
    expect(onProximoPasso).toHaveBeenCalledTimes(1);
    nadaGasto();
  });
  it("1º dia de uso no iPhone, pedido há 10 dias, ou site: não pede", async () => {
    registrarDiaDeUso(new Date(2026, 11, 21, 10));
    await abrir(); await verTudoEFechar(); await passaOPrazo();
    expect(m.requestReview).not.toHaveBeenCalled();
    cleanup(); vi.useRealTimers();
    doisDias(); pedidoHa(10);
    await abrir(); await verTudoEFechar(); await passaOPrazo();
    expect(m.requestReview).not.toHaveBeenCalled();
    cleanup(); vi.useRealTimers();
    localStorage.removeItem("core-avaliacao-ultima"); loja(null);
    await abrir(); await verTudoEFechar(); await passaOPrazo();
    expect(m.requestReview).not.toHaveBeenCalled();
  });

  it("sem acesso (o paywall estava atrás): não pede por cima dele e não gasta nada", async () => {
    doisDias();
    await abrir(<div data-camada-guia="paywall">Último passo</div>);
    await verTudoEFechar(); await passaOPrazo();
    nadaGasto();
  });
  it("abriu outro mês em 1,2 s: não pede por cima; pede depois de fechar o segundo", async () => {
    doisDias();
    await abrir();
    await verTudoEFechar();
    fireEvent.click(screen.getByTestId("abrir-outro-mes"));
    await passaOPrazo();
    expect(screen.getByTestId("retro-outubro")).toBeTruthy();
    nadaGasto();
    await verTudoEFechar(); await passaOPrazo();
    expect(m.requestReview).toHaveBeenCalledTimes(1);
  });
  it("abriu a retrospectiva antiga de outro mês: também não pede por cima", async () => {
    doisDias();
    await abrir();
    await verTudoEFechar();
    const antiga = document.body.appendChild(document.createElement("div"));
    antiga.setAttribute("data-tela", "capa");
    try { await passaOPrazo(); nadaGasto(); } finally { antiga.remove(); }
  });
  it("'seu pagamento não passou' na tela: não pede", async () => {
    doisDias();
    await abrir(<div data-testid="card-recusa">Seu pagamento não passou</div>);
    await verTudoEFechar(); await passaOPrazo();
    nadaGasto();
  });
  it("fechou e saiu do app: não gasta o pedido, e na volta ainda pode", async () => {
    doisDias();
    await abrir();
    await verTudoEFechar();
    act(() => appNoFundo(true));
    await passaOPrazo();
    nadaGasto();
    act(() => appNoFundo(false));
    expect(podePedirAvaliacao()).toBe(true);
  });
});

describe("app no fundo e pagamento recusado valem pra qualquer pedido", () => {
  it("salvou e saiu do app: o momento de valor não gasta o pedido nem a semana; com o app na frente, pede", async () => {
    doisDias();
    appNoFundo(true);
    expect(await pedirAvaliacaoDeValor("first_habit", { pagante: true, emTrial: false })).toBe(false);
    nadaGasto();
    appNoFundo(false);
    expect(await pedirAvaliacaoDeValor("first_habit", { pagante: true, emTrial: false })).toBe(true);
    expect(m.requestReview).toHaveBeenCalledTimes(1);
  });
  it("viu o card da recusa, o 2º degrau ou 'você já tinha acesso': 24 h sem pedido", () => {
    for (const ev of ["card_recusa_view", "degrau2_view", "conta_ja_tinha_acesso"]) {
      limparMomentoRuim();
      expect(podePedirAvaliacao(), ev).toBe(true);
      anotarPeloEvento(ev);
      expect(podePedirAvaliacao(), ev).toBe(false);
    }
  });
});
