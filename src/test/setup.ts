import "@testing-library/jest-dom";
import { configure } from "@testing-library/dom";
import { afterAll } from "vitest";

/* 26/12 — FOLGA COM O COMPUTADOR CHEIO: `waitFor` e `findBy` desistem em 1 s, e na suíte inteira (8 mil testes ao mesmo tempo) uma tela
 * grande leva mais que isso pra montar: teste certo caía à toa e travava o envio. Esperar mais não afrouxa nada, o teste segue assim que a
 * condição vale. (Vem do pacote de baixo, `dom`, pra não carregar o React nos testes que não têm tela.) */
configure({ asyncUtilTimeout: 12_000 });

/* 1.0.17 — a guarda do toque duplo dos Montar (hooks/use-guarda-de-toque) ignora toques por ~450 ms depois de cada troca
 * de passo; os fluxos dos testes clicam em sequência em < 1 ms. Zerada aqui; o teste da guarda liga ela. */
(globalThis as { __CORE_GUARDA_TOQUE_MS?: number }).__CORE_GUARDA_TOQUE_MS = 0;

/* 1.0.21 — FLUXO ENXUTO (lib/fluxo-enxuto): o padrão do iPhone é "on", mas a suíte de antes descreve o fluxo de hoje
 * (montar, intro, tour, "Tá dentro!") — que é exatamente o "off". Aqui o padrão do app vira "off"; os testes do enxuto
 * (src/test/fluxo-enxuto*.test.tsx, o pós-compra) apagam este global e veem o padrão de verdade. */
(globalThis as { __FLUXO_ENXUTO_PADRAO_APP__?: string }).__FLUXO_ENXUTO_PADRAO_APP__ = "off";

/* 27/10 — HOME NOVA NO SITE (lib/web-home-nova): a chave WEB_HOME_NOVA é "on", mas a suíte de antes descreve o site de
 * hoje (nada classificado, Home de hoje). Aqui ela vira "off"; os testes da chave (web-home-nova.test.tsx) apagam o global. */
(globalThis as { __WEB_HOME_NOVA__?: string }).__WEB_HOME_NOVA__ = "off";
// 31/10: o planner novo e a oferta com as folhas foram LIGADOS no site; a suíte de antes descreve as chaves desligadas
(globalThis as { __PLANNER_2027__?: string; __U27_PLANNER__?: string }).__PLANNER_2027__ = "off";
(globalThis as { __PLANNER_2027__?: string; __U27_PLANNER__?: string }).__U27_PLANNER__ = "off";
/* 12/11 — PAYWALL SEM TESTE (lib/paywall-teste): o padrão do app é "off" (sem teste), mas a suíte de antes descreve o
 * paywall COM o teste de 3 dias — que é exatamente o "on". Aqui a suíte inteira roda com "on" (é a trava de que o "on"
 * ficou igual ao de hoje); os testes da chave (paywall-sem-teste*.test.tsx) apagam o global e veem o padrão de verdade. */
(globalThis as { __PAYWALL_TESTE__?: string }).__PAYWALL_TESTE__ = "on";

/**
 * REDE EXTERNA BLOQUEADA NOS TESTES (28/09). O cliente do Supabase aponta pra
 * PRODUÇÃO (endereço fixo em integrations/supabase/client) e o trackEvent
 * grava em analytics_events de verdade, com user_id nulo (a policy do anon
 * aceita). Em 27/09 a suíte sujou o banco com eventos de teste — e o hook de
 * push roda a suíte inteira a cada push.
 *
 * Este arquivo roda ANTES dos imports de cada teste, e o supabase-js guarda a
 * referência do `fetch` quando o cliente é criado: trocando aqui, todo pedido
 * que não seja localhost falha na hora (o supabase-js devolve {error}, nada
 * quebra). Nenhum teste dependia de rede de verdade; quem precisar de
 * resposta de mentira usa vi.stubGlobal("fetch", ...) por cima.
 * REDE_BLOQUEADA=1 mostra no fim de cada arquivo o que tentou sair.
 */
const fetchDeVerdade = globalThis.fetch;
const tentativas: string[] = [];
if (typeof fetchDeVerdade === "function") {
  globalThis.fetch = ((entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof entrada === "string" ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(url)) return fetchDeVerdade(entrada, init);
    tentativas.push(url);
    return Promise.reject(new TypeError(`rede externa bloqueada no teste: ${url}`));
  }) as typeof fetch;
}
afterAll(() => {
  if (process.env.REDE_BLOQUEADA === "1" && tentativas.length) {
    console.warn(`[rede bloqueada] ${tentativas.length} pedido(s): ${[...new Set(tentativas.map((u) => u.split("?")[0]))].join(", ")}`);
  }
});

/**
 * IntersectionObserver não existe no jsdom, e o framer-motion chama ele em
 * TODO `whileInView` — que é como quase toda seção dos paywalls aparece. Sem
 * este stub, qualquer teste que renderize um paywall morre no mount com
 * "IntersectionObserver is not defined", antes de chegar a asserção nenhuma.
 *
 * Dispara `isIntersecting: true` uma vez no observe: no teste a tela não
 * rola, então esperar interseção de verdade deixaria todo conteúdo animado
 * invisível pra sempre — e o teste passaria a medir a ausência do elemento,
 * não o conteúdo.
 */
class IntersectionObserverStub {
  private cb: IntersectionObserverCallback;
  root = null;
  rootMargin = "";
  thresholds: number[] = [];
  constructor(cb: IntersectionObserverCallback) { this.cb = cb; }
  observe(alvo: Element) {
    this.cb(
      [{ isIntersecting: true, target: alvo, intersectionRatio: 1 } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver
    );
  }
  unobserve() {}
  disconnect() {}
  takeRecords(): IntersectionObserverEntry[] { return []; }
}
// Arquivos com `// @vitest-environment node` (ex.: os testes do banco em PGlite) não têm window.
if (typeof window !== "undefined" && !("IntersectionObserver" in window)) {
  Object.defineProperty(window, "IntersectionObserver", {
    writable: true,
    value: IntersectionObserverStub,
  });
  Object.defineProperty(globalThis, "IntersectionObserver", {
    writable: true,
    value: IntersectionObserverStub,
  });
}

if (typeof window !== "undefined") Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});
