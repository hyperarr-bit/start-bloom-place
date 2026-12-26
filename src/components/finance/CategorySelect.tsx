import { useState } from "react";
import { Tag } from "lucide-react";
import { toast } from "sonner";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { categoriaPadraoComNome, useFinanceCategories } from "@/lib/finance-categories";
import { ListaDeCategoriasPersonalizadas } from "@/components/finance/GerenciarCategorias";

const CREATE = "__create__";
const MANAGE = "__manage__";

/**
 * Seletor de categoria com "➕ Criar categoria…" (pedido de cliente 19/07).
 * Escolher o item de criar abre um diálogo no padrão da casa (NameEditDialog)
 * com pré-visualização do badge na cor que a categoria vai ganhar; criada,
 * já sai selecionada. Lista sincroniza ao vivo em todas as telas (a lib lê
 * direto do store). `kind` decide variável x fixo.
 */
export const CategorySelect = ({
  value, onValueChange, kind, placeholder = "Categoria", className = "h-8 text-xs w-full",
}: {
  value: string;
  onValueChange: (v: string) => void;
  kind: "variable" | "fixed";
  placeholder?: string;
  className?: string;
}) => {
  const { variableCats, fixedCats, addCustom, nextPalette, byValue, custom } = useFinanceCategories();
  const daLista = kind === "fixed" ? fixedCats : variableCats;
  /* (16/11) categoria escolhida que é da OUTRA lista (ex.: "Financiamento", padrão do fixo, num gasto
     variável) entra no fim do seletor — senão o campo aparecia vazio com a categoria gravada. */
  const daOutra = value && !daLista.some((c) => c.value === value) ? byValue.get(value) : undefined;
  const cats = daOutra ? [...daLista, daOutra] : daLista;
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  /* v1029 — "GERENCIAR CATEGORIAS" no fim do seletor: clientes só achavam o "criar"; renomear/excluir morava só
     na aba LIMITES. Abre a MESMA lista de lá (components/finance/GerenciarCategorias). */
  const [managing, setManaging] = useState(false);

  const handleChange = (v: string) => {
    if (v === CREATE) { setName(""); setCreating(true); return; }
    if (v === MANAGE) { setManaging(true); return; }
    onValueChange(v);
  };

  const confirmCreate = () => {
    // (16/11) nome de uma categoria padrão (do fixo ou do variável): usa ela, não dá "Já existe"
    const padrao = categoriaPadraoComNome(name);
    if (padrao) {
      onValueChange(padrao.value);
      setCreating(false);
      toast.success(`Categoria "${padrao.label}" escolhida ✅`);
      return;
    }
    const { value: novo, error } = addCustom(name);
    if (error || !novo) { toast.error(error ?? "Não consegui criar a categoria."); return; }
    onValueChange(novo);
    setCreating(false);
    toast.success(`Categoria "${name.trim()}" criada ✅`);
  };

  const nomePreview = name.trim() || "Sua categoria";

  return (
    <>
      <Select value={value} onValueChange={handleChange}>
        <SelectTrigger className={className}><SelectValue placeholder={placeholder} /></SelectTrigger>
        <SelectContent>
          {cats.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
          <SelectSeparator />
          <SelectItem value={CREATE} className="text-primary font-semibold">+ Criar categoria…</SelectItem>
          <SelectItem value={MANAGE} className="text-muted-foreground" data-testid="gerenciar-categorias">Gerenciar categorias</SelectItem>
        </SelectContent>
      </Select>

      <Dialog open={managing} onOpenChange={setManaging}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Tag className="w-4 h-4" />
              Suas categorias
            </DialogTitle>
          </DialogHeader>
          <div className="pt-2">
            {custom.length > 0 ? (
              <ListaDeCategoriasPersonalizadas />
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-muted-foreground">
                  Você ainda não criou nenhuma categoria. As que você criar aparecem aqui pra renomear ou excluir.
                </p>
                <Button className="w-full" onClick={() => { setManaging(false); setName(""); setCreating(true); }}>
                  Criar categoria
                </Button>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Tag className="w-4 h-4" />
              Nova categoria
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Jogos, Igreja, Investimento…"
              maxLength={24}
              autoFocus
              onKeyDown={(e) => e.key === "Enter" && confirmCreate()}
            />
            <div className="flex items-center gap-2 rounded-lg bg-muted/40 px-3 py-2.5">
              <span className="text-[11px] text-muted-foreground">Vai aparecer assim:</span>
              <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${nextPalette.color}`}>
                {nomePreview}
              </span>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => setCreating(false)}>
                Cancelar
              </Button>
              <Button className="flex-1" onClick={confirmCreate} disabled={name.trim().length < 2}>
                Criar categoria
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};
