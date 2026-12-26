/**
 * CINEMA (aba da Biblioteca, 17/11) — os dados e a lógica pura.
 *
 * TRÊS CHAVES NOVAS, TIPOS QUE NUNCA MUDAM (lição de 28/09, finance-orcamento-ano: app velho lê a mesma chave por
 * semanas; mudar o tipo derruba quem não atualizou):
 *   lib-cinema        ItemCinema[]   tudo (quero ver, vendo, visto) — o diário mora dentro de cada item (`sessoes`)
 *   lib-cinema-meta   number         meta de filmes no ano (0 = sem meta)
 *   lib-cinema-top4   string[]       ids do Top 4 (até 4)
 * Campo novo no futuro = OPCIONAL, e a leitura passa por `normalizarItens` (nunca grava sozinha — escrita de abertura
 * é o padrão do bug de 16/07: chave ainda não buscada chega vazia e a "limpeza" apagaria tudo no servidor).
 *
 * As chaves vão pro user_data pelo usePersistedState (como `lib-books`). Não são gravadas direto no localStorage,
 * então NÃO entram na lista de chaves do aparelho (src/lib/chaves-do-aparelho.ts): são da conta.
 *
 * Nota em MEIAS ESTRELAS INTEIRAS (0–10): 7 = ★★★½. Sem float (3.5 que vira 3.4999 depois de uma conta).
 */
import { localDayKey } from "@/lib/utils";

export const CHAVE_CINEMA = "lib-cinema";
export const CHAVE_CINEMA_META = "lib-cinema-meta";
export const CHAVE_CINEMA_TOP4 = "lib-cinema-top4";

export type TipoCinema = "filme" | "serie";
export type StatusCinema = "quero-ver" | "vendo" | "visto";

export interface SessaoCinema {
  id: string;
  /** Dia em que assistiu, AAAA-MM-DD (dia LOCAL). */
  data: string;
  /** 0 = sem nota; 1–10 = meias estrelas (7 = ★★★½). */
  nota: number;
  amei: boolean;
  reassistido: boolean;
  comQuem?: string;
  /** "cinema" | "casa" | "fora" (ver ONDE_VI). */
  onde?: string;
  comentario?: string;
}

export interface ItemCinema {
  id: string;
  tipo: TipoCinema;
  titulo: string;
  tituloOriginal?: string;
  ano?: number;
  poster?: string;
  generos?: string[];
  /** Filme: duração. Série: duração de um episódio (quando a fonte diz). */
  duracaoMin?: number;
  sinopse?: string;
  /** De onde veio ("wp:Título", "tmdb:movie:123", "manual"). */
  fonte?: string;
  status: StatusCinema;
  adicionadoEm: string;
  /** Onde assistir (escolhido à mão): id de STREAMINGS. */
  ondeAssistir?: string;
  prioridade?: boolean;
  indicadoPor?: string;
  temporada?: number;
  episodio?: number;
  sessoes: SessaoCinema[];
}

export const STREAMINGS: { id: string; nome: string; curto: string; cor: string }[] = [
  { id: "netflix", nome: "Netflix", curto: "NETFLIX", cor: "#E50914" },
  { id: "prime", nome: "Prime Video", curto: "PRIME", cor: "#1A98FF" },
  { id: "max", nome: "Max", curto: "MAX", cor: "#2B2FD9" },
  { id: "disney", nome: "Disney+", curto: "DISNEY+", cor: "#0E3B8C" },
  { id: "globoplay", nome: "Globoplay", curto: "GLOBOPLAY", cor: "#E8442E" },
  { id: "appletv", nome: "Apple TV", curto: "APPLE TV", cor: "#1C1C1E" },
  { id: "cinema", nome: "Cinema", curto: "CINEMA", cor: "#8E1B32" },
  { id: "outro", nome: "Outro", curto: "OUTRO", cor: "#5B5560" },
];
export const streamingPorId = (id: unknown) => STREAMINGS.find((s) => s.id === id) ?? null;

export const ONDE_VI: { id: string; rotulo: string; icone: string }[] = [
  { id: "cinema", rotulo: "No cinema", icone: "🎬" },
  { id: "casa", rotulo: "Em casa", icone: "🛋️" },
  { id: "fora", rotulo: "Em outro lugar", icone: "📍" },
];

const DIA = /^(18[89]\d|19\d\d|20\d\d|2100)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const texto = (v: unknown, max = 400): string | undefined => {
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t ? t.slice(0, max) : undefined;
};
const inteiro = (v: unknown, min: number, max: number): number | undefined => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  if (!Number.isFinite(n)) return undefined;
  return Math.min(max, Math.max(min, Math.round(n)));
};

/** Nota válida: inteiro de 0 a 10 (meias estrelas). Lixo vira 0. */
export const notaValida = (v: unknown): number => inteiro(v, 0, 10) ?? 0;

/** 7 → "★★★½" (sem nota → ""). */
export const estrelasEmTexto = (nota: number): string => {
  const n = notaValida(nota);
  if (!n) return "";
  return "★".repeat(Math.floor(n / 2)) + (n % 2 ? "½" : "");
};

/** 7 → "3,5" (pra média e leitor de tela). */
export const notaEmEstrelas = (nota: number): string => (notaValida(nota) / 2).toLocaleString("pt-BR", { maximumFractionDigits: 1 });

const normalizarSessao = (v: unknown, i: number): SessaoCinema | null => {
  if (!v || typeof v !== "object") return null;
  const s = v as Record<string, unknown>;
  const data = typeof s.data === "string" && DIA.test(s.data) ? s.data : null;
  if (!data) return null;
  return {
    id: texto(s.id, 80) ?? `s${i}-${data}`,
    data,
    nota: notaValida(s.nota),
    amei: s.amei === true,
    reassistido: s.reassistido === true,
    comQuem: texto(s.comQuem, 80),
    onde: texto(s.onde, 20),
    comentario: texto(s.comentario, 280),
  };
};

/**
 * Lê `lib-cinema` como veio (qualquer coisa) e devolve uma lista SEGURA pra tela. Não grava nada.
 * Item sem título ou sem id some; status/tipo desconhecido cai no padrão; `sessoes` sempre existe.
 */
export const normalizarItens = (v: unknown): ItemCinema[] => {
  if (!Array.isArray(v)) return [];
  const out: ItemCinema[] = [];
  const ids = new Set<string>();
  for (const bruto of v) {
    if (!bruto || typeof bruto !== "object") continue;
    const o = bruto as Record<string, unknown>;
    const id = texto(o.id, 80);
    const titulo = texto(o.titulo, 200);
    if (!id || !titulo || ids.has(id)) continue;
    ids.add(id);
    const sessoes = Array.isArray(o.sessoes) ? o.sessoes.map(normalizarSessao).filter((s): s is SessaoCinema => !!s) : [];
    const status: StatusCinema = o.status === "vendo" || o.status === "visto" ? o.status : "quero-ver";
    out.push({
      id,
      tipo: o.tipo === "serie" ? "serie" : "filme",
      titulo,
      tituloOriginal: texto(o.tituloOriginal, 200),
      ano: inteiro(o.ano, 1880, 2100),
      poster: typeof o.poster === "string" && /^(https:\/\/|data:image\/)/.test(o.poster) ? o.poster : undefined,
      generos: Array.isArray(o.generos) ? o.generos.map((g) => texto(g, 40)).filter((g): g is string => !!g).slice(0, 5) : undefined,
      duracaoMin: inteiro(o.duracaoMin, 1, 1500),
      sinopse: texto(o.sinopse, 1200),
      fonte: texto(o.fonte, 200),
      status,
      adicionadoEm: typeof o.adicionadoEm === "string" && DIA.test(o.adicionadoEm) ? o.adicionadoEm : (sessoes[0]?.data ?? localDayKey()),
      ondeAssistir: texto(o.ondeAssistir, 20),
      prioridade: o.prioridade === true ? true : undefined,
      indicadoPor: texto(o.indicadoPor, 80),
      temporada: inteiro(o.temporada, 1, 99),
      episodio: inteiro(o.episodio, 1, 999),
      sessoes,
    });
  }
  return out;
};

/**
 * GRAVAR SEM PERDER O QUE NÃO CONHEÇO (revisão técnica 17/11). A tela trabalha com a lista normalizada, mas a
 * gravação junta cada item (e cada sessão) com o objeto BRUTO de mesmo id: campo que uma versão mais nova gravou
 * (`tmdbId`, `episodioVisto`…) continua lá quando um app antigo mexe na lista. Entrada bruta que a tela não
 * conseguiu ler (sem id/título) também fica, no fim — quem apaga é só a pessoa.
 */
export const mesclarComBruto = (bruto: unknown, nova: ItemCinema[], removidos: ReadonlySet<string> = new Set()): unknown[] => {
  const lista = Array.isArray(bruto) ? bruto : [];
  const porId = new Map<string, Record<string, unknown>>();
  const ilegiveis: unknown[] = [];
  const legiveis = new Set(normalizarItens(lista).map((i) => i.id));
  for (const b of lista) {
    const id = b && typeof b === "object" ? (b as Record<string, unknown>).id : undefined;
    if (typeof id === "string" && legiveis.has(id)) { if (!porId.has(id)) porId.set(id, b as Record<string, unknown>); }
    else if (!(typeof id === "string" && removidos.has(id))) ilegiveis.push(b);
  }
  const saida = nova.map((i) => {
    const antigo = porId.get(i.id);
    if (!antigo) return i;
    const sessoesAntigas = new Map<string, Record<string, unknown>>();
    if (Array.isArray(antigo.sessoes)) for (const s of antigo.sessoes) if (s && typeof s === "object" && typeof (s as Record<string, unknown>).id === "string") sessoesAntigas.set((s as Record<string, unknown>).id as string, s as Record<string, unknown>);
    return { ...antigo, ...i, sessoes: i.sessoes.map((s) => ({ ...(sessoesAntigas.get(s.id) ?? {}), ...s })) };
  });
  return [...saida, ...ilegiveis];
};

/** Top 4: só ids que existem na lista, sem repetir, no máximo 4. */
export const normalizarTop4 = (v: unknown, itens: ItemCinema[]): string[] => {
  if (!Array.isArray(v)) return [];
  // só o que a pessoa JÁ VIU (sessão apagada / voltou pro "quero ver" sai do Top 4 sem gravar nada)
  const existe = new Set(itens.filter((i) => i.status === "visto" && i.sessoes.length > 0).map((i) => i.id));
  return [...new Set(v.filter((x): x is string => typeof x === "string" && existe.has(x)))].slice(0, 4);
};

export const metaValida = (v: unknown): number => inteiro(v, 0, 999) ?? 0;

const novoId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);

const chaveDeIgualdade = (i: Pick<ItemCinema, "titulo" | "ano" | "tipo">) =>
  `${i.tipo}|${i.titulo.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()}|${i.ano ?? ""}`;

/** Já está na lista? (mesma fonte, ou mesmo tipo + título + ano). */
export const acharIgual = (itens: ItemCinema[], novo: Pick<ItemCinema, "titulo" | "ano" | "tipo" | "fonte">): ItemCinema | null => {
  const k = chaveDeIgualdade(novo);
  return itens.find((i) => (novo.fonte && i.fonte === novo.fonte) || chaveDeIgualdade(i) === k) ?? null;
};

export type DadosNovoItem = Omit<ItemCinema, "id" | "adicionadoEm" | "sessoes" | "status"> & { status?: StatusCinema };

export const criarItem = (d: DadosNovoItem, hoje: string = localDayKey()): ItemCinema => ({
  ...d,
  id: novoId(),
  status: d.status ?? "quero-ver",
  adicionadoEm: hoje,
  sessoes: [],
  ...(d.tipo === "serie" && d.status === "vendo" ? { temporada: d.temporada ?? 1, episodio: d.episodio ?? 1 } : {}),
});

/** Registra uma sessão (o "assisti"). Reassistido = já tinha sessão antes, a não ser que a pessoa diga o contrário. */
export const registrarSessao = (
  item: ItemCinema,
  s: Partial<Omit<SessaoCinema, "id">> & { data: string },
): ItemCinema => {
  const sessao: SessaoCinema = {
    id: novoId(),
    data: DIA.test(s.data) ? s.data : localDayKey(),
    nota: notaValida(s.nota),
    amei: !!s.amei,
    reassistido: s.reassistido ?? item.sessoes.length > 0,
    comQuem: texto(s.comQuem, 80),
    onde: texto(s.onde, 20),
    comentario: texto(s.comentario, 280),
  };
  return { ...item, status: "visto", sessoes: [...item.sessoes, sessao] };
};

/** Série: +1 episódio (vira "vendo" se ainda estava em "quero ver"). */
export const avancarEpisodio = (item: ItemCinema): ItemCinema => ({
  ...item,
  status: item.status === "visto" ? "visto" : "vendo",
  temporada: item.temporada ?? 1,
  episodio: Math.min(999, (item.episodio ?? 0) + 1),
});

/** Série: próxima temporada (episódio volta pro 1). */
export const proximaTemporada = (item: ItemCinema): ItemCinema => ({
  ...item,
  status: item.status === "visto" ? "visto" : "vendo",
  temporada: Math.min(99, (item.temporada ?? 1) + 1),
  episodio: 1,
});

/** A última sessão (a que aparece no pôster: nota, ❤). */
export const ultimaSessao = (item: ItemCinema): SessaoCinema | null =>
  item.sessoes.length ? [...item.sessoes].sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0))[item.sessoes.length - 1] : null;

export const ameiAlgumaVez = (item: ItemCinema) => item.sessoes.some((s) => s.amei);

// ── Diário ──────────────────────────────────────────────────────────────────────────────────────────────────────────
export interface EntradaDoDiario { item: ItemCinema; sessao: SessaoCinema }
export interface MesDoDiario { mes: string; entradas: EntradaDoDiario[] }

/** Todas as sessões, da mais nova pra mais antiga, agrupadas por mês ("2026-11"). */
export const diarioPorMes = (itens: ItemCinema[]): MesDoDiario[] => {
  const todas: EntradaDoDiario[] = itens.flatMap((item) => item.sessoes.map((sessao) => ({ item, sessao })));
  todas.sort((a, b) => (a.sessao.data === b.sessao.data ? 0 : a.sessao.data < b.sessao.data ? 1 : -1));
  const meses: MesDoDiario[] = [];
  for (const e of todas) {
    const mes = e.sessao.data.slice(0, 7);
    const ultimo = meses[meses.length - 1];
    if (ultimo && ultimo.mes === mes) ultimo.entradas.push(e);
    else meses.push({ mes, entradas: [e] });
  }
  return meses;
};

// ── Números ─────────────────────────────────────────────────────────────────────────────────────────────────────────
export interface NumerosDoAno {
  ano: number;
  /** Sessões de FILME no ano (reassistir conta, como no diário do Letterboxd). */
  filmes: number;
  /** Filmes diferentes no ano. */
  filmesDiferentes: number;
  /** Minutos de filme no ano (só filme com duração conhecida). */
  minutos: number;
  /** Quantas sessões de filme não tinham duração (pra dizer "pelo menos"). */
  semDuracao: number;
  /** Média das notas do ano (em estrelas, 0,5–5), ou null sem nota. */
  notaMedia: number | null;
  generos: { genero: string; n: number }[];
  porMes: number[];
  seriesTerminadas: number;
  amei: number;
  reassistidos: number;
  /** O filme mais bem avaliado do ano (empate: o mais recente). */
  destaque: ItemCinema | null;
}

export const numerosDoAno = (itens: ItemCinema[], ano: number): NumerosDoAno => {
  const prefixo = `${ano}-`;
  const porMes = Array.from({ length: 12 }, () => 0);
  const generos = new Map<string, number>();
  const diferentes = new Set<string>();
  const series = new Set<string>();
  let filmes = 0, minutos = 0, semDuracao = 0, somaNotas = 0, comNota = 0, amei = 0, reassistidos = 0;
  let destaque: { item: ItemCinema; nota: number; data: string } | null = null;
  for (const item of itens) {
    for (const s of item.sessoes) {
      if (!s.data.startsWith(prefixo)) continue;
      if (item.tipo === "serie") { series.add(item.id); continue; }
      // nota média e "amei" são de FILME, como os rótulos ao lado (horas, filmes) — série só conta em "séries terminadas"
      if (s.nota > 0) { somaNotas += s.nota; comNota += 1; }
      if (s.amei) amei += 1;
      filmes += 1;
      diferentes.add(item.id);
      if (s.reassistido) reassistidos += 1;
      porMes[Number(s.data.slice(5, 7)) - 1] += 1;
      if (item.duracaoMin) minutos += item.duracaoMin; else semDuracao += 1;
      for (const g of item.generos ?? []) generos.set(g, (generos.get(g) ?? 0) + 1);
      if (s.nota > 0 && (!destaque || s.nota > destaque.nota || (s.nota === destaque.nota && s.data > destaque.data))) destaque = { item, nota: s.nota, data: s.data };
    }
  }
  return {
    ano,
    filmes,
    filmesDiferentes: diferentes.size,
    minutos,
    semDuracao,
    notaMedia: comNota ? Math.round((somaNotas / comNota / 2) * 10) / 10 : null,
    generos: [...generos.entries()].map(([genero, n]) => ({ genero, n })).sort((a, b) => b.n - a.n || a.genero.localeCompare(b.genero)).slice(0, 5),
    porMes,
    seriesTerminadas: series.size,
    amei,
    reassistidos,
    destaque: destaque?.item ?? null,
  };
};

/** "41h" / "1h20" / "50 min". */
export const horasEmTexto = (min: number): string => {
  if (min <= 0) return "0h";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return h >= 10 || m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, "0")}`;
};

/** Ritmo da meta: quantos faltam e quantos por semana até 31/12. */
export const ritmoDaMeta = (feitos: number, meta: number, hoje: Date = new Date()): { faltam: number; porSemana: number } | null => {
  if (meta <= 0) return null;
  const faltam = Math.max(0, meta - feitos);
  const fim = new Date(hoje.getFullYear(), 11, 31);
  const semanas = Math.max(1, Math.ceil((fim.getTime() - hoje.getTime()) / (7 * 86400000)));
  return { faltam, porSemana: Math.ceil(faltam / semanas) };
};

// ── O que assistir hoje? ────────────────────────────────────────────────────────────────────────────────────────────
export type TempoDisponivel = "curto" | "medio" | "tanto-faz" | "episodio";
export const TEMPOS: { id: TempoDisponivel; rotulo: string; max?: number }[] = [
  { id: "curto", rotulo: "até 1h40", max: 100 },
  { id: "medio", rotulo: "até 2h15", max: 135 },
  { id: "tanto-faz", rotulo: "tanto faz" },
  { id: "episodio", rotulo: "um episódio" },
];

export interface FiltrosDoSorteio { tempo: TempoDisponivel; streaming?: string | null }

/** Quem pode sair no sorteio com estes filtros (sem sortear). */
export const candidatosDoSorteio = (itens: ItemCinema[], f: FiltrosDoSorteio): ItemCinema[] => {
  const max = TEMPOS.find((t) => t.id === f.tempo)?.max;
  return itens.filter((i) => {
    if (f.streaming && i.ondeAssistir !== f.streaming) return false;
    if (f.tempo === "episodio") return i.tipo === "serie" && i.status !== "visto";
    if (i.tipo !== "filme" || i.status !== "quero-ver") return false;
    // Duração desconhecida passa (a pessoa cadastrou à mão; esconder seria pior do que arriscar).
    return max === undefined || !i.duracaoMin || i.duracaoMin <= max;
  });
};

/**
 * Sorteia um título. Prioridade (★) pesa 2×. `evitar` = o que acabou de sair (o "sortear de novo" não repete quando
 * há outro). `aleatorio` é injetável pra teste.
 */
export const sortear = (itens: ItemCinema[], f: FiltrosDoSorteio, evitar?: string | null, aleatorio: () => number = Math.random): ItemCinema | null => {
  let lista = candidatosDoSorteio(itens, f);
  if (evitar && lista.length > 1) lista = lista.filter((i) => i.id !== evitar);
  if (!lista.length) return null;
  const pesos = lista.map((i) => (i.prioridade ? 2 : 1));
  const total = pesos.reduce((a, b) => a + b, 0);
  let r = aleatorio() * total;
  for (let k = 0; k < lista.length; k++) {
    r -= pesos[k];
    if (r < 0) return lista[k];
  }
  return lista[lista.length - 1];
};

/** Ordem da grade "Quero ver": prioridade primeiro, depois o mais recente adicionado. */
export const ordenarQueroVer = (itens: ItemCinema[]): ItemCinema[] =>
  itens
    .map((i, idx) => ({ i, idx }))
    .sort((a, b) => Number(!!b.i.prioridade) - Number(!!a.i.prioridade) || (a.i.adicionadoEm < b.i.adicionadoEm ? 1 : a.i.adicionadoEm > b.i.adicionadoEm ? -1 : b.idx - a.idx))
    .map((x) => x.i);

export const MESES_CURTOS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
export const NOMES_DOS_MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const DIAS_CURTOS = ["DOM", "SEG", "TER", "QUA", "QUI", "SEX", "SÁB"];
