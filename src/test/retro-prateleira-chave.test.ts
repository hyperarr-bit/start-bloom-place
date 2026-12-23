/**
 * A CHAVE DA PRATELEIRA (22/12) — quem decide se a retrospectiva nova abre (compartilhar/prateleira/chave.ts).
 *  1. ligada no código desde 23/12, no app e no site; a data e o primeiro mês valem mesmo ligada;
 *  2. RevenueCat: liga e desliga sem build, a `current` vence, valor estranho não liga;
 *  3. o último valor fica no aparelho: quem abre pela notificação chega antes de a loja responder;
 *  4. o link de QA (`?retro=`), só no navegador;
 *  5. o revenuecat.ts de verdade registra a chave a cada getOfferings().
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nativo = vi.hoisted(() => ({ v: false }));
vi.mock("@/lib/native-shell", async (orig) => ({ ...(await orig<typeof import("@/lib/native-shell")>()), isNativeShell: () => nativo.v }));
const loja = vi.hoisted(() => ({ offerings: null as unknown }));
vi.mock("@revenuecat/purchases-capacitor", () => ({
  Purchases: { configure: async () => {}, setAttributes: async () => {}, syncPurchases: async () => {}, getOfferings: async () => loja.offerings },
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) }, functions: { invoke: vi.fn() } } }));

import {
  _zerarPrateleiraRemota, CHAVE_FORCA_PRATELEIRA, CHAVE_REMOTA_PRATELEIRA, CHAVE_ULTIMA_PRATELEIRA, forcaPrateleira, guardarForcaPrateleira, lerChaveRemotaPrateleira,
  prateleiraLigada, registrarPrateleiraRemota, RETRO_PRATELEIRA_APP, RETRO_PRATELEIRA_WEB, retroPrateleiraAtiva,
} from "@/components/compartilhar/prateleira/chave";
import { _zerarRetroOutubroRemoto, CHAVE_FORCA_RETRO_OUTUBRO, forcaRetroOutubro, guardarForcaRetroOutubro, registrarRetroOutubroRemoto, retroNovaAtiva, retroOutubroLigada } from "@/lib/retro-outubro";

const com = (valor: unknown) => ({ current: { metadata: { [CHAVE_REMOTA_PRATELEIRA]: valor } }, all: {} });
/** o app fechou e abriu de novo: a memória some, o aparelho lembra */
const reabrirOApp = () => _zerarPrateleiraRemota();
const JAN = new Date(2027, 0, 1, 10);

beforeEach(() => { nativo.v = false; localStorage.clear(); _zerarPrateleiraRemota(); _zerarRetroOutubroRemoto(); });
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("1. ligada no código (23/12)", () => {
  it("as duas constantes estão on, no app e no site, sem a loja responder", () => {
    expect(RETRO_PRATELEIRA_APP).toBe("on");
    expect(RETRO_PRATELEIRA_WEB).toBe("on");
    for (const noApp of [false, true]) {
      nativo.v = noApp;
      expect(prateleiraLigada()).toBe(true);
      expect(retroPrateleiraAtiva(2026, 11, JAN)).toBe(true);
    }
  });
  it("a volta atrás: `off` na loja desliga, no app e no site, e vale também na próxima abertura", () => {
    for (const noApp of [false, true]) {
      localStorage.clear(); _zerarPrateleiraRemota(); nativo.v = noApp;
      registrarPrateleiraRemota(com("off"));
      expect(retroPrateleiraAtiva(2026, 11, JAN)).toBe(false);
      reabrirOApp();
      expect(retroPrateleiraAtiva(2026, 11, JAN)).toBe(false);
    }
  });
  it("ligada: só com o mês acabado, e só de outubro/2026 em diante", () => {
    registrarPrateleiraRemota(com("on"));
    expect(retroPrateleiraAtiva(2026, 10, new Date(2026, 10, 30, 23, 59))).toBe(false); // dezembro abre no dia 31: retro-prateleira-dezembro.test.tsx
    expect(retroPrateleiraAtiva(2026, 10, new Date(2026, 11, 1, 0, 0))).toBe(true);
    expect(retroPrateleiraAtiva(2026, 9, JAN)).toBe(true);
    expect(retroPrateleiraAtiva(2026, 8, JAN)).toBe(false);
    expect(retroPrateleiraAtiva(2025, 11, JAN)).toBe(false);
    expect(retroPrateleiraAtiva(2027, 0, new Date(2027, 1, 1))).toBe(true);
  });
  it("não mexe na chave da retrospectiva de hoje, nem depende dela", () => {
    registrarPrateleiraRemota(com("on"));
    expect(retroOutubroLigada()).toBe(true);
    registrarRetroOutubroRemoto({ current: { metadata: { retro_outubro: "off" } }, all: {} });
    expect(retroNovaAtiva(2026, 11, JAN)).toBe(false);
    expect(retroPrateleiraAtiva(2026, 11, JAN)).toBe(true);
  });
});

describe("2. pelo RevenueCat", () => {
  it("a current vence; sem ela, qualquer offering; o que não for on/off não liga", () => {
    expect(lerChaveRemotaPrateleira({ current: { metadata: { retro_prateleira: "off" } }, all: { x: { metadata: { retro_prateleira: "on" } } } })).toBe("off");
    expect(lerChaveRemotaPrateleira({ current: { metadata: {} }, all: { x: { metadata: { retro_prateleira: "on" } } } })).toBe("on");
    expect(lerChaveRemotaPrateleira(com(" ON "))).toBe("on");
    for (const v of ["talvez", true, 1, null, undefined, {}]) expect(lerChaveRemotaPrateleira(com(v)), String(v)).toBeNull();
    for (const o of [null, undefined, {}, { current: null, all: null }, "lixo"]) expect(lerChaveRemotaPrateleira(o)).toBeNull();
  });
  it("liga e desliga sem build, inclusive com a loja mudando de ideia na mesma abertura", () => {
    nativo.v = true;
    registrarPrateleiraRemota(com("on"));
    expect(prateleiraLigada()).toBe(true);
    registrarPrateleiraRemota(com("off"));
    expect(prateleiraLigada()).toBe(false);
  });
});

describe("3. a última resposta fica no aparelho", () => {
  it("quem abre pela notificação, antes de a loja responder, vê o que valia da última vez", () => {
    nativo.v = true;
    registrarPrateleiraRemota(com("on"));
    reabrirOApp();
    expect(localStorage.getItem(CHAVE_ULTIMA_PRATELEIRA)).toBe("on");
    expect(retroPrateleiraAtiva(2026, 11, JAN)).toBe(true);
    // a loja respondeu "off" com o app aberto: vale já, e fica pra próxima
    registrarPrateleiraRemota(com("off"));
    expect(prateleiraLigada()).toBe(false);
    reabrirOApp();
    expect(prateleiraLigada()).toBe(false);
  });
  it("a chave some do RevenueCat: esquece o guardado e volta a valer a do código, ninguém fica desligado pra sempre", () => {
    registrarPrateleiraRemota(com("off"));
    registrarPrateleiraRemota({ current: { metadata: { outra_chave: "x" } }, all: {} });
    expect(prateleiraLigada()).toBe(true);
    reabrirOApp();
    expect(localStorage.getItem(CHAVE_ULTIMA_PRATELEIRA)).toBeNull();
    expect(prateleiraLigada()).toBe(true);
  });
  it("resposta sem nenhuma offering (loja fora do ar) não apaga nada", () => {
    registrarPrateleiraRemota(com("off"));
    reabrirOApp();
    for (const vazia of [null, undefined, {}, { current: null, all: {} }]) registrarPrateleiraRemota(vazia);
    expect(prateleiraLigada()).toBe(false);
  });
  it("aparelho sem armazenamento: vale a resposta desta abertura, sem quebrar", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("cheio"); });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("bloqueado"); });
    registrarPrateleiraRemota(com("off"));
    expect(prateleiraLigada()).toBe(false);
    reabrirOApp();
    expect(prateleiraLigada()).toBe(true);
  });
});

describe("4. o link de QA, só no navegador", () => {
  const NO_MEIO_DO_MES = new Date(2026, 11, 22, 18);
  it("?retro=prateleira liga aqui e abre antes de o mês acabar; ?retro=auto volta ao normal", () => {
    guardarForcaPrateleira("?retro=prateleira");
    expect(retroPrateleiraAtiva(2026, 11, NO_MEIO_DO_MES)).toBe(true);
    guardarForcaPrateleira("?origem=home"); // outro endereço, sem `retro`: a força continua
    expect(forcaPrateleira()).toBe("on");
    guardarForcaPrateleira("?retro=auto");
    expect(forcaPrateleira()).toBeNull();
    expect(retroPrateleiraAtiva(2026, 11, NO_MEIO_DO_MES)).toBe(false);
  });
  it("?retro=off e ?retro=outubro mostram as de antes, mesmo com a prateleira ligada pra todo mundo", () => {
    registrarPrateleiraRemota(com("on"));
    for (const v of ["off", "outubro"]) {
      guardarForcaPrateleira(`?retro=${v}`);
      expect(retroPrateleiraAtiva(2026, 11, JAN), v).toBe(false);
    }
    guardarForcaPrateleira("?retro=auto");
    expect(retroPrateleiraAtiva(2026, 11, JAN)).toBe(true);
  });
  it("os links de antes continuam fazendo o que faziam na chave de antes; o da prateleira não encosta nela", () => {
    guardarForcaRetroOutubro("?retro=prateleira");
    expect(localStorage.getItem(CHAVE_FORCA_RETRO_OUTUBRO)).toBeNull();
    guardarForcaRetroOutubro("?retro=off");
    expect(forcaRetroOutubro()).toBe("off");
    guardarForcaRetroOutubro("?retro=auto");
    expect(forcaRetroOutubro()).toBeNull();
  });
  it("no app das lojas o link não grava nada, e uma força gravada antes não vale", () => {
    nativo.v = true;
    guardarForcaPrateleira("?retro=prateleira");
    expect(localStorage.getItem(CHAVE_FORCA_PRATELEIRA)).toBeNull();
    localStorage.setItem(CHAVE_FORCA_PRATELEIRA, "off");
    expect(forcaPrateleira()).toBeNull();
    expect(prateleiraLigada()).toBe(true);
    localStorage.setItem(CHAVE_FORCA_PRATELEIRA, "on");
    registrarPrateleiraRemota(com("off"));
    expect(prateleiraLigada()).toBe(false);
  });
});

describe("5. o revenuecat.ts de verdade registra a chave", () => {
  it("app abriu, a loja respondeu com retro_prateleira off: desligada, e guardada pra próxima abertura", async () => {
    nativo.v = true;
    vi.stubEnv("VITE_REVENUECAT_ANDROID_KEY", "goog_teste");
    vi.stubEnv("VITE_REVENUECAT_IOS_KEY", "appl_teste");
    loja.offerings = com("off");
    const { initRevenueCat } = await import("@/lib/revenuecat");
    expect(prateleiraLigada()).toBe(true);
    await initRevenueCat();
    expect(prateleiraLigada()).toBe(false);
    expect(localStorage.getItem(CHAVE_ULTIMA_PRATELEIRA)).toBe("off");
  });
});
