/**
 * Saúde › Evolução: CONTENTE e DESAFIO são dois textos (28/12, chamado 8b491be9: "o que fica digitado em CONTENTE
 * aparece automaticamente em DESAFIO"). Os dois campos gravavam no mesmo `note`. O DESAFIO mora numa entrada só dele,
 * que o app antigo (loja sem atualizar) carrega sem mexer.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { UserDataContext, UserDataContextType } from "@/hooks/use-user-data";
import { localDayKey } from "@/lib/utils";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), info: vi.fn() }), Toaster: () => null }));
vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({ user: null, session: null, loading: false, isSubscribed: true, subLoaded: true }),
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/lib/native-shell", () => ({ isNativeShell: () => false }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: null } }) },
    storage: { from: () => ({ upload: vi.fn(), createSignedUrl: vi.fn(async () => ({ data: null })), remove: vi.fn() }) },
  },
}));

import { BodyEvolution } from "@/components/saude/BodyEvolution";

const CHAVE = "core-saude-sentiment";
const HOJE = localDayKey();
type Dia = { sentiment: string; note: string; items?: string[] };

const montar = (dados: Record<string, unknown>) => {
  const valor: UserDataContextType = {
    get: <T,>(key: string, fallback: T) => (key in dados ? (dados[key] as T) : fallback),
    set: (key: string, value: unknown) => { dados[key] = value; },
    loaded: true, isGuest: true, fetchKey: async () => null,
  };
  render(<MemoryRouter><UserDataContext.Provider value={valor}><BodyEvolution /></UserDataContext.Provider></MemoryRouter>);
};
const doDia = (dados: Record<string, unknown>) => (dados[CHAVE] as Record<string, Dia>)[HOJE];
const doDesafio = (dados: Record<string, unknown>) => (dados[CHAVE] as Record<string, Dia>)[`desafio:${HOJE}`]?.note;
const abrir = (nome: "Descontente" | "Contente" | "Desafio") =>
  fireEvent.click(screen.getByRole("heading", { name: new RegExp(`^${nome}$`, "i") }).closest("button")!);
const contente = () => screen.getByPlaceholderText(/como você está se sentindo/i) as HTMLTextAreaElement;
const desafio = () => screen.getByPlaceholderText(/sem doce/i) as HTMLTextAreaElement;
const escrever = (campo: HTMLTextAreaElement, texto: string) => fireEvent.change(campo, { target: { value: texto } });

describe("Contente e Desafio não se misturam", () => {
  beforeEach(() => { cleanup(); localStorage.clear(); });

  it("o que se escreve em um não aparece no outro, e os dois ficam guardados", () => {
    const dados: Record<string, unknown> = {};
    montar(dados);
    abrir("Contente"); escrever(contente(), "dormi bem");
    abrir("Desafio");
    expect(desafio().value).toBe("");
    escrever(desafio(), "7 dias sem refrigerante");
    abrir("Contente");
    expect(contente().value).toBe("dormi bem");
    expect(doDia(dados)).toMatchObject({ sentiment: "contente", note: "dormi bem" });
    expect(doDesafio(dados)).toBe("7 dias sem refrigerante");
  });

  it("fechar e reabrir traz cada texto no seu cartão", () => {
    const dados: Record<string, unknown> = {};
    montar(dados);
    abrir("Desafio"); escrever(desafio(), "andar 30 min");
    abrir("Contente"); escrever(contente(), "orgulho de mim");
    cleanup(); montar(dados);
    expect(contente().value).toBe("orgulho de mim");
    abrir("Desafio");
    expect(desafio().value).toBe("andar 30 min");
  });

  it("apagar o texto de um não traz o do outro de volta", () => {
    const dados: Record<string, unknown> = {};
    montar(dados);
    abrir("Contente"); escrever(contente(), "dia bom");
    abrir("Desafio"); escrever(desafio(), "x"); escrever(desafio(), "");
    expect(desafio().value).toBe("");
    cleanup(); montar(dados);
    expect(desafio().value).toBe("");
    abrir("Contente");
    expect(contente().value).toBe("dia bom");
  });

  it("registro antigo: o texto fica com o cartão que estava aberto e não some ao trocar", () => {
    const dados: Record<string, unknown> = { [CHAVE]: { [HOJE]: { sentiment: "desafio", note: "sem doce até sexta", items: ["dor nas costas"] } } };
    montar(dados);
    expect(desafio().value).toBe("sem doce até sexta");
    abrir("Contente");
    expect(contente().value).toBe("");
    expect(doDia(dados)).toEqual({ sentiment: "contente", note: "", items: ["dor nas costas"] });
    expect(doDesafio(dados)).toBe("sem doce até sexta");

    cleanup();
    const outro: Record<string, unknown> = { [CHAVE]: { [HOJE]: { sentiment: "contente", note: "leve" } } };
    montar(outro);
    expect(contente().value).toBe("leve");
    abrir("Desafio");
    expect(desafio().value).toBe("");
    expect(doDia(outro)).toEqual({ sentiment: "desafio", note: "leve", items: [] });
    expect(doDesafio(outro)).toBe("");
  });

  // o que o app sem atualizar faz com o registro (as gravações do BodyEvolution de antes de 28/12)
  const appAntigo = (dados: Record<string, unknown>) => {
    const muda = (f: (d?: Dia) => Partial<Dia>) => { const prev = dados[CHAVE] as Record<string, Dia>; dados[CHAVE] = { ...prev, [HOJE]: f(prev[HOJE]) }; };
    return {
      toca: (id: string) => muda((d) => ({ sentiment: id, note: d?.note || "", items: d?.items || [] })),
      escreve: (texto: string) => muda((d) => ({ ...d, note: texto })),
    };
  };
  it("site novo e app antigo no mesmo dia: tocar em qualquer cartão do app antigo não apaga nem troca os textos", () => {
    for (const id of ["descontente", "contente", "desafio"]) {
      cleanup();
      const dados: Record<string, unknown> = {};
      montar(dados);
      abrir("Contente"); escrever(contente(), "dormi bem");
      abrir("Desafio"); escrever(desafio(), "7 dias sem refrigerante");
      appAntigo(dados).toca(id);
      cleanup(); montar(dados);
      abrir("Desafio"); expect(desafio().value).toBe("7 dias sem refrigerante");
      abrir("Contente"); expect(contente().value).toBe("dormi bem");
    }
  });
  it("escrito só no app antigo, em Desafio: aparece em Desafio no site", () => {
    const dados: Record<string, unknown> = { [CHAVE]: {} };
    const app = appAntigo(dados); app.toca("desafio"); app.escreve("beber 2 litros");
    montar(dados);
    expect(desafio().value).toBe("beber 2 litros");
    abrir("Contente"); expect(contente().value).toBe("");
    abrir("Desafio"); expect(desafio().value).toBe("beber 2 litros");
  });

  it("site e depois Desafio do app antigo no mesmo dia: o texto novo fica em Desafio e o Contente volta", () => {
    const dados: Record<string, unknown> = {};
    montar(dados);
    abrir("Contente"); escrever(contente(), "dormi bem"); // no site
    const app = appAntigo(dados); app.toca("desafio"); app.escreve("beber 2 litros");
    cleanup(); montar(dados);
    expect(desafio().value).toBe("beber 2 litros");
    abrir("Contente"); expect(contente().value).toBe("dormi bem");
    cleanup(); montar(dados);
    expect(contente().value).toBe("dormi bem");
    abrir("Desafio"); expect(desafio().value).toBe("beber 2 litros");
  });
  it("só tocar num cartão no site não prende o Desafio escrito depois no app antigo", () => {
    for (const cartao of ["Descontente", "Contente", "Desafio"] as const) {
      cleanup();
      const dados: Record<string, unknown> = {};
      montar(dados); abrir(cartao);
      const app = appAntigo(dados); app.toca("desafio"); app.escreve("beber 2 litros");
      cleanup(); montar(dados);
      expect(desafio().value).toBe("beber 2 litros");
      abrir("Contente"); expect(contente().value).toBe("");
    }
  });
  it("Contente reescrito no app antigo aparece em Contente, e o Desafio do site fica", () => {
    const dados: Record<string, unknown> = {};
    montar(dados);
    abrir("Desafio"); escrever(desafio(), "andar 30 min");
    abrir("Contente"); escrever(contente(), "dormi bem");
    const app = appAntigo(dados); app.toca("contente"); app.escreve("dia leve");
    cleanup(); montar(dados);
    expect(contente().value).toBe("dia leve");
    abrir("Desafio"); expect(desafio().value).toBe("andar 30 min");
  });

  it("a lista do Descontente continua inteira depois de escrever nos outros dois", () => {
    const dados: Record<string, unknown> = {};
    montar(dados);
    abrir("Descontente");
    const campo = screen.getByPlaceholderText(/o que te incomoda/i);
    for (const t of ["sono ruim", "dor no joelho"]) { fireEvent.change(campo, { target: { value: t } }); fireEvent.keyDown(campo, { key: "Enter" }); }
    abrir("Desafio"); escrever(desafio(), "alongar");
    abrir("Descontente");
    expect(screen.getByText("sono ruim")).toBeTruthy();
    expect(screen.getByText("dor no joelho")).toBeTruthy();
    expect(doDia(dados).items).toEqual(["sono ruim", "dor no joelho"]);
  });
});
