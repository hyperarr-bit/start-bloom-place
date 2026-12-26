import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { numeroBR, textoBR } from "@/lib/data-normalizers";
import { avisoDeMesPassado } from "@/lib/finance-receita-futura";
import { avisoDePrevisto, ehPrevisto } from "@/lib/finance-previsto";
import { localDayKey } from "@/lib/utils";
import { avisarApagado } from "@/lib/desfazer";
import { Plus, Trash2, Check, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { CHAVE_ORDEM_RECEITAS, ORDENS_DOS_GASTOS, OrdenarChips, ordenarGastos, useOrdemGuardada, type OrdemDosGastos } from "@/components/finance/ordenar";

/**
 * O que a receita precisa pra entrar (26/09, varredura): nome de verdade (só
 * espaços não é nome) e valor MAIOR que zero. Antes entravam "−R$ 500",
 * "R$ 0,00" e receita sem nome, e o total do mês ficava errado sem aviso.
 * Devolve a mensagem de erro, ou null quando está tudo certo.
 */
export const erroDaReceita = (descricao: string, valorDigitado: string): string | null => {
  const nome = descricao.trim();
  if (!nome && !valorDigitado.trim()) return "Escreva o nome e o valor da receita.";
  if (!nome) return "Dê um nome à receita.";
  const valor = numeroBR(valorDigitado);
  if (!Number.isFinite(valor)) return "Informe o valor da receita.";
  if (valor <= 0) return "O valor precisa ser maior que zero.";
  return null;
};

interface Income {
  id: string;
  description: string;
  value: number;
  date: string;
}

interface IncomeTableProps {
  incomes: Income[];
  setIncomes: (incomes: Income[]) => void;
  prefillExample?: boolean;
  /** Só a tela do mês corrente passa (01/11, chamado): receita com data de um
   *  mês que ainda não chegou vai pra planilha DAQUELE mês em vez de somar
   *  agora. Devolve o nome do mês onde guardou, ou null se a data não é futura. */
  guardarEmOutroMes?: (receita: Income) => string | null;
}

export const IncomeTable = ({ incomes, setIncomes, prefillExample = false, guardarEmOutroMes }: IncomeTableProps) => {
  const [newIncome, setNewIncome] = useState(
    prefillExample && incomes.length === 0
      ? { description: "Salário", value: "3000", date: "" }
      : { description: "", value: "", date: "" }
  );

  /* (07/11, bug "receita-exemplo") Ao reabrir, o 1º desenho chega com a lista ainda vazia (o cache não veio) e o
     useState acima guarda o exemplo; quando o Salário salvo chega, o "Salário / 3000" ficava no campo e um toque no +
     duplicava a renda. Lista com receita + formulário ainda igual ao exemplo = ela não mexeu: o formulário esvazia.
     O que ela digitou (qualquer campo diferente do exemplo) fica. */
  useEffect(() => {
    if (incomes.length > 0 && newIncome.description === "Salário" && newIncome.value === "3000" && !newIncome.date) {
      setNewIncome({ description: "", value: "", date: "" });
    }
  }, [incomes.length]); // eslint-disable-line react-hooks/exhaustive-deps -- só quando a lista muda de tamanho

  const exampleActive =
    prefillExample &&
    incomes.length === 0 &&
    newIncome.description === "Salário" &&
    newIncome.value === "3000";


  const addIncome = () => {
    const erro = erroDaReceita(newIncome.description, newIncome.value);
    if (erro) { toast.error(erro); return; }
    const nova = {
      id: Date.now().toString(),
      description: newIncome.description.trim(),
      value: numeroBR(newIncome.value),
      date: newIncome.date || localDayKey(),
    };
    const guardadaEm = guardarEmOutroMes?.(nova) ?? null;
    if (guardadaEm) toast.success(`Receita guardada em ${guardadaEm}: entra no painel no dia 1º`);
    else {
      setIncomes([...incomes, nova]);
      // (revisão 16/11) data de mês passado na tela do mês atual: fica aqui — 1 linha dizendo isso e o caminho
      const avisoPassado = guardarEmOutroMes ? avisoDeMesPassado(nova.date) : null;
      if (avisoPassado) toast(avisoPassado);
      // (v1029) data mais pra frente neste mês: entra no saldo no dia
      else { const prev = avisoDePrevisto(nova); if (prev) toast(prev); }
    }
    setNewIncome({ description: "", value: "", date: "" });
  };

  /* Apagar com "Desfazer" (26/09, varredura): um toque na lixeira levava a
     receita embora sem volta. O desfazer usa a lista MAIS RECENTE (o toast
     vive 6 s e a pessoa pode ter mexido em outra linha nesse meio-tempo) e
     devolve a receita inteira, mesmo id. */
  const ultimo = useRef({ lista: incomes, gravar: setIncomes });
  useEffect(() => { ultimo.current = { lista: incomes, gravar: setIncomes }; });

  const deleteIncome = (id: string) => {
    const pos = incomes.findIndex((i) => i.id === id);
    if (pos < 0) return;
    const apagada = incomes[pos];
    setIncomes(incomes.filter((i) => i.id !== id));
    avisarApagado(`Receita apagada: ${apagada.description}`, () => {
      const { lista, gravar } = ultimo.current;
      if (lista.some((i) => i.id === id)) return;
      gravar([...lista.slice(0, pos), apagada, ...lista.slice(pos)]);
    });
  };

  /** Edição na própria linha — o mesmo motivo descrito em ExpenseTable. */
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState({ description: "", value: "", date: "" });
  const [ordem, setOrdem] = useOrdemGuardada<OrdemDosGastos>(CHAVE_ORDEM_RECEITAS, "lancamento");

  const comecarEdicao = (i: Income) => {
    setEditandoId(i.id);
    setRascunho({ description: i.description, value: textoBR(i.value), date: i.date });
  };

  const salvarEdicao = () => {
    const valor = numeroBR(rascunho.value);
    // mesma régua do "adicionar": a edição também deixava gravar negativo
    const erro = erroDaReceita(rascunho.description, rascunho.value);
    if (erro) { toast.error(erro); return; }
    const original = incomes.find((i) => i.id === editandoId);
    const editada = original && {
      ...original,
      description: rascunho.description.trim(),
      value: valor,
      date: rascunho.date || original.date,
    };
    // data trocada pra um mês futuro = a receita muda de planilha (mesma regra do adicionar)
    const guardadaEm = editada && editada.date !== original.date ? guardarEmOutroMes?.(editada) ?? null : null;
    if (guardadaEm) {
      setIncomes(incomes.filter((i) => i.id !== editandoId));
      toast.success(`Receita guardada em ${guardadaEm}: entra no painel no dia 1º`);
    } else {
      setIncomes(incomes.map((i) => i.id !== editandoId || !editada ? i : editada));
    }
    setEditandoId(null);
  };

  const total = incomes.reduce((sum, i) => sum + i.value, 0);
  /* (v1029, lib/finance-previsto) receita com data depois de hoje neste mês: listada com o selo "Previsto" e fora
     do saldo até o dia. O TOTAL da tabela segue sendo tudo que ela anotou; a linha de baixo diz quanto ainda vem. */
  const totalPrevisto = incomes.reduce((s, i) => s + (ehPrevisto(i) ? i.value : 0), 0);
  const brlPrev = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div className="bg-card rounded-lg overflow-hidden border border-border animate-fade-in">
      <div className="bg-income py-2 px-4">
        <span className="font-bold text-sm text-income-foreground tracking-wide">RECEITAS</span>
      </div>

      {/* Form sempre visível */}
      <div className="p-3 border-b border-border bg-muted/20 space-y-2">
        {/* O tutorial destaca a LINHA INTEIRA, não o "+" (27/07). A tarefa é
            escrever a receita, o valor e só então salvar — marcar só o botão
            mandava a pessoa apertar antes de ter o que salvar. */}
        <div className="flex items-center gap-2" data-spotlight="add-income">
          <Input
            placeholder="+ Nova receita"
            value={newIncome.description}
            onChange={(e) => setNewIncome({ ...newIncome, description: e.target.value })}
            className="h-9 text-xs flex-1"
          />
          <Input
            type="text"
            inputMode="decimal"
            placeholder="Valor"
            value={newIncome.value}
            onChange={(e) => setNewIncome({ ...newIncome, value: e.target.value })}
            className="h-9 text-xs w-20 text-right"
          />
          <button
            onClick={addIncome}
            aria-label="Adicionar receita"
            className="h-9 w-9 flex-shrink-0 rounded-md bg-primary text-primary-foreground flex items-center justify-center hover:opacity-90 transition-opacity"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
        <label className="h-9 px-2 text-xs flex items-center gap-1 rounded-md border border-input bg-background w-full">
          <span className="text-muted-foreground flex-shrink-0">Data:</span>
          <input
            type="date"
            value={newIncome.date}
            onChange={(e) => setNewIncome({ ...newIncome, date: e.target.value })}
            className="flex-1 min-w-0 w-full bg-transparent outline-none text-xs"
          />
        </label>
        {exampleActive && (
          <p className="text-[10px] text-muted-foreground">
            Exemplo pré-preenchido — você pode editar antes de salvar.
          </p>
        )}
      </div>

      {/* ORDENAR (16/11, App Store 3★: "não organiza os rendimentos por ordem de data, só por ordem de lançamento"):
          as mesmas pílulas dos gastos, só de exibição — a lista gravada não muda de ordem. */}
      {incomes.length > 1 && <OrdenarChips<OrdemDosGastos> valor={ordem} opcoes={ORDENS_DOS_GASTOS} onChange={(v) => setOrdem(v)} testid="ordenar-receitas" />}
      {/* Lista */}
      <div>
        {incomes.length === 0 ? (
          <div className="px-3 py-6 text-center">
            <p className="text-xs text-muted-foreground">Nenhuma receita cadastrada</p>
            <p className="text-[10px] text-muted-foreground mt-1">Adicione seu salário, freelances, rendas extras...</p>
          </div>
        ) : (
          ordenarGastos(incomes, ordem).map((income) => editandoId === income.id ? (
            <div key={income.id} className="px-3 py-3 border-b border-border/50 bg-primary/[0.04] space-y-2">
              <div className="flex items-center gap-2">
                <Input
                  autoFocus
                  value={rascunho.description}
                  onChange={(e) => setRascunho({ ...rascunho, description: e.target.value })}
                  className="h-9 text-xs flex-1"
                  placeholder="Descrição"
                />
                <Input
                  type="text"
                  inputMode="decimal"
                  value={rascunho.value}
                  onChange={(e) => setRascunho({ ...rascunho, value: e.target.value })}
                  className="h-9 text-xs w-20 text-right"
                  placeholder="Valor"
                />
              </div>
              <label className="h-8 px-2 text-xs flex items-center gap-1 rounded-md border border-input bg-background w-full">
                <span className="text-muted-foreground flex-shrink-0">Data:</span>
                <input
                  type="date"
                  value={rascunho.date}
                  onChange={(e) => setRascunho({ ...rascunho, date: e.target.value })}
                  className="flex-1 min-w-0 w-full bg-transparent outline-none text-xs"
                />
              </label>
              <div className="flex items-center gap-2 pt-0.5">
                <button onClick={salvarEdicao} className="h-9 flex-1 rounded-md bg-primary text-primary-foreground text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform">
                  <Check className="w-3.5 h-3.5" /> Salvar
                </button>
                <button onClick={() => setEditandoId(null)} className="h-9 px-4 rounded-md border border-border text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                  <X className="w-3.5 h-3.5" /> Cancelar
                </button>
              </div>
            </div>
          ) : (
            <div key={income.id} className="px-3 py-2 border-b border-border/50 hover:bg-muted/20 transition-colors">
              <div className="flex items-center gap-2">
                <button onClick={() => comecarEdicao(income)} className="flex items-center gap-2 flex-1 min-w-0 text-left" aria-label={`Editar ${income.description}`}>
                  <div className="flex-1 min-w-0">
                    <span className="text-sm truncate block">{income.description}</span>
                    <span className="text-[10px] text-muted-foreground flex items-center gap-1.5">
                      {new Date(income.date + "T00:00:00").toLocaleDateString("pt-BR", { month: "short", day: "numeric", year: "numeric" })}
                      {ehPrevisto(income) && (
                        <span data-testid="selo-previsto" className="px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground font-semibold" title="Data mais pra frente: entra no saldo no dia">
                          Previsto
                        </span>
                      )}
                    </span>
                  </div>
                  <span className="text-sm tabular-nums font-medium whitespace-nowrap">
                    R$ {income.value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </button>
                <button onClick={() => deleteIncome(income.id)} aria-label={`Apagar ${income.description}`} className="text-muted-foreground hover:text-destructive transition-colors flex-shrink-0">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Total */}
      <div className="px-3 py-2 border-t border-border flex items-center justify-between">
        <span className="text-xs text-muted-foreground">TOTAL</span>
        <span className="text-sm font-bold tabular-nums">R$ {total.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
      </div>
      {totalPrevisto > 0 && (
        <div className="px-3 pb-2 -mt-1 flex items-center justify-between text-[10px] text-muted-foreground" data-testid="total-previsto">
          <span>desses, previstos (entram no dia)</span>
          <span className="tabular-nums">R$ {brlPrev(totalPrevisto)}</span>
        </div>
      )}
    </div>
  );
};
