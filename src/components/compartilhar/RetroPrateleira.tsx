import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { useReducedMotion } from "framer-motion";
import { ArrowRight, Dices, Download, Share } from "lucide-react";
import { toast } from "sonner";
import { useFaixaDoRelogioTransparente } from "@/components/app/faixaDoRelogio";
import { Switch } from "@/components/ui/switch";
import { useAuthOpcional } from "@/hooks/use-auth";
import { trackEvent, trackEventBeacon } from "@/lib/analytics";
import { pedirAvaliacaoDepoisDaRetro } from "@/lib/avaliacao";
import type { Leitor } from "@/lib/retrospectiva";
import { aplicarBarraDeStatus } from "@/lib/status-bar";
import { carregarMotor, comPrazo, PRAZO_DO_PREPARO_MS, type CargaDoMotor, type MotorVivo } from "./prateleira/carregar-motor";
import {
  ALVO_DO_DEDO, alturaDaGrade, alturaDoPe, alturaDoBora, baseDoPe, destinoDoProximoPasso, destinoDoToque, escolhaComRota, escolhasDe2027, geometriaDaCasca,
  guardarEscolhasDe2027, jeitoDasEscolhas, LIMITE_DO_TOQUE_MS, peDaTela, sorteioDe2027, ZONA_DE_VOLTAR, ZONA_DE_VOLTAR_NA_ESCOLHA, type Geometria,
} from "./prateleira/casca";
import { FUNDO_DA_PRATELEIRA } from "./prateleira/chave";
import { DEU_CERTO, type DesejoDaRetro, type Formato, type ResultadoDaFolha, type TelaDaRetro } from "./prateleira/contrato";
import { montarDadosDaPrateleira } from "./prateleira/montar-dados";
import { ANTES_DA_QUEDA_MS, Projetor, type Avisos, type Como } from "./prateleira/projetor";
import type { DadosDaPrateleira, EstadoDaPrateleira, MesDaPrateleira } from "./prateleira/tipos";
import { capitalizar, nomeDoMes } from "./textos";

/**
 * A RETROSPECTIVA PRATELEIRA NA TELA (22/12, atrás da chave de prateleira/chave.ts, ligada em 23/12).
 *
 * Um objeto animado por tela, desenhado num canvas só pelo motor (prateleira/contrato.ts; o embutido ou um mais novo que
 * veio do site, prateleira/carregar-motor.ts). Aqui mora o resto:
 *  · os gestos dos Stories: toque no terço esquerdo volta, no resto avança, SEGURAR pausa, deslizar pra baixo fecha,
 *    setas e Esc no computador;
 *  · as barrinhas, o X e os botões, em HTML por cima, fora da área do motor em qualquer tela (prateleira/casca.ts);
 *  · o RESUMO é a chegada: não passa sozinho, e tem à vista Salvar e Postar do mesmo tamanho, o interruptor "Mostrar
 *    valores em R$" (desligado, vale só nesta abertura) e, em dezembro, um menor pro que ainda vem: "Ver meu 2026" (quem
 *    usou 2 meses ou mais; a do ano passa sozinha pra "meu2027") ou "Montar meu 2027";
 *  · a tela "meu2027" (só dezembro): a pessoa toca nas figuras, ou em "Sortear", e cada coisa cai na prateleira; depois,
 *    "Bora começar?";
 *  · a folha de postar (prateleira/folha.ts), que abre em qualquer tela;
 *  · a nota da loja, só DEPOIS de fechar e só pra quem chegou ao fim (lib/avaliacao.ts).
 *
 * Abre fria pela notificação: os dados do mês chegam depois da primeira pintura. A abertura segura a sequência até eles
 * chegarem, e o que mudar depois entra sem recomeçar nada (o mesmo conteúdo é o mesmo objeto).
 *
 * Sem dado no mês, com o botão de emergência do site ligado, ou se nem o motor embutido desenhar: `reserva`, a
 * retrospectiva de hoje.
 *
 * Eventos: os de hoje, com `versao: "prateleira"`. Nenhum texto da pessoa em evento: só ids de tela e números.
 */

const VERSAO = "prateleira";
/** as cores do desenho: a tinta das letras, o creme das paredes claras e o fio que costura tudo */
const TINTA = "#2A282E", CREME = "#FBF4E8", FIO = "#D42A80";
const FECHA_MS = 220;
/** o botão que nasce no lugar do que ela acabou de apertar só vale depois disto: antes, é o 2º toque de quem apertou duas vezes */
const TOQUE_REPETIDO_MS = 800;
/** o X da folha de postar fica em cima do X da retrospectiva: o 2º toque nele não pode fechar tudo, nem passar de tela */
const DEPOIS_DA_FOLHA_MS = 500;
/** com o store ainda carregando e nenhum dado do mês: depois disto, a de hoje */
const DESISTE_MS = 8000;
/** escolha guardada de outra abertura: o motor desenha o objeto já no lugar */
const JA_ESTAVA = -1_000_000;
/** no "Sortear", entre a queda de uma coisa e a da seguinte */
const ENTRE_QUEDAS_MS = 420;
/** a letra do pé não encolhe pra menos disto (a do aparelho já está enorme quando chega aqui) */
const LETRA_MINIMA = 0.4;
/** Tamanho de letra do pé, que encolhe junto com os outros (`letra`, no Palco); `data-cabe` marca o texto que é medido. */
const emLetra = (px: number) => `calc(${px}px * var(--letra, 1))`;
const CABE = "min-w-0 overflow-hidden whitespace-nowrap";

interface Props {
  ler: Leitor;
  ano: number;
  mesIdx: number;
  /** o store ainda está carregando (aberta fria): espera antes de dizer que o mês não tem nada */
  chegando?: boolean;
  onClose: () => void;
  /** a retrospectiva de hoje */
  reserva: ReactNode;
  /** leva pra rota de um módulo. Sem isto, só fecha. */
  onProximoPasso?: (rota: string) => void;
  /** Só testes/dev: o relógio. */
  agora?: Date;
}

/**
 * O store muda com a tela aberta (sincronização, a marca "abriu a nova"). Enquanto a conta está chegando, refaz: com o
 * MESMO conteúdo, o MESMO objeto. Depois que ela chegou e há dados, eles valem até fechar: a conta custa até 0,5 s num
 * aparelho fraco com o ano cheio, e a pessoa já está vendo.
 */
function useDadosDaPrateleira(ler: Leitor, ano: number, mesIdx: number, agora: Date | undefined, nomeDaConta: unknown, chegando: boolean): DadosDaPrateleira | null {
  const ultima = useRef<{ json: string; d: DadosDaPrateleira } | null>(null);
  /** o mês que já fechou a conta */
  const fechado = useRef("");
  return useMemo(() => {
    const mes = `${ano}-${mesIdx}`;
    if (fechado.current === mes && ultima.current) return ultima.current.d;
    let d: DadosDaPrateleira | null = null;
    try { d = montarDadosDaPrateleira(ler, { ano, mesIdx, agora, metadados: { full_name: nomeDaConta } }); } catch { /* registro torto na conta: vale o que já tinha */ }
    if (!d) return ultima.current?.d ?? null;
    const json = JSON.stringify(d);
    if (ultima.current?.json !== json) ultima.current = { json, d };
    if (!chegando) fechado.current = mes;
    return ultima.current.d;
  }, [ler, ano, mesIdx, agora, nomeDaConta, chegando]);
}

export default function RetroPrateleira({ ler, ano, mesIdx, chegando = false, onClose, reserva, onProximoPasso, agora }: Props) {
  const usuario = useAuthOpcional()?.user;
  const dados = useDadosDaPrateleira(ler, ano, mesIdx, agora, usuario?.user_metadata?.full_name, chegando);
  const [carga, setCarga] = useState<CargaDoMotor | null>(null);
  const [quebrou, setQuebrou] = useState(false);
  const [cansou, setCansou] = useState(false);
  const aoQuebrar = useCallback(() => setQuebrou(true), []);
  useEffect(() => {
    let vivo = true;
    void carregarMotor().then((c) => { if (vivo) setCarga(c); });
    return () => { vivo = false; };
  }, []);
  const esperandoDados = chegando && !dados;
  useEffect(() => {
    if (!esperandoDados) return;
    const t = window.setTimeout(() => setCansou(true), DESISTE_MS);
    return () => window.clearTimeout(t);
  }, [esperandoDados]);

  // a escolha entre a prateleira e a de hoje vale a abertura inteira: dado que chega tarde não troca a tela no meio
  const escolha = useRef<"prateleira" | "hoje" | null>(null);
  if (!escolha.current && carga) {
    if (carga.desligada) escolha.current = "hoje";
    else if (dados) escolha.current = "prateleira";
    else if (!chegando || cansou) escolha.current = "hoje";
  }
  if (quebrou || escolha.current === "hoje") return <>{reserva}</>;
  if (!escolha.current || !dados || !carga) return <Espera onClose={onClose} />;
  return <Prateleira dados={dados} motor={carga.motor} chegando={chegando} conta={usuario?.id ?? null} onClose={onClose} onProximoPasso={onProximoPasso} onQuebrou={aoQuebrar} />;
}

/** A espera do motor e das imagens (curta), já na parede da primeira tela e com o X: ninguém fica preso nela. */
function Espera({ onClose }: { onClose: () => void }) {
  useFaixaDoRelogioTransparente(true);
  return (
    <div className="fixed inset-0 z-[400]" style={{ background: FUNDO_DA_PRATELEIRA }} aria-busy="true" data-testid="retro-prateleira-espera">
      <BotaoFechar topo="calc(var(--app-safe-top, 0px) + 9px)" cor={TINTA} onClick={onClose} />
    </div>
  );
}

function BotaoFechar({ topo, cor, onClick }: { topo: number | string; cor: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label="Fechar" className="absolute grid place-items-center" style={{ right: 4, top: topo, width: ALVO_DO_DEDO, height: ALVO_DO_DEDO, border: 0, background: "none", padding: 0, color: cor, opacity: 0.7, zIndex: 4 }} data-testid="retro-fechar">
      <svg viewBox="0 0 16 16" aria-hidden width={15} height={15}><path d="M2 2l12 12M14 2L2 14" stroke="currentColor" strokeWidth={2} strokeLinecap="round" fill="none" /></svg>
    </button>
  );
}

/* ------------------------------------------------------------------------- *
 * O roteiro da pessoa e o que ela escolheu; a tela em si é o Palco
 * ------------------------------------------------------------------------- */

interface PropsDaPrateleira { dados: DadosDaPrateleira; motor: MotorVivo; chegando: boolean; conta: string | null; onClose: () => void; onProximoPasso?: (rota: string) => void; onQuebrou: () => void }

const NENHUMA: ReadonlySet<string> = new Set();
/**
 * As imagens, tela por tela. A retrospectiva abre com as da 1ª tela; as da 2ª vêm junto e as outras em seguida, na ordem
 * em que a pessoa vai ver. Quem pula na frente fura a fila (`pedir`). A "meu2027" tem a figura de todas as opções: só
 * quando a pessoa chega na tela antes dela.
 */
function useImagens(motor: MotorVivo, dados: DadosDaPrateleira, ids: string): { aberta: boolean; prontas: ReadonlySet<string>; pedir: (id: string) => Promise<void> } {
  const [aberta, setAberta] = useState(false);
  /** de quem são: com outro motor ou outros dados, as de antes não contam (a mesma tela pode ter outros objetos) */
  const [chegaram, setChegaram] = useState<{ de: unknown; ids: ReadonlySet<string> }>({ de: null, ids: NENHUMA });
  const pedir = useMemo(() => {
    const pedidas = new Map<string, Promise<void>>();
    const eu = (id: string): Promise<void> => {
      const ja = pedidas.get(id);
      if (ja) return ja;
      const p = (async () => {
        try { await motor.preparar([id], dados); } catch { /* o motor desenha o que tiver */ }
        setChegaram((c) => ({ de: eu, ids: new Set(c.de === eu ? c.ids : NENHUMA).add(id) }));
      })();
      pedidas.set(id, p);
      return p;
    };
    return eu;
  }, [motor, dados]);
  useEffect(() => {
    if (!ids) return;
    let vivo = true;
    const lista = ids.split(",");
    void (async () => {
      const primeira = pedir(lista[0]);
      if (lista[1]) void pedir(lista[1]);
      try { await comPrazo(primeira, PRAZO_DO_PREPARO_MS + 500); } catch { /* começa sem esperar mais */ }
      if (vivo) setAberta(true);
      for (const id of lista.slice(1)) if (vivo && id !== "meu2027") await pedir(id);
    })();
    return () => { vivo = false; };
  }, [pedir, ids]);
  return { aberta, prontas: chegaram.de === pedir ? chegaram.ids : NENHUMA, pedir };
}

function Prateleira(p: PropsDaPrateleira) {
  const { dados, motor, conta, onQuebrou } = p;
  /** sobe quando o motor do site cai: o embutido pode ter outro roteiro */
  const [rodada, setRodada] = useState(0);
  useEffect(() => motor.aoTrocar(() => setRodada((n) => n + 1)), [motor]);
  const desejos = useMemo(() => { try { return motor.desejos(); } catch { return []; } }, [motor, rodada]); // eslint-disable-line react-hooks/exhaustive-deps

  const [estado, setEstado] = useState<EstadoDaPrateleira>(() => {
    const escolhas = escolhasDe2027(conta, desejos, motor.MAX_DESEJOS);
    return { frase: {}, escolhas, escolhidoEm: Object.fromEntries(escolhas.map((id) => [id, JA_ESTAVA])) };
  });
  const mudarEstado = useCallback((q: Partial<EstadoDaPrateleira>) => setEstado((e) => ({ ...e, ...q })), []);

  // sem o motor do site E sem o embutido não há tela: quem abriu mostra a de hoje
  const telas = useMemo(() => { try { return motor.roteiro(dados, estado); } catch { return []; } }, [motor, dados, estado, rodada]); // eslint-disable-line react-hooks/exhaustive-deps
  const semTelas = telas.length === 0;
  useEffect(() => { if (semTelas) onQuebrou(); }, [semTelas, onQuebrou]);

  const { aberta, prontas, pedir } = useImagens(motor, dados, telas.map((t) => t.id).join(","));

  if (semTelas || !aberta) return <Espera onClose={p.onClose} />;
  return <Palco {...p} telas={telas} prontas={prontas} pedirImagens={pedir} desejos={desejos} estado={estado} mudarEstado={mudarEstado} />;
}

/** Quantas áreas a pessoa tem no mês (pro evento: a sequência muda conforme isto). */
const areasDoMes = (m: MesDaPrateleira): number =>
  [m.financas, m.rotina?.diasComHabito.length, m.treino, m.agua, m.leitura, m.foco, m.dieta, m.sono, m.ritual].filter(Boolean).length;

/* ------------------------------------------------------------------------- *
 * O palco: canvas, dedo, barras e botões
 * ------------------------------------------------------------------------- */

const Folha = lazy(() => import("./prateleira/folha"));

interface PropsDoPalco extends PropsDaPrateleira { telas: TelaDaRetro[]; prontas: ReadonlySet<string>; pedirImagens: (id: string) => Promise<void>; desejos: DesejoDaRetro[]; estado: EstadoDaPrateleira; mudarEstado: (p: Partial<EstadoDaPrateleira>) => void }

function Palco({ dados, motor, chegando, conta, onClose, onProximoPasso, onQuebrou, telas, prontas, pedirImagens, desejos, estado, mudarEstado }: PropsDoPalco) {
  const MES = nomeDoMes(dados.mes.mesIdx);
  const doMes = useMemo(() => ({ mes: MES, month: capitalizar(MES), versao: VERSAO }), [MES]);
  const reduzir = !!useReducedMotion();
  const raiz = useRef<HTMLDivElement>(null);
  const sondaTopo = useRef<HTMLDivElement>(null);
  const sondaBase = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const barras = useRef<HTMLDivElement>(null);
  const projetor = useRef<Projetor | null>(null);

  const [medida, setMedida] = useState({ largura: 390, altura: 844, seguroTopo: 0, seguroBase: 0 });
  const geo = useMemo(() => geometriaDaCasca(medida), [medida]);
  const [id, setId] = useState(telas[0].id);
  const [folha, setFolha] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [segurando, setSegurando] = useState(false);
  const [oculto, setOculto] = useState(false);
  const [fechando, setFechando] = useState(false);
  /** "meu2027": já salvou, postou ou disse "agora não" */
  const [bora, setBora] = useState(false);

  const k = Math.max(0, telas.findIndex((t) => t.id === id));
  const tela = telas[k], ultima = k === telas.length - 1;
  /** só o que o motor de agora conhece: o do site pode ter saído de cena com uma escolha que o embutido não tem */
  const escolhas = useMemo(() => (estado.escolhas ?? []).filter((e) => desejos.some((d) => d.id === e)), [estado.escolhas, desejos]);
  const pe = peDaTela(telas, k), escolhendo = pe.tipo === "escolhas";
  const claro = tela.tom === "claro";
  const tinta = claro ? TINTA : CREME;
  const parado = segurando || oculto || fechando || salvando || !!folha;

  /* ---------------- até onde a pessoa foi ---------------- */
  const vistas = useRef(new Set<string>());
  const fim = useRef({ telas, escolhas: 0, sorteios: 0, como: null as string | null });
  fim.current.telas = telas;
  fim.current.escolhas = estado.escolhas?.length ?? 0;
  /** o resumo é a chegada; a "meu2027", depois dele, é um passo a mais */
  const chegouAoFim = useCallback(() => vistas.current.has("resumo") || vistas.current.has(fim.current.telas[fim.current.telas.length - 1].id), []);
  const contarTela = useCallback((qual: string, como: Como) => {
    if (vistas.current.has(qual)) return;
    vistas.current.add(qual);
    const lista = fim.current.telas;
    trackEvent("wrapped_tela", { ...doMes, i: lista.findIndex((t) => t.id === qual), id: qual, total: lista.length, como });
  }, [doMes]);

  /* ---------------- o projetor ---------------- */
  const cena = useMemo(() => ({ motor, dados, estado, telas, geo, reduzir, chegando, prontas }), [motor, dados, estado, telas, geo, reduzir, chegando, prontas]);
  // a tela de agora fura a fila das imagens, e a seguinte vem logo atrás
  useEffect(() => { void pedirImagens(tela.id); if (telas[k + 1]) void pedirImagens(telas[k + 1].id); }, [pedirImagens, tela.id, telas, k]);
  const avisos = useRef<Avisos>(null!);
  avisos.current = {
    trocou({ id: nova, como, deId, deK }) {
      if (como === "auto") trackEvent("wrapped_auto_avancou", { ...doMes, de: deId, i: deK });
      contarTela(nova, como);
      setId(nova);
      setBora(false);
    },
    quebrou: () => onQuebrou(),
  };
  const cenaInicial = useRef(cena);
  useLayoutEffect(() => {
    const novo = new Projetor(canvas.current!, barras.current!, cenaInicial.current, { trocou: (t) => avisos.current.trocou(t), quebrou: (e) => avisos.current.quebrou(e) });
    projetor.current = novo;
    return () => { projetor.current = null; novo.desligar(); };
  }, []);
  useLayoutEffect(() => { projetor.current?.mudar(cena); }, [cena]);
  useEffect(() => {
    if (parado) projetor.current?.parar();
    else projetor.current?.andar();
  }, [parado]);

  // o tamanho da tela e as áreas seguras (a ilha em cima, a barra de gestos embaixo)
  useLayoutEffect(() => {
    const el = raiz.current;
    if (!el) return;
    const medir = () => {
      const nova = { largura: el.clientWidth || window.innerWidth || 390, altura: el.clientHeight || window.innerHeight || 844, seguroTopo: sondaTopo.current?.offsetHeight ?? 0, seguroBase: sondaBase.current?.offsetHeight ?? 0 };
      setMedida((x) => (x.largura === nova.largura && x.altura === nova.altura && x.seguroTopo === nova.seguroTopo && x.seguroBase === nova.seguroBase ? x : nova));
    };
    medir();
    window.addEventListener("resize", medir);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(medir);
    ro?.observe(el);
    return () => { ro?.disconnect(); window.removeEventListener("resize", medir); };
  }, []);

  // a faixa do relógio some (o fundo vai até atrás dela) e o relógio fica escuro ou claro conforme a tela
  useFaixaDoRelogioTransparente(true);
  useEffect(() => { void aplicarBarraDeStatus(claro ? "light" : "dark"); }, [claro]);
  useEffect(() => () => { void aplicarBarraDeStatus(document.documentElement.classList.contains("dark") ? "dark" : "light"); }, []);

  // app no fundo: pausa. No app das lojas também pelo Capacitor (o visibilitychange do WKWebView nem sempre chega)
  useEffect(() => {
    const ver = () => setOculto(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", ver);
    let vivo = true;
    let tirar: (() => void) | null = null;
    void import("@capacitor/app")
      .then(({ App }) => App.addListener("appStateChange", ({ isActive }) => setOculto(!isActive)))
      .then((h) => { if (vivo) tirar = () => { void h.remove(); }; else void h.remove(); })
      .catch(() => { /* sem plugin (web): fica o visibilitychange */ });
    return () => { vivo = false; document.removeEventListener("visibilitychange", ver); tirar?.(); };
  }, []);

  /* ---------------- os eventos de abrir e fechar ---------------- */
  const contouSequencia = useRef(false);
  // 1 por abertura, com a sequência que a pessoa vai ver: na aberta fria, só depois de os dados chegarem (ou de ela seguir sem eles)
  useEffect(() => {
    if (contouSequencia.current || (chegando && k === 0)) return;
    contouSequencia.current = true;
    const f = dados.mes.financas;
    trackEvent("wrapped_cards", { ...doMes, cards: telas.map((t) => t.id).join(","), n: telas.length, areas: areasDoMes(dados.mes), pouco_dado: dados.mes.poucoUso, financas: f ? (f.fechouNoAzul ? "azul" : "neutro") : "sem", motor: motor.quem() });
  }, [chegando, k, telas, dados, motor, doMes]);
  useEffect(() => { contarTela(telas[0].id, "inicio"); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => {
    const { telas: t, escolhas, sorteios, como } = fim.current;
    trackEventBeacon("wrapped_fechou", { ...doMes, vistos: vistas.current.size, total: t.length, chegou_ao_fim: chegouAoFim(), como: como ?? "saiu", motor: motor.quem(), ...(vistas.current.has("meu2027") ? { escolhas, sorteios } : {}) });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------------- fechar e ir embora ---------------- */
  const saindo = useRef(0);
  useEffect(() => () => window.clearTimeout(saindo.current), []);
  const sair = useCallback((como: string, depois: () => void) => {
    if (saindo.current) return;
    fim.current.como = como;
    setFechando(true);
    saindo.current = window.setTimeout(depois, reduzir ? 120 : FECHA_MS);
  }, [reduzir]);
  // a nota da loja é pedida já fora da retrospectiva; quem toca no próximo passo vai fazer algo: não pede
  const fechar = useCallback((como: string) => sair(como, () => { onClose(); pedirAvaliacaoDepoisDaRetro(chegouAoFim()); }), [sair, onClose, chegouAoFim]);
  const irFazer = (destino: string, escolha?: string) => {
    trackEvent("wrapped_proximo_passo", { ...doMes, destino, card: tela.id, ...(escolha ? { escolha } : {}) });
    sair("proximo", () => { if (onProximoPasso) onProximoPasso(destino); else onClose(); });
  };

  /* ---------------- o dedo e as teclas ---------------- */
  const gesto = useRef<{ x: number; y: number; t: number; timer: number; segurou: boolean } | null>(null);
  /** a tela onde o último toque à esquerda deixou; null depois de qualquer outra navegação */
  const esquerdaDeixouEm = useRef<string | null>(null);
  const irPara = (alvo: number, como: Como) => { esquerdaDeixouEm.current = null; projetor.current?.irPara(alvo, como); };
  /**
   * Toque duplo: o 2º toque cai no botão que acabou de aparecer no mesmo lugar (o "Agora não" da "meu2027", o "Postar" do
   * ano, o "Fechar" do "Bora começar?"). No relógio de verdade: o do projetor para enquanto as imagens não chegam.
   */
  const apareceuEm = useRef(0);
  useLayoutEffect(() => { apareceuEm.current = performance.now(); }, [id, bora]);
  const acabouDeChegar = (folga = ANTES_DA_QUEDA_MS) => performance.now() - apareceuEm.current < folga;
  const seJaLeu = (faz: () => void) => { if (!acabouDeChegar(TOQUE_REPETIDO_MS)) faz(); };
  const folhaFechouEm = useRef(-Infinity);
  const aoApertar = (e: ReactPointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const g = { x: e.clientX, y: e.clientY, t: performance.now(), timer: 0, segurou: false };
    g.timer = window.setTimeout(() => {
      g.segurou = true;
      if (!escolhendo) trackEvent("wrapped_pausou", { ...doMes, card: tela.id, i: k });
    }, LIMITE_DO_TOQUE_MS);
    gesto.current = g;
    setSegurando(true);
  };
  const aoSoltar = (e: ReactPointerEvent) => {
    const g = gesto.current;
    gesto.current = null;
    setSegurando(false);
    if (!g) return;
    window.clearTimeout(g.timer);
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (dy > 90 && dy > Math.abs(dx) * 1.5) { fechar("deslizou"); return; }
    // segurou (já pausou) ou arrastou: não é toque
    if (g.segurou || performance.now() - g.t >= LIMITE_DO_TOQUE_MS || Math.hypot(dx, dy) > 24) return;
    if (performance.now() - folhaFechouEm.current < DEPOIS_DA_FOLHA_MS) return;
    const caixa = e.currentTarget.getBoundingClientRect();
    const xRelativo = caixa.width > 0 ? (g.x - caixa.left) / caixa.width : 1;
    const voltando = xRelativo < (escolhendo ? ZONA_DE_VOLTAR_NA_ESCOLHA : ZONA_DE_VOLTAR);
    const alvo = destinoDoToque({ k, total: telas.length, ms: projetor.current?.instante ?? 0, xRelativo, seguido: esquerdaDeixouEm.current === tela.id, escolhendo });
    if (!voltando && alvo === k) return; // última tela, ou o meio da "meu2027": o toque não faz nada
    irPara(alvo, "toque");
    if (voltando) esquerdaDeixouEm.current = telas[alvo].id;
  };
  const aoCancelar = () => {
    if (gesto.current) window.clearTimeout(gesto.current.timer);
    gesto.current = null;
    setSegurando(false);
  };
  const teclas = useRef<(e: KeyboardEvent) => void>(() => undefined);
  teclas.current = (e) => {
    if (folha) return; // com a folha aberta, Esc e voltar são dela
    if (e.key === "Escape") fechar("esc");
    else if (e.key === "ArrowRight" && !ultima) irPara(k + 1, "tecla");
    else if (e.key === "ArrowLeft") irPara(k - 1, "tecla");
  };
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => teclas.current(e);
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, []);

  /* ---------------- salvar e postar ---------------- */
  // a folha é outro pedaço do app: chega antes do toque, pra Salvar responder na hora
  useEffect(() => { if (k > 0) void import("./prateleira/folha").catch(() => undefined); }, [k]);
  const contarResultado = (r: ResultadoDaFolha, origem: string) => {
    trackEvent("wrapped_share", { ...doMes, card: tela.id, acao: r.acao, midia: r.midia, resultado: r.resultado, valores: !!estado.valores, origem, motor: motor.quem(), ...(escolhendo ? { escolhas: escolhas.join(","), jeito: jeitoDasEscolhas(escolhas, sorteio) } : {}) });
    if (escolhendo && DEU_CERTO.has(r.resultado)) setBora(true);
  };
  const abrirFolha = (origem: string) => {
    // no ano, o "Postar" nasce no lugar do "Ver meu 2026"
    if (fechando || salvando || acabouDeChegar(tela.id === "ano" ? TOQUE_REPETIDO_MS : undefined)) return;
    trackEvent("wrapped_compartilhar_aberto", { ...doMes, card: tela.id, i: k, origem });
    setFolha(origem);
  };
  const salvar = async (formato: Formato, origem: string) => {
    if (fechando || salvando) return;
    setSalvando(true);
    try {
      const { salvarAgora } = await import("./prateleira/folha");
      const r = await salvarAgora({ motor, dados, tela: tela.id, estado, formato });
      contarResultado(r, origem);
      if (r.resultado === "failed") toast.error("Não deu pra salvar agora. Tenta de novo.");
    } catch {
      toast.error("Não deu pra salvar agora. Tenta de novo.");
    } finally {
      setSalvando(false);
    }
  };
  const mostrarValores = (ligado: boolean) => {
    trackEvent("wrapped_valores", { ...doMes, ligado });
    mudarEstado({ valores: ligado });
  };

  /* ---------------- meu2027 ---------------- */
  /** o que o último "Sortear" pôs na prateleira */
  const [sorteio, setSorteio] = useState(() => sorteioDe2027(conta));
  const temSorteio = useMemo(() => desejos.length > 0 && motor.sortear({ fora: [] }).length > 0, [motor, desejos]);
  const sortear = () => {
    const novas = motor.sortear({ fora: [...new Set([...sorteio, ...escolhas])] });
    if (!novas.length) return;
    const agora = projetor.current?.instante ?? 0;
    mudarEstado({ escolhas: novas, escolhidoEm: Object.fromEntries(novas.map((x, i) => [x, reduzir ? JA_ESTAVA : agora + i * ENTRE_QUEDAS_MS])) });
    fim.current.sorteios++;
    setSorteio(novas);
    guardarEscolhasDe2027(conta, novas, novas);
  };
  const escolher = (qual: string) => {
    const tirar = escolhas.includes(qual);
    if (!tirar && escolhas.length >= motor.MAX_DESEJOS) return;
    const novas = tirar ? escolhas.filter((x) => x !== qual) : [...escolhas, qual];
    const { [qual]: _, ...outros } = estado.escolhidoEm ?? {};
    mudarEstado({ escolhas: novas, escolhidoEm: tirar ? outros : { ...outros, [qual]: reduzir ? JA_ESTAVA : projetor.current?.instante ?? 0 } });
    guardarEscolhasDe2027(conta, novas, sorteio);
  };

  /* ---------------- a letra dos botões ---------------- */
  // o Android aumenta a letra do app junto com a do sistema, e o motor do site pode mandar um rótulo mais comprido: se um
  // texto não cabe na caixa dele, o pé inteiro encolhe junto, e os dois botões continuam iguais
  const caixaDoPe = useRef<HTMLDivElement>(null);
  const [letra, setLetra] = useState(1);
  const comEscolha = escolhas.length > 0;
  useLayoutEffect(() => {
    let cabe = 1;
    caixaDoPe.current?.querySelectorAll("[data-cabe]").forEach((e) => { if (e.scrollWidth > e.clientWidth) cabe = Math.min(cabe, e.clientWidth / e.scrollWidth); });
    if (cabe < 1 && letra > LETRA_MINIMA) setLetra(letra * cabe * 0.99);
  }, [pe.tipo, bora, comEscolha, salvando, geo, desejos, letra]);

  const textos = useMemo(() => { try { return motor.textos(dados, tela.id, estado); } catch { return { frase: "", linha: null, opcoes: 1 }; } }, [motor, dados, tela.id, estado]);
  const anoQueVem = dados.mes.ano + 1;
  const entrada = reduzir ? undefined : "rpEntra .32s ease-out both";

  return (
    <div
      ref={raiz}
      role="dialog"
      aria-modal="true"
      aria-label={`Retrospectiva de ${MES}`}
      data-testid="retro-prateleira"
      data-tela-atual={tela.id}
      data-tela-i={k}
      data-telas={telas.length}
      data-pausado={parado ? "sim" : "nao"}
      data-motor={motor.quem()}
      className="fixed inset-0 z-[400] overflow-hidden select-none"
      style={{ background: tela.fundo, WebkitTouchCallout: "none", opacity: fechando ? 0 : 1, transition: `opacity ${reduzir ? 120 : FECHA_MS}ms ease-out, background-color .3s`, pointerEvents: fechando ? "none" : undefined } as CSSProperties}
    >
      {/* o vidro da faixa do relógio (index.css) borrava as barrinhas e a beira da coluna. E o "Imagem salva" do app nascia
          por cima do próximo toque (embaixo, "Montar meu 2027"; com a Home nova, em cima, o X): fica logo acima dos botões */}
      <style>{`@keyframes rpEntra{from{opacity:0;transform:translate3d(0,8px,0)}to{opacity:1;transform:none}}
.app-safe-top-guard{-webkit-backdrop-filter:none!important;backdrop-filter:none!important}
[data-sonner-toaster]{top:auto!important;bottom:${baseDoPe(geo, pe) + (bora ? alturaDoBora(geo) : alturaDoPe(geo, pe)) + 8}px!important}
[data-sonner-toaster] [data-sonner-toast]{top:auto!important;bottom:0!important}`}</style>
      <div ref={sondaTopo} aria-hidden style={{ position: "absolute", top: 0, left: 0, width: 1, height: "var(--app-safe-top)", visibility: "hidden", pointerEvents: "none" }} />
      <div ref={sondaBase} aria-hidden style={{ position: "absolute", bottom: 0, left: 0, width: 1, height: "var(--app-safe-bottom)", visibility: "hidden", pointerEvents: "none" }} />

      <div className="absolute inset-y-0 overflow-hidden" style={{ left: Math.round((medida.largura - geo.coluna) / 2), width: geo.coluna }} data-testid="retro-prateleira-coluna">
        <canvas ref={canvas} aria-hidden className="absolute inset-0 block" style={{ width: geo.coluna, height: geo.altura }} />
        <p className="sr-only" aria-live="polite" data-testid="retro-rotulo">{[textos.frase, textos.linha].filter(Boolean).join(". ")} · {k + 1} de {telas.length}</p>

        {/* o dedo: a tela inteira; X, botões e opções ficam por cima */}
        <div className="absolute inset-0" style={{ zIndex: 2, touchAction: "none", WebkitTapHighlightColor: "transparent" }} onPointerDown={aoApertar} onPointerUp={aoSoltar} onPointerCancel={aoCancelar} onPointerLeave={aoCancelar} onContextMenu={(e) => e.preventDefault()} data-testid="retro-toque" />

        <div ref={barras} aria-hidden className="absolute flex pointer-events-none" style={{ left: 14, right: 14, top: geo.barrasTopo, gap: 4, zIndex: 3 }} data-testid="retro-barras">
          {telas.map((t) => (
            <i key={t.id} className="flex-1 overflow-hidden" style={{ height: 3, borderRadius: 2, background: claro ? "rgba(30,27,46,.14)" : "rgba(255,246,233,.2)", transition: "background-color .2s" }}>
              <b className="block h-full" style={{ background: tinta, transformOrigin: "0 50%", transition: "background-color .2s" }} />
            </i>
          ))}
        </div>
        <BotaoFechar topo={geo.barrasTopo + 3} cor={tinta} onClick={() => { if (performance.now() - folhaFechouEm.current >= DEPOIS_DA_FOLHA_MS) fechar("x"); }} />

        {pe.tipo !== "nada" && (
          <div
            key={pe.tipo}
            ref={caixaDoPe}
            className={`absolute left-0 right-0 flex flex-col items-center justify-end ${pe.tipo === "postar" ? "pointer-events-none" : ""}`}
            style={{ bottom: baseDoPe(geo, pe), height: alturaDoPe(geo, pe), zIndex: 4, animation: entrada, "--letra": letra } as CSSProperties}
            data-testid="retro-pe"
          >
            {pe.tipo === "postar" && <Pilula geo={geo} claro={claro} onClick={() => abrirFolha("tela")} testid="retro-postar"><Share aria-hidden width={17} height={17} strokeWidth={2.2} /> Postar</Pilula>}

            {pe.tipo === "resumo" && (
              <>
                {pe.valores && (
                  <label className="flex items-center gap-3 max-w-full px-5 cursor-pointer font-semibold" style={{ height: ALVO_DO_DEDO, marginBottom: 4, color: tinta, fontSize: emLetra(15) }}>
                    <span data-cabe="" className={CABE}>Mostrar valores em R$</span>
                    <Switch checked={!!estado.valores} onCheckedChange={mostrarValores} className="data-[state=unchecked]:bg-[#2A282E]/20 data-[state=checked]:bg-[#2A282E] [&>span]:bg-white" data-testid="retro-valores" />
                  </label>
                )}
                <DoisBotoes>
                  <Pilula geo={geo} claro={claro} cheia disabled={salvando} onClick={() => void salvar("story", "resumo")} testid="retro-salvar">{salvando ? "Salvando…" : <><Download aria-hidden width={17} height={17} strokeWidth={2.2} /> Salvar</>}</Pilula>
                  <Pilula geo={geo} claro={claro} cheia disabled={salvando} onClick={() => abrirFolha("resumo")} testid="retro-postar"><Share aria-hidden width={17} height={17} strokeWidth={2.2} /> Postar</Pilula>
                </DoisBotoes>
                {pe.segue && (
                  <button type="button" onClick={() => irPara(k + 1, "botao")} className="inline-flex items-center gap-1.5 rounded-full px-5 font-semibold active:scale-[.97] transition-transform" style={{ maxWidth: LARGURA_DO_PE, height: geo.botaoMenor, marginTop: geo.vao, border: 0, background: claro ? "rgba(42,40,46,.09)" : "rgba(251,244,232,.14)", color: tinta, fontSize: emLetra(15), letterSpacing: "-.01em" }} data-testid={pe.segue === "ano" ? "retro-ver-ano" : "retro-montar"}>
                    <span data-cabe="" className={CABE}>{pe.segue === "ano" ? `Ver meu ${dados.mes.ano}` : `Montar meu ${anoQueVem}`}</span> <ArrowRight aria-hidden width={16} height={16} strokeWidth={2.4} />
                  </button>
                )}
              </>
            )}

            {pe.tipo === "escolhas" && (
              <PeDe2027
                geo={geo}
                claro={claro}
                entrada={entrada}
                ano={anoQueVem}
                motor={motor}
                desejos={desejos}
                escolhas={escolhas}
                onEscolher={escolher}
                onSortear={temSorteio ? sortear : null}
                bora={bora}
                salvando={salvando}
                onPapel={() => void salvar("papel", "meu2027")}
                onPostar={() => abrirFolha("meu2027")}
                onAgoraNao={() => seJaLeu(() => setBora(true))}
                onComecar={(rota, escolha) => seJaLeu(() => irFazer(rota, escolha))}
                onRegistrar={() => seJaLeu(() => irFazer(destinoDoProximoPasso(dados.mes)))}
                onFechar={() => seJaLeu(() => fechar("agora_nao"))}
              />
            )}
          </div>
        )}
      </div>

      {folha && (
        <Suspense fallback={null}>
          <Folha
            motor={motor}
            dados={dados}
            tela={tela.id}
            estado={estado}
            onEstado={mudarEstado}
            origem={folha}
            largura={Math.min(geo.coluna, 520)}
            alturaTela={medida.altura}
            baseSegura={medida.seguroBase}
            reduzir={reduzir}
            onFechar={() => { folhaFechouEm.current = performance.now(); setFolha(null); }}
            onResultado={(r) => contarResultado(r, folha)}
          />
        </Suspense>
      )}
    </div>
  );
}

/** O botão da prateleira: a pílula cheia, em tinta no fundo claro e em creme no escuro. */
function Pilula({ geo, claro, cheia, onClick, disabled, testid, children }: { geo: Geometria; claro: boolean; cheia?: boolean; onClick: () => void; disabled?: boolean; testid: string; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`pointer-events-auto inline-flex items-center justify-center active:scale-[.97] transition-transform disabled:opacity-60 ${cheia ? "w-full min-w-0" : ""}`}
      style={{ maxWidth: cheia ? undefined : LARGURA_DO_PE, height: geo.botaoAltura, padding: cheia ? "0 8px" : "0 26px", borderRadius: geo.botaoAltura / 2, border: 0, background: claro ? TINTA : CREME, color: claro ? CREME : TINTA, fontWeight: 600, fontSize: emLetra(geo.coluna < 350 ? 15 : 16), letterSpacing: "-.01em" }}
      data-testid={testid}
    >
      <span data-cabe="" className={`inline-flex items-center gap-2 [&>svg]:shrink-0 ${CABE}`}>{children}</span>
    </button>
  );
}

/** nenhum botão encosta na beirada */
const LARGURA_DO_PE = "calc(100% - 40px)";
const DoisBotoes = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-2 gap-2.5 w-full" style={{ padding: "0 20px" }}>{children}</div>;

/* ------------------------------------------------------------------------- *
 * O pé da tela "meu2027": as figuras, os dois botões e o "Bora começar?"
 * ------------------------------------------------------------------------- */

interface PropsDoPe {
  geo: Geometria; claro: boolean; entrada?: string; ano: number; motor: MotorVivo;
  desejos: DesejoDaRetro[]; escolhas: string[]; onEscolher: (id: string) => void; /** null = o motor não sorteia */ onSortear: (() => void) | null;
  bora: boolean; salvando: boolean;
  onPapel: () => void; onPostar: () => void; onAgoraNao: () => void;
  onComecar: (rota: string, escolha: string) => void; onRegistrar: () => void; onFechar: () => void;
}

/**
 * Tem sempre a mesma altura (prateleira/casca.ts), então a prateleira de cima não pula: antes da 1ª escolha a grade ocupa
 * também o lugar dos dois botões, e encolhe quando eles chegam. Quantas coisas cabem, o próprio desenho diz.
 */
function PeDe2027({ geo, claro, entrada, ano, motor, desejos, escolhas, onEscolher, onSortear, bora, salvando, onPapel, onPostar, onAgoraNao, onComecar, onRegistrar, onFechar }: PropsDoPe) {
  const tinta = claro ? TINTA : CREME;
  const textoFino = (texto: string, aoTocar: () => void, testid: string) => (
    <button type="button" onClick={aoTocar} className="px-6 font-semibold" style={{ height: geo.botaoMenor, border: 0, fontSize: emLetra(15), background: "none", color: tinta, opacity: 0.62 }} data-testid={testid}>{texto}</button>
  );
  if (bora) {
    const primeira = escolhaComRota(escolhas, desejos);
    return (
      <div className="flex flex-col items-center w-full" style={{ animation: entrada }}>
        <p data-cabe="" className={CABE} style={{ maxWidth: LARGURA_DO_PE, paddingBottom: 6, marginBottom: geo.vao, color: tinta, fontWeight: 800, fontSize: emLetra(32), letterSpacing: "-.03em", lineHeight: "36px" }}>
          Bora <em style={{ fontFamily: "'Instrument Serif', Georgia, serif", fontWeight: 400, fontSize: emLetra(37), letterSpacing: "-.01em" }}>começar?</em>
        </p>
        {primeira
          ? <Pilula geo={geo} claro={claro} onClick={() => onComecar(primeira.rota!, primeira.id)} testid="retro-comecar">{primeira.comeco || capitalizar(primeira.rotulo)} <ArrowRight aria-hidden width={17} height={17} strokeWidth={2.4} /></Pilula>
          : <Pilula geo={geo} claro={claro} onClick={onRegistrar} testid="retro-proximo-passo">Registrar algo hoje <ArrowRight aria-hidden width={17} height={17} strokeWidth={2.4} /></Pilula>}
        {textoFino("Fechar", onFechar, "retro-2027-fechar")}
      </div>
    );
  }
  const cheia = escolhas.length >= motor.MAX_DESEJOS, comBotoes = escolhas.length > 0, { grade } = geo;
  const quadradinho: CSSProperties = { height: grade.altura, padding: 0, gap: 4, border: 0, borderRadius: 16, transition: "opacity .2s, background-color .15s, transform .15s" };
  const rotulo: CSSProperties = { maxWidth: grade.largura - 6, fontSize: emLetra(geo.coluna < 350 ? 10.5 : 11.5), lineHeight: "13px", fontWeight: 600, letterSpacing: "-.01em" };
  return (
    <>
      <div
        role="group"
        aria-label={`O que você quer em ${ano}? Escolha até ${motor.MAX_DESEJOS}`}
        className="w-full overflow-y-auto scrollbar-hide"
        style={{ height: alturaDaGrade(geo) + (comBotoes ? 0 : geo.vao + geo.botaoAltura), transition: entrada ? "height .22s ease-out" : undefined, touchAction: "pan-y", overscrollBehavior: "contain", WebkitMaskImage: SOME_EMBAIXO, maskImage: SOME_EMBAIXO }}
        data-testid="retro-2027-opcoes"
      >
        <div className="grid justify-center" style={{ gridTemplateColumns: `repeat(4, ${grade.largura}px)`, gap: grade.vao, paddingBottom: 26 }}>
          {onSortear && (
            <button type="button" onClick={onSortear} className={QUADRADINHO} style={{ ...quadradinho, background: tinta, color: claro ? CREME : TINTA }} data-testid="retro-2027-sortear">
              <Dices aria-hidden width={grade.figura} height={grade.figura} strokeWidth={1.5} />
              <span data-cabe="" className={CABE} style={rotulo}>Sortear</span>
            </button>
          )}
          {desejos.map((d) => {
            const marcada = escolhas.includes(d.id), apagada = cheia && !marcada, figura = motor.figura(d);
            return (
              <button
                key={d.id}
                type="button"
                aria-pressed={marcada}
                aria-disabled={apagada || undefined}
                onClick={() => onEscolher(d.id)}
                className={QUADRADINHO}
                style={{ ...quadradinho, background: marcada ? "#fff" : claro ? "rgba(255,255,255,.58)" : "rgba(251,244,232,.16)", boxShadow: marcada ? `inset 0 0 0 2.5px ${FIO}` : undefined, color: marcada ? TINTA : tinta, opacity: apagada ? 0.35 : 1 }}
                data-desejo={d.id}
              >
                {figura && <img src={figura} crossOrigin="anonymous" alt="" loading="lazy" decoding="async" draggable={false} style={{ width: grade.figura * 1.25, height: grade.figura, objectFit: "contain" }} />}
                <span data-cabe="" className="line-clamp-2 text-center" style={rotulo}>{d.rotulo}</span>
              </button>
            );
          })}
        </div>
      </div>
      {comBotoes && (
        <div className="w-full" style={{ marginTop: geo.vao, animation: entrada }}>
          <DoisBotoes>
            <Pilula geo={geo} claro={claro} cheia disabled={salvando} onClick={onPapel} testid="retro-papel">{salvando ? "Salvando…" : "Papel de parede"}</Pilula>
            <Pilula geo={geo} claro={claro} cheia disabled={salvando} onClick={onPostar} testid="retro-postar">Postar</Pilula>
          </DoisBotoes>
        </div>
      )}
      {textoFino("Agora não", onAgoraNao, "retro-2027-agora-nao")}
    </>
  );
}
const QUADRADINHO = "flex flex-col items-center justify-center active:scale-[.95]";
/** a fileira cortada embaixo some devagar: diz que a grade rola */
const SOME_EMBAIXO = "linear-gradient(#000 calc(100% - 26px), transparent)";
