import { useEffect, useRef, useState } from "react";
import { CampoDinheiro } from "@/components/ui/campo-dinheiro";
import { numeroBR, textoBR } from "@/lib/data-normalizers";
import { Plus, Trash2, ShoppingCart, TrendingUp, Calendar, Heart, AlertTriangle, ExternalLink, ImagePlus, Link2, Loader2, Link, CheckCircle2, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { supabase } from "@/integrations/supabase/client";
import { computeDailyBudget, computeLooseBillsOutflow, computeMonthlyOutflow } from "@/lib/finance-totals";
import { dataSegura } from "@/lib/utils";
import { avisarApagado } from "@/lib/desfazer";

interface WishlistItem {
  id: string;
  name: string;
  price: number;
  savedAmount: number;
  priority: "alta" | "media" | "baixa";
  category: string;
  link?: string;
  imageUrl?: string;
  targetDate?: string;
}

interface WishlistItemsProps {
  items: WishlistItem[];
  setItems: (items: WishlistItem[]) => void;
  monthlyBudget: number;
  totalExpenses: number;
  totalDebts: number;
  monthlyInstallments: number;
  fixedExpenses?: any[];
  dueDays?: any[];
  /** (07/11) fatura do mês anterior que cai neste (Index variaveisMes.doMesAnterior) — fora do ritmo da previsão. */
  faturaDoMesAnterior?: number;
  /** (v1029, lib/finance-previsto) receita/gasto com data depois de hoje neste mês: fora do saldo atual, entram
   *  na previsão UMA vez (o gasto previsto não vira ritmo do dia) — a mesma conta do Dashboard. */
  receitaPrevista?: number;
  gastoPrevisto?: number;
}

const priorityConfig = {
  alta: { label: "Alta", color: "bg-red-500", dot: "bg-red-400" },
  media: { label: "Média", color: "bg-amber-500", dot: "bg-amber-400" },
  baixa: { label: "Baixa", color: "bg-emerald-500", dot: "bg-emerald-400" },
};

const categories = ["Eletrônicos", "Vestuário", "Casa", "Lazer", "Viagem", "Educação", "Saúde", "Outros"];

/** Dinheiro com 2 casas e o sinal antes do R$ ("-R$ 500,00") — 26/09. */
const reais = (v: number) => {
  const r = Math.round((Number(v) || 0) * 100) / 100;
  return `${r < 0 ? "-" : ""}R$ ${Math.abs(r).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

/**
 * PREVISÃO DO FIM DO MÊS — a MESMA do Dashboard (26/09, varredura). Esta tela
 * tinha conta própria e errada: "Contas pendentes (5) − R$ 1.940" era
 * quantidade × média dos fixos (as contas somavam R$ 940), e "Gastos atuais"
 * deixava a parcela de fora — dava R$ 621 aqui e +R$ 1.471 no Dashboard.
 * Agora: saída do mês por computeMonthlyOutflow (fixos + variáveis +
 * parcelas), contas a reservar por computeDailyBudget (lib/finance-totals —
 * a correção feita lá vale aqui também) e, como no Dashboard, o ritmo dos
 * variáveis projetado pros dias que faltam depois de hoje.
 *
 * `gastosFixosEVariaveis` é o `totalExpenses` que o Index manda pra esta tela
 * (variáveis + fixos, SEM parcelas — as parcelas chegam à parte).
 */
export const previsaoDoMes = (
  receita: number,
  gastosFixosEVariaveis: number,
  parcelasDoMes: number,
  fixedExpenses: { value?: unknown }[],
  dueDays: unknown[],
  agora: Date = new Date(),
  /** (07/11, bug "previsao-fatura") a fatura do mês anterior que cai neste (Index variaveisMes.doMesAnterior):
   *  já está em `gastosFixosEVariaveis`, entra uma vez e não segue o ritmo do dia — como no Dashboard. */
  faturaDoMesAnterior = 0,
  /** (v1029) gasto com data depois de hoje neste mês: entra inteiro na saída, uma vez, fora do ritmo do dia */
  gastoPrevisto = 0,
) => {
  const fixos = (fixedExpenses ?? []).reduce((s: number, e) => s + (Number(e?.value) || 0), 0);
  const variaveis = Math.max(0, gastosFixosEVariaveis - fixos);
  const doDiaADia = Math.max(0, variaveis - (Number.isFinite(faturaDoMesAnterior) ? Math.max(0, faturaDoMesAnterior) : 0));
  // (17/10) + contas avulsas do MEU MÊS, como no Index
  const previstoGasto = Number.isFinite(gastoPrevisto) ? Math.max(0, gastoPrevisto) : 0;
  const saidaDoMes = computeMonthlyOutflow(variaveis, fixos, parcelasDoMes || 0, computeLooseBillsOutflow(dueDays as any[] ?? [], fixedExpenses ?? [])) + previstoGasto;
  const base = computeDailyBudget(receita, saidaDoMes, dueDays ?? [], fixedExpenses ?? []);
  const dia = agora.getDate();
  const diasNoMes = new Date(agora.getFullYear(), agora.getMonth() + 1, 0).getDate();
  const diasDepoisDeHoje = diasNoMes - dia;
  const projecaoVariavel = dia > 0 ? (doDiaADia / dia) * diasDepoisDeHoje : 0;
  return {
    saidaDoMes,
    contasPendentes: base.unpaidBillsEstimate,
    projecaoVariavel,
    diasDepoisDeHoje,
    saldoProjetado: base.availableReal - projecaoVariavel,
  };
};

// ── URL Import (same pattern as Biblioteca) ──
const ImportFromUrl = ({ onImport }: { onImport: (data: { title: string; image: string; price: number; url: string }) => void }) => {
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);

  const fetchMetadata = async () => {
    if (!url.trim()) return;
    setLoading(true);
    try {
      const { data } = await supabase.functions.invoke('fetch-product-metadata', { body: { url: url.trim() } });
      if (data?.success && data.data) {
        onImport({
          title: data.data.title || "",
          image: data.data.image || "",
          price: data.data.price || 0,
          url: url.trim(),
        });
        setUrl("");
      }
    } catch (err) {
      console.error('Failed to fetch product metadata:', err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-lg border-2 border-dashed border-pink-300 dark:border-pink-700 bg-pink-50/50 dark:bg-pink-950/20 p-3">
      <p className="text-[10px] font-black uppercase tracking-wider text-pink-700 dark:text-pink-400 mb-2 flex items-center gap-1">
        <Link className="w-3 h-3" /> IMPORTAR DE URL (AMAZON, MERCADO LIVRE...)
      </p>
      <div className="flex gap-1.5">
        <Input value={url} onChange={e => setUrl(e.target.value)} placeholder="Cole o link do produto aqui..."
          className="h-8 text-xs flex-1" onKeyDown={e => e.key === "Enter" && fetchMetadata()} />
        <Button size="sm" className="h-8 px-3 bg-pink-500 hover:bg-pink-600 text-white" onClick={fetchMetadata} disabled={loading || !url.trim()}>
          {loading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Link className="w-3 h-3" />}
        </Button>
      </div>
    </div>
  );
};

export const WishlistItems = ({ items: rawItems, setItems, monthlyBudget, totalExpenses, totalDebts, monthlyInstallments, fixedExpenses = [], dueDays = [], faturaDoMesAnterior = 0, receitaPrevista = 0, gastoPrevisto = 0 }: WishlistItemsProps) => {
  // (v1029) a receita da previsão = a que já entrou + a prevista (como o "Receitas previstas" do Dashboard)
  const receitaDaPrevisao = monthlyBudget + (Number.isFinite(receitaPrevista) ? Math.max(0, receitaPrevista) : 0);
  // Defensive: normalize items so missing/invalid price/savedAmount don't crash the UI
  const items: WishlistItem[] = (Array.isArray(rawItems) ? rawItems : []).map((i: any) => ({
    ...i,
    price: Number(i?.price) || 0,
    savedAmount: Number(i?.savedAmount) || 0,
  }));
  const [showForm, setShowForm] = useState(false);
  const [newItem, setNewItem] = useState<Partial<WishlistItem>>({
    priority: "media",
    category: "Outros",
    savedAmount: 0,
  });
  const [addAmounts, setAddAmounts] = useState<Record<string, string>>({});

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>, isNew: boolean, itemId?: string) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const dataUrl = ev.target?.result as string;
      if (isNew) {
        setNewItem({ ...newItem, imageUrl: dataUrl });
      } else if (itemId) {
        setItems(items.map(i => i.id === itemId ? { ...i, imageUrl: dataUrl } : i));
      }
    };
    reader.readAsDataURL(file);
  };

  const addItem = () => {
    if (!newItem.name || !newItem.price) return;
    const item: WishlistItem = {
      id: Date.now().toString(),
      name: newItem.name,
      price: newItem.price,
      savedAmount: newItem.savedAmount || 0,
      priority: newItem.priority || "media",
      category: newItem.category || "Outros",
      link: newItem.link,
      imageUrl: newItem.imageUrl,
      targetDate: newItem.targetDate,
    };
    setItems([...items, item]);
    setNewItem({ priority: "media", category: "Outros", savedAmount: 0 });
    setShowForm(false);
  };

  /* Apagar com "Desfazer" (26/09, varredura): um toque levava embora o iPad
     com R$ 2.550 guardados. O aviso diz quanto estava guardado, e o desfazer
     devolve o desejo inteiro (foto, link, guardado). */
  const ultimo = useRef({ lista: rawItems, gravar: setItems });
  useEffect(() => { ultimo.current = { lista: rawItems, gravar: setItems }; });

  const deleteItem = (id: string) => {
    const pos = items.findIndex((i) => i.id === id);
    if (pos < 0) return;
    const original = (Array.isArray(rawItems) ? rawItems : [])[pos] ?? items[pos];
    setItems(items.filter((i) => i.id !== id));
    const guardado = items[pos].savedAmount > 0 ? ` (tinha ${reais(items[pos].savedAmount)} guardados)` : "";
    avisarApagado(`Desejo apagado: ${items[pos].name}${guardado}`, () => {
      const { lista, gravar } = ultimo.current;
      const atual = Array.isArray(lista) ? lista : [];
      if (atual.some((i) => i?.id === id)) return;
      gravar([...atual.slice(0, pos), original, ...atual.slice(pos)]);
    });
  };

  /**
   * Editar o desejo (27/07).
   *
   * O "+ guardei" só soma. Preço de desejo muda o tempo todo (promoção, alta,
   * a pessoa mira num modelo mais caro) — e sem editar, ajustar o preço
   * significava apagar o item e perder tudo o que já tinha guardado nele.
   */
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState({ name: "", price: "", savedAmount: "", link: "", targetDate: "" });

  const comecarEdicao = (i: WishlistItem) => {
    setEditandoId(i.id);
    setRascunho({
      name: i.name,
      price: textoBR(i.price),
      savedAmount: textoBR(i.savedAmount),
      link: i.link ?? "",
      targetDate: i.targetDate ?? "",
    });
  };

  const salvarEdicao = () => {
    const preco = numeroBR(rascunho.price);
    const guardado = numeroBR(rascunho.savedAmount);
    if (!rascunho.name.trim() || !Number.isFinite(preco) || preco <= 0) return;
    setItems(items.map((i) => i.id !== editandoId ? i : {
      ...i,
      name: rascunho.name.trim(),
      price: preco,
      // guardado preso entre 0 e o preço novo — se o preço baixou pra menos do
      // que já foi guardado, o item passa a estar 100% pago, não 130%
      savedAmount: Math.max(0, Math.min(Number.isFinite(guardado) ? guardado : 0, preco)),
      link: rascunho.link.trim() || undefined,
      targetDate: rascunho.targetDate || undefined,
    }));
    setEditandoId(null);
  };

  const addToSaved = (id: string) => {
    const amount = numeroBR(addAmounts[id] || "0");
    if (!Number.isFinite(amount) || amount <= 0) return;
    setItems(items.map(i => i.id === id ? { ...i, savedAmount: Math.min(i.savedAmount + amount, i.price) } : i));
    setAddAmounts({ ...addAmounts, [id]: "" });
  };

  const totalWishlistValue = items.reduce((sum, i) => sum + i.price, 0);
  const totalSaved = items.reduce((sum, i) => sum + i.savedAmount, 0);
  const remainingToSave = totalWishlistValue - totalSaved;
  const overallProgress = totalWishlistValue > 0 ? (totalSaved / totalWishlistValue) * 100 : 0;
  
  // Previsão do fim do mês: a mesma do Dashboard (ver previsaoDoMes, 26/09)
  const previsao = previsaoDoMes(receitaDaPrevisao, totalExpenses, monthlyInstallments, fixedExpenses, dueDays, undefined, faturaDoMesAnterior, gastoPrevisto);
  const forecast = {
    projectedBalance: previsao.saldoProjetado,
    remainingDays: previsao.diasDepoisDeHoje,
    totalExpenses: previsao.saidaDoMes,
    unpaidBillsEstimate: previsao.contasPendentes,
    projectedVariableRemaining: previsao.projecaoVariavel,
  };

  const projectedAvailable = Math.max(0, forecast.projectedBalance);
  const savingsForWishlist = projectedAvailable * 0.3;
  const monthsToComplete = savingsForWishlist > 0 ? Math.ceil(remainingToSave / savingsForWishlist) : 0;
  const canAffordWithoutDebt = forecast.projectedBalance > 0;

  const sortedItems = [...items].sort((a, b) => {
    const priorityOrder = { alta: 0, media: 1, baixa: 2 };
    return priorityOrder[a.priority] - priorityOrder[b.priority];
  });

  return (
    <div className="space-y-5">
      {/* Header Stats — 2x2 grid like reference */}
      <div className="grid grid-cols-2 gap-3">
        <div className="bg-card rounded-xl border border-border p-3">
          <div className="flex items-center gap-2 mb-1">
            <Heart className="w-4 h-4 text-pink-400" />
            <p className="text-[10px] text-muted-foreground">Total de Desejos</p>
          </div>
          <p className="text-lg font-bold">R$ {totalWishlistValue.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
        </div>
        <div className="bg-card rounded-xl border border-border p-3">
          <div className="flex items-center gap-2 mb-1">
            <TrendingUp className="w-4 h-4 text-emerald-400" />
            <p className="text-[10px] text-muted-foreground">Já Guardado</p>
          </div>
          <p className="text-lg font-bold text-emerald-400">R$ {totalSaved.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
        </div>
        <div className="bg-card rounded-xl border border-border p-3">
          <div className="flex items-center gap-2 mb-1">
            <ShoppingCart className="w-4 h-4 text-orange-400" />
            <p className="text-[10px] text-muted-foreground">Falta Guardar</p>
          </div>
          <p className="text-lg font-bold text-orange-400">R$ {remainingToSave.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
        </div>
        <div className="bg-card rounded-xl border border-border p-3">
          <div className="flex items-center gap-2 mb-1">
            <Calendar className="w-4 h-4 text-blue-400" />
            <p className="text-[10px] text-muted-foreground">Tempo Estimado</p>
          </div>
          <p className="text-lg font-bold text-blue-400">
            {monthsToComplete > 0 ? (monthsToComplete === 1 ? "1 mês" : `${monthsToComplete} meses`) : "—"}
          </p>
          {monthsToComplete > 0 && (
            <p className="text-[9px] text-muted-foreground">30% do saldo livre</p>
          )}
        </div>
      </div>

      {/* Budget compatibility alert — only when user has financial data */}
      {(receitaDaPrevisao === 0 && totalExpenses === 0 && gastoPrevisto === 0) ? null : canAffordWithoutDebt ? (
        <div className="rounded-xl p-3 border bg-emerald-500/10 border-emerald-500/30">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-500 mt-0.5 flex-shrink-0" />
            <div className="w-full">
              <p className="text-xs font-semibold">✅ Seus desejos cabem no orçamento!</p>
              <p className="text-[10px] text-muted-foreground mt-0.5">
                Previsão fim do mês: {reais(forecast.projectedBalance)} → {reais(savingsForWishlist)}/mês para desejos (30%)
              </p>
              <div className="mt-2 pt-2 border-t border-emerald-500/20 space-y-1">
                <p className="text-[10px] text-muted-foreground font-medium">Como chegamos nesse valor:</p>
                <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[10px]">
                  <span className="text-muted-foreground">Receita</span>
                  <span className="text-right text-emerald-400">+ {reais(receitaDaPrevisao)}</span>
                  <span className="text-muted-foreground">Gastos do mês</span>
                  <span className="text-right text-red-400">- {reais(forecast.totalExpenses)}</span>
                  {forecast.unpaidBillsEstimate > 0 && (
                    <>
                      <span className="text-muted-foreground">Contas pendentes</span>
                      <span className="text-right text-orange-400">- {reais(forecast.unpaidBillsEstimate)}</span>
                    </>
                  )}
                  {forecast.projectedVariableRemaining > 0 && (
                    <>
                      <span className="text-muted-foreground">Projeção variável ({forecast.remainingDays}d)</span>
                      <span className="text-right text-orange-400">- {reais(forecast.projectedVariableRemaining)}</span>
                    </>
                  )}
                  <span className="text-muted-foreground font-semibold border-t border-border pt-0.5 mt-0.5">Saldo projetado</span>
                  <span className={`text-right font-semibold border-t border-border pt-0.5 mt-0.5 ${forecast.projectedBalance >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                    {reais(forecast.projectedBalance)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl p-3 border bg-destructive/10 border-destructive/30">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-destructive mt-0.5 flex-shrink-0" />
            <div className="w-full">
              <p className="text-xs font-semibold">⚠️ Previsão aponta saldo negativo no fim do mês</p>
              <p className="text-[10px] text-muted-foreground mt-0.5">
                Saldo projetado: {reais(forecast.projectedBalance)}. Foque em reduzir gastos primeiro.
              </p>
              <div className="mt-2 pt-2 border-t border-destructive/20 space-y-1">
                <p className="text-[10px] text-muted-foreground font-medium">Detalhamento:</p>
                <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[10px]">
                  <span className="text-muted-foreground">Receita</span>
                  <span className="text-right text-emerald-400">+ {reais(receitaDaPrevisao)}</span>
                  <span className="text-muted-foreground">Gastos do mês</span>
                  <span className="text-right text-red-400">- {reais(forecast.totalExpenses)}</span>
                  {forecast.unpaidBillsEstimate > 0 && (
                    <>
                      <span className="text-muted-foreground">Contas pendentes</span>
                      <span className="text-right text-orange-400">- {reais(forecast.unpaidBillsEstimate)}</span>
                    </>
                  )}
                  {forecast.projectedVariableRemaining > 0 && (
                    <>
                      <span className="text-muted-foreground">Projeção variável ({forecast.remainingDays}d)</span>
                      <span className="text-right text-orange-400">- {reais(forecast.projectedVariableRemaining)}</span>
                    </>
                  )}
                  <span className="text-muted-foreground font-semibold border-t border-border pt-0.5 mt-0.5">Saldo projetado</span>
                  <span className="text-right font-semibold border-t border-border pt-0.5 mt-0.5 text-red-400">
                    {reais(forecast.projectedBalance)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add Button */}
      <Button
        data-spotlight="add-wish"
        onClick={() => setShowForm(!showForm)}
        className="w-full h-10 bg-gradient-to-r from-pink-500 to-rose-400 hover:from-pink-600 hover:to-rose-500 text-white border-0"
      >
        <Plus className="w-4 h-4 mr-2" /> Adicionar Desejo
      </Button>

      {/* Add Form */}
      {showForm && (
        <div className="bg-card rounded-xl border border-border p-4 space-y-3">
          <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Novo Desejo</h3>

          {/* Import from URL */}
          <ImportFromUrl onImport={(data) => setNewItem(prev => ({
            ...prev,
            name: data.title || prev.name,
            imageUrl: data.image || prev.imageUrl,
            price: data.price || prev.price,
            link: data.url || prev.link,
          }))} />
          
          {/* Image preview / upload */}
          <div className="flex items-center gap-3">
            {newItem.imageUrl ? (
              <div className="relative w-16 h-16 rounded-lg overflow-hidden border border-border flex-shrink-0 bg-muted flex items-center justify-center">
                <img src={newItem.imageUrl} alt="" className="max-w-full max-h-full object-contain" />

                <button
                  onClick={() => setNewItem({ ...newItem, imageUrl: undefined })}
                  className="absolute top-0 right-0 bg-black/60 text-white rounded-bl p-0.5"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ) : (
              <label className="w-16 h-16 rounded-lg border-2 border-dashed border-border flex items-center justify-center cursor-pointer hover:border-pink-400 transition-colors flex-shrink-0">
                <ImagePlus className="w-5 h-5 text-muted-foreground" />
                <input type="file" accept="image/*" className="hidden" onChange={(e) => handleImageUpload(e, true)} />
              </label>
            )}
            <div className="flex-1 space-y-2">
              <Input placeholder="Nome do item" value={newItem.name || ""} onChange={(e) => setNewItem({ ...newItem, name: e.target.value })} className="h-8 text-xs" />
              <CampoDinheiro placeholder="Preço (R$)" valor={newItem.price} onValor={(n) => setNewItem({ ...newItem, price: n ?? 0 })} className="h-8 text-xs" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Input
              placeholder="Link do produto (opcional)"
              value={newItem.link || ""}
              onChange={(e) => setNewItem({ ...newItem, link: e.target.value })}
              className="h-8 text-xs col-span-2"
            />
            <select value={newItem.priority} onChange={(e) => setNewItem({ ...newItem, priority: e.target.value as any })} className="h-8 text-xs rounded-md border border-input bg-background px-2">
              <option value="alta">🔴 Alta</option>
              <option value="media">🟡 Média</option>
              <option value="baixa">🟢 Baixa</option>
            </select>
            <select value={newItem.category} onChange={(e) => setNewItem({ ...newItem, category: e.target.value })} className="h-8 text-xs rounded-md border border-input bg-background px-2">
              {categories.map((c) => (<option key={c} value={c}>{c}</option>))}
            </select>
            {/* FIX 17/07 (dono, gravação de tela): o hack text→date no focus
                não abre o seletor no CELULAR (o toque foca como texto e o SO
                já decidiu não abrir picker). type="date" nativo sempre; o
                rótulo vem do label flutuante abaixo. */}
            <div className="relative">
              <span className="absolute -top-1.5 left-2 px-1 bg-card text-[9px] text-muted-foreground leading-none pointer-events-none">
                Data alvo
              </span>
              <Input
                type="date"
                aria-label="Data alvo"
                value={newItem.targetDate || ""}
                onChange={(e) => setNewItem({ ...newItem, targetDate: e.target.value })}
                className="h-8 text-xs w-full"
              />
            </div>

            <CampoDinheiro placeholder="Já guardei (R$)" valor={newItem.savedAmount} onValor={(n) => setNewItem({ ...newItem, savedAmount: n ?? 0 })} className="h-8 text-xs" />
          </div>

          <div className="flex gap-2">
            <Button size="sm" onClick={addItem} className="h-8 text-xs flex-1 bg-gradient-to-r from-pink-500 to-rose-400 hover:from-pink-600 hover:to-rose-500 text-white border-0">
              Salvar
            </Button>
            <Button size="sm" variant="outline" onClick={() => setShowForm(false)} className="h-8 text-xs">
              Cancelar
            </Button>
          </div>
        </div>
      )}

      {/* Items Grid */}
      {sortedItems.length === 0 ? (
        <div className="bg-card rounded-xl border border-border p-10 text-center">
          <Heart className="w-10 h-10 mx-auto text-muted-foreground/30 mb-3" />
          <p className="text-sm text-muted-foreground">Nenhum desejo na lista ainda</p>
          <p className="text-xs text-muted-foreground/60 mt-1">Adicione algo que você quer conquistar!</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {sortedItems.map((item) => {
            const progress = (item.savedAmount / item.price) * 100;
            const remaining = item.price - item.savedAmount;
            const isComplete = progress >= 100;
            const priorityCfg = priorityConfig[item.priority];

            return (
              <div
                key={item.id}
                className={`bg-card rounded-xl border overflow-hidden transition-all hover:shadow-md ${
                  isComplete ? "border-emerald-500/40" : "border-border"
                }`}
              >
                {/* Image */}
                {item.imageUrl ? (
                  <div className="relative h-36 w-full overflow-hidden bg-muted flex items-center justify-center">
                    <img src={item.imageUrl} alt={item.name} className="max-w-full max-h-full object-contain" />

                    {isComplete && (
                      <div className="absolute inset-0 bg-emerald-500/20 flex items-center justify-center">
                        <span className="bg-emerald-500 text-white text-xs font-bold px-3 py-1 rounded-full">✓ CONQUISTADO</span>
                      </div>
                    )}
                    {/* Priority dot */}
                    <div className={`absolute top-2 left-2 w-2.5 h-2.5 rounded-full ${priorityCfg.dot} ring-2 ring-black/20`} />
                  </div>
                ) : (
                  <div className="relative h-24 w-full bg-gradient-to-br from-muted to-muted/50 flex items-center justify-center">
                    <label className="cursor-pointer flex flex-col items-center gap-1 text-muted-foreground/50 hover:text-muted-foreground transition-colors">
                      <ImagePlus className="w-6 h-6" />
                      <span className="text-[9px]">Adicionar foto</span>
                      <input type="file" accept="image/*" className="hidden" onChange={(e) => handleImageUpload(e, false, item.id)} />
                    </label>
                    {isComplete && (
                      <div className="absolute inset-0 bg-emerald-500/20 flex items-center justify-center">
                        <span className="bg-emerald-500 text-white text-xs font-bold px-3 py-1 rounded-full">✓ CONQUISTADO</span>
                      </div>
                    )}
                    <div className={`absolute top-2 left-2 w-2.5 h-2.5 rounded-full ${priorityCfg.dot} ring-2 ring-black/20`} />
                  </div>
                )}

                {/* Content */}
                <div className="p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold truncate">{item.name}</p>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground">{item.category}</span>
                        {item.targetDate && (
                          <span className="text-[10px] text-muted-foreground">📅 {dataSegura(item.targetDate, "dd/MM/yyyy")}</span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 flex-shrink-0">
                      {item.link && (
                        <a href={item.link} target="_blank" rel="noopener noreferrer" className="p-1 rounded hover:bg-muted transition-colors">
                          <ExternalLink className="w-3.5 h-3.5 text-muted-foreground" />
                        </a>
                      )}
                      <button onClick={() => comecarEdicao(item)} aria-label={`Editar ${item.name}`} className="p-1 rounded hover:bg-muted transition-colors">
                        <Pencil className="w-3.5 h-3.5 text-muted-foreground" />
                      </button>
                      <button onClick={() => deleteItem(item.id)} aria-label={`Apagar ${item.name}`} className="p-1 rounded hover:bg-destructive/10 transition-colors">
                        <Trash2 className="w-3.5 h-3.5 text-muted-foreground hover:text-destructive" />
                      </button>
                    </div>
                  </div>

                  {editandoId === item.id && (
                    <div className="p-2.5 rounded-lg bg-primary/[0.05] border border-primary/20 space-y-2">
                      <Input
                        autoFocus
                        value={rascunho.name}
                        onChange={(e) => setRascunho({ ...rascunho, name: e.target.value })}
                        placeholder="O que você quer"
                        className="h-9 text-xs"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <label className="text-[10px] text-muted-foreground">
                          Preço
                          <Input type="text" inputMode="decimal" value={rascunho.price}
                            onChange={(e) => setRascunho({ ...rascunho, price: e.target.value })}
                            className="h-9 text-xs mt-0.5" />
                        </label>
                        <label className="text-[10px] text-muted-foreground">
                          Já guardei
                          <Input type="text" inputMode="decimal" value={rascunho.savedAmount}
                            onChange={(e) => setRascunho({ ...rascunho, savedAmount: e.target.value })}
                            className="h-9 text-xs mt-0.5" />
                        </label>
                        <label className="text-[10px] text-muted-foreground">
                          Link (opcional)
                          <Input value={rascunho.link}
                            onChange={(e) => setRascunho({ ...rascunho, link: e.target.value })}
                            className="h-9 text-xs mt-0.5" />
                        </label>
                        <label className="text-[10px] text-muted-foreground">
                          Quero até
                          <Input type="date" value={rascunho.targetDate}
                            onChange={(e) => setRascunho({ ...rascunho, targetDate: e.target.value })}
                            className="h-9 text-xs mt-0.5" />
                        </label>
                      </div>
                      <div className="flex gap-2">
                        <button onClick={salvarEdicao} className="h-9 flex-1 rounded-md bg-primary text-primary-foreground text-xs font-semibold">Salvar</button>
                        <button onClick={() => setEditandoId(null)} className="h-9 px-4 rounded-md border border-border text-xs font-semibold text-muted-foreground">Cancelar</button>
                      </div>
                    </div>
                  )}

                  {/* Price + Progress */}
                  <div>
                    <div className="flex items-baseline justify-between mb-1">
                      <span className="text-base font-bold">R$ {item.price.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                      <span className="text-[10px] font-medium text-muted-foreground">{progress.toFixed(0)}%</span>
                    </div>
                    <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          isComplete ? "bg-emerald-500" : "bg-gradient-to-r from-pink-500 to-rose-400"
                        }`}
                        style={{ width: `${Math.min(progress, 100)}%` }}
                      />
                    </div>
                    <div className="flex justify-between mt-1 text-[10px]">
                      <span className="text-emerald-400">Guardado: R$ {item.savedAmount.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                      {remaining > 0 && <span className="text-orange-400">Falta: R$ {remaining.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>}
                    </div>
                  </div>

                  {/* Estimated time */}
                  {!isComplete && savingsForWishlist > 0 && remaining > 0 && (
                    <p className="text-[10px] text-muted-foreground flex items-center gap-1">
                      ⏱ Estimativa: <span className="font-medium text-foreground">
                        {Math.ceil(remaining / savingsForWishlist) === 1 
                          ? "1 mês" 
                          : `${Math.ceil(remaining / savingsForWishlist)} meses`}
                      </span>
                    </p>
                  )}

                  {/* Add amount */}
                  {!isComplete && (
                    <div className="flex gap-1.5">
                      <Input
                        type="text"
                        inputMode="decimal"
                        placeholder="+ Valor"
                        value={addAmounts[item.id] || ""}
                        onChange={(e) => setAddAmounts({ ...addAmounts, [item.id]: e.target.value })}
                        onKeyDown={(e) => e.key === "Enter" && addToSaved(item.id)}
                        className="h-7 text-[11px] flex-1"
                      />
                      <Button size="sm" onClick={() => addToSaved(item.id)} className="h-7 text-[10px] px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white border-0">
                        Guardar
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
