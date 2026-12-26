/**
 * v1029 — SINAL DO PAYWALL DO ANDROID (memória android_paywall_sem_sinal_17_11). Monta o PaywallW e o
 * PaywallAssinatura como Android e confere:
 *  · `paywall_oferta_vista` sai também no Android (só saía no caminho do iPhone), 1× por abertura;
 *  · TODO evento do paywall leva `plataforma` + `app_build` + `device_id` no event_data — inclusive no 1º boot,
 *    quando o build ainda não foi lido do plugin (o paywall do funil aparece justamente aí).
 * Nada visual nem de preço muda (os testes de tela do paywall seguem iguais).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@capacitor/app", () => ({ App: { getInfo: vi.fn(async () => ({ version: "1.0.29", build: "141" })), addListener: vi.fn(async () => ({ remove: () => {} })) } }));
vi.mock("@/lib/revenuecat", async (original) => ({
  ...(await original<typeof import("@/lib/revenuecat")>()),
  initRevenueCat: vi.fn(async () => "pronto"),
  prefetchSemTeste: vi.fn(async () => undefined),
  prefetchVitalicio: vi.fn(async () => undefined),
  prefetchAssinaturas: vi.fn(async () => undefined),
  prefetchAnualIos: vi.fn(async () => undefined),
  estadoRevenueCat: () => "pronto",
  temVitalicio97: () => true,
  temAnual97: () => false,
  temMensalVista: () => true,
  temAnualIos: () => false,
  dadosSemTeste: () => null,
  dadosMensalAndroid: () => ({ produto: "core_mensal_34", preco: "R$ 34,90", valor: 34.9, precoMes: null, offering: "sem_teste", pacote: true }),
  comprarMensalAndroid: vi.fn(async () => true),
  comprarVitalicio: vi.fn(async () => true),
  comprar: vi.fn(async () => true),
  motivoUltimaCompra: () => null,
  restaurar: vi.fn(async () => false),
  compraAssinaturaLocal: vi.fn(async () => false),
  compraVitaliciaLocal: vi.fn(async () => false),
  marcarToqueDeCompra: vi.fn(),
}));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn(), trackEventBeacon: vi.fn(), getAttributionParams: () => ({}) }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock("@/hooks/use-user-data", () => ({ useUserData: () => ({ data: {}, get: (_k: string, d: unknown) => d, loaded: true }) }));
vi.mock("@/lib/teste-gratis", async (original) => ({ ...(await original<typeof import("@/lib/teste-gratis")>()), estadoTeste: () => ({ fase: "nunca" }), limparGuiaSemente: vi.fn() }));
vi.mock("@/lib/notificacoes", () => ({
  agendarResgateDoPlano: vi.fn(async () => undefined), cancelarResgateDoPlano: vi.fn(async () => undefined),
  cancelarReguaDoTeste: vi.fn(async () => undefined), pedirLembreteDoTeste: vi.fn(async () => "pendente"),
}));

import { trackEvent, trackEventBeacon } from "@/lib/analytics";
import { PaywallW } from "@/pages/funis/w/PaywallW";
import { PaywallAssinatura } from "@/components/paywall/PaywallAssinatura";

const espera = (ms = 40) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const todos = () => [...vi.mocked(trackEvent).mock.calls, ...vi.mocked(trackEventBeacon).mock.calls].map((c) => ({ nome: c[0] as string, d: (c[1] ?? {}) as Record<string, unknown> }));
const comSinal = (d: Record<string, unknown>) =>
  d.plataforma === "android" && typeof d.device_id === "string" && (d.device_id as string).length >= 20 && typeof d.app_build === "string";

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  (window as { Capacitor?: unknown }).Capacitor = { isNativePlatform: () => true, getPlatform: () => "android" };
});
afterEach(() => { cleanup(); delete (window as { Capacitor?: unknown }).Capacitor; });

describe("PaywallW (funil do Android)", () => {
  it("paywall_oferta_vista sai 1× no Android, com o build do plugin (1º boot)", async () => {
    render(<MemoryRouter><PaywallW area="dinheiro" answers={{}} onPagoSemConta={vi.fn()} onVoltar={vi.fn()} /></MemoryRouter>);
    await waitFor(() => expect(todos().some((e) => e.nome === "paywall_oferta_vista")).toBe(true));
    const vistas = todos().filter((e) => e.nome === "paywall_oferta_vista");
    expect(vistas).toHaveLength(1);
    expect(vistas[0].d).toMatchObject({ funil: "w", loja: "android", produto: "core_vitalicio_97", plataforma: "android", app_build: "141" });
    expect(comSinal(vistas[0].d)).toBe(true);
  });

  it("todo evento do paywall (viu, plano, CTA, X, compra) leva plataforma + app_build + device_id", async () => {
    const onPago = vi.fn();
    render(<MemoryRouter><PaywallW area="dinheiro" answers={{}} onPagoSemConta={onPago} onVoltar={vi.fn()} /></MemoryRouter>);
    await espera();
    fireEvent.click(screen.getAllByText("mês")[0]);
    fireEvent.click(screen.getByText(/Começar por R\$ 34,90\/mês/));
    await waitFor(() => expect(onPago).toHaveBeenCalled());
    const ev = todos();
    const nomes = new Set(ev.map((e) => `${e.nome}:${e.d.cta ?? e.d.step ?? ""}`));
    for (const n of ["funnel_view:offer", "paywall_oferta_vista:", "funnel_click:w_plano", "funnel_click:app_paywall_cta", "app_sheet_success:"]) {
      expect(nomes.has(n), n).toBe(true);
    }
    for (const e of ev) expect(comSinal(e.d), `${e.nome} ${JSON.stringify(e.d)}`).toBe(true);
    // e o mesmo device_id em todos
    expect(new Set(ev.map((e) => e.d.device_id)).size).toBe(1);
  });

  it("o X (w_x_fechar) também", async () => {
    render(<MemoryRouter><PaywallW area="dinheiro" answers={{}} onPagoSemConta={vi.fn()} onVoltar={vi.fn()} /></MemoryRouter>);
    await espera();
    fireEvent.click(screen.getByTestId("paywall-w-fechar"));
    const x = todos().find((e) => e.d.cta === "w_x_fechar");
    expect(x && comSinal(x.d)).toBe(true);
  });
});

describe("PaywallAssinatura (gate / planos no Android)", () => {
  it("app_paywall_view e paywall_oferta_vista com o sinal", async () => {
    render(<MemoryRouter><PaywallAssinatura contexto="gate" /></MemoryRouter>);
    await waitFor(() => expect(todos().some((e) => e.nome === "paywall_oferta_vista")).toBe(true));
    const ev = todos();
    const view = ev.find((e) => e.nome === "app_paywall_view");
    const vista = ev.filter((e) => e.nome === "paywall_oferta_vista");
    expect(view && comSinal(view.d)).toBe(true);
    expect(vista).toHaveLength(1);
    expect(vista[0].d).toMatchObject({ contexto: "gate", loja: "android", produto: "core_vitalicio_97", app_build: "141" });
    for (const e of ev) expect(comSinal(e.d), e.nome).toBe(true);
  });
});
