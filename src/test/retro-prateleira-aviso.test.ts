/**
 * O AVISO DO DIA 1º COM A PRATELEIRA (22/12). O texto fica congelado no agendamento, então depende da chave na hora de
 * agendar: ligada, "Seu dezembro virou crochê"; desligada, exatamente o de sempre. E a chave que chega da loja depois de
 * agendar refaz só os avisos da retrospectiva. Com ela ligada, o de dezembro sai em 31/12 às 10h no lugar de 01/01.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Aviso = { id: number; title: string; body: string; schedule: { at: Date; allowWhileIdle?: boolean }; extra?: { rota?: string } };
const ln = vi.hoisted(() => ({ permissao: "granted", pendentes: [] as unknown[] }));
vi.mock("@capacitor/local-notifications", () => ({
  LocalNotifications: {
    checkPermissions: async () => ({ display: ln.permissao }),
    createChannel: async () => {},
    getPending: async () => ({ notifications: [...ln.pendentes] }),
    cancel: async (x: { notifications: { id: number }[] }) => { ln.pendentes = ln.pendentes.filter((p) => !x.notifications.some((n) => n.id === (p as Aviso).id)); },
    schedule: async (x: { notifications: Aviso[] }) => { ln.pendentes.push(...x.notifications); },
  },
}));
vi.mock("@/lib/native-shell", async (orig) => ({ ...(await orig<typeof import("@/lib/native-shell")>()), isNativeShell: () => true, isAndroid: () => true, isIOS: () => false }));

import { _zerarPrateleiraRemota, CHAVE_ULTIMA_PRATELEIRA, registrarPrateleiraRemota } from "@/components/compartilhar/prateleira/chave";
import { agendarContas, agendarRetrospectiva } from "@/lib/notificacoes";

const loja = (v: "on" | "off") => registrarPrateleiraRemota({ current: { metadata: { retro_prateleira: v } }, all: {} });
const daRetro = () => (ln.pendentes as Aviso[]).filter((a) => a.id >= 200000 && a.id < 210000);
const textos = () => daRetro().map((a) => [a.title, a.body]);
const DE_SEMPRE = (mes: string) => [`Sua retrospectiva de ${mes} tá pronta 🎁`, "Seu mês em números — dá 30 segundos pra ver."];
const CROCHE = (mes: string) => [`Seu ${mes} virou crochê 🧶`, "Vem ver o que coube na sua prateleira."];

beforeEach(() => {
  // cada teste parte da volta atrás (a loja já tinha mandado "off" pra este aparelho) e liga quando precisa
  localStorage.clear(); _zerarPrateleiraRemota(); localStorage.setItem(CHAVE_ULTIMA_PRATELEIRA, "off");
  ln.permissao = "granted"; ln.pendentes = [];
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 28, 20));
});
afterEach(() => { vi.useRealTimers(); });

describe("o texto do aviso da retrospectiva", () => {
  it("app novo, a loja nunca falou da chave: já é o do crochê, e o de dezembro em 31/12 às 10h", async () => {
    localStorage.clear();
    expect(await agendarRetrospectiva()).toBe(3);
    expect(textos()).toEqual([CROCHE("dezembro"), CROCHE("janeiro"), CROCHE("fevereiro")]);
    expect(daRetro()[0].schedule.at).toEqual(new Date(2026, 11, 31, 10));
  });
  it("chave desligada: o de sempre, nos 3 meses", async () => {
    expect(await agendarRetrospectiva()).toBe(3);
    expect(textos()).toEqual([DE_SEMPRE("Dezembro"), DE_SEMPRE("Janeiro"), DE_SEMPRE("Fevereiro")]);
  });
  it("chave ligada: o do crochê, com o mês em minúscula; rota, números e o resto iguais aos de sempre", async () => {
    await agendarRetrospectiva();
    const semTexto = () => daRetro().map(({ title: _t, body: _b, schedule: { at: _at, ...agenda }, ...resto }) => ({ ...resto, agenda }));
    const antes = semTexto();
    loja("on");
    await vi.waitFor(() => expect(textos()).toEqual([CROCHE("dezembro"), CROCHE("janeiro"), CROCHE("fevereiro")]));
    expect(semTexto()).toEqual(antes);
    expect(daRetro()[0].extra).toEqual({ rota: "/retrospectiva?mes=Dezembro" });
  });
  it("ligada desde antes (o guardado do aparelho): já agenda certo, sem esperar a loja", async () => {
    loja("on");
    _zerarPrateleiraRemota(); // app reaberto, a loja ainda não respondeu
    await agendarRetrospectiva();
    expect(textos()[0]).toEqual(CROCHE("dezembro"));
  });
  it("a chave desligada pela loja volta o texto de sempre", async () => {
    loja("on");
    await agendarRetrospectiva();
    loja("off");
    await vi.waitFor(() => expect(textos()).toEqual([DE_SEMPRE("Dezembro"), DE_SEMPRE("Janeiro"), DE_SEMPRE("Fevereiro")]));
  });
});

describe("o de dezembro sai em 31/12 às 10h, só com a chave ligada", () => {
  const agenda = () => daRetro().map((a) => `${a.extra!.rota!.split("=")[1]} ${a.schedule.at.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}`);
  const DE_FEVEREIRO = ["Janeiro 01/02, 10:00", "Fevereiro 01/03, 10:00"];
  // agora                                        chave ligada                                chave desligada
  const CASOS: [string, Date, string[], string[]][] = [
    ["28/11", new Date(2026, 10, 28, 11), ["Novembro 01/12, 10:00", "Dezembro 31/12, 10:00", "Janeiro 01/02, 10:00"], ["Novembro 01/12, 10:00", "Dezembro 01/01, 10:00", "Janeiro 01/02, 10:00"]],
    ["30/12", new Date(2026, 11, 30, 11), ["Dezembro 31/12, 10:00", ...DE_FEVEREIRO], ["Dezembro 01/01, 10:00", ...DE_FEVEREIRO]],
    ["31/12 09h", new Date(2026, 11, 31, 9), ["Dezembro 31/12, 10:00", ...DE_FEVEREIRO], ["Dezembro 01/01, 10:00", ...DE_FEVEREIRO]],
    // já saiu às 10h (ou ela já está no app): não vem outro no dia 1º
    ["31/12 11h", new Date(2026, 11, 31, 11), DE_FEVEREIRO, ["Dezembro 01/01, 10:00", ...DE_FEVEREIRO]],
    ["01/01", new Date(2027, 0, 1, 11), [...DE_FEVEREIRO, "Março 01/04, 10:00"], [...DE_FEVEREIRO, "Março 01/04, 10:00"]],
    ["10/01", new Date(2027, 0, 10, 11), [...DE_FEVEREIRO, "Março 01/04, 10:00"], [...DE_FEVEREIRO, "Março 01/04, 10:00"]],
    ["11/01", new Date(2027, 0, 11, 11), [...DE_FEVEREIRO, "Março 01/04, 10:00"], [...DE_FEVEREIRO, "Março 01/04, 10:00"]],
  ];
  for (const [nome, agora, ligada, desligada] of CASOS) it(nome, async () => {
    vi.setSystemTime(agora);
    await agendarRetrospectiva();
    expect(agenda(), "desligada").toEqual(desligada);
    loja("on"); // vira com os avisos já na fila: o de dezembro muda de dia, não dobra
    await vi.waitFor(() => expect(textos()[0][1]).toBe("Vem ver o que coube na sua prateleira."));
    expect(agenda(), "ligada").toEqual(ligada);
    await agendarRetrospectiva(); // outra abertura no mesmo dia
    expect(agenda(), "ligada, de novo").toEqual(ligada);
    loja("off");
    await vi.waitFor(() => expect(textos()[0][1]).toBe("Seu mês em números — dá 30 segundos pra ver."));
    expect(agenda(), "desligada de novo").toEqual(desligada);
  });
});

describe("a chave que chega depois de agendar", () => {
  const assentar = () => new Promise((ok) => setTimeout(ok, 30));
  it("quem desligou o aviso da retrospectiva (ou nem tinha) não ganha um", async () => {
    loja("on");
    await assentar();
    expect(ln.pendentes).toEqual([]);
    await agendarRetrospectiva(false);
    loja("off");
    await assentar();
    expect(ln.pendentes).toEqual([]);
  });
  it("não mexe nos outros avisos, e a mesma resposta de novo não refaz nada", async () => {
    await agendarContas([{ day: 5, bills: [{ name: "Luz", paid: false }] }], { hora: 9 }, [{ day: 5, bills: [{ name: "Luz", paid: false }] }]);
    const contas = [...ln.pendentes];
    expect(contas.length).toBeGreaterThan(0);
    await agendarRetrospectiva();
    loja("on");
    await vi.waitFor(() => expect(textos()[0]).toEqual(CROCHE("dezembro")));
    expect(ln.pendentes).toEqual(expect.arrayContaining(contas));
    const mesmos = [...ln.pendentes];
    loja("on");
    await assentar();
    expect(ln.pendentes).toEqual(mesmos);
    expect(ln.pendentes.every((a, i) => a === mesmos[i])).toBe(true);
  });
});
