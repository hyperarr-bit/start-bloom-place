/**
 * QUEM DESENHA A PRATELEIRA: o motor embutido no app, ou um mais novo que veio do site (22/12).
 *
 * O motor embutido é o padrão e está sempre aqui. Pra trocar o desenho sem passar pela loja, o site pode publicar
 *   https://www.coreaplicativo.com.br/retro/versao.json  →  { "contrato": 1, "versao": 7, "arquivo": "v7/motor.js" }
 * Respondeu em até 1,2 s, com o mesmo contrato e versão MAIOR que a embutida: o módulo é importado desse mesmo domínio
 * (só ele, só https, só dentro de /retro/) e passa a desenhar. Qualquer outra coisa — sem rede, demora, página no lugar
 * do JSON (é o que o site responde hoje), módulo que não carrega, contrato diferente — fica no embutido.
 *
 * E se o motor do site quebrar no meio? `comReserva` cuida: cada quadro dele é desenhado fora da tela e só aparece
 * inteiro; deu exceção, a tela fica no último quadro bom, o embutido prepara as imagens e segue do mesmo instante. A
 * versão que quebrou fica marcada neste aparelho e não é tentada de novo (a próxima versão é).
 *
 * `"desligado": true` no versao.json é o botão de emergência: a prateleira não abre e fica a retrospectiva de antes. A
 * última resposta fica guardada, pra valer também na abertura sem rede.
 *
 * `"meu2027": "coreaplicativo.com.br/meu2027"` põe esse endereço, miudinho, na peça do "meu2027" que a pessoa salva ou
 * manda: é onde a amiga faz o dela. Só entra no versao.json DEPOIS que a página estiver no ar. Também fica guardado.
 *
 * NO SITE, PRA ISTO FUNCIONAR NO APP (ainda não feito): `/retro/(.*)` precisa de `Access-Control-Allow-Origin: *` no
 * vercel.json (o app das lojas abre em capacitor://localhost e https://localhost, e módulo ES e imagem de canvas de outro
 * domínio só carregam com esse cabeçalho), `Cache-Control: no-cache` no versao.json e cache longo nas pastas de versão.
 */
import { CONTRATO_DO_MOTOR, type DesejoDaRetro, type MotorDaPrateleira, type Quadro, type TelaDaRetro } from "./contrato";
import { garantirFontes } from "./fontes";
import * as moduloEmbutido from "./motor-embutido";
import type { DadosDaPrateleira, EstadoDaPrateleira } from "./tipos";

export const ORIGEM_DO_MOTOR = "https://www.coreaplicativo.com.br";
const PASTA = "/retro/";
export const URL_DA_VERSAO = `${ORIGEM_DO_MOTOR}${PASTA}versao.json`;
/** quanto se espera pelo versao.json */
export const PRAZO_DA_VERSAO_MS = 1200;
/** e, tendo versão nova, pelo módulo (o que não chegou a tempo fica no cache do aparelho pra próxima abertura) */
export const PRAZO_DO_MODULO_MS = 2000;
/** e pelas imagens das primeiras telas do motor do site, antes de ficar com o embutido (as outras vêm por trás, com mais calma) */
export const PRAZO_DO_PREPARO_MS = 2500;
const PRAZO_DO_RESTO_MS = 15_000;
/** o app aberto há dias não fica com a resposta de ontem */
const VALIDADE_DA_CARGA_MS = 10 * 60_000;

/** a última resposta do botão de emergência ("1") e a versão do site que quebrou neste aparelho */
export const CHAVE_DESLIGADA = "retro-prateleira-desligada";
export const CHAVE_MOTOR_RUIM = "retro-prateleira-motor-ruim";
/** o último endereço do "meu2027" que o site mandou */
export const CHAVE_ONDE_FAZER = "retro-prateleira-onde-fazer";

/** as imagens do motor embutido vão no pacote do app (public/); as do motor do site ficam ao lado do módulo dele */
export const PASTA_DO_EMBUTIDO = "/retro/objetos/";
/** quantas coisas cabem na prateleira de "meu2027" quando o motor não diz */
const DESEJOS_SEM_AVISO = 5;

const ls = {
  get: (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* storage bloqueado */ } },
  del: (k: string) => { try { localStorage.removeItem(k); } catch { /* storage bloqueado */ } },
};

/** O motor que a tela e a folha usam. Por fora é um MotorDaPrateleira; por dentro troca sozinho se o do site quebrar. */
export interface MotorVivo extends MotorDaPrateleira {
  desejos(): DesejoDaRetro[];
  readonly MAX_DESEJOS: number;
  /** vazia = o motor não sorteia */
  sortear(o: { fora: string[] }): string[];
  batidas(dados: DadosDaPrateleira, tela: string, estado: EstadoDaPrateleira): number[];
  /** NaN = o motor não diz */
  assentou(dados: DadosDaPrateleira, tela: string): number;
  /** vazia = o motor não diz */
  filme(dados: DadosDaPrateleira): string[];
  /** o endereço da figura de um desejo, na pasta de quem está desenhando agora; null = não tem figura */
  figura(d: DesejoDaRetro): string | null;
  /** quem está desenhando AGORA, pros eventos: "embutido-3" ou "site-7" */
  quem(): string;
  /** o motor do site quebrou e o embutido assumiu: o roteiro pode ter mudado. Devolve o "parar de ouvir". */
  aoTrocar(f: () => void): () => void;
}

export interface CargaDoMotor { motor: MotorVivo; /** o site mandou não abrir a prateleira */ desligada: boolean }

/* ------------------------------------------------------------------ a decisão (pura) */

/** O endereço do módulo, se for um .js dentro de /retro/ no nosso domínio, em https. Qualquer outra coisa: null. */
export function enderecoDoModulo(arquivo: unknown): string | null {
  if (typeof arquivo !== "string" || !arquivo.trim()) return null;
  let u: URL;
  try { u = new URL(arquivo.trim(), ORIGEM_DO_MOTOR + PASTA); } catch { return null; }
  if (u.protocol !== "https:" || u.origin !== ORIGEM_DO_MOTOR || u.username || u.password) return null;
  return u.pathname.startsWith(PASTA) && /\.m?js$/.test(u.pathname) ? u.href : null;
}

/** O textinho da peça do "meu2027", se o site mandou um endereço curto do nosso domínio. Qualquer outra coisa: null. */
export function ondeFazerDe(endereco: unknown): string | null {
  return typeof endereco === "string" && /^coreaplicativo\.com\.br\/[a-z0-9-]{1,20}$/.test(endereco) ? `descubra o seu: ${endereco}` : null;
}

export type Decisao = { quem: "desligada" } | { quem: "embutido"; porque: string } | { quem: "site"; versao: number; url: string };

/** O que fazer com a resposta do versao.json. `ruim` = a versão que já quebrou neste aparelho. */
export function decidir(resposta: unknown, embutido: Pick<MotorDaPrateleira, "contrato" | "versao">, ruim: number | null): Decisao {
  const r = (resposta && typeof resposta === "object" ? resposta : {}) as Record<string, unknown>;
  if (r.desligado === true) return { quem: "desligada" };
  if (r.contrato !== embutido.contrato) return { quem: "embutido", porque: "contrato" };
  if (typeof r.versao !== "number" || !(r.versao > embutido.versao)) return { quem: "embutido", porque: "versao" };
  if (r.versao === ruim) return { quem: "embutido", porque: "ja-quebrou" };
  const url = enderecoDoModulo(r.arquivo);
  return url ? { quem: "site", versao: r.versao, url } : { quem: "embutido", porque: "endereco" };
}

/**
 * O motor que um módulo ES traz: em `motor`, ou no default. O embutido e o do site passam pela mesma conferência. O que é
 * opcional no contrato vale também solto no módulo (`export function desejos`, `export const MAX_DESEJOS`).
 */
export function motorDoModulo(modulo: unknown, contrato: number): MotorDaPrateleira {
  const mod = (modulo ?? {}) as Record<string, unknown>;
  const m = (mod.motor ?? mod.default) as MotorDaPrateleira | undefined;
  if (!m || typeof m !== "object") throw new Error("o módulo não exporta motor");
  if (m.contrato !== contrato) throw new Error(`contrato ${String(m.contrato)}`);
  for (const f of ["roteiro", "textos", "preparar", "desenhar"] as const) if (typeof m[f] !== "function") throw new Error(`falta ${f}`);
  const soltos = (["configurar", "desejos", "MAX_DESEJOS", "sortear", "batidas", "assentou", "filme"] as const).filter((k) => m[k] === undefined && mod[k] !== undefined);
  return soltos.length ? Object.assign(Object.create(m), Object.fromEntries(soltos.map((k) => [k, mod[k]]))) : m;
}

/* ------------------------------------------------------------------ o motor do site com o embutido por trás */

/** Passou do prazo. Rede lenta não é motor quebrado: não marca a versão como ruim. */
export class Demorou extends Error {}

export function comPrazo<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((ok, erro) => {
    const t = setTimeout(() => erro(new Demorou(`mais de ${ms} ms`)), ms);
    p.then((v) => { clearTimeout(t); ok(v); }, (e: unknown) => { clearTimeout(t); erro(e); });
  });
}

/* o que o motor do site devolve é conferido: um módulo velho ou torto não pode travar a tela com uma resposta esquisita */
const telaValida = (t: TelaDaRetro | null | undefined): boolean =>
  !!t && typeof t.id === "string" && !!t.id && Number.isFinite(t.duracaoMs) && t.duracaoMs > 0 && typeof t.fundo === "string" && (t.tom === "claro" || t.tom === "escuro");
const roteiroValido = (r: unknown): boolean => Array.isArray(r) && r.length > 0 && r.every(telaValida) && new Set(r.map((t: TelaDaRetro) => t.id)).size === r.length;
const textosValidos = (t: unknown): boolean => typeof (t as { frase?: unknown } | null)?.frase === "string";
const desejosValidos = (l: unknown): boolean => Array.isArray(l) && l.every((d: DesejoDaRetro) => typeof d?.id === "string" && typeof d?.rotulo === "string" && ["string", "undefined"].includes(typeof d.comeco));
const listaDe = (tipo: "number" | "string") => (l: unknown): boolean => Array.isArray(l) && l.every((x) => typeof x === tipo);

const maximoDe = (m: MotorDaPrateleira): number => { const n = Math.floor(Number(m.MAX_DESEJOS)); return n >= 1 ? n : DESEJOS_SEM_AVISO; };
/** só nome de arquivo mesmo: a figura nunca aponta pra fora da pasta dos objetos */
const figuraEm = (pasta: string, d: DesejoDaRetro): string | null => (typeof d.imagem === "string" && /^[\w-]+$/.test(d.imagem) ? `${pasta}${d.imagem}.webp` : null);

/** O motor embutido sozinho: nada pra trocar. */
export const soEmbutido = (m: MotorDaPrateleira): MotorVivo => ({
  contrato: m.contrato,
  versao: m.versao,
  MAX_DESEJOS: maximoDe(m),
  roteiro: (d, e) => m.roteiro(d, e),
  textos: (d, t, e) => m.textos(d, t, e),
  preparar: (t, d) => m.preparar(t, d),
  desenhar: (c, d, q) => m.desenhar(c, d, q),
  desejos: () => m.desejos?.() ?? [],
  sortear: (o) => m.sortear?.(o) ?? [],
  batidas: (d, t, e) => m.batidas?.(d, t, e) ?? [],
  assentou: (d, t) => m.assentou?.(d, t) ?? NaN,
  filme: (d) => m.filme?.(d) ?? [],
  figura: (d) => figuraEm(PASTA_DO_EMBUTIDO, d),
  quem: () => `embutido-${m.versao}`,
  aoTrocar: () => () => undefined,
});

/**
 * O motor do site (`site`), com o embutido (`reserva`) pronto pra assumir. Toda chamada ao do site é protegida; na 1ª
 * falha ele sai de cena de vez (nesta abertura e, por `aoFalhar`, nas próximas).
 */
export function comReserva(site: MotorDaPrateleira, reserva: MotorDaPrateleira, o: { pasta?: string; aoFalhar?: (onde: string, erro: unknown) => void; prazoDoPreparo?: number } = {}): MotorVivo {
  let caiu = false;
  /** o embutido assumiu, mas as imagens dele ainda não chegaram: a tela fica no último quadro bom */
  let esperandoReserva = false;
  let jaPreparou = false;
  const ouvintes = new Set<() => void>();
  let ultimo: { dados: DadosDaPrateleira; estado: EstadoDaPrateleira } | null = null;
  /** onde o motor do site desenha: o quadro só vai pra tela depois de inteiro */
  let fora: HTMLCanvasElement | null = null;

  // fora da chamada atual: quem caiu pode estar no meio de um render ou de um quadro
  const avisar = () => { void Promise.resolve().then(() => { for (const f of [...ouvintes]) f(); }); };
  const cair = (onde: string, erro: unknown) => {
    if (caiu) return;
    caiu = true;
    fora = null;
    try { o.aoFalhar?.(onde, erro); } catch { /* avisar que falhou não pode falhar */ }
    if (ultimo) {
      esperandoReserva = true;
      const { dados, estado } = ultimo;
      const pronto = () => { esperandoReserva = false; avisar(); };
      try { reserva.preparar(reserva.roteiro(dados, estado).map((t) => t.id), dados).then(pronto, pronto); } catch { pronto(); }
    }
    avisar();
  };
  /** roda no motor do site; falhou (ou devolveu lixo), roda no embutido */
  const tentar = <T,>(onde: string, f: (m: MotorDaPrateleira) => T, valido: (v: unknown) => boolean): T => {
    if (caiu) return f(reserva);
    try {
      const v = f(site);
      if (valido(v)) return v;
      throw new Error("resposta inválida");
    } catch (e) {
      cair(onde, e);
      return f(reserva);
    }
  };

  const desenharFora = (ctx: CanvasRenderingContext2D, dados: DadosDaPrateleira, q: Quadro) => {
    const alvo = ctx.canvas;
    if (!fora) fora = document.createElement("canvas");
    if (fora.width !== alvo.width || fora.height !== alvo.height) { fora.width = alvo.width; fora.height = alvo.height; }
    const c = fora.getContext("2d");
    if (!c) return site.desenhar(ctx, dados, q); // sem memória pro 2º canvas: desenha direto
    c.setTransform(ctx.getTransform());
    const r = site.desenhar(c, dados, q);
    if (!r || typeof r.emRepouso !== "boolean") throw new Error("resposta inválida");
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(fora, 0, 0);
    ctx.restore();
    return r;
  };

  return {
    contrato: site.contrato,
    get versao() { return caiu ? reserva.versao : site.versao; },
    get MAX_DESEJOS() { return maximoDe(caiu ? reserva : site); },
    figura: (d) => figuraEm(caiu ? PASTA_DO_EMBUTIDO : o.pasta ?? PASTA_DO_EMBUTIDO, d),
    quem: () => (caiu ? `embutido-${reserva.versao}` : `site-${site.versao}`),
    aoTrocar: (f) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; },
    roteiro(dados, estado) {
      ultimo = { dados, estado };
      return tentar("roteiro", (m) => m.roteiro(dados, estado), roteiroValido);
    },
    textos: (dados, tela, estado) => tentar("textos", (m) => m.textos(dados, tela, estado), textosValidos),
    desejos: () => tentar("desejos", (m) => (m.desejos ? m.desejos() : []), desejosValidos),
    sortear: (o) => tentar("sortear", (m) => (m.sortear ? m.sortear(o) : []), listaDe("string")),
    batidas: (dados, tela, estado) => tentar("batidas", (m) => (m.batidas ? m.batidas(dados, tela, estado) : []), listaDe("number")),
    assentou: (dados, tela) => tentar("assentou", (m) => (m.assentou ? m.assentou(dados, tela) : NaN), (v) => typeof v === "number"),
    filme: (dados) => tentar("filme", (m) => (m.filme ? m.filme(dados) : []), listaDe("string")),
    async preparar(telas, dados) {
      if (!caiu) {
        // só a 1ª leva segura a tela; o resto vem por trás, com a retrospectiva já andando
        const prazo = jaPreparou ? PRAZO_DO_RESTO_MS : o.prazoDoPreparo ?? PRAZO_DO_PREPARO_MS;
        try { await comPrazo(site.preparar(telas, dados), prazo); jaPreparou = true; return; } catch (e) { cair("preparar", e); }
      }
      await reserva.preparar(telas, dados);
    },
    desenhar(ctx, dados, q) {
      if (!caiu) {
        try { return desenharFora(ctx, dados, q); } catch (e) { cair("desenhar", e); }
      }
      return esperandoReserva ? { emRepouso: false } : reserva.desenhar(ctx, dados, q);
    },
  };
}

/* ------------------------------------------------------------------ o carregamento */

export interface Dependencias {
  embutido: MotorDaPrateleira;
  /** lê o versao.json (rejeita se não for JSON) */
  buscar: (url: string, sinal: AbortSignal) => Promise<unknown>;
  importar: (url: string) => Promise<unknown>;
  temRede: () => boolean;
}

const deVerdade: Dependencias = {
  // o contrato do embutido é o deste app: se um dia divergirem, quebra no teste e não na mão da pessoa
  embutido: motorDoModulo(moduloEmbutido, CONTRATO_DO_MOTOR),
  buscar: async (url, sinal) => {
    const r = await fetch(url, { signal: sinal, cache: "no-store", credentials: "omit", redirect: "error" });
    if (!r.ok) throw new Error(`versao.json ${r.status}`);
    return r.json(); // o site responde a página do app no que não existe: vira erro aqui, e fica o embutido
  },
  importar: (url) => import(/* @vite-ignore */ url),
  temRede: () => typeof navigator === "undefined" || navigator.onLine !== false,
};

/** Uma carga nova, sem guardar o resultado (carregarMotor é quem guarda). Nunca rejeita. */
export async function buscarMotor(d: Dependencias = deVerdade): Promise<CargaDoMotor> {
  const embutido = soEmbutido(d.embutido);
  const fontes = () => garantirFontes();
  const configurarEmbutido = (endereco: unknown) => {
    try { d.embutido.configurar?.({ base: PASTA_DO_EMBUTIDO, fontes, ondeFazer: ondeFazerDe(endereco) }); } catch { /* o motor desenha o que puder */ }
  };
  configurarEmbutido(ls.get(CHAVE_ONDE_FAZER));
  const ultimaResposta = (): CargaDoMotor => ({ motor: embutido, desligada: ls.get(CHAVE_DESLIGADA) === "1" });
  if (!d.temRede()) return ultimaResposta();

  let resposta: unknown;
  const corte = new AbortController();
  try { resposta = await comPrazo(d.buscar(URL_DA_VERSAO, corte.signal), PRAZO_DA_VERSAO_MS); } catch { corte.abort(); return ultimaResposta(); }

  const endereco = (resposta as { meu2027?: unknown } | null)?.meu2027;
  if (ondeFazerDe(endereco)) ls.set(CHAVE_ONDE_FAZER, String(endereco)); else ls.del(CHAVE_ONDE_FAZER);
  configurarEmbutido(endereco);

  const ruim = Number(ls.get(CHAVE_MOTOR_RUIM) ?? NaN);
  const decisao = decidir(resposta, d.embutido, Number.isFinite(ruim) ? ruim : null);
  if (decisao.quem === "desligada") { ls.set(CHAVE_DESLIGADA, "1"); return { motor: embutido, desligada: true }; }
  ls.del(CHAVE_DESLIGADA);
  if (decisao.quem === "embutido") return { motor: embutido, desligada: false };
  try {
    const site = motorDoModulo(await comPrazo(d.importar(decisao.url), PRAZO_DO_MODULO_MS), d.embutido.contrato);
    const pasta = new URL("./objetos/", decisao.url).href;
    site.configurar?.({ base: pasta, fontes, ondeFazer: ondeFazerDe(endereco) });
    const aoFalhar = (_onde: string, erro: unknown) => {
      emCurso = null; // a próxima abertura decide de novo
      if (!(erro instanceof Demorou)) ls.set(CHAVE_MOTOR_RUIM, String(decisao.versao));
    };
    return { motor: comReserva(site, d.embutido, { pasta, aoFalhar }), desligada: false };
  } catch {
    return { motor: embutido, desligada: false };
  }
}

let emCurso: { em: number; p: Promise<CargaDoMotor> } | null = null;
/**
 * O motor desta abertura. Chamar cedo (a página já chama ao abrir, com a chave ligada) só adianta a espera: as chamadas
 * seguintes, por 10 min, recebem a mesma resposta.
 */
export function carregarMotor(): Promise<CargaDoMotor> {
  if (!emCurso || Date.now() - emCurso.em > VALIDADE_DA_CARGA_MS) emCurso = { em: Date.now(), p: buscarMotor() };
  return emCurso.p;
}
/** Só testes: esquece a resposta guardada na memória. */
export const _esquecerMotor = (): void => { emCurso = null; };
