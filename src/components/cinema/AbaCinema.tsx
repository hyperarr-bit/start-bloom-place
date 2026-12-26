import { useCallback, useMemo, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { usePersistedState } from "@/hooks/use-persisted-state";
import { trackEvent } from "@/lib/analytics";
import { avisarApagado } from "@/lib/desfazer";
import {
  CHAVE_CINEMA, CHAVE_CINEMA_META, CHAVE_CINEMA_TOP4, acharIgual, avancarEpisodio, criarItem, horasEmTexto, metaValida,
  mesclarComBruto, normalizarItens, normalizarTop4, numerosDoAno, ordenarQueroVer, streamingPorId, type ItemCinema,
} from "@/lib/cinema/dados";
import { SUGESTOES_DE_BUSCA, buscarDetalhes, type ResultadoBusca } from "@/lib/cinema/busca";
import { BuscaCinema, type BuscaCinemaHandle } from "./BuscaCinema";
import { Diario } from "./Diario";
import { FolhaDoTitulo } from "./FolhaDoTitulo";
import { Numeros } from "./Numeros";
import { Poster } from "./Poster";
import { Sorteio } from "./Sorteio";
import "./cinema.css";

/**
 * ABA CINEMA da Biblioteca (pedido do dono, 17/11: "uma aba de cinema no módulo de leitura, só 1 aba mas completa e
 * muito bonita"). Direção B — "diário com ingresso" (PLANO-CINEMA.md / RELATORIO-CINEMA.md).
 *
 * Uma aba, três partes no seletor: QUERO VER (séries em andamento + sorteio + grade de pôsteres), DIÁRIO (ingressos
 * por mês) e NÚMEROS (meta, horas, gêneros, mês a mês, cartão pra postar). Em cima, sempre: a busca e a faixa
 * "MEU CINEMA {ano}" com 3 números e o Top 4.
 *
 * Dados: 3 chaves da conta (lib/cinema/dados). A leitura normaliza SEM gravar; só toque da pessoa grava.
 */
type Parte = "quero-ver" | "diario" | "numeros";

export const AbaCinema = () => {
  const [brutos, setBrutos] = usePersistedState<ItemCinema[]>(CHAVE_CINEMA, []);
  const [metaBruta, setMeta] = usePersistedState<number>(CHAVE_CINEMA_META, 0);
  const [top4Bruto, setTop4] = usePersistedState<string[]>(CHAVE_CINEMA_TOP4, []);
  const itens = useMemo(() => normalizarItens(brutos), [brutos]);
  const top4 = useMemo(() => normalizarTop4(top4Bruto, itens), [top4Bruto, itens]);
  const meta = metaValida(metaBruta);

  const [parte, setParte] = useState<Parte>("quero-ver");
  const [aberto, setAberto] = useState<{ item: ItemCinema; novo: boolean } | null>(null);
  const [editandoMeta, setEditandoMeta] = useState(false);
  const [rascunhoMeta, setRascunhoMeta] = useState("");
  const busca = useRef<BuscaCinemaHandle>(null);

  /** Grava a partir da versão normalizada, mas MESCLADA com o bruto (campo de versão nova não se perde — dados.ts). */
  const gravar = useCallback(
    (f: (lista: ItemCinema[]) => ItemCinema[]) => setBrutos((prev) => mesclarComBruto(prev, f(normalizarItens(prev))) as ItemCinema[]),
    [setBrutos],
  );
  /** A lista que está na tela agora (pra decidir SE vale gravar, fora de um setState). */
  const itensRef = useRef<ItemCinema[]>([]);

  itensRef.current = itens;
  const ano = new Date().getFullYear();
  const n = useMemo(() => numerosDoAno(itens, ano), [itens, ano]);
  const vendo = itens.filter((i) => i.tipo === "serie" && i.status === "vendo");
  const queroVer = ordenarQueroVer(itens.filter((i) => i.status === "quero-ver"));
  const fontesNaLista = useMemo(() => new Set(itens.map((i) => i.fonte).filter((f): f is string => !!f)), [itens]);
  const vazio = itens.length === 0;

  const abrir = (id: string) => { const item = itens.find((i) => i.id === id); if (item) setAberto({ item, novo: false }); };

  const escolherResultado = (r: ResultadoBusca) => {
    const ja = acharIgual(itens, { titulo: r.titulo, ano: r.ano, tipo: r.tipo, fonte: r.fonte });
    if (ja) { setAberto({ item: ja, novo: false }); return; }
    const rascunho = criarItem({ tipo: r.tipo, titulo: r.titulo, tituloOriginal: r.tituloOriginal, ano: r.ano, poster: r.poster, sinopse: r.sinopse, fonte: r.fonte });
    setAberto({ item: rascunho, novo: true });
    // Duração e gêneros chegam depois (1–2 pedidos); completam o rascunho e, se ele já foi salvo, o item da lista.
    buscarDetalhes(r).then((d) => {
      if (!d.duracaoMin && !d.generos && !d.ano) return;
      const completar = (i: ItemCinema): ItemCinema => ({ ...i, duracaoMin: i.duracaoMin ?? d.duracaoMin, generos: i.generos ?? d.generos, ano: i.ano ?? d.ano });
      setAberto((a) => (a && a.item.id === rascunho.id ? { ...a, item: completar(a.item) } : a));
      // só grava se a pessoa JÁ salvou o título (escolher e fechar sem salvar não grava nada)
      if (itensRef.current.some((i) => i.id === rascunho.id)) gravar((lista) => lista.map((i) => (i.id === rascunho.id ? completar(i) : i)));
    });
  };

  const cadastrarAMao = (titulo: string) => {
    setAberto({ item: criarItem({ tipo: "filme", titulo: titulo || "", fonte: "manual" }), novo: true });
  };

  const salvar = (item: ItemCinema, como: "status" | "sessao" | "edicao") => {
    const novo = aberto?.novo && aberto.item.id === item.id;
    gravar((lista) => (lista.some((i) => i.id === item.id) ? lista.map((i) => (i.id === item.id ? item : i)) : [item, ...lista]));
    if (novo) {
      trackEvent("cinema_adicionou", { origem: item.fonte === "manual" ? "manual" : "busca", tipo: item.tipo, status: item.status, primeiro: vazio });
      setAberto(null);
    } else {
      setAberto((a) => (a && a.item.id === item.id ? { ...a, item } : a));
    }
    if (como === "sessao") {
      const s = item.sessoes[item.sessoes.length - 1];
      trackEvent("cinema_sessao", { tipo: item.tipo, nota: s?.nota ?? 0, amei: !!s?.amei, reassistido: !!s?.reassistido });
      toast.success(`🎟️ ${item.titulo} entrou no seu diário`);
      setParte("diario");
    } else if (novo && item.status === "quero-ver") {
      toast.success(`${item.titulo} está no seu Quero ver 🍿`);
      setParte("quero-ver");
    } else if (novo && item.status === "vendo") {
      toast.success(`${item.titulo} está em Vendo agora 📺`);
      setParte("quero-ver");
    }
  };

  const remover = (id: string) => {
    const idx = itens.findIndex((i) => i.id === id);
    const item = itens[idx];
    if (!item) return;
    const estavaNoTop = top4.includes(id);
    gravar((lista) => lista.filter((i) => i.id !== id));
    if (estavaNoTop) setTop4((t) => (Array.isArray(t) ? t.filter((x) => x !== id) : []));
    // Desfazer devolve SÓ este título, no lugar dele — o que mudou nesses segundos (outro +1 ep, detalhe) fica.
    avisarApagado(`${item.titulo} saiu da lista`, () => {
      gravar((lista) => (lista.some((i) => i.id === id) ? lista : [...lista.slice(0, idx), item, ...lista.slice(idx)]));
      if (estavaNoTop) setTop4((t) => { const a = Array.isArray(t) ? t : []; return a.includes(id) || a.length >= 4 ? a : [...a, id]; });
    });
  };

  const alternarTop4 = (id: string) => {
    if (top4.includes(id)) setTop4(top4.filter((x) => x !== id));
    else if (top4.length < 4) setTop4([...top4, id]);
  };

  /** Apagar UMA sessão do diário (com desfazer — tem nota e comentário dentro). */
  const apagarSessao = (itemId: string, sessaoId: string) => {
    const item = itens.find((i) => i.id === itemId);
    const sessao = item?.sessoes.find((x) => x.id === sessaoId);
    if (!item || !sessao) return;
    const tirar = (i: ItemCinema): ItemCinema => {
      const sessoes = i.sessoes.filter((x) => x.id !== sessaoId);
      return { ...i, sessoes, status: sessoes.length || i.status !== "visto" ? i.status : "quero-ver" };
    };
    gravar((lista) => lista.map((i) => (i.id === itemId ? tirar(i) : i)));
    setAberto((a) => (a && a.item.id === itemId ? { ...a, item: tirar(a.item) } : a));
    avisarApagado("Sessão apagada do diário", () => {
      const devolver = (i: ItemCinema): ItemCinema => (i.sessoes.some((x) => x.id === sessaoId) ? i : { ...i, status: "visto", sessoes: [...i.sessoes, sessao] });
      gravar((lista) => lista.map((i) => (i.id === itemId ? devolver(i) : i)));
      setAberto((a) => (a && a.item.id === itemId ? { ...a, item: devolver(a.item) } : a));
    });
  };

  const salvarMeta = () => {
    const t = rascunhoMeta.trim();
    const v = t === "" ? 0 : Number(t.replace(/\D/g, ""));
    setMeta(Number.isFinite(v) ? Math.min(999, Math.max(0, Math.round(v))) : meta);
    setEditandoMeta(false);
  };
  const editarMeta = () => { setRascunhoMeta(meta ? String(meta) : ""); setEditandoMeta(true); };

  const top4Itens = top4.map((id) => itens.find((i) => i.id === id)).filter((i): i is ItemCinema => !!i);
  const vistosForaDoTop = itens.filter((i) => i.status === "visto" && !top4.includes(i.id));

  return (
    <div className="tema-cinema cn-aba -mx-4 px-4 pt-4 pb-28 min-h-[calc(100svh-7.5rem)]" data-testid="aba-cinema">
      <BuscaCinema ref={busca} onEscolher={escolherResultado} onManual={cadastrarAMao} jaNaLista={fontesNaLista} />

      {vazio ? (
        <div className="cn-vazio mt-5" data-card="cinema-comeco">
          <div className="cn-fantasmas" aria-hidden="true">
            {[["#7A1A2E", "#3E0C18", -6], ["#8A5A12", "#4A2E06", 0], ["#1F4E5A", "#0E2A31", 6]].map(([a, b, r], i) => (
              <div key={i} style={{ background: `linear-gradient(160deg, ${a}, ${b})`, transform: `rotate(${r}deg) translateY(${i === 1 ? -6 : 0}px)`, boxShadow: "0 8px 16px var(--cn-sombra)" }} />
            ))}
          </div>
          <p className="cn-serif text-[28px] leading-none">seu diário de cinema</p>
          <p className="text-sm mt-2 leading-snug">Busque um filme ou série que você <b>quer ver</b> — ou um que <b>viu ontem</b>. Ele entra com pôster, e você dá a nota.</p>
          <p className="cn-rotulo mt-4">Toque pra começar</p>
          <div className="flex flex-wrap justify-center gap-2 mt-2">
            {SUGESTOES_DE_BUSCA.map((s) => (
              <button key={s} type="button" className="cn-chip px-3" onClick={() => busca.current?.buscar(s)}>{s}</button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2 mt-5 text-[11px] font-semibold cn-suave" aria-hidden="true">
            <span>🍿<br />quero ver</span><span>🎟️<br />diário com nota</span><span>📊<br />seu ano em números</span>
          </div>
        </div>
      ) : (
        <>
          <div className="cn-seg mt-5" role="tablist" aria-label="Partes do cinema">
            {([["quero-ver", `Quero ver${queroVer.length ? ` · ${queroVer.length}` : ""}`], ["diario", "Diário"], ["numeros", "Números"]] as const).map(([id, rotulo]) => (
              <button key={id} type="button" role="tab" aria-selected={parte === id} onClick={() => setParte(id)}>{rotulo}</button>
            ))}
          </div>

          {parte === "quero-ver" && (
            <div data-card="cinema-quero-ver">
          {/* MEU CINEMA {ano}: 3 números + Top 4 (o "perfil" do Letterboxd) */}
          <div className="cn-faixa mt-4" data-card="cinema-meu-ano">
            <div className="cn-faixa-topo">
              <span>🎬 Meu cinema {ano}</span>
              {editandoMeta ? (
                <span className="flex items-center gap-1 normal-case tracking-normal">
                  meta
                  <input
                    autoFocus
                    aria-label="Meta de filmes no ano"
                    inputMode="numeric"
                    enterKeyHint="done"
                    className="w-14 h-8 rounded px-2 text-[16px] font-black text-center"
                    style={{ background: "var(--cn-cartao)", color: "var(--cn-tinta)" }}
                    value={rascunhoMeta}
                    onChange={(e) => setRascunhoMeta(e.target.value.replace(/\D/g, "").slice(0, 3))}
                    onBlur={salvarMeta}
                    onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                  />
                </span>
              ) : (
                <button type="button" onClick={editarMeta}>{meta ? `meta ${meta}` : "definir meta"}</button>
              )}
            </div>
            <div className="cn-tres">
              <div><b>{meta ? `${n.filmes}/${meta}` : n.filmes}</b><span className="cn-rotulo !text-[9px]">{n.filmes === 1 ? "filme" : "filmes"}</span></div>
              <div><b>{horasEmTexto(n.minutos)}</b><span className="cn-rotulo !text-[9px]">no escurinho</span></div>
              <div><b>{n.notaMedia ? `${n.notaMedia.toLocaleString("pt-BR")}★` : "—"}</b><span className="cn-rotulo !text-[9px]">nota média</span></div>
            </div>
            <div className="px-3 pt-2.5 pb-3">
              <p className="cn-rotulo mb-2">Meu top 4</p>
              <div className="cn-top4">
                {top4Itens.map((i) => (
                  <button key={i.id} type="button" onClick={() => abrir(i.id)} aria-label={`${i.titulo}, no seu Top 4`}>
                    <Poster titulo={i.titulo} ano={i.ano} poster={i.poster} letra={10} className="!rounded" ansioso />
                  </button>
                ))}
                {Array.from({ length: 4 - top4Itens.length }).map((_, k) => (
                  <button
                    key={`v${k}`}
                    type="button"
                    className="cn-top4-vazio"
                    aria-label="Escolher um favorito pro Top 4"
                    onClick={() => {
                      if (vistosForaDoTop.length) abrir(vistosForaDoTop[0].id);
                      toast(vistosForaDoTop.length ? "Abra um filme que você já viu e toque em 🏆 Pôr no Top 4" : "Seu Top 4 sai dos filmes que você já viu. Marque um como “Já assisti”.");
                    }}
                  >＋</button>
                ))}
              </div>
            </div>
          </div>

              {vendo.length > 0 && (
                <>
                  <h3 className="cn-h3">📺 Vendo agora</h3>
                  <ul className="space-y-2">
                    {vendo.map((s) => (
                      <li key={s.id} className="cn-vendo">
                        <button type="button" className="w-14 shrink-0" onClick={() => abrir(s.id)} aria-label={`Abrir ${s.titulo}`}>
                          <Poster titulo={s.titulo} ano={s.ano} poster={s.poster} letra={9} />
                        </button>
                        <div className="min-w-0 flex-1">
                          <button type="button" className="text-left block w-full" onClick={() => abrir(s.id)}>
                            <b className="block text-[14.5px] truncate">{s.titulo}</b>
                            <span className="block text-[11px] cn-suave">Série{s.ondeAssistir ? ` · ${streamingPorId(s.ondeAssistir)?.nome}` : ""}</span>
                          </button>
                          <div className="flex items-center gap-2 mt-2">
                            <span className="cn-te whitespace-nowrap shrink-0" aria-label={`Temporada ${s.temporada ?? 1}, episódio ${s.episodio ?? 1}`}>T{s.temporada ?? 1} · E{s.episodio ?? 1}</span>
                            <button type="button" className="cn-btn px-4 !min-h-[38px] !px-3 ml-auto shrink-0 !w-auto" onClick={() => gravar((l) => l.map((i) => (i.id === s.id ? avancarEpisodio(i) : i)))} aria-label={`Mais um episódio de ${s.titulo}`}>
                              <Plus className="w-3.5 h-3.5" /> 1 ep
                            </button>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                </>
              )}

              {queroVer.length > 0 && <Sorteio itens={itens} onAbrir={abrir} />}

              <h3 className="cn-h3">🎟️ Quero ver <small>{queroVer.length} {queroVer.length === 1 ? "título" : "títulos"}</small></h3>
              {queroVer.length ? (
                <ul className="cn-grade">
                  {queroVer.map((i) => (
                    <li key={i.id}>
                      <button type="button" className="block w-full text-left" onClick={() => abrir(i.id)}>
                        <Poster titulo={i.titulo} ano={i.ano} poster={i.poster} selo={i.ondeAssistir} prioridade={i.prioridade} />
                        <span className="cn-cap block">{i.titulo}</span>
                        <span className="cn-cap2 block">{[i.tipo === "serie" ? "série" : null, i.ano, i.duracaoMin && i.tipo === "filme" ? horasEmTexto(i.duracaoMin) : null].filter(Boolean).join(" · ") || " "}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm cn-suave">Sua lista está zerada. Busque lá em cima o próximo que você quer ver.</p>
              )}
            </div>
          )}

          {parte === "diario" && <Diario itens={itens} onAbrir={abrir} />}
          {parte === "numeros" && <Numeros itens={itens} meta={meta} top4={top4} onEditarMeta={() => { window.scrollTo({ top: 0, behavior: "smooth" }); editarMeta(); }} />}
        </>
      )}

      <FolhaDoTitulo
        item={aberto?.item ?? null}
        novo={!!aberto?.novo}
        noTop4={!!aberto && top4.includes(aberto.item.id)}
        top4Cheio={top4.length >= 4}
        onFechar={() => setAberto(null)}
        onSalvar={salvar}
        onRemover={remover}
        onAlternarTop4={alternarTop4}
        onApagarSessao={apagarSessao}
      />
    </div>
  );
};

export default AbaCinema;
