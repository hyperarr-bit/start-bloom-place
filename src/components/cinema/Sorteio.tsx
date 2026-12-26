import { useEffect, useMemo, useState } from "react";
import { Shuffle } from "lucide-react";
import { trackEvent } from "@/lib/analytics";
import { STREAMINGS, TEMPOS, candidatosDoSorteio, horasEmTexto, sortear, type ItemCinema, type TempoDisponivel } from "@/lib/cinema/dados";
import { Poster } from "./Poster";

/* "O QUE ASSISTIR HOJE?" — o post-it do planner. A pessoa diz quanto tempo tem (e, se quiser, em qual streaming) e
 * o CORE sorteia da lista dela; ★ "quero muito" pesa o dobro. "Outro" nunca repete o mesmo quando há opção. */
export const Sorteio = ({ itens, onAbrir }: { itens: ItemCinema[]; onAbrir: (id: string) => void }) => {
  const [tempo, setTempo] = useState<TempoDisponivel>("tanto-faz");
  const [streaming, setStreaming] = useState<string | null>(null);
  const [sorteadoId, setSorteadoId] = useState<string | null>(null);
  const [vazio, setVazio] = useState(false);

  // Streamings que aparecem na lista (não faz sentido oferecer "Max" se nada da lista está no Max).
  const streamingsDaLista = useMemo(() => {
    const usados = new Set(itens.filter((i) => i.status !== "visto").map((i) => i.ondeAssistir).filter(Boolean));
    return STREAMINGS.filter((s) => usados.has(s.id));
  }, [itens]);
  // streaming que sumiu da lista (tirou o último título dele) não pode ficar preso como filtro invisível
  useEffect(() => { if (streaming && !streamingsDaLista.some((s) => s.id === streaming)) setStreaming(null); }, [streaming, streamingsDaLista]);
  const quantos = candidatosDoSorteio(itens, { tempo, streaming }).length;
  // o sorteado é lido da lista atual: se foi removido ou já foi visto, o cartão some
  const sorteado = sorteadoId ? itens.find((i) => i.id === sorteadoId && i.status !== "visto") ?? null : null;

  const rodar = () => {
    const r = sortear(itens, { tempo, streaming }, sorteado?.id);
    setSorteadoId(r?.id ?? null);
    setVazio(!r);
    trackEvent("cinema_sorteio", { tempo, streaming: streaming ?? "todos", achou: !!r, candidatos: quantos });
  };
  const mudarFiltro = (f: () => void) => { f(); setSorteadoId(null); setVazio(false); };

  return (
    <div className="cn-postit mt-5" data-card="cinema-o-que-assistir">
      <p className="text-base font-black">🍿 O que assistir hoje?</p>
      <p className="text-[12.5px] mt-0.5">Eu sorteio da sua lista. Quanto tempo você tem?</p>
      <div className="flex flex-wrap gap-1.5 mt-3" role="group" aria-label="Tempo disponível">
        {TEMPOS.map((t) => (
          <button key={t.id} type="button" className="cn-chip px-3 !min-h-[34px] !px-2.5" aria-pressed={tempo === t.id} onClick={() => mudarFiltro(() => setTempo(t.id))}>{t.rotulo}</button>
        ))}
      </div>
      {streamingsDaLista.length > 1 && (
        <div className="flex flex-wrap gap-1.5 mt-2" role="group" aria-label="Streaming">
          <button type="button" className="cn-chip px-3 !min-h-[34px] !px-2.5" aria-pressed={!streaming} onClick={() => mudarFiltro(() => setStreaming(null))}>todos</button>
          {streamingsDaLista.map((s) => (
            <button key={s.id} type="button" className="cn-chip px-3 !min-h-[34px] !px-2.5" aria-pressed={streaming === s.id} onClick={() => mudarFiltro(() => setStreaming(streaming === s.id ? null : s.id))}>{s.nome}</button>
          ))}
        </div>
      )}

      {sorteado && (
        <div className="flex gap-3 mt-3 items-center rounded-md p-2" style={{ background: "rgba(255,255,255,.35)" }} data-testid="cinema-sorteado">
          <Poster titulo={sorteado.titulo} ano={sorteado.ano} poster={sorteado.poster} selo={sorteado.ondeAssistir} letra={10} className="w-16 shrink-0" ansioso />
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-black tracking-widest">HOJE É DIA DE</p>
            <p className="font-black text-lg leading-tight">{sorteado.titulo}</p>
            <p className="text-[11.5px]">
              {[sorteado.ano, sorteado.duracaoMin ? (sorteado.tipo === "serie" ? `${sorteado.duracaoMin} min/ep` : horasEmTexto(sorteado.duracaoMin)) : null,
                sorteado.tipo === "serie" && sorteado.status === "vendo" ? `T${sorteado.temporada ?? 1} · E${(sorteado.episodio ?? 0) + 1}` : null].filter(Boolean).join(" · ")}
            </p>
            <button type="button" className="text-xs font-black underline underline-offset-2 mt-1 min-h-[32px]" onClick={() => onAbrir(sorteado.id)}>Ver detalhes</button>
          </div>
        </div>
      )}
      {vazio && (
        <p className="text-[12.5px] mt-3 font-bold">Nada na sua lista com esse tempo{streaming ? " nesse streaming" : ""}. Tenta “tanto faz”?</p>
      )}
      <button type="button" className="cn-btn px-4 w-full mt-3 !border-current !bg-transparent" style={{ color: "inherit" }} onClick={rodar} disabled={quantos === 0 && !vazio}>
        <Shuffle className="w-4 h-4" /> {sorteado ? "Sortear outro" : quantos ? `Sortear (${quantos} ${quantos === 1 ? "opção" : "opções"})` : "Nada pra sortear ainda"}
      </button>
    </div>
  );
};
