import { useEffect, useMemo, useState } from "react";
import { Award, Check, ChevronDown, Heart, Minus, Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { alturaSeguraDoTopo, estiloDaFolhaComTeclado, rolarCampoFocado, useAreaVisivel } from "@/hooks/use-area-visivel";
import { useTravarFundo } from "@/hooks/use-travar-fundo";
import { localDayKey } from "@/lib/utils";
import {
  ONDE_VI, STREAMINGS, horasEmTexto, registrarSessao, type ItemCinema, type SessaoCinema, type StatusCinema,
} from "@/lib/cinema/dados";
import { Poster } from "./Poster";
import { EstrelasInput, EstrelasTexto } from "./Estrelas";

/* A FOLHA DE UM TÍTULO — o único lugar onde se mexe num filme/série (Letterboxd: a mesma folha serve pra "quero ver"
 * e pra "assisti"). Novo (veio da busca ou do "à mão"): nada é gravado até a pessoa tocar "Quero ver" ou "Guardar no
 * diário". Já na lista: os toques (status, streaming, prioridade, T/E) gravam na hora; os textos gravam ao fechar. */

interface Props {
  item: ItemCinema | null;
  novo: boolean;
  noTop4: boolean;
  top4Cheio: boolean;
  onFechar: () => void;
  onSalvar: (item: ItemCinema, como: "status" | "sessao" | "edicao") => void;
  onRemover: (id: string) => void;
  onAlternarTop4: (id: string) => void;
  onApagarSessao: (itemId: string, sessaoId: string) => void;
}

const formatarDia = (d: string) => {
  const [a, m, dia] = d.split("-").map(Number);
  return new Date(a, m - 1, dia).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" }).replace(".", "");
};

const SessaoForm = ({ reassistindo, inicial, onGuardar, onCancelar }: { reassistindo: boolean; inicial?: SessaoCinema; onGuardar: (s: Partial<SessaoCinema> & { data: string }) => void; onCancelar?: () => void }) => {
  const hoje = localDayKey();
  const ontem = localDayKey(new Date(Date.now() - 86400000));
  const [data, setData] = useState(inicial?.data ?? hoje);
  const [outroDia, setOutroDia] = useState(false);
  const [nota, setNota] = useState(inicial?.nota ?? 0);
  const [amei, setAmei] = useState(inicial?.amei ?? false);
  const [reassistido, setReassistido] = useState(inicial?.reassistido ?? reassistindo);
  const [onde, setOnde] = useState<string | undefined>(inicial?.onde);
  const [comQuem, setComQuem] = useState(inicial?.comQuem ?? "");
  const [comentario, setComentario] = useState(inicial?.comentario ?? "");
  return (
    <div className="cn-form mt-3" data-testid="cinema-form-sessao">
      <p className="cn-rotulo !text-[color:var(--cn-bordo)]">🎟️ {inicial ? "Editar esta sessão" : "Guardar no diário"}</p>
      <div className="mt-2"><EstrelasInput valor={nota} onMudar={setNota} /></div>
      <div className="flex flex-wrap gap-2 mt-2">
        <button type="button" className="cn-chip px-3" aria-pressed={amei} onClick={() => setAmei((v) => !v)}>
          <Heart className={`w-3.5 h-3.5 ${amei ? "fill-current" : ""}`} /> Amei
        </button>
        <button type="button" className="cn-chip px-3" aria-pressed={reassistido} onClick={() => setReassistido((v) => !v)}>
          <RotateCcw className="w-3.5 h-3.5" /> Reassisti
        </button>
      </div>
      {/* Hoje / Ontem em um toque; "Outro dia" abre o calendário do aparelho (revisão de design 17/11: o campo de
          data cru mostra o formato do sistema e parecia americano no navegador de teste) */}
      <p className="cn-rotulo mt-3">Quando</p>
      <div className="flex flex-wrap gap-2 mt-1" role="group" aria-label="Quando">
        <button type="button" className="cn-chip px-3" aria-pressed={!outroDia && data === hoje} onClick={() => { setOutroDia(false); setData(hoje); }}>Hoje</button>
        <button type="button" className="cn-chip px-3" aria-pressed={!outroDia && data === ontem} onClick={() => { setOutroDia(false); setData(ontem); }}>Ontem</button>
        <button type="button" className="cn-chip px-3" aria-pressed={outroDia || (data !== hoje && data !== ontem)} onClick={() => setOutroDia(true)}>
          {data !== hoje && data !== ontem ? formatarDia(data) : "Outro dia"}
        </button>
      </div>
      {outroDia && (
        <input id="cn-data" type="date" aria-label="Dia em que assistiu" className="cn-campo mt-2" value={data} max={hoje} onChange={(e) => setData(e.target.value || hoje)} />
      )}
      <p className="cn-rotulo mt-3">Onde</p>
      <div className="flex flex-wrap gap-2 mt-1">
        {ONDE_VI.map((o) => (
          <button key={o.id} type="button" className="cn-chip px-3" aria-pressed={onde === o.id} onClick={() => setOnde(onde === o.id ? undefined : o.id)}>{o.icone} {o.rotulo}</button>
        ))}
      </div>
      <label className="cn-rotulo mt-3 block" htmlFor="cn-quem">Com quem (opcional)</label>
      <input id="cn-quem" className="cn-campo mt-1" value={comQuem} maxLength={80} onChange={(e) => setComQuem(e.target.value)} placeholder="sozinha, com a mãe, com o Pedro…" />
      <label className="cn-rotulo mt-3 block" htmlFor="cn-coment">Comentário curto (opcional)</label>
      <textarea id="cn-coment" className="cn-campo mt-1" value={comentario} maxLength={280} onChange={(e) => setComentario(e.target.value)} placeholder="o que ficou na cabeça…" />
      {/* v1029b (QA 1.0.29): preso no pé da folha (como o "+" da Home), pra o "Guardar no diário" ficar à vista com o
          teclado aberto no comentário — antes ficava atrás do teclado e só aparecia fechando o teclado e rolando */}
      <div className="cn-form-pe sticky bottom-0 z-[2] flex gap-2 mt-3 -mx-3 px-3 pt-2 pb-1" data-testid="cinema-form-pe">
        {onCancelar && <button type="button" className="cn-btn px-4 flex-1" onClick={onCancelar}>Cancelar</button>}
        <button type="button" className="cn-btn px-4 cn-btn-cheio flex-[2]" onClick={() => onGuardar({ data, nota, amei, reassistido, onde, comQuem, comentario })}>
          <Check className="w-4 h-4" /> {inicial ? "Salvar" : "Guardar no diário"}
        </button>
      </div>
    </div>
  );
};

/** v1029b (Simulador, teclado de verdade): com o iPhone arrastando a área visível (offsetTop > 0) o topo da folha ia
 *  parar debaixo do relógio — o relógio fica por cima da TELA, não do layout. Com arrasto, a folha guarda a área segura
 *  inteira; sem arrasto, vale a régua do helper (8 px + o que falta da área segura). */
export const margemDoTopo = (topo: number): number => 8 + (topo > 0 ? alturaSeguraDoTopo() : 0);

export const FolhaDoTitulo = ({ item, novo, noTop4, top4Cheio, onFechar, onSalvar, onRemover, onAlternarTop4, onApagarSessao }: Props) => {
  const [r, setR] = useState<ItemCinema | null>(item);
  const [registrando, setRegistrando] = useState(false);
  const [editandoSessao, setEditandoSessao] = useState<SessaoCinema | null>(null);
  // o ano é digitado aos poucos ("2", "20", "202"…): o texto mora aqui e só ano válido vai pro item
  const [anoTexto, setAnoTexto] = useState(item?.ano ? String(item.ano) : "");
  const [editando, setEditando] = useState(false);
  const [sinopseAberta, setSinopseAberta] = useState(false);
  // TECLADO (v1029b): a folha se ancora acima do teclado e não passa da área visível (o mesmo padrão da folha da
  // Tarefa — hooks/use-area-visivel); a página de trás fica travada enquanto a folha está aberta.
  const aberta = !!item;
  const area = useAreaVisivel(aberta);
  useTravarFundo(aberta);
  // a folha encolheu pro teclado (a área visível mudou depois do foco): o campo em foco volta pra vista, acima do pé
  useEffect(() => {
    if (!area.teclado) return;
    const t = window.setTimeout(() => {
      const a = document.activeElement as HTMLElement | null;
      if (a && a.closest("[data-testid='cinema-folha']") && /^(INPUT|TEXTAREA)$/.test(a.tagName)) {
        try { a.scrollIntoView({ block: "nearest" }); } catch { /* noop */ }
      }
    }, 60);
    return () => window.clearTimeout(t);
  }, [area.teclado, area.altura]);

  // Troca de título: começa do zero.
  useEffect(() => {
    setR(item);
    setRegistrando(false);
    setEditandoSessao(null);
    setAnoTexto(item?.ano ? String(item.ano) : "");
    setEditando(!!item && novo && item.fonte === "manual");
    setSinopseAberta(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id]);
  // O item mudou lá fora (detalhes que chegaram, sessão apagada/desfeita, +1 ep): adota, sem atropelar o que a pessoa
  // está digitando aqui (textos e dados corrigidos só vão ao fechar).
  useEffect(() => {
    if (!item) return;
    setR((p) => (p && p.id === item.id
      ? { ...item, titulo: p.titulo, tipo: p.tipo, indicadoPor: p.indicadoPor, ano: p.ano ?? item.ano, duracaoMin: p.duracaoMin ?? item.duracaoMin, generos: p.generos ?? item.generos }
      : p));
    setAnoTexto((t) => t || (item.ano ? String(item.ano) : ""));
  }, [item]);

  const mudou = useMemo(() => !!r && !!item && JSON.stringify(r) !== JSON.stringify(item), [r, item]);

  const fechar = () => {
    if (r && !novo && mudou && r.titulo.trim()) onSalvar({ ...r, titulo: r.titulo.trim() }, "edicao");
    onFechar();
  };

  if (!r) return <Sheet open={false} />;

  /** Título que pode ir pro banco: nunca vazio (item sem título some da lista — revisão 17/11). */
  const tituloSeguro = r.titulo.trim() || item?.titulo?.trim() || "Sem título";
  /** Toque que grava na hora (item já na lista); no rascunho, só muda o rascunho. */
  const mexer = (patch: Partial<ItemCinema>) => {
    const novoR = { ...r, ...patch };
    setR(novoR);
    if (!novo) onSalvar({ ...novoR, titulo: tituloSeguro }, "status");
  };
  const ficarCom = (status: StatusCinema) => {
    const patch: Partial<ItemCinema> = { status };
    if (status === "vendo" && r.tipo === "serie") { patch.temporada = r.temporada ?? 1; patch.episodio = r.episodio ?? 1; }
    if (novo) { onSalvar({ ...r, ...patch, titulo: tituloSeguro }, "status"); onFechar(); return; }
    mexer(patch);
  };
  const guardarSessao = (s: Partial<SessaoCinema> & { data: string }) => {
    const comSessao = registrarSessao({ ...r, titulo: tituloSeguro }, s);
    onSalvar(comSessao, "sessao");
    onFechar();
  };
  const salvarEdicaoDaSessao = (orig: SessaoCinema, s: Partial<SessaoCinema> & { data: string }) => {
    const nova = registrarSessao({ ...r, sessoes: [] }, { ...s }).sessoes[0];
    mexer({ sessoes: r.sessoes.map((x) => (x.id === orig.id ? { ...nova, id: orig.id } : x)) });
    setEditandoSessao(null);
  };

  const meta = [r.tipo === "serie" ? "Série" : "Filme", r.ano, r.duracaoMin ? (r.tipo === "serie" ? `${r.duracaoMin} min/ep` : horasEmTexto(r.duracaoMin)) : null, r.generos?.join(", ")].filter(Boolean).join(" · ");
  const sessoes = [...r.sessoes].sort((a, b) => (a.data < b.data ? 1 : -1));

  return (
    <Sheet open onOpenChange={(v) => { if (!v) fechar(); }}>
      <SheetContent
        side="bottom" className="tema-cinema cn-folha p-0 border-0" semFechar
        style={estiloDaFolhaComTeclado(area, margemDoTopo(area.topo))} data-teclado={area.teclado ? "1" : undefined} data-testid="cinema-folha"
        onFocus={(e) => rolarCampoFocado(e)}
      >
        <div className="sticky top-0 z-10 flex justify-between items-center px-4 pt-3 pb-2" style={{ background: "var(--cn-papel)" }}>
          <span className="cn-rotulo">{novo ? "Novo na sua lista" : r.status === "visto" ? "Já vi" : r.status === "vendo" ? "Vendo agora" : "Quero ver"}</span>
          <button type="button" onClick={fechar} className="h-10 w-10 -mr-2 grid place-items-center" aria-label="Fechar"><X className="w-5 h-5" /></button>
        </div>
        <div className="px-4">
          <div className="flex gap-4">
            <Poster titulo={r.titulo} ano={r.ano} poster={r.poster} selo={r.ondeAssistir} letra={16} className="w-28 shrink-0" ansioso />
            <div className="min-w-0 flex-1">
              <SheetTitle className="text-xl font-black leading-tight" style={{ color: "var(--cn-tinta)" }}>{r.titulo}</SheetTitle>
              {r.tituloOriginal && <p className="cn-serif text-base cn-suave leading-tight mt-0.5">{r.tituloOriginal}</p>}
              <SheetDescription className="text-xs mt-1.5" style={{ color: "var(--cn-suave)" }}>{meta}</SheetDescription>
              {r.indicadoPor && <p className="text-xs mt-1.5">💌 indicação: <b>{r.indicadoPor}</b></p>}
              {!novo && sessoes[0] && (
                <p className="text-xs mt-1.5"><EstrelasTexto nota={sessoes[0].nota} /> {r.sessoes.some((s) => s.amei) && <span className="cn-amei">♥</span>} <span className="cn-suave">· {r.sessoes.length === 1 ? "vi 1 vez" : `vi ${r.sessoes.length} vezes`}</span></p>
              )}
            </div>
          </div>
          {r.sinopse && (
            <button type="button" className="text-left text-[13px] leading-snug mt-3 block w-full" onClick={() => setSinopseAberta((v) => !v)}>
              <span className="cn-rotulo block mb-0.5">Sobre {r.fonte?.startsWith("wp:") ? "· da Wikipédia" : ""}</span>
              <span className={sinopseAberta ? "cn-suave" : "line-clamp-2 cn-suave"}>{r.sinopse}</span>
              {!sinopseAberta && <span className="text-xs font-bold cn-suave"> ler mais</span>}
            </button>
          )}

          {/* AÇÃO PRINCIPAL */}
          {novo && !registrando && (
            <div className="grid gap-2 mt-4" style={{ gridTemplateColumns: r.tipo === "serie" ? "1fr 1fr 1fr" : "1fr 1fr" }}>
              <button type="button" className="cn-btn px-4 cn-btn-tinta" onClick={() => ficarCom("quero-ver")}><Plus className="w-4 h-4" /> Quero ver</button>
              {r.tipo === "serie" && <button type="button" className="cn-btn px-4" onClick={() => ficarCom("vendo")}>▶ Vendo</button>}
              <button type="button" className="cn-btn px-4 cn-btn-cheio" onClick={() => setRegistrando(true)}><Check className="w-4 h-4" /> {r.tipo === "serie" ? "Terminei" : "Já assisti"}</button>
            </div>
          )}
          {!novo && !registrando && (
            <div className="flex gap-2 mt-4">
              {r.status !== "quero-ver" && r.sessoes.length === 0 && <button type="button" className="cn-btn px-4 flex-1" onClick={() => ficarCom("quero-ver")}>Voltar pro Quero ver</button>}
              {r.tipo === "serie" && r.status === "quero-ver" && <button type="button" className="cn-btn px-4 flex-1" onClick={() => ficarCom("vendo")}>▶ Comecei</button>}
              <button type="button" className="cn-btn px-4 cn-btn-cheio flex-1" onClick={() => setRegistrando(true)}>
                <Check className="w-4 h-4" /> {r.sessoes.length ? "Vi de novo" : r.tipo === "serie" ? "Terminei" : "Assisti"}
              </button>
            </div>
          )}
          {registrando && <SessaoForm reassistindo={r.sessoes.length > 0} onGuardar={guardarSessao} onCancelar={() => setRegistrando(false)} />}

          {/* SÉRIE: onde parei */}
          {r.tipo === "serie" && r.status === "vendo" && !registrando && (
            <div className="cn-faixa mt-4">
              <div className="cn-faixa-topo mostarda">📺 Onde parei</div>
              <div className="flex items-center justify-around py-3">
                {([["temporada", "Temporada", 99], ["episodio", "Episódio", 999]] as const).map(([campo, rotulo, max]) => (
                  <div key={campo} className="flex items-center gap-2">
                    <button type="button" className="cn-btn px-4 !min-h-[40px] !w-10 !p-0" aria-label={`Menos ${rotulo.toLowerCase()}`} onClick={() => mexer({ [campo]: Math.max(1, (r[campo] ?? 1) - 1) })}><Minus className="w-4 h-4" /></button>
                    <div className="text-center w-14"><b className="text-2xl font-black tabular-nums">{r[campo] ?? 1}</b><p className="cn-rotulo !text-[8.5px]">{rotulo}</p></div>
                    <button type="button" className="cn-btn px-4 !min-h-[40px] !w-10 !p-0" aria-label={`Mais ${rotulo.toLowerCase()}`} onClick={() => mexer(campo === "temporada" ? { temporada: Math.min(max, (r.temporada ?? 1) + 1), episodio: 1 } : { episodio: Math.min(max, (r.episodio ?? 1) + 1) })}><Plus className="w-4 h-4" /></button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {!registrando && (
            <>
              {r.status !== "visto" && (
                <>
                  <p className="cn-rotulo mt-5">Onde assistir</p>
                  <div className="flex flex-wrap gap-2 mt-2">
                    {STREAMINGS.map((s) => (
                      <button key={s.id} type="button" className="cn-chip px-3" aria-pressed={r.ondeAssistir === s.id} onClick={() => mexer({ ondeAssistir: r.ondeAssistir === s.id ? undefined : s.id })}>
                        <span className="w-2 h-2 rounded-full" style={{ background: s.cor, boxShadow: "0 0 0 1px var(--cn-ingresso-linha)" }} aria-hidden="true" /> {s.nome}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2 mt-4">
                    <button type="button" className="cn-chip px-3" aria-pressed={!!r.prioridade} onClick={() => mexer({ prioridade: r.prioridade ? undefined : true })}>★ Quero muito</button>
                  </div>
                </>
              )}
              {r.status === "visto" && (
                <div className="flex flex-wrap gap-2 mt-5">
                  <button type="button" className="cn-chip px-3" aria-pressed={noTop4} disabled={!noTop4 && top4Cheio} onClick={() => onAlternarTop4(r.id)}>
                    <Award className="w-3.5 h-3.5" /> {noTop4 ? "No meu Top 4" : top4Cheio ? "Top 4 cheio" : "Pôr no Top 4"}
                  </button>
                </div>
              )}
              <label className="cn-rotulo mt-4 block" htmlFor="cn-indicado">Quem indicou (opcional)</label>
              <input id="cn-indicado" className="cn-campo mt-1" value={r.indicadoPor ?? ""} maxLength={80} placeholder="Ana do trabalho, um TikTok…" onChange={(e) => setR({ ...r, indicadoPor: e.target.value || undefined })} />

              {!novo && sessoes.length > 0 && (
                <>
                  <p className="cn-rotulo mt-5">No seu diário</p>
                  <ul className="mt-2 space-y-2">
                    {sessoes.map((s) => editandoSessao?.id === s.id ? (
                      <li key={s.id}><SessaoForm reassistindo={s.reassistido} inicial={s} onGuardar={(nova) => salvarEdicaoDaSessao(s, nova)} onCancelar={() => setEditandoSessao(null)} /></li>
                    ) : (
                      <li key={s.id} className="flex items-start gap-1 rounded-lg p-2.5" style={{ background: "var(--cn-ingresso)", border: "1px solid var(--cn-ingresso-linha)" }}>
                        <div className="flex-1 min-w-0 text-xs">
                          <b>{formatarDia(s.data)}</b> <EstrelasTexto nota={s.nota} /> {s.amei && <span className="cn-amei">♥</span>} {s.reassistido && <span className="cn-suave">↻</span>}
                          {(s.onde || s.comQuem) && <p className="cn-suave mt-0.5">{[ONDE_VI.find((o) => o.id === s.onde)?.rotulo.toLowerCase(), s.comQuem].filter(Boolean).join(" · ")}</p>}
                          {s.comentario && <p className="cn-serif text-[15px] leading-tight mt-1">“{s.comentario}”</p>}
                        </div>
                        <button type="button" className="h-10 w-10 grid place-items-center cn-suave" aria-label={`Editar a sessão de ${formatarDia(s.data)}`} onClick={() => setEditandoSessao(s)}><Pencil className="w-4 h-4" /></button>
                        <button type="button" className="h-10 w-10 grid place-items-center cn-suave" aria-label={`Apagar a sessão de ${formatarDia(s.data)}`} onClick={() => onApagarSessao(r.id, s.id)}><Trash2 className="w-4 h-4" /></button>
                      </li>
                    ))}
                  </ul>
                </>
              )}

              <button type="button" className="mt-5 flex items-center gap-1 text-xs font-bold cn-suave min-h-[40px]" aria-expanded={editando} onClick={() => setEditando((v) => !v)}>
                <ChevronDown className={`w-4 h-4 transition-transform ${editando ? "rotate-180" : ""}`} /> {novo && r.fonte === "manual" ? "Dados do título" : "Corrigir dados (título, ano, duração…)"}
              </button>
              {editando && (
                <div className="space-y-3 mt-1">
                  <div>
                    <label className="cn-rotulo block" htmlFor="cn-titulo">Título</label>
                    <input id="cn-titulo" className="cn-campo mt-1" value={r.titulo} maxLength={200} onChange={(e) => setR({ ...r, titulo: e.target.value })} />
                  </div>
                  <div className="flex gap-2">
                    {(["filme", "serie"] as const).map((t) => (
                      <button key={t} type="button" className="cn-chip px-3" aria-pressed={r.tipo === t} onClick={() => setR({ ...r, tipo: t })}>{t === "filme" ? "🎬 Filme" : "📺 Série"}</button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="cn-rotulo block" htmlFor="cn-ano">Ano</label>
                      <input id="cn-ano" className="cn-campo mt-1" inputMode="numeric" value={anoTexto} onChange={(e) => { const t = e.target.value.replace(/\D/g, "").slice(0, 4); setAnoTexto(t); const n = Number(t); setR({ ...r, ano: t.length === 4 && n >= 1880 && n <= 2100 ? n : undefined }); }} placeholder="2024" />
                    </div>
                    <div>
                      <label className="cn-rotulo block" htmlFor="cn-dur">{r.tipo === "serie" ? "Min. por episódio" : "Duração (min)"}</label>
                      <input id="cn-dur" className="cn-campo mt-1" inputMode="numeric" value={r.duracaoMin ?? ""} onChange={(e) => { const n = Number(e.target.value.replace(/\D/g, "").slice(0, 4)); setR({ ...r, duracaoMin: n > 0 && n < 1500 ? n : undefined }); }} placeholder="120" />
                    </div>
                  </div>
                  <div>
                    <label className="cn-rotulo block" htmlFor="cn-gen">Gêneros (separe por vírgula)</label>
                    <input id="cn-gen" className="cn-campo mt-1" defaultValue={r.generos?.join(", ") ?? ""} maxLength={120} placeholder="Drama, Romance" onChange={(e) => { const g = e.target.value.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 5); setR({ ...r, generos: g.length ? g.map((x) => x.charAt(0).toUpperCase() + x.slice(1)) : undefined }); }} />
                  </div>
                </div>
              )}

              {!novo && (
                <button type="button" className="mt-4 mb-2 flex items-center gap-1.5 text-xs font-bold min-h-[44px]" style={{ color: "var(--cn-bordo)" }} onClick={() => { onRemover(r.id); onFechar(); }}>
                  <Trash2 className="w-4 h-4" /> {r.sessoes.length ? "Tirar da lista (e do diário)" : "Tirar da minha lista"}
                </button>
              )}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
};
