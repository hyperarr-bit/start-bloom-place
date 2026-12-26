import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Loader2, PenLine, Search, X } from "lucide-react";
import { BuscaIndisponivel, buscarTitulos, type ResultadoBusca } from "@/lib/cinema/busca";
import { Poster } from "./Poster";

/* A BUSCA: a pessoa digita, para de digitar por 600 ms (ou aperta Enter) e aparecem até 8 títulos com pôster. Só a
 * partir de 3 letras (Wikimedia limita pedidos por IP). Sempre há a saída "Cadastrar à mão" — com ou sem resultado,
 * e principalmente quando a fonte não responde. */

export interface BuscaCinemaHandle { focar: () => void; buscar: (termo: string) => void }

interface Props {
  onEscolher: (r: ResultadoBusca) => void;
  onManual: (titulo: string) => void;
  /** Ids da fonte que já estão na lista (o resultado ganha "na sua lista"). */
  jaNaLista: Set<string>;
}

type Estado =
  | { fase: "parado" }
  | { fase: "buscando" }
  | { fase: "pronto"; resultados: ResultadoBusca[] }
  | { fase: "falhou"; motivo: "limite" | "rede" };

export const BuscaCinema = forwardRef<BuscaCinemaHandle, Props>(({ onEscolher, onManual, jaNaLista }, ref) => {
  const [termo, setTermo] = useState("");
  const [estado, setEstado] = useState<Estado>({ fase: "parado" });
  const inputRef = useRef<HTMLInputElement>(null);
  const pedido = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const rodar = (t: string) => {
    if (timer.current) clearTimeout(timer.current);
    pedido.current?.abort();
    const limpo = t.trim();
    if (limpo.length < 3) { setEstado({ fase: "parado" }); return; }
    const ctl = new AbortController();
    pedido.current = ctl;
    setEstado({ fase: "buscando" });
    buscarTitulos(limpo)
      .then((resultados) => { if (!ctl.signal.aborted) setEstado({ fase: "pronto", resultados }); })
      .catch((e) => {
        if (ctl.signal.aborted) return;
        setEstado({ fase: "falhou", motivo: e instanceof BuscaIndisponivel ? e.motivo : "rede" });
      });
  };

  useImperativeHandle(ref, () => ({
    focar: () => inputRef.current?.focus(),
    buscar: (t: string) => { setTermo(t); rodar(t); },
  }));

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); pedido.current?.abort(); }, []);

  const mudar = (t: string) => {
    setTermo(t);
    if (timer.current) clearTimeout(timer.current);
    if (t.trim().length < 3) { pedido.current?.abort(); setEstado({ fase: "parado" }); return; }
    timer.current = setTimeout(() => rodar(t), 600);
  };

  const pararTimer = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  const limpar = () => { pararTimer(); setTermo(""); pedido.current?.abort(); setEstado({ fase: "parado" }); inputRef.current?.focus(); };
  const escolher = (r: ResultadoBusca) => { pararTimer(); pedido.current?.abort(); onEscolher(r); setTermo(""); setEstado({ fase: "parado" }); inputRef.current?.blur(); };
  const manual = () => { pararTimer(); pedido.current?.abort(); onManual(termo.trim()); setTermo(""); setEstado({ fase: "parado" }); inputRef.current?.blur(); };

  return (
    <div data-card="cinema-busca">
      <form className="cn-busca" role="search" onSubmit={(e) => { e.preventDefault(); rodar(termo); }}>
        <Search className="w-4 h-4 shrink-0 cn-suave" aria-hidden="true" />
        <input
          ref={inputRef}
          value={termo}
          onChange={(e) => mudar(e.target.value)}
          placeholder="Qual filme ou série?"
          aria-label="Buscar filme ou série"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={80}
        />
        {estado.fase === "buscando" && <Loader2 className="w-4 h-4 animate-spin cn-suave" aria-label="Buscando" />}
        {termo && (
          <button type="button" onClick={limpar} className="h-10 w-10 grid place-items-center" aria-label="Limpar busca">
            <X className="w-4 h-4" />
          </button>
        )}
      </form>

      {termo.trim().length > 0 && termo.trim().length < 3 && (
        <p className="mt-2 text-xs cn-suave px-1">Digite mais um pouquinho…</p>
      )}

      {(estado.fase === "pronto" || estado.fase === "falhou") && (
        <div className="cn-resultados" aria-live="polite">
          {estado.fase === "falhou" && (
            <p className="px-3 py-3 text-sm">
              {estado.motivo === "limite" ? "A busca de pôsteres pediu um tempinho." : "Não consegui buscar agora (sem internet?)."}{" "}
              <span className="cn-suave">Dá pra cadastrar à mão e o pôster fica com o título.</span>
            </p>
          )}
          {estado.fase === "pronto" && estado.resultados.length === 0 && (
            <p className="px-3 py-3 text-sm cn-suave">Não achei “{termo.trim()}”. Confere o nome, ou cadastre à mão.</p>
          )}
          {estado.fase === "pronto" && estado.resultados.map((r) => (
            <button key={r.fonte} type="button" className="cn-resultado" onClick={() => escolher(r)}>
              <Poster titulo={r.titulo} ano={r.ano} poster={r.poster} letra={8} className="w-10 shrink-0 !shadow-none" ansioso />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold leading-tight truncate">{r.titulo}</span>
                <span className="block text-[11px] cn-suave truncate">
                  {r.tipo === "serie" ? "Série" : "Filme"}{r.ano ? ` · ${r.ano}` : ""}{r.tituloOriginal ? ` · ${r.tituloOriginal}` : ""}
                </span>
                {r.descricao && <span className="block text-[11px] cn-suave truncate">{r.descricao}</span>}
              </span>
              {jaNaLista.has(r.fonte) ? <span className="text-[10px] font-black cn-suave shrink-0">NA LISTA</span> : <span className="text-lg font-black shrink-0" aria-hidden="true">＋</span>}
            </button>
          ))}
          <button type="button" className="cn-resultado !min-h-[48px]" onClick={manual}>
            <PenLine className="w-4 h-4 mx-3 shrink-0" aria-hidden="true" />
            <span className="text-sm font-bold">Cadastrar “{termo.trim()}” à mão</span>
          </button>
        </div>
      )}
    </div>
  );
});
BuscaCinema.displayName = "BuscaCinema";
