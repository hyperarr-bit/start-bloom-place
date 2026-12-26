import { useState, useMemo, useRef, useEffect, lazy, Suspense } from "react";
import { useAbasOcultas } from "@/hooks/use-abas-ocultas";
import { AbasOcultaveis } from "@/components/ui/abas-ocultaveis";
import { IconeDoModulo } from "@/components/modules/IconeDoModulo";
import { useSetTrackedTab } from "@/hooks/use-module-tracker";
import { useScrollActiveTabIntoView } from "@/hooks/use-scroll-active-tab";
import { usePersistedState } from "@/hooks/use-persisted-state";
import { useVoltarDoModulo } from "@/lib/volta-da-demo";
import { ArrowLeft, Plus, X, Trash2, Search, Edit2, BookOpen, Link, Loader2, Star, MessageCircle, Calendar, Target, Hash, Info, Camera, ChevronDown, ChevronRight } from "lucide-react";
import { localDayKey, parseLocalDay, dataSegura } from "@/lib/utils";
import { uploadFromInput } from "@/lib/image-upload";
import { limparLivros } from "@/lib/biblioteca-limpeza";
import { avisarApagado } from "@/lib/desfazer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { BoasVindasDoModulo } from "@/components/cartoes-modulo/BoasVindasDoModulo";
import { introLigada } from "@/lib/intro-modulo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { MesDoCabecalho } from "@/components/MesDoCabecalho";
import { SpotlightOverlay } from "@/components/onboarding/SpotlightOverlay";
import { supabase } from "@/integrations/supabase/client";
import { differenceInDays, differenceInCalendarDays, addDays, format } from "date-fns";
import { ptBR } from "date-fns/locale";

// ── Types ──
interface BookQuote {
  id: string;
  text: string;
  page: number;
  tags: string[];
}

/* PEDIDO DE CLIENTE PAGANTE (09/09): "estou adicionando meus livros no
   catálogo para ter uma meta de leitura. Vi que tem anotações. Mas abre um
   campo abaixo das anotações para a SINOPSE, pois estou usando as anotações
   para isso. Também um campo para separar livro FÍSICO e E-BOOK, e o que é
   APOSTILA DE CURSO. E que tenha como adicionar FOTO do livro, se não
   acharmos o link."

   Os dois campos novos são OPCIONAIS de propósito: a chave `lib-books` já
   está gravada em centenas de contas sem eles, e nada aqui pode exigir
   migração. Quem lê essa chave fora daqui (ReadingWidget, badges-vida,
   reagendar, retrospectiva) só olha status/pages/currentPage — campo a mais
   não incomoda ninguém. */
export type BookFormat = "fisico" | "ebook" | "audiobook" | "apostila";

interface Book {
  id: string;
  title: string;
  author: string;
  cover: string;
  status: "lendo" | "lido" | "quero-ler" | "abandonado";
  rating: number;
  genre: string;
  pages: number;
  currentPage: number;
  notes: string;
  startDate: string;
  endDate: string;
  goalDate: string;
  quotes: BookQuote[];
  lentTo: string;
  lentDate: string;
  lentReturnDate: string;
  /** Sinopse (do que o livro trata) — separada das anotações porque a
   *  cliente usava "Anotações" pra guardar a sinopse e ficava sem lugar pras
   *  anotações de verdade. Preenchida sozinha pelo import por link. */
  synopsis?: string;
  /** Físico / e-book / audiobook / apostila de curso. Livro antigo não tem —
   *  e aí NÃO ganha selo (nunca "undefined" na tela). */
  format?: BookFormat;
}

export const FORMATOS_DO_LIVRO: { v: BookFormat; l: string; icon: string }[] = [
  { v: "fisico", l: "Físico", icon: "📕" },
  { v: "ebook", l: "E-book", icon: "📱" },
  { v: "audiobook", l: "Audiobook", icon: "🎧" },
  { v: "apostila", l: "Apostila de curso", icon: "📎" },
];

/** Selo do formato pra tela. Devolve null pra livro sem formato OU com valor
 *  que a lista não conhece (dado de outra versão) — quem chama não renderiza
 *  nada nesses casos. */
export const rotuloDoFormato = (f: unknown): string | null => {
  const achado = FORMATOS_DO_LIVRO.find(x => x.v === f);
  return achado ? `${achado.icon} ${achado.l}` : null;
};

const genId = () => crypto.randomUUID();

/** Página atual válida (26/09, varredura). Livro SEM total de páginas não tem
 *  teto — antes o teto era `pages` (0) e o campo voltava vazio a cada dígito.
 *  Com total, não passa dele ("400/320" na estante). */
export const paginaValida = (pagina: number, total: number): number => {
  const p = Number.isFinite(pagina) ? Math.max(0, Math.floor(pagina)) : 0;
  return total > 0 ? Math.min(total, p) : p;
};

/** Meta anual a partir do rascunho digitado, validada só ao SAIR do campo
 *  (26/09, varredura): gravar a cada tecla com mínimo 1 fazia o campo vazio
 *  virar "1" na hora — digitar 5 dava 15, 20 dava 120. Vazio ou lixo mantém a
 *  meta de antes; o resto fica entre 1 e 999 (a estante do desafio desenha
 *  um espaço por livro da meta). */
export const metaDoRascunho = (texto: string, atual: number): number => {
  const n = Number(String(texto).trim().replace(",", "."));
  if (!String(texto).trim() || !Number.isFinite(n)) return atual;
  return Math.min(999, Math.max(1, Math.round(n)));
};

/** Devolução do empréstimo comparando DIAS LOCAIS (26/09, varredura):
 *  `new Date("2026-09-26")` é meia-noite UTC = 21h do dia 25 no Brasil, então
 *  devolução marcada pra HOJE já aparecia "⚠️ ATRASADO" (e amanhã, "0d").
 *  Atrasado só a partir do dia seguinte ao combinado. */
export const situacaoDevolucao = (dataDevolucao: string | undefined, hoje: string = localDayKey()): { atrasado: boolean; diasRestantes: number | null } => {
  if (!dataDevolucao || !/^\d{4}-\d{2}-\d{2}$/.test(dataDevolucao)) return { atrasado: false, diasRestantes: null };
  const diasRestantes = differenceInCalendarDays(parseLocalDay(dataDevolucao), parseLocalDay(hoje));
  return { atrasado: diasRestantes < 0, diasRestantes };
};

/** "AAAA-MM-DD" vira dia LOCAL; outro formato gravado passa pelo Date normal. */
const diaLocal = (valor: string) => (/^\d{4}-\d{2}-\d{2}$/.test(valor) ? parseLocalDay(valor) : new Date(valor));

/* TELA LARGA (pedido de cliente pagante, 10/09, print da estante num
   monitor em modo escuro): "nesse espaço branco não dá pra colocar
   anotações e a sinopse para aparecer? Porque toda vez ter que abrir para
   ver é sacanagem". A partir de 768px (o mesmo corte do useIsMobile do
   repo — a definição da casa de "celular") a linha do livro tem espaço
   sobrando à direita do título, e sinopse/anotações ficam ali sem toque.
   Decidido em JS e não só em classe md:, porque o que renderiza é
   DIFERENTE (com toque × sem toque), não só escondido — e assim o jsdom
   testa os dois com matchMedia mockado. Estado inicial lido na hora, sem
   piscar layout de computador no celular. */
const CONSULTA_TELA_LARGA = "(min-width: 768px)";
const useTelaLarga = () => {
  const [larga, setLarga] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.(CONSULTA_TELA_LARGA)?.matches);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mql = window.matchMedia(CONSULTA_TELA_LARGA);
    const aoMudar = () => setLarga(!!mql.matches);
    mql.addEventListener?.("change", aoMudar);
    aoMudar();
    return () => mql.removeEventListener?.("change", aoMudar);
  }, []);
  return larga;
};

const TABS = [
  { v: "lendo", l: "Lendo Agora", icon: "📖" },
  { v: "estante", l: "Estante", icon: "📚" },
  // 17/11 (pedido do dono): filmes e séries — components/cinema, chaves lib-cinema*. Fica na 3ª casa pra aparecer
  // sem rolar a fileira no celular; quem já organizou as abas recebe ela logo depois da Estante (ordenarAbas).
  { v: "cinema", l: "Cinema", icon: "🎬" },
  { v: "insights", l: "Insights", icon: "💡" },
  { v: "emprestados", l: "Emprestados", icon: "📤" },
  { v: "desafio", l: "Desafio", icon: "🏆" },
];
/** 1.0.22: no formato da fileira com "Organizar abas" (components/ui/abas-ocultaveis). */
const ABAS_BIBLIOTECA = TABS.map((t) => ({ id: t.v, label: t.l, icon: t.icon }));

const bookGenres = ["Ficção", "Não-Ficção", "Fantasia", "Romance", "Sci-Fi", "Terror", "Autoajuda", "Negócios", "Biografia", "Técnico", "HQ/Mangá", "Outro"];

const StarRating = ({ value, onChange, size = "w-4 h-4" }: { value: number; onChange?: (v: number) => void; size?: string }) => (
  <div className="flex gap-0.5">
    {[1, 2, 3, 4, 5].map(i => (
      <Star key={i} className={`${size} cursor-pointer transition-colors ${i <= value ? "text-yellow-500 fill-yellow-500" : "text-muted-foreground/30"}`}
        onClick={() => onChange?.(i)} />
    ))}
  </div>
);

// ── URL Import ──
/* A function fetch-book-metadata SEMPRE devolveu `description`, mas o app
   jogava fora — só lia title/author/cover. Agora ela vira a sinopse do
   formulário (pedido de 09/09), e a pessoa edita se quiser. */
const ImportFromUrl = ({ onImport }: { onImport: (data: { title: string; author: string; cover: string; synopsis: string }) => void }) => {
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);

  const fetchMetadata = async () => {
    if (!url.trim()) return;
    setLoading(true);
    try {
      const { data } = await supabase.functions.invoke('fetch-book-metadata', { body: { url: url.trim() } });
      if (data?.success && data.data) {
        onImport({
          title: data.data.title || "",
          author: data.data.author || "",
          cover: data.data.cover || "",
          synopsis: typeof data.data.description === "string" ? data.data.description.trim() : "",
        });
        setUrl("");
      }
    } catch (err) { console.error('Failed to fetch metadata:', err); }
    finally { setLoading(false); }
  };

  return (
    <div className="rounded-lg border-2 border-dashed border-orange-300 dark:border-orange-700 bg-orange-50/50 dark:bg-orange-950/20 p-3">
      <p className="text-[10px] font-black uppercase tracking-wider text-orange-700 dark:text-orange-400 mb-2 flex items-center gap-1">
        <Link className="w-3 h-3" /> IMPORTAR DE URL (AMAZON, GOODREADS...)
      </p>
      <div className="flex gap-1.5">
        <Input value={url} onChange={e => setUrl(e.target.value)} placeholder="Cole o link do livro aqui..."
          className="h-8 text-xs flex-1" onKeyDown={e => e.key === "Enter" && fetchMetadata()} />
        <Button size="sm" className="h-8 px-3 bg-orange-500 hover:bg-orange-600 text-white" onClick={fetchMetadata} disabled={loading || !url.trim()} aria-label="Importar dados do link">
          {loading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Link className="w-3 h-3" />}
        </Button>
      </div>
    </div>
  );
};

/* A aba Cinema vem em pedaço próprio do bundle: quem só lê livros não baixa o cinema. */
const AbaCinema = lazy(() => import("@/components/cinema/AbaCinema"));

// ── Main Component ──
const Biblioteca = () => {
  // seta ←: no app, o hub; na demo, o destino do botão de baixo dela (P5, 30/09 — antes, /auth)
  const voltarDoModulo = useVoltarDoModulo();
  const [booksBrutos, setBooks] = usePersistedState<Book[]>("lib-books", []);
  /* LIMPEZA NA LEITURA (10/09): quem importou por link antes da correção de
     09/09 ficou com "Seguir" de autor, "Jo&atilde;o" e "… eBook : Prado,
     Rafa" gravados em lib-books. Limpa AO LER, sem gravar de volta sozinho:
     usePersistedState grava no Supabase, e escrita de mount é exatamente o
     padrão do bug de 16/07 — chave pesada ainda não buscada chega como [] e
     a "limpeza" apagaria a estante inteira no servidor. A versão limpa vai
     pro banco quando a pessoa mexe no livro (openEdit recebe o livro já
     limpo). limparLivros devolve o MESMO array se nada mudou. */
  const books = useMemo(() => limparLivros(booksBrutos), [booksBrutos]);
  const [yearGoal, setYearGoal] = usePersistedState<number>("lib-year-goal", 12);
  const [pagesHintDismissed, setPagesHintDismissed] = usePersistedState<boolean>("lib-pages-hint-dismissed", false);
  const [tab, setTab] = useState("lendo");
  const abasDoModulo = useAbasOcultas("biblioteca", ABAS_BIBLIOTECA);
  useSetTrackedTab(tab);

  // ── Form State ──
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState<Partial<Book>>({ status: "quero-ler", rating: 0, pages: 0, currentPage: 0, genre: "Ficção", quotes: [], lentTo: "", lentDate: "", lentReturnDate: "", goalDate: "" });

  // ── Quote Form State ──
  const [quoteBookId, setQuoteBookId] = useState<string | null>(null);
  const [quoteText, setQuoteText] = useState("");
  const [quotePage, setQuotePage] = useState("");
  const [quoteTags, setQuoteTags] = useState("");

  // ── Search/Filter ──
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [filterFormat, setFilterFormat] = useState<string>("all");
  const [filterTag, setFilterTag] = useState<string>("all");

  // ── Foto da capa (pedido de 09/09: "adicionar FOTO do livro, se não
  //    acharmos o link") ──
  // Estado fica AQUI e não dentro de BookForm: BookForm é chamado como
  // função ({showForm && BookForm()}), então hook lá dentro seria hook
  // condicional do componente pai.
  const capaInputRef = useRef<HTMLInputElement>(null);
  // O formulário abre onde a pessoa está olhando. Editar: logo abaixo do
  // livro clicado (antes nascia no topo da aba e quem estava no fim da
  // estante tinha que rolar até lá em cima — cliente na web, 11/09). Novo:
  // continua no topo, e a página rola até ele — o "+" flutuante fica no pé.
  const formRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!showForm) return;
    formRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [showForm, editId]);
  const [subindoCapa, setSubindoCapa] = useState(false);
  const [erroCapa, setErroCapa] = useState("");

  // ── Derived Data ──
  /* VÁRIOS LIVROS AO MESMO TEMPO (26/09, varredura): "Lendo agora" mostrava
     só o primeiro "lendo" — o segundo sumia da aba e a página dele só mudava
     editando o livro. Agora o card lista todos: o livro em foco fica grande
     (ritmo, citações e abandonar valem pra ele) e os outros aparecem embaixo,
     com a página à mão e um toque pra trocar o foco. */
  const [focoLeituraId, setFocoLeituraId] = useState<string | null>(null);
  const lendoAgora = books.filter(b => b.status === "lendo");
  const currentBook = lendoAgora.find(b => b.id === focoLeituraId) ?? lendoAgora[0];
  const outrosLendo = lendoAgora.filter(b => b.id !== currentBook?.id);
  const booksRead = books.filter(b => b.status === "lido");
  const currentYear = new Date().getFullYear();
  // Só os lidos DESTE ano: a estante do desafio 2026 mostrava livro de 2025
  // (26/09, varredura). endDate é dia local "AAAA-MM-DD".
  const lidosNoAno = booksRead.filter(b => typeof b.endDate === "string" && b.endDate.startsWith(String(currentYear)));
  const booksReadThisYear = lidosNoAno.length;
  // Meta: rascunho em texto enquanto a pessoa digita; grava ao sair do campo.
  const [metaRascunho, setMetaRascunho] = useState<string | null>(null);
  const metaAno = Number.isFinite(yearGoal) && yearGoal >= 1 ? Math.min(999, Math.floor(yearGoal)) : 12;
  const salvarMeta = () => {
    if (metaRascunho === null) return;
    const nova = metaDoRascunho(metaRascunho, metaAno);
    if (nova !== yearGoal) setYearGoal(nova);
    setMetaRascunho(null);
  };
  /* META QUE NÃO CONTAVA (09/09): a meta do ano só soma "lido" COM endDate do
     ano, mas o campo FIM nunca se preenchia sozinho — a cliente marcava lido,
     a meta ficava em 0/12 e ela achava que a meta não funcionava. Daqui pra
     frente o save preenche FIM com hoje; o que já estava gravado sem data
     aparece na aba Desafio com um toque pra contar. */
  const lidosSemData = booksRead.filter(b => !b.endDate);
  const totalPagesRead = books.reduce((s, b) => s + (b.status === "lido" ? (b.pages || 0) : (b.currentPage || 0)), 0);

  const allQuotes = useMemo(() => {
    const q: (BookQuote & { bookTitle: string; bookAuthor: string })[] = [];
    books.forEach(b => (b.quotes || []).forEach(qt => q.push({ ...qt, bookTitle: b.title, bookAuthor: b.author })));
    return q;
  }, [books]);

  const allTags = useMemo(() => {
    const tags = new Set<string>();
    allQuotes.forEach(q => q.tags.forEach(t => tags.add(t)));
    return Array.from(tags).sort();
  }, [allQuotes]);

  const filteredQuotes = filterTag === "all" ? allQuotes : allQuotes.filter(q => q.tags.includes(filterTag));

  const lentBooks = books.filter(b => b.lentTo);

  // ── Book CRUD ──
  const emptyForm = (): Partial<Book> => ({ status: "quero-ler", rating: 0, pages: 0, currentPage: 0, genre: "Ficção", quotes: [], lentTo: "", lentDate: "", lentReturnDate: "", goalDate: "", notes: "", cover: "", author: "", title: "", startDate: "", endDate: "" });

  const openNew = () => { setForm(emptyForm()); setEditId(null); setShowForm(true); };
  const openEdit = (b: Book) => { setForm({ ...b }); setEditId(b.id); setShowForm(true); };

  const save = () => {
    if (!form.title) return;
    // Rede de segurança da meta: "lido" sem FIM ganha o dia de HOJE (dia
    // LOCAL — toISOString depois das 21h vira amanhã, bug real de 16/07).
    const comFim: Partial<Book> = form.status === "lido" && !form.endDate ? { ...form, endDate: localDayKey() } : form;
    // Página atual não passa do total quando há total (26/09: "400/320").
    const pronto: Partial<Book> = { ...comFim, currentPage: paginaValida(Number(comFim.currentPage) || 0, Number(comFim.pages) || 0) };
    if (editId) {
      setBooks(prev => prev.map(b => b.id === editId ? { ...b, ...pronto, quotes: b.quotes || [] } as Book : b));
    } else {
      setBooks(prev => [...prev, { ...emptyForm(), ...pronto, id: genId(), quotes: [] } as Book]);
    }
    setShowForm(false); setEditId(null);
  };

  /** Aba Desafio: livros "lido" gravados antes de 09/09 sem data de fim
   *  passam a contar no ano corrente com um toque. Data = hoje (dia local),
   *  não 01/01 — 01/01 leria como "terminei no Ano Novo", que é mentira. */
  const contarLidosSemDataEsteAno = () => {
    const hoje = localDayKey();
    setBooks(prev => prev.map(b => b.status === "lido" && !b.endDate ? { ...b, endDate: hoje } : b));
  };

  const subirCapa = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setSubindoCapa(true); setErroCapa("");
    try {
      // Storage (WebP + URL assinada), NUNCA base64 no `cover`: base64 de uma
      // foto de celular tem ~200KB e inflaria a chave lib-books além dos 50KB
      // que a carga inicial pula (bug dos dados sumindo, 16/07). Mesmo bucket
      // e helper do quadro dos sonhos (hiperfoco), subpasta própria.
      const url = await uploadFromInput(e, "dream-board", "biblioteca");
      if (url) setForm(p => ({ ...p, cover: url }));
      else setErroCapa("Não deu pra subir a foto. Entre na sua conta e tente de novo, ou cole o link da capa.");
    } catch (err) {
      console.error("[biblioteca] capa:", err);
      setErroCapa("Não deu pra subir a foto. Tente de novo.");
    } finally { setSubindoCapa(false); }
  };

  /* APAGAR SEM VOLTA (26/09, varredura): a lixeira ficava a 2 px do lápis e
     apagava na hora — livro com citações, anotações e progresso. Apaga já e
     oferece Desfazer; o livro volta no mesmo lugar da estante, do jeito que
     estava gravado. */
  const remove = (id: string) => {
    const idx = booksBrutos.findIndex(b => b.id === id);
    const livro = booksBrutos[idx];
    if (!livro) return;
    setBooks(prev => prev.filter(b => b.id !== id));
    if (editId === id) { setShowForm(false); setEditId(null); }
    const titulo = books.find(b => b.id === id)?.title || "Livro";
    avisarApagado(`"${titulo}" saiu da estante`, () =>
      setBooks(prev => (prev.some(b => b.id === id) ? prev : [...prev.slice(0, idx), livro, ...prev.slice(idx)])));
  };

  // Dias em que a pessoa mexeu na página de algum livro: é o "li hoje" que a
  // Home usa pra riscar "Continuar «livro»" e dar o ponto de leitura (11/09).
  const [readLog, setReadLog] = usePersistedState<string[]>("lib-read-log", []);
  const marcarLeituraHoje = () => {
    const hoje = localDayKey();
    if (!readLog.includes(hoje)) setReadLog([...readLog.slice(-60), hoje]);
  };
  const updatePage = (id: string, page: number) => {
    setBooks(prev => prev.map(b => b.id === id ? { ...b, currentPage: paginaValida(page, Number(b.pages) || 0) } : b));
    marcarLeituraHoje();
  };

  const abandonBook = (id: string) => {
    setBooks(prev => prev.map(b => b.id === id ? { ...b, status: "abandonado" as const } : b));
  };

  const addQuote = (bookId: string) => {
    if (!quoteText.trim()) return;
    const newQuote: BookQuote = {
      id: genId(),
      text: quoteText.trim(),
      page: parseInt(quotePage) || 0,
      tags: quoteTags.split(",").map(t => t.trim().replace(/^#/, "")).filter(Boolean).map(t => `#${t}`),
    };
    setBooks(prev => prev.map(b => b.id === bookId ? { ...b, quotes: [...(b.quotes || []), newQuote] } : b));
    setQuoteText(""); setQuotePage(""); setQuoteTags(""); setQuoteBookId(null);
  };

  // Citação também é texto que a pessoa digitou: apaga com Desfazer (26/09).
  const removeQuote = (bookId: string, quoteId: string) => {
    const lista = booksBrutos.find(b => b.id === bookId)?.quotes || [];
    const idx = lista.findIndex(q => q.id === quoteId);
    const citacao = lista[idx];
    setBooks(prev => prev.map(b => b.id === bookId ? { ...b, quotes: (b.quotes || []).filter(q => q.id !== quoteId) } : b));
    if (!citacao) return;
    avisarApagado("Citação apagada", () =>
      setBooks(prev => prev.map(b => {
        if (b.id !== bookId) return b;
        const atuais = b.quotes || [];
        return atuais.some(q => q.id === quoteId) ? b : { ...b, quotes: [...atuais.slice(0, idx), citacao, ...atuais.slice(idx)] };
      })));
  };

  // ── Pace Calculator ──
  const calcPace = (book: Book) => {
    if (!book.startDate || book.pages <= 0) return null;
    // datas "AAAA-MM-DD" como dia LOCAL (new Date lia em UTC: 1 dia antes no Brasil)
    const daysElapsed = Math.max(1, differenceInDays(new Date(), diaLocal(book.startDate)));
    const pagesPerDay = book.currentPage / daysElapsed;
    const remaining = book.pages - book.currentPage;
    const estFinish = pagesPerDay > 0 ? addDays(new Date(), Math.ceil(remaining / pagesPerDay)) : null;

    let neededPerDay: number | null = null;
    if (book.goalDate) {
      const daysLeft = Math.max(1, differenceInDays(diaLocal(book.goalDate), new Date()));
      neededPerDay = Math.ceil(remaining / daysLeft);
    }

    return { pagesPerDay: Math.round(pagesPerDay * 10) / 10, estFinish, neededPerDay, remaining };
  };

  // ── WhatsApp ──
  const sendWhatsApp = (book: Book) => {
    const msg = encodeURIComponent(`E aí, já terminou de ler meu livro "${book.title}"? A biblioteca do CORE tá cobrando a devolução! rs 📚`);
    window.open(`https://wa.me/?text=${msg}`, "_blank");
  };

  // ── Filtered books for Estante ──
  const filteredBooks = books.filter(b => {
    const q = search.toLowerCase();
    const matchSearch = (b.title || "").toLowerCase().includes(q) || (b.author || "").toLowerCase().includes(q);
    const matchStatus = filterStatus === "all" || b.status === filterStatus;
    const matchFormat = filterFormat === "all" || b.format === filterFormat;
    return matchSearch && matchStatus && matchFormat;
  });

  const statusGroups = [
    { key: "lendo", label: "📖 LENDO", bg: "bg-blue-200 dark:bg-blue-800/60", body: "bg-blue-50/80 dark:bg-blue-950/20" },
    { key: "quero-ler", label: "📋 QUERO LER", bg: "bg-amber-200 dark:bg-amber-800/60", body: "bg-amber-50/80 dark:bg-amber-950/20" },
    { key: "lido", label: "✅ LIDOS", bg: "bg-green-200 dark:bg-green-800/60", body: "bg-green-50/80 dark:bg-green-950/20" },
    { key: "abandonado", label: "⚰️ ABANDONADOS", bg: "bg-gray-200 dark:bg-gray-700/60", body: "bg-gray-50/80 dark:bg-gray-900/20" },
  ];

  // ── Book Form Modal ──
  const BookForm = () => (
    <div ref={formRef} className="rounded-xl border border-border overflow-hidden scroll-mt-32">
      <div className="bg-orange-300 dark:bg-orange-700/60 px-4 py-2.5 flex justify-between items-center">
        <span className="text-sm font-black uppercase tracking-wider">📖 {editId ? "EDITAR" : "NOVO"} LIVRO</span>
        <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setShowForm(false)}><X className="w-4 h-4" /></Button>
      </div>
      <div className="bg-orange-50/80 dark:bg-orange-950/20 p-4 space-y-3">
        <ImportFromUrl onImport={(data) => setForm(p => ({ ...p, title: data.title || p.title, author: data.author || p.author, cover: data.cover || p.cover, synopsis: data.synopsis || p.synopsis }))} />

        {form.cover && (
          <div className="flex justify-center">
            <img src={form.cover} alt="Capa" className="h-28 rounded-lg shadow-md object-cover" />
          </div>
        )}

        <Input placeholder="Título" value={form.title || ""} onChange={e => setForm(p => ({ ...p, title: e.target.value }))} className="h-9 text-sm" />
        <Input placeholder="Autor" value={form.author || ""} onChange={e => setForm(p => ({ ...p, author: e.target.value }))} className="h-9 text-sm" />
        {/* Capa: link OU foto do próprio livro ("se não acharmos o link").
            O input de arquivo fica escondido; o botão de câmera abre a
            galeria/câmera do celular (accept image/*). */}
        <div className="flex gap-1.5">
          <Input placeholder="URL da capa (opcional)" value={form.cover || ""} onChange={e => setForm(p => ({ ...p, cover: e.target.value }))} className="h-9 text-sm flex-1" />
          <Button type="button" size="sm" variant="outline" className="h-9 px-2.5 text-xs whitespace-nowrap" onClick={() => capaInputRef.current?.click()} disabled={subindoCapa} aria-label="Tirar ou escolher foto da capa">
            {subindoCapa ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
            <span className="ml-1">{subindoCapa ? "Subindo..." : "Foto"}</span>
          </Button>
          <input ref={capaInputRef} type="file" accept="image/*" className="hidden" onChange={subirCapa} aria-label="Escolher foto da capa" />
        </div>
        {erroCapa && <p className="text-[11px] text-destructive -mt-1">{erroCapa}</p>}
        <div className="grid grid-cols-2 gap-2">
          <Select value={form.genre || "Ficção"} onValueChange={v => setForm(p => ({ ...p, genre: v }))}>
            <SelectTrigger className="h-9 text-xs" aria-label="Gênero"><SelectValue /></SelectTrigger>
            <SelectContent>{bookGenres.map(g => <SelectItem key={g} value={g}>{g}</SelectItem>)}</SelectContent>
          </Select>
          {/* Virar "lido" já preenche o FIM com hoje (a pessoa ajusta se
              quiser): sem isso o livro não entrava na meta do ano. */}
          <Select value={form.status || "quero-ler"} onValueChange={v => setForm(p => ({ ...p, status: v as Book["status"], endDate: v === "lido" && !p.endDate ? localDayKey() : p.endDate }))}>
            <SelectTrigger className="h-9 text-xs" aria-label="Status"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="quero-ler">📋 Quero Ler</SelectItem>
              <SelectItem value="lendo">📖 Lendo</SelectItem>
              <SelectItem value="lido">✅ Lido</SelectItem>
              <SelectItem value="abandonado">⚰️ Abandonado</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {/* Formato (pedido de 09/09: "separar livro FÍSICO e E-BOOK, e o que
              é APOSTILA DE CURSO"). Sem valor = placeholder, nunca obriga. */}
          <Select value={form.format || ""} onValueChange={v => setForm(p => ({ ...p, format: v as BookFormat }))}>
            <SelectTrigger className="h-9 text-xs" aria-label="Formato"><SelectValue placeholder="Formato" /></SelectTrigger>
            <SelectContent>{FORMATOS_DO_LIVRO.map(f => <SelectItem key={f.v} value={f.v}>{f.icon} {f.l}</SelectItem>)}</SelectContent>
          </Select>
          <Input type="number" placeholder="Total de páginas" value={form.pages || ""} onChange={e => setForm(p => ({ ...p, pages: +e.target.value }))} className="h-9 text-sm" />
        </div>

        {/* Only show current page for lendo status */}
        {(form.status === "lendo" || form.status === "lido") && (
          <Input type="number" placeholder="Página atual" value={form.currentPage || ""} onChange={e => setForm(p => ({ ...p, currentPage: +e.target.value }))} className="h-9 text-sm" />
        )}

        {/* Only show dates for lendo/lido */}
        {(form.status === "lendo" || form.status === "lido") && (
          <div className="grid grid-cols-2 gap-2">
            <div><label className="text-[10px] font-bold text-muted-foreground">INÍCIO</label><Input type="date" aria-label="Data de início" value={form.startDate || ""} onChange={e => setForm(p => ({ ...p, startDate: e.target.value }))} className="h-9 text-sm appearance-none [&::-webkit-date-and-time-value]:text-left" /></div>
             {form.status === "lido" && <div><label className="text-[10px] font-bold text-muted-foreground">FIM</label><Input type="date" aria-label="Data de fim" value={form.endDate || ""} onChange={e => setForm(p => ({ ...p, endDate: e.target.value }))} className="h-9 text-sm appearance-none [&::-webkit-date-and-time-value]:text-left" /></div>}
           </div>
        )}

        {/* Loan fields */}
        <div className="rounded-lg border border-pink-200 dark:border-pink-800 p-2.5 space-y-2">
          <p className="text-[10px] font-black uppercase tracking-wider text-pink-600 dark:text-pink-400">📤 EMPRÉSTIMO (OPCIONAL)</p>
          <Input placeholder="Emprestado para..." value={form.lentTo || ""} onChange={e => setForm(p => ({ ...p, lentTo: e.target.value }))} className="h-8 text-xs" />
          {form.lentTo && (
            <div className="grid grid-cols-2 gap-2">
              <div><label className="text-[9px] text-muted-foreground">Data empréstimo</label><Input type="date" value={form.lentDate || ""} onChange={e => setForm(p => ({ ...p, lentDate: e.target.value }))} className="h-8 text-xs appearance-none [&::-webkit-date-and-time-value]:text-left" /></div>
              <div><label className="text-[9px] text-muted-foreground">Devolução</label><Input type="date" value={form.lentReturnDate || ""} onChange={e => setForm(p => ({ ...p, lentReturnDate: e.target.value }))} className="h-8 text-xs appearance-none [&::-webkit-date-and-time-value]:text-left" /></div>
            </div>
          )}
        </div>

        <Textarea placeholder="Anotações..." aria-label="Anotações" value={form.notes || ""} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))} className="text-sm min-h-[60px]" />
        {/* "abre um campo abaixo das anotações para a SINOPSE" — é literalmente
            aqui que a cliente pediu. O import por link já deixa preenchido. */}
        <Textarea placeholder="Sinopse (do que o livro trata)..." aria-label="Sinopse" value={form.synopsis || ""} onChange={e => setForm(p => ({ ...p, synopsis: e.target.value }))} className="text-sm min-h-[60px]" />

        {/* Only show rating for lido status */}
        {form.status === "lido" && (
          <div className="flex items-center gap-2"><span className="text-xs text-muted-foreground">Nota:</span><StarRating value={form.rating || 0} onChange={v => setForm(p => ({ ...p, rating: v }))} /></div>
        )}

        <Button size="sm" className="w-full bg-orange-500 hover:bg-orange-600 text-white" onClick={save}>Salvar Livro</Button>
      </div>
    </div>
  );

  // ── RENDER ──
  return (
    <div className={`min-h-screen bg-background text-foreground ${tab === "cinema" ? "" : "pb-24"}`}>
      <SpotlightOverlay
        moduleKey="biblioteca"
        steps={[
          
          { selector: '[data-spotlight="tab-estante"]', label: "Toda sua estante fica organizada aqui.", advanceOnClick: true },
          { selector: '[data-spotlight="tab-insights"]', label: "Salve citações e destaques marcantes.", advanceOnClick: true },
        ]}
      />
      <header className="border-b border-border bg-card sticky top-0 z-50">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={voltarDoModulo} aria-label="Voltar"><ArrowLeft className="w-5 h-5" /></Button>
          <IconeDoModulo id="biblioteca" antes={<BookOpen className="w-5 h-5 text-orange-600" />} />
          <h1 className="text-base font-bold tracking-tight">BIBLIOTECA</h1>
          <div className="flex items-center gap-2 ml-auto pl-3 shrink-0">
            <MesDoCabecalho />
            <ThemeToggle />
          </div>
        </div>
        {/* 1.0.22: ocultar/organizar abas (components/ui/abas-ocultaveis) */}
        <AbasOcultaveis abas={abasDoModulo} ativa={tab} onTrocar={setTab} className="max-w-5xl mx-auto px-4 pb-2" />
      </header>

      {/* 16/10: a intro do módulo fica dentro da calha da página (o "Dicas" antigo segue como era, colado na borda) */}
      <div className={introLigada() ? "px-4 pt-4 [&:empty]:hidden max-w-5xl mx-auto" : "max-w-5xl mx-auto lg:px-4 lg:pt-4 [&:empty]:hidden"}>
      {/* as dicas falam de livro — na aba Cinema ficam fora (a aba tem o estado vazio dela) */}
      {tab !== "cinema" && <BoasVindasDoModulo moduleId="biblioteca" />}
      </div>

      {/* Stats (dos livros — a aba Cinema tem os números dela) */}
      {tab !== "cinema" && <div className="px-4 py-2 lg:pt-4 max-w-5xl mx-auto">
        <div className="grid grid-cols-4 gap-2">
          {[
            { icon: "📚", val: books.length, label: "Total" },
            { icon: "📖", val: books.filter(b => b.status === "lendo").length, label: "Lendo" },
            { icon: "✅", val: booksRead.length, label: "Lidos" },
            { icon: "📄", val: totalPagesRead, label: "Páginas" },
          ].map(s => (
            <div key={s.label} className="rounded-xl border border-border bg-card p-2.5 text-center">
              <div className="text-base">{s.icon}</div>
              <div className="text-lg font-black text-foreground">{s.val}</div>
              <div className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">{s.label}</div>
            </div>
          ))}
        </div>
      </div>}

      <div className="px-4 max-w-5xl mx-auto">

          {/* ══════ TAB: CINEMA (17/11) ══════ */}
          {tab === "cinema" && (
            <Suspense fallback={<div className="min-h-[60vh]" aria-busy="true" />}>
              <AbaCinema />
            </Suspense>
          )}

          {/* ══════ TAB: LENDO AGORA ══════ */}
          {tab === "lendo" && <div className="space-y-4 mt-4">
            {currentBook ? (
              <>
                <div className="rounded-xl border border-border overflow-hidden">
                  <div className="bg-orange-300 dark:bg-orange-700/60 px-4 py-2.5">
                    <span className="text-sm font-black uppercase tracking-wider">📖 LENDO AGORA</span>
                  </div>
                  <div className="bg-orange-50/80 dark:bg-orange-950/20 p-4">
                    <div className="flex gap-4">
                      {currentBook.cover ? (
                        <img src={currentBook.cover} alt={currentBook.title} className="w-20 h-28 rounded-lg object-cover shadow-md flex-shrink-0" />
                      ) : (
                        <div className="w-20 h-28 rounded-lg bg-muted flex items-center justify-center flex-shrink-0">
                          <BookOpen className="w-8 h-8 text-muted-foreground/30" />
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <h3 className="font-black text-base leading-tight">{currentBook.title}</h3>
                        <p className="text-xs text-muted-foreground mt-0.5">{currentBook.author}</p>
                        {currentBook.pages > 0 && (
                          <div className="mt-3 space-y-1.5">
                            <div className="h-2.5 bg-muted rounded-full overflow-hidden">
                              <div className="h-full bg-orange-500 rounded-full transition-all" style={{ width: `${Math.min(100, (currentBook.currentPage / currentBook.pages) * 100)}%` }} />
                            </div>
                            <div className="flex justify-between text-[10px] font-bold text-muted-foreground">
                              <span>Pág. {currentBook.currentPage}/{currentBook.pages}</span>
                              <span>{Math.round((currentBook.currentPage / currentBook.pages) * 100)}%</span>
                            </div>
                          </div>
                        )}
                        {currentBook.rating > 0 && <div className="mt-2"><StarRating value={currentBook.rating} size="w-3.5 h-3.5" /></div>}
                      </div>
                    </div>

                    {/* Quick page update */}
                    <div className="mt-4 flex gap-2 items-center">
                      <Input
                        type="number"
                        inputMode="numeric"
                        placeholder="Atualizar página..."
                        aria-label={`Página atual de ${currentBook.title}`}
                        value={currentBook.currentPage || ""}
                        onChange={e => updatePage(currentBook.id, +e.target.value)}
                        className="h-9 text-sm flex-1"
                        min={0}
                        max={currentBook.pages > 0 ? currentBook.pages : undefined}
                      />
                      <Button size="sm" variant="outline" className="h-9 text-xs" onClick={() => openEdit(currentBook)}>
                        <Edit2 className="w-3 h-3 mr-1" /> Editar
                      </Button>
                    </div>

                    {/* Os outros livros em leitura: página à mão e um toque no
                        título traz o livro pro foco (ritmo e citações dele). */}
                    {outrosLendo.length > 0 && (
                      <div className="mt-4 pt-3 border-t border-border space-y-2">
                        <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Também lendo</p>
                        {outrosLendo.map(b => (
                          <div key={b.id} className="flex items-center gap-3">
                            <button type="button" onClick={() => setFocoLeituraId(b.id)} className="flex items-center gap-3 flex-1 min-w-0 text-left" aria-label={`Ver ${b.title}`}>
                              {b.cover ? (
                                <img src={b.cover} alt="" className="w-10 h-14 rounded object-cover flex-shrink-0" />
                              ) : (
                                <div className="w-10 h-14 rounded bg-muted flex items-center justify-center flex-shrink-0">
                                  <BookOpen className="w-4 h-4 text-muted-foreground/30" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="font-bold text-xs leading-tight truncate">{b.title}</p>
                                <p className="text-[10px] text-muted-foreground truncate">{b.author}</p>
                                {b.pages > 0 && (
                                  <p className="text-[10px] font-bold text-muted-foreground">Pág. {b.currentPage || 0}/{b.pages} · {Math.round(((b.currentPage || 0) / b.pages) * 100)}%</p>
                                )}
                              </div>
                            </button>
                            <Input
                              type="number"
                              inputMode="numeric"
                              placeholder="Pág."
                              aria-label={`Página atual de ${b.title}`}
                              value={b.currentPage || ""}
                              onChange={e => updatePage(b.id, +e.target.value)}
                              className="h-9 w-20 text-sm"
                              min={0}
                              max={b.pages > 0 ? b.pages : undefined}
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Pace Calculator */}
                {(() => {
                  const pace = calcPace(currentBook);
                  if (!pace) return null;
                  return (
                    <div className="rounded-xl border border-border overflow-hidden">
                      <div className="bg-amber-200 dark:bg-amber-800/60 px-4 py-2.5">
                        <span className="text-sm font-black uppercase tracking-wider">⏱️ CALCULADORA DE RITMO</span>
                      </div>
                      <div className="bg-amber-50/80 dark:bg-amber-950/20 p-4 space-y-3">
                        <div className="grid grid-cols-2 gap-3">
                          <div className="rounded-lg bg-card border border-border p-3 text-center">
                            <div className="text-lg font-black text-amber-600 dark:text-amber-400">{pace.pagesPerDay}</div>
                            <div className="text-[9px] font-bold uppercase text-muted-foreground">págs/dia</div>
                          </div>
                          <div className="rounded-lg bg-card border border-border p-3 text-center">
                            <div className="text-lg font-black text-amber-600 dark:text-amber-400">{pace.remaining}</div>
                            <div className="text-[9px] font-bold uppercase text-muted-foreground">restantes</div>
                          </div>
                        </div>
                        {pace.estFinish && (
                          <div className="rounded-lg bg-card border border-border p-3">
                            <p className="text-xs text-muted-foreground">Nesse ritmo, você termina em:</p>
                            <p className="font-black text-sm text-foreground mt-0.5">
                              📅 {format(pace.estFinish, "dd 'de' MMMM", { locale: ptBR })}
                            </p>
                          </div>
                        )}

                        {/* Goal date */}
                        <div className="rounded-lg border border-dashed border-amber-300 dark:border-amber-700 p-3 space-y-2">
                          <p className="text-[10px] font-black uppercase tracking-wider text-amber-700 dark:text-amber-400 flex items-center gap-1">
                            <Target className="w-3 h-3" /> DEFINIR META
                          </p>
                          <Input
                            type="date"
                            value={currentBook.goalDate || ""}
                            onChange={e => setBooks(prev => prev.map(b => b.id === currentBook.id ? { ...b, goalDate: e.target.value } : b))}
                            className="h-8 text-xs"
                          />
                          {pace.neededPerDay && (
                            <p className="text-xs font-bold text-amber-700 dark:text-amber-300">
                              → Precisa ler <span className="text-base">{pace.neededPerDay}</span> págs/dia
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Add Quote for current book */}
                <div className="rounded-xl border border-border overflow-hidden">
                  <div className="bg-sky-200 dark:bg-sky-800/60 px-4 py-2.5">
                    <span className="text-sm font-black uppercase tracking-wider">💎 ADICIONAR CITAÇÃO</span>
                  </div>
                  <div className="bg-sky-50/80 dark:bg-sky-950/20 p-4 space-y-2">
                    <Textarea
                      placeholder="Uma frase que te marcou..."
                      value={quoteBookId === currentBook.id ? quoteText : ""}
                      onChange={e => { setQuoteBookId(currentBook.id); setQuoteText(e.target.value); }}
                      className="text-sm min-h-[60px]"
                      onFocus={() => setQuoteBookId(currentBook.id)}
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <Input placeholder="Página" type="number" value={quoteBookId === currentBook.id ? quotePage : ""} onChange={e => { setQuoteBookId(currentBook.id); setQuotePage(e.target.value); }} className="h-8 text-xs" />
                      <Input placeholder="#tags, separadas, vírgula" value={quoteBookId === currentBook.id ? quoteTags : ""} onChange={e => { setQuoteBookId(currentBook.id); setQuoteTags(e.target.value); }} className="h-8 text-xs" />
                    </div>
                    <Button size="sm" className="w-full bg-sky-500 hover:bg-sky-600 text-white" onClick={() => addQuote(currentBook.id)} disabled={!quoteText.trim()}>
                      <Plus className="w-3 h-3 mr-1" /> Salvar Citação
                    </Button>

                    {/* Show existing quotes */}
                    {(currentBook.quotes || []).length > 0 && (
                      <div className="mt-3 space-y-2">
                        <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">CITAÇÕES DESTE LIVRO</p>
                        {(currentBook.quotes || []).map(q => (
                          <div key={q.id} className="rounded-lg bg-card border border-border p-3 relative">
                            <p className="text-xs italic text-foreground leading-relaxed">"{q.text}"</p>
                            <div className="flex items-center justify-between mt-2">
                              <div className="flex gap-1 flex-wrap">
                                {q.page > 0 && <Badge variant="outline" className="text-[9px] h-5">p. {q.page}</Badge>}
                                {q.tags.map(t => <Badge key={t} className="text-[9px] h-5 bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800">{t}</Badge>)}
                              </div>
                              <Button variant="ghost" size="icon" className="h-5 w-5 text-destructive/50 hover:text-destructive" onClick={() => removeQuote(currentBook.id, q.id)}>
                                <Trash2 className="w-3 h-3" />
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Abandon button */}
                <Button variant="outline" size="sm" className="w-full border-dashed text-muted-foreground" onClick={() => abandonBook(currentBook.id)}>
                  ⚰️ Abandonar Leitura
                </Button>
              </>
            ) : (
              <div className="rounded-xl border border-border overflow-hidden">
                <div className="bg-orange-300 dark:bg-orange-700/60 px-4 py-2.5">
                  <span className="text-sm font-black uppercase tracking-wider">📖 LENDO AGORA</span>
                </div>
                <div className="bg-orange-50/80 dark:bg-orange-950/20 p-8 text-center">
                  <BookOpen className="w-12 h-12 mx-auto text-muted-foreground/30 mb-3" />
                  <p className="text-sm text-muted-foreground">Nenhum livro em leitura no momento.</p>
                  <Button size="sm" className="mt-3 bg-orange-500 hover:bg-orange-600 text-white" onClick={() => { setForm({ ...emptyForm(), status: "lendo" }); setShowForm(true); }}>
                    <Plus className="w-3 h-3 mr-1" /> Começar um Livro
                  </Button>
                </div>
              </div>
            )}

            {showForm && BookForm()}
          </div>}

          {/* ══════ TAB: ESTANTE ══════ */}
          {tab === "estante" && <div className="space-y-4 mt-4">
            <div className="space-y-2">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="absolute left-2.5 top-2.5 w-4 h-4 text-muted-foreground" />
                  <Input placeholder="Buscar livro..." value={search} onChange={e => setSearch(e.target.value)} className="pl-8 h-9 text-sm" />
                </div>
                <Button size="sm" className="h-9 bg-orange-500 hover:bg-orange-600 text-white" onClick={openNew} aria-label="Novo livro"><Plus className="w-4 h-4" /></Button>
              </div>
              {/* Dois filtros lado a lado, cada um com metade da linha: três
                  controles + botão numa linha de 360px cortavam o segundo
                  select (lição do resumo 2×2 de Finanças). */}
              <div className="flex gap-2">
                <Select value={filterStatus} onValueChange={setFilterStatus}>
                  <SelectTrigger className="flex-1 h-9 text-xs" aria-label="Filtrar por status"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos</SelectItem>
                    <SelectItem value="lendo">📖 Lendo</SelectItem>
                    <SelectItem value="lido">✅ Lidos</SelectItem>
                    <SelectItem value="quero-ler">📋 Quero Ler</SelectItem>
                    <SelectItem value="abandonado">⚰️ Abandonados</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={filterFormat} onValueChange={setFilterFormat}>
                  <SelectTrigger className="flex-1 h-9 text-xs" aria-label="Filtrar por formato"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Qualquer formato</SelectItem>
                    {FORMATOS_DO_LIVRO.map(f => <SelectItem key={f.v} value={f.v}>{f.icon} {f.l}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {showForm && editId === null && BookForm()}

            {/* Com filtro de formato e status "Todos" os grupos continuam; se
                nenhum grupo sobrar, cai na mensagem em vez de tela em branco. */}
            {filterStatus === "all" && filteredBooks.length > 0 ? (
              statusGroups.map(group => {
                const groupBooks = filteredBooks.filter(b => b.status === group.key);
                if (groupBooks.length === 0) return null;
                return (
                  <div key={group.key} className="rounded-xl border border-border overflow-hidden">
                    <div className={`${group.bg} px-4 py-2.5`}>
                      <span className="text-sm font-black uppercase tracking-wider">{group.label} ({groupBooks.length})</span>
                    </div>
                    <div className={`${group.body} p-3 space-y-2`}>
                      {groupBooks.map(book => (
                        <div key={book.id} className="space-y-2">
                          <BookRow book={book} onEdit={() => openEdit(book)} onRemove={() => remove(book.id)} onUpdatePage={updatePage} />
                          {showForm && editId === book.id && BookForm()}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="space-y-2">
                {filteredBooks.length === 0 && <p className="text-center text-muted-foreground text-sm py-8">Nenhum livro encontrado 📚</p>}
                {filteredBooks.map(book => (
                  <div key={book.id} className="space-y-2">
                    <BookRow book={book} onEdit={() => openEdit(book)} onRemove={() => remove(book.id)} onUpdatePage={updatePage} />
                    {showForm && editId === book.id && BookForm()}
                  </div>
                ))}
              </div>
            )}
          </div>}

          {/* ══════ TAB: INSIGHTS ══════ */}
          {tab === "insights" && <div className="space-y-4 mt-4">
            <div className="rounded-xl border border-border overflow-hidden">
              <div className="bg-sky-200 dark:bg-sky-800/60 px-4 py-2.5">
                <span className="text-sm font-black uppercase tracking-wider">💡 COFRE DE CITAÇÕES ({allQuotes.length})</span>
              </div>
              <div className="bg-sky-50/80 dark:bg-sky-950/20 p-4 space-y-3">
                {allTags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    <Badge
                      className={`text-[10px] cursor-pointer ${filterTag === "all" ? "bg-sky-500 text-white" : "bg-card border-border text-foreground"}`}
                      onClick={() => setFilterTag("all")}
                    >Todas</Badge>
                    {allTags.map(t => (
                      <Badge
                        key={t}
                        className={`text-[10px] cursor-pointer ${filterTag === t ? "bg-sky-500 text-white" : "bg-card border-border text-foreground"}`}
                        onClick={() => setFilterTag(t)}
                      >{t}</Badge>
                    ))}
                  </div>
                )}

                {filteredQuotes.length === 0 ? (
                  <p className="text-center text-muted-foreground text-sm py-6">Nenhuma citação ainda. Leia e salve frases que te marcam! 💎</p>
                ) : (
                  filteredQuotes.map(q => (
                    <div key={q.id} className="rounded-lg bg-card border border-border p-3">
                      <p className="text-xs italic text-foreground leading-relaxed">"{q.text}"</p>
                      <div className="flex items-center gap-2 mt-2 flex-wrap">
                        <span className="text-[10px] font-bold text-muted-foreground">— {q.bookTitle}</span>
                        {q.page > 0 && <Badge variant="outline" className="text-[9px] h-5">p. {q.page}</Badge>}
                        {q.tags.map(t => <Badge key={t} className="text-[9px] h-5 bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800">{t}</Badge>)}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>}

          {/* ══════ TAB: EMPRESTADOS ══════ */}
          {tab === "emprestados" && <div className="space-y-4 mt-4">
            <div className="rounded-xl border border-border overflow-hidden">
              <div className="bg-pink-200 dark:bg-pink-800/60 px-4 py-2.5">
                <span className="text-sm font-black uppercase tracking-wider">📤 AGIOTA LITERÁRIO ({lentBooks.length})</span>
              </div>
              <div className="bg-pink-50/80 dark:bg-pink-950/20 p-4 space-y-3">
                {lentBooks.length === 0 ? (
                  <p className="text-center text-muted-foreground text-sm py-6">Nenhum livro emprestado. Sorte sua! 🎉</p>
                ) : (
                  lentBooks.map(book => {
                    const { atrasado: overdue, diasRestantes: daysLeft } = situacaoDevolucao(book.lentReturnDate);
                    return (
                      <div key={book.id} className={`rounded-lg border p-3 space-y-2 ${overdue ? "border-red-300 dark:border-red-700 bg-red-50/50 dark:bg-red-950/20" : "border-border bg-card"}`}>
                        <div className="flex gap-3 items-start">
                          {book.cover ? (
                            <img src={book.cover} alt={book.title} className="w-12 h-16 rounded object-cover flex-shrink-0" />
                          ) : (
                            <div className="w-12 h-16 rounded bg-muted flex items-center justify-center flex-shrink-0">
                              <BookOpen className="w-5 h-5 text-muted-foreground/30" />
                            </div>
                          )}
                          <div className="flex-1 min-w-0">
                            <h4 className="font-bold text-sm leading-tight">{book.title}</h4>
                            <p className="text-[10px] text-muted-foreground">{book.author}</p>
                            <div className="mt-1.5 flex items-center gap-1.5">
                              <Badge className="text-[9px] bg-pink-100 dark:bg-pink-900/40 text-pink-700 dark:text-pink-300 border-pink-200 dark:border-pink-800">
                                👤 {book.lentTo}
                              </Badge>
                              {overdue && <Badge className="text-[9px] bg-red-500 text-white border-red-600">⚠️ ATRASADO</Badge>}
                              {daysLeft !== null && !overdue && daysLeft <= 7 && (
                                <Badge className="text-[9px] bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800">
                                  ⏰ {daysLeft === 0 ? "hoje" : `${daysLeft}d`}
                                </Badge>
                              )}
                            </div>
                            {book.lentReturnDate && (
                              <p className="text-[10px] text-muted-foreground mt-1">
                                Devolução: {dataSegura(book.lentReturnDate, "dd/MM/yyyy")}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <Button size="sm" variant="outline" className="flex-1 h-8 text-[10px] border-green-300 text-green-700 hover:bg-green-50 dark:bg-green-500/10 dark:text-green-300 dark:border-green-500/20" onClick={() => setBooks(prev => prev.map(b => b.id === book.id ? { ...b, lentTo: "", lentDate: "", lentReturnDate: "" } : b))}>
                            ✅ Devolvido
                          </Button>
                          <Button size="sm" variant="outline" className="flex-1 h-8 text-[10px] border-pink-300 text-pink-700 hover:bg-pink-50 dark:bg-pink-500/10 dark:text-pink-300 dark:border-pink-500/20" onClick={() => sendWhatsApp(book)}>
                            <MessageCircle className="w-3 h-3 mr-1" /> Cobrar
                          </Button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>}

          {/* ══════ TAB: DESAFIO ══════ */}
          {tab === "desafio" && <div className="space-y-4 mt-4">
            <div className="rounded-xl border border-border overflow-hidden">
              <div className="bg-amber-200 dark:bg-amber-800/60 px-4 py-2.5">
                <span className="text-sm font-black uppercase tracking-wider">🏆 DESAFIO DE LEITURA {currentYear}</span>
              </div>
              <div className="bg-amber-50/80 dark:bg-amber-950/20 p-4 space-y-4">
                {!pagesHintDismissed && books.length > 0 && books.some(b => (b.pages || 0) === 0) && (
                  <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <Info className="w-3 h-3 flex-shrink-0" />
                    <span className="flex-1 truncate">Cadastre o total de páginas na Estante</span>
                    <button onClick={() => setPagesHintDismissed(true)} className="text-muted-foreground/60 hover:text-foreground flex-shrink-0" aria-label="Dispensar">
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                )}
                {/* Goal setter */}
                <div className="flex items-center gap-3">
                  <span className="text-xs font-bold text-muted-foreground">Meta anual:</span>
                  {/* Rascunho em texto enquanto digita; valida e grava ao sair
                      (ou no Enter). Apagar tudo não vira "1" no meio do caminho. */}
                  <Input
                    type="number"
                    inputMode="numeric"
                    aria-label="Meta anual de livros"
                    value={metaRascunho ?? String(metaAno)}
                    onChange={e => setMetaRascunho(e.target.value)}
                    onBlur={salvarMeta}
                    onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
                    className="w-20 h-8 text-sm text-center font-bold"
                    min={1}
                    max={999}
                  />
                  <span className="text-xs text-muted-foreground">livros</span>
                </div>

                {/* Progress */}
                <div className="space-y-2">
                  <div className="flex justify-between text-xs font-bold">
                    <span>{booksReadThisYear} de {metaAno} livros</span>
                    <span>{Math.round((booksReadThisYear / metaAno) * 100)}%</span>
                  </div>
                  <div className="h-4 bg-muted rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-amber-400 to-orange-500 rounded-full transition-all"
                      style={{ width: `${Math.min(100, (booksReadThisYear / metaAno) * 100)}%` }}
                    />
                  </div>
                  {/* Livros marcados "lido" antes de 09/09 sem data de fim:
                      a meta não os via e a pessoa achava a meta quebrada. */}
                  {lidosSemData.length > 0 && (
                    <div className="flex items-center gap-2 flex-wrap text-[11px] text-muted-foreground">
                      <Info className="w-3 h-3 flex-shrink-0" />
                      <span>{lidosSemData.length} {lidosSemData.length === 1 ? "livro lido sem data não entra" : "livros lidos sem data não entram"} na meta</span>
                      <button onClick={contarLidosSemDataEsteAno} className="font-bold text-amber-700 dark:text-amber-300 underline underline-offset-2">
                        Contar como lidos este ano
                      </button>
                    </div>
                  )}
                </div>

                {/* Visual Shelf */}
                {booksRead.length > 0 && (
                  <div className="rounded-lg border border-border bg-card p-3">
                    <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-2">📚 SUA ESTANTE</p>
                    {/* Só os lidos no ano do desafio (antes entrava livro de 2025) */}
                    <div className="flex flex-wrap gap-1.5">
                      {lidosNoAno.slice(0, metaAno).map((b, i) => (
                        <div key={b.id} className="w-9 h-12 rounded bg-gradient-to-b from-orange-400 to-orange-600 flex items-center justify-center overflow-hidden" title={b.title}>
                          {b.cover ? (
                            <img src={b.cover} alt={b.title} className="w-full h-full object-cover" />
                          ) : (
                            <span className="text-[8px] text-white font-bold text-center leading-tight px-0.5">{b.title.slice(0, 6)}</span>
                          )}
                        </div>
                      ))}
                      {Array.from({ length: Math.max(0, metaAno - lidosNoAno.length) }).map((_, i) => (
                        <div key={`empty-${i}`} className="w-9 h-12 rounded border-2 border-dashed border-muted-foreground/20 flex items-center justify-center">
                          <span className="text-[10px] text-muted-foreground/30">?</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Fun stats */}
                <div className="rounded-xl border border-border overflow-hidden">
                  <div className="bg-green-200 dark:bg-green-800/60 px-4 py-2.5">
                    <span className="text-sm font-black uppercase tracking-wider">📊 ESTATÍSTICAS</span>
                  </div>
                  <div className="bg-green-50/80 dark:bg-green-950/20 p-4">
                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-lg bg-card border border-border p-3 text-center">
                        <div className="text-2xl font-black text-green-600 dark:text-green-400">{totalPagesRead}</div>
                        <div className="text-[9px] font-bold uppercase text-muted-foreground">páginas lidas</div>
                      </div>
                      <div className="rounded-lg bg-card border border-border p-3 text-center">
                        <div className="text-2xl font-black text-green-600 dark:text-green-400">{booksRead.length}</div>
                        <div className="text-[9px] font-bold uppercase text-muted-foreground">livros completos</div>
                      </div>
                    </div>
                    {totalPagesRead > 0 && (
                      <div className="mt-3 rounded-lg bg-card border border-border p-3 text-center">
                        <p className="text-xs text-muted-foreground">Você leu o equivalente a</p>
                        <p className="font-black text-lg text-foreground">{Math.round(totalPagesRead * 0.01)} metros de altura em livros! 🏢</p>
                        <p className="text-[10px] text-muted-foreground">({Math.round(totalPagesRead * 0.01 / 3)} andares de prédio)</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>}
      </div>

      {/* FAB (na aba Cinema não aparece: a busca já fica no topo e o botão cobria pôster e números — revisão 17/11) */}
      {tab !== "cinema" && <button
        onClick={() => { setTab("estante"); openNew(); }}
        aria-label="Adicionar livro"
        className="fixed bottom-20 right-4 w-14 h-14 rounded-full bg-orange-500 hover:bg-orange-600 text-white shadow-lg flex items-center justify-center z-30 transition-transform active:scale-90"
      >
        <Plus className="w-6 h-6" />
      </button>}
    </div>
  );
};

// ── BookRow Component ──
/* Sinopse e anotações eram gravadas e NUNCA mostradas em lugar nenhum — por
   isso a cliente sentia que "anotações" era o único lugar pra guardar texto.
   Agora a linha ganha um toque que abre/fecha o bloco, só quando existe
   texto: lista fechada continua enxuta. Selos de formato e gênero (gênero já
   era gravado desde sempre e nunca aparecia).

   10/09, outro cliente pagante (print da estante num monitor): "nesse espaço
   branco não dá pra colocar anotações e a sinopse para aparecer? Porque toda
   vez ter que abrir para ver é sacanagem". Então:
   - tela larga (≥768px): sinopse e anotações ficam AO LADO do título, no
     espaço que sobrava, sem botão nenhum;
   - celular: o toque continua, mas a linha já mostra 2 linhas da sinopse em
     cinza (line-clamp-2) pra pessoa saber que tem algo ali antes de abrir;
   - sem sinopse e sem anotações: nada, como sempre.
   Cores só por token do tema (muted-foreground, foreground, border): o print
   era em modo escuro e cinza fixo sumiria lá. */
const BookRow = ({ book, onEdit, onRemove, onUpdatePage }: { book: Book; onEdit: () => void; onRemove: () => void; onUpdatePage: (id: string, page: number) => void }) => {
  const [aberto, setAberto] = useState(false);
  const telaLarga = useTelaLarga();
  const sinopse = (book.synopsis || "").trim();
  const anotacoes = (book.notes || "").trim();
  const temDetalhe = !!(sinopse || anotacoes);
  const aoLado = telaLarga && temDetalhe;
  const seloFormato = rotuloDoFormato(book.format);
  const rotuloDetalhe = sinopse && anotacoes ? "Sinopse e anotações" : sinopse ? "Sinopse" : "Anotações";
  // prévia do celular: sinopse; se só tem anotações, elas (o objetivo é
  // avisar que tem algo pra abrir)
  const previa = sinopse || anotacoes;
  const blocoDetalhe = (
    <>
      {sinopse && (
        <div className="min-w-0">
          <p className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">Sinopse</p>
          <p className="text-xs leading-relaxed whitespace-pre-wrap text-foreground/90">{sinopse}</p>
        </div>
      )}
      {anotacoes && (
        <div className="min-w-0">
          <p className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">Anotações</p>
          <p className="text-xs leading-relaxed whitespace-pre-wrap text-foreground/90">{anotacoes}</p>
        </div>
      )}
    </>
  );
  return (
    <div className="rounded-lg bg-card border border-border p-2.5">
      <div className="flex gap-3 items-start">
        {book.cover ? (
          <img src={book.cover} alt={book.title} className="w-10 h-14 rounded object-cover flex-shrink-0" />
        ) : (
          <div className="w-10 h-14 rounded bg-muted flex items-center justify-center flex-shrink-0">
            <BookOpen className="w-4 h-4 text-muted-foreground/30" />
          </div>
        )}
        {/* Na tela larga com detalhe, o título fica com 2/5 e o texto com 3/5
            da linha (proporcional: 736px → ~260/390; monitor → sobra dos dois
            lados). Sem detalhe, o título ocupa tudo como antes. */}
        <div className={`min-w-0 ${aoLado ? "flex-[2]" : "flex-1"}`}>
          <h4 className="font-bold text-xs leading-tight truncate">{book.title}</h4>
          <p className="text-[10px] text-muted-foreground truncate">{book.author}</p>
          {(seloFormato || book.genre) && (
            <div className="mt-1 flex flex-wrap gap-1">
              {seloFormato && <Badge variant="outline" className="text-[8px] h-4 px-1.5">{seloFormato}</Badge>}
              {book.genre && <Badge variant="outline" className="text-[8px] h-4 px-1.5 text-muted-foreground">{book.genre}</Badge>}
            </div>
          )}
          {book.status === "lendo" && book.pages > 0 && (
            <div className="mt-1 space-y-0.5">
              <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                <div className="h-full bg-orange-500 rounded-full transition-all" style={{ width: `${Math.min(100, (book.currentPage / book.pages) * 100)}%` }} />
              </div>
              <p className="text-[9px] text-muted-foreground">{book.currentPage}/{book.pages} págs</p>
            </div>
          )}
          {book.status === "abandonado" && <p className="text-[9px] italic text-muted-foreground mt-0.5">⚰️ A vida é curta demais para livros ruins.</p>}
          {book.rating > 0 && <div className="mt-0.5"><StarRating value={book.rating} size="w-3 h-3" /></div>}
          {book.lentTo && <Badge className="mt-1 text-[8px] h-4 bg-pink-100 dark:bg-pink-900/40 text-pink-700 dark:text-pink-300 border-pink-200 dark:border-pink-800">📤 {book.lentTo}</Badge>}
          {(book.quotes || []).length > 0 && <Badge variant="outline" className="mt-1 ml-1 text-[8px] h-4">💡 {book.quotes.length} citações</Badge>}
          {/* CELULAR: prévia de 2 linhas enquanto está fechado (some quando
              abre, senão o texto aparece duas vezes) + o toque de sempre. */}
          {temDetalhe && !aoLado && !aberto && (
            <p className="mt-1 text-[10px] leading-snug text-muted-foreground line-clamp-2" data-testid={`previa-${book.id}`}>{previa}</p>
          )}
          {temDetalhe && !aoLado && (
            <button
              type="button"
              onClick={() => setAberto(a => !a)}
              aria-expanded={aberto}
              className="mt-1.5 flex items-center gap-0.5 text-[10px] font-bold text-orange-700 dark:text-orange-300"
            >
              {aberto ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
              {aberto ? "Ocultar" : rotuloDetalhe}
            </button>
          )}
        </div>
        {/* TELA LARGA: sinopse e anotações ao lado, no espaço que sobrava.
            Com as duas, viram duas colunas a partir de lg (1024px). */}
        {aoLado && (
          <div className={`flex-[3] min-w-0 self-stretch border-l border-border/60 pl-3 grid gap-x-4 gap-y-2 ${sinopse && anotacoes ? "lg:grid-cols-2" : ""}`} data-testid={`detalhe-${book.id}`}>
            {blocoDetalhe}
          </div>
        )}
        {/* Lápis e lixeira eram 24×24 a 2 px um do outro: o toque no lápis
            pegava a lixeira (26/09, varredura). 36 px cada, 8 px entre os
            dois; a margem negativa usa o respiro do card pra linha crescer
            o mínimo. */}
        <div className="flex flex-col gap-2 -my-1 -mr-1.5">
          <Button variant="ghost" size="icon" className="h-9 w-9" onClick={onEdit} aria-label={`Editar ${book.title}`}><Edit2 className="w-3.5 h-3.5" /></Button>
          <Button variant="ghost" size="icon" className="h-9 w-9 text-destructive/50 hover:text-destructive" onClick={onRemove} aria-label={`Remover ${book.title}`}><Trash2 className="w-3.5 h-3.5" /></Button>
        </div>
      </div>
      {aberto && temDetalhe && !aoLado && (
        <div className="mt-2 pt-2 border-t border-border/60 space-y-2" data-testid={`detalhe-${book.id}`}>
          {blocoDetalhe}
        </div>
      )}
    </div>
  );
};

export default Biblioteca;
