import { sugestaoDeEmail } from "@/lib/email-sugestao";

/**
 * "Você quis dizer fulana@gmail.com?" embaixo do campo de e-mail do app (v1029) — tocar corrige o campo. A regra é a
 * mesma da landing (lib/email-sugestao). Nada a sugerir = não renderiza; nunca bloqueia o botão.
 */
export const SugestaoDeEmail = ({ email, onCorrigir, className = "" }: { email: string; onCorrigir: (certo: string) => void; className?: string }) => {
  const certo = sugestaoDeEmail(email);
  if (!certo) return null;
  return (
    <button
      type="button"
      data-testid="sugestao-email"
      onClick={() => onCorrigir(certo)}
      className={`block text-left text-[13px] text-muted-foreground ${className}`}
    >
      {/* v1029 (crítica): com cara de tocável — o e-mail certo sublinhado, na cor de destaque */}
      Você quis dizer <span className="font-semibold text-foreground underline underline-offset-2 decoration-accent decoration-2">{certo}</span>?
    </button>
  );
};
