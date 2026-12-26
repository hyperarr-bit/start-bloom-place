import { useState } from "react";
import { Pencil, Check, X, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { useFinanceCategories } from "@/lib/finance-categories";

/**
 * GERENCIAR CATEGORIAS (v1029): renomear/excluir as categorias que a pessoa criou. Era só o bloco "Suas categorias"
 * da aba LIMITES (CategoryBudgets) — clientes só achavam o "+ Criar categoria…" do seletor. A lista mora aqui e
 * aparece nos dois lugares: no fim da aba LIMITES (como sempre) e no item "Gerenciar categorias" do seletor
 * (CategorySelect). A lógica é a de sempre: renameCustom/removeCustom de lib/finance-categories.
 */
export const ListaDeCategoriasPersonalizadas = () => {
  const { custom, renameCustom, removeCustom } = useFinanceCategories();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  const salvarNome = (valor: string) => {
    const r = renameCustom(valor, renameValue);
    if (r.error) { toast.error(r.error); return; }
    setRenaming(null);
  };

  return (
    <div className="space-y-1.5" data-testid="lista-categorias-personalizadas">
      {custom.map(cat => {
        const isRenaming = renaming === cat.value;
        return (
          <div key={cat.value} className="flex items-center justify-between gap-2">
            {isRenaming ? (
              <>
                <Input
                  value={renameValue}
                  onChange={e => setRenameValue(e.target.value)}
                  onKeyDown={e => { if (e.key === "Enter") salvarNome(cat.value); }}
                  maxLength={24}
                  autoFocus
                  className="h-7 text-xs flex-1"
                />
                <button
                  type="button"
                  onPointerDown={e => { e.preventDefault(); salvarNome(cat.value); }}
                  className="h-8 w-8 inline-flex items-center justify-center rounded-md text-green-500 hover:bg-green-500/10"
                  aria-label="Salvar nome"
                ><Check className="w-4 h-4" /></button>
                <button
                  type="button"
                  onPointerDown={e => { e.preventDefault(); setRenaming(null); }}
                  className="h-8 w-8 inline-flex items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
                  aria-label="Cancelar"
                ><X className="w-4 h-4" /></button>
              </>
            ) : (
              <>
                <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${cat.color}`}>{cat.label}</span>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => { setRenaming(cat.value); setRenameValue(cat.label); }}
                    className="h-8 w-8 inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
                    aria-label={`Renomear ${cat.label}`}
                  ><Pencil className="w-3.5 h-3.5" /></button>
                  <button
                    onClick={() => { removeCustom(cat.value); toast.success("Categoria removida"); }}
                    className="h-8 w-8 inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-destructive"
                    aria-label={`Excluir ${cat.label}`}
                  ><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              </>
            )}
          </div>
        );
      })}
      <p className="text-[10px] text-muted-foreground pt-1">
        Excluir tira a categoria da lista, mas os gastos já lançados nela continuam intactos.
      </p>
    </div>
  );
};
