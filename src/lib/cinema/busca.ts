/**
 * BUSCA DE FILMES E SÉRIES COM PÔSTER, SEM CHAVE E SEM DEPLOY (17/11).
 *
 * Testado com curl em 17/11 antes de escolher:
 *  - iTunes Search (o candidato óbvio): aceita CORS, mas `media=movie` devolve 0 resultado pra QUALQUER termo
 *    (duna, barbie, divertida mente; br e us) e, sem `media`, vem afogado em podcast e música. Descartado.
 *  - IMDb suggestion: ótimo, mas sem CORS (não roda no site). TVMaze: só série, em inglês.
 *  - ESCOLHIDA: Wikipédia em português. UM pedido por busca (prefixo do título + redirecionamentos + pôster +
 *    descrição + sinopse + id do Wikidata), com CORS (`origin=*`). O redirecionamento resolve o nome brasileiro:
 *    "Divertida Mente 2" → página "Inside Out 2", "Round 6" → "Squid Game" — e a tela mostra o nome que a pessoa
 *    digitou. Ao ESCOLHER um resultado, 1–2 pedidos ao Wikidata trazem duração e gêneros (opcional; falhou, segue).
 *  - A Wikimedia limita pedidos por IP (429 depois de ~10 seguidos do Mac). Por isso: busca só com 3+ letras, depois
 *    de uma pausa na digitação, com cache em memória — e qualquer falha vira "cadastre à mão", nunca um erro mudo.
 *
 * CAMINHO PREPARADO PRO TMDB: com `VITE_TMDB_KEY` no build, a busca e os detalhes vêm do TMDB (pt-BR, a melhor
 * fonte), e o resto da aba não muda. Sem a chave, nada do TMDB é chamado.
 */
import type { TipoCinema } from "./dados";

export interface ResultadoBusca {
  /** Identidade estável da fonte ("wp:Inside Out 2", "tmdb:movie:123"). */
  fonte: string;
  titulo: string;
  tituloOriginal?: string;
  ano?: number;
  tipo: TipoCinema;
  poster?: string;
  sinopse?: string;
  /** Linha curta pra diferenciar homônimos ("filme de 2024 dirigido por Walter Salles"). */
  descricao?: string;
  /** Id do Wikidata (Q…), pros detalhes. */
  wikidata?: string;
  /** Gênero que a própria descrição já diz ("filme de ANIMAÇÃO…") — o Wikidata às vezes lista só "comédia dramática". */
  generoDaDescricao?: string;
}

export interface DetalhesDoTitulo { duracaoMin?: number; generos?: string[]; ano?: number }

export class BuscaIndisponivel extends Error {
  constructor(public motivo: "limite" | "rede") { super(motivo); }
}

const WP = "https://pt.wikipedia.org/w/api.php";
const WD = "https://www.wikidata.org/w/api.php";

const tmdbKey = (): string | null => {
  try {
    // leitura PELO NOME (o Vite troca só isto); usar import.meta/env como valor cola o env inteiro no binário (trava do preparar-loja)
    const k = import.meta.env.VITE_TMDB_KEY as string | undefined;
    return k && k.trim() ? k.trim() : null;
  } catch { return null; }
};

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const tirarParenteses = (t: string) => t.replace(/\s*\([^)]*\)\s*$/, "").trim();

const RX_SERIE = /\b(s[ée]rie|miniss[ée]rie|telenovela|novela|reality|sitcom|anime|websérie|programa de televis[ãa]o)\b/i;
const RX_FILME = /\b(filme|document[áa]rio|longa-metragem|curta-metragem|cinebiografia)\b/i;
/** O que parece filme/série mas não é o título em si. */
const RX_FORA = /(epis[óo]dio|temporada|\blivro\b|[áa]lbum|can[çc][ãa]o|\bsingle\b|personagem|trilha sonora|jogo eletr|videojogo|desambigua|\blista de\b|franquia|pr[êe]mio|premia[çc][ãa]o|pe[çc]a de teatro)/i;

const anoDe = (...fontes: (string | undefined)[]): number | undefined => {
  for (const f of fontes) {
    const m = f?.match(/\b(18[89]\d|19\d\d|20\d\d)\b/);
    if (m) return Number(m[1]);
  }
  return undefined;
};

/** "(bra: Divertida Mente; prt: …)" / "(bra/prt: Ainda Estou Aqui)" / "(Brasil: O Vencedor)" → o nome no Brasil. */
const tituloBrasileiroNoTexto = (extract?: string): string | undefined => {
  const m = extract?.slice(0, 400).match(/\((?:bra(?:\/prt)?|Brasil)\s*:\s*([^;)]+)/i);
  return m ? m[1].trim().replace(/[.,]$/, "") : undefined;
};

/** Tira da sinopse o "(bra: …; prt: …)" / "(em inglês: …)" do começo — o título já mostra o nome brasileiro. */
export const limparSinopse = (extract?: string): string | undefined => {
  const t = extract?.trim().replace(/\s*\((?:bra|prt|Brasil|Portugal|em inglês|no original)\b[^)]*\)/i, "").replace(/\s+([,.])/g, "$1").trim();
  // curta de propósito: vai pra chave da conta, e muitos títulos com sinopse longa deixariam a chave pesada (≥50 KB)
  return t ? (t.length > 320 ? `${t.slice(0, 317).replace(/\s+\S*$/, "")}…` : t) : undefined;
};

interface PaginaWp {
  pageid?: number; title: string; index?: number; description?: string; extract?: string;
  thumbnail?: { source?: string }; pageprops?: { wikibase_item?: string }; missing?: boolean;
}
interface RespostaWp { query?: { pages?: PaginaWp[]; redirects?: { from: string; to: string }[] } }

/**
 * Transforma a resposta da Wikipédia em resultados (função pura — o teste usa respostas reais gravadas).
 * Só fica o que é filme ou série; o nome mostrado é o que a pessoa buscou quando veio de redirecionamento.
 */
export const interpretarWikipedia = (resposta: RespostaWp, termo: string): ResultadoBusca[] => {
  const paginas = [...(resposta.query?.pages ?? [])].filter((p) => !p.missing).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const redirs = resposta.query?.redirects ?? [];
  const t = semAcento(termo.trim());
  const out: ResultadoBusca[] = [];
  for (const p of paginas) {
    const desc = p.description ?? "";
    const base = `${desc} ${p.title}`;
    const comeco = (p.extract ?? "").slice(0, 260);
    let tipo: TipoCinema | null = null;
    if (RX_FORA.test(desc) || /\(.*(epis[óo]dio|temporada|livro|álbum|canção|desambiguação).*\)/i.test(p.title)) continue;
    // O que é mais confiável primeiro: o parêntese do título ("(filme de 2015)", "(série de televisão)") e o COMEÇO da
    // descrição ("filme de 2024…"); só depois qualquer menção ("baseado na série…" não pode virar série).
    const parenteses = p.title.match(/\(([^)]*)\)/)?.[1] ?? "";
    if (/^filme|document/i.test(parenteses) || /^(filme|document[áa]rio|longa|curta|cinebiografia)/i.test(desc)) tipo = "filme";
    else if (/^(s[ée]rie|miniss[ée]rie|telenovela|novela|programa)/i.test(parenteses) || /^(s[ée]rie|miniss[ée]rie|telenovela|novela|reality|sitcom|anime)/i.test(desc)) tipo = "serie";
    else if (RX_SERIE.test(base)) tipo = "serie";
    else if (RX_FILME.test(base)) tipo = "filme";
    else if (!desc && RX_SERIE.test(comeco)) tipo = "serie";
    else if (!desc && RX_FILME.test(comeco)) tipo = "filme";
    if (!tipo) continue;
    const doRedir = redirs.filter((r) => r.to === p.title).map((r) => r.from);
    const nomeBuscado = doRedir.find((f) => semAcento(f).startsWith(t)) ?? doRedir[0];
    const brasil = tituloBrasileiroNoTexto(p.extract);
    const original = tirarParenteses(p.title);
    const titulo = tirarParenteses(nomeBuscado ?? brasil ?? original);
    // gênero que a descrição já diz ("filme de animação…", "documentário…"): entra na frente dos do Wikidata
    const generoDaDescricao = /anima[çc][ãa]o/i.test(desc) ? "Animação" : /document[áa]rio/i.test(desc) ? "Documentário" : undefined;
    out.push({
      generoDaDescricao,
      fonte: `wp:${p.title}`,
      titulo,
      tituloOriginal: semAcento(original) !== semAcento(titulo) ? original : undefined,
      ano: anoDe(p.title.match(/\(([^)]*)\)/)?.[1], desc, comeco),
      tipo,
      poster: p.thumbnail?.source?.startsWith("https://") ? p.thumbnail.source.replace(/\?.*$/, "") : undefined,
      sinopse: limparSinopse(p.extract),
      descricao: desc || undefined,
      wikidata: p.pageprops?.wikibase_item,
    });
  }
  // Mesmo título em duas páginas (ex.: página e redirecionamento) → fica o primeiro.
  const vistos = new Set<string>();
  return out.filter((r) => (vistos.has(r.fonte) ? false : (vistos.add(r.fonte), true))).slice(0, 8);
};

const cache = new Map<string, Promise<ResultadoBusca[]>>();

const pedir = async <T,>(url: string): Promise<T> => {
  let r: Response;
  try {
    r = await fetch(url);
  } catch {
    throw new BuscaIndisponivel("rede");
  }
  if (r.status === 429) throw new BuscaIndisponivel("limite");
  if (!r.ok) throw new BuscaIndisponivel("rede");
  return (await r.json()) as T;
};

const urlWp = (params: Record<string, string>) =>
  `${WP}?${new URLSearchParams({
    action: "query", format: "json", formatversion: "2", origin: "*", redirects: "1",
    prop: "pageimages|description|extracts|pageprops", ppprop: "wikibase_item", piprop: "thumbnail", pithumbsize: "342",
    exintro: "1", explaintext: "1", exsentences: "2", exlimit: "15", ...params,
  })}`;

const buscarNaWikipedia = async (termo: string): Promise<ResultadoBusca[]> => {
  const porPrefixo = await pedir<RespostaWp>(urlWp({ generator: "prefixsearch", gpsnamespace: "0", gpslimit: "15", gpssearch: termo }));
  const achados = interpretarWikipedia(porPrefixo, termo);
  if (achados.length) return achados;
  // Nenhum título começa assim (erro de digitação, nome do meio): busca no texto, filtrando do mesmo jeito.
  const porTexto = await pedir<RespostaWp>(urlWp({ generator: "search", gsrnamespace: "0", gsrlimit: "15", gsrsearch: termo }));
  return interpretarWikipedia(porTexto, termo);
};

// ── TMDB (só com VITE_TMDB_KEY) ──────────────────────────────────────────────────────────────────────────────────────
interface ResultadoTmdb { id: number; media_type?: string; title?: string; name?: string; original_title?: string; original_name?: string; release_date?: string; first_air_date?: string; poster_path?: string | null; overview?: string }
export const interpretarTmdb = (json: { results?: ResultadoTmdb[] }): ResultadoBusca[] =>
  (json.results ?? [])
    .filter((r) => r.media_type === "movie" || r.media_type === "tv")
    .slice(0, 8)
    .map((r) => {
      const tipo: TipoCinema = r.media_type === "tv" ? "serie" : "filme";
      const titulo = (r.title ?? r.name ?? "").trim();
      const original = (r.original_title ?? r.original_name ?? "").trim();
      return {
        fonte: `tmdb:${r.media_type}:${r.id}`,
        titulo,
        tituloOriginal: original && original !== titulo ? original : undefined,
        ano: anoDe(r.release_date ?? r.first_air_date),
        tipo,
        poster: r.poster_path ? `https://image.tmdb.org/t/p/w342${r.poster_path}` : undefined,
        sinopse: r.overview?.trim() || undefined,
      };
    })
    .filter((r) => r.titulo);

const buscarNoTmdb = async (termo: string, chave: string) =>
  interpretarTmdb(await pedir(`https://api.themoviedb.org/3/search/multi?${new URLSearchParams({ api_key: chave, query: termo, language: "pt-BR", region: "BR", include_adult: "false" })}`));

/**
 * Busca (com cache). Lança BuscaIndisponivel quando a fonte não respondeu — a tela oferece o cadastro à mão.
 * O pedido NÃO é cancelável de propósito (revisão 17/11): a promessa vai pro cache, e um cancelamento deixaria no
 * cache uma promessa morta pra próxima busca igual (girando pra sempre). Quem desistiu só ignora a resposta.
 */
export const buscarTitulos = (termo: string): Promise<ResultadoBusca[]> => {
  const t = termo.trim().replace(/\s+/g, " ");
  if (t.length < 3) return Promise.resolve([]);
  const k = semAcento(t);
  const doCache = cache.get(k);
  if (doCache) return doCache;
  const chave = tmdbKey();
  const p = chave ? buscarNoTmdb(t, chave) : buscarNaWikipedia(t);
  cache.set(k, p);
  p.catch(() => cache.delete(k));
  return p;
};

// ── Detalhes ao escolher (duração, gêneros) ──────────────────────────────────────────────────────────────────────────
/** "filme de ficção científica" → "Ficção científica"; "comédia dramática" → "Comédia dramática". */
export const generoLimpo = (rotulo: string): string | null => {
  const t = rotulo
    .replace(/^(filme|cinema|s[ée]rie de televis[ãa]o|s[ée]rie|programa de televis[ãa]o)\s+(de\s+|do\s+|da\s+)?/i, "")
    .replace(/\s+(film|filme)$/i, "")
    .trim();
  if (!t || t.length > 28 || /^Q\d+$/.test(t)) return null;
  return t.charAt(0).toUpperCase() + t.slice(1);
};

interface EntidadeWd { claims?: Record<string, { mainsnak?: { datavalue?: { value?: unknown } } }[]>; labels?: Record<string, { value: string }> }

/** Duração (P2047, em minutos ou horas), gêneros (P136) e ano (P577/P580) — puro, pro teste. */
export const interpretarWikidata = (ent: EntidadeWd | undefined, rotulos: Record<string, EntidadeWd> = {}): DetalhesDoTitulo => {
  if (!ent?.claims) return {};
  const valor = (p: string) => ent.claims?.[p]?.[0]?.mainsnak?.datavalue?.value;
  const d = valor("P2047") as { amount?: string; unit?: string } | undefined;
  let duracaoMin: number | undefined;
  if (d?.amount) {
    const n = Math.abs(Number(d.amount));
    const unidade = d.unit?.split("/").pop();
    const min = unidade === "Q25235" ? n * 60 : unidade === "Q11574" ? n / 60 : n; // hora / segundo / minuto (Q7727)
    if (Number.isFinite(min) && min > 0 && min < 1500) duracaoMin = Math.round(min);
  }
  const tempo = (valor("P577") ?? valor("P580")) as { time?: string } | undefined;
  const ano = tempo?.time ? Number(tempo.time.slice(1, 5)) || undefined : undefined;
  const ids = (ent.claims.P136 ?? []).map((c) => (c.mainsnak?.datavalue?.value as { id?: string } | undefined)?.id).filter((x): x is string => !!x);
  const generos = [...new Set(ids.map((id) => {
    const l = rotulos[id]?.labels;
    const r = l?.["pt-br"]?.value ?? l?.pt?.value;
    return r ? generoLimpo(r) : null;
  }).filter((g): g is string => !!g))].slice(0, 3);
  return { duracaoMin, ano, generos: generos.length ? generos : undefined };
};

/** Detalhes do título escolhido. Nunca lança: sem resposta = sem detalhe (a pessoa completa se quiser). */
export const buscarDetalhes = async (r: ResultadoBusca): Promise<DetalhesDoTitulo> => {
  try {
    const chave = tmdbKey();
    if (chave && r.fonte.startsWith("tmdb:")) {
      const [, tipo, id] = r.fonte.split(":");
      const j = await pedir<{ runtime?: number; episode_run_time?: number[]; genres?: { name: string }[] }>(`https://api.themoviedb.org/3/${tipo}/${id}?${new URLSearchParams({ api_key: chave, language: "pt-BR" })}`);
      return { duracaoMin: j.runtime || j.episode_run_time?.[0] || undefined, generos: j.genres?.map((g) => g.name).slice(0, 3) };
    }
    if (!r.wikidata) return r.generoDaDescricao ? { generos: [r.generoDaDescricao] } : {};
    const base = { action: "wbgetentities", format: "json", origin: "*" };
    const e = await pedir<{ entities?: Record<string, EntidadeWd> }>(`${WD}?${new URLSearchParams({ ...base, ids: r.wikidata, props: "claims" })}`);
    const ent = e.entities?.[r.wikidata];
    const ids = (ent?.claims?.P136 ?? []).map((c) => (c.mainsnak?.datavalue?.value as { id?: string } | undefined)?.id).filter((x): x is string => !!x).slice(0, 6);
    let rotulos: Record<string, EntidadeWd> = {};
    if (ids.length) {
      try {
        rotulos = (await pedir<{ entities?: Record<string, EntidadeWd> }>(`${WD}?${new URLSearchParams({ ...base, ids: ids.join("|"), props: "labels", languages: "pt-br|pt" })}`)).entities ?? {};
      } catch { /* sem gêneros */ }
    }
    const d = interpretarWikidata(ent, rotulos);
    if (r.generoDaDescricao) d.generos = [r.generoDaDescricao, ...(d.generos ?? []).filter((g) => g !== r.generoDaDescricao)].slice(0, 3);
    return d;
  } catch {
    return {};
  }
};

/** Sugestões do estado vazio (um toque busca o título). Clássicos + recentes que o público conhece. */
export const SUGESTOES_DE_BUSCA = ["Ainda Estou Aqui", "Divertida Mente 2", "Orgulho e Preconceito", "Bridgerton"];
