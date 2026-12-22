import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Check, Download, RefreshCw, Share, X } from "lucide-react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { suporteVideo } from "@/components/conquistas/video/suporte";
import { useVoltarFecha } from "@/hooks/use-voltar-fecha";
import { ALTURA_ALTA } from "./casca";
import { DEU_CERTO, type PropsDaFolha, type SalvarAgora, type TelaDaRetro } from "./contrato";
import { contarToque, ehVideo, entregar, fazer, toqueVenceu, type Acao, type Midia, type Pedido, type Pronta } from "./entregar";
import { desenharParada, ESCALA, medidaDaPeca, roteiroDoVideo, telasDoCarrossel, telasDoFilme, temNomeOuTitulo, type FormatoDaPeca, type Peca } from "./postar-prateleira";

/**
 * A FOLHA DE POSTAR DA PRATELEIRA (22/12): a pessoa leva a tela embora. Abre por cima da tela cheia, que fica parada.
 *
 *  · No alto, pra onde vai: Stories (imagem ou vídeo), Papel de parede e Feed. No resumo o Stories tem também o filme do
 *    mês, e o Feed, o carrossel.
 *  · No meio, a prévia: o motor desenhando a MESMA peça que vai sair. Imagem fica parada; vídeo toca.
 *  · Embaixo, Salvar e Postar do mesmo tamanho: das 22 pessoas que compartilharam a retrospectiva antiga, 19 salvaram.
 *
 * A peça começa a ser feita quando a folha abre (ou a escolha muda), antes do toque: Salvar só entrega.
 */

const TINTA = "#2A282E", CREME = "#FBF4E8", FIO = "#D42A80";
const SOBE_MS = 300, DESCE_MS = 190;
/** arrastou isto pra baixo, ou soltou indo rápido: fecha */
const ARRASTO = 90, EMBALO = 0.6;
/** a peça só começa depois de a folha subir: no iPhone o PNG prende a tela por um instante */
const COMECA_MS = SOBE_MS + 60;
const FEITO_MS = 2200, RECADO_MS = 3200;
/** celular deitado: a prévia não encolhe mais que isto, e o meio da folha rola */
const CABE_INTEIRA = 500;

/* ------------------------------------------------------------------ salvar num toque, sem abrir a folha */

export const salvarAgora: SalvarAgora = async ({ motor, dados, tela, estado, formato }) => {
  const desde = performance.now();
  const pedido: Pedido = { motor, dados, tela, estado, formato: formato === "tela" ? "story" : formato, midia: "imagem", telas: [tela] };
  contarToque("salvar", pedido, tela);
  return entregar("salvar", pedido, await fazer(pedido), desde, (t) => void toast.success(t)); // se falhou, quem avisa é a tela
};

/* ------------------------------------------------------------------ a folha */

interface Fornada { promessa: Promise<Pronta | null>; parar: AbortController; progresso: number; pronta: boolean }

export default function FolhaDePostar({ motor, dados, tela, estado, onEstado, origem, largura, alturaTela, baseSegura, reduzir, onFechar, onResultado }: PropsDaFolha) {
  const alto = alturaTela >= ALTURA_ALTA, estreita = largura < 350, margem = estreita ? 14 : 20;
  const doMes = tela === "resumo";

  const [formato, setFormato] = useState<FormatoDaPeca>("story");
  // a "meu2027" se escreve sozinha enquanto as escolhas caem: ela é mais bonita em vídeo
  const [midias, setMidias] = useState<Record<FormatoDaPeca, Midia>>({ story: tela === "meu2027" && !reduzir ? "video" : "imagem", papel: "imagem", feed: "imagem" });
  const [temVideo, setTemVideo] = useState(true);
  useEffect(() => { void suporteVideo().then((s) => { if (!s) setTemVideo(false); }); }, []);
  const midia: Midia = ehVideo(midias[formato]) && !temVideo ? "imagem" : midias[formato];

  const pedido = useMemo<Pedido>(() => {
    const p: Peca = { motor, dados, tela, estado, formato };
    return { ...p, midia, telas: midia === "filme" ? telasDoFilme(p) : midia === "carrossel" ? telasDoCarrossel(p) : [tela] };
  }, [motor, dados, tela, estado, formato, midia]);
  const doRoteiro = useMemo(() => { try { return motor.roteiro(dados, estado); } catch { return []; } }, [motor, dados, estado]);
  const [nFilme, nCarrossel] = useMemo(() => (doMes ? [telasDoFilme({ motor, dados, estado }).length, telasDoCarrossel({ motor, dados, estado }).length] : [0, 0]), [doMes, motor, dados, estado]);
  const textos = useMemo(() => { try { return motor.textos(dados, tela, estado); } catch { return { frase: "", linha: null, opcoes: 1 }; } }, [motor, dados, tela, estado]);

  /* ---------------- a peça, feita antes do toque ---------------- */
  const vivo = useRef(true);
  const [ocupada, setOcupada] = useState<Acao | null>(null);
  const [progresso, setProgresso] = useState(0);
  /** a peça já existe e está sendo guardada, ou a folha do sistema está aberta */
  const [entregando, setEntregando] = useState(false);
  const [feito, setFeito] = useState<Acao | null>(null);
  /** o aviso mora na folha, perto do dedo: um aviso do app cobriria o X, que é o próximo toque de quem salvou */
  const [recado, setRecado] = useState<{ texto: string } | null>(null);
  const dizer = useCallback((texto: string) => { if (vivo.current) setRecado({ texto }); }, []);
  const tocou = useRef(false);
  const fornadas = useRef(new Map<string, Fornada>());
  const chave = JSON.stringify([formato, midia, estado.frase, !!estado.valores, !!estado.esconderNome, !!estado.esconderTitulos, estado.escolhas]);
  useEffect(() => {
    vivo.current = true;
    const todas = fornadas.current;
    return () => { vivo.current = false; todas.forEach((f) => f.parar.abort()); todas.clear(); };
  }, [motor, dados]);

  const assar = useCallback((): Fornada => {
    const todas = fornadas.current, ja = todas.get(chave);
    if (ja) return ja;
    // uma de cada vez; das prontas, ficam as últimas (um filme passa de 8 MB)
    for (const [k, f] of todas) if (!f.pronta || todas.size > 4) { f.parar.abort(); todas.delete(k); }
    const nova: Fornada = { parar: new AbortController(), progresso: 0, pronta: false, promessa: Promise.resolve(null) };
    nova.promessa = fazer(pedido, {
      sinal: nova.parar.signal,
      onProgresso: (f) => { nova.progresso = f; if (tocou.current && !nova.parar.signal.aborted) setProgresso(f); },
      fatiaMs: () => (tocou.current ? 40 : 8), // antes do toque a prévia tem a vez
    }).catch(() => null).then((r) => {
      nova.pronta = true;
      if (!r && todas.get(chave) === nova) todas.delete(chave); // não saiu: o próximo toque tenta de novo
      return r;
    });
    todas.set(chave, nova);
    return nova;
  }, [chave, pedido]);
  const abriu = useRef(performance.now());
  useEffect(() => {
    const t = window.setTimeout(() => void assar(), Math.max(120, COMECA_MS - (performance.now() - abriu.current)));
    return () => window.clearTimeout(t);
  }, [assar]);

  /** o toque já contado que ficou sem folha do sistema (na web o toque venceu enquanto a peça era feita) */
  const segundoToque = useRef("");
  const sair = async (acao: Acao) => {
    if (ocupada) return;
    const desde = performance.now(), toque = `${acao}|${chave}`;
    tocou.current = true;
    setFeito(null);
    setOcupada(acao);
    const fornada = assar();
    setProgresso(fornada.progresso);
    setEntregando(fornada.pronta);
    if (segundoToque.current !== toque) contarToque(acao, pedido, origem);
    segundoToque.current = "";
    try {
      const pronta = await fornada.promessa;
      if (!vivo.current) return;
      if (pronta && toqueVenceu(acao, desde)) {
        segundoToque.current = toque;
        dizer(`Pronto. Toque de novo em ${acao === "salvar" ? "Salvar" : "Postar"}.`);
        return;
      }
      setEntregando(true);
      const r = await entregar(acao, pedido, pronta, desde, dizer);
      onResultado(r);
      if (!vivo.current) return;
      if (ehVideo(midia) && r.midia === "imagem") setTemVideo(false); // este aparelho não faz o vídeo: não oferece de novo
      if (DEU_CERTO.has(r.resultado)) setFeito(acao);
      else if (r.resultado === "failed") dizer(acao === "salvar" ? "Não deu pra salvar agora. Tenta de novo." : "Não deu pra postar agora. Tenta de novo.");
    } finally {
      tocou.current = false;
      if (vivo.current) setOcupada(null);
    }
  };
  useEffect(() => {
    if (!feito) return;
    const t = window.setTimeout(() => setFeito(null), FEITO_MS);
    return () => window.clearTimeout(t);
  }, [feito, chave]);
  useEffect(() => { setFeito(null); setRecado(null); }, [chave]);
  useEffect(() => {
    if (!recado) return;
    const t = window.setTimeout(() => setRecado(null), RECADO_MS);
    return () => window.clearTimeout(t);
  }, [recado]);

  /* ---------------- fechar: X, fundo, arrastar, Esc e o voltar do aparelho ---------------- */
  const [saindo, setSaindo] = useState(false);
  const espera = useRef(0);
  useEffect(() => () => window.clearTimeout(espera.current), []);
  const fechar = useCallback(() => {
    if (espera.current) return;
    setSaindo(true);
    espera.current = window.setTimeout(onFechar, reduzir ? 0 : DESCE_MS);
  }, [onFechar, reduzir]);
  useVoltarFecha(true, fechar, "retro-folha");
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => {
    caixa.current?.focus({ preventScroll: true });
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") { fechar(); return; }
      if (e.key !== "Tab" || !caixa.current) return;
      // o Tab dá a volta aqui dentro: atrás há outra tela inteira
      const alvos = [...caixa.current.querySelectorAll<HTMLElement>("button:not(:disabled)")], a = document.activeElement;
      if (!alvos.length) return;
      if (e.shiftKey ? a === alvos[0] || a === caixa.current : a === alvos[alvos.length - 1]) { e.preventDefault(); alvos[e.shiftKey ? alvos.length - 1 : 0].focus(); }
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [fechar]);
  const dedo = useRef<{ y: number; ultimo: number; quando: number; v: number } | null>(null);
  const arrastar = {
    onPointerDown: (e: ReactPointerEvent) => {
      if ((e.target as Element).closest("button")) return;
      dedo.current = { y: e.clientY, ultimo: e.clientY, quando: e.timeStamp, v: 0 };
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* sem captura, segue pelo movimento */ }
    },
    onPointerMove: (e: ReactPointerEvent) => {
      const d = dedo.current;
      if (!d || !caixa.current) return;
      if (e.timeStamp > d.quando) d.v = (e.clientY - d.ultimo) / (e.timeStamp - d.quando);
      d.ultimo = e.clientY; d.quando = e.timeStamp;
      caixa.current.style.transition = "none";
      caixa.current.style.transform = `translate3d(0,${Math.max(0, e.clientY - d.y)}px,0)`;
    },
    onPointerUp: () => soltar(),
    onPointerCancel: () => soltar(),
  };
  const soltar = () => {
    const d = dedo.current, c = caixa.current;
    dedo.current = null;
    if (!d || !c) return;
    c.style.transition = `transform ${DESCE_MS}ms ease-out`;
    const fecha = d.ultimo - d.y > ARRASTO || (d.v > EMBALO && d.ultimo > d.y);
    c.style.transform = fecha ? "translate3d(0,100%,0)" : "none";
    if (fecha) fechar();
  };

  /* ---------------- o que dá pra mudar ---------------- */
  const comNomes = temNomeOuTitulo(pedido, pedido.telas);
  const comValores = formato !== "papel" && doRoteiro.some((t) => t.temValores && pedido.telas.includes(t.id));
  const outraFrase = formato !== "papel" && pedido.telas.length === 1 && textos.opcoes > 1;
  const daMidia: { id: Midia; rotulo: string }[] =
    formato === "story" ? [{ id: "imagem", rotulo: "Imagem" }, ...(temVideo ? [{ id: "video" as const, rotulo: "Vídeo" }, ...(nFilme > 2 ? [{ id: "filme" as const, rotulo: "Filme do mês" }] : [])] : [])]
      : formato === "feed" && nCarrossel > 1 ? [{ id: "imagem", rotulo: "Uma imagem" }, { id: "carrossel", rotulo: `Carrossel · ${nCarrossel}` }]
        : [];

  const visual = { alto, estreita };
  return (
    <div className="absolute inset-0 select-none" style={{ zIndex: 10, color: TINTA }} data-testid="retro-folha" data-formato={formato} data-midia={midia}>
      <style>{"@keyframes fpSobe{from{transform:translate3d(0,100%,0)}to{transform:none}}@keyframes fpFundo{from{opacity:0}to{opacity:1}}@keyframes fpTroca{from{opacity:0;transform:scale(.965)}to{opacity:1;transform:none}}"}</style>
      <button type="button" tabIndex={-1} aria-label="Fechar" onClick={fechar} className="absolute inset-0 w-full h-full cursor-default" style={{ border: 0, background: "rgba(30,27,46,.46)", opacity: saindo ? 0 : 1, transition: `opacity ${DESCE_MS}ms`, animation: reduzir ? undefined : `fpFundo ${SOBE_MS}ms ease-out both` }} data-testid="retro-folha-fundo" />
      <div
        ref={caixa}
        role="dialog"
        aria-modal="true"
        aria-label="Salvar ou postar"
        tabIndex={-1}
        className="absolute bottom-0 left-0 right-0 mx-auto flex flex-col outline-none"
        style={{
          width: largura, height: `calc(100% - max(var(--app-safe-top, 0px), 8px) - ${alto ? 14 : 4}px)`, maxHeight: 860, paddingBottom: Math.max(baseSegura, alto ? 14 : 10) + 4,
          background: CREME, borderRadius: "26px 26px 0 0", boxShadow: "0 -10px 40px rgba(30,27,46,.18)",
          transform: saindo ? "translate3d(0,100%,0)" : undefined, transition: `transform ${reduzir ? 0 : DESCE_MS}ms ease-in`, animation: reduzir ? undefined : `fpSobe ${SOBE_MS}ms cubic-bezier(.2,.8,.25,1) backwards`,
        }}
      >
        <div className="relative shrink-0 flex items-center justify-between" style={{ height: alto ? 58 : 46, paddingTop: alto ? 14 : 8, paddingLeft: margem, touchAction: "none" }} {...arrastar}>
          <i aria-hidden className="absolute left-1/2 rounded-full" style={{ top: alto ? 8 : 5, width: 38, height: 4, marginLeft: -19, background: "rgba(42,40,46,.2)" }} />
          <h2 className="font-bold" style={{ fontSize: alto ? 19 : 17, letterSpacing: "-.02em" }}>Salvar ou postar</h2>
          <button type="button" onClick={fechar} aria-label="Fechar" className="grid place-items-center" style={{ width: 44, height: 44, marginRight: margem - 14, border: 0, background: "none", opacity: 0.65 }} data-testid="retro-folha-fechar"><X aria-hidden width={20} height={20} strokeWidth={2.2} /></button>
        </div>

        <div className="min-h-0 flex-1 flex flex-col" style={{ padding: `2px ${margem}px 0`, overflowY: alturaTela < CABE_INTEIRA ? "auto" : "visible" }}>
          <div role="radiogroup" aria-label="Pra onde vai" className="shrink-0 grid" style={{ gridTemplateColumns: "1fr 1.22fr 1fr", gap: estreita ? 6 : 8 }}>
            {(["story", "papel", "feed"] as const).map((f) => (
              <Destino key={f} {...visual} pedido={pedido} formato={f} escolhido={f === formato} onClick={() => setFormato(f)} />
            ))}
          </div>

          <div className="shrink-0 flex items-center justify-center" style={{ height: alto ? 38 : 34, marginTop: alto ? 12 : 8 }}>
            {daMidia.length > 1
              ? <Segmentos {...visual} opcoes={daMidia} valor={midia} onEscolher={(m) => setMidias((x) => ({ ...x, [formato]: m }))} />
              : <p className="text-center" style={{ fontSize: estreita ? 13 : 14, opacity: 0.66 }}>{formato === "papel" ? "Só a prateleira, com lugar pro relógio." : formato === "feed" ? "Na medida do feed, sem corte." : "Na medida dos Stories."}</p>}
          </div>

          <div className="relative flex-1" style={{ minHeight: 168, marginTop: alto ? 12 : 8, marginBottom: outraFrase ? 24 : alto ? 14 : 10 }}>
            <div className="absolute inset-0 flex items-center justify-center">
            {midia === "carrossel"
              ? <Carrossel pedido={pedido} largura={largura} margem={margem} reduzir={reduzir} />
              : <Moldura key={formato} pedido={pedido} largura={largura - 2 * margem} reduzir={reduzir} parada={!!ocupada} rotulo={[textos.frase, textos.linha].filter(Boolean).join(". ")} tela={doRoteiro.find((t) => t.id === tela)}>
                  {outraFrase && (
                    <button type="button" onClick={() => onEstado({ frase: { ...estado.frase, [tela]: ((estado.frase?.[tela] ?? 0) + 1) % textos.opcoes } })} className="absolute left-1/2 inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full font-semibold active:scale-[.97] transition-transform" style={{ bottom: -17, height: 34, padding: "0 14px", transform: "translateX(-50%)", border: 0, background: "#fff", color: TINTA, fontSize: 13.5, letterSpacing: "-.01em", boxShadow: "0 1px 2px rgba(42,40,46,.16), 0 6px 18px rgba(42,40,46,.16)" }} data-testid="retro-folha-frase">
                      <span aria-hidden className="absolute" style={{ inset: "-6px 0" }} />
                      <RefreshCw aria-hidden width={14} height={14} strokeWidth={2.4} /> Outra frase
                    </button>
                  )}
                </Moldura>}
            </div>
            <div aria-live="polite" className="absolute inset-x-0 flex justify-center pointer-events-none" style={{ bottom: outraFrase ? 28 : 12 }}>
              {recado && <p className="text-center font-semibold" style={{ maxWidth: "94%", padding: "9px 16px", borderRadius: 20, background: TINTA, color: CREME, fontSize: 13.5, lineHeight: 1.3, letterSpacing: "-.01em", boxShadow: "0 8px 24px rgba(30,27,46,.28)", animation: reduzir ? undefined : "fpTroca .2s ease-out backwards" }} data-testid="retro-folha-recado">{recado.texto}</p>}
            </div>
          </div>
        </div>

        <div className="shrink-0" style={{ padding: `0 ${margem}px` }}>
          {comValores && <Interruptor {...visual} ligado={!!estado.valores} onMudar={(v) => onEstado({ valores: v })} testid="retro-folha-valores">Mostrar valores em R$</Interruptor>}
          {comNomes && <Interruptor {...visual} ligado={!!estado.esconderNome && !!estado.esconderTitulos} onMudar={(v) => onEstado({ esconderNome: v, esconderTitulos: v })} testid="retro-folha-nomes">Esconder nomes e títulos</Interruptor>}
          <div className="grid grid-cols-2" style={{ gap: 10, marginTop: comValores || comNomes ? 6 : 0 }}>
            {(["salvar", "postar"] as const).map((a) => (
              <Botao key={a} {...visual} acao={a} fazendo={ocupada === a ? (entregando ? "entregando" : progresso) : null} feito={feito === a} travado={!!ocupada} onClick={() => void sair(a)} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ as peças da folha */

interface Visual { alto: boolean; estreita: boolean }
const NOMES: Record<FormatoDaPeca, string> = { story: "Stories", papel: "Papel de parede", feed: "Feed" };

/** o Android aumenta a letra do app junto com a do sistema: "Papel de parede" encolhe o que faltar pra não sair do quadro */
const caberNoQuadro = (rotulo: HTMLSpanElement | null) => {
  if (!rotulo?.parentElement) return;
  rotulo.style.transform = "";
  const k = (rotulo.parentElement.clientWidth - 12) / (rotulo.offsetWidth || 1);
  if (k > 0 && k < 1) rotulo.style.transform = `scale(${k.toFixed(3)})`;
};

/** Um dos três destinos: a própria peça em miniatura, e uma costura em volta da escolhida. */
function Destino({ alto, estreita, pedido, formato, escolhido, onClick }: Visual & { pedido: Pedido; formato: FormatoDaPeca; escolhido: boolean; onClick: () => void }) {
  const m = medidaDaPeca(formato), altura = alto ? 64 : 46;
  return (
    <button type="button" role="radio" aria-checked={escolhido} onClick={onClick} className="relative flex flex-col items-center justify-end font-semibold transition-colors" style={{ height: altura + (alto ? 42 : 34), paddingBottom: alto ? 9 : 7, gap: alto ? 7 : 5, border: 0, borderRadius: 16, background: escolhido ? "#fff" : "rgba(42,40,46,.055)", color: TINTA, fontSize: estreita ? 11.5 : 13, letterSpacing: estreita ? "-.025em" : "-.01em", WebkitTapHighlightColor: "transparent" }} data-testid={`retro-folha-${formato}`}>
      {escolhido && <i aria-hidden className="absolute" style={{ inset: 3, borderRadius: 13, border: `1.6px dashed ${FIO}` }} />}
      <Quadro pedido={pedido} formato={formato} tela={pedido.tela} pixels={(altura * 3) / m.altura} style={{ height: formato === "feed" ? altura * 0.82 : altura, aspectRatio: `${m.largura} / ${m.altura}`, borderRadius: formato === "papel" ? 8 : 5 }} />
      <span ref={caberNoQuadro} className="leading-none whitespace-nowrap">{NOMES[formato]}</span>
    </button>
  );
}

function Segmentos({ estreita, opcoes, valor, onEscolher }: Visual & { opcoes: { id: Midia; rotulo: string }[]; valor: Midia; onEscolher: (m: Midia) => void }) {
  return (
    <div role="radiogroup" aria-label="Imagem ou vídeo" className="flex h-full rounded-full" style={{ padding: 3, background: "rgba(42,40,46,.08)" }}>
      {opcoes.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={o.id === valor} onClick={() => onEscolher(o.id)} className="relative rounded-full font-semibold whitespace-nowrap transition-colors" style={{ padding: estreita ? "0 12px" : "0 17px", border: 0, background: o.id === valor ? "#fff" : "transparent", color: TINTA, opacity: o.id === valor ? 1 : 0.72, fontSize: estreita ? 13 : 14, letterSpacing: "-.01em", boxShadow: o.id === valor ? "0 1px 3px rgba(42,40,46,.18)" : "none" }} data-testid={`retro-folha-${o.id}`}>
          <span aria-hidden className="absolute" style={{ inset: "-6px 0" }} />
          {o.rotulo}
        </button>
      ))}
    </div>
  );
}

function Interruptor({ alto, estreita, ligado, onMudar, testid, children }: Visual & { ligado: boolean; onMudar: (v: boolean) => void; testid: string; children: ReactNode }) {
  return (
    <label className="flex items-center justify-between cursor-pointer font-medium" style={{ height: alto ? 44 : 38, fontSize: estreita ? 14 : 15, letterSpacing: "-.01em" }}>
      {children}
      <Switch checked={ligado} onCheckedChange={onMudar} className="data-[state=unchecked]:bg-[#2A282E]/20 data-[state=checked]:bg-[#2A282E] [&>span]:bg-white" data-testid={testid} />
    </label>
  );
}

function Botao({ alto, estreita, acao, fazendo, feito, travado, onClick }: Visual & { acao: Acao; /** de 0 a 1 enquanto a peça fica pronta; null = não é este */ fazendo: number | "entregando" | null; feito: boolean; travado: boolean; onClick: () => void }) {
  const altura = alto ? 52 : 46, Icone = feito ? Check : acao === "salvar" ? Download : Share;
  const pct = typeof fazendo === "number" ? Math.floor(fazendo * 100) : 0;
  return (
    <button type="button" onClick={onClick} disabled={travado} aria-live="polite" className="relative overflow-hidden inline-flex items-center justify-center gap-2 whitespace-nowrap font-semibold active:scale-[.97] transition-[transform,opacity]" style={{ height: altura, borderRadius: altura / 2, border: 0, padding: 0, background: TINTA, color: CREME, fontSize: estreita ? 15 : 16, letterSpacing: "-.01em", opacity: travado && fazendo === null ? 0.45 : 1 }} data-testid={`retro-folha-${acao}`}>
      {typeof fazendo === "number" && <i aria-hidden className="absolute inset-0" style={{ background: "rgba(251,244,232,.2)", transformOrigin: "0 50%", transform: `scaleX(${fazendo})`, transition: "transform .2s linear" }} />}
      <span className="relative inline-flex items-center gap-2" style={{ fontVariantNumeric: "tabular-nums" }}>
        {fazendo === "entregando" ? (acao === "salvar" ? "Salvando…" : "Postando…") : fazendo !== null ? `Preparando${pct ? ` ${pct}%` : "…"}` : <><Icone aria-hidden width={17} height={17} strokeWidth={feito ? 2.8 : 2.2} />{feito ? (acao === "salvar" ? "Salvo" : "Pronto") : acao === "salvar" ? "Salvar" : "Postar"}</>}
      </span>
    </button>
  );
}

/* ------------------------------------------------------------------ a prévia */

/** Um canvas com a peça parada. `pixels` = pixels por ponto da peça. */
function Quadro({ pedido, formato, tela, pixels, className, style }: { pedido: Pedido; formato: FormatoDaPeca; tela: string; pixels: number; className?: string; style?: CSSProperties }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { motor, dados, estado } = pedido;
  useEffect(() => {
    const c = ref.current!, m = medidaDaPeca(formato), p: Peca = { motor, dados, estado, tela, formato };
    let vivo = true;
    c.width = Math.round(m.largura * pixels);
    c.height = Math.round(m.altura * pixels);
    const pintar = () => {
      const ctx = vivo ? c.getContext("2d", { alpha: false }) : null;
      if (!ctx) return;
      ctx.setTransform(pixels, 0, 0, pixels, 0, 0);
      try { desenharParada(ctx, p, m); } catch { /* o motor falhou neste quadro: fica o que está */ }
    };
    pintar();
    void motor.preparar([tela], dados).then(pintar, () => undefined); // as imagens que ainda faltavam
    return () => { vivo = false; };
  }, [motor, dados, estado, tela, formato, pixels]);
  useEffect(() => { const c = ref.current; return () => { if (c) c.width = c.height = 0; }; }, []); // o iPhone tem um teto somado pra todos os canvas
  return <canvas ref={ref} aria-hidden className={`block ${className ?? ""}`} style={{ background: CREME, ...style }} />;
}

/** pixels da prévia do vídeo por pixel do arquivo */
const METADE = 0.5;
/** o vídeo respira no fim antes de recomeçar */
const PAUSA_DO_LACO = 0.9;

/** O vídeo tocando em laço, quadro a quadro como ele sai no arquivo. */
function Tocando({ pedido, parada, style }: { pedido: Pedido; parada: boolean; style?: CSSProperties }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const tempo = useRef(0);
  const { motor, dados, estado, tela, formato } = pedido, lista = pedido.telas.join(","), m = medidaDaPeca(formato);
  const [chegaram, setChegaram] = useState("");
  useEffect(() => {
    let vivo = true;
    void motor.preparar(lista.split(","), dados).catch(() => undefined).then(() => { if (vivo) setChegaram(lista); });
    return () => { vivo = false; };
  }, [motor, dados, lista]);
  // roteiro novo = relógio do zero e nada desenhado ainda (também quando as imagens que faltavam chegam)
  const roteiro = useMemo(() => { tempo.current = 0; return roteiroDoVideo({ motor, dados, estado, tela, formato }, lista.split(",")); }, [motor, dados, estado, tela, formato, lista, chegaram]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const ctx = ref.current?.getContext("2d", { alpha: false });
    if (!ctx) return;
    let quadro = 0, antes = 0;
    const andar = (agora: number) => {
      if (antes) tempo.current = (tempo.current + Math.min(0.1, (agora - antes) / 1000)) % (roteiro.duracao + PAUSA_DO_LACO);
      antes = agora;
      // parada (o vídeo está saindo): o fim, com tudo no lugar, e a placa livre pro arquivo
      const t = parada ? roteiro.duracao : Math.min(roteiro.duracao, Math.floor(tempo.current * 30) / 30);
      try { roteiro.desenhar(ctx, t, METADE); } catch { return; }
      if (!parada && chegaram === lista) quadro = requestAnimationFrame(andar);
    };
    quadro = requestAnimationFrame(andar);
    return () => cancelAnimationFrame(quadro);
  }, [roteiro, parada, chegaram, lista]);
  useEffect(() => { const c = ref.current; return () => { if (c) c.width = c.height = 0; }; }, []);
  return <canvas ref={ref} aria-hidden width={Math.round(m.largura * ESCALA * METADE)} height={Math.round(m.altura * ESCALA * METADE)} className="block" style={{ background: CREME, ...style }} />;
}

/** A peça na proporção certa, do maior tamanho que couber. No papel de parede, com o relógio do aparelho por cima (só na prévia). */
function Moldura({ pedido, largura, reduzir, parada, rotulo, tela, children }: { pedido: Pedido; largura: number; reduzir: boolean; parada: boolean; rotulo: string; tela?: TelaDaRetro; children?: ReactNode }) {
  const { formato, midia } = pedido, m = medidaDaPeca(formato);
  const inteiro: CSSProperties = { width: "100%", height: "100%", borderRadius: formato === "papel" ? 26 : 16 };
  return (
    <div role="img" aria-label={`Prévia. ${rotulo}`} className="relative" style={{ height: "100%", maxHeight: Math.floor((largura * m.altura) / m.largura), aspectRatio: `${m.largura} / ${m.altura}`, borderRadius: inteiro.borderRadius, boxShadow: "0 2px 4px rgba(42,40,46,.10), 0 14px 34px rgba(42,40,46,.16)", animation: reduzir ? undefined : "fpTroca .24s ease-out backwards" }} data-testid="retro-folha-previa">
      {ehVideo(midia) && !reduzir
        ? <Tocando pedido={pedido} parada={parada} style={inteiro} />
        : <Quadro pedido={pedido} formato={formato} tela={pedido.tela} pixels={2} style={inteiro} />}
      {formato === "papel" && <Relogio altura={m.altura} cor={tela?.tom === "escuro" ? CREME : TINTA} />}
      {children}
    </div>
  );
}

/** A tela bloqueada de mentira: mostra que a prateleira deixa lugar pro relógio. */
function Relogio({ altura, cor }: { altura: number; cor: string }) {
  const agora = new Date();
  const dia = agora.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" }).replace("-feira", "");
  return (
    <svg aria-hidden viewBox={`0 0 430 ${altura}`} className="absolute inset-0 w-full h-full pointer-events-none" style={{ color: cor }} data-testid="retro-folha-relogio">
      <g fill="currentColor" textAnchor="middle" fontFamily="Inter, system-ui, sans-serif">
        <text x={215} y={112} fontSize={21} fontWeight={600} opacity={0.8}>{dia}</text>
        <text x={215} y={204} fontSize={96} fontWeight={600} letterSpacing={-3} opacity={0.88}>{agora.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</text>
        <circle cx={72} cy={altura - 78} r={25} opacity={0.13} /><circle cx={358} cy={altura - 78} r={25} opacity={0.13} />
      </g>
    </svg>
  );
}

/** As imagens do carrossel lado a lado, com a próxima aparecendo na beirada. */
function Carrossel({ pedido, largura, margem, reduzir }: { pedido: Pedido; largura: number; margem: number; reduzir: boolean }) {
  const m = medidaDaPeca("feed");
  return (
    <div className="h-full flex overflow-x-auto snap-x snap-mandatory" style={{ width: largura, margin: `0 -${margem}px`, gap: 10, padding: "0 13%", scrollbarWidth: "none", animation: reduzir ? undefined : "fpTroca .24s ease-out backwards" }} data-testid="retro-folha-previa">
      {pedido.telas.map((t) => (
        <div key={t} className="shrink-0 snap-center h-full grid place-items-center">
          <Quadro pedido={pedido} formato="feed" tela={t} pixels={1.5} style={{ height: "100%", maxHeight: Math.floor((largura * 0.74 * m.altura) / m.largura), aspectRatio: `${m.largura} / ${m.altura}`, borderRadius: 14 }} />
        </div>
      ))}
    </div>
  );
}
