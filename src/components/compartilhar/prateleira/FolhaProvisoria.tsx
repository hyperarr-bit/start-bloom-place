import { useEffect, useRef, useState } from "react";
import { compartilharImagem } from "@/lib/compartilhar";
import { nomeDoMes } from "../textos";
import type { Formato, PropsDaFolha, ResultadoDaFolha, SalvarAgora } from "./contrato";

/**
 * A FOLHA PROVISÓRIA: só a imagem, sem vídeo nem carrossel, enquanto a de verdade (FolhaDePostar.tsx) não chega.
 * Serve pra tela cheia ter com quem conversar, com a mesma interface.
 */
const TAMANHOS: Record<Exclude<Formato, "tela">, { w: number; h: number }> = { story: { w: 360, h: 640 }, feed: { w: 360, h: 450 }, papel: { w: 390, h: 844 } };

export const salvarAgora: SalvarAgora = async ({ motor, dados, tela, estado, formato }) => {
  const f = formato === "tela" ? "story" : formato, { w, h } = TAMANHOS[f];
  await motor.preparar([tela], dados);
  const c = document.createElement("canvas");
  c.width = w * 3; c.height = h * 3;
  const ctx = c.getContext("2d");
  if (!ctx) return { acao: "salvar", midia: "imagem", resultado: "failed" };
  ctx.setTransform(3, 0, 0, 3, 0, 0);
  motor.desenhar(ctx, dados, { tela, ms: 60_000, largura: w, altura: h, topoSeguro: 0, baseSegura: 0, formato: f, estado });
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/png"));
  const resultado = blob ? await compartilharImagem(blob, `retro-${nomeDoMes(dados.mes.mesIdx)}-${tela}.png`, `Meu ${dados.mes.mes}`, "retro-prateleira") : "failed";
  return { acao: "salvar", midia: "imagem", resultado };
};

export default function FolhaProvisoria({ motor, dados, tela, estado, largura, baseSegura, onFechar, onResultado }: PropsDaFolha) {
  const [ocupada, setOcupada] = useState(false);
  const fechar = useRef(onFechar);
  fechar.current = onFechar;
  // o voltar do aparelho e o Esc fecham só a folha
  useEffect(() => {
    let peloVoltar = false;
    try { history.pushState({ coreSheet: true, retroFolha: true }, ""); } catch { return; }
    const aoVoltar = () => { peloVoltar = true; fechar.current(); };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") fechar.current(); };
    window.addEventListener("popstate", aoVoltar);
    window.addEventListener("keydown", tecla);
    return () => {
      window.removeEventListener("popstate", aoVoltar);
      window.removeEventListener("keydown", tecla);
      if (!peloVoltar && (history.state as { retroFolha?: boolean } | null)?.retroFolha) history.back();
    };
  }, []);
  const sair = async (acao: ResultadoDaFolha["acao"]) => {
    if (ocupada) return;
    setOcupada(true);
    try { onResultado({ ...(await salvarAgora({ motor, dados, tela, estado, formato: "story" })), acao }); } finally { setOcupada(false); }
  };
  return (
    <div className="absolute inset-0" style={{ zIndex: 10 }} data-testid="retro-folha">
      <button type="button" aria-label="Fechar" onClick={onFechar} className="absolute inset-0 w-full h-full" style={{ background: "rgba(30,27,46,.42)" }} data-testid="retro-folha-fundo" />
      <div role="dialog" aria-modal="true" aria-label={`Postar meu ${dados.mes.mes}`} className="absolute bottom-0 left-0 right-0 mx-auto rounded-t-[26px]" style={{ width: largura, background: "#FFF6E9", color: "#1E1B2E", padding: `18px 20px ${baseSegura + 18}px` }}>
        <p className="text-[19px] font-bold mb-3">Postar meu {dados.mes.mes}</p>
        <div className="grid grid-cols-2 gap-2.5">
          <button type="button" disabled={ocupada} onClick={() => sair("salvar")} className="h-[50px] rounded-full font-semibold" style={{ background: "#1E1B2E", color: "#FFF6E9" }} data-testid="retro-folha-salvar">Salvar</button>
          <button type="button" disabled={ocupada} onClick={() => sair("postar")} className="h-[50px] rounded-full font-semibold" style={{ background: "#1E1B2E", color: "#FFF6E9" }} data-testid="retro-folha-postar">Postar</button>
        </div>
      </div>
    </div>
  );
}
