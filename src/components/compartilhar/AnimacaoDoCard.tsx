import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Roteiro } from "@/components/conquistas/video/camadas";
import { prepararRoteiroDoCard } from "./video-card";
import { FORMATOS, type DadosCard } from "./tipos";

/**
 * A PRÉVIA AO VIVO do card (29/09): a mesma animação do vídeo tocando num
 * canvas do tamanho do palco, em laço (com 1 s parado no fim), por cima do
 * card parado — que fica visível até as camadas ficarem prontas. O roteiro
 * fica guardado: o "Postar vídeo" logo depois não fotografa de novo. Pausa
 * enquanto o vídeo é gerado (o fio é um só).
 */
interface Props {
  dados: DadosCard;
  formato: "stories" | "feed";
  largura: number;
  pausado?: boolean;
  moeda?: ReactNode;
  /** 02/11 (retrospectiva em tela cheia): false = toca UMA vez e para no último quadro (padrão: em laço). */
  laco?: boolean;
  /** Avisa quando a animação COMEÇA a tocar, com a duração dela em segundos (a tela cheia cronometra o card por aqui). */
  onPronto?: (duracao: number) => void;
  /** 02/11 (tela cheia): px a mais de altura do card e o suspense da frase antes do número (video-card › OpcoesDoRoteiro). */
  alturaExtra?: number;
  suspense?: number;
  /** 03/11 (tela cheia): a coreografia calma (video-card › OpcoesDoRoteiro.calmo) — sem clarão nos blocos grandes. */
  calmo?: boolean;
  /** 16/12 (tela cheia): o card com a pílula "Compartilhar" embaixo não leva a assinatura (OpcoesDoRoteiro.semAssinatura). */
  semAssinatura?: boolean;
  /** 16/12 (tela cheia): px de tela que sobram de cada lado do card — a borda do quadro é espelhada ali (a água vai até a borda). */
  sangria?: number;
}

const AnimacaoDoCard = ({ dados, formato, largura, pausado, moeda, laco = true, onPronto, alturaExtra = 0, suspense = 0, calmo = false, semAssinatura = false, sangria = 0 }: Props) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const esq = useRef<HTMLCanvasElement>(null);
  const dir = useRef<HTMLCanvasElement>(null);
  const roteiro = useRef<Roteiro | null>(null);
  const t0 = useRef(0);
  /** 02/11: pausar CONGELA o tempo (antes, ao voltar, a animação pulava o trecho pausado). */
  const pausadoEm = useRef<number | null>(null);
  const avisar = useRef(onPronto);
  avisar.current = onPronto;
  const [pronto, setPronto] = useState(false);
  const W = FORMATOS[formato].w;
  const H = FORMATOS[formato].h + alturaExtra;

  useEffect(() => {
    let vivo = true;
    setPronto(false);
    prepararRoteiroDoCard(dados, formato, moeda, undefined, { extra: alturaExtra, suspense, calmo, semAssinatura }).then((r) => {
      if (!vivo) return;
      roteiro.current = r;
      if (r) { t0.current = performance.now(); pausadoEm.current = null; setPronto(true); avisar.current?.(r.duracao); }
    }).catch(() => { /* fica o card parado */ });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dados, formato, alturaExtra, suspense, calmo, semAssinatura]);

  useEffect(() => {
    const canvas = ref.current;
    const r = roteiro.current;
    if (!pronto || !canvas || !r) return;
    if (pausado) {
      if (pausadoEm.current == null) pausadoEm.current = performance.now();
      return;
    }
    if (pausadoEm.current != null) {
      t0.current += performance.now() - pausadoEm.current;
      pausadoEm.current = null;
    }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(largura * dpr);
    const h = Math.round(((largura * H) / W) * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;
    // os lados: as mesmas colunas da borda do quadro, espelhadas (ali só há fundo e água, nunca texto)
    const s = Math.ceil(sangria * dpr);
    const lados = s > 0 ? [esq.current, dir.current].map((c) => {
      if (!c) return null;
      if (c.width !== s || c.height !== h) { c.width = s; c.height = h; }
      const x = c.getContext("2d", { alpha: false });
      x?.setTransform(-1, 0, 0, 1, s, 0);
      return x;
    }) : [];
    let raf = 0;
    const ciclo = r.duracao + 1;
    const passo = () => {
      const corrido = (performance.now() - t0.current) / 1000;
      const t = laco ? corrido % ciclo : corrido;
      r.desenhar(ctx, Math.min(t, r.duracao - 1 / 30), w / W);
      lados[0]?.drawImage(canvas, 0, 0, s, h, 0, 0, s, h);
      lados[1]?.drawImage(canvas, w - s, 0, s, h, 0, 0, s, h);
      if (!laco && corrido >= r.duracao) return; // tocou uma vez: fica o último quadro
      raf = requestAnimationFrame(passo);
    };
    passo();
    return () => cancelAnimationFrame(raf);
  }, [pronto, largura, pausado, laco, W, H, sangria]);

  const altura = Math.round((largura * H) / W);
  const aparece = { opacity: pronto ? 1 : 0, transition: "opacity .25s" } as const;
  return (
    <>
      <canvas
        ref={ref}
        aria-hidden
        data-aovivo={pronto ? (pausado ? "pausado" : "tocando") : "preparando"}
        style={{ display: "block", width: largura, height: altura, ...aparece }}
      />
      {sangria > 0 && <canvas ref={esq} aria-hidden data-lado="esq" style={{ position: "absolute", top: 0, left: -sangria, width: sangria, height: altura, ...aparece }} />}
      {sangria > 0 && <canvas ref={dir} aria-hidden data-lado="dir" style={{ position: "absolute", top: 0, left: largura, width: sangria, height: altura, ...aparece }} />}
    </>
  );
};

export default AnimacaoDoCard;
