/**
 * A CHAVE DA PRATELEIRA (22/12) — a retrospectiva nova (um objeto animado por tela, ../RetroPrateleira.tsx). LIGADA em
 * 23/12, no app e no site (dono, 01h30: "Sim vê se tá tudo certo antes").
 *
 * Com a chave desligada nada muda: abre a retrospectiva de antes (lib/retro-outubro.ts › retroNovaAtiva) e o código da
 * prateleira nem é baixado. Com ela ligada, todo mês de outubro/2026 em diante abre na prateleira, a partir do dia 1º
 * do mês seguinte (a mesma data de hoje). Só dezembro abre antes: no dia 31, quando todo mundo posta a retrospectiva do ano.
 *
 * QUEM DECIDE, nesta ordem (o molde é lib/retro-outubro.ts):
 *   1. a força de QA deste navegador, pelo link (nunca no app das lojas):
 *        ?retro=prateleira  liga aqui (e mostra o mês corrente, com os dados até hoje)
 *        ?retro=outubro     mostra a de hoje (tela cheia), mesmo com a prateleira ligada pra todo mundo
 *        ?retro=off         mostra a antiga
 *        ?retro=auto        apaga a força: volta a valer o que vale pra todo mundo
 *   2. a metadata do RevenueCat: QUALQUER offering pode carregar `retro_prateleira: "on" | "off"` (a `current` vence);
 *   3. a última resposta do RevenueCat guardada NESTE aparelho: quem abre pela notificação do dia 1º chega antes de a
 *      loja responder, e sem isto veria a antiga justo no dia que importa;
 *   4. as constantes aqui embaixo.
 *
 * Além da chave há um botão de emergência no site, que não depende da loja: `desligado: true` no versao.json do motor
 * (carregar-motor.ts).
 */
import { isNativeShell } from "@/lib/native-shell";
import { PARAM_QA_RETRO, RETRO_OUTUBRO } from "@/lib/retro-outubro";

export type ModoPrateleira = "on" | "off";

/** Desligar no site = "off" aqui + deploy. No app = `retro_prateleira: "off"` no RevenueCat, sem build. Nos dois, na hora: `desligado: true` no versao.json. */
export const RETRO_PRATELEIRA_APP: ModoPrateleira = "on";
export const RETRO_PRATELEIRA_WEB: ModoPrateleira = "on";

/** O dia de dezembro em que a retrospectiva dele já abre, com a prateleira ligada. */
export const DEZEMBRO_ABRE_NO_DIA = 31;

export const CHAVE_REMOTA_PRATELEIRA = "retro_prateleira";
export const CHAVE_FORCA_PRATELEIRA = "retro-prateleira-force";
/** A última resposta do RevenueCat neste aparelho. O nome não começa com um prefixo que a vassoura apaga (lib/chaves-do-aparelho). */
export const CHAVE_ULTIMA_PRATELEIRA = "retro-prateleira-remota";
/** O fundo da espera: a parede da abertura, pra retrospectiva entrar sem piscar outra cor. Mora aqui porque a página a usa antes de baixar a tela. */
export const FUNDO_DA_PRATELEIRA = "radial-gradient(circle 75vh at 12% 10%, rgba(255,255,255,.5), rgba(255,255,255,0)), linear-gradient(171deg, #FBD9E1, #F3BFCD)";
/** O valor do link de QA. */
export const VALOR_QA_PRATELEIRA = "prateleira";

const ls = {
  get: (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* storage bloqueado */ } },
  del: (k: string) => { try { localStorage.removeItem(k); } catch { /* storage bloqueado */ } },
};

const modoDe = (v: unknown): ModoPrateleira | null => {
  const s = String(v ?? "").trim().toLowerCase();
  return s === "on" || s === "off" ? s : null;
};

type Offering = { metadata?: Record<string, unknown> } | null | undefined;
type Offerings = { current?: Offering; all?: Record<string, Offering> } | null | undefined;

/** O que o RevenueCat disse NESTA abertura (undefined = ainda não respondeu; null = respondeu e a chave não existe lá). */
let remota: ModoPrateleira | null | undefined;

/** Decisão pura: lê `retro_prateleira` da metadata de todas as offerings (a `current` vence). */
export function lerChaveRemotaPrateleira(offerings: unknown): ModoPrateleira | null {
  const o = offerings as Offerings;
  let lida: ModoPrateleira | null = null;
  for (const off of Object.values(o?.all ?? {})) if (off !== o?.current) lida = modoDe(off?.metadata?.[CHAVE_REMOTA_PRATELEIRA]) ?? lida;
  return modoDe(o?.current?.metadata?.[CHAVE_REMOTA_PRATELEIRA]) ?? lida;
}

/**
 * O revenuecat.ts chama isto com o resultado de cada getOfferings(). O valor lido fica guardado no aparelho; chave tirada
 * do RevenueCat apaga o guardado (senão quem leu "on" uma vez ficaria ligado pra sempre). Resposta sem nenhuma offering
 * não é resposta: fica como estava.
 */
export function registrarPrateleiraRemota(offerings: unknown): void {
  try {
    const o = offerings as Offerings;
    if (!o || (!o.current && Object.keys(o.all ?? {}).length === 0)) return;
    const antes = prateleiraLigada();
    remota = lerChaveRemotaPrateleira(o);
    if (remota) ls.set(CHAVE_ULTIMA_PRATELEIRA, remota);
    else ls.del(CHAVE_ULTIMA_PRATELEIRA);
    // o texto do aviso do dia 1º é congelado quando ele é agendado: a chave virou, refaz
    if (prateleiraLigada() !== antes && isNativeShell()) void import("@/lib/notificacoes").then((m) => m.refazerAvisoDaRetrospectiva()).catch(() => undefined);
  } catch { /* metadata estranha: fica como estava */ }
}
/** Só testes: como se o app tivesse acabado de abrir (o guardado no aparelho fica). */
export const _zerarPrateleiraRemota = (): void => { remota = undefined; };

/** Lê o `?retro=` do endereço (ver o alto do arquivo). Nunca no app das lojas. */
export function guardarForcaPrateleira(busca?: string | URLSearchParams): void {
  if (isNativeShell()) return;
  let p: URLSearchParams;
  try { p = busca instanceof URLSearchParams ? busca : new URLSearchParams(busca ?? window.location.search); } catch { return; }
  const v = p.get(PARAM_QA_RETRO);
  if (v === VALOR_QA_PRATELEIRA) ls.set(CHAVE_FORCA_PRATELEIRA, "on");
  else if (v === "off" || v === "outubro" || v === "on") ls.set(CHAVE_FORCA_PRATELEIRA, "off");
  else if (v === "auto") ls.del(CHAVE_FORCA_PRATELEIRA);
}

/** A força de QA deste navegador (null = nenhuma; sempre null no app das lojas). */
export const forcaPrateleira = (): ModoPrateleira | null => (isNativeShell() ? null : modoDe(ls.get(CHAVE_FORCA_PRATELEIRA)));

/** A chave, sem a data: força de QA (web) > RevenueCat nesta abertura > última resposta guardada > constante. */
export function prateleiraLigada(): boolean {
  const forca = forcaPrateleira();
  if (forca) return forca === "on";
  const loja = remota === undefined ? modoDe(ls.get(CHAVE_ULTIMA_PRATELEIRA)) : remota;
  if (loja) return loja === "on";
  return (isNativeShell() ? RETRO_PRATELEIRA_APP : RETRO_PRATELEIRA_WEB) === "on";
}

/** O dia em que a retrospectiva de um mês abre (à 0h): o 1º do mês seguinte; dezembro, com a prateleira ligada, o 31. */
export const abreEm = (ano: number, mesIdx: number): Date =>
  mesIdx === 11 && prateleiraLigada() ? new Date(ano, 11, DEZEMBRO_ABRE_NO_DIA) : new Date(ano, mesIdx + 1, 1);

/** O mês que a porta mostra hoje, na Home, em Finanças e na página: o último que já abriu. */
export function mesDaPorta(agora: Date = new Date()): { ano: number; mesIdx: number } {
  const adiantado = agora.getMonth() === 11 && agora >= abreEm(agora.getFullYear(), 11);
  const d = new Date(agora.getFullYear(), agora.getMonth() - (adiantado ? 0 : 1), 1);
  return { ano: d.getFullYear(), mesIdx: d.getMonth() };
}

/**
 * A prateleira vale pra este mês, aqui, agora? Outubro/2026 em diante, com a chave ligada e o mês já aberto (a força de QA
 * vê antes, com os dados até hoje). Não depende da chave `retro_outubro`: aquela escolhe entre a tela cheia e a antiga.
 */
export function retroPrateleiraAtiva(ano: number, mesIdx: number, agora: Date = new Date()): boolean {
  if (ano * 12 + mesIdx < RETRO_OUTUBRO.ano * 12 + RETRO_OUTUBRO.mesIdx) return false;
  if (!prateleiraLigada()) return false;
  return agora >= abreEm(ano, mesIdx) || forcaPrateleira() === "on";
}
