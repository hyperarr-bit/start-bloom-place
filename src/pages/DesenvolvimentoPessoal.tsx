import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { IconeDoModulo } from "@/components/modules/IconeDoModulo";
import { usePacote2027 } from "@/hooks/use-pacote-2027";
import { Pacote2027 } from "@/components/pacote-2027/Pacote2027";
import { localDayKey, dataSegura, parseLocalDay, semanaAtualId } from "@/lib/utils";
import { useAbasOcultas } from "@/hooks/use-abas-ocultas";
import { AbasOcultaveis } from "@/components/ui/abas-ocultaveis";
import { PhotoPicker } from "@/components/ui/PhotoPicker";
import { useTabReporter } from "@/hooks/use-module-tracker";
import { useScrollActiveTabIntoView } from "@/hooks/use-scroll-active-tab";
import { usePersistedState } from "@/hooks/use-persisted-state";
import { juntarGratidao } from "@/lib/gratidao";
import { useHumorDoDia } from "@/hooks/use-humor-do-dia";
import { useLocation } from "react-router-dom";
import { useVoltarDoModulo } from "@/lib/volta-da-demo";
import { toast } from "sonner";
import { BoasVindasDoModulo } from "@/components/cartoes-modulo/BoasVindasDoModulo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { MesDoCabecalho } from "@/components/MesDoCabecalho";
import {
  ArrowLeft, Plus, X, Trash2, Star, Target, Heart, Shield, Brain,
  Lightbulb, BookOpen, Award, Eye, Sparkles, Edit3, Check, ChevronRight,
  Flame, TrendingUp, Users, Compass, Zap, MessageCircle, Wind, Calendar,
  Headphones, PenTool, BarChart3, Timer, Mail, Tag
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { GoalsBoardV2 } from "@/components/hiperfoco/GoalsBoardV2";
import { SpotlightOverlay } from "@/components/onboarding/SpotlightOverlay";
import { useUserData } from "@/hooks/use-user-data";
import { useModuleCompletionFlow } from "@/hooks/use-module-completion-flow";
import { ehCaminhoDeDemo } from "@/lib/caminho-demo";


const defaultAffirmations: string[] = [];
const defaultMotivations: string[] = [];

const lifeAreas = [
  { id: "saude", name: "Saúde", icon: Heart, color: "text-red-400" },
  { id: "financas", name: "Finanças", icon: TrendingUp, color: "text-green-400" },
  { id: "relacionamentos", name: "Relacionamentos", icon: Users, color: "text-pink-400" },
  { id: "carreira", name: "Carreira", icon: Award, color: "text-blue-400" },
  { id: "espiritualidade", name: "Espiritualidade", icon: Sparkles, color: "text-purple-400" },
  { id: "lazer", name: "Lazer", icon: Star, color: "text-yellow-400" },
  { id: "intelectual", name: "Intelectual", icon: BookOpen, color: "text-cyan-400" },
  { id: "emocional", name: "Emocional", icon: Brain, color: "text-orange-400" },
];

const motivationalQuotes = [
  "A disciplina é a ponte entre metas e conquistas.", "Você não precisa ser perfeito, precisa ser consistente.",
  "O sucesso é a soma de pequenos esforços repetidos dia após dia.", "Acredite em você. Você é mais forte do que imagina.",
  "Grandes coisas nunca vieram de zonas de conforto.", "Sua única limitação é a sua mente.",
  "Não espere por oportunidades. Crie-as.", "O melhor investimento é em você mesmo.",
  "Foco no progresso, não na perfeição.", "Cada dia é uma nova chance de mudar sua vida.",
];

// 1.0.22 (dono 28/10): a MESMA escala do "+" da Home (1 Péssimo · 2 Ruim · 3 Neutro · 4 Bom · 5 Ótimo) — antes aqui o 2 era "Meh"
// e o 1 "Ruim", e quem tocava "Ruim" no "+" via "Meh" marcado. Só nomes/emojis; os valores gravados não mudam.
const moodOptions = [
  { emoji: "🤩", label: "Ótimo", value: 5, color: "bg-green-400" },
  { emoji: "🙂", label: "Bom", value: 4, color: "bg-green-300" },
  { emoji: "😐", label: "Neutro", value: 3, color: "bg-yellow-300" },
  { emoji: "😔", label: "Ruim", value: 2, color: "bg-orange-300" },
  { emoji: "😡", label: "Péssimo", value: 1, color: "bg-red-300" },
];

/* Abas do módulo, fora do componente (mesma referência em todo render — o
   useAbasOcultas memoiza em cima). A pessoa pode ocultar qualquer uma, menos
   a última (avaliação: "Opção de ocultar certas abas"). */
/** 21/10: o pacote "Seu 2027" (upsell da web, chave da conta core-pacote-2027) — 1ª aba, só pra quem tem. */
const ABA_2027 = { id: "2027", label: "📒 SEU 2027" };
const ABAS_DP = [
  { id: "sobre", label: "SOBRE MIM" },
  { id: "metas", label: "METAS" },
  { id: "diario", label: "DIÁRIO" },
  { id: "humor", label: "HUMOR & SCORE" },
  { id: "respiracao", label: "RESPIRAÇÃO" },
  { id: "gratidao", label: "GRATIDÃO" },
  { id: "carta", label: "CARTA" },
  { id: "desafios", label: "30 DIAS" },
];

/* ============================================================
 * ETIQUETAS DAS METAS — avaliação 4★ (set/2026):
 * "Na parte de metas também, inserir tags do ano das metas e tags de
 *  segmentos (finanças, educação, profissional e etc)" + "uma parte para
 *  documentar".
 *
 * As metas moram no GoalsBoardV2 (chave goals-board-v2), que é compartilhado
 * com o módulo Mente. Em vez de mexer no formato da meta, as etiquetas vivem
 * numa chave IRMÃ, `goals-etiquetas`, indexada pelo id da meta:
 *   { [idDaMeta]: { tags: string[], ano: number, notas: string } }
 * Meta antiga sem entrada aqui continua válida — só aparece sem etiqueta.
 *
 * O ANO vem de graça: o GoalsBoardV2 cria o id com Date.now(), então a data
 * de criação está dentro do próprio id. Meta semeada da demo ("g1") cai no
 * ano corrente. Quem quiser outro ano edita o chip.
 * ============================================================ */
export const SUGESTOES_ETIQUETAS = ["Pessoal", "Faculdade", "Finanças", "Profissional", "Saúde"];
export type EtiquetaDeMeta = { tags: string[]; ano: number; notas: string };

export const anoDaMeta = (id: string, salvo?: unknown): number => {
  const n = Number(salvo);
  if (Number.isFinite(n) && n >= 2000 && n <= 2100) return n;
  const ms = Number(id);
  // 2000-01-01 em ms: abaixo disso não é um Date.now(), é "g1"/"1"/etc.
  if (Number.isFinite(ms) && ms > 946684800000) return new Date(ms).getFullYear();
  return new Date().getFullYear();
};

const etiquetaDe = (mapa: Record<string, Partial<EtiquetaDeMeta>> | undefined, id: string): EtiquetaDeMeta => {
  const e = mapa?.[id];
  return {
    tags: Array.isArray(e?.tags) ? e!.tags.filter((t): t is string => typeof t === "string") : [],
    ano: anoDaMeta(id, e?.ano),
    notas: typeof e?.notas === "string" ? e!.notas : "",
  };
};

/** Filtro único: nome de etiqueta OU ano (como string). null = todas. */
export const casaComFiltro = (e: EtiquetaDeMeta, filtro: string | null) =>
  filtro === null || e.tags.includes(filtro) || String(e.ano) === filtro;

export const EtiquetasDasMetas = ({ onFiltrar }: { onFiltrar?: (ids: Set<string> | null) => void } = {}) => {
  const { get } = useUserData();
  const brutas = get<unknown>("goals-board-v2", []);
  const metas = useMemo(() => (Array.isArray(brutas) ? brutas : [])
    .filter((m): m is { id: string; title: string } => !!m && typeof m === "object" && typeof (m as { id?: unknown }).id === "string")
    .map(m => ({ id: m.id, title: typeof m.title === "string" ? m.title : "Meta" })), [brutas]);
  const [etiquetas, setEtiquetas] = usePersistedState<Record<string, EtiquetaDeMeta>>("goals-etiquetas", {});
  const [filtro, setFiltro] = useState<string | null>(null);
  const [editando, setEditando] = useState<string | null>(null);
  const [novaTag, setNovaTag] = useState("");
  // (26/12) o ano enquanto é digitado: "202" ainda não é ano, e gravar na hora fazia o campo voltar sozinho pra 2026
  const [anoDigitado, setAnoDigitado] = useState<string | null>(null);

  const salvar = (id: string, patch: Partial<EtiquetaDeMeta>) =>
    setEtiquetas(prev => ({ ...(prev ?? {}), [id]: { ...etiquetaDe(prev, id), ...patch } }));
  const alternarTag = (id: string, tag: string) => {
    const atual = etiquetaDe(etiquetas, id);
    salvar(id, { tags: atual.tags.includes(tag) ? atual.tags.filter(t => t !== tag) : [...atual.tags, tag] });
  };

  // Chips de filtro: só o que está em uso (tag ou ano) — filtro sem resultado
  // é botão morto.
  const opcoes = useMemo(() => {
    const tags = new Set<string>(); const anos = new Set<string>();
    metas.forEach(m => { const e = etiquetaDe(etiquetas, m.id); e.tags.forEach(t => tags.add(t)); anos.add(String(e.ano)); });
    return { tags: [...tags].sort((a, b) => a.localeCompare(b)), anos: [...anos].sort((a, b) => b.localeCompare(a)) };
  }, [metas, etiquetas]);

  // 25/09: o `return null` vinha ANTES do useEffect — criar a 1ª meta mudava o
  // número de hooks e derrubava a tela. Agora os hooks rodam sempre.
  const visiveis = metas.filter(m => casaComFiltro(etiquetaDe(etiquetas, m.id), filtro));
  // O quadro de cima (GoalsBoardV2) recebe o mesmo filtro (13/09): antes só
  // esta lista filtrava e o quadro seguia mostrando tudo.
  useEffect(() => {
    onFiltrar?.(filtro === null ? null : new Set(visiveis.map(m => m.id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtro, visiveis.map(m => m.id).join("|")]);
  if (metas.length === 0) return null;

  return (
    <div className="bg-card rounded-xl border border-border p-4 space-y-3">
      <h3 className="text-xs font-bold flex items-center gap-2"><Tag className="w-4 h-4 text-purple-500" /> ETIQUETAS E NOTAS DAS METAS</h3>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar metas por etiqueta">
        <button onClick={() => setFiltro(null)} aria-pressed={filtro === null}
          className={`text-[10px] px-2 py-1 rounded-full border ${filtro === null ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground hover:bg-muted"}`}>Todas</button>
        {opcoes.anos.map(a => (
          <button key={`ano-${a}`} onClick={() => setFiltro(f => f === a ? null : a)} aria-pressed={filtro === a}
            className={`text-[10px] px-2 py-1 rounded-full border ${filtro === a ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground hover:bg-muted"}`}>📅 {a}</button>
        ))}
        {opcoes.tags.map(t => (
          <button key={`tag-${t}`} onClick={() => setFiltro(f => f === t ? null : t)} aria-pressed={filtro === t}
            className={`text-[10px] px-2 py-1 rounded-full border ${filtro === t ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground hover:bg-muted"}`}>{t}</button>
        ))}
      </div>
      <div className="space-y-1.5">
        {visiveis.length === 0 && <p className="text-xs text-muted-foreground text-center py-2">Nenhuma meta com essa etiqueta.</p>}
        {visiveis.map(m => {
          const e = etiquetaDe(etiquetas, m.id);
          const aberta = editando === m.id;
          return (
            <div key={m.id} className="rounded-lg border border-border bg-muted/20 px-3 py-2 space-y-2">
              <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium truncate">{m.title}</p>
                  <div className="flex flex-wrap gap-1 mt-1">
                    <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-purple-500/10 text-purple-700 dark:text-purple-300">📅 {e.ano}</span>
                    {e.tags.map(t => <span key={t} className="text-[9px] px-1.5 py-0.5 rounded-full bg-primary/10 text-primary">{t}</span>)}
                    {e.notas && <span className="text-[9px] text-muted-foreground">📝</span>}
                  </div>
                </div>
                <button onClick={() => { setEditando(aberta ? null : m.id); setNovaTag(""); setAnoDigitado(null); }}
                  aria-label={`${aberta ? "Fechar" : "Editar"} etiquetas de ${m.title}`}
                  className="w-9 h-9 flex items-center justify-center rounded-md text-muted-foreground hover:text-primary hover:bg-primary/10">
                  {aberta ? <Check className="w-4 h-4" /> : <Edit3 className="w-3.5 h-3.5" />}
                </button>
              </div>
              {aberta && (
                <div className="space-y-2 pt-1 border-t border-border/60">
                  <div className="flex flex-wrap gap-1.5">
                    {Array.from(new Set([...SUGESTOES_ETIQUETAS, ...e.tags])).map(t => (
                      <button key={t} onClick={() => alternarTag(m.id, t)} aria-pressed={e.tags.includes(t)}
                        className={`text-[10px] px-2 py-1 rounded-full border ${e.tags.includes(t) ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground hover:bg-muted"}`}>{t}</button>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <Input value={novaTag} onChange={ev => setNovaTag(ev.target.value)} placeholder="Outra etiqueta..." className="text-xs h-8"
                      onKeyDown={ev => { if (ev.key === "Enter" && novaTag.trim()) { alternarTag(m.id, novaTag.trim()); setNovaTag(""); } }} />
                    <Input type="number" min={2000} max={2100} value={anoDigitado ?? e.ano} aria-label="Ano da meta" className="text-xs h-8 w-24"
                      onChange={ev => {
                        const ano = Number(ev.target.value);
                        setAnoDigitado(ev.target.value);
                        if (ano >= 2000 && ano <= 2100) salvar(m.id, { ano });
                      }}
                      onBlur={() => setAnoDigitado(null)} />
                  </div>
                  <Textarea value={e.notas} onChange={ev => salvar(m.id, { notas: ev.target.value })}
                    placeholder="Documentar: contexto, decisões, o que aprendeu..." className="text-xs min-h-[60px]" />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

/* ============================================================
 * REFLEXÕES ANTERIORES (com foto) — avaliação 5★ (set/2026):
 * "deveria ter um diário como o de pet, onde você pode adicionar fotos e
 *  imagens do dia". Mesmo PhotoPicker do PetDiary (comprime pra 600px JPEG
 * e guarda a data URL dentro da entrada). Entrada antiga sem `photoUrl`
 * continua válida — só não mostra imagem.
 * ============================================================ */
export type EntradaDiario = { text: string; prompt: string; photoUrl?: string };

export const ReflexoesAnteriores = ({ entradas, hoje }: { entradas: Record<string, EntradaDiario>; hoje: string }) => (
  <div className="bg-card rounded-xl border border-border p-4">
    <h3 className="text-xs font-bold mb-3">📅 REFLEXÕES ANTERIORES</h3>
    <div className="space-y-2">
      {Object.entries(entradas ?? {}).filter(([d, e]) => d !== hoje && e).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 10).map(([date, entry]) => (
        <div key={date} className="bg-muted/30 rounded-lg p-3 border border-border">
          <p className="text-xs font-bold mb-1">{new Date(date + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "short", day: "numeric", month: "long" })}</p>
          {entry.prompt && <p className="text-[10px] text-muted-foreground italic mb-1">Prompt: {entry.prompt}</p>}
          <p className="text-xs whitespace-pre-wrap">{entry.text}</p>
          {entry.photoUrl && (
            <img src={entry.photoUrl} alt={`Foto do dia ${date}`} className="mt-2 rounded-lg w-full max-h-48 object-cover" />
          )}
        </div>
      ))}
    </div>
  </div>
);

/* CARTA PRO FUTURO (26/09, varredura). A regra era `new Date() >= new
 * Date(openDate)`: "2026-12-25" vira meia-noite UTC, que no Brasil é 24/12 às
 * 21h — a carta abria na véspera e a tela dizia "Será aberta em 24/12". Agora
 * compara DIA LOCAL com dia local (chave YYYY-MM-DD). Valor antigo fora desse
 * formato ainda passa pelo Date, pra carta velha nunca ficar trancada. */
export const cartaPodeAbrir = (abrirEm: unknown, hoje: string = localDayKey()): boolean => {
  if (typeof abrirEm !== "string" || !abrirEm) return false;
  if (/^\d{4}-\d{2}-\d{2}$/.test(abrirEm)) return hoje >= abrirEm;
  const d = new Date(abrirEm);
  return !Number.isNaN(d.getTime()) && Date.now() >= d.getTime();
};

/** Amanhã, dia local — a data mínima pra selar (selar pra hoje ou pro passado abria na hora). */
export const amanhaLocal = (agora: Date = new Date()): string =>
  localDayKey(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + 1));

const ListEditor = ({ items, setItems, newItem, setNewItem, placeholder, colorClass, onAdd }: {
  items: string[]; setItems: (v: string[]) => void; newItem: string; setNewItem: (v: string) => void; placeholder: string; colorClass: string; onAdd?: () => void;
}) => {
  const handleAdd = () => {
    const v = newItem.trim();
    if (!v) return;
    setItems([...items, v]);
    setNewItem("");
    onAdd?.();
  };
  const removeAt = (idx: number) => setItems(items.filter((_, i) => i !== idx));
  return (
    <div>
      <div className="flex gap-2 mb-2">
        <Input
          value={newItem}
          onChange={e => setNewItem(e.target.value)}
          placeholder={placeholder}
          className="text-xs h-8"
          onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); handleAdd(); } }}
        />
        <Button size="sm" className="h-8 px-2" onClick={handleAdd}><Plus className="w-3 h-3" /></Button>
      </div>
      <div className="space-y-1">
        {items.map((item, i) => (
          <div key={i} className={`flex items-center justify-between rounded-md px-3 py-1.5 text-xs ${colorClass}`}>
            <span>{item}</span>
            <button onClick={() => removeAt(i)} className="opacity-50 hover:opacity-100"><X className="w-3 h-3" /></button>
          </div>
        ))}
      </div>
    </div>
  );
};



const DesenvolvimentoPessoal = () => {
  // A seta ←: no app, o hub; na demo (/preview/desenvolvimento), o mesmo
  // destino do botão de baixo dela (P5, 30/09). Antes: /lp → /comecar.
  const voltarDoModulo = useVoltarDoModulo();
  const location = useLocation();
  const isPreview = ehCaminhoDeDemo(location.pathname);
  // ?tab= permite deep-link (a demo do funil de metas abre direto na aba Metas)
  // ids das metas que passam no filtro de etiqueta/ano (null = sem filtro) — ver EtiquetasDasMetas
  const [metasFiltradas, setMetasFiltradas] = useState<Set<string> | null>(null);
  const [activeTab, setActiveTab] = useState(() => {
    try {
      const t = new URLSearchParams(window.location.search).get("tab");
      return t && ["sobre", "metas", "diario", "humor", "respiracao", "gratidao", "carta", "desafios", ABA_2027.id].includes(t) ? t : "sobre";
    } catch { return "sobre"; }
  });
  useScrollActiveTabIntoView(activeTab);
  const reportTab = useTabReporter();
  // 21/10: a aba "📒 SEU 2027" só existe pra conta com o pacote (upsell da web); sem ele a barra é a de sempre
  const { pacote: pacote2027 } = usePacote2027();
  const temPacote2027 = !!pacote2027;
  const abasDoModulo = useMemo(() => (temPacote2027 ? [ABA_2027, ...ABAS_DP] : ABAS_DP), [temPacote2027]);
  const abas = useAbasOcultas("desenvolvimento", abasDoModulo);
  /* `?tab=2027` chega ANTES da conta carregar (a aba ainda não existe e a barra cai na 1ª visível): quando o pacote
   * aparece, volta pra ela — 1 vez, só se foi pedido pela URL */
  const [pediu2027] = useState(() => { try { return new URLSearchParams(window.location.search).get("tab") === ABA_2027.id; } catch { return false; } });
  const voltou2027 = useRef(false);
  useEffect(() => {
    if (!pediu2027 || !temPacote2027 || voltou2027.current) return;
    voltou2027.current = true;
    setActiveTab(ABA_2027.id);
  }, [pediu2027, temPacote2027]);
  const trocarAba = useCallback((id: string) => { setActiveTab(id); reportTab?.(id); }, [reportTab]);
  const { set: setUserData, isGuest } = useUserData();

  // SOBRE MIM
  const [motivations, setMotivations] = usePersistedState<string[]>("dp-motivations", defaultMotivations);
  const [newMotivation, setNewMotivation] = useState("");
  const [affirmations, setAffirmations] = usePersistedState<string[]>("dp-affirmations", defaultAffirmations);
  const [newAffirmation, setNewAffirmation] = useState("");
  const [strengths, setStrengths] = usePersistedState<string[]>("dp-strengths", []);
  const [newStrength, setNewStrength] = useState("");
  const [weaknesses, setWeaknesses] = usePersistedState<string[]>("dp-weaknesses", []);
  const [newWeakness, setNewWeakness] = useState("");
  const [skills, setSkills] = usePersistedState<string[]>("dp-skills", []);
  const [newSkill, setNewSkill] = useState("");
  const [skillsToLearn, setSkillsToLearn] = usePersistedState<string[]>("dp-skills-learn", []);
  const [newSkillToLearn, setNewSkillToLearn] = useState("");
  const [values, setValues] = usePersistedState<string[]>("dp-values", []);
  const [newValue, setNewValue] = useState("");
  const [canControl, setCanControl] = usePersistedState<string[]>("dp-can-control", []);
  const [newCanControl, setNewCanControl] = useState("");
  const [cantControl, setCantControl] = usePersistedState<string[]>("dp-cant-control", []);
  const [newCantControl, setNewCantControl] = useState("");

  // METAS — agora no GoalsBoardV2

  // RODA DA VIDA
  const [wheelScores, setWheelScores] = usePersistedState<Record<string, number>>("dp-wheel",
    Object.fromEntries(lifeAreas.map(a => [a.id, 5]))
  );

  // BUCKET LIST — movido para GoalsBoardV2

  // GRATIDÃO
  const [gratitudeEntries, setGratitudeEntries] = usePersistedState<Record<string, string[]>>("dp-gratitude", {});
  const [gratidaoDaHome] = usePersistedState<Record<string, string[]>>("core-gratitude-log", {}); // só leitura: quem grava é o "+" da Home
  const historicoGratidao = useMemo(() => juntarGratidao(gratitudeEntries, gratidaoDaHome), [gratitudeEntries, gratidaoDaHome]);
  const today = localDayKey();
  const [todayGratitude, setTodayGratitude] = useState<string[]>(() => gratitudeEntries[today] || ["", "", ""]);

  // LEITURAS
  const [books, setBooks] = usePersistedState<{id: string; title: string; author: string; status: string; rating: number; notes: string}[]>("dp-books", []);
  const [newBookTitle, setNewBookTitle] = useState("");
  const [newBookAuthor, setNewBookAuthor] = useState("");

  // VISÃO — movido para GoalsBoardV2

  // === NEW: JOURNALING ===
  const [journalEntries, setJournalEntries] = usePersistedState<Record<string, EntradaDiario>>("dp-journal", {});
  // Foto do dia (5★: "diário como o de pet, onde você pode adicionar fotos").
  // Mesma dança da reflexão abaixo: o valor salvo pode chegar depois do mount.
  const [todayPhoto, setTodayPhoto] = useState<string | undefined>(() => journalEntries[today]?.photoUrl);
  const fotoAplicada = useRef<string | undefined>(journalEntries[today]?.photoUrl);
  useEffect(() => {
    const salva = journalEntries[today]?.photoUrl;
    if (salva && salva !== todayPhoto && todayPhoto === fotoAplicada.current) {
      setTodayPhoto(salva);
      fotoAplicada.current = salva;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [journalEntries, today]);
  const journalPrompts = [
    "O que aprendi hoje?", "O que me incomodou hoje e por quê?", "O que me fez sorrir hoje?",
    "Se eu pudesse mudar uma coisa no meu dia, o que seria?", "O que estou evitando enfrentar?",
    "Qual foi minha maior vitória recente?", "Como me sinto agora e por quê?",
  ];
  const [todayJournal, setTodayJournal] = useState(journalEntries[today]?.text || "");
  // FIX 16/07 ("salvar reflexão não funciona"): o texto salvo chega DEPOIS do
  // mount (hidratação/chave pesada) e o campo ficava vazio pra sempre — a
  // pessoa reescrevia, salvava e no retorno via vazio de novo. Sincroniza o
  // campo quando o dado chegar, sem atropelar o que ela estiver digitando.
  const reflexaoAplicada = useRef(journalEntries[today]?.text || "");
  useEffect(() => {
    const salvo = journalEntries[today]?.text || "";
    if (salvo && salvo !== todayJournal && todayJournal === reflexaoAplicada.current) {
      setTodayJournal(salvo);
      reflexaoAplicada.current = salvo;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [journalEntries, today]);
  const [todayPrompt] = useState(() => journalEntries[today]?.prompt || journalPrompts[Math.floor(Math.random() * journalPrompts.length)]);

  // === NEW: MOOD TRACKER ===
  // 1.0.22 (28/10): o humor do dia é um só (lib/humor-do-dia) — lê `dp-mood-log`, o `mood-log` da Rotina e o
  // `core-mood-log` do "+" da Home; grava nas 3. `moodLog` aqui é o histórico UNIFICADO { dia: 1–5 }.
  const { historico: moodLog, registrar: registrarHumor } = useHumorDoDia(today);

  // === NEW: BREATHING TIMER ===
  const [breathPhase, setBreathPhase] = useState<"idle" | "in" | "hold" | "out">("idle");
  const [breathCount, setBreathCount] = useState(0);
  const [breathTimer, setBreathTimer] = useState(0);
  const breathRef = useRef<NodeJS.Timeout | null>(null);

  const startBreathing = () => {
    setBreathPhase("in"); setBreathCount(0); setBreathTimer(4);
    let phase: "in" | "hold" | "out" = "in";
    let count = 0;
    const cycle = () => {
      if (phase === "in") { phase = "hold"; setBreathPhase("hold"); setBreathTimer(7); }
      else if (phase === "hold") { phase = "out"; setBreathPhase("out"); setBreathTimer(8); }
      else { count++; setBreathCount(count); if (count >= 4) { stopBreathing(); return; } phase = "in"; setBreathPhase("in"); setBreathTimer(4); }
    };
    const tick = () => {
      setBreathTimer(prev => {
        if (prev <= 1) { cycle(); return phase === "in" ? 4 : phase === "hold" ? 7 : 8; }
        return prev - 1;
      });
    };
    breathRef.current = setInterval(tick, 1000);
  };
  const stopBreathing = () => { if (breathRef.current) clearInterval(breathRef.current); setBreathPhase("idle"); };
  useEffect(() => () => { if (breathRef.current) clearInterval(breathRef.current); }, []);

  // === NEW: LETTER TO FUTURE SELF ===
  const [futureLetter, setFutureLetter] = usePersistedState<{text: string; openDate: string; written: string}>("dp-future-letter", { text: "", openDate: "", written: "" });
  // Rascunho nasce VAZIO (26/09, varredura): começava com o texto da carta
  // selada, e "Escrever nova carta" mostrava a carta inteira antes da data.
  const [letterDraft, setLetterDraft] = useState("");
  const [letterDate, setLetterDate] = useState("");
  const canOpenLetter = cartaPodeAbrir(futureLetter.openDate, today);
  // "Escrever nova carta" apaga a atual: dois toques, nunca um (26/09, varredura).
  const [confirmarNovaCarta, setConfirmarNovaCarta] = useState(false);
  const descartarCarta = () => {
    setFutureLetter({ text: "", openDate: "", written: "" });
    setLetterDraft(""); setLetterDate(""); setConfirmarNovaCarta(false);
  };
  const selarCarta = () => {
    if (!letterDraft.trim()) { toast.error("Escreva a carta antes de selar"); return; }
    if (!letterDate) { toast.error("Escolha o dia de abrir"); return; }
    if (letterDate < amanhaLocal()) { toast.error("Escolha uma data a partir de amanhã"); return; }
    setFutureLetter({ text: letterDraft, openDate: letterDate, written: today });
    setLetterDraft(""); setLetterDate("");
  };
  const botaoNovaCarta = (selada: boolean) => confirmarNovaCarta ? (
    <div className="mt-3 space-y-2">
      <p className="text-[11px] text-muted-foreground">
        {selada ? "Ela ainda não foi aberta. Apagar agora não tem volta." : "Apagar esta carta não tem volta."}
      </p>
      <div className="flex items-center justify-center gap-2">
        <Button variant="destructive" size="sm" onClick={descartarCarta}>Apagar a carta e escrever outra</Button>
        <Button variant="ghost" size="sm" onClick={() => setConfirmarNovaCarta(false)}>Manter</Button>
      </div>
    </div>
  ) : (
    <Button variant="outline" size="sm" className="mt-3" onClick={() => setConfirmarNovaCarta(true)}>Escrever nova carta</Button>
  );

  // === NEW: 30-DAY CHALLENGE ===
  const [challenges, setChallenges] = usePersistedState<{name: string; days: boolean[]}[]>("dp-challenges", []);
  const [newChallengeName, setNewChallengeName] = useState("");
  // Apagar desafio em DOIS toques (26/09, varredura): leva junto os dias marcados.
  const [apagandoDesafio, setApagandoDesafio] = useState<number | null>(null);

  // === NEW: SCORECARD SEMANAL ===
  const [weeklyScores, setWeeklyScores] = usePersistedState<Record<string, Record<string, number>>>("dp-weekly-scores", {});
  const currentWeek = (() => { const d = new Date(); const start = new Date(d.getFullYear(), 0, 1); return `${d.getFullYear()}-W${Math.ceil(((d.getTime() - start.getTime()) / 86400000 + start.getDay() + 1) / 7)}`; })();
  const thisWeekScores = weeklyScores[currentWeek] || Object.fromEntries(lifeAreas.map(a => [a.id, 5]));
  // "2026-W40" é a chave gravada, não é texto de gente (26/09): o título
  // mostra a semana como a pessoa lê — "21 a 27/09".
  const rotuloDaSemana = (() => {
    const seg = parseLocalDay(semanaAtualId());
    const dom = new Date(seg); dom.setDate(seg.getDate() + 6);
    const dd = (d: Date) => String(d.getDate()).padStart(2, "0");
    const mm = (d: Date) => String(d.getMonth() + 1).padStart(2, "0");
    return seg.getMonth() === dom.getMonth() ? `${dd(seg)} a ${dd(dom)}/${mm(dom)}` : `${dd(seg)}/${mm(seg)} a ${dd(dom)}/${mm(dom)}`;
  })();

  // === NEW: COURSES/PODCASTS TRACKER ===
  const [courses, setCourses] = usePersistedState<{id: string; title: string; platform: string; status: string; progress: number; notes: string}[]>("dp-courses", []);
  const [newCourseTitle, setNewCourseTitle] = useState("");

  // === NEW: DAILY QUOTE ===
  const [dailyQuote] = useState(() => motivationalQuotes[Math.floor(Math.random() * motivationalQuotes.length)]);

  const saveGratitude = () => { setGratitudeEntries({ ...gratitudeEntries, [today]: todayGratitude }); };


  const { onModuleComplete, CompletionDialog } = useModuleCompletionFlow("metas");

  return (
    <div className="min-h-screen bg-background pb-20">
      {CompletionDialog}
      <SpotlightOverlay
        moduleKey="metas"
        onComplete={onModuleComplete}
        steps={[
          { selector: '[data-spotlight="add-motivation"]', label: 'Adicione 1 motivação pra acordar todo dia.', advanceOnClick: false, advanceOnAction: "first_motivation", onEnter: () => setActiveTab("sobre") },
          // Mesmo beco sem saída do "limites" em Finanças (27/07) + o alvo
          // sumia da tela: ver GoalsBoardV2. Agora avança pela ação first_goal.
          { selector: '[data-spotlight="add-goal"]', label: 'Escreva o nome da sua primeira meta e toque em Criar.', advanceOnClick: false, advanceOnAction: "first_goal", checkKey: "goals-board-v2", checkValue: (v: any) => Array.isArray(v) && v.length > 0, onEnter: () => setActiveTab("metas") },
        ]}
      />
      <header className="border-b border-border bg-card sticky top-0 z-50">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={voltarDoModulo} aria-label={isPreview ? "Voltar" : "Todos os módulos"}><ArrowLeft className="w-5 h-5" /></Button>
          <IconeDoModulo id="desenvolvimento" antes={<Sparkles className="w-5 h-5 text-purple-600" />} />
          <h1 className="text-base font-bold tracking-tight">DESENVOLVIMENTO PESSOAL</h1>
          <div className="flex items-center gap-2 ml-auto pl-3 shrink-0">
            <MesDoCabecalho />
            <ThemeToggle />
          </div>
        </div>
        {/* Barra de abas com "ocultar" (segurar a aba ou o ⋯ no fim). */}
        <AbasOcultaveis abas={abas} ativa={activeTab} onTrocar={trocarAba} className="max-w-5xl mx-auto px-4 pb-2" />
      </header>

      {/* Daily Quote Banner */}
      <div className="max-w-5xl mx-auto px-4 pt-4">
        <div className="bg-gradient-to-r from-purple-500/10 to-pink-500/10 rounded-xl border border-purple-500/20 p-4 text-center">
          <p className="text-xs text-muted-foreground mb-1">💡 Frase do dia</p>
          <p className="text-sm font-bold italic">"{dailyQuote}"</p>
        </div>
      </div>

      <main className="max-w-5xl mx-auto px-4 py-4">
        <BoasVindasDoModulo moduleId="desenvolvimento" />


          {/* ========== SOBRE MIM ========== */}
          {activeTab === "sobre" && <div className="space-y-4">
            <div data-spotlight="add-motivation" className="bg-gradient-to-br from-yellow-50 to-amber-50 dark:from-yellow-500/10 dark:to-amber-500/10 rounded-xl border border-yellow-200 dark:border-yellow-500/30 p-4">
              <h3 className="text-xs font-bold mb-3 flex items-center gap-2"><Star className="w-4 h-4 text-yellow-500" /> O QUE ME MOTIVA A ACORDAR TODOS OS DIAS?</h3>
              <ListEditor items={motivations} setItems={setMotivations} newItem={newMotivation} setNewItem={setNewMotivation}
                placeholder="Adicionar motivação..." colorClass="bg-yellow-100/80 dark:bg-yellow-500/10 border border-yellow-200 dark:border-yellow-500/20"
                onAdd={() => window.dispatchEvent(new CustomEvent("core:activation", { detail: { action: "first_motivation" } }))} />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-gradient-to-br from-pink-50 to-rose-50 dark:from-pink-500/10 dark:to-rose-500/10 rounded-xl border border-pink-200 dark:border-pink-500/30 p-4">
                <h3 className="text-xs font-bold mb-3 flex items-center gap-2"><Heart className="w-4 h-4 text-pink-500" /> AFIRMAÇÕES</h3>
                <ListEditor items={affirmations} setItems={setAffirmations} newItem={newAffirmation} setNewItem={setNewAffirmation}
                  placeholder="Nova afirmação..." colorClass="bg-pink-100/80 dark:bg-pink-500/10 border border-pink-200 dark:border-pink-500/20" />
              </div>
              <div className="bg-gradient-to-br from-green-50 to-emerald-50 dark:from-green-500/10 dark:to-emerald-500/10 rounded-xl border border-green-200 dark:border-green-500/30 p-4">
                <h3 className="text-xs font-bold mb-3 flex items-center gap-2"><Shield className="w-4 h-4 text-green-500" /> MINHAS FORÇAS</h3>
                <ListEditor items={strengths} setItems={setStrengths} newItem={newStrength} setNewItem={setNewStrength}
                  placeholder="Nova força..." colorClass="bg-green-100/80 dark:bg-green-500/10 border border-green-200 dark:border-green-500/20" />
              </div>
              <div className="bg-gradient-to-br from-red-50 to-orange-50 dark:from-red-500/10 dark:to-orange-500/10 rounded-xl border border-red-200 dark:border-red-500/30 p-4">
                <h3 className="text-xs font-bold mb-3 flex items-center gap-2"><Target className="w-4 h-4 text-red-400" /> MINHAS FRAQUEZAS</h3>
                <ListEditor items={weaknesses} setItems={setWeaknesses} newItem={newWeakness} setNewItem={setNewWeakness}
                  placeholder="Nova fraqueza..." colorClass="bg-red-100/80 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20" />
              </div>
              <div className="bg-gradient-to-br from-blue-50 to-sky-50 dark:from-blue-500/10 dark:to-sky-500/10 rounded-xl border border-blue-200 dark:border-blue-500/30 p-4">
                <h3 className="text-xs font-bold mb-3 flex items-center gap-2"><Zap className="w-4 h-4 text-blue-500" /> MINHAS HABILIDADES</h3>
                <ListEditor items={skills} setItems={setSkills} newItem={newSkill} setNewItem={setNewSkill}
                  placeholder="Nova habilidade..." colorClass="bg-blue-100/80 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/20" />
              </div>
              <div className="bg-gradient-to-br from-cyan-50 to-teal-50 dark:from-cyan-500/10 dark:to-teal-500/10 rounded-xl border border-cyan-200 dark:border-cyan-500/30 p-4">
                <h3 className="text-xs font-bold mb-3 flex items-center gap-2"><Lightbulb className="w-4 h-4 text-cyan-500" /> QUERO DESENVOLVER</h3>
                <ListEditor items={skillsToLearn} setItems={setSkillsToLearn} newItem={newSkillToLearn} setNewItem={setNewSkillToLearn}
                  placeholder="Nova habilidade..." colorClass="bg-cyan-100/80 dark:bg-cyan-500/10 border border-cyan-200 dark:border-cyan-500/20" />
              </div>
              <div className="bg-gradient-to-br from-purple-50 to-violet-50 dark:from-purple-500/10 dark:to-violet-500/10 rounded-xl border border-purple-200 dark:border-purple-500/30 p-4">
                <h3 className="text-xs font-bold mb-3 flex items-center gap-2"><Compass className="w-4 h-4 text-purple-500" /> VALORES INEGOCIÁVEIS</h3>
                <ListEditor items={values} setItems={setValues} newItem={newValue} setNewItem={setNewValue}
                  placeholder="Novo valor..." colorClass="bg-purple-100/80 dark:bg-purple-500/10 border border-purple-200 dark:border-purple-500/20" />
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-gradient-to-br from-emerald-50 to-green-50 dark:from-emerald-500/10 dark:to-green-500/10 rounded-xl border border-emerald-200 dark:border-emerald-500/30 p-4">
                <h3 className="text-xs font-bold mb-3 flex items-center gap-2"><Check className="w-4 h-4 text-emerald-500" /> O QUE EU POSSO CONTROLAR</h3>
                <ListEditor items={canControl} setItems={setCanControl} newItem={newCanControl} setNewItem={setNewCanControl}
                  placeholder="Adicionar..." colorClass="bg-emerald-100/80 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20" />
              </div>
              <div className="bg-gradient-to-br from-slate-50 to-gray-50 dark:from-slate-500/10 dark:to-gray-500/10 rounded-xl border border-slate-200 dark:border-slate-500/30 p-4">
                <h3 className="text-xs font-bold mb-3 flex items-center gap-2"><Eye className="w-4 h-4 text-slate-500" /> NÃO POSSO CONTROLAR, MAS INFLUENCIO</h3>
                <ListEditor items={cantControl} setItems={setCantControl} newItem={newCantControl} setNewItem={setNewCantControl}
                  placeholder="Adicionar..." colorClass="bg-slate-100/80 dark:bg-slate-500/10 border border-slate-200 dark:border-slate-500/20" />
              </div>
            </div>
          </div>}

          {/* ========== METAS ========== */}
          {activeTab === "metas" && <div className="space-y-4">
            <GoalsBoardV2 />
            {/* Etiquetas/ano/notas por meta — chave irmã, o quadro acima não muda. */}
            <EtiquetasDasMetas />
          </div>}

          {/* ========== RODA DA VIDA ========== */}
          {activeTab === "diario" && <div className="space-y-4">
            <div className="bg-gradient-to-br from-indigo-50 to-purple-50 dark:from-indigo-500/10 dark:to-purple-500/10 rounded-xl border border-indigo-200 dark:border-indigo-500/30 p-4">
              <h3 className="text-xs font-bold mb-2 flex items-center gap-2"><PenTool className="w-4 h-4 text-indigo-500" /> DIÁRIO DE REFLEXÃO — {new Date().toLocaleDateString("pt-BR")}</h3>
              <div className="bg-indigo-100/50 dark:bg-indigo-500/5 rounded-lg p-3 mb-3 border border-indigo-200/50 dark:border-indigo-500/20">
                <p className="text-xs text-muted-foreground mb-1">💭 Prompt do dia:</p>
                <p className="text-sm font-medium italic">{todayPrompt}</p>
              </div>
              <Textarea value={todayJournal} onChange={e => setTodayJournal(e.target.value)}
                placeholder="Escreva livremente seus pensamentos..." className="text-xs min-h-[150px] mb-3" />
              {/* Foto do dia — mesmo PhotoPicker do diário do Pet (5★ set/2026) */}
              <div className="mb-3">
                <PhotoPicker value={todayPhoto} onChange={setTodayPhoto} onClear={() => setTodayPhoto(undefined)} label="Adicionar foto do dia" previewSize="md" />
              </div>
              <Button size="sm" className="w-full" onClick={() => {
                // `photoUrl` só entra quando existe: entrada sem foto fica igual à de sempre
                const entrada: EntradaDiario = { text: todayJournal, prompt: todayPrompt, ...(todayPhoto ? { photoUrl: todayPhoto } : {}) };
                setJournalEntries({ ...journalEntries, [today]: entrada });
                reflexaoAplicada.current = todayJournal;
                fotoAplicada.current = todayPhoto;
                // feedback explícito — antes salvava mudo e parecia quebrado
                // (a lista embaixo só mostra dias ANTERIORES, hoje não aparece)
                toast.success("Reflexão salva ✅");
              }}>Salvar reflexão 📝</Button>
            </div>
            <ReflexoesAnteriores entradas={journalEntries} hoje={today} />
          </div>}

          {/* ========== MOOD TRACKER ========== */}
          {activeTab === "humor" && <div className="space-y-4">
            <div className="bg-card rounded-xl border border-border p-4">
              <h3 className="text-xs font-bold mb-3 flex items-center gap-2"><Brain className="w-4 h-4" /> COMO VOCÊ ESTÁ HOJE?</h3>
              {/* Menores até o sm (26/09, varredura): com text-3xl + p-3 os 5
                  botões somavam 338 px e estouravam o card em qualquer celular
                  abaixo de ~430 px (a 360 saíam 5 px pra cada lado). */}
              <div className="flex justify-center gap-2 sm:gap-3 mb-4">
                {moodOptions.map(m => (
                  <button key={m.value} onClick={() => registrarHumor(m.value)} aria-label={m.label} aria-pressed={moodLog[today] === m.value}
                    className={`text-2xl sm:text-3xl p-2 sm:p-3 rounded-xl border-2 transition-all ${moodLog[today] === m.value ? `${m.color} border-primary scale-110` : "border-border hover:scale-105"}`}>
                    {m.emoji}
                  </button>
                ))}
              </div>
              {moodLog[today] && <p className="text-xs text-center text-muted-foreground">Hoje: {moodOptions.find(m => m.value === moodLog[today])?.label} {moodOptions.find(m => m.value === moodLog[today])?.emoji}</p>}
            </div>
            <div className="bg-card rounded-xl border border-border p-4">
              <h3 className="text-xs font-bold mb-3">📊 HUMOR DOS ÚLTIMOS 14 DIAS</h3>
              <div className="flex items-end gap-1 h-32">
                {Array.from({ length: 14 }, (_, i) => {
                  const d = new Date(); d.setDate(d.getDate() - (13 - i));
                  const key = localDayKey(d);
                  const val = moodLog[key] || 0;
                  const colors = ["", "bg-red-400", "bg-orange-400", "bg-yellow-400", "bg-green-300", "bg-green-500"];
                  // A coluna ocupa a altura toda (h-full) e a barra mora numa
                  // faixa flex-1: sem altura definida, o `height: %` resolvia
                  // contra "auto" e nenhuma barra aparecia (26/09, varredura).
                  return (
                    <div key={i} className="flex-1 h-full flex flex-col items-center gap-1" data-testid="humor-coluna">
                      <div className="w-full flex-1 flex items-end">
                        <div className={`w-full rounded-t ${val ? colors[val] : "bg-muted/30"}`} style={{ height: `${val ? val * 20 : 5}%` }} />
                      </div>
                      <span className="text-[8px] text-muted-foreground">{d.getDate()}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Scorecard Semanal dentro de Humor */}
            <div className="bg-card rounded-xl border border-border p-4">
              <h3 className="text-xs font-bold mb-3 flex items-center gap-2"><BarChart3 className="w-4 h-4" /> SCORECARD SEMANAL — {rotuloDaSemana}</h3>
              <p className="text-xs text-muted-foreground mb-4">Dê uma nota de 1 a 10 para cada área nesta semana:</p>
              <div className="space-y-3">
                {lifeAreas.map(area => {
                  const Icon = area.icon; const score = thisWeekScores[area.id] || 5;
                  return (
                    <div key={area.id} className="flex items-center gap-3">
                      <Icon className={`w-4 h-4 ${area.color}`} />
                      <span className="text-xs font-medium w-28">{area.name}</span>
                      <input type="range" min={1} max={10} value={score}
                        onChange={e => {
                          const updated = { ...thisWeekScores, [area.id]: Number(e.target.value) };
                          setWeeklyScores({ ...weeklyScores, [currentWeek]: updated });
                        }} className="flex-1 h-2 accent-primary" />
                      <span className="text-xs font-bold w-8 text-right">{score}/10</span>
                    </div>
                  );
                })}
              </div>
              <div className="mt-4 bg-gradient-to-r from-blue-500/10 to-purple-500/10 rounded-lg p-3 border border-blue-500/20">
                <p className="text-xs font-bold">📊 Média da semana: {(Object.values(thisWeekScores).reduce((a, b) => a + b, 0) / lifeAreas.length).toFixed(1)}/10</p>
              </div>
            </div>
            {Object.keys(weeklyScores).length > 1 && (
              <div className="bg-card rounded-xl border border-border p-4">
                <h3 className="text-xs font-bold mb-3">📈 EVOLUÇÃO SEMANAL</h3>
                <div className="space-y-2">
                  {Object.entries(weeklyScores).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 8).map(([week, scores]) => (
                    <div key={week} className="flex items-center gap-3">
                      <span className="text-xs font-medium w-20">{week}</span>
                      <Progress value={(Object.values(scores).reduce((a, b) => a + b, 0) / lifeAreas.length) * 10} className="h-2 flex-1" />
                      <span className="text-xs font-bold">{(Object.values(scores).reduce((a, b) => a + b, 0) / lifeAreas.length).toFixed(1)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>}
          {activeTab === "respiracao" && <div className="space-y-4">
            <div className="bg-gradient-to-br from-teal-50 to-cyan-50 dark:from-teal-500/10 dark:to-cyan-500/10 rounded-xl border border-teal-200 dark:border-teal-500/30 p-6 text-center">
              <h3 className="text-xs font-bold mb-4 flex items-center justify-center gap-2"><Wind className="w-4 h-4 text-teal-500" /> RESPIRAÇÃO 4-7-8</h3>
              <div className={`w-32 h-32 mx-auto rounded-full border-4 flex items-center justify-center mb-4 transition-all duration-1000 ${
                breathPhase === "in" ? "scale-125 border-teal-400 bg-teal-100 dark:bg-teal-500/20" :
                breathPhase === "hold" ? "scale-125 border-amber-400 bg-amber-100 dark:bg-amber-500/20" :
                breathPhase === "out" ? "scale-75 border-blue-400 bg-blue-100 dark:bg-blue-500/20" :
                "border-border bg-muted/30"
              }`}>
                <div className="text-center">
                  <p className="text-2xl font-bold">{breathPhase === "idle" ? "🧘" : breathTimer}</p>
                  <p className="text-xs font-medium">{breathPhase === "in" ? "INSPIRE" : breathPhase === "hold" ? "SEGURE" : breathPhase === "out" ? "EXPIRE" : "Pronto?"}</p>
                </div>
              </div>
              <p className="text-xs text-muted-foreground mb-3">Ciclo {breathCount}/4</p>
              {breathPhase === "idle" ? (
                <Button onClick={startBreathing} className="bg-teal-500 hover:bg-teal-600 text-white">Iniciar respiração</Button>
              ) : (
                <Button onClick={stopBreathing} variant="outline">Parar</Button>
              )}
              <p className="text-xs text-muted-foreground mt-4">Inspire por 4s → Segure por 7s → Expire por 8s. Reduz ansiedade e estresse.</p>
            </div>
          </div>}
          {activeTab === "gratidao" && <div className="space-y-4">
            <div className="bg-gradient-to-br from-amber-50 to-yellow-50 dark:from-amber-500/10 dark:to-yellow-500/10 rounded-xl border border-amber-200 dark:border-amber-500/30 p-4">
              <h3 className="text-xs font-bold mb-3 flex items-center gap-2"><Heart className="w-4 h-4 text-amber-500" /> GRATIDÃO — {new Date().toLocaleDateString("pt-BR")}</h3>
              {[0,1,2].map(i => (
                <div key={i} className="flex items-center gap-2 mb-2">
                  <span className="text-sm">{i + 1}.</span>
                  <Input value={todayGratitude[i] || ""} onChange={e => { const u = [...todayGratitude]; u[i] = e.target.value; setTodayGratitude(u); }} placeholder="Sou grato(a) por..." className="text-xs h-8" />
                </div>
              ))}
              <Button size="sm" className="mt-2 w-full" onClick={saveGratitude}>Salvar 🙏</Button>
            </div>
            <div className="bg-card rounded-xl border border-border p-4">
              <h3 className="text-xs font-bold mb-3">📅 HISTÓRICO</h3>
              {Object.entries(historicoGratidao).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 14).map(([date, items]) => (
                <div key={date} className="bg-muted/30 rounded-lg p-3 border border-border mb-2">
                  <p className="text-xs font-bold mb-1">{new Date(date + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "short", day: "numeric", month: "long" })}</p>
                  {items.map((item, i) => <p key={i} className="text-xs text-muted-foreground">• {item}</p>)}
                </div>
              ))}
            </div>
          </div>}

          {/* ========== CARTA PARA O FUTURO ========== */}
          {activeTab === "carta" && <div className="space-y-4">
            <div className="bg-gradient-to-br from-rose-50 to-pink-50 dark:from-rose-500/10 dark:to-pink-500/10 rounded-xl border border-rose-200 dark:border-rose-500/30 p-4">
              <h3 className="text-xs font-bold mb-3 flex items-center gap-2"><Mail className="w-4 h-4 text-rose-500" /> CARTA PARA O EU DO FUTURO</h3>
              {futureLetter.written && !canOpenLetter ? (
                <div className="text-center py-8">
                  <p className="text-4xl mb-3">📩</p>
                  <p className="text-sm font-bold">Carta selada!</p>
                  {/* dataSegura: "AAAA-MM-DD" é dia LOCAL — o new Date() mostrava a véspera */}
                  <p className="text-xs text-muted-foreground">Será aberta em: {dataSegura(futureLetter.openDate, "dd/MM/yyyy")}</p>
                  {botaoNovaCarta(true)}
                </div>
              ) : canOpenLetter ? (
                <div>
                  <p className="text-xs text-muted-foreground mb-2">📬 Sua carta está pronta para ser aberta!</p>
                  <div className="bg-white dark:bg-background rounded-lg p-4 border border-rose-200 dark:border-rose-500/20">
                    <p className="text-xs italic whitespace-pre-wrap">{futureLetter.text}</p>
                    <p className="text-[10px] text-muted-foreground mt-2">Escrita em: {dataSegura(futureLetter.written, "dd/MM/yyyy")}</p>
                  </div>
                  {botaoNovaCarta(false)}
                </div>
              ) : (
                <div>
                  <p className="text-xs text-muted-foreground mb-3">Escreva uma carta para você mesmo no futuro. Só poderá ler na data escolhida:</p>
                  <Textarea value={letterDraft} onChange={e => setLetterDraft(e.target.value)}
                    placeholder="Querido(a) eu do futuro..." className="text-xs min-h-[120px] mb-3" />
                  <div className="flex items-center gap-2 mb-3">
                    <span className="text-xs">Abrir em:</span>
                    {/* min = amanhã: selar pra hoje ou pro passado abria a carta na hora */}
                    <Input type="date" min={amanhaLocal()} value={letterDate} onChange={e => setLetterDate(e.target.value)} className="text-xs h-8 w-40" aria-label="Abrir em" />
                  </div>
                  <Button size="sm" className="w-full" onClick={selarCarta}>Selar carta ✉️</Button>
                </div>
              )}
            </div>
          </div>}

          {/* ========== 30-DAY CHALLENGES ========== */}
          {activeTab === ABA_2027.id && temPacote2027 && <Pacote2027 />}

          {activeTab === "desafios" && <div className="space-y-4">
            <div className="bg-card rounded-xl border border-border p-4">
              <h3 className="text-xs font-bold mb-3 flex items-center gap-2"><Flame className="w-4 h-4 text-orange-500" /> DESAFIOS DE 30 DIAS</h3>
              <div className="flex gap-2 mb-3">
                <Input value={newChallengeName} onChange={e => setNewChallengeName(e.target.value)} placeholder="Ex: 30 dias de leitura" className="text-xs h-8 flex-1" />
                <Button size="sm" className="h-8" onClick={() => {
                  if (newChallengeName.trim()) { setChallenges([...challenges, { name: newChallengeName.trim(), days: Array(30).fill(false) }]); setNewChallengeName(""); }
                }}><Plus className="w-3 h-3" /></Button>
              </div>
              {challenges.map((ch, ci) => (
                <div key={ci} className="bg-muted/30 rounded-lg p-3 border border-border mb-3">
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-sm font-bold">{ch.name}</p>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">{ch.days.filter(Boolean).length}/30</span>
                      {apagandoDesafio === ci ? (
                        <button onClick={() => { setChallenges(challenges.filter((_, i) => i !== ci)); setApagandoDesafio(null); }}
                          aria-label={`Confirmar: apagar o desafio ${ch.name} e os dias marcados`}
                          className="px-1.5 py-1 rounded text-[9px] font-bold text-destructive border border-destructive/40">
                          apagar?
                        </button>
                      ) : (
                        <button onClick={() => setApagandoDesafio(ci)} aria-label={`Apagar o desafio ${ch.name}`} className="p-1"><Trash2 className="w-3 h-3 text-muted-foreground" /></button>
                      )}
                    </div>
                  </div>
                  <Progress value={(ch.days.filter(Boolean).length / 30) * 100} className="h-2 mb-2" />
                  <div className="grid grid-cols-10 gap-1">
                    {ch.days.map((done, di) => (
                      <button key={di} onClick={() => {
                        const u = [...challenges]; u[ci] = { ...ch, days: ch.days.map((d, j) => j === di ? !d : d) }; setChallenges(u);
                      }} className={`aspect-square rounded text-[8px] font-medium ${done ? "bg-green-500 text-white" : "bg-muted/50 text-muted-foreground hover:bg-muted"}`}>
                        {di + 1}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              {challenges.length === 0 && <p className="text-xs text-muted-foreground text-center py-8">Crie um desafio de 30 dias! 🔥</p>}
            </div>
          </div>}


      </main>
    </div>
  );
};

export default DesenvolvimentoPessoal;
