/**
 * AS FONTES DO DESENHO EM CANVAS (22/12) — a Inter e a Instrument Serif itálica que o app JÁ embarca (index.html e
 * src/index.css). Nenhum arquivo novo.
 *
 * Por que isto existe: o canvas não espera fonte. Se ela ainda não chegou, a letra sai na fonte do sistema e a imagem
 * vai assim pro Instagram. E no WebKit (iPhone) a primeira escrita com uma fonte recém-carregada às vezes ainda sai na
 * de reserva. `garantirFontes()` só devolve `true` quando as duas estão EM USO num canvas:
 *   1. pede cada uma com `document.fonts.load` (com o texto da pessoa junto: um nome com "ő" mora no 2º arquivo da Inter);
 *   2. escreve uma letra de cada num canvas pequeno (acorda a fonte no WebKit);
 *   3. mede: "Inter, monospace" tem que dar outra largura que "monospace" sozinha. Igual = a fonte não está lá.
 * `false` = não desenhe (quem chama avisa e deixa tentar de novo).
 */

/** as famílias, do jeito que se escreve em `ctx.font` */
export const FAMILIA = { texto: "Inter", mes: "'Instrument Serif'" } as const;

const PEDIDOS: { fonte: string; familia: string }[] = [
  { fonte: "500 40px", familia: FAMILIA.texto },
  { fonte: "700 40px", familia: FAMILIA.texto },
  { fonte: "800 40px", familia: FAMILIA.texto },
  { fonte: "italic 400 40px", familia: FAMILIA.mes },
];
const AMOSTRA = "dezembro WMÁçil 123";
/** letras que moram no 2º arquivo da Inter (latim estendido): nomes de outras línguas */
const ESTENDIDAS = /[Ā-İĲ-őŔ-ʺḀ-ỿⱠ-Ɀ꜠-ꟿ]/;

const espera = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
/** `fonts.load` sem resposta (rede parada, só no site) não pode prender a tela */
const comLimite = <T,>(p: Promise<T>, ms: number): Promise<T | null> => Promise.race([p, espera(ms).then(() => null)]);

function emUso(ctx: CanvasRenderingContext2D, fonte: string, familia: string): boolean {
  ctx.font = `${fonte} ${familia}, monospace`;
  ctx.fillText(AMOSTRA, 0, 8);
  const com = ctx.measureText(AMOSTRA).width;
  ctx.font = `${fonte} monospace`;
  return Math.abs(com - ctx.measureText(AMOSTRA).width) > 0.5;
}

export interface OpcoesDasFontes {
  /** todo o texto da pessoa que vai pro desenho (nome, hábitos, títulos): só pra carregar as letras que ele usa */
  texto?: string;
  tentativas?: number;
  intervaloMs?: number;
}

let base: Promise<boolean> | null = null;
let estendida: Promise<unknown> | null = null;

async function esperarBase({ tentativas = 12, intervaloMs = 120 }: OpcoesDasFontes): Promise<boolean> {
  const c = document.createElement("canvas");
  c.width = c.height = 16;
  const ctx = c.getContext("2d");
  if (!ctx) return false;
  const fontes = document.fonts as FontFaceSet | undefined;
  for (let i = 0; i < tentativas; i++) {
    if (i) await espera(intervaloMs);
    try {
      if (fontes) await comLimite(Promise.all(PEDIDOS.map((p) => fontes.load(`${p.fonte} ${p.familia}`, AMOSTRA))), 4000);
    } catch { /* tenta de novo */ }
    if (PEDIDOS.every((p) => emUso(ctx, p.fonte, p.familia))) return true;
  }
  return false;
}

/** As fontes do desenho estão prontas pra usar num canvas? Pode chamar quantas vezes quiser (a resposta boa fica guardada). */
export async function garantirFontes(o: OpcoesDasFontes = {}): Promise<boolean> {
  base ??= esperarBase(o);
  const ok = await base;
  if (!ok) { base = null; return false; } // deixa tentar de novo depois
  if (o.texto && ESTENDIDAS.test(o.texto)) {
    // a letra de fora do latim básico: melhor esforço. Sem ela, só aquela letra sai na fonte do sistema
    estendida ??= comLimite(Promise.all(PEDIDOS.slice(0, 3).map((p) => document.fonts.load(`${p.fonte} ${p.familia}`, "őșžĂ"))), 1500).catch(() => { estendida = null; });
    await estendida;
  }
  return true;
}

/** Só testes: esquece o que já foi conferido. */
export const _esquecerFontes = () => { base = null; estendida = null; };
