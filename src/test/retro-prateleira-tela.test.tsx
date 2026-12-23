/**
 * A RETROSPECTIVA PRATELEIRA NA TELA (22/12) — RetroPrateleira.tsx com o motor falso (helpers/motor-falso.ts): o que se
 * confere aqui é relógio, dedo, botão, evento e nota, não o desenho (esse foi conferido no navegador, em print).
 *
 *  1. abrir: fria pela notificação, sem dado, com as imagens atrasadas, com o store mudando;
 *  2. o relógio: passa sozinha, o resumo espera, em repouso não pede quadro, pausa, app no fundo, movimento reduzido;
 *  3. o dedo e as teclas;
 *  4. o pé de cada tela;
 *  5. salvar e postar;
 *  6. a "meu2027": escolher, sortear, guardar, "Bora começar?";
 *  7. fechar: a nota da loja, os eventos, reabrir do zero;
 *  8. o texto da pessoa: escapado na tela, fora dos eventos;
 *  9. a casca: nada cobre nada, em nenhum tamanho de tela.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const eventos = vi.hoisted(() => [] as { nome: string; dados: Record<string, unknown> }[]);
vi.mock("@/lib/analytics", async (orig) => ({
  ...(await orig<typeof import("@/lib/analytics")>()),
  trackEvent: (nome: string, dados: Record<string, unknown> = {}) => { eventos.push({ nome, dados }); },
  trackEventBeacon: (nome: string, dados: Record<string, unknown> = {}) => { eventos.push({ nome, dados }); },
}));
const movimento = vi.hoisted(() => ({ reduzir: false }));
vi.mock("framer-motion", async (orig) => ({ ...(await orig<typeof import("framer-motion")>()), useReducedMotion: () => movimento.reduzir }));
const conta = vi.hoisted(() => ({ user: { id: "u1", user_metadata: {} } as { id: string; user_metadata: object } | null }));
vi.mock("@/hooks/use-auth", () => ({ useAuthOpcional: () => ({ user: conta.user }), useAuth: () => ({ user: conta.user }) }));
const nota = vi.hoisted(() => ({ pedir: vi.fn() }));
vi.mock("@/lib/avaliacao", () => ({ pedirAvaliacaoDepoisDaRetro: nota.pedir }));
const relogioDoAparelho = vi.hoisted(() => ({ cor: vi.fn(async () => {}) }));
vi.mock("@/lib/status-bar", async (orig) => ({ ...(await orig<typeof import("@/lib/status-bar")>()), aplicarBarraDeStatus: relogioDoAparelho.cor }));
const app = vi.hoisted(() => ({ ouvintes: [] as ((s: { isActive: boolean }) => void)[] }));
vi.mock("@capacitor/app", () => ({ App: { addListener: async (_n: string, f: (s: { isActive: boolean }) => void) => { app.ouvintes.push(f); return { remove: async () => { app.ouvintes.splice(app.ouvintes.indexOf(f), 1); } }; } } }));
const aviso = vi.hoisted(() => ({ erro: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: aviso.erro, success: vi.fn() } }));
vi.mock("@/components/compartilhar/prateleira/motor-embutido", async () => await import("./helpers/motor-falso"));
const conta2 = vi.hoisted(() => ({ dados: null as unknown, vezes: 0 }));
vi.mock("@/components/compartilhar/prateleira/montar-dados", () => ({ montarDadosDaPrateleira: () => { conta2.vezes++; return conta2.dados && structuredClone(conta2.dados); } }));
const folha = vi.hoisted(() => ({ props: null as null | Record<string, unknown>, salvar: vi.fn() }));
vi.mock("@/components/compartilhar/prateleira/folha", () => ({
  default: (p: Record<string, unknown>) => { folha.props = p; return <div data-testid="folha" />; },
  salvarAgora: folha.salvar,
}));

import RetroPrateleira from "@/components/compartilhar/RetroPrateleira";
import { _esquecerMotor } from "@/components/compartilhar/prateleira/carregar-motor";
import { alturaDaGrade, alturaDoBora, alturaDoPe, baseDoPe, baseSeguraDaTela, CHAVE_2027, destinoDoProximoPasso, geometriaDaCasca, peDaTela, type Pe } from "@/components/compartilhar/prateleira/casca";
import type { PropsDaFolha, Quadro, TelaDaRetro } from "@/components/compartilhar/prateleira/contrato";
import * as motorDeVerdade from "@/components/compartilhar/prateleira/motor/index.js";
import { ESPERA_DAS_IMAGENS_MS, ESPERA_DOS_DADOS_MS } from "@/components/compartilhar/prateleira/projetor";
import type { DadosDaPrateleira, MesDaPrateleira } from "@/components/compartilhar/prateleira/tipos";
import { ligarCanvasDeMentira } from "./helpers/canvas-de-mentira";
import { motor } from "./helpers/motor-falso";

/* ------------------------------------------------------------------ a pessoa */

const HABITO = "Tomar café <b>sem</b> \"açúcar\" & ler", NOME = "Zé 🦊 <b>Silva</b> & \"Cia\" do sobrenome comprido de sessenta letras";
const dias = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
const mes = (o: Partial<MesDaPrateleira> = {}): MesDaPrateleira => ({
  ano: 2026, mesIdx: 11, mes: "dezembro", diasNoMes: 31, poucoUso: false, dias: dias(22), diasComRegistro: 22, registros: 90, porSemana: [],
  financas: { lancamentos: 12, gastos: 10, entradas: 2, dias: dias(9), fechouNoAzul: true, pctQueSobrou: 12, mesesSeguidosNoAzul: 2 },
  treino: { diasDeTreino: 9, dias: dias(9) },
  rotina: { habitosFeitos: 22, habitoCampeao: { nome: HABITO, vezes: 22, dias: dias(22) }, diasComHabito: dias(22), habitos: [{ nome: HABITO, cor: "#2FA66A" }], marcasPorDia: {} },
  agua: null, leitura: null, foco: null, dieta: null, limites: null, limitesNomes: null, sono: null, ritual: null, mesAnterior: null,
  valores: { entrou: 5000, saiu: 4400, sobrou: 600 },
  ...o,
});
const pessoa = (o: Partial<MesDaPrateleira> = {}, nome: string | null = NOME): DadosDaPrateleira => ({ nome, mes: mes(o), ano: null });
const CHEIA = pessoa(), TELAS_DA_CHEIA = ["abertura", "financas", "habito", "treino", "resumo", "meu2027"];
const POUCO = pessoa({ poucoUso: true, treino: null, rotina: null, valores: null });
const NOVEMBRO = pessoa({ mesIdx: 10, mes: "novembro", diasNoMes: 30 });

/* ------------------------------------------------------------------ ajudantes */

/** em passos curtos: dentro de um `act` o React só aplica as mudanças no fim, e a tela de verdade aplica na hora */
const passar = async (ms: number) => { for (let t = 0; t < ms; t += 50) await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(50, ms - t)); }); };
const cheia = () => screen.queryByTestId("retro-prateleira");
const attr = (k: string) => screen.getByTestId("retro-prateleira").getAttribute(k);
const telaAtual = () => attr("data-tela-atual");
const de = (nome: string) => eventos.filter((e) => e.nome === nome).map((e) => e.dados);

type Props = Partial<React.ComponentProps<typeof RetroPrateleira>>;
const ler = () => undefined;
const montar = (o: Props = {}) => {
  const p = { ler, ano: 2026, mesIdx: 11, onClose: vi.fn(), onProximoPasso: vi.fn(), reserva: <div data-testid="hoje" />, agora: new Date(2027, 0, 2, 10), ...o };
  const r = render(<RetroPrateleira {...p} />);
  return { ...p, ...r, mudar: (q: Props) => r.rerender(<RetroPrateleira {...p} {...q} />) };
};
const abrir = async (dados: DadosDaPrateleira | null = CHEIA, o: Props = {}) => {
  conta2.dados = dados;
  const r = montar(o);
  await passar(30);
  return r;
};
/** o dedo (o jsdom não tem PointerEvent com coordenada: um MouseEvent com o nome certo) */
const dedo = (tipo: "pointerdown" | "pointerup" | "pointercancel", x: number, y = 400) => {
  const alvo = screen.getByTestId("retro-toque");
  alvo.getBoundingClientRect = () => ({ left: 0, top: 0, width: 390, height: 844, right: 390, bottom: 844, x: 0, y: 0, toJSON: () => ({}) });
  const e = new MouseEvent(tipo, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
  Object.defineProperty(e, "pointerType", { value: "touch" });
  fireEvent(alvo, e);
};
const tocar = (x = 300) => { dedo("pointerdown", x); dedo("pointerup", x); };
const tecla = (key: string) => fireEvent.keyDown(window, { key });
const irAte = async (id: string) => { for (let i = 0; i < 12 && telaAtual() !== id; i++) { tecla("ArrowRight"); await passar(20); } expect(telaAtual()).toBe(id); };
const clicar = (testid: string) => fireEvent.click(screen.getByTestId(testid));
/** o "Agora não" de quem leu a tela: antes de 0,8 s ele é toque repetido e não vale */
const agoraNao = async () => { await passar(800); clicar("retro-2027-agora-nao"); await passar(20); };
/** o que o motor recebeu no último quadro da tela (o canvas de 1 ponto é a conta adiantada da próxima, que ninguém vê) */
let desenhar: ReturnType<typeof vi.spyOn>;
const desenhos = (vista = true) => desenhar.mock.calls.filter(([c]) => (c as CanvasRenderingContext2D).canvas.width > 1 === vista);
const quadro = (): Quadro => desenhos().at(-1)![2] as Quadro;
const quadrosEm = async (ms: number) => { const antes = desenhos().length; await passar(ms); return desenhos().length - antes; };
const noFundo = (sim: boolean) => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (sim ? "hidden" : "visible") });
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
};

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear(); _esquecerMotor(); eventos.length = 0; app.ouvintes.length = 0;
  movimento.reduzir = false; conta.user = { id: "u1", user_metadata: {} }; conta2.vezes = 0; folha.props = null;
  nota.pedir.mockClear(); relogioDoAparelho.cor.mockClear(); aviso.erro.mockClear();
  folha.salvar.mockReset().mockResolvedValue({ acao: "salvar", midia: "imagem", resultado: "downloaded" });
  window.innerWidth = 390; window.innerHeight = 844;
  ligarCanvasDeMentira();
  desenhar = vi.spyOn(motor, "desenhar");
  vi.stubGlobal("fetch", async () => { throw new Error("sem rede"); });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); delete (document as unknown as { visibilityState?: unknown }).visibilityState; });

/* ------------------------------------------------------------------ */

describe("1. abrir", () => {
  it("fria, pela notificação: espera com o X; os dados chegam e a abertura segura a sequência até a conta terminar de carregar", async () => {
    conta2.dados = null;
    const { mudar } = montar({ chegando: true });
    await passar(1500);
    expect(screen.getByTestId("retro-prateleira-espera")).toBeTruthy();
    expect(screen.getByTestId("retro-fechar")).toBeTruthy();
    expect(screen.queryByTestId("hoje")).toBeNull();
    // chegou uma parte: só Finanças
    conta2.dados = pessoa({ treino: null, rotina: null });
    mudar({ chegando: true, ler: () => null });
    await passar(3000); // mais que a abertura inteira
    expect([telaAtual(), attr("data-telas")]).toEqual(["abertura", "4"]);
    expect(de("wrapped_cards")).toHaveLength(0);
    // chegou o resto: a mesma tela, o roteiro inteiro, e agora anda
    conta2.dados = CHEIA;
    mudar({ chegando: false, ler: () => 0 });
    await passar(50);
    expect(attr("data-telas")).toBe("6");
    expect(de("wrapped_cards")).toEqual([expect.objectContaining({ cards: TELAS_DA_CHEIA.join(","), n: 6, areas: 3, pouco_dado: false, financas: "azul", versao: "prateleira", month: "Dezembro" })]);
    expect(de("wrapped_tela").map((d) => d.id)).toEqual(["abertura", "financas"]);
  });
  it("a conta que não termina de chegar não prende ninguém: a abertura passa sozinha em 5 s", async () => {
    await abrir(CHEIA, { chegando: true });
    await passar(ESPERA_DOS_DADOS_MS - 200);
    expect(telaAtual()).toBe("abertura");
    await passar(400);
    expect(telaAtual()).toBe("financas");
    expect(de("wrapped_cards")).toHaveLength(1);
  });
  it("mês sem registro: a retrospectiva de hoje; ainda carregando, só depois de 8 s", async () => {
    await abrir(null);
    expect(screen.getByTestId("hoje")).toBeTruthy();
    cleanup();
    await abrir(null, { chegando: true });
    await passar(7900);
    expect(screen.queryByTestId("hoje")).toBeNull();
    await passar(200);
    expect(screen.getByTestId("hoje")).toBeTruthy();
    expect(eventos).toEqual([]);
  });
  it("o store muda com ela aberta: depois de carregada, a conta não é refeita; carregando, o mesmo conteúdo não recomeça nada", async () => {
    const a = await abrir(CHEIA, { chegando: true });
    await passar(200);
    const ms = quadro().ms, vezes = conta2.vezes, os = desenhar.mock.calls.at(-1)![1];
    a.mudar({ chegando: true, ler: () => 1 });
    await passar(16);
    expect(desenhar.mock.calls.at(-1)![1]).toBe(os); // o mesmo objeto: as imagens não são pedidas de novo
    expect(conta2.vezes).toBe(vezes + 1);
    expect(quadro().ms - ms).toBeGreaterThan(0);
    expect(quadro().ms - ms).toBeLessThan(100);
    a.mudar({ chegando: false, ler: () => 2 });
    await passar(16);
    const fechada = conta2.vezes;
    conta2.dados = POUCO;
    for (let i = 0; i < 5; i++) { a.mudar({ chegando: false, ler: () => i }); await passar(16); }
    expect(conta2.vezes).toBe(fechada);
    expect(attr("data-telas")).toBe("6");
    expect(de("wrapped_tela")).toHaveLength(1);
    expect(de("wrapped_cards")).toHaveLength(1);
  });
  it("as imagens: abre com as da 1ª tela, a 2ª junto, o resto na ordem; as figuras de 2027 só quando ela chega no resumo", async () => {
    const pedidos: string[] = [];
    vi.spyOn(motor, "preparar").mockImplementation(async (ids) => { pedidos.push(...ids); });
    await abrir();
    await passar(500);
    expect(pedidos).toEqual(["abertura", "financas", "habito", "treino", "resumo"]);
    await irAte("treino");
    expect(pedidos).not.toContain("meu2027");
    await irAte("resumo");
    expect(pedidos.filter((x) => x === "meu2027")).toHaveLength(1);
    expect(new Set(pedidos).size).toBe(pedidos.length);
  });
  it("imagem atrasada: a frase entra e o objeto espera por ela, no máximo 4 s; a da 1ª tela segura a abertura por no máximo 3 s", async () => {
    const soltar: Record<string, () => void> = {};
    vi.spyOn(motor, "preparar").mockImplementation(([id]) => new Promise((ok) => { soltar[id] = ok; }));
    await abrir();
    await passar(2900);
    expect(screen.getByTestId("retro-prateleira-espera")).toBeTruthy();
    await passar(200);
    expect(telaAtual()).toBe("abertura");
    await passar(1000);
    expect(quadro().ms).toBeLessThanOrEqual(400); // parada antes da 1ª queda
    await act(async () => { soltar.abertura(); });
    await passar(300);
    expect(quadro().ms).toBeGreaterThan(600);
    tecla("ArrowRight");
    await passar(ESPERA_DAS_IMAGENS_MS);
    expect([telaAtual(), quadro().ms <= 400]).toEqual(["financas", true]);
    await passar(700);
    expect(quadro().ms).toBeGreaterThan(600); // desistiu de esperar
  });
  it("nem o motor embutido desenha: fica a de hoje", async () => {
    desenhar.mockImplementation(() => { throw new Error("quebrou"); });
    await abrir();
    expect(screen.getByTestId("hoje")).toBeTruthy();
  });
});

describe("2. o relógio", () => {
  it("passa sozinha até o resumo, que é a chegada: ele não passa, e em repouso não pede mais quadro nenhum", async () => {
    await abrir();
    await passar(1800 + 4500 * 3 + 300);
    expect(telaAtual()).toBe("resumo");
    expect(de("wrapped_auto_avancou").map((d) => d.de)).toEqual(["abertura", "financas", "habito", "treino"]);
    expect(await quadrosEm(1000)).toBeGreaterThan(0); // as caídas dele
    await passar(5000);
    const rAF = vi.spyOn(window, "requestAnimationFrame");
    expect(await quadrosEm(60_000)).toBe(0);
    expect(rAF).not.toHaveBeenCalled();
    expect(telaAtual()).toBe("resumo");
  });
  it("em repouso no meio da sequência só a barrinha anda: o motor não redesenha", async () => {
    await abrir();
    await irAte("financas");
    await passar(1000); // o motor falso assenta em 600 ms
    const barra = () => screen.getByTestId("retro-barras").children[1].firstElementChild!.getAttribute("style");
    const antes = barra();
    expect(await quadrosEm(1000)).toBe(0);
    expect(barra()).not.toBe(antes);
  });
  it("parada, faz uma vez só a conta da próxima, fora da tela; se a próxima não desenha, esta continua de pé", async () => {
    const adiantadas = () => desenhos(false).map((c) => (c[2] as Quadro).tela);
    await abrir();
    await irAte("financas");
    expect(adiantadas()).toEqual([]); // com a tela mexendo, nada a mais
    await passar(1000);
    expect(adiantadas()).toEqual(["habito"]);
    expect(desenhos(false)[0][2]).toMatchObject({ largura: quadro().largura, altura: quadro().altura, topoSeguro: quadro().topoSeguro });
    tecla("ArrowRight");
    await passar(30);
    expect([telaAtual(), quadro().baseSegura]).toEqual(["habito", (desenhos(false)[0][2] as Quadro).baseSegura]); // a mesma medida: a conta serve
    desenhar.mockImplementation((...a: unknown[]) => { if ((a[0] as CanvasRenderingContext2D).canvas.width === 1) throw new Error("quebrou"); return { emRepouso: (a[2] as Quadro).ms > 600 }; });
    await passar(1000);
    expect([telaAtual(), adiantadas(), screen.queryByTestId("hoje")]).toEqual(["habito", ["habito", "treino"], null]);
  });
  it("segurar pausa (e conta), soltar continua do mesmo instante", async () => {
    await abrir();
    await irAte("financas");
    await passar(300);
    dedo("pointerdown", 300);
    await passar(10_000);
    expect([telaAtual(), attr("data-pausado")]).toEqual(["financas", "sim"]);
    expect(de("wrapped_pausou")).toEqual([expect.objectContaining({ card: "financas", i: 1, versao: "prateleira" })]);
    dedo("pointerup", 300);
    await passar(30);
    expect([telaAtual(), attr("data-pausado")]).toEqual(["financas", "nao"]);
    expect(quadro().ms).toBeLessThan(500);
  });
  it("app no fundo: para de vez, e volta de onde estava (pela página e pelo aviso do aparelho)", async () => {
    await abrir();
    await irAte("financas");
    await passar(200);
    for (const [ir, voltar] of [[() => noFundo(true), () => noFundo(false)], [() => act(() => app.ouvintes[0]({ isActive: false })), () => act(() => app.ouvintes[0]({ isActive: true }))]]) {
      ir();
      const ms = quadro().ms;
      expect(await quadrosEm(30_000)).toBe(0);
      expect(telaAtual()).toBe("financas");
      voltar();
      await passar(50);
      expect(quadro().ms - ms).toBeLessThan(150);
    }
  });
  it("o aparelho engasgou 0,7 s: a animação continua de onde estava, não pula", async () => {
    await abrir();
    await irAte("financas");
    const pedidos: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => pedidos.push(f));
    await passar(50);
    const ms = quadro().ms;
    act(() => pedidos.at(-1)!(performance.now() + 700));
    expect(quadro().ms - ms).toBeGreaterThan(0);
    expect(quadro().ms - ms).toBeLessThanOrEqual(100);
  });
  it("movimento reduzido: cada tela já aparece pronta, uma vez só, e a sequência continua andando", async () => {
    movimento.reduzir = true;
    const vibrar = vi.fn(); Object.defineProperty(navigator, "vibrate", { configurable: true, value: vibrar });
    await abrir();
    await irAte("financas");
    expect(quadro().ms).toBe(4500);
    expect(await quadrosEm(1000)).toBe(0);
    await passar(3600);
    expect(telaAtual()).toBe("habito");
    expect(vibrar).not.toHaveBeenCalled();
    delete (navigator as unknown as { vibrate?: unknown }).vibrate;
  });
  it("cada objeto que encosta na tábua dá um toquinho; dois quase juntos, um só", async () => {
    const vibrar = vi.fn(); Object.defineProperty(navigator, "vibrate", { configurable: true, value: vibrar });
    vi.spyOn(motor, "batidas").mockReturnValue([600, 630, 660, 900]);
    await abrir();
    await passar(1500);
    expect(vibrar.mock.calls).toEqual([[8], [8]]);
    delete (navigator as unknown as { vibrate?: unknown }).vibrate;
  });
  it("o relógio do aparelho acompanha a parede: escuro na clara, claro na escura; ao sair, volta ao do app", async () => {
    await abrir(pessoa({ treino: null, sono: { noitesNaMeta: dias(12) } }));
    expect(relogioDoAparelho.cor).toHaveBeenLastCalledWith("light");
    await irAte("sono");
    expect(relogioDoAparelho.cor).toHaveBeenLastCalledWith("dark");
    cleanup();
    expect(relogioDoAparelho.cor).toHaveBeenLastCalledWith("light");
  });
});

describe("3. o dedo e as teclas", () => {
  it("à direita avança, no terço esquerdo volta; passado 1,2 s, o 1º toque à esquerda recomeça a tela e o 2º volta", async () => {
    await abrir();
    tocar(300); await passar(20);
    expect(telaAtual()).toBe("financas");
    tocar(300); await passar(20);
    expect(telaAtual()).toBe("habito");
    await passar(1500);
    tocar(60); await passar(16);
    expect(telaAtual()).toBe("habito");
    expect(quadro().ms).toBeLessThan(50);
    await passar(1500);
    tocar(60); await passar(16);
    expect(telaAtual()).toBe("financas");
    // voltar não conta a tela de novo
    expect(de("wrapped_tela").map((d) => [d.id, d.como])).toEqual([["abertura", "inicio"], ["financas", "toque"], ["habito", "toque"]]);
  });
  it("na última tela o toque à direita não faz nada (novembro acaba no resumo)", async () => {
    await abrir(NOVEMBRO, { mesIdx: 10 });
    await irAte("resumo");
    tocar(300); await passar(100);
    expect([telaAtual(), attr("data-tela-i"), attr("data-telas")]).toEqual(["resumo", "4", "5"]);
  });
  it("deslizar pra baixo fecha; de lado ou curto, não", async () => {
    const { onClose } = await abrir();
    dedo("pointerdown", 200, 300); dedo("pointerup", 330, 320); await passar(400);
    dedo("pointerdown", 200, 300); dedo("pointerup", 200, 360); await passar(400);
    expect(onClose).not.toHaveBeenCalled();
    dedo("pointerdown", 200, 300); dedo("pointerup", 210, 460); await passar(400);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(telaAtual()).toBe("abertura");
  });
  it("gesto que o aparelho cancela não vira toque nem fica pausado", async () => {
    await abrir();
    dedo("pointerdown", 300); dedo("pointercancel", 300);
    await passar(20);
    expect([telaAtual(), attr("data-pausado")]).toEqual(["abertura", "nao"]);
  });
  it("setas andam, Esc fecha", async () => {
    const { onClose } = await abrir();
    tecla("ArrowRight"); await passar(20); tecla("ArrowRight"); await passar(20); tecla("ArrowLeft"); await passar(20);
    expect(telaAtual()).toBe("financas");
    tecla("Escape"); await passar(400);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("4. o pé de cada tela", () => {
  it("abertura sem botão; tela de área com Postar; resumo com Salvar e Postar do mesmo tamanho, e o Montar meu 2027 menor", async () => {
    await abrir();
    expect(screen.queryByTestId("retro-pe")).toBeNull();
    await irAte("financas");
    expect(screen.getByTestId("retro-postar").textContent).toContain("Postar");
    expect(screen.queryByTestId("retro-salvar")).toBeNull();
    await irAte("resumo");
    const salvar = screen.getByTestId("retro-salvar"), postar = screen.getByTestId("retro-postar"), montarBotao = screen.getByTestId("retro-montar");
    expect([salvar.getAttribute("style"), salvar.className]).toEqual([postar.getAttribute("style"), postar.className]);
    expect(salvar.parentElement).toBe(postar.parentElement);
    expect(montarBotao.textContent).toContain("Montar meu 2027");
    expect(parseInt(montarBotao.style.height)).toBeLessThan(parseInt(salvar.style.height));
    clicar("retro-montar"); await passar(20);
    expect(telaAtual()).toBe("meu2027");
    expect(de("wrapped_tela").at(-1)).toMatchObject({ id: "meu2027", como: "botao" });
  });
  it("fora de dezembro não há Montar meu ano; sem dinheiro no mês não há interruptor", async () => {
    await abrir(NOVEMBRO, { mesIdx: 10 });
    await irAte("resumo");
    expect([!!screen.queryByTestId("retro-montar"), !!screen.queryByTestId("retro-valores")]).toEqual([false, true]);
    cleanup();
    await abrir(POUCO);
    await irAte("resumo");
    expect([!!screen.queryByTestId("retro-montar"), !!screen.queryByTestId("retro-valores")]).toEqual([true, false]);
  });
  it("quem tem o ano: o resumo não passa sozinho e mostra Ver meu 2026; a do ano passa sozinha pra meu2027", async () => {
    await abrir({ ...CHEIA, ano: { ano: 2026, diasComRegistro: 40, meses: [10, 11].map((mesIdx) => ({ mesIdx, mes: mesIdx === 10 ? "novembro" : "dezembro", diasComRegistro: 20, dados: mes({ mesIdx }) })) } });
    await irAte("resumo");
    await passar(12000);
    expect(telaAtual()).toBe("resumo");
    expect(screen.queryByTestId("retro-montar")).toBeNull();
    const verAno = screen.getByTestId("retro-ver-ano");
    expect(verAno.textContent).toContain("Ver meu 2026");
    expect(parseInt(verAno.style.height)).toBeLessThan(parseInt(screen.getByTestId("retro-salvar").style.height));
    clicar("retro-ver-ano"); await passar(20);
    expect(telaAtual()).toBe("ano");
    expect(de("wrapped_tela").at(-1)).toMatchObject({ id: "ano", como: "botao" });
    expect(screen.getByTestId("retro-postar").textContent).toContain("Postar");
    // pediu pra ver: 3 s a mais que os 4,5 s da tela, e a barrinha acompanha
    await passar(6000);
    expect(telaAtual()).toBe("ano");
    await passar(2000);
    expect(telaAtual()).toBe("meu2027");
    // chegando pelo toque, o tempo de sempre
    tecla("ArrowLeft"); await passar(20); tecla("ArrowLeft"); await passar(20);
    expect(telaAtual()).toBe("resumo");
    tecla("ArrowRight"); await passar(4300);
    expect(telaAtual()).toBe("ano");
    await passar(600);
    expect(telaAtual()).toBe("meu2027");
  });
  it("toque duplo: o 2º toque não aperta o botão que apareceu no mesmo lugar", async () => {
    await abrir({ ...CHEIA, ano: { ano: 2026, diasComRegistro: 40, meses: [10, 11].map((mesIdx) => ({ mesIdx, mes: mesIdx === 10 ? "novembro" : "dezembro", diasComRegistro: 20, dados: mes({ mesIdx }) })) } });
    await irAte("resumo");
    clicar("retro-ver-ano"); await passar(200); clicar("retro-postar"); await passar(50);
    expect([telaAtual(), !!screen.queryByTestId("folha")]).toEqual(["ano", false]);
    await passar(250); clicar("retro-postar"); await passar(50); // o toque repetido mais devagar (0,5 s)
    expect(screen.queryByTestId("folha")).toBeNull();
    await passar(300); clicar("retro-postar"); await passar(50);
    expect(screen.queryByTestId("folha")).not.toBeNull();
    cleanup();
    const { onClose } = await abrir();
    await irAte("resumo");
    clicar("retro-montar"); await passar(200); clicar("retro-2027-agora-nao"); await passar(50);
    expect([telaAtual(), document.querySelectorAll("[data-desejo]").length > 0]).toEqual(["meu2027", true]);
    // (23/12) o toque repetido de quem está com pressa: no Simulador, 0,45 s depois, pulava a escolha do 2027
    await passar(450); clicar("retro-2027-agora-nao"); await passar(50);
    expect(document.querySelectorAll("[data-desejo]").length).toBeGreaterThan(0);
    await passar(100); clicar("retro-2027-agora-nao"); await passar(50);
    expect(document.querySelectorAll("[data-desejo]")).toHaveLength(0);
    // e o "Fechar" que nasce no lugar do "Agora não" também espera
    clicar("retro-2027-fechar"); await passar(400);
    expect(onClose).not.toHaveBeenCalled();
    await passar(400); clicar("retro-2027-fechar"); await passar(400);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it("as imagens ainda não chegaram e o relógio está parado: o botão responde do mesmo jeito", async () => {
    vi.spyOn(motor, "preparar").mockImplementation(([id]) => (id === "meu2027" ? new Promise<void>(() => undefined) : Promise.resolve()));
    await abrir();
    await irAte("resumo");
    clicar("retro-montar"); await passar(1500);
    expect(quadro().ms).toBeLessThanOrEqual(380);
    clicar("retro-2027-agora-nao"); await passar(50);
    expect(document.querySelectorAll("[data-desejo]")).toHaveLength(0);
  });
  it("o motor de verdade: depois do resumo, tudo que ainda vem tem botão pra chegar", () => {
    const com = (ano: boolean, o: Partial<MesDaPrateleira> = {}): DadosDaPrateleira => ({ ...pessoa(o), ano: ano ? { ano: 2026, diasComRegistro: 40, meses: [{ mesIdx: 10, mes: "novembro", diasComRegistro: 20, dados: mes({ mesIdx: 10 }) }, { mesIdx: 11, mes: "dezembro", diasComRegistro: 20, dados: mes() }] } : null });
    const segue = (d: DadosDaPrateleira) => { const r = motorDeVerdade.roteiro(d, {}) as TelaDaRetro[], k = r.findIndex((t) => t.id === "resumo"), pe = peDaTela(r, k); return [r.slice(k + 1).map((t) => t.id), pe.tipo === "resumo" ? pe.segue : "?"]; };
    expect(segue(com(true))).toEqual([["ano", "meu2027"], "ano"]);
    expect(segue(com(false))).toEqual([["meu2027"], "meu2027"]);
    expect(segue(com(true, { poucoUso: true }))).toEqual([["ano", "meu2027"], "ano"]);
    expect(segue(com(false, { mesIdx: 10, mes: "novembro" }))).toEqual([[], null]);
  });
  it("Mostrar valores em R$: nasce desligado, vale na hora, e uma abertura nova nasce desligada de novo", async () => {
    await abrir();
    await irAte("resumo");
    expect(screen.getByTestId("retro-valores").getAttribute("aria-checked")).toBe("false");
    expect(quadro().estado.valores).toBeFalsy();
    clicar("retro-valores"); await passar(20);
    expect(quadro().estado.valores).toBe(true);
    expect(de("wrapped_valores")).toEqual([expect.objectContaining({ ligado: true })]);
    cleanup();
    await abrir();
    await irAte("resumo");
    expect(screen.getByTestId("retro-valores").getAttribute("aria-checked")).toBe("false");
  });
});

describe("5. salvar e postar", () => {
  it("Salvar no resumo guarda a imagem dos Stories num toque, sem abrir a folha, e conta uma vez", async () => {
    let pronto = (_r: unknown) => {};
    folha.salvar.mockImplementation(() => new Promise((ok) => { pronto = ok; }));
    await abrir();
    await irAte("resumo");
    clicar("retro-salvar"); clicar("retro-salvar"); await passar(50);
    expect(folha.salvar).toHaveBeenCalledTimes(1);
    expect(folha.salvar.mock.calls[0][0]).toMatchObject({ tela: "resumo", formato: "story" });
    expect(screen.getByTestId("retro-salvar").textContent).toBe("Salvando…");
    clicar("retro-postar"); // com o salvar em curso, não abre a folha por cima
    expect(screen.queryByTestId("folha")).toBeNull();
    await act(async () => { pronto({ acao: "salvar", midia: "imagem", resultado: "downloaded" }); });
    expect(screen.getByTestId("retro-salvar").textContent).toBe(" Salvar");
    expect(de("wrapped_share")).toEqual([expect.objectContaining({ card: "resumo", acao: "salvar", midia: "imagem", resultado: "downloaded", valores: false, origem: "resumo", versao: "prateleira" })]);
    expect(aviso.erro).not.toHaveBeenCalled();
  });
  it("não deu pra salvar: avisa, e o botão volta", async () => {
    folha.salvar.mockRejectedValueOnce(new Error("x")).mockResolvedValueOnce({ acao: "salvar", midia: "imagem", resultado: "failed" });
    await abrir();
    await irAte("resumo");
    clicar("retro-salvar"); await passar(20);
    clicar("retro-salvar"); await passar(20);
    expect(aviso.erro.mock.calls).toEqual([["Não deu pra salvar agora. Tenta de novo."], ["Não deu pra salvar agora. Tenta de novo."]]);
    expect(screen.getByTestId("retro-salvar").hasAttribute("disabled")).toBe(false);
  });
  it("Postar abre a folha da tela de agora, com a sequência parada; Esc e setas são dela; fechar continua de onde estava", async () => {
    const { onClose } = await abrir();
    await irAte("habito");
    await passar(400);
    clicar("retro-postar"); await passar(50);
    const p = folha.props as unknown as PropsDaFolha;
    expect([p.tela, p.origem, p.largura, p.alturaTela, p.reduzir]).toEqual(["habito", "tela", 390, 844, false]);
    expect(de("wrapped_compartilhar_aberto")).toEqual([expect.objectContaining({ card: "habito", i: 2, origem: "tela", versao: "prateleira" })]);
    tecla("Escape"); tecla("ArrowRight");
    await passar(20_000);
    expect(telaAtual()).toBe("habito");
    expect(onClose).not.toHaveBeenCalled();
    act(() => p.onEstado({ frase: { habito: 2 } })); await passar(20);
    expect(quadro().estado.frase).toEqual({ habito: 2 });
    act(() => p.onResultado({ acao: "postar", midia: "video", resultado: "shared" }));
    expect(de("wrapped_share")).toEqual([expect.objectContaining({ card: "habito", acao: "postar", midia: "video", resultado: "shared", origem: "tela" })]);
    act(() => p.onFechar()); await passar(50);
    expect([!!screen.queryByTestId("folha"), attr("data-pausado")]).toEqual([false, "nao"]);
    await passar(4300);
    expect(telaAtual()).toBe("treino");
  });
  it("toque duplo no X da folha fecha só a folha; o X da retrospectiva volta a valer logo depois", async () => {
    const { onClose } = await abrir();
    await irAte("habito");
    await passar(400); clicar("retro-postar"); await passar(50);
    act(() => (folha.props as unknown as PropsDaFolha).onFechar()); await passar(100);
    clicar("retro-fechar"); tocar(370); await passar(350); // no X, ou logo abaixo dele: nem fecha nem passa de tela
    expect(screen.queryByTestId("folha")).toBeNull();
    expect([telaAtual(), (onClose as ReturnType<typeof vi.fn>).mock.calls.length]).toEqual(["habito", 0]);
    await passar(100); clicar("retro-fechar"); await passar(400);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("6. a meu2027", () => {
  const opcoes = () => [...document.querySelectorAll<HTMLButtonElement>("[data-desejo]")];
  const opcao = (id: string) => opcoes().find((b) => b.dataset.desejo === id)!;
  const marcadas = () => opcoes().filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.dataset.desejo);
  const guardadas = () => JSON.parse(localStorage.getItem(CHAVE_2027) ?? "null");
  const chegar = async (dados = CHEIA, o: Props = {}) => { const r = await abrir(dados, o); await irAte("meu2027"); await passar(700); return r; };

  it("cada toque põe uma coisa na prateleira na hora do toque; tocar de novo tira; tocar no meio da tela não faz nada", async () => {
    await chegar();
    expect(screen.queryByTestId("retro-papel")).toBeNull();
    fireEvent.click(opcao("viajar")); await passar(500);
    fireEvent.click(opcao("ler")); await passar(20);
    const { escolhas, escolhidoEm } = quadro().estado;
    expect(escolhas).toEqual(["viajar", "ler"]);
    expect(escolhidoEm!.ler - escolhidoEm!.viajar).toBeGreaterThanOrEqual(480);
    expect(escolhidoEm!.ler).toBeLessThanOrEqual(quadro().ms);
    const papel = screen.getByTestId("retro-papel"), postar = screen.getByTestId("retro-postar");
    expect([papel.getAttribute("style"), papel.className]).toEqual([postar.getAttribute("style"), postar.className]);
    fireEvent.click(opcao("viajar")); await passar(20);
    expect([marcadas(), Object.keys(quadro().estado.escolhidoEm!), guardadas().escolhas]).toEqual([["ler"], ["ler"], ["ler"]]);
    tocar(200); await passar(30_000);
    expect(telaAtual()).toBe("meu2027");
    tocar(20); await passar(20); // a beirada esquerda volta
    expect(telaAtual()).toBe("resumo");
  });
  it("cabem 5: as outras ficam apagadas e não entram, mas dá pra tirar uma e pôr outra", async () => {
    await chegar();
    const ids = opcoes().map((b) => b.dataset.desejo!);
    for (const id of ids.slice(0, 7)) fireEvent.click(opcao(id));
    expect(marcadas()).toEqual(ids.slice(0, 5));
    expect([opcao(ids[5]).getAttribute("aria-disabled"), opcao(ids[0]).getAttribute("aria-disabled")]).toEqual(["true", null]);
    fireEvent.click(opcao(ids[0])); fireEvent.click(opcao(ids[6]));
    expect(marcadas()).toEqual([...ids.slice(1, 5), ids[6]]);
  });
  it("Sortear: 3 coisas no lugar das que estavam, uma queda a cada 420 ms, nunca as da vez anterior", async () => {
    const sortear = vi.spyOn(motor, "sortear");
    await chegar();
    fireEvent.click(opcao("calma")); await passar(300);
    clicar("retro-2027-sortear"); await passar(20);
    const um = quadro().estado;
    expect(um.escolhas).toEqual(["dinheiro", "viajar", "ler"]);
    const quando = um.escolhas!.map((id) => um.escolhidoEm![id]);
    expect(quando.map((v) => v - quando[0])).toEqual([0, 420, 840]);
    expect(quando[0]).toBeLessThanOrEqual(quadro().ms);
    expect(sortear.mock.calls.at(-1)![0].fora).toEqual(["calma"]);
    clicar("retro-2027-sortear"); await passar(20);
    expect(sortear.mock.calls.at(-1)![0].fora).toEqual(["dinheiro", "viajar", "ler"]);
    expect(marcadas()).toEqual(["treinar", "agua", "dormir"]);
    // é o 1º da grade, do tamanho das figuras
    const b = screen.getByTestId("retro-2027-sortear");
    expect(b.parentElement!.firstElementChild).toBe(b);
    expect(b.style.height).toBe(opcao("calma").style.height);
  });
  it("motor que não sorteia: sem o botão; com movimento reduzido, tudo já no lugar", async () => {
    vi.spyOn(motor, "sortear").mockReturnValue([]);
    await chegar();
    expect(screen.queryByTestId("retro-2027-sortear")).toBeNull();
    cleanup(); vi.mocked(motor.sortear!).mockRestore(); movimento.reduzir = true;
    await chegar();
    clicar("retro-2027-sortear"); await passar(20);
    expect(Object.values(quadro().estado.escolhidoEm!).every((v) => v < 0)).toBe(true);
  });
  it("o evento diz como ela montou: sorteio enquanto a prateleira é a do sorteio, escolha se ela mexeu — também depois de reabrir", async () => {
    await chegar();
    clicar("retro-2027-sortear"); await passar(20);
    clicar("retro-papel"); await passar(20);
    expect(folha.salvar.mock.calls[0][0]).toMatchObject({ tela: "meu2027", formato: "papel" });
    expect(de("wrapped_share").at(-1)).toMatchObject({ card: "meu2027", escolhas: "dinheiro,viajar,ler", jeito: "sorteio" });
    cleanup();
    await chegar();
    clicar("retro-postar"); await passar(20);
    act(() => (folha.props as unknown as PropsDaFolha).onResultado({ acao: "postar", midia: "video", resultado: "shared" }));
    expect(de("wrapped_share").at(-1)).toMatchObject({ escolhas: "dinheiro,viajar,ler", jeito: "sorteio" });
    act(() => (folha.props as unknown as PropsDaFolha).onFechar());
    cleanup();
    await chegar();
    fireEvent.click(opcao("calma")); clicar("retro-papel"); await passar(20);
    expect(de("wrapped_share").at(-1)).toMatchObject({ escolhas: "dinheiro,viajar,ler,calma", jeito: "escolha" });
    cleanup();
    expect(de("wrapped_fechou").map((d) => [d.escolhas, d.sorteios])).toEqual([[3, 1], [3, 0], [4, 0]]);
  });
  it("salvou ou disse 'Agora não': Bora começar?, com a 1ª escolha que tem módulo; se não deu certo, continua escolhendo", async () => {
    folha.salvar.mockResolvedValueOnce({ acao: "salvar", midia: "imagem", resultado: "cancelled" });
    const r = await chegar();
    fireEvent.click(opcao("viajar")); fireEvent.click(opcao("treinar"));
    clicar("retro-papel"); await passar(20);
    expect(screen.queryByTestId("retro-comecar")).toBeNull();
    clicar("retro-papel"); await passar(20);
    expect(screen.getByTestId("retro-comecar").textContent).toContain("Treinar"); // "viajar" não tem módulo no motor falso
    clicar("retro-comecar"); await passar(600); // o 2º toque em "Papel de parede" cai aqui: não pode sair pro módulo
    expect(r.onProximoPasso).not.toHaveBeenCalled();
    await passar(200); clicar("retro-comecar"); await passar(400);
    expect(r.onProximoPasso).toHaveBeenCalledWith("/treino");
    expect(de("wrapped_proximo_passo")).toEqual([expect.objectContaining({ destino: "/treino", card: "meu2027", escolha: "treinar", versao: "prateleira" })]);
    expect(de("wrapped_fechou")).toEqual([]); // sai com a página
    r.unmount();
    expect(de("wrapped_fechou")).toEqual([expect.objectContaining({ como: "proximo", chegou_ao_fim: true })]);
    expect(nota.pedir).not.toHaveBeenCalled(); // foi fazer algo: não é hora da nota
  });
  it("voltou do Bora começar? pro resumo e entrou de novo: a grade, com o que ela já tinha escolhido", async () => {
    await chegar();
    fireEvent.click(opcao("ler")); await agoraNao();
    expect(opcoes()).toHaveLength(0);
    tecla("ArrowLeft"); await passar(20);
    clicar("retro-montar"); await passar(20);
    expect([telaAtual(), marcadas()]).toEqual(["meu2027", ["ler"]]);
  });
  it("o texto do botão vem do motor, quando ele manda", async () => {
    vi.spyOn(motor, "desejos").mockReturnValue([{ id: "unha", rotulo: "Unha", rota: "/beleza", comeco: "Marcar a unha" }]);
    await chegar();
    fireEvent.click(opcao("unha")); await agoraNao();
    expect(screen.getByTestId("retro-comecar").textContent).toBe("Marcar a unha ");
  });
  it("sem escolha com módulo (ou módulo que este app não tem): Registrar algo hoje, no módulo que ela mais usa", async () => {
    vi.spyOn(motor, "desejos").mockReturnValue([{ id: "a", rotulo: "a", rota: null }, { id: "b", rotulo: "b", rota: "/modulo-de-2028" }]);
    const r = await chegar();
    fireEvent.click(opcao("a")); fireEvent.click(opcao("b")); await agoraNao();
    expect(screen.queryByTestId("retro-comecar")).toBeNull();
    clicar("retro-proximo-passo"); await passar(400);
    expect(r.onProximoPasso).not.toHaveBeenCalled(); // toque repetido
    await passar(400); clicar("retro-proximo-passo"); await passar(400);
    expect(r.onProximoPasso).toHaveBeenCalledWith("/rotina");
    expect(destinoDoProximoPasso(mes({ rotina: null, financas: null, treino: null }))).toBe("/home");
  });
  it("reabre com a prateleira montada e os objetos já no lugar; outra conta no mesmo aparelho começa vazia; lixo guardado não quebra", async () => {
    await chegar();
    fireEvent.click(opcao("ler")); fireEvent.click(opcao("pet"));
    cleanup();
    await chegar();
    expect(marcadas()).toEqual(["ler", "pet"]);
    expect(Object.values(quadro().estado.escolhidoEm!).every((v) => v < 0)).toBe(true);
    cleanup();
    conta.user = { id: "u2", user_metadata: {} };
    await chegar();
    expect(marcadas()).toEqual([]);
    for (const lixo of ["{", "null", "7", JSON.stringify({ conta: "u2", escolhas: "ler" }), JSON.stringify({ conta: "u2", escolhas: ["nao-existe", "ler", "ler", 7, null] })]) {
      cleanup();
      localStorage.setItem(CHAVE_2027, lixo);
      await chegar();
      expect(marcadas(), lixo).toEqual(lixo.includes("nao-existe") ? ["ler"] : []);
    }
  });
});

describe("7. fechar", () => {
  it("a nota da loja: só depois de fechar, dizendo se ela chegou ao fim (o resumo já é o fim)", async () => {
    for (const [ate, fim] of [["treino", false], ["resumo", true], ["meu2027", true]] as const) {
      const ordem: string[] = [];
      nota.pedir.mockReset().mockImplementation((viu: boolean) => { ordem.push(`nota:${viu}`); });
      await abrir(CHEIA, { onClose: () => { ordem.push("fechou"); } });
      await irAte(ate);
      expect(ordem).toEqual([]);
      clicar("retro-fechar"); await passar(400);
      expect(ordem, ate).toEqual(["fechou", `nota:${fim}`]);
      cleanup();
    }
  });
  it("wrapped_fechou sai uma vez, com até onde ela foi e como saiu; tocar duas vezes no X fecha uma", async () => {
    const { onClose, unmount } = await abrir();
    await irAte("habito");
    clicar("retro-fechar"); clicar("retro-fechar"); await passar(400);
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();
    expect(de("wrapped_fechou")).toEqual([expect.objectContaining({ vistos: 3, total: 6, chegou_ao_fim: false, como: "x", versao: "prateleira", month: "Dezembro" })]);
    expect(de("wrapped_fechou")[0]).not.toHaveProperty("escolhas");
  });
  it("sair sem fechar (o voltar do aparelho tira a página): conta como 'saiu' e não pede nota", async () => {
    const { unmount } = await abrir();
    await irAte("resumo");
    unmount();
    expect(de("wrapped_fechou")).toEqual([expect.objectContaining({ como: "saiu", chegou_ao_fim: true })]);
    expect(nota.pedir).not.toHaveBeenCalled();
  });
  it("fechar e reabrir: começa do zero, na 1ª tela, com um evento de cada por abertura; não sobra nada rodando", async () => {
    for (let vez = 1; vez <= 2; vez++) {
      await abrir();
      expect([telaAtual(), attr("data-tela-i")]).toEqual(["abertura", "0"]);
      expect(quadro().ms).toBeLessThan(100);
      await irAte("habito");
      clicar("retro-fechar"); await passar(400);
      cleanup();
      expect(await quadrosEm(5000)).toBe(0);
      expect(app.ouvintes).toHaveLength(0);
      expect([de("wrapped_cards").length, de("wrapped_fechou").length, de("wrapped_tela").length]).toEqual([vez, vez, vez * 3]);
    }
  });
});

describe("8. o texto da pessoa", () => {
  it("aparece como texto (nunca como HTML) pra quem usa leitor de tela, e não sai em evento nenhum", async () => {
    await abrir();
    const rotulo = () => screen.getByTestId("retro-rotulo");
    expect(rotulo().textContent).toBe(`${NOME}, dezembro · 1 de 6`);
    await irAte("habito");
    expect(rotulo().textContent).toBe(`22 dias de ${HABITO} · 3 de 6`);
    expect(document.querySelector("b b, p b, script")).toBeNull();
    await passar(400); clicar("retro-postar"); await passar(20);
    act(() => (folha.props as unknown as PropsDaFolha).onResultado({ acao: "postar", midia: "imagem", resultado: "shared" }));
    act(() => (folha.props as unknown as PropsDaFolha).onFechar());
    await irAte("resumo");
    clicar("retro-valores"); clicar("retro-salvar"); await passar(20);
    await irAte("meu2027");
    clicar("retro-2027-sortear"); clicar("retro-papel"); await passar(900);
    clicar("retro-comecar"); await passar(400);
    cleanup();
    expect(new Set(eventos.map((e) => e.nome))).toEqual(new Set(["wrapped_tela", "wrapped_cards", "wrapped_compartilhar_aberto", "wrapped_share", "wrapped_valores", "wrapped_proximo_passo", "wrapped_fechou"]));
    const tudo = JSON.stringify(eventos);
    for (const trecho of ["Zé", "Silva", "sobrenome", "café", "açúcar", "5000", "4400", "600"]) expect(tudo, trecho).not.toContain(trecho);
    for (const e of eventos) expect(e.dados.versao, e.nome).toBe("prateleira");
  });
});

describe("9. a casca: nada cobre nada", () => {
  // largura, altura, ilha, barra de gestos
  const TELAS: [number, number, number, number][] = [
    [320, 568, 0, 0], [360, 640, 24, 0], [360, 740, 32, 48], [375, 667, 20, 0], [390, 844, 47, 34], [393, 852, 59, 34], [412, 915, 36, 24], [430, 932, 59, 34], [768, 1024, 24, 20], [820, 1180, 24, 20], [1024, 768, 24, 20], [1440, 900, 0, 0],
  ];
  const PES: Pe[] = [{ tipo: "nada" }, { tipo: "postar" }, { tipo: "resumo", valores: true, segue: "meu2027" }, { tipo: "resumo", valores: true, segue: "ano" }, { tipo: "resumo", valores: false, segue: null }, { tipo: "escolhas" }];
  for (const [largura, altura, seguroTopo, seguroBase] of TELAS) it(`${largura} × ${altura}`, () => {
    const g = geometriaDaCasca({ largura, altura, seguroTopo, seguroBase });
    // no alto: as barras abaixo do relógio, e a frase abaixo delas
    expect(g.barrasTopo).toBeGreaterThanOrEqual(seguroTopo + 8);
    expect(g.topoSeguro).toBeGreaterThanOrEqual(g.barrasTopo + 3 + 7);
    // embaixo: o pé acima da barra de gestos, e o desenho acima do pé
    for (const pe of PES) {
      const altoDoPe = baseDoPe(g, pe) + alturaDoPe(g, pe);
      expect(baseDoPe(g, pe), pe.tipo).toBeGreaterThanOrEqual(seguroBase);
      expect(baseSeguraDaTela(g, pe), pe.tipo).toBeGreaterThanOrEqual(pe.tipo === "nada" ? g.botaoBase : altoDoPe + 8);
      // e sobra tela pro desenho: 6 décimos, ou 4 com a grade aberta
      expect((g.altura - g.topoSeguro - baseSeguraDaTela(g, pe)) / g.altura, pe.tipo).toBeGreaterThan(pe.tipo === "escolhas" ? 0.4 : 0.6);
    }
    expect(alturaDoBora(g)).toBeLessThanOrEqual(alturaDoPe(g, { tipo: "escolhas" }));
    // o dedo: nada menor que 40, e a grade cabe na coluna com um pedaço da fileira seguinte à mostra
    expect(Math.min(g.botaoAltura, g.botaoMenor, g.grade.largura, g.grade.altura)).toBeGreaterThanOrEqual(40);
    expect(4 * g.grade.largura + 3 * g.grade.vao + 2 * g.grade.margem).toBeLessThanOrEqual(g.coluna);
    expect(alturaDaGrade(g) % (g.grade.altura + g.grade.vao)).toBeGreaterThan(g.grade.altura * 0.3);
    // tela larga: uma coluna 9:16 no meio
    expect(g.coluna).toBe(largura / altura > 0.62 ? Math.round((altura * 9) / 16) : largura);
  });
  it("a tela usa essas contas: o motor recebe a faixa de cima e a de baixo de cada tela, em pontos, com a densidade do aparelho", async () => {
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 4 });
    await abrir();
    const g = geometriaDaCasca({ largura: 390, altura: 844 });
    expect([quadro().largura, quadro().altura, quadro().topoSeguro, quadro().baseSegura]).toEqual([390, 844, g.topoSeguro, g.botaoBase]);
    const canvas = document.querySelector("canvas")!;
    expect([canvas.width, canvas.height]).toEqual([1170, 2532]); // no máximo 3 pixels por ponto
    await irAte("resumo");
    const pe = screen.getByTestId("retro-pe");
    expect(quadro().baseSegura).toBe(parseInt(pe.style.bottom) + parseInt(pe.style.height) + 8);
    // o celular virou, ou a janela mudou: mede de novo e continua na mesma tela
    window.innerWidth = 820; window.innerHeight = 1180;
    act(() => { window.dispatchEvent(new Event("resize")); }); await passar(20);
    expect([telaAtual(), quadro().largura, quadro().altura]).toEqual(["resumo", 664, 1180]);
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 1 });
  });
  it("letra do aparelho grande: o texto que não cabe na caixa encolhe o pé inteiro junto, até caber", async () => {
    // o jsdom não mede texto: 10 pontos por letra, vezes o que o pé já encolheu, numa caixa de 100
    const letra = (e: Element) => Number((e.closest('[data-testid="retro-pe"]') as HTMLElement).style.getPropertyValue("--letra"));
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) { return this.hasAttribute("data-cabe") ? 100 : 0; });
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) { return this.hasAttribute("data-cabe") ? Math.ceil(this.textContent!.trim().length * 10 * letra(this)) : 0; });
    await abrir(POUCO);
    await irAte("resumo");
    expect(letra(screen.getByTestId("retro-salvar"))).toBeCloseTo((100 / 150) * 0.99, 2); // "Montar meu 2027"
    await irAte("meu2027");
    fireEvent.click(document.querySelector('[data-desejo="ler"]')!); await passar(20);
    for (const b of document.querySelectorAll("[data-cabe]")) expect(b.scrollWidth, b.textContent!).toBeLessThanOrEqual(100);
    expect(letra(screen.getByTestId("retro-papel"))).toBeCloseTo((100 / 240) * 0.99, 2); // "mais tempo com a família"
  });
  it("só ao avançar o motor sabe de onde ela veio (a passagem), e só no começo da tela", async () => {
    await abrir();
    await passar(900);
    const { baseSegura } = quadro();
    tecla("ArrowRight"); await passar(100);
    expect(quadro().anterior).toMatchObject({ tela: "abertura", baseSegura }); // com o espaço de baixo dela, não o da que entra
    expect(quadro().baseSegura).not.toBe(baseSegura);
    expect(quadro().anterior!.ms).toBeGreaterThan(850);
    await passar(600);
    expect(quadro().anterior).toBeUndefined();
    tecla("ArrowLeft"); await passar(50);
    expect([telaAtual(), quadro().anterior]).toEqual(["abertura", undefined]);
  });
  it("fecha pelo X em qualquer tela, com alvo de 44 × 44, e ele fica fora da área do toque", async () => {
    await abrir();
    const x = screen.getByTestId("retro-fechar");
    expect([x.style.width, x.style.height, x.getAttribute("aria-label")]).toEqual(["44px", "44px", "Fechar"]);
    expect(Number(x.style.zIndex)).toBeGreaterThan(Number(screen.getByTestId("retro-toque").style.zIndex));
    expect(cheia()!.getAttribute("role")).toBe("dialog");
  });
});
