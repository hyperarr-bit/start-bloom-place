import { useId } from "react";
import { estrelasEmTexto, notaEmEstrelas } from "@/lib/cinema/dados";

/* NOTA EM MEIA ESTRELA (como o Letterboxd): cada estrela tem duas metades de toque — a esquerda dá ½, a direita dá a
 * inteira. Tocar de novo na nota que já está marcada tira a nota (dá pra "não dar nota"). Alvo de toque: 44 px de
 * altura, cada metade com ~22 px de largura (5 estrelas = 220 px). A nota mora em inteiros de 0 a 10. */

const CAMINHO = "M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z";

const Estrela = ({ cheia }: { cheia: 0 | 1 | 2 }) => {
  const id = `cn-meia-${useId().replace(/:/g, "")}`;
  return (
    <svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true">
      <defs>
        <clipPath id={id}><rect x="0" y="0" width="12" height="24" /></clipPath>
      </defs>
      <path d={CAMINHO} fill="none" stroke="var(--cn-ingresso-linha)" strokeWidth="1.6" strokeLinejoin="round" />
      {cheia === 2 && <path d={CAMINHO} fill="var(--cn-estrela)" />}
      {cheia === 1 && <path d={CAMINHO} fill="var(--cn-estrela)" clipPath={`url(#${id})`} />}
    </svg>
  );
};

export const EstrelasInput = ({ valor, onMudar }: { valor: number; onMudar: (n: number) => void }) => (
  <div className="flex items-center gap-2">
    <div className="flex" role="radiogroup" aria-label="Nota">
      {[1, 2, 3, 4, 5].map((i) => {
        const cheia: 0 | 1 | 2 = valor >= i * 2 ? 2 : valor === i * 2 - 1 ? 1 : 0;
        return (
          <span key={i} className="relative inline-flex h-11 w-11 items-center justify-center">
            <Estrela cheia={cheia} />
            {[i * 2 - 1, i * 2].map((n, k) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={valor === n}
                aria-label={`${(n / 2).toLocaleString("pt-BR")} ${n === 2 ? "estrela" : "estrelas"}`}
                onClick={() => onMudar(valor === n ? 0 : n)}
                className={`absolute top-0 h-full w-1/2 ${k === 0 ? "left-0" : "right-0"}`}
              />
            ))}
          </span>
        );
      })}
    </div>
    <span className="text-sm font-black tabular-nums cn-suave" aria-live="polite">{valor ? notaEmEstrelas(valor) : "sem nota"}</span>
  </div>
);

export const EstrelasTexto = ({ nota, className = "" }: { nota: number; className?: string }) =>
  nota > 0 ? <span className={`cn-estrelas ${className}`} aria-label={`${notaEmEstrelas(nota)} de 5 estrelas`}>{estrelasEmTexto(nota)}</span> : null;
