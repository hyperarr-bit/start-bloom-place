import { useEffect, useState } from "react";

/**
 * 20/12 (avaliação da Play, "no PC fica com aparência de celular"): a Home no COMPUTADOR. Liga junto com o trilho
 * lateral (TrilhoLateral põe `com-trilho` no <body> só no site, a partir de 1024 px) — então nunca vale no app
 * (nem no iPad) e some sozinho quando a janela estreita. Observa a classe do <body> pra reagir ao trilho entrar/sair.
 */
const temTrilho = (): boolean => typeof document !== "undefined" && document.body.classList.contains("com-trilho");

export function useComTrilho(): boolean {
  const [largo, setLargo] = useState(temTrilho);
  useEffect(() => {
    if (typeof MutationObserver === "undefined") return;
    const ob = new MutationObserver(() => setLargo(temTrilho()));
    ob.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    setLargo(temTrilho());
    return () => ob.disconnect();
  }, []);
  return largo;
}
