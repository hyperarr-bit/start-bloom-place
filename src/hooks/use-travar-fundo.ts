import { useEffect } from "react";

/**
 * TRAVA A PÁGINA DE TRÁS enquanto uma folha está aberta (v1029b, 21/11 — QA da 1.0.29 no Simulador: com o teclado
 * aberto na folha do Cinema, o iPhone rolava a PÁGINA de trás pra mostrar o campo e ela ficava rolada depois que o
 * teclado fechava; as abas da Biblioteca iam parar embaixo do relógio).
 *
 * O Radix (Sheet) já bloqueia o dedo no fundo, mas não a rolagem que o próprio iOS faz ao focar um campo. Aqui o
 * <body> fica `position: fixed` no ponto em que estava (top = −scrollY): não há o que rolar; ao fechar, tudo volta
 * como era e a página volta pro mesmo lugar. Fora do navegador (SSR/teste sem window) não faz nada.
 */
export function travarFundo(): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") return () => {};
  const b = document.body;
  const y = window.scrollY || 0;
  const antes = { position: b.style.position, top: b.style.top, left: b.style.left, right: b.style.right, width: b.style.width };
  b.style.position = "fixed";
  b.style.top = `-${y}px`;
  b.style.left = "0";
  b.style.right = "0";
  b.style.width = "100%";
  b.setAttribute("data-fundo-travado", "");
  return () => {
    b.style.position = antes.position;
    b.style.top = antes.top;
    b.style.left = antes.left;
    b.style.right = antes.right;
    b.style.width = antes.width;
    b.removeAttribute("data-fundo-travado");
    try { window.scrollTo(0, y); } catch { /* noop */ }
  };
}

export function useTravarFundo(ativa: boolean): void {
  useEffect(() => (ativa ? travarFundo() : undefined), [ativa]);
}
