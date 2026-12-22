/**
 * MAIS NOTAS NO iPHONE SEM PERDER QUALIDADE (22/12, dono: "quero chegar em 4,8").
 *
 * 1. No iPhone a janela entre pedidos cai de 90 pra 30 dias (a Apple já limita a 3 por ano e só mostra pra quem não
 *    avaliou). Android segue em 90. As 3 na vida continuam nas duas lojas.
 * 2. A retrospectiva NOVA volta a pedir a nota: depois de fechar, e só de quem viu até o último card. O pedido morava na
 *    antiga e sumiu quando a nova entrou (01–03/12: ~130 pessoas abriram no iPhone, 1 pedido).
 */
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

import { ATRASO_DEPOIS_DA_RETRO_MS, podePedirAvaliacao, registrarDiaDeUso } from "@/lib/avaliacao";
import { limparMomentoRuim } from "@/lib/momento-ruim";

const DIA = 86_400_000;
const loja = (p: "ios" | "android" | null) => {
  m.nativo = p !== null; m.plataforma = p ?? "web";
  if (p) (window as unknown as { Capacitor: unknown }).Capacitor = { getPlatform: () => p, isNativePlatform: () => true };
  else delete (window as unknown as { Capacitor?: unknown }).Capacitor;
};
const pedidoHa = (dias: number) => localStorage.setItem("core-avaliacao-ultima", String(Date.now() - dias * DIA));
const doisDias = () => { registrarDiaDeUso(new Date(2026, 11, 20, 10)); registrarDiaDeUso(new Date(2026, 11, 21, 10)); };
const pedidos = () => m.eventos.filter((e) => e.nome === "app_avaliacao_pedida");

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); limparMomentoRuim();
  m.requestReview.mockClear(); m.eventos.length = 0; loja("ios");
  window.history.replaceState({}, "", "/retrospectiva");
});
afterEach(() => { cleanup(); vi.useRealTimers(); loja(null); });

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
  const abrir = async () => {
    const { RetroOutubro } = await import("@/components/compartilhar/RetroOutubro");
    const onClose = vi.fn();
    const onProximoPasso = vi.fn();
    render(<RetroOutubro ler={leitorDe(SEMENTE_COMPLETA)} {...MES_EXEMPLO} agora={AGORA_EXEMPLO} onClose={onClose} onProximoPasso={onProximoPasso} />);
    await act(async () => { await Promise.resolve(); });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    return { onClose, onProximoPasso };
  };
  const irAteOFim = () => { for (let k = 0; k < 20 && !screen.queryByTestId("retro-proximo-passo"); k++) fireEvent.click(screen.getByTestId("retro-proximo")); expect(screen.getByTestId("retro-proximo-passo")).toBeTruthy(); };
  const espera = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

  it("viu até o último card e fechou: 1 pedido, só depois de sair da tela", async () => {
    doisDias();
    const { onClose } = await abrir();
    irAteOFim();
    await espera(3000);
    expect(m.requestReview).not.toHaveBeenCalled(); // nunca por cima da retrospectiva
    fireEvent.click(screen.getByTestId("retro-fechar"));
    await espera(400);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(m.requestReview).not.toHaveBeenCalled();
    await espera(ATRASO_DEPOIS_DA_RETRO_MS + 50);
    expect(m.requestReview).toHaveBeenCalledTimes(1);
    expect(pedidos()[0].dados).toMatchObject({ motivo: "retrospectiva", ordem: 1 });
  });
  it("fechou no meio: não pede", async () => {
    doisDias();
    const { onClose } = await abrir();
    fireEvent.click(screen.getByTestId("retro-proximo"));
    fireEvent.click(screen.getByTestId("retro-fechar"));
    await espera(ATRASO_DEPOIS_DA_RETRO_MS + 1000);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(m.requestReview).not.toHaveBeenCalled();
  });
  it("tocou em 'registrar algo hoje': vai fazer alguma coisa, não pede", async () => {
    doisDias();
    const { onProximoPasso } = await abrir();
    irAteOFim();
    fireEvent.click(screen.getByTestId("retro-proximo-passo"));
    await espera(ATRASO_DEPOIS_DA_RETRO_MS + 1000);
    expect(onProximoPasso).toHaveBeenCalledTimes(1);
    expect(m.requestReview).not.toHaveBeenCalled();
  });
  it("1º dia de uso no iPhone, pedido há 10 dias, ou site: não pede", async () => {
    registrarDiaDeUso(new Date(2026, 11, 21, 10));
    await abrir(); irAteOFim(); fireEvent.click(screen.getByTestId("retro-fechar")); await espera(3000);
    expect(m.requestReview).not.toHaveBeenCalled();
    cleanup(); vi.useRealTimers();
    doisDias(); pedidoHa(10);
    await abrir(); irAteOFim(); fireEvent.click(screen.getByTestId("retro-fechar")); await espera(3000);
    expect(m.requestReview).not.toHaveBeenCalled();
    cleanup(); vi.useRealTimers();
    localStorage.removeItem("core-avaliacao-ultima"); loja(null);
    await abrir(); irAteOFim(); fireEvent.click(screen.getByTestId("retro-fechar")); await espera(3000);
    expect(m.requestReview).not.toHaveBeenCalled();
  });
});
