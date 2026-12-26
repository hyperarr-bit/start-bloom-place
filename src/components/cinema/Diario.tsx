import { DIAS_CURTOS, NOMES_DOS_MESES, ONDE_VI, diarioPorMes, type ItemCinema } from "@/lib/cinema/dados";
import { parseLocalDay } from "@/lib/utils";
import { Poster } from "./Poster";
import { EstrelasTexto } from "./Estrelas";

/* O DIÁRIO (Letterboxd) em INGRESSOS: cada vez que a pessoa assistiu vira um ingresso com canhoto picotado (dia da
 * semana, dia, mês) — agrupados por mês com o nome em serifada itálica, como página de agenda. */
export const Diario = ({ itens, onAbrir }: { itens: ItemCinema[]; onAbrir: (id: string) => void }) => {
  const meses = diarioPorMes(itens);
  if (!meses.length) {
    return (
      <div className="cn-vazio mt-4">
        <p className="cn-serif text-2xl">nenhum ingresso ainda</p>
        <p className="text-sm cn-suave mt-1">Viu um filme? Busque ele lá em cima e toque em <b>Já assisti</b>: ele vira um ingresso aqui, com a sua nota.</p>
      </div>
    );
  }
  const anoAtual = new Date().getFullYear();
  return (
    <div data-card="cinema-diario">
      {meses.map(({ mes, entradas }) => {
        const [a, m] = mes.split("-").map(Number);
        const filmes = entradas.length;
        return (
          <section key={mes}>
            <h3 className="cn-mes cn-serif">
              {NOMES_DOS_MESES[m - 1]}{a !== anoAtual ? ` ${a}` : ""} <small>{filmes} {filmes === 1 ? "SESSÃO" : "SESSÕES"}</small>
            </h3>
            <ul className="space-y-2.5">
              {entradas.map(({ item, sessao }) => {
                const dia = parseLocalDay(sessao.data);
                const onde = ONDE_VI.find((o) => o.id === sessao.onde)?.rotulo.toLowerCase();
                return (
                  <li key={sessao.id}>
                    <button type="button" className="cn-ingresso" onClick={() => onAbrir(item.id)}>
                      <span className="sr-only">{dia.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })}:</span>
                      <span className="cn-canhoto" aria-hidden="true">
                        <span>{DIAS_CURTOS[dia.getDay()]}</span>
                        <b>{String(dia.getDate()).padStart(2, "0")}</b>
                        <i>{NOMES_DOS_MESES[m - 1].slice(0, 3).toUpperCase()}</i>
                      </span>
                      <span className="flex-1 flex gap-2.5 py-2.5 pl-3.5 pr-2.5 min-w-0">
                        <Poster titulo={item.titulo} ano={item.ano} poster={item.poster} letra={8} className="w-11 shrink-0 self-start !shadow-none" />
                        <span className="min-w-0 flex-1">
                          <b className="block text-[13.5px] leading-tight truncate">{item.titulo}</b>
                          <span className="block text-[13px] mt-0.5">
                            <EstrelasTexto nota={sessao.nota} /> {sessao.amei && <span className="cn-amei" aria-label="amei">♥</span>}{" "}
                            {sessao.reassistido && <span className="text-[11px] cn-suave">↻ reassisti</span>}
                            {item.tipo === "serie" && <span className="text-[11px] cn-suave"> série</span>}
                          </span>
                          {(onde || sessao.comQuem) && <span className="block text-[11px] cn-suave mt-0.5 truncate">{[onde, sessao.comQuem].filter(Boolean).join(" · ")}</span>}
                          {sessao.comentario && <span className="block cn-serif text-[15px] leading-tight mt-1 line-clamp-2">“{sessao.comentario}”</span>}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
};
