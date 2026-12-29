import { useState, useRef } from "react";
import { localDayKey, parseLocalDay } from "@/lib/utils";
import { motion, AnimatePresence } from "framer-motion";
import { Plus, Trash2, Camera, ArrowLeftRight, X } from "lucide-react";
import { toast } from "sonner";
import { usePersistedState } from "@/hooks/use-persisted-state";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { avisarApagado } from "@/lib/desfazer";
import { avisarFotoNaDemo, estaNaDemo } from "./AnexosDeSaude";

interface Measurement {
  date: string;
  peso: string;
  bf: string;
  cintura: string;
  bracoD: string;
  bracoE: string;
  pernaD: string;
  pernaE: string;
  peito: string;
  /* 01/11 (chamados 08e0f4c8, b9a4d90f): medidas novas. Opcionais — medida gravada antes
     não tem esses campos e aparece com "—" na tabela. */
  gluteo?: string;
  panturrilha?: string;
  posteriorCoxa?: string;
  /** o "⚖️ Peso" da Home grava { date, weight, id } nesta mesma chave */
  weight?: number | string;
  id?: string;
}

type CampoMedida = Exclude<keyof Measurement, "date" | "weight" | "id">;

/** `curto`: o que cabe dentro do campo no celular (o nome inteiro fica na tabela). `largo`: o campo ocupa a linha toda. */
const fields: { key: CampoMedida; label: string; unit: string; curto?: string; largo?: boolean }[] = [
  { key: "peso", label: "PESO", unit: "kg" },
  { key: "bf", label: "BF%", unit: "%" },
  { key: "cintura", label: "CINTURA", unit: "cm" },
  { key: "bracoD", label: "BRAÇO D", unit: "cm" },
  { key: "bracoE", label: "BRAÇO E", unit: "cm" },
  { key: "pernaD", label: "PERNA D", unit: "cm" },
  { key: "pernaE", label: "PERNA E", unit: "cm" },
  { key: "peito", label: "PEITO", unit: "cm" },
  { key: "gluteo", label: "GLÚTEO/QUADRIL", unit: "cm", curto: "GLÚTEO" },
  { key: "panturrilha", label: "PANTURRILHA", unit: "cm", curto: "PANTURR." },
  { key: "posteriorCoxa", label: "POSTERIOR DA COXA", unit: "cm", largo: true },
];

/** "80,5" ou "80.5" → 80.5 · vazio → null · lixo ("abc") → NaN (26/09, varredura) */
const lerMedida = (texto: unknown): number | null => {
  const t = String(texto ?? "").trim().replace(",", ".");
  if (!t) return null;
  return /^(\d+(\.\d*)?|\.\d+)$/.test(t) ? Number(t) : NaN;
};

/** Valor da tabela com vírgula ("35,5 cm"). Lixo gravado antes da validação
 *  aparece como foi digitado, sem unidade — some quando a pessoa apagar. */
const mostrarMedida = (m: Measurement, f: (typeof fields)[number]) => {
  const bruto = f.key === "peso" && !String(m.peso ?? "").trim() && m.weight != null ? m.weight : m[f.key];
  const n = lerMedida(bruto);
  if (n === null) return "—";
  if (Number.isNaN(n)) return String(bruto).trim();
  return `${n.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}${f.unit === "%" ? "%" : f.unit === "kg" ? "kg" : " cm"}`;
};

const diaCurto = (key: string) =>
  key ? parseLocalDay(key).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) : "—";

interface BodyPhoto {
  date: string;
  url: string;
}

interface SentimentEntry {
  sentiment: string;
  /** na entrada do dia, o texto do CONTENTE; na entrada "desafio:<dia>", o do DESAFIO */
  note: string;
  items?: string[];
  /** só na entrada "desafio:<dia>": como estava o texto do CONTENTE na última gravação daqui */
  contente?: string;
}

/** 28/12 (chamado 8b491be9): CONTENTE e DESAFIO gravavam no mesmo `note`, e o que se escrevia num aparecia no outro. O DESAFIO ganhou uma entrada
 *  só dele no registro, e não um campo na do dia: o app que ainda não atualizou regrava a do dia só com o que conhece (o campo novo sumiria), mas
 *  carrega as outras entradas sem mexer. */
const chaveDesafio = (dia: string) => `desafio:${dia}`;

/** Os dois textos do dia. O app antigo grava tudo no `note` do dia: se o cartão aberto é o DESAFIO e o texto não é o que saiu daqui (diferente da
 *  cópia, ou registro de antes, sem cópia), ele é do DESAFIO, e o CONTENTE volta da cópia. */
const textosDoDia = (log: Record<string, SentimentEntry>, dia: string) => {
  const doDia = log[dia], desafio = log[chaveDesafio(dia)];
  const note = doDia?.note || "";
  if (doDia?.sentiment === "desafio" && desafio?.contente !== note) return { contente: desafio?.contente || "", desafio: note };
  return { contente: note, desafio: desafio?.note || "" };
};

const sentiments = [
  { id: "descontente", emoji: "😐", label: "Descontente", headerBg: "bg-purple-200 dark:bg-purple-900/40", bodyBg: "bg-card" },
  { id: "contente", emoji: "🤗", label: "Contente", headerBg: "bg-pink-400 dark:bg-pink-800/60", bodyBg: "bg-card", headerText: "text-white dark:text-pink-100" },
  { id: "desafio", emoji: "🎯", label: "Desafio", headerBg: "bg-stone-200 dark:bg-stone-800/40", bodyBg: "bg-card" },
];

const todayStr = () => localDayKey(); // dia LOCAL — toISOString virava amanhã depois das 21h (fix 16/07)

export const BodyEvolution = () => {
  const { user } = useAuth();
  const today = todayStr();
  const [measurements, setMeasurements] = usePersistedState<Measurement[]>("core-saude-measures", []);
  const [photos, setPhotos] = usePersistedState<BodyPhoto[]>("core-saude-body-photos", []);
  const [sentimentLog, setSentimentLog] = usePersistedState<Record<string, SentimentEntry>>("core-saude-sentiment", {});
  const [showForm, setShowForm] = useState(false);
  const [compareMode, setCompareMode] = useState(false);
  const [compareIdx, setCompareIdx] = useState<[number, number]>([0, 1]);
  const [newM, setNewM] = useState<Measurement>({ date: today, peso: "", bf: "", cintura: "", bracoD: "", bracoE: "", pernaD: "", pernaE: "", peito: "", gluteo: "", panturrilha: "", posteriorCoxa: "" });
  const [newSentimentItem, setNewSentimentItem] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  /* SALVAR MEDIDAS (26/09, varredura): só peso ou cintura contavam — com BF% ou
     braço preenchidos o botão não fazia nada e não dizia nada — e "abc" virava
     "abckg" na tabela. Agora qualquer medida serve, número com vírgula ou ponto,
     e o que não for número avisa em vez de ir pra tabela. */
  const saveMeasurement = () => {
    const preenchidos = fields.filter(f => String(newM[f.key] ?? "").trim());
    if (preenchidos.length === 0) { toast.error("Preencha pelo menos uma medida"); return; }
    const invalidos = preenchidos.filter(f => Number.isNaN(lerMedida(newM[f.key])));
    if (invalidos.length > 0) {
      toast.error(`Confira ${invalidos.map(f => f.label).join(", ")}: só números (ex.: 80,5)`);
      return;
    }
    const nova: Measurement = { ...newM, date: newM.date || today };
    fields.forEach(f => { nova[f.key] = String(newM[f.key] ?? "").trim(); });
    setMeasurements(prev => [...prev, nova]);
    setNewM({ date: today, peso: "", bf: "", cintura: "", bracoD: "", bracoE: "", pernaD: "", pernaE: "", peito: "", gluteo: "", panturrilha: "", posteriorCoxa: "" });
    setShowForm(false);
  };

  /* APAGAR UMA MEDIDA (26/09, varredura): a lixeira filtrava por DATA — duas
     medidas no mesmo dia viravam duas colunas "26/09" e a 1ª lixeira apagava
     as duas, sem aviso. Agora é pelo índice no array gravado (só a medida da
     Home tem id) e o toast oferece desfazer. */
  const apagarMedida = (idx: number) => {
    const alvo = measurements[idx];
    if (!alvo) return;
    setMeasurements(prev => prev.filter((_, j) => j !== idx));
    avisarApagado(`Medida de ${diaCurto(alvo.date)} apagada`, () =>
      setMeasurements(prev => {
        const volta = [...prev];
        volta.splice(Math.min(idx, volta.length), 0, alvo);
        return volta;
      }));
  };

  // Demo (/preview): foto não tem pra onde subir — avisa em vez de abrir a
  // galeria e não fazer nada (26/09, varredura)
  const escolherFoto = () => {
    if (estaNaDemo()) { avisarFotoNaDemo(); return; }
    fileRef.current?.click();
  };

  const uploadPhoto = async (file: File) => {
    if (!user) return;
    setUploading(true);
    try {
      const ext = file.name.split(".").pop();
      const path = `${user.id}/body/${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from("skin-photos").upload(path, file);
      if (error) throw error;
      // O bucket virou privado (foto de corpo não pode ser link aberto), então
      // getPublicUrl passou a devolver URL que não resolve — a foto subia e
      // aparecia quebrada. URL assinada de 1 ano, igual ao image-upload.ts.
      const { data: signed } = await supabase.storage
        .from("skin-photos")
        .createSignedUrl(path, 60 * 60 * 24 * 365);
      if (!signed?.signedUrl) throw new Error("signed url");
      setPhotos(prev => [...prev, { date: today, url: signed.signedUrl }]);
    } catch (e) {
      console.error("Upload failed", e);
    }
    setUploading(false);
  };

  // o índice original viaja junto: é ele que identifica a medida pra apagar.
  // Mesmo dia: a registrada por último vem primeiro.
  const sorted = measurements
    .map((m, idx) => ({ m, idx }))
    .sort((a, b) => (b.m.date || "").localeCompare(a.m.date || "") || b.idx - a.idx);
  const todaySentiment = sentimentLog[today];

  const textos = textosDoDia(sentimentLog, today);
  const sentimentItems = todaySentiment?.items || [];

  /** Toda gravação do dia passa por aqui: muda só o que veio e mantém o resto (os dois textos sempre separados). */
  const gravarDia = (muda: Partial<{ sentiment: string; contente: string; desafio: string; items: string[] }>) =>
    setSentimentLog(prev => {
      const antes = prev[today];
      const t = textosDoDia(prev, today);
      return {
        ...prev,
        [today]: {
          sentiment: muda.sentiment ?? antes?.sentiment ?? "",
          note: muda.contente ?? t.contente,
          items: muda.items ?? antes?.items ?? [],
        },
        [chaveDesafio(today)]: { sentiment: "desafio", note: muda.desafio ?? t.desafio, contente: muda.contente ?? t.contente },
      };
    });

  const addSentimentItem = () => {
    if (!newSentimentItem.trim()) return;
    gravarDia({ items: [...sentimentItems, newSentimentItem.trim()] });
    setNewSentimentItem("");
  };

  return (
    <div className="space-y-5">
      {/* ── BEFORE & AFTER ── */}
      {photos.length >= 2 && (
        <div className="rounded-2xl border border-border overflow-hidden bg-card">
          <div className="bg-blue-200 dark:bg-blue-900/40 px-5 py-4 flex items-center justify-between">
            <h3 className="text-base font-black uppercase tracking-wide text-foreground">Antes & Depois</h3>
            <span className="text-3xl">📸</span>
          </div>
          <div className="p-4">
            <button
              onClick={() => setCompareMode(!compareMode)}
              className="w-full py-2.5 rounded-xl bg-primary/10 hover:bg-primary/15 text-primary text-xs font-bold transition-colors flex items-center justify-center gap-2"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" /> {compareMode ? "Fechar" : "Comparar Fotos"}
            </button>
            {compareMode && (
              <div className="grid grid-cols-2 gap-3 mt-3">
                {[0, 1].map(slot => (
                  <div key={slot}>
                    <select className="w-full text-xs mb-2 bg-muted rounded-lg px-2 py-2 border border-input text-foreground"
                      value={compareIdx[slot]}
                      onChange={e => { const i = [...compareIdx] as [number, number]; i[slot] = Number(e.target.value); setCompareIdx(i); }}>
                      {photos.map((p, i) => (
                        <option key={i} value={i}>{new Date(p.date + "T12:00:00").toLocaleDateString("pt-BR")}</option>
                      ))}
                    </select>
                    <img src={photos[compareIdx[slot]]?.url} alt="Body" className="w-full aspect-[3/4] object-cover rounded-xl" />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── FOTOS DE PROGRESSO ── */}
      <div className="rounded-2xl border border-border overflow-hidden bg-card">
        <div className="bg-green-200 dark:bg-green-900/40 px-5 py-4 flex items-center justify-between">
          <h3 className="text-base font-black uppercase tracking-wide text-foreground">Fotos de Progresso</h3>
          <span className="text-3xl">📷</span>
        </div>
        <div className="p-4">
          <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-hide">
            {/* APAGAVA A FOTO ERRADA (corrigido 16/08): o map era sobre
                `photos.slice(-8)`, então `i` era o índice DENTRO da fatia,
                mas o filter rodava no array COMPLETO. Com mais de 8 fotos,
                tocar na primeira visível apagava uma foto antiga que nem
                estava na tela. Mapeando o array inteiro e fatiando a SAÍDA,
                `i` volta a ser o índice real (conserta o key={i} junto).
                E a confirmação existe porque foto pessoal ninguém recupera —
                até 16/08 o botão era invisível no Android (opacity-0 +
                group-hover, ver index.css) mas continuava tocável: dava pra
                apagar uma foto sem ver nada. */}
            {photos.map((p, i) => (
              <div key={i} className="relative flex-shrink-0 w-20 h-28 rounded-xl overflow-hidden group">
                <img src={p.url} alt="Progress" className="w-full h-full object-cover" />
                <div className="absolute bottom-0 left-0 right-0 bg-black/60 px-1.5 py-0.5">
                  <span className="text-[8px] text-white">{new Date(p.date + "T12:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}</span>
                </div>
                <button
                  aria-label="Apagar foto"
                  onClick={() => { if (window.confirm("Apagar esta foto?")) setPhotos(prev => prev.filter((_, j) => j !== i)); }}
                  className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/60 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            )).slice(-8)}
            <button onClick={escolherFoto} disabled={uploading}
              className="flex-shrink-0 w-20 h-28 rounded-xl border-2 border-dashed border-muted-foreground/30 flex flex-col items-center justify-center gap-1 hover:border-primary/50 transition-colors">
              {uploading ? <span className="text-[10px] text-muted-foreground">Enviando...</span> : (
                <><Camera className="w-5 h-5 text-muted-foreground" /><span className="text-[9px] text-muted-foreground">Adicionar</span></>
              )}
            </button>
          </div>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={e => { if (e.target.files?.[0]) uploadPhoto(e.target.files[0]); }} />
        </div>
      </div>

      {/* ── PROGRESSO DE MEDIDAS ── */}
      <div className="rounded-2xl border border-border overflow-hidden bg-card">
        <div className="bg-pink-300 dark:bg-pink-900/40 px-5 py-4 flex items-center justify-between">
          <h3 className="text-base font-black uppercase tracking-wide text-foreground">Progresso de Medidas</h3>
          <span className="text-3xl">📏</span>
        </div>

        <div className="p-4">
          <button onClick={() => setShowForm(!showForm)}
            className="w-full py-2.5 rounded-xl bg-primary/10 hover:bg-primary/15 text-primary text-xs font-bold transition-colors flex items-center justify-center gap-2 mb-3">
            {showForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />} {showForm ? "Cancelar" : "Registrar Medidas"}
          </button>
        </div>

        <AnimatePresence>
          {showForm && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden px-4 mb-3">
              <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-muted">
                <Input type="date" value={newM.date} onChange={e => setNewM({ ...newM, date: e.target.value })} className="col-span-2 text-xs h-9 appearance-none [&::-webkit-date-and-time-value]:text-left" />
                {fields.map(f => (
                  <div key={f.key} className={`relative ${f.largo ? "col-span-2" : ""}`}>
                    <Input value={newM[f.key] ?? ""} inputMode="decimal" onChange={e => setNewM({ ...newM, [f.key]: e.target.value })} placeholder={f.curto ?? f.label} aria-label={f.label} className="text-xs h-9 pr-8" />
                    <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground">{f.unit}</span>
                  </div>
                ))}
                <button onClick={saveMeasurement}
                  className="col-span-2 py-2.5 rounded-xl bg-[hsl(var(--saude-green)/0.12)] text-[hsl(var(--saude-green))] text-xs font-bold hover:bg-[hsl(var(--saude-green)/0.2)] transition-colors">
                  Salvar Medidas
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {sorted.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-pink-200/60 dark:bg-pink-900/20">
                  <th className="text-left px-3 py-2.5 font-bold text-foreground uppercase tracking-wider">.</th>
                  {/* lixeira no cabeçalho da PRÓPRIA coluna (26/09, varredura):
                      antes ficavam amontoadas no canto, sem dizer de qual era */}
                  {sorted.slice(0, 4).map(({ m, idx }) => (
                    <th key={idx} className="text-center px-2 pt-2.5 pb-1 font-bold text-foreground">
                      {diaCurto(m.date)}
                      <button onClick={() => apagarMedida(idx)} aria-label={`Apagar medida de ${diaCurto(m.date)}`}
                        className="mx-auto mt-0.5 w-8 h-8 rounded-lg flex items-center justify-center hover:bg-muted transition-colors">
                        <Trash2 className="w-3.5 h-3.5 text-muted-foreground hover:text-destructive transition-colors" />
                      </button>
                    </th>
                  ))}
                  <th className="px-1 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {fields.map((f, fi) => (
                  <tr key={f.key} className={`${fi % 2 === 0 ? "bg-pink-50/50 dark:bg-pink-950/10" : ""} border-t border-border/30`}>
                    <td className="px-3 py-2.5 font-bold text-foreground uppercase">{f.label}</td>
                    {sorted.slice(0, 4).map(({ m, idx }) => (
                      <td key={idx} className="text-center px-2 py-2.5 text-muted-foreground">
                        {mostrarMedida(m, f)}
                      </td>
                    ))}
                    <td className="px-1 py-2.5" />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="px-4 pb-4 text-center">
            <p className="text-sm text-muted-foreground">Nenhuma medida registrada</p>
            <p className="text-xs text-muted-foreground/70 mt-1">Clique em "Registrar Medidas" para começar</p>
          </div>
        )}
      </div>

      {/* ── SENTIMENT CARDS ── */}
      <div className="space-y-4">
        {sentiments.map(s => {
          const isActive = todaySentiment?.sentiment === s.id;
          return (
            <div key={s.id} className="rounded-2xl border border-border overflow-hidden bg-card">
              {/* Colored header band with emoji */}
              <button
                onClick={() => gravarDia({ sentiment: s.id })}
                className={`w-full px-5 py-4 flex items-center justify-between transition-all ${s.headerBg} ${isActive ? "ring-2 ring-primary/30" : ""}`}
              >
                <h3 className={`text-sm font-black uppercase tracking-wide ${s.headerText || "text-foreground"}`}>{s.label}</h3>
                <span className="text-3xl">{s.emoji}</span>
              </button>

              {/* Body - show when active */}
              {isActive && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  className="p-4 space-y-3"
                >
                  {s.id === "descontente" && (
                    <>
                      {sentimentItems.map((item, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <span className="text-sm text-foreground">{item}</span>
                          <button onClick={() => gravarDia({ items: sentimentItems.filter((_, j) => j !== i) })} className="ml-auto">
                            <Trash2 className="w-3 h-3 text-muted-foreground" />
                          </button>
                        </div>
                      ))}
                      <div className="flex gap-2">
                        <Input value={newSentimentItem} onChange={e => setNewSentimentItem(e.target.value)}
                          onKeyDown={e => e.key === "Enter" && addSentimentItem()}
                          placeholder="O que te incomoda?" className="text-xs h-9" />
                        <button onClick={addSentimentItem} className="h-9 w-9 rounded-lg bg-muted flex items-center justify-center">
                          <Plus className="w-4 h-4 text-muted-foreground" />
                        </button>
                      </div>
                    </>
                  )}

                  {s.id === "contente" && (
                    <Textarea
                      value={textos.contente}
                      onChange={e => gravarDia({ contente: e.target.value })}
                      placeholder="Escreva como você está se sentindo..."
                      className="text-sm min-h-[80px] border-0 bg-transparent resize-none focus-visible:ring-0 p-0 text-muted-foreground placeholder:text-muted-foreground/50"
                    />
                  )}

                  {s.id === "desafio" && (
                    <Textarea
                      value={textos.desafio}
                      onChange={e => gravarDia({ desafio: e.target.value })}
                      placeholder="Ficar até o Natal sem doce!"
                      className="text-sm min-h-[80px] border-0 bg-transparent resize-none focus-visible:ring-0 p-0 text-foreground placeholder:text-muted-foreground/50"
                    />
                  )}
                </motion.div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
