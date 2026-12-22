import { useEffect } from "react";
import { ChevronRight, X } from "lucide-react";

/**
 * A ENTRADA DA RETROSPECTIVA NOVA (02/11, dono: "o cartão continua com o visual antigo de planner — tem que mudar").
 * Com a retrospectiva nova ligada pro mês, o cartão da Home e o banner de Finanças ganham a cara da abertura
 * aprovada em 30/10 (fundo grafite, "Seu outubro, / do seu jeito." com a 2ª linha em magenta) — a mesma do aviso
 * (AvisoRetroNova). Um objeto: igual no claro e no escuro. Sem lombada, espiral, lacre nem foil.
 */
export const INTER = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
export const FUNDO = "linear-gradient(172deg, #2c2b31 0%, #232228 55%, #1d1c21 100%)";
export const BORDA = "inset 0 0 0 1px rgba(255,255,255,.09)";
export const MESES_CURTOS = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];

/**
 * As duas caras, com as mesmas medidas. "croche" (22/12) é a da prateleira (compartilhar/prateleira/chave): a parede rosa
 * e o novelo da abertura dela. Também é um objeto: igual no claro e no escuro.
 */
const GRAFITE = { fundo: FUNDO, borda: BORDA, apoio: "#d6d0d8", titulo: "#fffdf8", x: "rgba(255,253,248,.55)", fundoDoX: "rgba(255,255,255,.06)", botao: "#fffdf8", letraDoBotao: "#16121c" };
export const CROCHE: typeof GRAFITE = {
  fundo: "radial-gradient(90% 120% at 12% 0%, rgba(255,255,255,.5), rgba(255,255,255,0)), linear-gradient(172deg, #FBD9E1 0%, #F3BFCD 100%)",
  borda: "inset 0 0 0 1px rgba(42,40,46,.06)", apoio: "rgba(42,40,46,.75)", titulo: "#2A282E", x: "rgba(42,40,46,.65)", fundoDoX: "rgba(42,40,46,.07)", botao: "#2A282E", letraDoBotao: "#FBF4E8",
};
const NOVELO = "/retro/objetos/novelo.webp";
export const serifada = { fontFamily: "'Instrument Serif', Georgia, serif", fontStyle: "italic", fontWeight: 400, letterSpacing: "-.005em" } as const;

type Props = {
  /** nome do mês como a retrospectiva guarda ("Outubro") */
  mes: string;
  ano: number;
  mesIdx: number;
  onAbrir: () => void;
  onFechar: () => void;
  /** "home" = o cartão da Home (com botão); "banner" = a faixa compacta de Finanças */
  variante?: "home" | "banner";
  /** a prateleira está ligada pra este mês: a cara dela */
  croche?: boolean;
};

export function CartaoRetroNova({ mes, ano, mesIdx, onAbrir, onFechar, variante = "home", croche = false }: Props) {
  const minusculo = mes.toLowerCase();
  const cor = croche ? CROCHE : GRAFITE;
  const estilo = croche ? "croche" : "novo";
  const selo = `${MESES_CURTOS[mesIdx] ?? ""} / ${String(ano).slice(-2)}`;

  // com a prateleira ligada, a tela e o motor dela já vêm vindo enquanto a pessoa olha o cartão: o toque não cai numa
  // parede vazia (0,8 s no 1º toque do iPhone). Depois de a Home assentar, e falhar aqui não muda nada: o toque carrega.
  useEffect(() => {
    if (!croche) return;
    const t = window.setTimeout(() => {
      const nada = () => undefined;
      void import("@/pages/Retrospectiva").catch(nada);
      void import("@/components/compartilhar/RetroPrateleira").catch(nada);
      void import("@/components/compartilhar/prateleira/carregar-motor").then((m) => m.carregarMotor()).catch(nada);
    }, 1200);
    return () => window.clearTimeout(t);
  }, [croche]);

  if (variante === "banner") {
    return (
      <div className="relative w-full overflow-hidden" style={{ borderRadius: 14, background: cor.fundo, boxShadow: cor.borda, fontFamily: INTER, WebkitFontSmoothing: "antialiased" }} data-testid="wrapped-banner" data-estilo={estilo}>
        <div className="relative flex items-center gap-2" style={{ padding: "11px 10px 11px 16px" }}>
          <button onClick={onAbrir} className={`flex items-center ${croche ? "gap-2" : "gap-3"} flex-1 min-w-0 text-left active:scale-[0.99] transition-transform`}>
            <span className={croche ? "leading-tight min-w-0 whitespace-nowrap" : "flex-1 leading-tight min-w-0"}>
              <span className="block" style={{ color: cor.apoio, fontSize: 9.5, letterSpacing: ".1em", fontWeight: 800 }}>RETROSPECTIVA · {selo}</span>
              <span className="block" style={{ fontSize: 15, fontWeight: 900, letterSpacing: "-0.02em", marginTop: 3, whiteSpace: "nowrap" }}>
                {croche ? (
                  <span style={{ color: cor.titulo }}>Seu {minusculo} <span style={{ ...serifada, fontSize: 18.5, lineHeight: 0 }}>virou crochê.</span></span>
                ) : (
                  <>
                    <span style={{ color: cor.titulo }}>Seu {minusculo}, </span>
                    <span style={{ color: "#db2777" }}>do seu jeito.</span>
                  </>
                )}
              </span>
            </span>
            {/* o novelo ou cabe inteiro no que sobra do texto, ou quebra pra linha de baixo e some (tela de 320, letra do aparelho aumentada) */}
            {croche && (
              <span aria-hidden className="flex flex-1 flex-wrap justify-end min-w-0 overflow-hidden" style={{ height: 38, margin: "-6px 0" }}>
                <span style={{ width: 1, height: 38 }} />
                <img src={NOVELO} alt="" className="w-11 max-[374px]:w-[38px] object-contain" style={{ height: 38 }} />
              </span>
            )}
            <ChevronRight className="w-4 h-4 shrink-0" style={{ color: cor.apoio }} />
          </button>
          <button onClick={onFechar} aria-label="Dispensar retrospectiva" className="shrink-0 grid place-items-center w-7 h-7 rounded-full p-0" style={{ color: cor.x, background: cor.fundoDoX }}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden" style={{ borderRadius: 18, background: cor.fundo, boxShadow: cor.borda, fontFamily: INTER, WebkitFontSmoothing: "antialiased" }} data-testid="retrospectiva-na-home" data-estilo={estilo} data-track-bloco="retrospectiva">
      {croche && <img src={NOVELO} alt="" aria-hidden className="absolute pointer-events-none" style={{ right: -4, bottom: -10, width: "clamp(84px, calc(60% - 86px), 134px)", height: "auto" }} />}
      <button onClick={onFechar} aria-label="Dispensar retrospectiva" className="absolute top-2.5 right-2.5 grid place-items-center w-8 h-8 rounded-full p-0" style={{ color: cor.x, zIndex: 2 }}>
        <X className="w-4 h-4" />
      </button>
      <button onClick={onAbrir} className="relative block w-full text-left active:scale-[0.99] transition-transform" style={{ padding: "16px 18px 18px", zIndex: 1 }}>
        <span className="flex items-center justify-between" style={{ color: cor.apoio, fontSize: 10.5, letterSpacing: ".1em", fontWeight: 800, paddingRight: 34 }}>
          <span>RETROSPECTIVA</span>
          <span style={{ letterSpacing: ".01em", fontWeight: 700 }}>{selo}</span>
        </span>
        <span className="block" style={{ marginTop: 14, fontSize: 27, fontWeight: 900, letterSpacing: "-0.032em", lineHeight: 1.12 }}>
          <span className="block" style={{ color: cor.titulo }}>Seu {minusculo}{croche ? "" : ","}</span>
          {croche ? <span className="block" style={{ ...serifada, color: cor.titulo, fontSize: 33, /* a mesma linha de 27 × 1,12, em qualquer tamanho de letra do aparelho */ lineHeight: (27 * 1.12) / 33 }}>virou crochê.</span> : <span className="block" style={{ color: "#db2777" }}>do seu jeito.</span>}
        </span>
        <span className="inline-flex items-center" style={{ marginTop: 16, height: 38, padding: "0 16px", borderRadius: 999, background: cor.botao, color: cor.letraDoBotao, fontSize: 13.5, fontWeight: 800 }}>
          Ver minha retrospectiva
        </span>
      </button>
    </div>
  );
}

export default CartaoRetroNova;
