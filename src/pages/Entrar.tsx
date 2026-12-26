import { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { destinoSeguro, guardarDestino } from "@/lib/destino-seguro";
import { guardarMetodoLogin, pegarMetodoLogin } from "@/lib/login-oauth";
import { entrarComGoogle, entrarComApple } from "@/lib/auth-nativo";
import { EntrarComCodigo } from "@/components/auth/EntrarComCodigo";
import { ehApple } from "@/lib/loja";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SugestaoDeEmail } from "@/components/SugestaoDeEmail";
import { motion } from "framer-motion";
import {
  Mail,
  Lock,
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  CheckCircle2,
  Sparkles,
  KeyRound,
} from "lucide-react";
import { getAuthRedirectUrl } from "@/lib/utils";
import { isInAppBrowser } from "@/lib/funnel";
import { isNativeShell } from "@/lib/native-shell";
import { trackEvent, instalouVindoDoSite } from "@/lib/analytics";
import { ENTRADA_APP } from "@/lib/rotas-web";
import { RestaurarCompras } from "@/components/app/RestaurarCompras";
import { ehLinkDoPlannerB } from "@/lib/planner-2027-chave";
import { entrarCodigoLigado, type EstadoEntrarCodigo } from "@/lib/entrar-codigo";

/** /entrar — duas plateias, a mesma tela.
 *
 *  WEB: porta de entrada enviada por E-MAIL pela Cakto após a compra. A pessoa
 *  acabou de pagar e criou a conta no tutorial minutos antes; a copy relembra
 *  "use o e-mail e a senha que você criou no tutorial".
 *
 *  APP (25/07): quem baixou da loja NÃO comprou nada e não passou por tutorial
 *  nenhum. A copy de pós-compra ali é confusa — e o rodapé "acesso vitalício,
 *  pagou uma vez" contradiz o modelo de ASSINATURA do app, o tipo de coisa que
 *  reprova na revisão do Play. Por isso todo texto que fala de compra/tutorial
 *  é trocado quando `isNativeShell()`.
 *
 *  Sem prefill de e-mail de propósito (decisão do dono: menos superfície de bug). */

const GoogleIcon = () => (
  <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3c-1.6 4.7-6.1 8-11.3 8-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34.6 6.1 29.6 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.3-.4-3.5z"/>
    <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 16 19 13 24 13c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34.6 6.1 29.6 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/>
    <path fill="#4CAF50" d="M24 44c5.5 0 10.4-2.1 14.1-5.5l-6.5-5.5c-2 1.5-4.6 2.4-7.6 2.4-5.2 0-9.6-3.3-11.2-8l-6.5 5C9.6 39.6 16.2 44 24 44z"/>
    <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.3-2.2 4.2-4.1 5.6l6.5 5.5c-.5.4 6.9-5 6.9-15.1 0-1.3-.1-2.3-.4-3.5z"/>
  </svg>
);

/* Glifo oficial da Apple. As diretrizes de marca não deixam substituir por
 * emoji nem por ícone genérico de biblioteca — e o botão tem que ser preto
 * com o logo à esquerda do texto. */
const AppleIcon = () => (
  <svg width="16" height="16" viewBox="0 0 384 512" aria-hidden="true" fill="currentColor">
    <path d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 49.9-11.4 69.5-34.3z"/>
  </svg>
);

const Entrar = () => {
  const { user, loading: authLoading, signIn } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { state: estadoDaRota } = useLocation();
  const app = isNativeShell();
  /* LINK DE E-MAIL (01/10): `?next=` (só caminho interno permitido — ver
   * destino-seguro.ts) e `?e=` (e-mail preenchido). É a porta de quem clicou
   * o link mágico do e-mail de cartão recusado depois de ele vencer: entra
   * aqui e volta direto pra /planos?oferta=w97. O prefill de e-mail só existe
   * neste caminho (fora dele a decisão do dono de não preencher continua). */
  const next = destinoSeguro(params.get("next"));
  const emailDoLink = (params.get("e") ?? "").trim();
  const destinoPos = next ?? "/home";
  /* 1.0.18 (21/10): quem chega da WELCOME do app ("Já sou cliente · Entrar") e não tem conta ganha a volta pro
   * funil. Medido: 7,6% das instalações tocavam o "Entrar" da welcome em ~3 s e só 36 de 174 logavam — o resto
   * criava conta pela Apple/Google aqui e caía no paywall sem passar pelo quiz. Só no app, só vindo da welcome
   * (`?de=welcome`), nunca com `?next=` (link de e-mail) nem pra quem instalou vindo do site (essa já tem conta
   * e já pagou — mandar pro quiz/paywall seria cobrar de novo). */
  const mostraVoltaProFunil = app && !next && params.get("de") === "welcome" && !instalouVindoDoSite();
  const irProFunil = () => {
    trackEvent("entrar_sem_conta_funil", { origem: "welcome" });
    navigate(ENTRADA_APP, { replace: true });
  };
  // Quem veio pelo link não "comprou no tutorial": copy neutra, igual à do app.
  const neutro = app || !!next;
  /* Veio do "Criar conta" com e-mail que já existe (chave ENTRAR_CODIGO): chega com o e-mail e o código sai sozinho.
   * Pelo estado da rota, nunca pela URL: e-mail em URL vai parar em log e em analytics. */
  const emailJaTemConta = (estadoDaRota as EstadoEntrarCodigo | null)?.emailJaTemConta ?? "";
  const [email, setEmail] = useState(next && /\S+@\S+\.\S+/.test(emailDoLink) ? emailDoLink : emailJaTemConta);
  /* crítica r2 do upsell 2027 (compradora MEDIA 1): quem chega pelo "Planejar meu 2027" acabou de pagar por Pix e nunca
   * criou senha. Com o link do 2027 B + o e-mail dela, a tela abre no CÓDIGO POR E-MAIL; a senha vira link secundário.
   * Fora desse link (o único que existe com as chaves do 2027 ligadas), a tela fica igual. */
  const codigoPrimeiro = (() => {
    if (!next || !/\S+@\S+\.\S+/.test(emailDoLink)) return false;
    try { const u = new URL(next, "https://x.invalid"); return ehLinkDoPlannerB(u.pathname, u.search); } catch { return false; }
  })();
  const [querSenha, setQuerSenha] = useState(false);
  /* Chave ENTRAR_CODIGO: o código vira o caminho principal de todo mundo (quem comprou no site nunca teve senha na
   * cabeça). Diferente do codigoPrimeiro, a pessoa digita o e-mail aqui. */
  const telaCodigo = entrarCodigoLigado() && !codigoPrimeiro;
  const soCodigo = (codigoPrimeiro || telaCodigo) && !querSenha;
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [appleLoading, setAppleLoading] = useState(false);
  const [failedOnce, setFailedOnce] = useState(false);
  /** (v1029) o login falhou (senha errada ou código num e-mail sem conta) — só aí a sugestão de e-mail aparece */
  const [loginFalhou, setLoginFalhou] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    trackEvent("email_access_view");
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password.trim()) return;
    setLoading(true);
    setErrorMsg(null);

    const { error } = await signIn(email.trim(), password);
    if (error) {
      setFailedOnce(true);
      setLoginFalhou(true);
      setErrorMsg(
        error.message === "Invalid login credentials"
          ? neutro
            ? "E-mail ou senha não bateram. Confere e tenta de novo."
            : "E-mail ou senha não bateram. Confere se é o mesmo e-mail que você usou no tutorial."
          : error.message,
      );
      setLoading(false);
    } else {
      trackEvent("login_completed", { method: "password", source: "email_access", ...(next ? { next } : {}) });
      navigate(destinoPos);
    }
  };

  const handleApple = async () => {
    setAppleLoading(true);
    guardarDestino(next); // o OAuth sai do site; o /auth/callback lê isto na volta
    guardarMetodoLogin("apple", next);
    const { error } = await entrarComApple();
    if (error) {
      pegarMetodoLogin();
      setErrorMsg(`Não foi possível entrar com a Apple. ${telaCodigo ? "Tente com o código por e-mail." : "Tente com e-mail e senha."}`);
      setAppleLoading(false);
    }
  };

  const handleGoogle = async () => {
    setGoogleLoading(true);
    guardarDestino(next);
    guardarMetodoLogin("google", next);
    // entrarComGoogle bifurca: web segue igual, app usa Custom Tab + core://auth
    // (no app o redirect antigo devolvia a pessoa no SITE — ver auth-nativo.ts)
    const { error } = await entrarComGoogle();
    if (error) {
      pegarMetodoLogin();
      setErrorMsg(`Não foi possível entrar com Google. ${telaCodigo ? "Tente com o código por e-mail." : "Tente com e-mail e senha."}`);
      setGoogleLoading(false);
    }
  };

  // Evita flash do formulário enquanto o auth resolve a sessão salva.
  if (authLoading) {
    return (
      <div className="min-h-screen bg-background grid place-items-center">
        <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  // Veio do link de e-mail já logado: vai direto pro destino (a oferta).
  if (user && next) return <Navigate to={next} replace />;

  // Já está logado (comprou e nem fechou o app): não pede nada, só abre a porta.
  if (user) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center px-4 relative overflow-hidden">
        <div className="pointer-events-none absolute -top-32 left-1/2 -translate-x-1/2 w-[28rem] h-[28rem] rounded-full bg-emerald-500/10 blur-3xl" />
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="w-full max-w-sm text-center space-y-6 relative"
        >
          <motion.div
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ delay: 0.15, type: "spring", stiffness: 200 }}
            className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center mx-auto"
          >
            <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-400" />
          </motion.div>
          <div className="space-y-2">
            <h1 className="text-2xl font-bold tracking-tight">Você já está dentro! 🎉</h1>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Sua conta <strong className="text-foreground">{user.email}</strong> já está
              conectada neste aparelho.
            </p>
          </div>
          <Button onClick={() => navigate("/home")} className="w-full gap-2 h-12 text-base font-semibold">
            Abrir meu CORE <ArrowRight className="w-4 h-4" />
          </Button>
          <button
            onClick={async () => { await supabase.auth.signOut(); }}
            className="text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            Não é você? Entrar com outra conta
          </button>
        </motion.div>
      </div>
    );
  }

  const campoEmail = (
    <div className="space-y-1.5">
      <label htmlFor="entrar-email" className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
        Seu e-mail
      </label>
      <div className="relative">
        <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input
          id="entrar-email"
          type="email"
          placeholder="seu@gmail.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="pl-10 h-12"
          required
          autoComplete="email"
          inputMode="email"
        />
      </div>
      {/* v1029: ".con", "gmial"… — a mesma sugestão da landing (lib/email-sugestao). Aqui só DEPOIS que o login falhou
          (senha ou código sem conta): quem criou a conta com o domínio errado não pode ser empurrada pro e-mail sem conta */}
      {loginFalhou && <SugestaoDeEmail email={email} onCorrigir={setEmail} />}
    </div>
  );

  return (
    <div className="min-h-screen bg-background flex items-center justify-center px-4 py-10 relative overflow-hidden">
      {/* brilho suave no topo — recepção, não tela genérica de login. Em camada própria: mais largo que o celular, ele
          deixava esta div rolar 29 px de lado, e rolar um botão pra dentro da tela empurrava o conteúdo pra esquerda. */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-[28rem] h-[28rem] rounded-full bg-emerald-500/10 blur-3xl" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="w-full max-w-sm space-y-6 relative"
      >
        {/* Marca + boas-vindas */}
        <div className="text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-primary text-primary-foreground grid place-items-center text-xl font-extrabold tracking-tight mx-auto shadow-sm">
            C
          </div>
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.15 }}
            className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 px-3 py-1 text-xs font-semibold"
          >
            {neutro ? <Sparkles className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
            {soCodigo ? "Sem senha" : neutro ? "Bem-vindo de volta" : "Compra confirmada"}
          </motion.div>
          <div className="space-y-1.5">
            <h1 className="text-[26px] leading-tight font-bold tracking-tight">
              {neutro ? "Entrar no seu CORE" : "Seu acesso está liberado 🎉"}
            </h1>
            <p className="text-sm text-muted-foreground leading-relaxed" data-testid={soCodigo ? "entrar-codigo-primeiro" : undefined}>
              {telaCodigo && soCodigo ? (
                <>
                  Digite o e-mail {neutro ? "da sua conta" : "da compra"}. A gente manda um{" "}
                  <strong className="text-foreground">código de 8 números</strong>.
                </>
              ) : soCodigo ? (
                <>
                  A gente manda um <strong className="text-foreground">código de 8 números</strong> pro{" "}
                  <strong className="text-foreground break-words">{email}</strong>. Você digita aqui e pronto.
                </>
              ) : neutro ? (
                <>
                  Use o <strong className="text-foreground">e-mail</strong> e a{" "}
                  <strong className="text-foreground">senha</strong> da sua conta CORE.
                </>
              ) : (
                <>
                  Entre com o <strong className="text-foreground">e-mail</strong> e a{" "}
                  <strong className="text-foreground">senha</strong> que você criou no
                  tutorial, antes do pagamento.
                </>
              )}
            </p>
          </div>
        </div>

        {soCodigo && (
          <div className="space-y-3">
            {telaCodigo ? (
              <EntrarComCodigo email={email} onSemConta={() => setLoginFalhou(true)} funil="entrar_codigo" guiado rotulo="Receber código" enviarAoAbrir={!!emailJaTemConta} aviso={emailJaTemConta ? "Esse e-mail já tem conta." : undefined} onSession={() => { trackEvent("login_completed", { method: "codigo_email", source: "email_access", ...(next ? { next } : {}) }); navigate(destinoPos); }}>
                {campoEmail}
              </EntrarComCodigo>
            ) : (
              <EntrarComCodigo email={email} onSemConta={() => setLoginFalhou(true)} funil="entrar_2027" cheio rotulo="Mandar o código pro meu e-mail" onSession={() => { trackEvent("login_completed", { method: "codigo_email", source: "email_access", ...(next ? { next } : {}) }); navigate(destinoPos); }} />
            )}
            {errorMsg && <p className="text-sm text-destructive leading-snug" role="alert">{errorMsg}</p>}
            <button type="button" onClick={() => { if (telaCodigo) trackEvent("funnel_click", { cta: "entrar_preferiu_senha", funil: "entrar_codigo" }); setQuerSenha(true); }} data-testid="entrar-com-senha" className="block w-full text-center text-[13px] text-muted-foreground underline underline-offset-2">
              Prefiro entrar com senha
            </button>
          </div>
        )}

        {/* Form */}
        {!soCodigo && (<>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-3">
            {campoEmail}
            <div className="space-y-1.5">
              <label htmlFor="entrar-senha" className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                Sua senha
              </label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input
                  id="entrar-senha"
                  type={showPassword ? "text" : "password"}
                  placeholder="A senha que você criou"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pl-10 pr-10 h-12"
                  required
                  minLength={6}
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label={showPassword ? "Esconder senha" : "Mostrar senha"}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          {errorMsg && (
            <motion.p
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              className="text-sm text-destructive leading-snug"
              role="alert"
            >
              {errorMsg}
            </motion.p>
          )}

          <Button type="submit" disabled={loading} className="w-full gap-2 h-12 text-base font-semibold">
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                Entrar no meu CORE
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </Button>
        </form>

        {/* 15/09: sem senha — código por e-mail, dentro do app. Aparece assim
            que a pessoa digita um e-mail; é a porta de quem esqueceu a senha
            e não quer sair pro navegador (ver EntrarComCodigo). */}
        {/\S+@\S+\.\S+/.test(email) && (
          <div className="mt-3">
            <EntrarComCodigo email={email} onSemConta={() => setLoginFalhou(true)} funil="entrar" onSession={() => { trackEvent("login_completed", { method: "codigo_email", source: "email_access", ...(next ? { next } : {}) }); navigate(destinoPos); }} />
          </div>
        )}
        </>)}

        {/* 1.0.18: a saída de quem tocou "Entrar" na welcome sem ter conta — ANTES da Apple/Google, que
            criariam uma conta nova e pulariam o quiz. Some quando a pessoa já tem sessão (tela acima). */}
        {mostraVoltaProFunil && (
          <button
            type="button"
            onClick={irProFunil}
            data-testid="entrar-sem-conta-funil"
            className="w-full rounded-xl border border-border bg-card px-4 py-3.5 text-left flex items-center gap-3 active:scale-[0.99] transition-transform"
          >
            <span className="flex-1 min-w-0">
              <span className="block text-sm text-muted-foreground">Ainda não tem conta?</span>
              <span className="block text-[15px] font-bold text-foreground">Monte seu plano</span>
            </span>
            <ArrowRight className="w-4 h-4 shrink-0 text-foreground" aria-hidden />
          </button>
        )}

        {/* Quem criou a conta com Google não tem senha — precisa desta porta.
            Escondido em webview (Instagram/Gmail in-app) porque o OAuth quebra lá.

            O BOTÃO VOLTOU PRO APP (28/07). Em 25/07 ele foi escondido aqui com
            a nota "reativar junto com o deep link", porque o callback ia pro
            SITE e a sessão nascia no navegador. O deep link agora existe:
            `core://auth` + Custom Tab (ver auth-nativo.ts), medido dentro do
            APK. Sem esta porta, quem se cadastrava pelo Google no funil ficava
            TRANCADO FORA na volta — sem senha pra tentar o e-mail. */}
        {!isInAppBrowser() && (
          <>
            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t border-border" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-background px-2 text-muted-foreground">
                  {ehApple() ? "ou entre com" : "criou a conta com Google?"}
                </span>
              </div>
            </div>

            {/*
              SIGN IN WITH APPLE — regra 4.8. Existe porque o app oferece
              login do Google: nesse caso a Apple exige uma opção equivalente
              que limite os dados a nome+e-mail e permita esconder o e-mail.
              Vem ANTES do Google de propósito — a regra pede prominência ao
              menos igual, e "igual" com o outro em cima é discutível numa
              revisão. Só no iPhone: na web e no Android ninguém pediu isso, e
              a tela de login do Android está no ar funcionando.
            */}
            {ehApple() && (
              <Button
                type="button"
                onClick={handleApple}
                disabled={appleLoading || googleLoading || loading}
                className="w-full gap-2 h-11 bg-black text-white hover:bg-black/90"
              >
                {appleLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <AppleIcon />
                    Continuar com a Apple
                  </>
                )}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={handleGoogle}
              disabled={googleLoading || appleLoading || loading}
              className="w-full gap-2 h-11"
            >
              {googleLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <GoogleIcon />
                  Continuar com Google
                </>
              )}
            </Button>
          </>
        )}

        {/* Socorro pra senha — ganha destaque depois do 1º erro (no código primeiro não tem senha nenhuma pra socorrer) */}
        {!soCodigo && <div
          className={`rounded-xl border p-4 text-center space-y-1.5 transition-colors ${
            failedOnce
              ? "border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20"
              : "border-border bg-card"
          }`}
        >
          <p className="text-sm text-muted-foreground flex items-center justify-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5" />
            Não lembra a senha?
          </p>
          <Link to="/reset-password" className="text-sm text-primary font-semibold hover:underline">
            Redefinir senha em 1 minuto
          </Link>
        </div>}

        {/* 10/10: "Restaurar compras" saiu da welcome do funil enxuto (FUNIL_CALAI)
            e mora aqui — quem reinstalou e procura a assinatura da loja acaba
            nesta tela de qualquer jeito. Só no app das lojas. */}
        {app && <RestaurarCompras origem="entrar" />}

        {/* No app NÃO pode prometer vitalício: lá o modelo é assinatura, e a
            contradição reprova na revisão do Play. */}
        <p className="text-xs text-muted-foreground text-center flex items-center justify-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          {neutro
            ? "Seus dados ficam salvos na sua conta, em qualquer aparelho."
            : "Acesso vitalício: pagou uma vez, é seu pra sempre."}
        </p>
      </motion.div>
    </div>
  );
};

export default Entrar;
