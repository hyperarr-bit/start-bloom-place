import { createContext, useContext, type CSSProperties, type ReactNode } from "react";
import { BookOpen, CalendarCheck, Check, Droplets, Dumbbell, Flag, Flame, Footprints, Moon, PiggyBank, Receipt, Sparkles, Sprout, Star, Sticker, type LucideIcon } from "lucide-react";
import { Adesivo } from "@/components/conquistas/adesivos-arte";
import { AnelRaridadeSvg } from "@/components/conquistas/adesivos-raridade";
import { AssinaturaCore, IconeCore, INTER, SERIF } from "./marca";
import { CalendarioDoMes, FaixaDeSemanas, Numero, Rotulo, type CoresDoCalendario } from "./pecas";
import { caminhoDaOnda } from "./onda";
import { LETRAS_DA_SEMANA, diasMarcadosNoMes, maiorCorrida, semanasDoMes } from "./calendario";
import { TEMAS, fundoDo, temaDaCor, type TemaDoCard } from "./temas";
import { FORMATOS, type DadosRetroExtra, type DadosRetroFechamento, type DadosRetroPerfil, type DadosRetroPouco, type DadosRetroVazio, type DadosLancamentos, type DadosRetroAbertura, type DadosRetroResumo, type ModuloDaRetro, type DadosNumero, type DadosAgua, type DadosAzul, type DadosCard, type DadosFigurinha, type DadosHabitos, type DadosInsignia, type DadosLivros, type DadosMetas, type DadosPoupanca, type DadosSequencia, type DadosSono, type DadosTreinos, type Formato, type Livro, type NivelMoeda } from "./tipos";
import { capitalizar, desdeMes, diaDoMes, diasNoMes, lerMesId, mesAno, mesCurto, nomeDoMes, numeroBR, palavra, plural, porcento, reais, UNIDADES } from "./textos";

/**
 * OS CARDS DE COMPARTILHAR (29/09, direção A · PÔSTER — escolhida entre 3;
 * as outras duas ficam em /dev/compartilhar): um bloco de cor por assunto,
 * o NÚMERO gigante e a PROVA daquele assunto (o calendário dos treinos, a
 * água do saldo, as capas dos livros, as chamas da sequência…). A marca é o
 * ícone do app pequeno + o @, embaixo. Tudo em estilo inline e cor fixa: a
 * foto (html-to-image) não pode depender do tema do aparelho.
 *
 * Três formatos: stories (1080×1920, também o Status do WhatsApp), feed
 * (1080×1350) e adesivo (1080×1080 com fundo TRANSPARENTE — o cartão pra
 * pôr em cima da própria foto no Instagram).
 *
 * CAMADAS (o vídeo): o mesmo card renderizado com `camada` mostra só uma
 * parte, no MESMO lugar — "fundo" (cor, textura, cabeçalho), "apagado" (a
 * prova sem nada aceso), "aceso" (só o que acende), "textos" (rótulo,
 * estatísticas, assinatura). O número nunca entra numa camada: o vídeo
 * conta em cima dele (mede onde ele fica no "tudo").
 */

export type Camada = "tudo" | "fundo" | "apagado" | "aceso" | "textos" | CamadaDaPeca;
/** 30/10: cada mini-card da abertura da retrospectiva é uma camada própria (eles se sobrepõem: recortar do "aceso" pegaria o vizinho). */
export type CamadaDaPeca = "peca0" | "peca1" | "peca2";
const CamadaCtx = createContext<Camada>("tudo");
const useCamada = () => useContext(CamadaCtx);

/**
 * (02/11) A RETROSPECTIVA EM TELA CHEIA: o celular é mais comprido que 9:16. Lá (e SÓ lá) o card ganha
 * `extra` px de altura: o fundo vai mais longe, o que fica embaixo (estatísticas, assinatura, a água) desce e o
 * que fica em cima continua no lugar — o card enche a tela sem barra vazia. Fora da tela cheia é 0: a imagem e
 * o vídeo de postar (1080×1920) saem exatamente como antes.
 */
export const AlturaExtraCtx = createContext(0);
const useExtra = () => useContext(AlturaExtraCtx);

/**
 * (16/12) Na tela cheia, com a pílula "Compartilhar" embaixo, a assinatura encostava no botão: lá ela não aparece.
 * A imagem e o vídeo de postar nunca ligam isto — a assinatura continua neles.
 */
export const SemAssinaturaCtx = createContext(false);

/** (16/12) O que fica reservado no pé do conteúdo dos Stories: a linha de estatísticas (~128 px) + um respiro. */
const PE_DO_CONTEUDO = 184;
/** A altura livre (px do card) entre `topo` e as estatísticas, com o card esticado da tela cheia. */
const alturaLivre = (topo: number, extra: number) => CAIXA.stories.fim - CAIXA.stories.conteudo + extra - PE_DO_CONTEUDO - topo;
/**
 * (16/12) A altura da linha do calendário NA TELA CHEIA (extra > 0): cresce até ocupar o que sobrou (o meio da tela
 * ficava vazio), até 124 px (a coluna tem 130). Fora da tela cheia é a `base` de sempre.
 */
export const linhaDoCalendario = (base: number, topo: number, linhas: number, extra: number) =>
  extra ? Math.max(base, Math.min(124, Math.floor((alturaLivre(topo, extra) - 62) / linhas))) : base;

/** Mostra os filhos só na camada `de` (e sempre no "tudo"). Sem `de`: só no "tudo". */
const Na = ({ de = [], children, style, bloco }: { de?: Camada | Camada[]; children: ReactNode; style?: CSSProperties; bloco?: string }) => {
  const c = useCamada();
  const ok = c === "tudo" || ([] as Camada[]).concat(de).includes(c);
  return <div data-bloco={bloco} style={{ ...style, visibility: ok ? undefined : "hidden" }}>{children}</div>;
};

const ICONES: Record<DadosCard["tipo"], LucideIcon> = {
  treinos: Dumbbell, azul: PiggyBank, poupanca: PiggyBank, livros: BookOpen, sequencia: Flame, agua: Droplets,
  sono: Moon, habitos: Sprout, metas: Flag, insignia: Sparkles, figurinha: Sparkles, numero: Star,
  lancamentos: Receipt, "retro-perfil": Sparkles, "retro-extra": Sparkles, "retro-abertura": Sparkles, "retro-resumo": Sparkles, "retro-pouco": Sparkles, "retro-fechamento": Sparkles, "retro-vazio": Sparkles,
};

/* ------------------------------------------------------------------------- *
 * Moldura: fundo, textura, cabeçalho (chip + período), assinatura
 * ------------------------------------------------------------------------- */

const MARGEM = 84;
/** Onde começa e termina o conteúdo em cada formato (a zona segura dos Stories). */
const CAIXA = {
  stories: { topo: 250, conteudo: 356, fim: 1556, assinatura: 1596 },
  feed: { topo: 64, conteudo: 156, fim: 1196, assinatura: 1230 },
} as const;

const textura = (cor: string): CSSProperties => ({ position: "absolute", inset: 0, backgroundImage: `radial-gradient(circle, ${cor} 1.6px, transparent 1.9px)`, backgroundSize: "44px 44px" });

interface PropsMoldura {
  tipo: DadosCard["tipo"];
  formato: "stories" | "feed";
  tema?: TemaDoCard;
  /** "SETEMBRO 2026" · "DESDE MARÇO" */
  periodo: string;
  /** O nome no chip (padrão: o do tema). */
  modulo?: string;
  children: ReactNode;
  /** Por trás do conteúdo e na camada "fundo" (água, raios). */
  cenario?: ReactNode;
  /** Por trás do conteúdo, fora de todas as camadas (o vídeo desenha: a água). */
  cenarioVivo?: ReactNode;
  /** A cor da assinatura quando ela fica em cima de outra coisa (a água). */
  tomAssinatura?: string;
  /** O ícone do assunto enorme e quase transparente atrás do número (padrão: sim). */
  marcaDagua?: boolean;
  /** 30/10 (pouco uso): a assinatura do Codex ("CORE · seu mês, do seu jeito", maior) no lugar do @. */
  assinaturaDoMes?: boolean;
  /** 02/11: o ícone da marca d'água e do chip (padrão: o do tipo). */
  icone?: LucideIcon;
}

export const Moldura = ({ tipo, formato, tema = TEMAS[tipo], periodo, modulo, children, cenario, cenarioVivo, tomAssinatura, marcaDagua = true, assinaturaDoMes = false, icone }: PropsMoldura) => {
  const c = useCamada();
  const extra = useExtra();
  const semAssinatura = useContext(SemAssinaturaCtx);
  const { w } = FORMATOS[formato];
  const h = FORMATOS[formato].h + extra;
  const cx = CAIXA[formato];
  const Icone = icone ?? ICONES[tipo];
  const claro = tema.tinta !== "#ffffff";
  const comFundo = c === "tudo" || c === "fundo";
  return (
    <div data-cartao-share={tipo} data-formato={formato} data-camada={c} style={{ position: "relative", width: w, height: h, overflow: "hidden", fontFamily: INTER, WebkitFontSmoothing: "antialiased", background: comFundo ? fundoDo(tema) : "transparent", color: tema.tinta }}>
      {comFundo && <div style={{ ...textura(claro ? "rgba(60,50,40,.10)" : "rgba(255,255,255,.07)") }} />}
      {comFundo && marcaDagua && (
        <div aria-hidden style={{ position: "absolute", right: -150, top: formato === "stories" ? 260 : 40, transform: "rotate(-14deg)", color: claro ? "rgba(31,31,36,.05)" : "rgba(255,255,255,.075)" }}>
          <Icone size={formato === "stories" ? 640 : 520} strokeWidth={1.4} />
        </div>
      )}
      {cenarioVivo && c === "tudo" && cenarioVivo}
      {cenario && <Na de="fundo">{cenario}</Na>}
      <Na de="fundo" bloco="cabecalho" style={{ position: "absolute", left: MARGEM, right: MARGEM, top: cx.topo, height: 60, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14, height: 60, padding: "0 28px 0 22px", borderRadius: 999, background: claro ? "rgba(31,31,36,.07)" : "rgba(255,255,255,.16)", color: tema.tinta }}>
          <Icone size={30} strokeWidth={2.5} />
          <Rotulo cor={tema.tinta} tam={24}>{modulo ?? tema.modulo}</Rotulo>
        </div>
        <Rotulo cor={tema.suave} tam={24}>{periodo}</Rotulo>
      </Na>
      <div style={{ position: "absolute", left: MARGEM, right: MARGEM, top: cx.conteudo, height: cx.fim - cx.conteudo + extra }}>{children}</div>
      {!semAssinatura && <Na de="textos" bloco="assinatura" style={{ position: "absolute", left: MARGEM, top: cx.assinatura + extra }}>
        {assinaturaDoMes ? <AssinaturaDoMes tom={tomAssinatura ?? tema.tinta} icone={formato === "feed" ? 58 : 63} /> : <AssinaturaCore tom={tomAssinatura ?? tema.tinta} tamanho={formato === "feed" ? 54 : 58} />}
      </Na>}
    </div>
  );
};

/** A assinatura do Codex (abertura, pouco uso, fechamento): o ícone + "CORE" grande + "seu mês, do seu jeito". */
const AssinaturaDoMes = ({ tom, icone, frase = "seu mês, do seu jeito" }: { tom: string; icone: number; frase?: string }) => (
  <div style={{ display: "flex", alignItems: "center", gap: Math.round(icone * 0.32) }}>
    <IconeCore tamanho={icone} borda={tom !== "#ffffff" && tom !== "#fffdf8"} />
    <div style={{ display: "flex", flexDirection: "column", gap: 2, lineHeight: 1.1, color: tom }}>
      <span style={{ fontSize: Math.round(icone * 0.67), fontWeight: 800, letterSpacing: "-0.02em" }}>CORE</span>
      <span style={{ fontSize: Math.round(icone * 0.46), fontWeight: 500 }}>{frase}</span>
    </div>
  </div>
);

/** Tamanho do número gigante conforme quantos caracteres ele tem. */
export const tamDoNumero = (texto: string, base: number) => {
  const n = texto.replace(/\s/g, "").length;
  return Math.round(base * (n <= 2 ? 1 : n === 3 ? 0.8 : n === 4 ? 0.64 : 0.52));
};

/** O número gigante + o rótulo embaixo (o bloco que abre quase todos os cards). */
const Heroi = ({ numero, rotulo, base, tema, sub }: { numero: string; rotulo: ReactNode; base: number; tema: TemaDoCard; sub?: ReactNode }) => (
  <div>
    <Na>
      <Numero tam={tamDoNumero(numero, base)} cor={tema.tinta} style={{ marginLeft: -10 }}>
        <span data-base="" style={{ display: "inline-block", width: 0, height: 0, verticalAlign: "baseline" }} />
        {numero}
      </Numero>
    </Na>
    <Na de="textos" bloco="rotulo" style={{ marginTop: base * 0.1, fontSize: base * 0.19, fontWeight: 900, letterSpacing: "-0.035em", lineHeight: 1.02, color: tema.tinta }}>
      {rotulo}
      {sub && <div style={{ fontSize: base * 0.085, fontWeight: 700, letterSpacing: "-0.01em", color: tema.suave, marginTop: base * 0.04 }}>{sub}</div>}
    </Na>
  </div>
);

/** A linha de estatísticas (2 ou 3 números pequenos com legenda). */
const Estatisticas = ({ itens, tema, tam = 64 }: { itens: { valor: ReactNode; legenda: string }[]; tema: TemaDoCard; tam?: number }) => itens.length === 0 ? null : (
  <Na de="textos" bloco="estatisticas" style={{ display: "grid", gridTemplateColumns: `repeat(${itens.length}, 1fr)`, gap: 28 }}>
    {itens.map((it, i) => (
      <div key={i} style={{ minWidth: 0, borderTop: `3px solid ${tema.apagado}`, paddingTop: 22 }}>
        <div style={{ fontSize: tam, fontWeight: 900, letterSpacing: "-0.04em", lineHeight: 1, fontVariantNumeric: "tabular-nums", color: tema.tinta }}>{it.valor}</div>
        <div style={{ fontSize: Math.round(tam * 0.37), fontWeight: 700, color: tema.suave, marginTop: 10, lineHeight: 1.2 }}>{it.legenda}</div>
      </div>
    ))}
  </Na>
);

const coresDoCalendario = (tema: TemaDoCard): CoresDoCalendario => ({
  letras: tema.suave,
  feito: "#ffffff",
  feitoTexto: tema.destaque,
  vazio: tema.apagado,
  vazioTexto: "rgba(255,255,255,.78)",
  futuro: "rgba(255,255,255,.05)",
  futuroTexto: "rgba(255,255,255,.38)",
});

/** Quantas semanas (linhas, de segunda a domingo) o mês ocupa no calendário: 4 a 6. */
const linhasDoCalendario = (ano: number, mesIdx: number) => semanasDoMes(ano, mesIdx).length;

/** O calendário numa camada: "apagado" mostra tudo sem acender; "aceso" só as casas feitas. */
const CalendarioEmCamada = (p: Omit<Parameters<typeof CalendarioDoMes>[0], "so">) => {
  const c = useCamada();
  if (c === "fundo" || c === "textos") return <div style={{ visibility: "hidden" }}><CalendarioDoMes {...p} /></div>;
  return <CalendarioDoMes {...p} so={c === "apagado" ? "apagado" : c === "aceso" ? "aceso" : undefined} />;
};

/* ------------------------------------------------------------------------- *
 * TREINOS — o calendário do mês (ou a faixa de semanas desde o 1º treino)
 * ------------------------------------------------------------------------- */

export const CardTreinos = ({ d, formato }: { d: DadosTreinos; formato: "stories" | "feed" }) => {
  const extra = useExtra();
  const tema = TEMAS.treinos;
  const stories = formato === "stories";
  if (d.periodo === "total") {
    const dias = [...new Set(d.dias)].sort();
    const inicio = dias[0] ?? d.hoje;
    const { mesIdx: mi, ano: ai } = lerMesId(inicio.slice(0, 7));
    const noMes = diasMarcadosNoMes(d.ano, d.mesIdx, d.dias).length;
    return (
      <Moldura tipo="treinos" formato={formato} periodo={desdeMes(mi, ai, d.ano).toUpperCase()}>
        <Heroi numero={numeroBR(dias.length)} rotulo={<>{palavra(dias.length, UNIDADES.treino)} {desdeMes(mi, ai, d.ano)}</>} base={stories ? 430 : 330} tema={tema} />
        <Na de={["apagado", "aceso"]} bloco="prova" style={{ position: "absolute", left: 0, right: 0, top: stories ? 520 : 360 }}>
          <MesesEmLinhas inicio={inicio} hoje={d.hoje} feitos={new Set(dias)} largura={912} alturaMax={stories ? 700 : 420} tema={tema} />
        </Na>
        <div style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}>
          <Estatisticas tema={tema} tam={stories ? 64 : 54} itens={[
            { valor: noMes, legenda: `${palavra(noMes, UNIDADES.treino)} em ${nomeDoMes(d.mesIdx)}` },
            { valor: d.semanasNaMeta ?? 0, legenda: `${palavra(d.semanasNaMeta ?? 0, UNIDADES.semana)} na meta` },
            { valor: d.recordes ?? 0, legenda: `${palavra(d.recordes ?? 0, UNIDADES.recorde)} ${(d.recordes ?? 0) === 1 ? "batido" : "batidos"}` },
          ]} />
        </div>
      </Moldura>
    );
  }
  const feitos = diasMarcadosNoMes(d.ano, d.mesIdx, d.dias);
  const corrida = d.melhorSequencia ?? maiorCorrida(feitos);
  const linhas = Math.ceil((((new Date(d.ano, d.mesIdx, 1).getDay() + 6) % 7) + diasNoMes(d.ano, d.mesIdx)) / 7);
  return (
    <Moldura tipo="treinos" formato={formato} periodo={mesAno(d.mesIdx, d.ano)}>
      {stories ? (
        <>
          <Heroi numero={String(feitos.length)} rotulo={<>{palavra(feitos.length, UNIDADES.treino)} em {nomeDoMes(d.mesIdx)}</>} base={380} tema={tema} />
          <Na de={["apagado", "aceso"]} bloco="prova" style={{ position: "absolute", left: 0, right: 0, top: 468 }}>
            <CalendarioEmCamada ano={d.ano} mesIdx={d.mesIdx} feitos={new Set(feitos)} hoje={d.hoje} largura={912} alturaLinha={linhaDoCalendario(linhas > 5 ? 80 : 96, 468, linhas, extra)} cores={coresDoCalendario(tema)} />
          </Na>
        </>
      ) : (
        <>
          <Heroi numero={String(feitos.length)} rotulo={<>{palavra(feitos.length, UNIDADES.treino)} em {nomeDoMes(d.mesIdx)}</>} base={290} tema={tema} />
          <Na de={["apagado", "aceso"]} bloco="prova" style={{ position: "absolute", left: 60, right: 60, top: 350 }}>
            <CalendarioEmCamada ano={d.ano} mesIdx={d.mesIdx} feitos={new Set(feitos)} hoje={d.hoje} largura={792} alturaLinha={linhas > 5 ? 58 : 66} cores={coresDoCalendario(tema)} />
          </Na>
        </>
      )}
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}>
        {/* 23/10: semanas na meta e recordes só quando vieram (a retrospectiva não manda — nunca "0 recordes batidos");
            pouco dado não ganha número que diminui: "1 dia seguido" e "6% dos dias do mês" não entram */}
        <Estatisticas tema={tema} tam={stories ? 64 : 58} itens={[
          ...(corrida >= 2 ? [{ valor: corrida, legenda: palavra(corrida, UNIDADES.diaSeguido) }] : []),
          ...(d.semanasNaMeta != null ? [{ valor: d.semanasNaMeta, legenda: `${palavra(d.semanasNaMeta, UNIDADES.semana)} na meta` }] : []),
          ...(d.recordes != null ? [{ valor: d.recordes, legenda: `${palavra(d.recordes, UNIDADES.recorde)} ${d.recordes === 1 ? "batido" : "batidos"}` }] : []),
          ...(d.semanasNaMeta == null && d.recordes == null && feitos.length / diasNoMes(d.ano, d.mesIdx) >= 0.25 ? [{ valor: porcento((feitos.length / diasNoMes(d.ano, d.mesIdx)) * 100), legenda: "dos dias do mês" }] : []),
        ]} />
      </div>
    </Moldura>
  );
};

/**
 * OS MESES EM LINHAS (o total desde o 1º treino): uma linha por mês, um
 * quadradinho por dia (1–31), aceso nos dias de treino — o "ano em pixels".
 */
const MesesEmLinhas = ({ inicio, hoje, feitos, largura, alturaMax, tema }: { inicio: string; hoje: string; feitos: Set<string>; largura: number; alturaMax: number; tema: TemaDoCard }) => {
  const c = useCamada();
  const meses: { ano: number; mesIdx: number }[] = [];
  for (let { ano, mesIdx } = lerMesId(inicio.slice(0, 7)); `${ano}-${String(mesIdx + 1).padStart(2, "0")}` <= hoje.slice(0, 7); mesIdx === 11 ? (ano++, (mesIdx = 0)) : mesIdx++) meses.push({ ano, mesIdx });
  const ultimos = meses.slice(-12);
  const rotulo = 96;
  const passo = (largura - rotulo) / 31;
  const alto = Math.min(passo * 2.1, alturaMax / Math.max(1, ultimos.length));
  const lado = Math.min(passo * 0.8, alto * 0.8);
  return (
    <div data-meses="" style={{ width: largura }}>
      {ultimos.map(({ ano, mesIdx }) => (
        <div key={`${ano}-${mesIdx}`} style={{ display: "flex", alignItems: "center", height: alto }}>
          <div style={{ width: rotulo, fontSize: 26, fontWeight: 800, letterSpacing: ".1em", color: tema.suave, visibility: c === "aceso" ? "hidden" : undefined }}>{mesCurto(mesIdx)}</div>
          {Array.from({ length: diasNoMes(ano, mesIdx) }, (_, i) => {
            const dia = diaDoMes(ano, mesIdx, i + 1);
            const fora = dia < inicio || dia > hoje;
            const feito = !fora && feitos.has(dia);
            const pinta = feito && c !== "apagado";
            const visivel = c === "aceso" ? feito : true;
            return (
              <div key={i} style={{ width: passo, height: alto, display: "grid", placeItems: "center" }}>
                <div data-cel={dia} data-feito={feito ? "" : undefined} style={{ width: lado, height: pinta ? lado * 1.9 : lado, borderRadius: lado * 0.3, background: pinta ? "#ffffff" : fora ? "rgba(255,255,255,.05)" : tema.apagado, visibility: visivel ? undefined : "hidden" }} />
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
};

const FaixaEmCamada = (p: Omit<Parameters<typeof FaixaDeSemanas>[0], "so">) => {
  const c = useCamada();
  if (c === "fundo" || c === "textos") return <div style={{ visibility: "hidden" }}><FaixaDeSemanas {...p} /></div>;
  return <FaixaDeSemanas {...p} so={c === "apagado" ? "apagado" : c === "aceso" ? "aceso" : undefined} />;
};

/* ------------------------------------------------------------------------- *
 * MÊS NO AZUL (e "guardei X%") — a água do saldo subindo
 * ------------------------------------------------------------------------- */

/** Onde a água para (y da superfície) em cada formato — o vídeo sobe até aqui. */
export const AGUA_FINAL = { stories: 862, feed: 560 } as const;
export const ONDA = { amplitude: 16, comprimento: 520, faseFinal: 0.9 } as const;
export const CORES_AGUA = { azul: ["#3b82f6", "#1e40af"], vermelho: ["#f87171", "#b91c1c"] } as const;

/** A água parada do card (a mesma forma que o vídeo desenha no último quadro). */
const AguaDoCard = ({ formato }: { formato: "stories" | "feed" }) => {
  const { w } = FORMATOS[formato];
  const h = FORMATOS[formato].h + useExtra();
  const superficie = AGUA_FINAL[formato];
  const d = caminhoDaOnda({ largura: w, altura: h, superficie, amplitude: ONDA.amplitude, comprimento: ONDA.comprimento, fase: ONDA.faseFinal });
  return (
    <svg data-agua="" width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: "absolute", left: 0, top: 0 }} aria-hidden>
      <defs>
        <linearGradient id="agua-card" x1="0" y1={superficie} x2="0" y2={h} gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={CORES_AGUA.azul[0]} />
          <stop offset="1" stopColor={CORES_AGUA.azul[1]} />
        </linearGradient>
      </defs>
      <path d={d} fill="url(#agua-card)" />
    </svg>
  );
};

/**
 * 16/12 (tela cheia): em celular baixinho o card fica mais estreito que a tela e a água acabava antes da borda (faixa
 * creme dos lados). Esta é a MESMA água, desenhada por trás do card com `sangria` px de card a mais de cada lado.
 */
export const AguaDosLados = ({ extra, sangria }: { extra: number; sangria: number }) => {
  const { w } = FORMATOS.stories;
  const h = FORMATOS.stories.h + extra;
  const superficie = AGUA_FINAL.stories;
  const d = caminhoDaOnda({ inicio: -sangria, largura: w + sangria, altura: h, superficie, amplitude: ONDA.amplitude, comprimento: ONDA.comprimento, fase: ONDA.faseFinal });
  return (
    <svg data-agua-lados="" viewBox={`${-sangria} 0 ${w + 2 * sangria} ${h}`} preserveAspectRatio="none" style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} aria-hidden>
      <defs>
        <linearGradient id="agua-lados" x1="0" y1={superficie} x2="0" y2={h} gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={CORES_AGUA.azul[0]} />
          <stop offset="1" stopColor={CORES_AGUA.azul[1]} />
        </linearGradient>
      </defs>
      <path d={d} fill="url(#agua-lados)" />
    </svg>
  );
};

/** As fichas dos meses no azul (JUN ✓ JUL ✓ AGO ✓), a prova da corrida. */
const FichasDosMeses = ({ meses }: { meses: { mes: string }[] }) => {
  const ultimos = meses.slice(-6);
  const antes = meses.length - ultimos.length;
  return (
    <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
      {antes > 0 && <div style={{ height: 64, padding: "0 22px", borderRadius: 18, border: "3px solid rgba(255,255,255,.5)", color: "#fff", fontSize: 28, fontWeight: 800, display: "flex", alignItems: "center" }}>+{antes}</div>}
      {ultimos.map((m) => (
        <div key={m.mes} style={{ height: 64, padding: "0 22px 0 18px", borderRadius: 18, background: "#ffffff", color: "#1e40af", fontSize: 28, fontWeight: 900, letterSpacing: ".08em", display: "flex", alignItems: "center", gap: 8 }}>
          <Check size={28} strokeWidth={3.6} /> {ultimos.length <= 2 ? nomeDoMes(lerMesId(m.mes).mesIdx).toUpperCase() : mesCurto(lerMesId(m.mes).mesIdx)}
        </div>
      ))}
    </div>
  );
};

export const CardAzul = ({ d, formato }: { d: DadosAzul; formato: "stories" | "feed" }) => {
  const tema = TEMAS.azul;
  const stories = formato === "stories";
  const ultimo = d.meses[d.meses.length - 1];
  const { mesIdx, ano } = lerMesId(ultimo?.mes ?? "1970-01");
  const n = d.meses.length;
  const superficie = AGUA_FINAL[formato];
  const topo = CAIXA[formato].conteudo;
  const emReais = reais(ultimo?.saldo, d.valoresLigados);
  const titulo = n === 1 ? <>{capitalizar(nomeDoMes(mesIdx))}<br />fechou</> : <>{plural(n, UNIDADES.mes)}<br />seguidos</>;
  return (
    <Moldura tipo="azul" formato={formato} periodo={mesAno(mesIdx, ano)} cenarioVivo={<AguaDoCard formato={formato} />} tomAssinatura="#ffffff">
      <Na de="textos" bloco="titulo" style={{ fontSize: stories ? 164 : 118, fontWeight: 900, letterSpacing: "-0.055em", lineHeight: 0.92, color: tema.tinta, marginTop: stories ? 40 : 10 }}>{titulo}</Na>
      <Na de="textos" bloco="rotulo" style={{ position: "absolute", left: -4, top: superficie - topo + (stories ? 72 : 50), color: "#ffffff", fontSize: stories ? 228 : 170, fontWeight: 900, letterSpacing: "-0.06em", lineHeight: 0.85 }}>no azul.</Na>
      <Na de="textos" bloco="prova" style={{ position: "absolute", left: 0, right: 0, top: superficie - topo + (stories ? 330 : 230) }}>
        <FichasDosMeses meses={d.meses} />
      </Na>
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}>
        <Estatisticas tema={{ ...tema, tinta: "#ffffff", suave: "rgba(255,255,255,.88)", apagado: "rgba(255,255,255,.28)" }} tam={stories ? 84 : 64} itens={[
          ...(ultimo?.pct != null ? [{ valor: <span data-contar={Math.round(ultimo.pct)} data-sufixo="%">{porcento(ultimo.pct)}</span>, legenda: "do que entrou, sobrou" }] : []),
          ...(emReais ? [{ valor: emReais, legenda: "sobraram no mês" }] : []),
          n === 1 ? { valor: "1º", legenda: "mês no azul" } : { valor: n, legenda: "meses seguidos no azul" },
        ].slice(0, 3)} />
      </div>
    </Moldura>
  );
};

export const CardPoupanca = ({ d, formato }: { d: DadosPoupanca; formato: "stories" | "feed" }) => {
  const tema = TEMAS.poupanca;
  const stories = formato === "stories";
  const superficie = AGUA_FINAL[formato];
  const topo = CAIXA[formato].conteudo;
  const emReais = reais(d.valor, d.valoresLigados);
  return (
    <Moldura tipo="poupanca" formato={formato} periodo={mesAno(d.mesIdx, d.ano)} cenarioVivo={<AguaDoCard formato={formato} />} tomAssinatura="#ffffff">
      <Na de="textos" bloco="titulo" style={{ fontSize: stories ? 120 : 96, fontWeight: 900, letterSpacing: "-0.05em", lineHeight: 0.95, color: tema.tinta, marginTop: stories ? 40 : 10 }}>
        Em {nomeDoMes(d.mesIdx)},<br />guardei
      </Na>
      <Na style={{ position: "absolute", left: -8, top: superficie - topo + (stories ? 70 : 44) }}>
        <Numero tam={stories ? 330 : 250} cor="#ffffff">
          <span data-base="" style={{ display: "inline-block", width: 0, height: 0, verticalAlign: "baseline" }} />
          {porcento(d.pct)}
        </Numero>
      </Na>
      <Na de="textos" bloco="rotulo" style={{ position: "absolute", left: 0, top: superficie - topo + (stories ? 380 : 290), color: "#fff", fontSize: stories ? 64 : 50, fontWeight: 900, letterSpacing: "-0.03em" }}>
        do que ganhei.
      </Na>
      <Na de={["apagado", "aceso"]} bloco="prova" style={{ position: "absolute", left: 0, right: 0, top: superficie - topo + (stories ? 500 : 370), display: "flex", gap: stories ? 16 : 12 }}>
        {Array.from({ length: 10 }, (_, i) => <Moeda key={i} indice={i} fracao={Math.max(0, Math.min(1, d.pct / 10 - i))} lado={stories ? 76 : 60} />)}
      </Na>
      <Na de="textos" bloco="legenda" style={{ position: "absolute", left: 0, top: superficie - topo + (stories ? 600 : 446), fontSize: stories ? 28 : 24, fontWeight: 700, color: "rgba(255,255,255,.85)" }}>
        cada moeda = 10% do que entrou
      </Na>
      {emReais && (
        <div style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}>
          <Estatisticas tema={{ ...tema, tinta: "#ffffff", suave: "rgba(255,255,255,.88)", apagado: "rgba(255,255,255,.28)" }} tam={stories ? 84 : 64} itens={[{ valor: emReais, legenda: "guardados no mês" }]} />
        </div>
      )}
    </Moldura>
  );
};

/** Uma moeda do "guardei": cheia, pela metade (a fração) ou vazia. `data-cel` = o vídeo acende uma por uma. */
const Moeda = ({ indice, fracao, lado }: { indice: number; fracao: number; lado: number }) => {
  const c = useCamada();
  const cheia = c === "apagado" ? 0 : fracao;
  const visivel = c === "aceso" ? fracao > 0 : true;
  return (
    <div data-cel={indice + 1} data-feito={fracao > 0 ? "" : undefined} style={{ width: lado, height: lado, borderRadius: "50%", position: "relative", overflow: "hidden", background: c === "aceso" ? "transparent" : "rgba(255,255,255,.18)", boxShadow: c === "aceso" ? undefined : "inset 0 0 0 4px rgba(255,255,255,.35)", visibility: visivel ? undefined : "hidden" }}>
      {cheia > 0 && (
        <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${cheia * 100}%`, background: "linear-gradient(145deg,#fff7d6,#fbbf24 55%,#d97706)" }} />
      )}
      {cheia > 0 && <div style={{ position: "absolute", inset: lado * 0.18, borderRadius: "50%", boxShadow: "inset 0 0 0 3px rgba(146,64,14,.35)" }} />}
    </div>
  );
};

/* ------------------------------------------------------------------------- *
 * LIVROS — as capas
 * ------------------------------------------------------------------------- */

// Seis cores bem diferentes entre si (os dois marrons saíram: sumiam no terracota do card de Leitura).
const CORES_DE_CAPA = ["#1e3a8a", "#14532d", "#581c87", "#9f1239", "#0f766e", "#27272a"];
const hash = (s: string) => { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h); };
const corDaCapa = (titulo: string) => CORES_DE_CAPA[hash(titulo) % CORES_DE_CAPA.length];

/** As cores do leque: cada livro na cor dele, sem repetir cor no leque enquanto sobrar cor
 *  (duas roxas coladas viravam uma capa só); com mais livros que cores, ao menos a vizinha é outra. */
export const coresDoLeque = (titulos: string[]): string[] => {
  const cores: string[] = [];
  titulos.forEach((t, i) => {
    let k = CORES_DE_CAPA.indexOf(corDaCapa(t));
    const ocupada = (c: string) => (cores.length < CORES_DE_CAPA.length ? cores.includes(c) : c === cores[i - 1]);
    for (let passo = 0; passo < CORES_DE_CAPA.length && ocupada(CORES_DE_CAPA[k]); passo++) k = (k + 1) % CORES_DE_CAPA.length;
    cores.push(CORES_DE_CAPA[k]);
  });
  return cores;
};

/** O pedaço da capa que fica embaixo da vizinha no leque (o texto da capa tipográfica foge dali). */
export interface Tapado { lado: "esquerda" | "direita"; px: number }

/** Título da capa tipográfica: a maior palavra cabe na largura livre ("Essencialismo" não passa da borda).
 *  A Instrument Serif itálica gasta ~0,39 em por letra; a conta usa 0,44 pra sobrar. */
export const fonteDoTituloDaCapa = (titulo: string, w: number, livre: number): number => {
  const maior = Math.max(1, ...titulo.split(/\s+/).map((p) => p.length));
  return Math.min(w * 0.16, livre / (maior * 0.44));
};

/** A capa: a imagem quando existe (e carregou); senão, uma capa tipográfica (cor fixa pelo título). */
export const CapaDoLivro = ({ livro, w, h, giro = 0, tapado, cor = corDaCapa(livro.titulo) }: { livro: Livro; w: number; h: number; giro?: number; tapado?: Tapado; cor?: string }) => {
  const folga = w * 0.1;
  const esq = folga + (tapado?.lado === "esquerda" ? tapado.px : 0);
  const dir = folga + (tapado?.lado === "direita" ? tapado.px : 0);
  const livre = Math.max(w * 0.4, w - esq - dir);
  return (
    <div data-capa="" style={{ width: w, height: h, borderRadius: 10, overflow: "hidden", transform: giro ? `rotate(${giro}deg)` : undefined, boxShadow: "0 30px 50px -20px rgba(0,0,0,.55), 0 4px 10px rgba(0,0,0,.25)", background: cor, position: "relative", flexShrink: 0 }}>
      {livro.capa ? (
        <img src={livro.capa} alt="" crossOrigin="anonymous" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
      ) : (
        <div data-capa-texto="" style={{ position: "absolute", inset: 0, padding: `${folga}px ${dir}px ${folga}px ${esq}px`, display: "flex", flexDirection: "column", justifyContent: "space-between", color: "#fff" }}>
          <div style={{ height: 4, width: Math.min(w * 0.3, livre), background: "rgba(255,255,255,.7)", borderRadius: 2 }} />
          <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: fonteDoTituloDaCapa(livro.titulo, w, livre), lineHeight: 1.02, overflowWrap: "break-word" }}>{livro.titulo}</div>
          <div style={{ fontFamily: INTER, fontSize: w * 0.07, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", opacity: 0.85, overflowWrap: "break-word" }}>{livro.autor ?? ""}</div>
        </div>
      )}
      {/* a lombada: um brilho na borda esquerda */}
      <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: w * 0.06, background: "linear-gradient(90deg, rgba(0,0,0,.28), rgba(255,255,255,.12) 60%, rgba(0,0,0,0))" }} />
    </div>
  );
};

/**
 * O leque de capas (card e adesivo): a do meio por cima, as de fora giradas e
 * um pouco mais baixas. Cada capa fica em parte embaixo da vizinha de dentro —
 * a sobreposição mais o que o giro das duas empurra no canto (o de baixo, onde
 * mora o autor): sobrepõe + h/2 · |sen giro − sen giro da vizinha|. A capa
 * tipográfica afasta o texto desse lado (o "Itamar" perdia o "I", 29/09).
 */
export const posicoesDoLeque = (n: number, w: number, h: number, passo: number, sobrepoe: number) => {
  const meio = (n - 1) / 2;
  const giro = (i: number) => (i - meio) * passo;
  const z = (i: number) => 10 - Math.abs(Math.round(i - meio));
  const sen = (g: number) => Math.sin((g * Math.PI) / 180);
  const ov = w * sobrepoe;
  return Array.from({ length: n }, (_, i) => {
    const vizinha = i > 0 && z(i - 1) > z(i) ? i - 1 : i < n - 1 && z(i + 1) > z(i) ? i + 1 : null;
    const tapado: Tapado | undefined = vizinha == null ? undefined : {
      lado: vizinha < i ? "esquerda" : "direita",
      px: Math.ceil(ov + (h / 2) * Math.abs(sen(giro(i)) - sen(giro(vizinha))) + 6),
    };
    return { giro: giro(i), z: z(i), desce: Math.abs(i - meio), tapado };
  });
};

const LequeDeCapas = ({ livros, w, passo, desce, sobrepoe }: { livros: Livro[]; w: number; passo: number; desce: number; sobrepoe: number }) => {
  const h = Math.round(w * 1.5);
  const pos = posicoesDoLeque(livros.length, w, h, passo, sobrepoe);
  const cores = coresDoLeque(livros.map((l) => l.titulo));
  return (
    <>
      {livros.map((l, i) => (
        <div key={i} style={{ marginLeft: i ? -w * sobrepoe : 0, transform: `translateY(${pos[i].desce * desce}px)`, zIndex: pos[i].z }}>
          <CapaDoLivro livro={l} w={w} h={h} giro={pos[i].giro} tapado={pos[i].tapado} cor={cores[i]} />
        </div>
      ))}
    </>
  );
};

export const CardLivros = ({ d, formato }: { d: DadosLivros; formato: "stories" | "feed" }) => {
  const extra = useExtra();
  const tema = TEMAS.livros;
  const stories = formato === "stories";
  const n = d.livros.length;
  const paginas = d.livros.reduce((s, l) => s + Math.max(0, l.paginas ?? 0), 0);
  const quando = d.periodo === "mes" ? `em ${nomeDoMes(d.mesIdx)}` : `em ${d.ano}`;
  const mostrar = d.livros.slice(0, 5);
  // 5 capas de 230 passavam da borda do Stories; 196 cabe com o giro das de fora
  const cwBase = stories ? (mostrar.length <= 3 ? 300 : mostrar.length === 4 ? 230 : 196) : 190;
  // (16/12) na tela cheia as capas crescem: até o leque encostar na largura, ou até a altura que sobrou
  const giroDeFora = Math.sin((((mostrar.length - 1) / 2) * 5 * Math.PI) / 180);
  const cabeNaLargura = 912 / (mostrar.length - 0.08 * (mostrar.length - 1) + 1.5 * giroDeFora);
  const cabeNaAltura = (alturaLivre(500, extra) - 100) / (1.5 + giroDeFora);
  const cw = stories && extra ? Math.round(Math.max(cwBase, Math.min(400, cabeNaLargura, cabeNaAltura))) : cwBase;
  const ch = Math.round(cw * 1.5);
  // o leque fica no meio do espaço que sobrou (na imagem de postar, onde sempre esteve)
  const sobra = stories && extra ? Math.max(0, Math.round((alturaLivre(500, extra) - (ch + 80)) / 2)) : 0;
  return (
    <Moldura tipo="livros" formato={formato} periodo={d.periodo === "mes" ? mesAno(d.mesIdx, d.ano) : String(d.ano)}>
      <Heroi numero={String(n)} rotulo={<>{palavra(n, UNIDADES.livro)} {n === 1 ? "lido" : "lidos"} {quando}</>} base={stories ? 400 : 300} tema={tema} />
      <Na de="aceso" bloco="prova" style={{ position: "absolute", left: -20, right: -20, top: (stories ? 500 : 330) + sobra, height: ch + 80, display: "flex", justifyContent: "center", alignItems: "center" }}>
        <LequeDeCapas livros={mostrar} w={cw} passo={5} desce={18} sobrepoe={0.08} />
      </Na>
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}>
        <Estatisticas tema={tema} tam={stories ? 64 : 54} itens={[
          ...(paginas > 0 ? [{ valor: numeroBR(paginas), legenda: palavra(paginas, UNIDADES.pagina) }] : []),
          ...(d.metaDoAno && d.noAno != null ? [{ valor: `${d.noAno}/${d.metaDoAno}`, legenda: `da meta de ${d.ano}` }] : []),
        ]} />
      </div>
    </Moldura>
  );
};

/* ------------------------------------------------------------------------- *
 * SEQUÊNCIA — as chamas dos últimos 28 dias
 * ------------------------------------------------------------------------- */

export const CardSequencia = ({ d, formato }: { d: DadosSequencia; formato: "stories" | "feed" }) => {
  const tema = TEMAS.sequencia;
  const stories = formato === "stories";
  const passo = stories ? 130 : 96;
  const lado = passo * (stories ? 0.78 : 0.72);
  const ult = d.ultimos.slice(-28);
  return (
    <Moldura tipo="sequencia" formato={formato} periodo={d.marco ? `MARCO DE ${d.marco} DIAS` : "AGORA"}>
      <Heroi numero={numeroBR(d.dias)} rotulo={<>{palavra(d.dias, UNIDADES.diaSeguido)}</>} sub="anotando no CORE, sem falhar" base={stories ? 420 : 320} tema={tema} />
      <Na de={["apagado", "aceso"]} bloco="prova" style={{ position: "absolute", left: stories ? 0 : 120, top: stories ? 560 : 440, display: "grid", gridTemplateColumns: `repeat(7, ${passo}px)`, rowGap: stories ? 8 : 2 }}>
        {ult.map((feito, i) => (
          <div key={i} style={{ width: passo, height: passo * (stories ? 0.86 : 0.76), display: "grid", placeItems: "center" }}>
            <DiscoDeChama feito={feito} lado={lado} tema={tema} indice={i} />
          </div>
        ))}
      </Na>
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}>
        <Estatisticas tema={tema} tam={stories ? 64 : 54} itens={[
          (d.recorde ?? d.dias) <= d.dias ? { valor: "★", legenda: "é o meu recorde" } : { valor: numeroBR(d.recorde ?? d.dias), legenda: `${palavra(d.recorde ?? d.dias, UNIDADES.dia)} é o meu recorde` },
          { valor: `${ult.filter(Boolean).length}/28`, legenda: "dos últimos 28 dias" },
        ]} />
      </div>
    </Moldura>
  );
};

const DiscoDeChama = ({ feito, lado, tema, indice }: { feito: boolean; lado: number; tema: TemaDoCard; indice: number }) => {
  const c = useCamada();
  const aceso = feito && c !== "apagado";
  const visivel = c === "aceso" ? feito : true;
  return (
    <div data-cel={indice + 1} data-feito={feito ? "" : undefined} style={{ width: lado, height: lado, borderRadius: "50%", background: aceso ? "#ffffff" : tema.apagado, display: "grid", placeItems: "center", color: aceso ? "#ea580c" : "rgba(255,255,255,.45)", visibility: visivel ? undefined : "hidden" }}>
      <Flame size={lado * 0.52} strokeWidth={2.4} fill={aceso ? "#fb923c" : "none"} />
    </div>
  );
};

/* ------------------------------------------------------------------------- *
 * ÁGUA — o mês em gotas (cada gota enche até a fração da meta)
 * ------------------------------------------------------------------------- */

const GOTA = "M50 4 C50 4 14 46 14 66 A36 36 0 0 0 86 66 C86 46 50 4 50 4 Z";

const Gota = ({ fracao, lado, cor, trilho, id }: { fracao: number; lado: number; cor: string; trilho: string; id: string }) => {
  const f = Math.max(0, Math.min(1, fracao));
  const y = 102 - f * 98;
  return (
    <svg width={lado} height={lado} viewBox="0 0 100 104" aria-hidden>
      <defs><clipPath id={`gota-${id}`}><path d={GOTA} /></clipPath></defs>
      <path d={GOTA} fill={trilho} />
      <rect x="0" y={y} width="100" height={104 - y} fill={cor} clipPath={`url(#gota-${id})`} />
    </svg>
  );
};

export const CardAgua = ({ d, formato }: { d: DadosAgua; formato: "stories" | "feed" }) => {
  const extra = useExtra();
  const tema = TEMAS.agua;
  const stories = formato === "stories";
  const total = diasNoMes(d.ano, d.mesIdx);
  const naMeta = d.porDia.filter((f) => f >= 1).length;
  const passo = stories ? 912 / 7 : 700 / 7;
  const inicio = (new Date(d.ano, d.mesIdx, 1).getDay() + 6) % 7;
  // (16/12) Stories em mês de 6 semanas: as 6 linhas ocupam a altura de 5 (a gota do dia 30 caía em cima dos números de baixo)
  const linhas = linhasDoCalendario(d.ano, d.mesIdx);
  const seis = stories && linhas > 5;
  // (16/12) na tela cheia as gotas crescem com o espaço que sobrou (linhaDoCalendario)
  const altoBase = passo * (seis ? 0.615 : 0.74);
  const alto = stories ? linhaDoCalendario(altoBase, 500, linhas, extra) : altoBase;
  const ladoDaGota = alto > altoBase ? alto * 0.9 : passo * (seis ? 0.56 : 0.66);
  const c = useCamada();
  return (
    <Moldura tipo="agua" formato={formato} periodo={mesAno(d.mesIdx, d.ano)}>
      <Heroi numero={String(naMeta)} rotulo={<>{palavra(naMeta, UNIDADES.dia)} na meta de água</>} sub={`em ${nomeDoMes(d.mesIdx)}`} base={stories ? 370 : 270} tema={tema} />
      <Na de={["apagado", "aceso"]} bloco="prova" style={{ position: "absolute", left: stories ? 0 : 106, top: stories ? 500 : 360, display: "grid", gridTemplateColumns: `repeat(7, ${passo}px)` }}>
        {LETRAS_DA_SEMANA.map((l, i) => (
          <div key={`l${i}`} style={{ width: passo, textAlign: "center", fontSize: passo * 0.26, fontWeight: 800, letterSpacing: ".08em", color: tema.suave, paddingBottom: passo * 0.08, visibility: c === "aceso" ? "hidden" : undefined }}>{l}</div>
        ))}
        {Array.from({ length: inicio }, (_, i) => <div key={`v${i}`} />)}
        {Array.from({ length: total }, (_, i) => {
          const dia = diaDoMes(d.ano, d.mesIdx, i + 1);
          const f = dia > d.hoje ? 0 : d.porDia[i] ?? 0;
          const cheia = c === "apagado" ? 0 : f;
          const visivel = c === "aceso" ? f > 0 : true;
          return (
            <div key={i} data-cel={i + 1} data-feito={f > 0 ? "" : undefined} style={{ width: passo, height: alto, display: "grid", placeItems: "center", visibility: visivel ? undefined : "hidden" }}>
              <Gota fracao={cheia} lado={ladoDaGota} cor="#ffffff" trilho={c === "aceso" ? "transparent" : dia > d.hoje ? "rgba(255,255,255,.06)" : tema.apagado} id={`${formato}-${i}`} />
            </div>
          );
        })}
      </Na>
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}>
        <Estatisticas tema={tema} tam={stories ? 64 : 54} itens={[
          { valor: porcento((naMeta / Math.max(1, d.porDia.length)) * 100), legenda: "dos dias do mês" },
          // 23/10: "anotados" = dias com algum copo registrado (antes contava todos os dias até hoje, anotados ou não)
          { valor: numeroBR(Math.min(total, d.porDia.filter((f) => f > 0).length)), legenda: `${palavra(d.porDia.filter((f) => f > 0).length, UNIDADES.dia)} anotados` },
        ]} />
      </div>
    </Moldura>
  );
};

/* ------------------------------------------------------------------------- *
 * SONO — uma barra por noite, a linha da meta
 * ------------------------------------------------------------------------- */

export const CardSono = ({ d, formato }: { d: DadosSono; formato: "stories" | "feed" }) => {
  const tema = TEMAS.sono;
  const stories = formato === "stories";
  const noites = d.horas.filter((h): h is number => h != null && h > 0);
  const naMeta = noites.filter((h) => h >= d.meta).length;
  const media = noites.length ? noites.reduce((s, h) => s + h, 0) / noites.length : 0;
  const W = 912, H = stories ? 400 : 300;
  const min = 4, max = 10;
  const y = (h: number) => H - ((Math.max(min, Math.min(max, h)) - min) / (max - min)) * H;
  const passo = W / Math.max(28, d.horas.length);
  const c = useCamada();
  return (
    <Moldura tipo="sono" formato={formato} periodo={mesAno(d.mesIdx, d.ano)}>
      <Heroi numero={String(naMeta)} rotulo={<>{palavra(naMeta, UNIDADES.noite)} com {numeroBR(d.meta, 1)} h ou mais</>} sub={`em ${nomeDoMes(d.mesIdx)}`} base={stories ? 370 : 300} tema={tema} />
      <Na de={["apagado", "aceso"]} bloco="prova" style={{ position: "absolute", left: 0, top: stories ? 640 : 470, width: W, height: H }}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden style={{ overflow: "visible" }}>
          {d.horas.map((h, i) => {
            if (h == null || h <= 0) return null;
            const bom = h >= d.meta;
            const mostra = c === "aceso" ? bom : true;
            const cor = bom && c !== "apagado" ? "#ffffff" : "rgba(255,255,255,.28)";
            return <rect key={i} data-cel={i + 1} data-feito={bom ? "" : undefined} x={i * passo + passo * 0.18} y={y(h)} width={passo * 0.64} height={H - y(h)} rx={passo * 0.32} fill={cor} visibility={mostra ? undefined : "hidden"} />;
          })}
          {c !== "aceso" && <line x1={0} x2={W} y1={y(d.meta)} y2={y(d.meta)} stroke="rgba(255,255,255,.75)" strokeWidth={3} strokeDasharray="10 10" />}
        </svg>
        {c !== "aceso" && <div style={{ position: "absolute", left: 0, top: -64, fontSize: 24, fontWeight: 800, letterSpacing: ".12em", color: "rgba(255,255,255,.9)", display: "flex", alignItems: "center", gap: 12 }}><span style={{ width: 40, borderTop: "3px dashed rgba(255,255,255,.8)" }} />META DE {numeroBR(d.meta, 1)} H</div>}
      </Na>
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}>
        <Estatisticas tema={tema} tam={stories ? 64 : 54} itens={[
          { valor: `${numeroBR(media, 1)} h`, legenda: "de sono, na média" },
          { valor: noites.length, legenda: `${palavra(noites.length, UNIDADES.noite)} anotadas` },
        ]} />
      </div>
    </Moldura>
  );
};

/* ------------------------------------------------------------------------- *
 * HÁBITO CAMPEÃO — o calendário do mês
 * ------------------------------------------------------------------------- */

export const CardHabitos = ({ d, formato }: { d: DadosHabitos; formato: "stories" | "feed" }) => {
  const extra = useExtra();
  const tema = TEMAS.habitos;
  const stories = formato === "stories";
  const feitos = diasMarcadosNoMes(d.ano, d.mesIdx, d.dias);
  const corrida = maiorCorrida(feitos);
  // (16/12) Stories em mês de 6 semanas (novembro/2026): a linha encolhe, como no Treino e nas Finanças — senão o dia 30 caía em cima dos números de baixo
  const linhas = linhasDoCalendario(d.ano, d.mesIdx);
  const seis = stories && linhas > 5;
  return (
    <Moldura tipo="habitos" formato={formato} periodo={mesAno(d.mesIdx, d.ano)}>
      <Heroi numero={String(feitos.length)} rotulo={<>{palavra(feitos.length, UNIDADES.dia)} de {d.habito.toLowerCase()}</>} sub={`em ${nomeDoMes(d.mesIdx)}`} base={stories ? 360 : 270} tema={tema} />
      <Na de={["apagado", "aceso"]} bloco="prova" style={{ position: "absolute", left: stories ? 0 : 60, right: stories ? 0 : 60, top: stories ? 520 : 350 }}>
        <CalendarioEmCamada ano={d.ano} mesIdx={d.mesIdx} feitos={new Set(feitos)} hoje={d.hoje} largura={stories ? 912 : 792} alturaLinha={stories ? linhaDoCalendario(seis ? 76 : 92, 520, linhas, extra) : 62} cores={coresDoCalendario(tema)} />
      </Na>
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}>
        <Estatisticas tema={tema} tam={stories ? 64 : 54} itens={[
          { valor: corrida, legenda: palavra(corrida, UNIDADES.diaSeguido) },
          { valor: porcento((feitos.length / Math.max(1, Number(d.hoje.slice(0, 7) === diaDoMes(d.ano, d.mesIdx, 1).slice(0, 7) ? Number(d.hoje.slice(8, 10)) : diasNoMes(d.ano, d.mesIdx)))) * 100), legenda: "dos dias do mês" },
        ]} />
      </div>
    </Moldura>
  );
};

/* ------------------------------------------------------------------------- *
 * METAS DO MÊS — os quadradinhos
 * ------------------------------------------------------------------------- */

const LARGURAS_DA_LINHA = [0.86, 0.62, 0.94, 0.5, 0.74, 0.68, 0.9, 0.56];

export const CardMetas = ({ d, formato }: { d: DadosMetas; formato: "stories" | "feed" }) => {
  const tema = TEMAS.metas;
  const stories = formato === "stories";
  const total = Math.max(d.total, d.feitas);
  const linhas = Array.from({ length: Math.min(total, stories ? 7 : 5) }, (_, i) => ({ feita: i < d.feitas, texto: d.mostrarTextos ? d.textos?.[i] : undefined }));
  const c = useCamada();
  const caixa = stories ? 78 : 60;
  return (
    <Moldura tipo="metas" formato={formato} periodo={mesAno(d.mesIdx, d.ano)}>
      <Heroi numero={`${d.feitas}/${total}`} rotulo={<>{palavra(total, UNIDADES.meta)} do mês {d.feitas === 1 ? "batida" : "batidas"}</>} sub={`em ${nomeDoMes(d.mesIdx)}`} base={stories ? 400 : 300} tema={tema} />
      <Na de={["apagado", "aceso"]} bloco="prova" style={{ position: "absolute", left: 0, right: 0, top: stories ? 560 : 400, display: "flex", flexDirection: "column", gap: stories ? 26 : 18 }}>
        {linhas.map((m, i) => {
          const marcada = m.feita && c !== "apagado";
          const mostra = c === "aceso" ? m.feita : true;
          return (
            <div key={i} data-cel={i + 1} data-feito={m.feita ? "" : undefined} style={{ display: "flex", alignItems: "center", gap: 26, height: caixa, visibility: mostra ? undefined : "hidden" }}>
              <div style={{ width: caixa, height: caixa, borderRadius: caixa * 0.26, border: marcada ? "none" : "6px solid rgba(255,255,255,.6)", background: marcada ? "#ffffff" : "transparent", display: "grid", placeItems: "center", color: tema.destaque, flexShrink: 0, boxSizing: "border-box" }}>
                {marcada && <Check size={caixa * 0.64} strokeWidth={3.8} />}
              </div>
              {m.texto ? (
                <span style={{ fontSize: stories ? 40 : 32, fontWeight: 800, color: "#fff", opacity: marcada ? 0.8 : 1, textDecoration: marcada ? "line-through" : undefined, textDecorationThickness: 4, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{m.texto}</span>
              ) : (
                // o texto da meta é da pessoa: por padrão a linha vai TAPADA (dá pra ver que existe, não o que é)
                <div style={{ position: "relative", height: caixa * 0.34, width: `${LARGURAS_DA_LINHA[i % LARGURAS_DA_LINHA.length] * 78}%`, borderRadius: 999, background: marcada ? "rgba(255,255,255,.34)" : "rgba(255,255,255,.18)" }}>
                  {marcada && <div style={{ position: "absolute", left: -10, right: -10, top: "50%", height: 5, marginTop: -2.5, borderRadius: 3, background: "#ffffff" }} />}
                </div>
              )}
            </div>
          );
        })}
      </Na>
    </Moldura>
  );
};

/* ------------------------------------------------------------------------- *
 * A INSÍGNIA QUE EVOLUIU — a moeda (vaga pra MoedaEstatica) nos raios
 * ------------------------------------------------------------------------- */

export const NIVEIS: Record<NivelMoeda, { nome: string; metal: [string, string, string] }> = {
  bronze: { nome: "Bronze", metal: ["#f3c6a0", "#c07a45", "#7a4524"] },
  prata: { nome: "Prata", metal: ["#f4f6f9", "#b9c2cd", "#6c7684"] },
  ouro: { nome: "Ouro", metal: ["#fff1b8", "#e3b341", "#9a6b12"] },
  platina: { nome: "Platina", metal: ["#f1f7fb", "#a9c3d6", "#5b7488"] },
  diamante: { nome: "Diamante", metal: ["#f2fbff", "#9fdcf5", "#3f86a8"] },
};

/** A VAGA da moeda: um disco de metal do nível com o ícone do módulo — até a MoedaEstatica chegar (ver o relatório). */
export const VagaDaMoeda = ({ nivel, cor, lado }: { nivel: NivelMoeda; cor: string; lado: number }) => {
  const [c1, c2, c3] = NIVEIS[nivel].metal;
  return (
    <div data-vaga-moeda="" style={{ width: lado, height: lado, borderRadius: "50%", background: `linear-gradient(145deg, ${c1}, ${c2} 45%, ${c3})`, display: "grid", placeItems: "center", boxShadow: "0 40px 70px -30px rgba(0,0,0,.6)" }}>
      <div style={{ width: lado * 0.8, height: lado * 0.8, borderRadius: "50%", background: `radial-gradient(circle at 35% 30%, ${cor}, #022c22)`, display: "grid", placeItems: "center", boxShadow: `inset 0 0 0 ${lado * 0.02}px ${c3}` }}>
        <PiggyBank size={lado * 0.34} color={c1} strokeWidth={2} />
      </div>
    </div>
  );
};

export const CardInsignia = ({ d, formato, moeda }: { d: DadosInsignia; formato: "stories" | "feed"; moeda?: ReactNode }) => {
  const tema = { ...TEMAS.insignia, modulo: d.moduloNome };
  const stories = formato === "stories";
  const lado = stories ? 700 : 460;
  const [c1, c2, c3] = NIVEIS[d.nivel].metal;
  const topoMoeda = stories ? 20 : 0;
  return (
    <Moldura
      tipo="insignia"
      formato={formato}
      tema={tema}
      marcaDagua={false}
      periodo="NOVO NÍVEL"
      cenario={
        <div style={{ position: "absolute", left: 540 - 900, top: CAIXA[formato].conteudo + topoMoeda + lado / 2 - 900, width: 1800, height: 1800, borderRadius: "50%", background: `repeating-conic-gradient(from 0deg, rgba(255,255,255,.10) 0deg 5deg, rgba(255,255,255,0) 5deg 15deg)`, WebkitMaskImage: "radial-gradient(closest-side, #000 20%, transparent 72%)", maskImage: "radial-gradient(closest-side, #000 20%, transparent 72%)" }} />
      }
    >
      <Na de={["aceso"]} bloco="prova" style={{ position: "absolute", left: (912 - lado) / 2, top: topoMoeda, width: lado, height: lado }}>
        {moeda ?? (d.imagem ? <img src={d.imagem} alt="" style={{ width: lado, height: lado, display: "block" }} /> : <VagaDaMoeda nivel={d.nivel} cor={d.cor} lado={lado} />)}
      </Na>
      <Na de="textos" bloco="rotulo" style={{ position: "absolute", left: 0, right: 0, top: topoMoeda + lado + (stories ? 50 : 24), textAlign: "center" }}>
        <Rotulo cor={c1} tam={stories ? 30 : 24} style={{ letterSpacing: ".22em" }}>{d.moduloNome} evoluiu</Rotulo>
        {d.de && (
          <div style={{ display: "inline-flex", alignItems: "center", gap: 18, marginTop: 26, fontSize: 28, fontWeight: 900, letterSpacing: ".14em" }}>
            <span style={{ padding: "12px 26px", borderRadius: 999, background: `linear-gradient(145deg, ${NIVEIS[d.de].metal[0]}, ${NIVEIS[d.de].metal[1]})`, color: "#1f1f24" }}>{NIVEIS[d.de].nome.toUpperCase()}</span>
            <span style={{ color: "rgba(255,255,255,.7)" }}>→</span>
            <span style={{ padding: "12px 26px", borderRadius: 999, background: `linear-gradient(145deg, ${c1}, ${c2})`, color: "#1f1f24" }}>{NIVEIS[d.nivel].nome.toUpperCase()}</span>
          </div>
        )}
      </Na>
      <Na de="textos" bloco="nivel" style={{ position: "absolute", left: 0, right: 0, top: topoMoeda + lado + (stories ? 190 : 150), textAlign: "center" }}>
        <div style={{ display: "inline-block", fontSize: stories ? 210 : 150, fontWeight: 900, letterSpacing: "-0.05em", lineHeight: 0.9, backgroundImage: `linear-gradient(180deg, ${c1} 10%, ${c2} 55%, ${c3} 100%)`, WebkitBackgroundClip: "text", backgroundClip: "text", WebkitTextFillColor: "transparent", color: c2 }}>
          {NIVEIS[d.nivel].nome.toUpperCase()}
        </div>
      </Na>
      {d.feito && (
        <Na de="textos" bloco="estatisticas" style={{ position: "absolute", left: 0, right: 0, bottom: 0, textAlign: "center", fontSize: stories ? 34 : 28, fontWeight: 700, color: "rgba(255,255,255,.88)" }}>
          {d.feito}
        </Na>
      )}
    </Moldura>
  );
};

/* ------------------------------------------------------------------------- *
 * A FIGURINHA LENDÁRIA — a arte da figurinha com o anel dourado
 * ------------------------------------------------------------------------- */

const NOME_RARIDADE = { comum: "comum", raro: "rara", epico: "épica", lendario: "lendária" } as const;

export const CardFigurinha = ({ d, formato }: { d: DadosFigurinha; formato: "stories" | "feed" }) => {
  const tema = TEMAS.figurinha;
  const stories = formato === "stories";
  const lado = stories ? 600 : 440;
  const brilha = d.raridade === "epico" || d.raridade === "lendario";
  return (
    <Moldura tipo="figurinha" formato={formato} marcaDagua={false} periodo={`✦ ${NOME_RARIDADE[d.raridade].toUpperCase()}`}
      cenario={<div style={{ position: "absolute", left: 540 - 700, top: CAIXA[formato].conteudo + lado / 2 - 700 + 30, width: 1400, height: 1400, borderRadius: "50%", background: "radial-gradient(closest-side, rgba(255,255,255,.75), rgba(255,255,255,0))" }} />}
    >
      <Na de={["aceso"]} bloco="prova" style={{ position: "absolute", left: (912 - lado) / 2, top: 30, width: lado, height: lado }}>
        {brilha && <AnelRaridadeSvg raridade={d.raridade as "epico" | "lendario"} tamanho={lado} />}
        <div style={{ position: "absolute", inset: 0, transform: "rotate(-5deg)" }}><Adesivo id={d.id} tamanho={lado} bordaGrossa /></div>
      </Na>
      <Na de="textos" bloco="rotulo" style={{ position: "absolute", left: 0, right: 0, top: lado + (stories ? 110 : 60), textAlign: "center" }}>
        <div style={{ fontSize: stories ? 120 : 90, fontWeight: 900, letterSpacing: "-0.05em", lineHeight: 0.95, color: tema.tinta }}>{d.titulo}</div>
        <div style={{ fontSize: stories ? 40 : 32, fontWeight: 700, color: tema.suave, marginTop: 22 }}>{d.descricao}</div>
      </Na>
      {d.colecao && (
        <Na de="textos" bloco="estatisticas" style={{ position: "absolute", left: 0, right: 0, bottom: 0, textAlign: "center" }}>
          <span style={{ display: "inline-block", padding: "14px 30px", borderRadius: 999, background: "rgba(31,31,36,.1)", fontSize: 30, fontWeight: 800, letterSpacing: ".06em", color: tema.tinta }}>{d.colecao}</span>
        </Na>
      )}
    </Moldura>
  );
};

/* ------------------------------------------------------------------------- *
 * O CARD GERAL — o número de qualquer insígnia, na cor da área
 * ------------------------------------------------------------------------- */

export const CardNumero = ({ d, formato }: { d: DadosNumero; formato: "stories" | "feed" }) => {
  const tema = temaDaCor(d.cor, d.modulo);
  const stories = formato === "stories";
  return (
    <Moldura tipo="numero" formato={formato} tema={tema} periodo={d.periodo}>
      <div style={{ position: "absolute", left: 0, right: 0, top: stories ? 260 : 150 }}>
        <Heroi numero={d.numero} rotulo={d.rotulo} sub={d.sub} base={stories ? 460 : 340} tema={tema} />
      </div>
    </Moldura>
  );
};

/* ------------------------------------------------------------------------- *
 * RETROSPECTIVA DE OUTUBRO (23/10) — Finanças sem "no azul", a abertura e o resumo
 * ------------------------------------------------------------------------- */

/** Finanças quando os gastos do mês não fecham a conta: só o que foi anotado (quantos e em que dias). */
export const CardLancamentos = ({ d, formato }: { d: DadosLancamentos; formato: "stories" | "feed" }) => {
  const extra = useExtra();
  const tema = TEMAS.lancamentos;
  const stories = formato === "stories";
  const feitos = diasMarcadosNoMes(d.ano, d.mesIdx, d.dias);
  const linhas = Math.ceil((((new Date(d.ano, d.mesIdx, 1).getDay() + 6) % 7) + diasNoMes(d.ano, d.mesIdx)) / 7);
  const corrida = maiorCorrida(feitos);
  return (
    <Moldura tipo="lancamentos" formato={formato} periodo={mesAno(d.mesIdx, d.ano)}>
      <Heroi numero={numeroBR(d.lancamentos)} rotulo={<>{d.lancamentos === 1 ? "lançamento anotado" : "lançamentos anotados"}</>} sub={`em ${nomeDoMes(d.mesIdx)}`} base={stories ? 360 : 260} tema={tema} />
      <Na de={["apagado", "aceso"]} bloco="prova" style={{ position: "absolute", left: stories ? 0 : 60, right: stories ? 0 : 60, top: stories ? 540 : 360 }}>
        <CalendarioEmCamada ano={d.ano} mesIdx={d.mesIdx} feitos={new Set(feitos)} hoje={d.hoje} largura={stories ? 912 : 792} alturaLinha={stories ? linhaDoCalendario(linhas > 5 ? 80 : 92, 540, linhas, extra) : (linhas > 5 ? 54 : 62)} cores={coresDoCalendario(tema)} />
      </Na>
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}>
        <Estatisticas tema={tema} tam={stories ? 64 : 54} itens={[
          { valor: feitos.length, legenda: `${palavra(feitos.length, UNIDADES.dia)} com lançamento` },
          ...(corrida >= 2 ? [{ valor: corrida, legenda: palavra(corrida, UNIDADES.diaSeguido) }] : []),
        ]} />
      </div>
    </Moldura>
  );
};

/** As cores e os ícones dos módulos da retrospectiva (os mesmos dos cards de cada um). */
export const MODULOS_DA_RETRO: Record<ModuloDaRetro, { nome: string; Icone: LucideIcon; cor: string }> = {
  financas: { nome: "Finanças", Icone: PiggyBank, cor: "#2563eb" },
  treino: { nome: "Treino", Icone: Dumbbell, cor: TEMAS.treinos.paradas[0] },
  rotina: { nome: "Rotina", Icone: Sprout, cor: TEMAS.habitos.paradas[0] },
  agua: { nome: "Água", Icone: Droplets, cor: TEMAS.agua.paradas[0] },
  leitura: { nome: "Leitura", Icone: BookOpen, cor: TEMAS.livros.paradas[0] },
  metas: { nome: "Metas", Icone: Flag, cor: TEMAS.metas.paradas[0] },
};

const MAGENTA = "#db2777";

/**
 * A ABERTURA (30/10 — a versão do Codex que o dono escolheu, no lugar do
 * calendário): grafite, "RETROSPECTIVA · OUT / 26", "Seu outubro," / "do seu
 * jeito." em magenta, a frase, e até 3 MINI-CARDS inclinados e sobrepostos,
 * cada um na cor do card do módulo com o MESMO número e rótulo do resumo
 * (dados de verdade: `destaques`, escolhidos em retro-outubro-dados.ts). Nunca
 * R$. Sem nenhum módulo com card, um mini-card só, com os dias com registro.
 *
 * O vídeo (video-card.tsx › roteiroDaAbertura) faz a entrada do Codex: as
 * linhas do título sobem por trás de uma máscara, a frase aparece e os
 * mini-cards entram um por um, de baixo. Cada mini-card é uma camada própria
 * (peca0…peca2), porque eles se sobrepõem.
 */
export interface PecaDaAbertura { numero: string; rotulo: string; cor: string }

/** O que vai nos mini-cards: os destaques (cor do módulo) ou, sem nenhum, os dias com registro. */
export const pecasDaAbertura = (d: DadosRetroAbertura): PecaDaAbertura[] => {
  if (d.doAno) return d.doAno.slice(0, 3).map((it) => ({ numero: it.numero, rotulo: it.rotulo, cor: it.modulo ? MODULOS_DA_RETRO[it.modulo].cor : MODULOS_DA_RETRO.metas.cor }));
  const destaques = (d.destaques ?? []).slice(0, 3);
  if (destaques.length) return destaques.map((it) => ({ numero: it.numero, rotulo: it.rotulo, cor: MODULOS_DA_RETRO[it.modulo].cor }));
  const n = diasMarcadosNoMes(d.ano, d.mesIdx, d.dias).length;
  return n > 0 ? [{ numero: String(n), rotulo: `${palavra(n, UNIDADES.dia)} com registro`, cor: MAGENTA }] : [];
};

interface LugarDaPeca { cx: number; cy: number; w: number; h: number; giro: number }

/** Onde fica cada mini-card (centro, tamanho, giro em graus), por formato e quantidade — o leque do Codex.
 *  (16/12) Com 3, mais abertos e menos inclinados: o da direita tapava o "dias de treino" do meio. */
export const LUGARES_DAS_PECAS: Record<"stories" | "feed", Record<1 | 2 | 3, LugarDaPeca[]>> = {
  stories: {
    3: [
      { cx: 236, cy: 1112, w: 292, h: 384, giro: -4 },
      { cx: 541, cy: 1168, w: 292, h: 384, giro: 2 },
      { cx: 846, cy: 1094, w: 292, h: 384, giro: 5 },
    ],
    2: [
      { cx: 366, cy: 1118, w: 318, h: 416, giro: -7 },
      { cx: 706, cy: 1150, w: 318, h: 416, giro: 6 },
    ],
    1: [{ cx: 540, cy: 1136, w: 400, h: 500, giro: -5 }],
  },
  feed: {
    3: [
      { cx: 252, cy: 806, w: 276, h: 350, giro: -4 },
      { cx: 541, cy: 852, w: 276, h: 350, giro: 2 },
      { cx: 830, cy: 792, w: 276, h: 350, giro: 5 },
    ],
    2: [
      { cx: 378, cy: 816, w: 296, h: 370, giro: -7 },
      { cx: 696, cy: 842, w: 296, h: 370, giro: 6 },
    ],
    1: [{ cx: 540, cy: 826, w: 350, h: 430, giro: -5 }],
  },
};

/** O corpo do número do mini-card: o maior que cabe na largura (dígitos do Inter Black ≈ 0,64 em). */
export const tamDoNumeroDaPeca = (numero: string, w: number, h: number) => {
  const livre = w - 2 * Math.round(w * 0.117);
  const caracteres = Math.max(1, numero.replace(/\s/g, "").length);
  return Math.round(Math.min(h * 0.35, livre / (0.66 * caracteres)));
};

const MiniCard = ({ peca, lugar, indice }: { peca: PecaDaAbertura; lugar: LugarDaPeca; indice: number }) => {
  const { w, h } = lugar;
  const pad = Math.round(w * 0.117);
  const tamNumero = tamDoNumeroDaPeca(peca.numero, w, h);
  const tamRotulo = Math.round(w * 0.108);
  const ponto = Math.round(w * 0.103);
  const vao = Math.round((w - 2 * pad - 5 * ponto) / 4);
  return (
    <Na de={`peca${indice}` as CamadaDaPeca} bloco={`peca${indice}`} style={{ position: "absolute", left: lugar.cx - w / 2, top: lugar.cy - h / 2, width: w, height: h, transform: `rotate(${lugar.giro}deg)`, zIndex: indice + 1 }}>
      <div data-mini-card={indice} style={{ position: "relative", width: w, height: h, borderRadius: Math.round(w * 0.08), background: peca.cor, boxShadow: "0 14px 30px rgba(0,0,0,.32)", color: "#ffffff", overflow: "hidden" }}>
        <div style={{ position: "absolute", left: pad, right: pad, top: Math.round(h * 0.16) }}>
          <div style={{ fontSize: tamNumero, fontWeight: 900, letterSpacing: "-0.05em", lineHeight: 1, fontVariantNumeric: "tabular-nums", marginLeft: -Math.round(tamNumero * 0.04), whiteSpace: "nowrap" }}>{peca.numero}</div>
          <div style={{ marginTop: Math.round(h * 0.035), fontSize: tamRotulo, fontWeight: 800, letterSpacing: "-0.015em", lineHeight: 1.12, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{peca.rotulo}</div>
        </div>
        <div style={{ position: "absolute", left: pad, bottom: Math.round(h * 0.12), display: "flex", gap: vao }}>
          {Array.from({ length: 5 }, (_, k) => <div key={k} style={{ width: ponto, height: ponto, borderRadius: Math.round(ponto * 0.27), background: "rgba(255,255,255,.22)" }} />)}
        </div>
      </div>
    </Na>
  );
};

/** As medidas da abertura (o vídeo usa as mesmas). */
const ABERTURA = {
  stories: { topo: 238, titulo: 392, tamTitulo: 134, sub: 760, tamSub: 41, assinatura: 1582, icone: 63 },
  feed: { topo: 64, titulo: 168, tamTitulo: 116, sub: 470, tamSub: 36, assinatura: 1206, icone: 58 },
} as const;

export const CardRetroAbertura = ({ d, formato }: { d: DadosRetroAbertura; formato: "stories" | "feed" }) => {
  const c = useCamada();
  const extra = useExtra();
  const tema = TEMAS["retro-abertura"];
  const { w } = FORMATOS[formato];
  const h = FORMATOS[formato].h + extra;
  const m = ABERTURA[formato];
  const pecas = pecasDaAbertura(d);
  // tela cheia (extra > 0): os mini-cards descem 60% do que sobrou, a assinatura vai pro pé
  const lugares = (pecas.length ? LUGARES_DAS_PECAS[formato][pecas.length as 1 | 2 | 3] : []).map((l) => (extra ? { ...l, cy: l.cy + Math.round(extra * 0.6) } : l));
  const comFundo = c === "tudo" || c === "fundo";
  // (16/12) "Seu novembro," é mais largo que "Seu outubro,": no Stories e na tela cheia a vírgula furava a margem
  const tamTitulo = formato === "stories" && !d.doAno && nomeDoMes(d.mesIdx).length >= 8 ? 126 : m.tamTitulo;
  const semAssinatura = useContext(SemAssinaturaCtx);
  const linha = { fontSize: tamTitulo, fontWeight: 900, letterSpacing: "-0.032em", lineHeight: 1.2, whiteSpace: "nowrap" } as const;
  return (
    <div data-cartao-share="retro-abertura" data-formato={formato} data-camada={c} style={{ position: "relative", width: w, height: h, overflow: "hidden", fontFamily: INTER, WebkitFontSmoothing: "antialiased", background: comFundo ? "linear-gradient(172deg, #2c2b31 0%, #232228 55%, #1d1c21 100%)" : "transparent", color: tema.tinta }}>
      <Na de="fundo" bloco="cabecalho" style={{ position: "absolute", left: MARGEM, right: MARGEM, top: m.topo, height: 60, display: "flex", alignItems: "center", justifyContent: "space-between", color: "#d6d0d8" }}>
        <span style={{ fontSize: formato === "stories" ? 32 : 28, fontWeight: 800, letterSpacing: ".1em" }}>RETROSPECTIVA</span>
        <span style={{ fontSize: formato === "stories" ? 30 : 26, fontWeight: 700, letterSpacing: ".01em" }}>{d.doAno ? d.ano : <>{mesCurto(d.mesIdx)} / {String(d.ano).slice(-2)}</>}</span>
      </Na>
      <div style={{ position: "absolute", left: MARGEM - 6, top: m.titulo }}>
        <Na de="textos" bloco="titulo1" style={{ ...linha, color: "#fffdf8" }}>Seu {d.doAno ? d.ano : nomeDoMes(d.mesIdx)},</Na>
        <Na de="textos" bloco="titulo2" style={{ ...linha, color: MAGENTA }}>do seu jeito.</Na>
      </div>
      <Na de="textos" bloco="sub" style={{ position: "absolute", left: MARGEM, right: MARGEM, top: m.sub, fontSize: m.tamSub, fontWeight: 500, letterSpacing: "-0.01em", lineHeight: 1.2, color: "#e4dee6" }}>
        {d.pouco ? "O que você registrou também conta." : `Os detalhes que fizeram o seu ${d.doAno ? "ano" : "mês"}.`}
      </Na>
      {pecas.map((p, i) => <MiniCard key={i} peca={p} lugar={lugares[i]} indice={i} />)}
      {!semAssinatura && <Na de="textos" bloco="assinatura" style={{ position: "absolute", left: MARGEM, top: m.assinatura + extra }}>
        <AssinaturaDoMes tom="#fffdf8" icone={m.icone} frase={d.doAno ? "seu ano, do seu jeito" : undefined} />
      </Na>}
    </div>
  );
};

/** Um bloco do resumo: a cor do módulo, o ícone, o número e o rótulo. É uma "casa": o vídeo acende um por um. */
const BlocoDoResumo = ({ item, w, h, indice }: { item: DadosRetroResumo["itens"][number]; w: number; h: number; indice: number }) => {
  const c = useCamada();
  const { nome, Icone, cor } = MODULOS_DA_RETRO[item.modulo];
  const aceso = c !== "apagado";
  const conteudo = c === "tudo" || c === "aceso";
  const pad = Math.round(h * 0.13);
  return (
    <div data-cel={indice + 1} data-feito="" style={{ width: w, height: h, borderRadius: Math.round(h * 0.14), background: aceso ? cor : "rgba(255,255,255,.07)", boxSizing: "border-box", padding: pad, display: "flex", flexDirection: "column", justifyContent: "space-between", color: "#ffffff", visibility: c === "fundo" || c === "textos" ? "hidden" : undefined, overflow: "hidden", position: "relative" }}>
      {conteudo && (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Icone size={Math.round(h * 0.13)} strokeWidth={2.6} />
            <Rotulo cor="#ffffff" tam={Math.round(h * 0.085)}>{nome}</Rotulo>
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: Math.round(h * (item.numero.length > 4 ? 0.3 : 0.38)), fontWeight: 900, letterSpacing: "-0.05em", lineHeight: 0.9, fontVariantNumeric: "tabular-nums" }}>{item.numero}</div>
            <div style={{ fontSize: Math.round(h * 0.1), fontWeight: 800, marginTop: Math.round(h * 0.04), lineHeight: 1.1, opacity: 0.92, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{item.rotulo}</div>
          </div>
        </>
      )}
    </div>
  );
};

/** O RESUMO: "Meu outubro" e um bloco colorido por módulo, que entram um por um. */
export const CardRetroResumo = ({ d, formato }: { d: DadosRetroResumo; formato: "stories" | "feed" }) => {
  const tema = TEMAS["retro-resumo"];
  const stories = formato === "stories";
  const itens = d.itens.slice(0, 6);
  const gap = stories ? 20 : 16;
  const largura = 912;
  const w = itens.length === 1 ? largura : (largura - gap) / 2;
  // poucos módulos: blocos mais altos (um bloco solto de 220 px deixava o card vazio)
  const h = itens.length <= 2 ? (stories ? 360 : 240) : stories ? 220 : 160;
  return (
    <Moldura tipo="retro-resumo" formato={formato} periodo={mesAno(d.mesIdx, d.ano)} marcaDagua={false}>
      <Na de="textos" bloco="titulo" style={{ fontSize: stories ? 130 : 92, fontWeight: 900, letterSpacing: "-0.06em", lineHeight: 0.9, color: tema.tinta }}>
        Meu<br /><span style={{ color: MAGENTA }}>{nomeDoMes(d.mesIdx)}</span>
      </Na>
      {itens.length > 0 ? (
        <Na de={["apagado", "aceso"]} bloco="prova" style={{ position: "absolute", left: 0, right: 0, top: stories ? 290 : 204, display: "flex", flexWrap: "wrap", gap }}>
          {itens.map((it, i) => <BlocoDoResumo key={it.modulo} item={it} w={w} h={h} indice={i} />)}
        </Na>
      ) : (
        // pouco dado, nenhum módulo com o mínimo: o número dos dias com registro (nunca um resumo vazio)
        <div style={{ position: "absolute", left: 0, right: 0, top: stories ? 380 : 260 }}>
          <Heroi numero={String(d.diasComRegistro)} rotulo={<>{palavra(d.diasComRegistro, UNIDADES.dia)} com registro</>} sub={`em ${nomeDoMes(d.mesIdx)}`} base={stories ? 400 : 280} tema={tema} />
        </div>
      )}
      {itens.length > 0 && <div style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}>
        <Estatisticas tema={tema} tam={stories ? 64 : 54} itens={[
          { valor: d.diasComRegistro, legenda: `${palavra(d.diasComRegistro, UNIDADES.dia)} com registro` },
          ...(itens.length > 1 ? [{ valor: itens.length, legenda: "áreas da vida no CORE" }] : []),
        ]} />
      </div>}
    </Moldura>
  );
};

/* ------------------------------------------------------------------------- *
 * POUCO USO (30/10): o caminho próprio de quem usou pouco, no estilo do Codex
 * ("um registro" e "sem registros"): abertura → 1 card por módulo usado (no
 * máximo 3) → fechamento acolhedor. E a tela de quem não tem nenhum registro.
 * ------------------------------------------------------------------------- */

/** O card de verdade de cada módulo: a cor (tema) e o ícone do card pouco uso vêm dele. */
const TIPO_DO_MODULO: Record<ModuloDaRetro, DadosCard["tipo"]> = { financas: "lancamentos", treino: "treinos", rotina: "habitos", agua: "agua", leitura: "livros", metas: "metas" };
export const TEMA_DO_MODULO: Record<ModuloDaRetro, TemaDoCard> = {
  financas: TEMAS.lancamentos, treino: TEMAS.treinos, rotina: TEMAS.habitos, agua: TEMAS.agua, leitura: TEMAS.livros, metas: TEMAS.metas,
};

const DIA_DA_SEMANA = ["DOMINGO", "SEGUNDA", "TERÇA", "QUARTA", "QUINTA", "SEXTA", "SÁBADO"];
const DIA_DA_SEMANA_CURTO = ["DOM", "SEG", "TER", "QUA", "QUI", "SEX", "SÁB"];
const semanaDe = (dia: string) => { const [a, m, d] = dia.split("-").map(Number); return new Date(a, m - 1, d).getDay(); };
const numeroDoDia = (dia: string) => Number(dia.slice(8, 10));
/** "1, 3 e 8" */
export const listaDeDias = (dias: string[]) => { const n = dias.map((d) => String(numeroDoDia(d))); return n.length <= 1 ? n.join("") : `${n.slice(0, -1).join(", ")} e ${n[n.length - 1]}`; };

/** A prova do pouco uso: QUANDO aconteceu. 1 dia = o dia grande (Codex); 2–4 = os dias lado a lado; 5+ = a lista. */
const DiasDoPouco = ({ dias, mesIdx, stories, tinta }: { dias: string[]; mesIdx: number; stories: boolean; tinta?: string }) => {
  const pad = stories ? 48 : 40;
  const caixa: CSSProperties = { borderRadius: stories ? 32 : 28, background: tinta ? "rgba(31,31,36,.08)" : "rgba(255,255,255,.10)", padding: pad, boxSizing: "border-box", color: tinta ?? "#ffffff" };
  const deMes = `de ${nomeDoMes(mesIdx)}`;
  if (dias.length === 1) {
    return (
      <div style={{ ...caixa, height: stories ? 370 : 300, display: "flex", flexDirection: "column", justifyContent: "center" }}>
        <div style={{ fontSize: stories ? 35 : 30, fontWeight: 700, letterSpacing: ".04em" }}>{DIA_DA_SEMANA[semanaDe(dias[0])]}</div>
        <div style={{ display: "flex", alignItems: "baseline", gap: stories ? 44 : 34 }}>
          <span style={{ fontSize: stories ? 205 : 160, fontWeight: 900, letterSpacing: "-0.05em", lineHeight: 1 }}>{numeroDoDia(dias[0])}</span>
          <span style={{ fontSize: stories ? 57 : 46, fontWeight: 800, letterSpacing: "-0.02em" }}>{deMes}</span>
        </div>
      </div>
    );
  }
  if (dias.length <= 4) {
    return (
      <div style={{ ...caixa, height: stories ? 370 : 300, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
        <div style={{ display: "flex", gap: stories ? 28 : 22 }}>
          {dias.map((d) => (
            <div key={d} style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: stories ? 30 : 26, fontWeight: 700, letterSpacing: ".04em", opacity: 0.9 }}>{DIA_DA_SEMANA_CURTO[semanaDe(d)]}</div>
              <div style={{ fontSize: stories ? (dias.length <= 2 ? 170 : 140) : (dias.length <= 2 ? 136 : 112), fontWeight: 900, letterSpacing: "-0.05em", lineHeight: 1 }}>{numeroDoDia(d)}</div>
            </div>
          ))}
        </div>
        <div style={{ fontSize: stories ? 50 : 42, fontWeight: 800, letterSpacing: "-0.02em" }}>{deMes}</div>
      </div>
    );
  }
  return (
    <div style={{ ...caixa }}>
      <div style={{ fontSize: stories ? 64 : 52, fontWeight: 900, letterSpacing: "-0.03em", lineHeight: 1.15 }}>{listaDeDias(dias)}</div>
      <div style={{ fontSize: stories ? 50 : 42, fontWeight: 800, letterSpacing: "-0.02em", marginTop: 12 }}>{deMes}</div>
    </div>
  );
};

/** Um módulo usado, no pouco uso: o número, o rótulo, os dias em que aconteceu e "Um pedaço do seu mês, guardado." */
export const CardRetroPouco = ({ d, formato }: { d: DadosRetroPouco; formato: "stories" | "feed" }) => {
  const tema = TEMA_DO_MODULO[d.modulo];
  const stories = formato === "stories";
  return (
    <Moldura tipo={TIPO_DO_MODULO[d.modulo]} tema={tema} modulo={MODULOS_DA_RETRO[d.modulo].nome} formato={formato} periodo={mesAno(d.mesIdx, d.ano)} assinaturaDoMes>
      <Heroi numero={d.numero} rotulo={d.rotulo} base={stories ? 380 : 270} tema={tema} />
      {d.dias.length > 0 && (
        <Na de="aceso" bloco="prova" style={{ position: "absolute", left: 0, right: 0, top: stories ? 548 : 430 }}>
          <DiasDoPouco dias={d.dias} mesIdx={d.mesIdx} stories={stories} />
        </Na>
      )}
      <Na de="textos" bloco="estatisticas" style={{ position: "absolute", left: 0, right: 0, bottom: stories ? 50 : 150, fontSize: stories ? 43 : 38, fontWeight: 700, letterSpacing: "-0.01em", color: tema.tinta }}>
        Um pedaço do seu mês, guardado.
      </Na>
    </Moldura>
  );
};


/* ------------------------------------------------------------------------- *
 * (02/11) TELA CHEIA: o PERFIL do mês e os EXTRAS de quem usou pouco
 * ------------------------------------------------------------------------- */

/** "Constância de ferro" → ["Constância", "de ferro"] (duas linhas equilibradas; palavra única fica numa). */
export const linhasDoNomeDoPerfil = (nome: string): string[] => {
  const p = nome.trim().split(/\s+/).filter(Boolean);
  if (p.length <= 1) return p;
  let melhor = [p.join(" ")];
  let pior = Infinity;
  for (let i = 1; i < p.length; i++) {
    const a = p.slice(0, i).join(" "), b = p.slice(i).join(" ");
    const m = Math.max(a.length, b.length);
    if (m < pior) { pior = m; melhor = [a, b]; }
  }
  return melhor;
};
/** O maior corpo que cabe em 912 px (Inter Black ≈ 0,6 em por letra), entre 120 e 196. */
export const tamDoNomeDoPerfil = (linhas: string[]) => Math.round(Math.max(120, Math.min(196, 912 / (0.6 * Math.max(1, ...linhas.map((l) => l.length))))));

/**
 * O PERFIL: "Seu outubro foi…" → (o vídeo segura um instante) → o NOME do perfil sobe → a frase com o número
 * de verdade → "e também" com até 2 outros destaques. Na cor do módulo que deu o perfil.
 */
export const CardRetroPerfil = ({ d, formato }: { d: DadosRetroPerfil; formato: "stories" | "feed" }) => {
  const tema = TEMA_DO_MODULO[d.modulo];
  const stories = formato === "stories";
  const { Icone } = MODULOS_DA_RETRO[d.modulo];
  const linhas = linhasDoNomeDoPerfil(d.nome);
  const tam = Math.round(tamDoNomeDoPerfil(linhas) * (stories ? 1 : 0.8));
  return (
    <Moldura tipo="retro-perfil" tema={tema} modulo="Perfil do mês" icone={Icone} formato={formato} periodo={mesAno(d.mesIdx, d.ano)} assinaturaDoMes>
      <Na de="textos" bloco="titulo" style={{ marginTop: stories ? 24 : 0, fontSize: stories ? 76 : 60, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.05, color: tema.suave }}>
        Seu {nomeDoMes(d.mesIdx)} foi…
      </Na>
      <Na de="aceso" bloco="prova" style={{ position: "absolute", left: 0, right: 0, top: stories ? 180 : 120 }}>
        <div style={{ width: stories ? 132 : 104, height: stories ? 132 : 104, borderRadius: "50%", background: "#ffffff", color: tema.destaque, display: "grid", placeItems: "center", marginBottom: stories ? 34 : 22, boxShadow: "0 18px 40px -18px rgba(0,0,0,.45)" }}>
          <Icone size={stories ? 70 : 56} strokeWidth={2.4} />
        </div>
        <div data-perfil-nome="" style={{ fontSize: tam, fontWeight: 900, letterSpacing: "-0.05em", lineHeight: 0.98, color: tema.tinta, marginLeft: -6 }}>
          {linhas.map((l, i) => <div key={i} style={{ whiteSpace: "nowrap" }}>{l}</div>)}
        </div>
      </Na>
      <Na de="textos" bloco="legenda" style={{ position: "absolute", left: 0, right: 0, top: (stories ? 180 + 166 : 120 + 126) + linhas.length * tam * 0.98 + (stories ? 36 : 22), fontSize: stories ? 52 : 42, fontWeight: 800, letterSpacing: "-0.02em", lineHeight: 1.2, color: tema.tinta }}>
        {d.frase}
      </Na>
      {d.tambem.length > 0 && (
        <Na de="textos" bloco="estatisticas" style={{ position: "absolute", left: 0, right: 0, bottom: stories ? 30 : 10 }}>
          <div style={{ fontSize: stories ? 26 : 22, fontWeight: 800, letterSpacing: ".14em", color: tema.suave, marginBottom: 16 }}>E TAMBÉM</div>
          <div style={{ display: "flex", flexDirection: "column", gap: stories ? 14 : 10 }}>
            {d.tambem.slice(0, 2).map((it) => {
              const m = MODULOS_DA_RETRO[it.modulo];
              return (
                <div key={it.modulo} style={{ display: "flex", alignItems: "center", gap: 22, height: stories ? 100 : 80, padding: "0 30px", borderRadius: 26, background: "rgba(255,255,255,.13)", color: "#ffffff" }}>
                  <m.Icone size={stories ? 40 : 32} strokeWidth={2.5} />
                  <span style={{ fontSize: stories ? 54 : 44, fontWeight: 900, letterSpacing: "-0.04em", fontVariantNumeric: "tabular-nums" }}>{it.numero}</span>
                  <span style={{ fontSize: stories ? 34 : 28, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{it.rotulo}</span>
                </div>
              );
            })}
          </div>
        </Na>
      )}
    </Moldura>
  );
};

const EXTRAS: Record<DadosRetroExtra["extra"], { Icone: LucideIcon; modulo: string; fim: string }> = {
  dias: { Icone: CalendarCheck, modulo: "Seus dias", fim: "Cada dia anotado conta." },
  figurinhas: { Icone: Sticker, modulo: "Figurinhas", fim: "Guardadas no seu álbum." },
  primeiro: { Icone: Footprints, modulo: "Começo", fim: "Foi aqui que o mês começou." },
};

/** Um extra do pouco uso: o número, o rótulo, quando foi e uma frase curta. */
export const CardRetroExtra = ({ d, formato }: { d: DadosRetroExtra; formato: "stories" | "feed" }) => {
  const e = EXTRAS[d.extra];
  const tema = d.extra === "figurinhas" ? TEMAS.figurinha : d.extra === "primeiro" && d.modulo ? TEMA_DO_MODULO[d.modulo] : TEMAS["retro-extra"];
  const stories = formato === "stories";
  const claro = tema.tinta !== "#ffffff";
  return (
    <Moldura tipo="retro-extra" tema={tema} modulo={e.modulo} icone={e.Icone} formato={formato} periodo={mesAno(d.mesIdx, d.ano)} assinaturaDoMes>
      <Heroi numero={d.numero} rotulo={d.rotulo} sub={d.sub} base={stories ? 380 : 270} tema={tema} />
      {d.dias.length > 0 && (
        <Na de="aceso" bloco="prova" style={{ position: "absolute", left: 0, right: 0, top: stories ? 610 : 470 }}>
          <DiasDoPouco dias={d.dias} mesIdx={d.mesIdx} stories={stories} tinta={claro ? tema.tinta : undefined} />
        </Na>
      )}
      <Na de="textos" bloco="estatisticas" style={{ position: "absolute", left: 0, right: 0, bottom: stories ? 50 : 150, fontSize: stories ? 43 : 38, fontWeight: 700, letterSpacing: "-0.01em", color: tema.tinta }}>
        {e.fim}
      </Na>
    </Moldura>
  );
};

/** As medidas do papel do Codex (fechamento e "sem registros"). */
const PAPEL = {
  stories: { topo: 238, titulo: 448, tamTitulo: 124, texto: 900, tamTexto: 53, caixa: 1196, assinatura: 1582, icone: 63 },
  feed: { topo: 64, titulo: 190, tamTitulo: 108, texto: 520, tamTexto: 44, caixa: 840, assinatura: 1206, icone: 58 },
} as const;
const TINTA = "#25242a";

/** O papel do Codex: cabeçalho, título em 2 linhas, um texto, um extra (as áreas), a caixa do convite e a assinatura. */
const Papel = ({ tipo, formato, mesIdx, ano, titulo, texto, extra, convite }: { tipo: DadosCard["tipo"]; formato: "stories" | "feed"; mesIdx: number; ano: number; titulo: [ReactNode, ReactNode]; texto: ReactNode; extra?: ReactNode; convite: [string, string] }) => {
  const c = useCamada();
  const extraH = useExtra();
  const { w } = FORMATOS[formato];
  const h = FORMATOS[formato].h + extraH;
  const m = PAPEL[formato];
  const stories = formato === "stories";
  const comFundo = c === "tudo" || c === "fundo";
  return (
    <div data-cartao-share={tipo} data-formato={formato} data-camada={c} style={{ position: "relative", width: w, height: h, overflow: "hidden", fontFamily: INTER, WebkitFontSmoothing: "antialiased", background: comFundo ? "#f5f0e6" : "transparent", color: TINTA }}>
      <Na de="fundo" bloco="cabecalho" style={{ position: "absolute", left: MARGEM, right: MARGEM, top: m.topo, height: 60, display: "flex", alignItems: "center", fontSize: stories ? 35 : 30, fontWeight: 800, letterSpacing: ".05em" }}>
        {mesAno(mesIdx, ano)}
      </Na>
      <Na de="textos" bloco="titulo" style={{ position: "absolute", left: MARGEM - 4, right: MARGEM, top: m.titulo, fontSize: m.tamTitulo, fontWeight: 900, letterSpacing: "-0.04em", lineHeight: 1.19 }}>
        <div>{titulo[0]}</div>
        <div>{titulo[1]}</div>
      </Na>
      <Na de="textos" bloco="rotulo" style={{ position: "absolute", left: MARGEM, right: MARGEM, top: m.texto, fontSize: m.tamTexto, fontWeight: 500, letterSpacing: "-0.01em", lineHeight: 1.36 }}>
        {texto}
        {extra}
      </Na>
      <Na de="aceso" bloco="prova" style={{ position: "absolute", left: MARGEM, right: MARGEM, top: m.caixa + Math.round(extraH * 0.6), borderRadius: 28, background: "rgba(230,41,131,.075)", padding: stories ? "34px 42px" : "28px 36px" }}>
        <div style={{ fontSize: stories ? 45 : 38, fontWeight: 800, letterSpacing: "-0.02em", lineHeight: 1.25 }}>{convite[0]}</div>
        <div style={{ fontSize: stories ? 39 : 33, fontWeight: 500, lineHeight: 1.3, marginTop: 4 }}>{convite[1]}</div>
      </Na>
      <Na de="textos" bloco="assinatura" style={{ position: "absolute", left: MARGEM, top: m.assinatura + extraH }}>
        <AssinaturaDoMes tom={TINTA} icone={m.icone} />
      </Na>
    </div>
  );
};

/** O FECHAMENTO do pouco uso: "O que fica de outubro." + os dias com registro + as áreas + o convite pra novembro. Compartilhável. */
export const CardRetroFechamento = ({ d, formato }: { d: DadosRetroFechamento; formato: "stories" | "feed" }) => {
  const stories = formato === "stories";
  const proximo = nomeDoMes((d.mesIdx + 1) % 12);
  return (
    <Papel
      tipo="retro-fechamento" formato={formato} mesIdx={d.mesIdx} ano={d.ano}
      titulo={["O que fica", <span key="m">de {nomeDoMes(d.mesIdx)}<span style={{ color: MAGENTA }}>.</span></span>]}
      texto={d.diasComRegistro > 0
        ? <><b style={{ fontWeight: 800 }}>{d.diasComRegistro} {palavra(d.diasComRegistro, UNIDADES.dia)}</b> com registro<br />no CORE.</>
        : <>Seus registros de {nomeDoMes(d.mesIdx)}<br />no CORE.</>}
      extra={d.modulos.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: stories ? 14 : 12, marginTop: stories ? 34 : 26 }}>
          {d.modulos.map((mod) => {
            const { nome, Icone, cor } = MODULOS_DA_RETRO[mod];
            return (
              <span key={mod} style={{ display: "inline-flex", alignItems: "center", gap: 12, height: stories ? 66 : 56, padding: stories ? "0 28px 0 22px" : "0 24px 0 18px", borderRadius: 999, background: cor, color: "#ffffff", fontSize: stories ? 32 : 27, fontWeight: 800 }}>
                <Icone size={stories ? 30 : 26} strokeWidth={2.5} />{nome}
              </span>
            );
          })}
        </div>
      )}
      convite={[`${capitalizar(proximo)} pode continuar`, "com o que fizer sentido para você."]}
    />
  );
};

/** SEM REGISTROS: a tela acolhedora do Codex, sem dado e sem conquista inventada. */
export const CardRetroVazio = ({ d, formato }: { d: DadosRetroVazio; formato: "stories" | "feed" }) => (
  <Papel
    tipo="retro-vazio" formato={formato} mesIdx={d.mesIdx} ano={d.ano}
    titulo={["Seu mês não", "cabe só aqui."]}
    texto={<>{capitalizar(nomeDoMes(d.mesIdx))} ainda não tem<br />registros no CORE.</>}
    convite={[`${capitalizar(nomeDoMes((d.mesIdx + 1) % 12))} pode começar`, "com o que fizer sentido para você."]}
  />
);

/* ------------------------------------------------------------------------- *
 * O ADESIVO — o cartão branco com fundo transparente, pra pôr na própria foto
 * ------------------------------------------------------------------------- */

interface ResumoDoAdesivo { numero: string; rotulo: string; sub?: string; cor: string; Icone: LucideIcon; modulo: string; prova?: ReactNode }

/** O que vai no adesivo de cada tipo (o número, a frase e uma prova pequena). */
export const resumoDoAdesivo = (d: DadosCard): ResumoDoAdesivo => {
  const t = TEMAS[d.tipo];
  const base = { cor: t.destaque, Icone: ICONES[d.tipo], modulo: t.modulo };
  switch (d.tipo) {
    case "treinos": {
      if (d.periodo === "total") { const n = new Set(d.dias).size; const ini = [...new Set(d.dias)].sort()[0] ?? d.hoje; const { mesIdx, ano } = lerMesId(ini.slice(0, 7)); return { ...base, numero: numeroBR(n), rotulo: palavra(n, UNIDADES.treino), sub: desdeMes(mesIdx, ano, d.ano) }; }
      const f = diasMarcadosNoMes(d.ano, d.mesIdx, d.dias);
      return { ...base, numero: String(f.length), rotulo: palavra(f.length, UNIDADES.treino), sub: `em ${nomeDoMes(d.mesIdx)}`, prova: <CalendarioDoMes ano={d.ano} mesIdx={d.mesIdx} feitos={new Set(f)} hoje={d.hoje} largura={560} alturaLinha={62} cores={{ letras: "#8a8175", feito: t.destaque, feitoTexto: "#fff", vazio: "rgba(31,31,36,.06)", vazioTexto: "#8a8175", futuro: "transparent", futuroTexto: "#c9c3b8" }} /> };
    }
    case "azul": { const u = d.meses[d.meses.length - 1]; const { mesIdx } = lerMesId(u?.mes ?? "1970-01"); return { ...base, cor: "#1d4ed8", numero: u?.pct != null ? porcento(u.pct) : String(d.meses.length), rotulo: "no azul", sub: u?.pct != null ? `sobrou em ${nomeDoMes(mesIdx)}` : `${palavra(d.meses.length, UNIDADES.mes)} seguidos` }; }
    case "poupanca": return { ...base, numero: porcento(d.pct), rotulo: "guardado", sub: `do que ganhei em ${nomeDoMes(d.mesIdx)}` };
    case "livros": return { ...base, numero: String(d.livros.length), rotulo: `${palavra(d.livros.length, UNIDADES.livro)} ${d.livros.length === 1 ? "lido" : "lidos"}`, sub: d.periodo === "mes" ? `em ${nomeDoMes(d.mesIdx)}` : `em ${d.ano}`, prova: <div style={{ display: "flex", justifyContent: "center", alignItems: "flex-start" }}><LequeDeCapas livros={d.livros.slice(0, 4)} w={130} passo={4} desce={6} sobrepoe={0.12} /></div> };
    case "sequencia": return { ...base, numero: numeroBR(d.dias), rotulo: palavra(d.dias, UNIDADES.diaSeguido), sub: "anotando no CORE" };
    case "agua": { const n = d.porDia.filter((f) => f >= 1).length; return { ...base, numero: String(n), rotulo: `${palavra(n, UNIDADES.dia)} na meta de água`, sub: `em ${nomeDoMes(d.mesIdx)}` }; }
    case "sono": { const n = d.horas.filter((h) => h != null && h >= d.meta).length; return { ...base, numero: String(n), rotulo: `${palavra(n, UNIDADES.noite)} com ${numeroBR(d.meta, 1)} h ou mais`, sub: `em ${nomeDoMes(d.mesIdx)}` }; }
    case "habitos": { const n = diasMarcadosNoMes(d.ano, d.mesIdx, d.dias).length; return { ...base, numero: String(n), rotulo: `${palavra(n, UNIDADES.dia)} de ${d.habito.toLowerCase()}`, sub: `em ${nomeDoMes(d.mesIdx)}` }; }
    case "metas": return { ...base, numero: `${d.feitas}/${Math.max(d.total, d.feitas)}`, rotulo: `${palavra(d.total, UNIDADES.meta)} ${d.feitas === 1 ? "batida" : "batidas"}`, sub: `em ${nomeDoMes(d.mesIdx)}` };
    case "insignia": return { ...base, cor: NIVEIS[d.nivel].metal[2], modulo: d.moduloNome, numero: NIVEIS[d.nivel].nome, rotulo: `em ${d.moduloNome}`, sub: d.feito };
    case "figurinha": return { ...base, numero: d.titulo, rotulo: `figurinha ${NOME_RARIDADE[d.raridade]}`, sub: d.descricao };
    case "numero": return { ...base, cor: temaDaCor(d.cor, d.modulo).destaque, modulo: d.modulo, numero: d.numero, rotulo: d.rotulo, sub: d.sub };
    case "lancamentos": return { ...base, numero: numeroBR(d.lancamentos), rotulo: d.lancamentos === 1 ? "lançamento" : "lançamentos", sub: `anotados em ${nomeDoMes(d.mesIdx)}` };
    case "retro-abertura": { if (d.doAno?.[0]) return { ...base, numero: d.doAno[0].numero, rotulo: d.doAno[0].rotulo, sub: `em ${d.ano}` }; const n = diasMarcadosNoMes(d.ano, d.mesIdx, d.dias).length; return { ...base, numero: String(n), rotulo: `${palavra(n, UNIDADES.dia)} com registro`, sub: `em ${nomeDoMes(d.mesIdx)}` }; }
    case "retro-resumo": return { ...base, numero: String(d.diasComRegistro), rotulo: `${palavra(d.diasComRegistro, UNIDADES.dia)} com registro`, sub: `em ${nomeDoMes(d.mesIdx)}` };
    case "retro-pouco": { const m = MODULOS_DA_RETRO[d.modulo]; return { ...base, cor: TEMA_DO_MODULO[d.modulo].destaque, Icone: m.Icone, modulo: m.nome, numero: d.numero, rotulo: d.rotulo.replace(/\.$/, ""), sub: `em ${nomeDoMes(d.mesIdx)}` }; }
    case "retro-fechamento": return { ...base, numero: String(d.diasComRegistro), rotulo: `${palavra(d.diasComRegistro, UNIDADES.dia)} com registro`, sub: `em ${nomeDoMes(d.mesIdx)}` };
    case "retro-vazio": return { ...base, numero: capitalizar(nomeDoMes(d.mesIdx)), rotulo: "começa por aqui", sub: "no CORE" };
    case "retro-perfil": { const m = MODULOS_DA_RETRO[d.modulo]; return { ...base, cor: TEMA_DO_MODULO[d.modulo].destaque, Icone: m.Icone, modulo: "Perfil do mês", numero: d.nome, rotulo: "", sub: d.frase }; }
    case "retro-extra": return { ...base, Icone: EXTRAS[d.extra].Icone, modulo: EXTRAS[d.extra].modulo, numero: d.numero, rotulo: d.rotulo, sub: d.sub };
  }
};

export const CardAdesivo = ({ d }: { d: DadosCard }) => {
  const r = resumoDoAdesivo(d);
  const { w, h } = FORMATOS.adesivo;
  const numeroEhTexto = /[a-zà-ú]/i.test(r.numero);
  return (
    <div data-cartao-share={d.tipo} data-formato="adesivo" style={{ position: "relative", width: w, height: h, fontFamily: INTER, WebkitFontSmoothing: "antialiased", display: "grid", placeItems: "center", background: "transparent" }}>
      <div style={{ width: 860, padding: "54px 60px 46px", borderRadius: 64, background: "#ffffff", boxShadow: "0 30px 60px -24px rgba(0,0,0,.45)", color: "#1f1f24", boxSizing: "border-box" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, color: r.cor }}>
          <r.Icone size={34} strokeWidth={2.6} />
          <Rotulo cor={r.cor} tam={26}>{r.modulo}</Rotulo>
        </div>
        <div style={{ display: "flex", alignItems: "baseline", gap: 22, marginTop: 18, flexWrap: "wrap" }}>
          <Numero tam={numeroEhTexto ? 150 : tamDoNumero(r.numero, 250)} cor={r.cor} style={{ marginLeft: -6 }}>{r.numero}</Numero>
          <div style={{ fontSize: 58, fontWeight: 900, letterSpacing: "-0.035em", lineHeight: 1 }}>{r.rotulo}</div>
        </div>
        {r.sub && <div style={{ fontSize: 34, fontWeight: 700, color: "#5f574d", marginTop: 14 }}>{r.sub}</div>}
        {r.prova && <div style={{ marginTop: 30, display: "flex", justifyContent: "center" }}>{r.prova}</div>}
        <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 34 }}>
          <IconeCore tamanho={46} borda />
          <span style={{ fontSize: 26, fontWeight: 800, color: "#1f1f24" }}>CORE</span>
        </div>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------------- *
 * O card de qualquer tipo, em qualquer formato
 * ------------------------------------------------------------------------- */

export interface PropsCard {
  dados: DadosCard;
  formato: Formato;
  camada?: Camada;
  /** A moeda de verdade (MoedaEstatica) quando a frente das insígnias entrar. */
  moeda?: ReactNode;
}

export const CardDeCompartilhar = ({ dados, formato, camada = "tudo", moeda }: PropsCard) => {
  if (formato === "adesivo") return <CardAdesivo d={dados} />;
  const f = formato;
  let el: ReactNode;
  switch (dados.tipo) {
    case "treinos": el = <CardTreinos d={dados} formato={f} />; break;
    case "azul": el = <CardAzul d={dados} formato={f} />; break;
    case "poupanca": el = <CardPoupanca d={dados} formato={f} />; break;
    case "livros": el = <CardLivros d={dados} formato={f} />; break;
    case "sequencia": el = <CardSequencia d={dados} formato={f} />; break;
    case "agua": el = <CardAgua d={dados} formato={f} />; break;
    case "sono": el = <CardSono d={dados} formato={f} />; break;
    case "habitos": el = <CardHabitos d={dados} formato={f} />; break;
    case "metas": el = <CardMetas d={dados} formato={f} />; break;
    case "insignia": el = <CardInsignia d={dados} formato={f} moeda={moeda} />; break;
    case "figurinha": el = <CardFigurinha d={dados} formato={f} />; break;
    case "numero": el = <CardNumero d={dados} formato={f} />; break;
    case "lancamentos": el = <CardLancamentos d={dados} formato={f} />; break;
    case "retro-abertura": el = <CardRetroAbertura d={dados} formato={f} />; break;
    case "retro-resumo": el = <CardRetroResumo d={dados} formato={f} />; break;
    case "retro-pouco": el = <CardRetroPouco d={dados} formato={f} />; break;
    case "retro-fechamento": el = <CardRetroFechamento d={dados} formato={f} />; break;
    case "retro-vazio": el = <CardRetroVazio d={dados} formato={f} />; break;
    case "retro-perfil": el = <CardRetroPerfil d={dados} formato={f} />; break;
    case "retro-extra": el = <CardRetroExtra d={dados} formato={f} />; break;
  }
  return <CamadaCtx.Provider value={camada}>{el}</CamadaCtx.Provider>;
};
