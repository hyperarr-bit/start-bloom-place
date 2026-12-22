/**
 * QUEM DESENHA A PRATELEIRA (22/12) — o motor embutido no app ou um mais novo do site (prateleira/carregar-motor.ts).
 * Cada caminho: sem rede, resposta que demora, página no lugar do JSON, contrato ou versão que não serve, endereço de
 * fora, módulo que não carrega ou vem torto, o botão de emergência, e o motor do site que quebra no 3º quadro. Em todos,
 * a pessoa vê uma retrospectiva inteira.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  _esquecerMotor, buscarMotor, carregarMotor, CHAVE_DESLIGADA, CHAVE_MOTOR_RUIM, comReserva, decidir, enderecoDoModulo, motorDoModulo, PASTA_DO_EMBUTIDO, PRAZO_DA_VERSAO_MS,
  PRAZO_DO_MODULO_MS, PRAZO_DO_PREPARO_MS, URL_DA_VERSAO, type Dependencias,
} from "@/components/compartilhar/prateleira/carregar-motor";
import { CONTRATO_DO_MOTOR, type MotorDaPrateleira, type Quadro, type TelaDaRetro } from "@/components/compartilhar/prateleira/contrato";
import type { DadosDaPrateleira } from "@/components/compartilhar/prateleira/tipos";
import { ligarCanvasDeMentira, pintado } from "./helpers/canvas-de-mentira";

const SITE = "https://www.coreaplicativo.com.br/retro/";
const DADOS = { nome: "Carol", mes: { mes: "dezembro" } } as unknown as DadosDaPrateleira;
const tela = (id: string): TelaDaRetro => ({ id, duracaoMs: 4500, fundo: "#fff", tom: "claro", area: null, postavel: true, temValores: false });
const quadro = (ms: number, id = "abertura"): Quadro => ({ tela: id, ms, largura: 390, altura: 844, topoSeguro: 60, baseSegura: 100, formato: "tela", estado: {} });

/** um motor que pinta "<nome>:<tela>:<ms>" em 2 pinceladas: dá pra ver se um quadro chegou pela metade */
const motorQue = (nome: string, versao: number, o: Partial<MotorDaPrateleira> = {}): MotorDaPrateleira => ({
  contrato: CONTRATO_DO_MOTOR,
  versao,
  configurar: vi.fn(),
  desejos: () => [{ id: "ler", rotulo: `ler (${nome})`, rota: "/biblioteca", imagem: "livro1" }],
  sortear: () => ["ler"],
  roteiro: () => [tela("abertura"), tela("resumo")],
  textos: () => ({ frase: nome, linha: null, opcoes: 1 }),
  batidas: () => [600],
  assentou: () => versao,
  filme: () => ["abertura", "resumo"],
  preparar: vi.fn(async () => {}),
  desenhar: vi.fn((ctx: CanvasRenderingContext2D, _d: DadosDaPrateleira, q: Quadro) => {
    for (const parte of ["fundo", "objeto"]) { ctx.fillStyle = `${nome}:${q.tela}:${q.ms}:${parte}`; ctx.fillRect(0, 0, 1, 1); }
    return { emRepouso: q.ms > 4000 };
  }),
  ...o,
});
const EMBUTIDO = () => motorQue("embutido", 3);
const nunca = () => new Promise<never>(() => {});

const deps = (o: Partial<Dependencias> & { resposta?: unknown; modulo?: unknown } = {}): Dependencias & { buscar: ReturnType<typeof vi.fn>; importar: ReturnType<typeof vi.fn> } => ({
  embutido: EMBUTIDO(),
  temRede: () => true,
  ...o,
  buscar: vi.fn(o.buscar ?? (async () => o.resposta)),
  importar: vi.fn(o.importar ?? (async () => o.modulo)),
}) as never;
const BOA = { contrato: CONTRATO_DO_MOTOR, versao: 7, arquivo: "v7/motor.js" };
const tique = async (ms = 0) => { await vi.advanceTimersByTimeAsync(ms); };

beforeEach(() => { localStorage.clear(); _esquecerMotor(); vi.useFakeTimers(); ligarCanvasDeMentira(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("o endereço do módulo: só o nosso domínio, só https, só dentro de /retro/", () => {
  it("aceita relativo à pasta, do alto do site e completo", () => {
    for (const a of ["v7/motor.js", "/retro/v7/motor.js", `${SITE}v7/motor.js`, " v7/motor.js "]) expect(enderecoDoModulo(a), a).toBe(`${SITE}v7/motor.js`);
    expect(enderecoDoModulo("v7/motor.mjs?x=1")).toBe(`${SITE}v7/motor.mjs?x=1`);
  });
  it("recusa todo o resto", () => {
    for (const a of [
      "http://www.coreaplicativo.com.br/retro/v7/motor.js", "https://outro.com/retro/v7/motor.js", "//outro.com/retro/motor.js", "https://www.coreaplicativo.com.br.outro.com/retro/m.js",
      "https://coreaplicativo.com.br/retro/m.js", "https://www.coreaplicativo.com.br:8443/retro/m.js", "https://a:b@www.coreaplicativo.com.br/retro/m.js", "../assets/index.js", "/assets/index.js",
      "v7/..%2f..%2fx", "v7/../../assets/index.js", "v7/motor.json", "v7/", "", "  ", "data:text/javascript,alert(1)", "javascript:alert(1)", "blob:https://www.coreaplicativo.com.br/x.js", null, undefined, 7, {},
    ]) expect(enderecoDoModulo(a), String(a)).toBeNull();
  });
});

describe("a decisão", () => {
  const e = { contrato: 1, versao: 3 };
  it("só troca com o mesmo contrato, versão maior, endereço bom e que não tenha quebrado aqui", () => {
    expect(decidir({ contrato: 1, versao: 4, arquivo: "v4/m.js" }, e, null)).toEqual({ quem: "site", versao: 4, url: `${SITE}v4/m.js` });
    for (const [r, porque] of [
      [{ contrato: 2, versao: 4, arquivo: "v4/m.js" }, "contrato"], [{ contrato: 1, versao: 3, arquivo: "v3/m.js" }, "versao"], [{ contrato: 1, versao: 2, arquivo: "v2/m.js" }, "versao"],
      [{ contrato: 1, versao: "9", arquivo: "v9/m.js" }, "versao"], [{ contrato: 1, versao: NaN, arquivo: "v9/m.js" }, "versao"], [{ contrato: 1, versao: 9, arquivo: "https://x.com/retro/m.js" }, "endereco"],
      [{ contrato: 1, versao: 9 }, "endereco"], [null, "contrato"], ["<!doctype html>", "contrato"], [[], "contrato"],
    ] as [unknown, string][]) expect(decidir(r, e, null), JSON.stringify(r)).toEqual({ quem: "embutido", porque });
    expect(decidir({ contrato: 1, versao: 4, arquivo: "v4/m.js" }, e, 4)).toEqual({ quem: "embutido", porque: "ja-quebrou" });
    expect(decidir({ contrato: 1, versao: 5, arquivo: "v5/m.js" }, e, 4).quem).toBe("site");
  });
  it("desligado vale mesmo pra um app que não entende o contrato novo; só `true` desliga", () => {
    expect(decidir({ contrato: 99, desligado: true }, e, null)).toEqual({ quem: "desligada" });
    for (const v of ["true", 1, false, null]) expect(decidir({ desligado: v }, e, null).quem).toBe("embutido");
  });
});

describe("buscar o motor: qualquer problema fica no embutido", () => {
  const embutido = async (d: Dependencias) => {
    const c = await buscarMotor(d);
    expect(c.motor.quem()).toBe("embutido-3");
    expect(c.motor.textos(DADOS, "abertura", {}).frase).toBe("embutido");
    return c;
  };
  it("sem rede: nem tenta", async () => {
    const d = deps({ temRede: () => false, resposta: BOA });
    expect((await embutido(d)).desligada).toBe(false);
    expect(d.buscar).not.toHaveBeenCalled();
  });
  it("o site responde a página do app (é o que ele faz hoje): não é JSON, embutido", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<!doctype html><title>CORE</title>", { status: 200, headers: { "content-type": "text/html" } })));
    const c = await carregarMotor();
    expect(fetch).toHaveBeenCalledWith(URL_DA_VERSAO, expect.objectContaining({ cache: "no-store", credentials: "omit" }));
    expect(c.motor.quem()).toMatch(/^embutido-/);
    expect(c.desligada).toBe(false);
  });
  it("404, resposta vazia ou rede que cai: embutido", async () => {
    for (const f of [async () => new Response("", { status: 404 }), async () => new Response("", { status: 200 }), async () => { throw new TypeError("sem rede"); }]) {
      _esquecerMotor();
      vi.stubGlobal("fetch", vi.fn(f));
      expect((await carregarMotor()).motor.quem()).toMatch(/^embutido-/);
    }
  });
  it("passou de 1,2 s: segue sem esperar, cancela o pedido, e a resposta atrasada não faz nada", async () => {
    let sinal!: AbortSignal, responder!: (v: unknown) => void;
    const d = deps({ buscar: (_u, s) => { sinal = s; return new Promise((ok) => { responder = ok; }); } });
    const p = buscarMotor(d);
    let pronto = false;
    void p.then(() => { pronto = true; });
    await tique(PRAZO_DA_VERSAO_MS - 10);
    expect(pronto).toBe(false);
    await tique(20);
    expect(pronto).toBe(true);
    expect(sinal.aborted).toBe(true);
    responder(BOA);
    await tique(50);
    expect(d.importar).not.toHaveBeenCalled();
    expect((await p).motor.quem()).toBe("embutido-3");
  });
  it("outro contrato, versão igual ou menor, endereço de fora: não importa nada", async () => {
    for (const resposta of [{ ...BOA, contrato: 2 }, { ...BOA, versao: 3 }, { ...BOA, versao: 1 }, { ...BOA, arquivo: "https://outro.com/retro/motor.js" }, null, "texto", []]) {
      const d = deps({ resposta });
      await embutido(d);
      expect(d.importar, JSON.stringify(resposta)).not.toHaveBeenCalled();
    }
  });
  it("módulo que não carrega, sem motor, de outro contrato, faltando pedaço, ou que quebra ao configurar", async () => {
    const torto = () => { throw new Error("x"); };
    await embutido(deps({ resposta: BOA, importar: async () => { throw new TypeError("Failed to fetch dynamically imported module"); } }));
    for (const modulo of [{}, null, { motor: null }, { motor: { ...motorQue("site", 7), contrato: 2 } }, { motor: { ...motorQue("site", 7), desenhar: undefined } }, { motor: motorQue("site", 7, { configurar: torto }) }]) {
      await embutido(deps({ resposta: BOA, modulo }));
    }
    // nada disso é o desenho quebrando na mão da pessoa: a próxima abertura tenta de novo
    expect(localStorage.getItem(CHAVE_MOTOR_RUIM)).toBeNull();
  });
  it("módulo que demora mais de 2 s: embutido agora, sem marcar a versão como ruim", async () => {
    const p = buscarMotor(deps({ resposta: BOA, importar: nunca }));
    await tique(PRAZO_DO_MODULO_MS + 20);
    expect((await p).motor.quem()).toBe("embutido-3");
    expect(localStorage.getItem(CHAVE_MOTOR_RUIM)).toBeNull();
  });
});

describe("motor do site", () => {
  it("versão maior: importa aquele endereço, desenha com ele e busca as imagens na pasta dele", async () => {
    const site = motorQue("site", 7);
    const d = deps({ resposta: BOA, modulo: { motor: site } });
    const { motor, desligada } = await buscarMotor(d);
    expect(d.importar).toHaveBeenCalledWith(`${SITE}v7/motor.js`);
    expect(desligada).toBe(false);
    expect(motor.quem()).toBe("site-7");
    expect(motor.versao).toBe(7);
    expect(site.configurar).toHaveBeenCalledWith({ base: `${SITE}v7/objetos/`, fontes: expect.any(Function), ondeFazer: null });
    expect(d.embutido.configurar).toHaveBeenCalledWith({ base: PASTA_DO_EMBUTIDO, fontes: expect.any(Function), ondeFazer: null });
    expect(motor.figura(motor.desejos()[0])).toBe(`${SITE}v7/objetos/livro1.webp`);
    const c = document.createElement("canvas");
    expect(motor.desenhar(c.getContext("2d")!, DADOS, quadro(100))).toEqual({ emRepouso: false });
    expect(pintado(c)).toEqual(["site:abertura:100:fundo", "site:abertura:100:objeto"]);
  });
  it("o que é opcional vale solto no módulo; sem MAX_DESEJOS, 5; figura com nome estranho não sai da pasta", async () => {
    const { desejos: _, sortear: _2, ...sem } = motorQue("site", 7);
    const m = motorDoModulo({ default: sem, desejos: () => [{ id: "a", rotulo: "a", rota: null }], sortear: () => ["a"], MAX_DESEJOS: 4 }, 1);
    expect(m.desejos!()).toHaveLength(1);
    expect(m.sortear!({ fora: [] })).toEqual(["a"]);
    expect(m.versao).toBe(7);
    const { motor } = await buscarMotor(deps({ resposta: BOA, modulo: { motor: sem, desejos: m.desejos, MAX_DESEJOS: 4 } }));
    expect(motor.MAX_DESEJOS).toBe(4);
    for (const imagem of ["../x", "https://x.com/a", "a b", "", null, undefined]) expect(motor.figura({ id: "a", rotulo: "a", rota: null, imagem })).toBeNull();
    expect((await buscarMotor(deps({ temRede: () => false }))).motor.MAX_DESEJOS).toBe(5);
  });
  it("motor do site sem o que é opcional: vazio, sem contar como quebra", () => {
    const { desejos: _1, batidas: _2, assentou: _3, filme: _4, sortear: _5, ...sem } = motorQue("site", 7);
    const m = comReserva(sem, EMBUTIDO());
    expect([m.desejos(), m.batidas(DADOS, "abertura", {}), m.filme(DADOS), m.sortear({ fora: [] }), m.assentou(DADOS, "abertura")]).toEqual([[], [], [], [], NaN]);
    expect(m.quem()).toBe("site-7");
  });
  it("quebra no 3º quadro: a tela fica no 2º (nada pela metade), o embutido prepara as imagens e segue do mesmo instante", async () => {
    let n = 0;
    const bom = motorQue("site", 7);
    const site = motorQue("site", 7, {
      desenhar: (ctx, dados, q) => {
        if (++n < 3) return bom.desenhar(ctx, dados, q);
        ctx.fillStyle = "site:METADE"; ctx.fillRect(0, 0, 1, 1);
        throw new Error("quebrou no meio");
      },
    });
    let imagens!: () => void;
    const d = deps({ resposta: BOA, modulo: { motor: site } });
    d.embutido.preparar = vi.fn(() => new Promise<void>((ok) => { imagens = ok; }));
    const { motor } = await buscarMotor(d);
    const trocou = vi.fn();
    motor.aoTrocar(trocou);
    motor.roteiro(DADOS, {});
    const c = document.createElement("canvas"), ctx = c.getContext("2d")!;
    motor.desenhar(ctx, DADOS, quadro(16));
    motor.desenhar(ctx, DADOS, quadro(33));
    const ate2 = [...pintado(c)];
    expect(ate2).toHaveLength(4);

    expect(motor.desenhar(ctx, DADOS, quadro(50))).toEqual({ emRepouso: false }); // o 3º
    expect(pintado(c)).toEqual(ate2);
    expect(motor.quem()).toBe("embutido-3");
    expect(d.embutido.preparar).toHaveBeenCalledWith(["abertura", "resumo"], DADOS);
    expect(motor.desenhar(ctx, DADOS, quadro(66))).toEqual({ emRepouso: false }); // ainda sem as imagens dele: parado no último bom
    expect(pintado(c)).toEqual(ate2);
    await tique();
    expect(trocou).toHaveBeenCalledTimes(1);

    imagens();
    await tique();
    expect(trocou).toHaveBeenCalledTimes(2);
    motor.desenhar(ctx, DADOS, quadro(83));
    expect(pintado(c).slice(4)).toEqual(["embutido:abertura:83:fundo", "embutido:abertura:83:objeto"]);
    expect(n).toBe(3); // o do site nunca mais é chamado
    expect(motor.figura(motor.desejos()[0])).toBe(`${PASTA_DO_EMBUTIDO}livro1.webp`);
  });
  it("a versão que quebrou não é tentada de novo neste aparelho; a seguinte é", async () => {
    const quebra = () => motorQue("site", 7, { desenhar: () => { throw new Error("x"); } });
    const { motor } = await buscarMotor(deps({ resposta: BOA, modulo: { motor: quebra() } }));
    motor.desenhar(document.createElement("canvas").getContext("2d")!, DADOS, quadro(16));
    expect(localStorage.getItem(CHAVE_MOTOR_RUIM)).toBe("7");
    const de_novo = deps({ resposta: BOA, modulo: { motor: quebra() } });
    expect((await buscarMotor(de_novo)).motor.quem()).toBe("embutido-3");
    expect(de_novo.importar).not.toHaveBeenCalled();
    const v8 = deps({ resposta: { ...BOA, versao: 8, arquivo: "v8/motor.js" }, modulo: { motor: motorQue("site", 8) } });
    expect((await buscarMotor(v8)).motor.quem()).toBe("site-8");
  });
  it("resposta torta em qualquer chamada vale como quebra, e quem responde é o embutido", async () => {
    const casos: [string, Partial<MotorDaPrateleira>, (m: MotorDaPrateleira) => unknown, unknown][] = [
      ["roteiro vazio", { roteiro: () => [] }, (m) => m.roteiro(DADOS, {}).map((t) => t.id), ["abertura", "resumo"]],
      ["roteiro com id repetido", { roteiro: () => [tela("a"), tela("a")] }, (m) => m.roteiro(DADOS, {}).map((t) => t.id), ["abertura", "resumo"]],
      ["roteiro sem duração", { roteiro: () => [{ ...tela("a"), duracaoMs: NaN }] }, (m) => m.roteiro(DADOS, {}).map((t) => t.id), ["abertura", "resumo"]],
      ["roteiro que explode", { roteiro: () => { throw new Error("x"); } }, (m) => m.roteiro(DADOS, {}).map((t) => t.id), ["abertura", "resumo"]],
      ["textos sem frase", { textos: () => null as never }, (m) => m.textos(DADOS, "abertura", {}).frase, "embutido"],
      ["desejos sem lista", { desejos: () => null as never }, (m) => m.desejos!()[0].rotulo, "ler (embutido)"],
      ["sorteio sem lista", { sortear: () => undefined as never }, (m) => m.sortear!({ fora: [] })[0], "ler"],
      ["batidas que não são números", { batidas: () => ["600"] as never }, (m) => m.batidas!(DADOS, "abertura", {}), [600]],
      ["assentou sem número", { assentou: () => undefined as never }, (m) => m.assentou!(DADOS, "abertura"), 3],
      ["filme sem lista", { filme: () => null as never }, (m) => m.filme!(DADOS), ["abertura", "resumo"]],
      ["quadro sem resposta", { desenhar: () => undefined as never }, (m) => { m.desenhar(document.createElement("canvas").getContext("2d")!, DADOS, quadro(1)); return m.versao; }, 3],
    ];
    for (const [nome, torto, chamar, esperado] of casos) {
      const aoFalhar = vi.fn();
      const m = comReserva(motorQue("site", 7, torto), EMBUTIDO(), { aoFalhar });
      expect(chamar(m), nome).toEqual(esperado);
      expect(aoFalhar, nome).toHaveBeenCalledTimes(1);
      expect(m.quem(), nome).toBe("embutido-3");
    }
  });
  it("imagens do site que falham: embutido na hora; que demoram: embutido depois do prazo, sem marcar a versão", async () => {
    const falha = await buscarMotor(deps({ resposta: BOA, modulo: { motor: motorQue("site", 7, { preparar: async () => { throw new Error("404"); } }) } }));
    await falha.motor.preparar(["abertura"], DADOS);
    expect(falha.motor.quem()).toBe("embutido-3");
    expect(localStorage.getItem(CHAVE_MOTOR_RUIM)).toBe("7");
    localStorage.clear();

    const d = deps({ resposta: BOA, modulo: { motor: motorQue("site", 7, { preparar: nunca }) } });
    const lento = await buscarMotor(d);
    const p = lento.motor.preparar(["abertura"], DADOS);
    await tique(PRAZO_DO_PREPARO_MS - 50);
    expect(lento.motor.quem()).toBe("site-7");
    await tique(100);
    await p;
    expect(lento.motor.quem()).toBe("embutido-3");
    expect(d.embutido.preparar).toHaveBeenCalledWith(["abertura"], DADOS);
    expect(localStorage.getItem(CHAVE_MOTOR_RUIM)).toBeNull();
  });
  it("depois da 1ª leva, o resto das imagens pode demorar mais: a tela já está andando", async () => {
    let leva = 0;
    const { motor } = await buscarMotor(deps({ resposta: BOA, modulo: { motor: motorQue("site", 7, { preparar: () => (++leva === 1 ? Promise.resolve() : nunca()) }) } }));
    await motor.preparar(["abertura"], DADOS);
    void motor.preparar(["abertura", "resumo"], DADOS);
    await tique(PRAZO_DO_PREPARO_MS + 1000);
    expect(motor.quem()).toBe("site-7");
  });
  it("se nem o embutido desenha, a exceção sobe: quem abriu mostra a retrospectiva de hoje", () => {
    const m = comReserva(motorQue("site", 7, { desenhar: () => { throw new Error("site"); } }), motorQue("embutido", 3, { desenhar: () => { throw new Error("embutido"); } }));
    expect(() => m.desenhar(document.createElement("canvas").getContext("2d")!, DADOS, quadro(1))).toThrow("embutido");
  });
});

describe("o botão de emergência do site", () => {
  it("desligado: true não abre a prateleira, vale também na abertura sem rede, e volta quando o site mandar", async () => {
    expect((await buscarMotor(deps({ resposta: { desligado: true } }))).desligada).toBe(true);
    expect(localStorage.getItem(CHAVE_DESLIGADA)).toBe("1");
    expect((await buscarMotor(deps({ temRede: () => false }))).desligada).toBe(true);
    expect((await buscarMotor(deps({ buscar: async () => { throw new Error("rede"); } }))).desligada).toBe(true);
    expect((await buscarMotor(deps({ resposta: { ...BOA, versao: 1 } }))).desligada).toBe(false);
    expect((await buscarMotor(deps({ temRede: () => false }))).desligada).toBe(false);
  });
});

describe("o endereço embaixo da peça do meu2027: só depois que o site mandar", () => {
  const ENDERECO = "coreaplicativo.com.br/meu2027", TEXTO = `descubra o seu: ${ENDERECO}`;
  const ultimo = (m: MotorDaPrateleira) => (m.configurar as ReturnType<typeof vi.fn>).mock.lastCall?.[0].ondeFazer;
  it("sem o campo, ou com qualquer coisa que não seja um endereço curto nosso, a peça sai sem nada", async () => {
    for (const meu2027 of [undefined, null, "", 7, {}, "https://coreaplicativo.com.br/meu2027", "outrosite.com.br/meu2027", "coreaplicativo.com.br/", "coreaplicativo.com.br/meu 2027", `coreaplicativo.com.br/${"a".repeat(21)}`]) {
      const d = deps({ resposta: { contrato: CONTRATO_DO_MOTOR, versao: 1, meu2027 } });
      await buscarMotor(d);
      expect(ultimo(d.embutido), String(meu2027)).toBeNull();
    }
  });
  it("mandou: vale pro embutido e pro motor do site, fica guardado pra abrir sem rede, e some quando o site tira", async () => {
    const site = motorQue("site", 7), d = deps({ resposta: { ...BOA, meu2027: ENDERECO }, modulo: { motor: site } });
    await buscarMotor(d);
    expect([ultimo(d.embutido), ultimo(site)]).toEqual([TEXTO, TEXTO]);
    const semRede = deps({ temRede: () => false });
    await buscarMotor(semRede);
    expect(ultimo(semRede.embutido)).toBe(TEXTO);
    const tirou = deps({ resposta: { contrato: CONTRATO_DO_MOTOR, versao: 1 } }), depois = deps({ temRede: () => false });
    await buscarMotor(tirou); await buscarMotor(depois);
    expect([ultimo(tirou.embutido), ultimo(depois.embutido)]).toEqual([null, null]);
  });
});

describe("uma pergunta por abertura", () => {
  it("a página e a tela perguntam juntas: um pedido só; o app aberto há mais de 10 min pergunta de novo", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ contrato: 1, versao: 0 }), { status: 200 }));
    vi.stubGlobal("fetch", f);
    const [a, b] = await Promise.all([carregarMotor(), carregarMotor()]);
    expect(a.motor).toBe(b.motor);
    await carregarMotor();
    expect(f).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 11 * 60_000);
    await carregarMotor();
    expect(f).toHaveBeenCalledTimes(2);
  });
});
