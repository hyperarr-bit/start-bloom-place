import { useEffect, useState } from "react";
import { streamingPorId } from "@/lib/cinema/dados";

/* Pôster tipográfico quando não há imagem (cadastro à mão, fonte sem cartaz, imagem que não carregou): título em
 * serifada itálica sobre uma cor de "cartaz" escolhida pelo título — sempre a mesma pro mesmo filme, nunca um buraco
 * cinza. As 8 cores são de cartaz de cinema (vinho, petróleo, mostarda queimada…), escuras o bastante pro creme. */
const CORES_DE_CARTAZ: [string, string][] = [
  ["#7A1A2E", "#3E0C18"], ["#1F4E5A", "#0E2A31"], ["#8A5A12", "#4A2E06"], ["#3D2C6B", "#1D1438"],
  ["#2F5233", "#14291A"], ["#8C3B2A", "#4A1A10"], ["#283B66", "#111C36"], ["#5C2A4F", "#2E1027"],
];
const corDoTitulo = (t: string) => {
  let h = 0;
  for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0;
  return CORES_DE_CARTAZ[h % CORES_DE_CARTAZ.length];
};

interface Props {
  titulo: string;
  ano?: number;
  poster?: string;
  /** Selo do streaming (id de STREAMINGS). */
  selo?: string;
  prioridade?: boolean;
  /** Tamanho da letra do pôster tipográfico. */
  letra?: number;
  className?: string;
  /** Pôster que aparece logo (topo da tela) carrega sem "lazy". */
  ansioso?: boolean;
}

export const Poster = ({ titulo, ano, poster, selo, prioridade, letra = 15, className = "", ansioso }: Props) => {
  const [falhou, setFalhou] = useState(false);
  useEffect(() => setFalhou(false), [poster]); // outro pôster na mesma caixa (sorteio): tenta de novo
  const s = selo ? streamingPorId(selo) : null;
  const [c1, c2] = corDoTitulo(titulo);
  return (
    <div className={`cn-poster ${className}`}>
      {poster && !falhou ? (
        <img src={poster} alt={`Pôster de ${titulo}`} loading={ansioso ? "eager" : "lazy"} decoding="async" referrerPolicy="no-referrer" onError={() => setFalhou(true)} />
      ) : (
        <div className="cn-poster-tipo" style={{ background: `linear-gradient(160deg, ${c1}, ${c2})` }} aria-label={`Pôster de ${titulo}`} role="img">
          <span className="t" style={{ fontSize: letra }}>{titulo}</span>
          {ano ? <span className="a">{ano}</span> : null}
        </div>
      )}
      {s && <span className={`cn-selo ${prioridade ? "com-prio" : ""}`} style={{ background: s.cor }}>{s.curto}</span>}
      {prioridade && <span className="cn-prio" aria-label="Quero muito">★</span>}
    </div>
  );
};
