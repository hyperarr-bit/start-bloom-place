import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, Share2 } from "lucide-react";
import { toast } from "sonner";
import { trackEvent } from "@/lib/analytics";
import { compartilharImagem } from "@/lib/compartilhar";
import { MESES_CURTOS, horasEmTexto, numerosDoAno, ritmoDaMeta, type ItemCinema } from "@/lib/cinema/dados";
import { CartaoDoAno, topDoCartao } from "./CartaoDoAno";

/* NÚMEROS DO ANO: meta, horas, nota média, ❤, mês a mês (grade de planner), gêneros que mais viu, séries
 * terminadas — e o cartão "meu ano no cinema" pra postar. Horas e meta contam só FILMES (série não tem duração
 * confiável); quando um filme não tem duração, o texto diz "pelo menos". */

const paraDataUrl = async (url: string): Promise<string | undefined> => {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 4000);
    const r = await fetch(url, { mode: "cors", signal: ctl.signal });
    clearTimeout(t);
    if (!r.ok) return undefined;
    const b = await r.blob();
    return await new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.onerror = () => ok(undefined); f.readAsDataURL(b); });
  } catch { return undefined; }
};

export const Numeros = ({ itens, meta, top4, onEditarMeta }: { itens: ItemCinema[]; meta: number; top4: string[]; onEditarMeta: () => void }) => {
  const anoAtual = new Date().getFullYear();
  const anos = useMemo(() => {
    const s = new Set<number>([anoAtual]);
    for (const i of itens) for (const x of i.sessoes) s.add(Number(x.data.slice(0, 4)));
    return [...s].sort((a, b) => a - b);
  }, [itens, anoAtual]);
  const [ano, setAno] = useState(anoAtual);
  const n = useMemo(() => numerosDoAno(itens, ano), [itens, ano]);
  const [gerando, setGerando] = useState(false);
  const idx = anos.indexOf(ano);
  const maiorMes = Math.max(1, ...n.porMes);
  const maiorGenero = Math.max(1, ...n.generos.map((g) => g.n));
  const ritmo = ano === anoAtual ? ritmoDaMeta(n.filmes, meta) : null;
  const pct = meta > 0 ? Math.min(100, Math.round((n.filmes / meta) * 100)) : 0;

  const compartilhar = async () => {
    setGerando(true);
    trackEvent("cinema_compartilhar", { ano, filmes: n.filmes });
    try {
      const { gerarPng } = await import("@/components/conquistas/gerar-imagem");
      const top = await Promise.all(topDoCartao(itens, top4, ano).map(async (i) => ({ titulo: i.titulo, poster: i.poster ? await paraDataUrl(i.poster) : undefined })));
      const blob = await gerarPng(<CartaoDoAno numeros={n} top={top} />, { largura: 1080, altura: 1920 });
      if (!blob) { toast.error("Não consegui montar a imagem agora. Tenta de novo em instantes?"); return; }
      const r = await compartilharImagem(blob, `core-cinema-${ano}.png`, `Meu ano no cinema ${ano}`, "cinema-ano");
      if (r === "downloaded") toast.success("Imagem salva! Agora é só postar 🎬");
      else if (r === "failed") toast.error("Não consegui abrir o compartilhar. Tenta de novo?");
    } catch {
      toast.error("Não consegui montar a imagem agora. Tenta de novo em instantes?");
    } finally {
      setGerando(false);
    }
  };

  return (
    <div data-card="cinema-numeros">
      <div className="flex items-center justify-center gap-2 mt-4">
        <button type="button" className="h-10 w-10 grid place-items-center disabled:opacity-30" disabled={idx <= 0} onClick={() => setAno(anos[idx - 1])} aria-label="Ano anterior"><ChevronLeft className="w-5 h-5" /></button>
        <span className="cn-serif text-4xl tabular-nums">{ano}</span>
        <button type="button" className="h-10 w-10 grid place-items-center disabled:opacity-30" disabled={idx >= anos.length - 1} onClick={() => setAno(anos[idx + 1])} aria-label="Próximo ano"><ChevronRight className="w-5 h-5" /></button>
      </div>

      {ano === anoAtual && (
        <div className="cn-faixa mt-3">
          <div className="cn-faixa-topo">🎯 Meta do ano {meta > 0 && <button type="button" onClick={onEditarMeta}>mudar</button>}</div>
          <div className="p-3">
            {meta > 0 ? (
              <>
                <p className="text-sm font-black">{n.filmes} de {meta} filmes <span className="font-semibold cn-suave">· {pct}%</span></p>
                <div className="cn-barra-meta mt-2" role="progressbar" aria-valuenow={Math.min(n.filmes, meta)} aria-valuemin={0} aria-valuemax={meta} aria-valuetext={`${n.filmes} de ${meta} filmes`} aria-label="Meta do ano"><i style={{ width: `${pct}%` }} /></div>
                {ritmo && <p className="text-xs cn-suave mt-2">{ritmo.faltam === 0 ? "Meta batida! 🎉 Tudo agora é bônus." : `Faltam ${ritmo.faltam} — uns ${ritmo.porSemana} por semana até o fim do ano.`}</p>}
              </>
            ) : (
              <button type="button" className="text-sm text-left w-full min-h-[44px]" onClick={onEditarMeta}>Quantos filmes você quer ver em {ano}? <b className="underline underline-offset-2">Definir meta</b></button>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-3 gap-2 mt-3">
        {[
          [horasEmTexto(n.minutos), n.semDuracao ? "pelo menos" : "no escurinho"],
          [n.notaMedia ? `${n.notaMedia.toLocaleString("pt-BR")}★` : "—", "nota média"],
          [String(n.amei), "amei ♥"],
        ].map(([v, r]) => (
          <div key={r + v} className="rounded-xl p-2.5 text-center" style={{ background: "var(--cn-cartao)", border: "1px solid var(--cn-linha)" }}>
            <b className="block text-xl font-black">{v}</b>
            <span className="cn-rotulo !text-[9px]">{r}</span>
          </div>
        ))}
      </div>

      <div className="cn-faixa mt-3">
        <div className="cn-faixa-topo mostarda">📊 Mês a mês <span className="!tracking-normal">{n.filmes} {n.filmes === 1 ? "filme" : "filmes"}</span></div>
        <div className="p-3">
          <div className="cn-mes-a-mes" role="img" aria-label={`Filmes por mês em ${ano}: ${n.porMes.map((v, i) => `${MESES_CURTOS[i]} ${v}`).join(", ")}`}>
            {n.porMes.map((v, i) => (
              <i key={i} className={ano === anoAtual && i === new Date().getMonth() ? "agora" : ""} style={{ height: `${(v / maiorMes) * 100}%` }} />
            ))}
          </div>
          <div className="cn-meses" aria-hidden="true">{MESES_CURTOS.map((m, i) => <span key={i}>{m}</span>)}</div>
          <div className="cn-meses !mt-0 !font-black" aria-hidden="true" style={{ color: "var(--cn-tinta)" }}>{n.porMes.map((v, i) => <span key={i}>{v || ""}</span>)}</div>
        </div>
      </div>

      <div className="cn-faixa mt-3">
        <div className="cn-faixa-topo">🎭 Gêneros que mais vi</div>
        <div className="px-3 pb-3 pt-1">
          {n.generos.length ? n.generos.map((g) => (
            <div key={g.genero} className="cn-genero"><span className="l">{g.genero}</span><span className="b"><i style={{ width: `${(g.n / maiorGenero) * 100}%` }} /></span><span className="n">{g.n}</span></div>
          )) : <p className="text-xs cn-suave pt-2">Aparece quando os filmes que você viu tiverem gênero (vem sozinho da busca).</p>}
        </div>
      </div>

      <p className="text-xs cn-suave mt-3 text-center">
        {n.filmesDiferentes !== n.filmes && `${n.filmesDiferentes} filmes diferentes · `}{n.reassistidos ? `${n.reassistidos} ${n.reassistidos === 1 ? "reassistido" : "reassistidos"} · ` : ""}{n.seriesTerminadas} {n.seriesTerminadas === 1 ? "série terminada" : "séries terminadas"}
        {n.destaque && <> · <span className="whitespace-nowrap">o melhor:</span> <b style={{ color: "var(--cn-tinta)" }}>{n.destaque.titulo}</b></>}
      </p>

      <button type="button" className="cn-btn px-4 cn-btn-cheio w-full mt-4" onClick={compartilhar} disabled={gerando || n.filmes === 0} data-testid="cinema-compartilhar">
        {gerando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Share2 className="w-4 h-4" />} Compartilhar meu ano no cinema
      </button>
    </div>
  );
};
