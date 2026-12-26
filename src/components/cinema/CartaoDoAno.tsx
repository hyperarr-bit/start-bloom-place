import type { ItemCinema, NumerosDoAno } from "@/lib/cinema/dados";
import { horasEmTexto } from "@/lib/cinema/dados";

/* "MEU ANO NO CINEMA" — a imagem 1080×1920 (Stories) que o gerarPng desenha fora da tela. Estilo inline (a imagem
 * nasce fora da aba, sem o .tema-cinema) e sempre no papel CLARO do ingresso, igual nos dois temas. Pôster sem
 * imagem (ou que não veio com CORS) vira o cartaz tipográfico — nunca um buraco no card. */
export interface DadosDoCartao { numeros: NumerosDoAno; top: { titulo: string; poster?: string }[] }

const BORDO = "#8E1B32", PAPEL = "#FBF6EE", TINTA = "#2A1A1F", MOST = "#E5A823", INGRESSO = "#FFF6E3", LINHA = "#E9D3A8";

const PosterDoCartao = ({ titulo, poster }: { titulo: string; poster?: string }) => (
  <div style={{ width: 210, height: 315, borderRadius: 14, overflow: "hidden", background: `linear-gradient(160deg, #7A1A2E, #3E0C18)`, boxShadow: "0 18px 30px rgba(42,26,31,.25)", display: "flex", alignItems: "flex-end", padding: 18 }}>
    {poster ? <img src={poster} alt="" style={{ width: 210, height: 315, objectFit: "cover", margin: -18 }} /> : (
      <span style={{ fontFamily: "'Instrument Serif', Georgia, serif", fontStyle: "italic", color: "#FFF8EE", fontSize: 30, lineHeight: 1 }}>{titulo}</span>
    )}
  </div>
);

export const CartaoDoAno = ({ numeros: n, top }: DadosDoCartao) => (
  <div style={{ width: 1080, height: 1920, background: PAPEL, color: TINTA, fontFamily: "Inter, system-ui, sans-serif", padding: "120px 90px", boxSizing: "border-box", display: "flex", flexDirection: "column" }}>
    <div style={{ background: BORDO, color: "#fff", borderRadius: 28, padding: "26px 40px", fontSize: 34, fontWeight: 900, letterSpacing: "0.14em" }}>🎬 MEU ANO NO CINEMA</div>
    <div style={{ fontFamily: "'Instrument Serif', Georgia, serif", fontStyle: "italic", fontSize: 220, lineHeight: 0.9, marginTop: 70 }}>{n.ano}</div>
    <div style={{ display: "flex", background: INGRESSO, border: `3px solid ${LINHA}`, borderRadius: 28, marginTop: 60 }}>
      {[[String(n.filmes), n.filmes === 1 ? "FILME" : "FILMES"], [horasEmTexto(n.minutos), "NO ESCURINHO"], [n.notaMedia ? `${n.notaMedia.toLocaleString("pt-BR")}★` : "—", "NOTA MÉDIA"]].map(([v, r], i) => (
        <div key={r} style={{ flex: 1, padding: "40px 10px", textAlign: "center", borderLeft: i ? `4px dashed ${LINHA}` : "none" }}>
          <div style={{ fontSize: 96, fontWeight: 900, lineHeight: 1 }}>{v}</div>
          <div style={{ fontSize: 24, fontWeight: 900, letterSpacing: "0.12em", color: "#76636A", marginTop: 14 }}>{r}</div>
        </div>
      ))}
    </div>
    {top.length > 0 && (
      <>
        <div style={{ fontSize: 28, fontWeight: 900, letterSpacing: "0.14em", marginTop: 80, color: "#76636A" }}>MEU TOP {top.length}</div>
        <div style={{ display: "flex", gap: 24, marginTop: 26 }}>{top.map((t, i) => <PosterDoCartao key={i} {...t} />)}</div>
      </>
    )}
    {n.generos[0] && (
      <div style={{ marginTop: 70, fontSize: 40 }}>
        gênero do ano: <span style={{ fontFamily: "'Instrument Serif', Georgia, serif", fontStyle: "italic", fontSize: 64, color: BORDO }}>{n.generos[0].genero.toLowerCase()}</span>
      </div>
    )}
    {n.amei > 0 && <div style={{ marginTop: 18, fontSize: 40 }}><span style={{ color: BORDO }}>♥</span> {n.amei} {n.amei === 1 ? "filme que eu amei" : "filmes que eu amei"}</div>}
    <div style={{ marginTop: "auto", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
      <span style={{ background: MOST, borderRadius: 12, padding: "12px 22px", fontSize: 28, fontWeight: 900 }}>🍿</span>
      <span style={{ fontSize: 30, fontWeight: 800, letterSpacing: "0.08em", color: "#76636A" }}>meu diário no CORE</span>
    </div>
  </div>
);

/** Os 4 que vão no cartão: o Top 4; sem Top 4, os mais bem avaliados do ano. */
export const topDoCartao = (itens: ItemCinema[], top4: string[], ano: number): ItemCinema[] => {
  // o Top 4 é o de HOJE: só vale pro cartão do ano corrente; ano passado usa as melhores notas daquele ano
  const doTop = (ano === new Date().getFullYear() ? top4 : []).map((id) => itens.find((i) => i.id === id)).filter((i): i is ItemCinema => !!i);
  if (doTop.length) return doTop;
  return itens
    .map((i) => ({ i, nota: Math.max(0, ...i.sessoes.filter((s) => s.data.startsWith(`${ano}-`)).map((s) => s.nota)) , viu: i.sessoes.some((s) => s.data.startsWith(`${ano}-`)) }))
    .filter((x) => x.viu && x.i.tipo === "filme")
    .sort((a, b) => b.nota - a.nota)
    .slice(0, 4)
    .map((x) => x.i);
};
