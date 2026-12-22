import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { forcaRetroOutubro, guardarForcaRetroOutubro, PARAM_QA_RETRO, RETRO_OUTUBRO, retroNovaAtiva } from "@/lib/retro-outubro";
import { DEZEMBRO_ABRE_NO_DIA, forcaPrateleira, FUNDO_DA_PRATELEIRA, guardarForcaPrateleira, mesDaPorta, prateleiraLigada, retroPrateleiraAtiva, VALOR_QA_PRATELEIRA } from "@/components/compartilhar/prateleira/chave";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useVoltarDaSubpagina } from "@/lib/volta-da-demo";
import { motion } from "framer-motion";
import { ArrowLeft, ChevronRight, Loader2, Sparkles } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useUserData } from "@/hooks/use-user-data";
import { trackEvent } from "@/lib/analytics";
import { construirRetroMes, lerDadosDaVida, nomeDaPessoa, type Leitor, type RetroMes } from "@/lib/retrospectiva";
import { MonthlyWrapped } from "@/components/wrapped/MonthlyWrapped";
import { CHAVE_RETRO_NOVA_ABERTA, marcarRetroNovaNoAparelho } from "@/lib/retro-aviso";
import { CHAVE_DO_TEMA, lerTema, type TemaDaRetro } from "@/components/wrapped/temas";
import { BORDA, CROCHE, FUNDO, INTER, MESES_CURTOS, serifada } from "@/components/wrapped/CartaoRetroNova";
import { foilCss } from "@/components/wrapped/prancheta";
import { Espiral, Fita, P3, creme, kicker, linho, relevo, serif, vinheta } from "@/components/wrapped/pecas-planner";

/**
 * A casa da retrospectiva (27/07).
 *
 * Antes ela só existia como um banner dentro de Finanças — quem não abria
 * aquele módulo nunca soube que existia. Agora tem endereço próprio, que é
 * pra onde a NOTIFICAÇÃO mensal e o item do menu apontam.
 *
 * E não é de um mês só: a tela lista os meses com dados, porque a graça de
 * uma retrospectiva é poder voltar nela. Quem chega pela notificação já cai
 * com o mês certo aberto (`?mes=`), sem precisar escolher nada.
 *
 * (26/09) Os dados vêm do STORE (useUserData), não do localStorage, e os
 * meses são RECALCULADOS quando ele carrega ou muda: no dia 1º, aberto pela
 * notificação com o app frio, o cálculo único da montagem acontecia antes da
 * carga do servidor e do arquivamento do mês — e setembro saía sem Finanças.
 */

/**
 * (23/10) A RETROSPECTIVA NOVA em cards animados (src/components/compartilhar/RetroOutubro): TODO mês a partir
 * de outubro/2026 (16/12: antes só outubro, e novembro abria na antiga), atrás da chave `retro_outubro`
 * (lib/retro-outubro). Setembro/2026 e antes, ou com a chave desligada: a de sempre (o componente nem baixa).
 * QA: `/retrospectiva?retro=outubro` liga neste navegador e abre direto (com os dados até hoje).
 */
const RetroOutubro = lazy(() => import("@/components/compartilhar/RetroOutubro"));

/**
 * (22/12) A RETROSPECTIVA PRATELEIRA (um objeto animado por tela), atrás da chave `retro_prateleira` — DESLIGADA
 * (compartilhar/prateleira/chave.ts). Ligada, vale de outubro/2026 em diante, no lugar da de hoje; sem dado no mês fica a
 * de hoje. QA: `/retrospectiva?retro=prateleira` liga neste navegador e abre o mês corrente (com os dados até hoje).
 */
const RetroPrateleira = lazy(() => import("@/components/compartilhar/RetroPrateleira"));

/** "1 livros" é o tipo de detalhe que faz o app parecer feito às pressas. */
const plural = (n: number, um: string, muitos: string) => `${n} ${n === 1 ? um : muitos}`;

const RESUMO_DE = (r: RetroMes): string => {
  const v = r.vida;
  const partes: string[] = [];
  if (v && v.diasAtivos > 0) partes.push(plural(v.diasAtivos, "dia ativo", "dias ativos"));
  if (v && v.livros.length > 0) partes.push(plural(v.livros.length, "livro", "livros"));
  if (v && v.treinos > 0) partes.push(plural(v.treinos, "treino", "treinos"));
  if (r.financas && r.financas.txCount > 0) partes.push(plural(r.financas.txCount, "gasto", "gastos")); // txCount = só gastos e fixos; a capa do mês conta entradas também
  // fallbacks: um mês pode existir só por diário, humor ou água — sem eles a
  // linha caía num texto genérico que não dizia nada.
  if (partes.length === 0 && v && v.diasDeDiario > 0) partes.push(plural(v.diasDeDiario, "dia de diário", "dias de diário"));
  if (partes.length === 0 && v && v.humorMedio !== null) partes.push(`humor ${v.humorMedio.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}/5`); // vírgula decimal (26/09)
  if (partes.length === 0 && v && v.copos > 0) partes.push(plural(v.copos, "copo d'água", "copos d'água"));
  if (partes.length === 0 && r.financas) partes.push("suas finanças do mês");
  return partes.slice(0, 3).join(" · ") || "seu mês em números";
};

const idDe = (r: RetroMes) => `${r.ano}-${r.mesIdx}`;

/** (22/12) com a prateleira ligada, cada mês da lista é um pedaço dela: uma parede de cada cor e um objeto do que a pessoa
 *  fez no mês. O mais novo é rosa com o novelo, como o cartão da Home. */
const PAREDES_DA_LISTA = [["#FBD9E1", "#F3BFCD"], ["#FBE9BC", "#F1D48C"], ["#D6EAF8", "#AFD2EC"], ["#DCEBD5", "#B9D5B2"], ["#FCDFC8", "#F3BF9A"], ["#E7DEF7", "#CBB9EA"]];
const objetoDoMes = (r: RetroMes): string => {
  const v = r.vida, tem = [v && v.diasAtivos > 0 && "planta4", v && v.treinos > 0 && "halteres", v && v.livros.length > 0 && "livro_frente", r.financas && r.financas.txCount > 0 && "sacola1"].filter(Boolean) as string[];
  return tem.length ? tem[r.mesIdx % tem.length] : "novelo";
};

/** (26/09, temas) o fundo da espera = o da capa do tema salvo (a espera emenda na capa sem piscar). */
const FUNDO_DA_ESPERA: Record<TemaDaRetro, { fundo: string; spinner: string }> = {
  paginas: { fundo: P3.grafite, spinner: "rgba(230,193,92,.8)" },
  edicao: { fundo: "#1b1b20", spinner: "rgba(246,241,231,.7)" },
  recortes: { fundo: "#d5b787", spinner: "rgba(35,35,39,.6)" },
};

/**
 * Chaves que passam de 50KB com facilidade: a hidratação não as grava no
 * localStorage, e se a carga do servidor falhou elas não estão no store.
 * Busca UMA vez por sessão, só as que faltam (26/09).
 */
const CHAVES_PESADAS = ["journal-entries", "lib-books", "mood-log", "rotina-habit-log"];
const jaBuscadas = new Set<string>();

/** Quanto esperar pelo mês pedido antes de desistir e mostrar a lista. */
const ESPERA_MAXIMA_MS = 8000;

/**
 * (01/11) A retrospectiva de outubro abriu no visual NOVO: marca na conta (e no aparelho) — o aviso
 * "ganhou cara nova" da Home (wrapped/AvisoRetroNova, lib/retro-aviso) não aparece mais pra esta conta.
 */
const MarcaRetroNovaAberta = () => {
  const { user } = useAuth();
  const { get, set } = useUserData();
  const uid = user?.id ?? null;
  const jaTem = get<unknown>(CHAVE_RETRO_NOVA_ABERTA, null) != null;
  useEffect(() => {
    if (!uid) return;
    marcarRetroNovaNoAparelho(uid);
    if (!jaTem) set(CHAVE_RETRO_NOVA_ABERTA, { em: new Date().toISOString() }, { system: true });
  }, [uid, jaTem, set]);
  return null;
};

const Retrospectiva = () => {
  const { user } = useAuth();
  const { get, loaded, fetchKey } = useUserData();
  const navigate = useNavigate();
  const voltar = useVoltarDaSubpagina("/home");
  const [params] = useSearchParams();
  const mesPedido = params.get("mes");
  const uid = user?.id ?? null;
  // (23/10) `?retro=outubro` (QA, só na web): grava a força ANTES de qualquer conta e abre outubro direto
  const [qaOutubro, setQaOutubro] = useState(() => {
    guardarForcaRetroOutubro(params);
    return params.get(PARAM_QA_RETRO) === "outubro" && forcaRetroOutubro() === "on";
  });
  // (22/12) `?retro=prateleira` (QA, só na web): o mês do endereço, se já fechou; senão, o mês corrente direto
  const [qaPrateleira, setQaPrateleira] = useState(() => {
    guardarForcaPrateleira(params);
    return params.get(PARAM_QA_RETRO) === VALOR_QA_PRATELEIRA && forcaPrateleira() === "on" && !mesPedido;
  });
  const lerRetro = useMemo(() => (chave: string) => get<unknown>(chave, undefined), [get]);

  // Últimos 12 meses FECHADOS, do mais recente pro mais antigo. Começa no
  // mês passado de propósito (02/09, bug visto pelo dono): com o mês
  // CORRENTE na lista, a capa dizia "Setembro fechou" no dia 2 —
  // retrospectiva de mês que mal começou é mentira com dois dias de dado.
  // O próprio rodapé da tela já prometia o contrato certo: "fica pronta no
  // dia 1º". 12 é o teto natural: é o que cabe numa "vida no app".
  // (22/12) A exceção é dezembro com a prateleira ligada, que abre no dia 31.
  //
  // (26/09) `get` muda de identidade a cada mudança do store (e quando ele
  // termina de carregar): é a "versão dos dados" que faz os meses serem
  // refeitos. Mês com o MESMO conteúdo devolve o MESMO objeto, pra
  // retrospectiva aberta não re-renderizar a cada gravação.
  const cache = useRef(new Map<string, { json: string; r: RetroMes }>());
  const meses = useMemo(() => {
    const ler: Leitor = (chave) => get<unknown>(chave, undefined);
    const hoje = new Date();
    // um snapshot só pros 12 meses: as chaves de vida são globais e algumas
    // são grandes (diário), então reler por mês seria 12× o mesmo parse.
    const dados = lerDadosDaVida(ler);
    const out: RetroMes[] = [];
    const maisNovo = mesDaPorta(hoje);
    for (let atras = 0; atras < 12; atras++) {
      const d = new Date(maisNovo.ano, maisNovo.mesIdx - atras, 1);
      const r = construirRetroMes(d.getFullYear(), d.getMonth(), uid, dados, { ler, agora: hoje });
      if (!r) continue;
      const json = JSON.stringify(r);
      const antes = cache.current.get(idDe(r));
      if (antes && antes.json === json) out.push(antes.r);
      else {
        cache.current.set(idDe(r), { json, r });
        out.push(r);
      }
    }
    return out;
    // `loaded` de propósito: o fim da carga refaz os meses mesmo num provider cujo `get` não mude
  }, [uid, get, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // Chave pesada que não veio (carga do servidor falhou): busca sob demanda.
  const fetchKeyRef = useRef(fetchKey);
  fetchKeyRef.current = fetchKey;
  const getRef = useRef(get);
  getRef.current = get;
  useEffect(() => {
    if (!loaded || !uid) return;
    for (const chave of CHAVES_PESADAS) {
      const marca = `${uid}:${chave}`;
      if (jaBuscadas.has(marca) || getRef.current<unknown>(chave, undefined) !== undefined) continue;
      jaBuscadas.add(marca);
      void fetchKeyRef.current(chave).catch(() => null);
    }
  }, [loaded, uid]);

  // Qual mês está aberto é um ID, não o objeto: o objeto é refeito quando o
  // store muda, e a retrospectiva aberta acompanha.
  const [abertoId, setAbertoId] = useState<string | null>(null);
  // Chegou pela notificação/atalho com um mês no endereço? Abre direto nele —
  // assim que ele existir nos dados (no dia 1º, com o app frio, os dados
  // chegam depois da primeira pintura).
  const [pedidoEncerrado, setPedidoEncerrado] = useState(!mesPedido);
  const [desistiu, setDesistiu] = useState(false);
  const alvo = mesPedido?.toLowerCase() ?? null;
  const doPedido = !pedidoEncerrado && alvo ? meses.find((m) => m.mes.toLowerCase() === alvo) ?? null : null;
  const esperandoPedido = !pedidoEncerrado && !doPedido && !loaded && !desistiu;

  useEffect(() => {
    if (!esperandoPedido) return;
    const t = window.setTimeout(() => setDesistiu(true), ESPERA_MAXIMA_MS);
    return () => window.clearTimeout(t);
  }, [esperandoPedido]);
  // Carregou (ou cansou de esperar) e o mês não tem nada: fica a lista, e o
  // pedido não abre sozinho mais tarde por cima dela.
  useEffect(() => {
    if (!pedidoEncerrado && !doPedido && (loaded || desistiu)) setPedidoEncerrado(true);
  }, [pedidoEncerrado, doPedido, loaded, desistiu]);

  // (22/12) prateleira ou a de hoje? A escolha vale a abertura inteira: a loja respondendo com a retrospectiva aberta não
  // troca uma pela outra no meio. Fechou, a próxima abertura escolhe de novo.
  const escolhida = useRef<{ id: string; prateleira: boolean } | null>(null);
  const ehPrateleira = useCallback((r: RetroMes): boolean => {
    if (escolhida.current?.id !== idDe(r)) escolhida.current = { id: idDe(r), prateleira: retroPrateleiraAtiva(r.ano, r.mesIdx) };
    return escolhida.current.prateleira;
  }, []);
  const comVersao = useCallback((r: RetroMes) => (ehPrateleira(r) ? { versao: "prateleira" } : {}), [ehPrateleira]);
  // o motor do desenho pode vir do site (prateleira/carregar-motor.ts): pergunta já, enquanto a pessoa escolhe o mês
  useEffect(() => { if (prateleiraLigada()) void import("@/components/compartilhar/prateleira/carregar-motor").then((m) => m.carregarMotor(), () => undefined); }, []);

  // (26/09) quem abria pela notificação não gerava wrapped_open — o funil da
  // notificação não tinha o passo "abriu".
  const contouPedido = useRef(false);
  useEffect(() => {
    if (!doPedido || contouPedido.current) return;
    contouPedido.current = true;
    // (26/09, temas) com o tema salvo: quem abre em qual pele
    trackEvent("wrapped_open", { month: doPedido.mes, origem: params.get("origem") || "notif", tema: lerTema(getRef.current<unknown>(CHAVE_DO_TEMA, null)), ...comVersao(doPedido) });
  }, [doPedido, params, comVersao]);

  const abrir = (r: RetroMes, origem: string) => {
    trackEvent("wrapped_open", { month: r.mes, origem, tema: lerTema(get<unknown>(CHAVE_DO_TEMA, null)), ...comVersao(r) });
    setPedidoEncerrado(true);
    setAbertoId(idDe(r));
  };

  const aberto = doPedido ?? (abertoId ? meses.find((m) => idDe(m) === abertoId) ?? null : null);
  // "O setembro de Ana" (26/09, redesenho): o nome que a pessoa deu, nunca o e-mail
  const nome = nomeDaPessoa((chave) => get<unknown>(chave, undefined), user?.user_metadata);

  if (qaOutubro) {
    return (
      <Suspense fallback={<div className="fixed inset-0 z-[400]" style={{ background: "#0e0e11" }} />}>
        <MarcaRetroNovaAberta />
        <RetroOutubro
          ler={lerRetro}
          ano={RETRO_OUTUBRO.ano}
          mesIdx={RETRO_OUTUBRO.mesIdx}
          onClose={() => setQaOutubro(false)}
          onProximoPasso={(rota) => navigate(rota, { replace: true })}
          semDados={
            <div className="fixed inset-0 z-[400] grid place-items-center text-center px-8" style={{ background: "#0e0e11", color: "#fff" }}>
              <div>
                <p className="text-base font-bold">Outubro não tem registros nesta conta.</p>
                <button onClick={() => setQaOutubro(false)} className="mt-5 rounded-full bg-white text-black font-bold px-6 py-2.5 text-sm">Voltar</button>
              </div>
            </div>
          }
        />
      </Suspense>
    );
  }

  if (qaPrateleira) {
    const hoje = new Date();
    const sair = () => setQaPrateleira(false);
    return (
      <Suspense fallback={<div className="fixed inset-0 z-[400]" style={{ background: FUNDO_DA_PRATELEIRA }} />}>
        <RetroPrateleira
          ler={lerRetro}
          ano={hoje.getFullYear()}
          mesIdx={hoje.getMonth()}
          chegando={!loaded}
          onClose={sair}
          onProximoPasso={(rota) => navigate(rota, { replace: true })}
          reserva={
            <div className="fixed inset-0 z-[400] grid place-items-center text-center px-8" style={{ background: FUNDO_DA_PRATELEIRA, color: "#2A282E" }}>
              <div>
                <p className="text-base font-bold">Este mês ainda não tem registro nesta conta.</p>
                <button onClick={sair} className="mt-5 rounded-full font-bold px-6 py-2.5 text-sm" style={{ background: "#2A282E", color: "#FBF4E8" }}>Voltar</button>
              </div>
            </div>
          }
        />
      </Suspense>
    );
  }

  if (aberto) {
    const fechar = () => {
      escolhida.current = null;
      setPedidoEncerrado(true);
      setAbertoId(null);
    };
    const antiga = <MonthlyWrapped retro={aberto} nome={nome} onClose={fechar} />;
    // outubro/2026 em diante, com a chave ligada (e o mês acabado): os cards animados do mês ABERTO. Atrás da prateleira,
    // a que a pessoa veria no dia 1º: em 31/12 dezembro ainda não acabou
    const deHoje = retroNovaAtiva(aberto.ano, aberto.mesIdx, ehPrateleira(aberto) ? new Date(aberto.ano, aberto.mesIdx + 1, 1) : undefined) ? (
      <Suspense fallback={<div className="fixed inset-0 z-[400]" style={{ background: "#0e0e11" }} />}>
        <MarcaRetroNovaAberta />
        <RetroOutubro ler={lerRetro} ano={aberto.ano} mesIdx={aberto.mesIdx} onClose={fechar} semDados={antiga} onProximoPasso={(rota) => navigate(rota, { replace: true })} />
      </Suspense>
    ) : antiga;
    if (!ehPrateleira(aberto)) return deHoje;
    return (
      <Suspense fallback={<div className="fixed inset-0 z-[400]" style={{ background: FUNDO_DA_PRATELEIRA }} />}>
        <MarcaRetroNovaAberta />
        <RetroPrateleira key={idDe(aberto)} ler={lerRetro} ano={aberto.ano} mesIdx={aberto.mesIdx} chegando={!loaded} onClose={fechar} reserva={deHoje} onProximoPasso={(rota) => navigate(rota, { replace: true })} />
      </Suspense>
    );
  }

  if (esperandoPedido) {
    // mesmo fundo da capa (a do tema salvo): a espera emenda na retrospectiva sem piscar a lista
    const espera = prateleiraLigada() ? { fundo: FUNDO_DA_PRATELEIRA, spinner: "rgba(42,40,46,.45)" } : FUNDO_DA_ESPERA[lerTema(get<unknown>(CHAVE_DO_TEMA, null))];
    return (
      <div
        className="fixed inset-0 z-[400] grid place-items-center"
        style={{ background: espera.fundo }}
        aria-busy="true"
        aria-label="Carregando a retrospectiva"
      >
        <Loader2 className="w-7 h-7 animate-spin" style={{ color: espera.spinner }} />
      </div>
    );
  }

  const dezembroNoDia31 = prateleiraLigada() && new Date().getMonth() === 11 && mesDaPorta().mesIdx !== 11;
  return (
    <div className="min-h-[100dvh] bg-background">
      {/* (22/12) sem a folga do relógio aqui: o app inteiro já desce por ela (.app-safe-shell), e com as duas sobrava um vão em cima do título no iPhone */}
      <header className="sticky top-0 z-10 flex items-center gap-3 px-4 py-3 bg-background/85 backdrop-blur border-b border-border">
        <button
          onClick={voltar}
          aria-label="Voltar"
          className="p-1.5 -ml-1.5 rounded-lg hover:bg-muted transition-colors"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-base font-bold">Retrospectiva</h1>
      </header>

      <div className="px-4 py-5 space-y-3 pb-[max(1.5rem,var(--app-safe-bottom))]">
        {meses.length === 0 && !loaded ? (
          <div className="pt-24 grid place-items-center" aria-busy="true">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        ) : meses.length === 0 ? (
          <div className="pt-16 text-center px-6">
            <span className="inline-grid place-items-center w-16 h-16 rounded-2xl bg-primary/10 text-primary mb-5">
              <Sparkles className="w-7 h-7" />
            </span>
            <p className="text-lg font-bold">Sua primeira retrospectiva tá vindo</p>
            <p className="text-sm text-muted-foreground mt-2 leading-relaxed max-w-[300px] mx-auto">
              Marque hábitos, registre gastos, termine um livro — no fim do mês
              tudo isso vira uma retrospectiva sua, pronta pra compartilhar.
            </p>
            <button
              onClick={() => navigate("/home")}
              className="mt-7 rounded-full bg-primary text-primary-foreground font-semibold px-7 py-3 text-sm active:scale-95 transition-transform"
            >
              Começar o mês
            </button>
          </div>
        ) : (
          // (02/11, dono: "em retrospectivas esse card ainda é o antigo") cada mês no visual NOVO — o mesmo grafite do
          // cartão da Home (CartaoRetroNova): selo "RETROSPECTIVA · OUT / 26", o mês grande, o resumo; o mais recente ganha
          // ", do seu jeito." em magenta. Sai a lombada do planner (linho, espiral, foil).
          meses.map((r, i) => {
            const croche = retroPrateleiraAtiva(r.ano, r.mesIdx), [claro, escuro] = PAREDES_DA_LISTA[i % PAREDES_DA_LISTA.length];
            return (
            <motion.button
              key={idDe(r)}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05, duration: 0.35 }}
              onClick={() => abrir(r, "lista")}
              className="relative block w-full overflow-hidden text-left active:scale-[0.99] transition-transform"
              style={{ borderRadius: 16, background: croche ? `linear-gradient(172deg, ${claro} 0%, ${escuro} 100%)` : FUNDO, boxShadow: croche ? CROCHE.borda : BORDA, fontFamily: INTER, WebkitFontSmoothing: "antialiased" }}
              data-estilo={croche ? "croche" : "novo"}
            >
              <span className="relative flex items-center gap-3" style={{ padding: "14px 14px 15px 18px" }}>
                <span className="flex-1 min-w-0">
                  <span className="block whitespace-nowrap" style={{ color: croche ? CROCHE.apoio : "#d6d0d8", fontSize: 9.5, letterSpacing: ".1em", fontWeight: 800 }}>
                    RETROSPECTIVA · {MESES_CURTOS[r.mesIdx] ?? ""} / {String(r.ano).slice(-2)}
                  </span>
                  <span className="block" style={{ fontSize: 22, fontWeight: 900, letterSpacing: "-0.03em", lineHeight: 1.1, marginTop: 4, whiteSpace: "nowrap" }}>
                    <span style={{ color: croche ? CROCHE.titulo : "#fffdf8" }}>{r.mes}</span>
                    {i === 0 && (croche ? <span className="block" style={{ ...serifada, color: CROCHE.titulo, fontSize: 27, lineHeight: 1 }}>virou crochê.</span> : <span style={{ color: "#db2777" }}>, do seu jeito.</span>)}
                  </span>
                  <span className="block truncate" style={{ fontSize: 12, color: croche ? CROCHE.apoio : "rgba(255,253,248,.6)", marginTop: 4 }}>{RESUMO_DE(r)}</span>
                </span>
                {croche && <img src={`/retro/objetos/${i === 0 ? "novelo" : objetoDoMes(r)}.webp`} alt="" aria-hidden className="shrink-0 object-contain" style={i === 0 ? { width: "clamp(60px, calc(100vw - 298px), 92px)", height: 88, margin: "-6px -4px -6px -8px" } : { width: 62, height: 58, margin: "-4px -4px -4px -8px" }} />}
                <ChevronRight className="w-4 h-4 shrink-0" style={{ color: croche ? CROCHE.apoio : "#d6d0d8" }} />
              </span>
            </motion.button>
            );
          })
        )}

        {meses.length > 0 && (
          <p className="text-[11px] text-muted-foreground text-center pt-3 px-6 leading-relaxed">
            {dezembroNoDia31 ? `A de dezembro fica pronta no dia ${DEZEMBRO_ABRE_NO_DIA}` : "A retrospectiva do mês fica pronta no dia 1º"}. Te avisamos quando chegar.
          </p>
        )}
      </div>
    </div>
  );
};

export default Retrospectiva;
