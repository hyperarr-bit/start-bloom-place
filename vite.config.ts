import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import fs from "fs";
import { componentTagger } from "lovable-tagger";
import { medicaoTextos } from "./vite-plugin-medicao-textos";
import { preloadDaHome } from "./vite-plugin-preload-home";
import { aplicarPreco } from "./src/p2027/preco";
import { buscaPlanner } from "./vite-plugin-busca-planner";

/** 23/11 (/2027): o preço da página vem de UM lugar (src/p2027/preco.ts) — cada %PRECO_2027% do 2027.html vira "27,90" no build e no dev */
const precoDa2027 = () => ({
  name: "preco-da-2027",
  transformIndexHtml: { order: "pre" as const, handler(html: string, ctx: { filename?: string; path?: string }) { return /(^|[\\/])2027\.html$/.test(ctx.filename || ctx.path || "") ? aplicarPreco(html) : html; } },
});

/**
 * A versão do app, lida do build.gradle no momento do build (29/07).
 *
 * O app não mostrava versão em canto nenhum, e isso custou uma investigação
 * inteira: o dono testou o login com Google, disse que ainda ia pro site, e
 * não dava pra saber se o conserto falhou ou se o aparelho estava com um
 * build de cinco dias atrás. Lida do gradle, e não escrita à mão, pra nunca
 * divergir do que a Play mostra.
 */
const versaoDoApp = (() => {
  try {
    const g = fs.readFileSync(path.resolve(__dirname, "android/app/build.gradle"), "utf8");
    const nome = g.match(/versionName\s+"([^"]+)"/)?.[1];
    const codigo = g.match(/versionCode\s+(\d+)/)?.[1];
    return nome && codigo ? `${nome} (${codigo})` : "dev";
  } catch {
    return "dev";
  }
})();

/**
 * QA 1.0.18: o "Meu acesso" do iPhone mostrava a versão do ANDROID ("1.0.133 (134)"). A do iPhone vem do
 * project.pbxproj (MARKETING_VERSION / CURRENT_PROJECT_VERSION), lida no build igual à do gradle.
 */
const versaoDoAppIos = (() => {
  try {
    const p = fs.readFileSync(path.resolve(__dirname, "ios/App/App.xcodeproj/project.pbxproj"), "utf8");
    const nome = p.match(/MARKETING_VERSION\s*=\s*"?([^";\s]+)"?;/)?.[1];
    const codigo = p.match(/CURRENT_PROJECT_VERSION\s*=\s*"?([^";\s]+)"?;/)?.[1];
    return nome && codigo ? `${nome} (${codigo})` : "dev";
  } catch {
    return "dev";
  }
})();

/** /missao → /missao.html no servidor de desenvolvimento e no `vite preview` (a Vercel faz pelo vercel.json). */
const rotaDaMissao = () => {
  let previa = false;
  const reescrever = (req: { url?: string }, res: { writeHead: (status: number, headers: Record<string, string>) => void; end: () => void }, next: () => void) => {
    if (/^\/conhecer\/?(\?|$)/.test(req.url ?? "")) { res.writeHead(302, { Location: (req.url ?? "").replace(/^\/conhecer\/?/, "/vitalicio") }); res.end(); return; }
    if (/^\/instalar\/demo\/?(\?|$)/.test(req.url ?? "")) req.url = req.url!.replace(/^\/instalar\/demo\/?/, "/instalar-demo.html");
    // 16/12: /download = o link da bio do Instagram (download.html + src/download/)
    else if (/^\/download\/?(\?|$)/.test(req.url ?? "")) req.url = req.url!.replace(/^\/download\/?/, "/download.html");
    else if (/^\/instalar\/?(\?|$)/.test(req.url ?? "")) req.url = req.url!.replace(/^\/instalar\/?/, "/instalar.html");
    else if (/^\/pra-sempre-67\/?(\?|$)/.test(req.url ?? "")) req.url = req.url!.replace(/^\/pra-sempre-67\/?/, "/pra-sempre-67.html");
    else if (/^\/pra-sempre\/?(\?|$)/.test(req.url ?? "")) req.url = req.url!.replace(/^\/pra-sempre\/?/, "/pra-sempre.html");
    else if (/^\/completo\/?(\?|$)/.test(req.url ?? "")) req.url = req.url!.replace(/^\/completo\/?/, "/completo.html");
    else if (/^\/tudo\/?(\?|$)/.test(req.url ?? "")) req.url = req.url!.replace(/^\/tudo\/?/, "/tudo.html");
    // 26/11: /planner = a /tudo sem o módulo de gastos na vitrine (planner.html + src/planner/; chave PAGINA_PLANNER no próprio HTML)
    else if (/^\/planner\/?(\?|$)/.test(req.url ?? "")) req.url = req.url!.replace(/^\/planner\/?/, "/planner.html");
    else if (/^\/dia\/?(\?|$)/.test(req.url ?? "")) req.url = req.url!.replace(/^\/dia\/?/, "/dia.html");
    // 23/11: /2027 = a página do carrossel 2027 (2027.html + src/p2027/; chave PAGINA_2027 no próprio HTML)
    else if (/^\/2027\/?(\?|$)/.test(req.url ?? "")) req.url = req.url!.replace(/^\/2027\/?/, "/2027.html");
    // 22/12: /meu2027 = a brincadeira pública da retrospectiva de crochê (meu-2027.html + src/meu2027/)
    else if (/^\/meu-?2027\/?(\?|$)/.test(req.url ?? "")) req.url = req.url!.replace(/^\/meu-?2027\/?/, "/meu-2027.html");
    else if (/^\/vitalicio\/demo\/?(\?|$)/.test(req.url ?? "")) req.url = req.url!.replace(/^\/vitalicio\/demo\/?/, "/conhecer-demo.html");
    else if (/^\/vitalicio\/?(\?|$)/.test(req.url ?? "")) req.url = req.url!.replace(/^\/vitalicio\/?/, "/conhecer.html");
    else if (req.url === "/missao" || req.url?.startsWith("/missao?")) req.url = req.url.replace("/missao", "/missao.html");
    // 28/10: a LANDING NOVA (/organizar → landing.html; a demo /organizar/demo continua no SPA)
    // 01/01: busca=planner = a cópia gerada no build (vite-plugin-busca-planner.ts); no dev ela não existe e vale a de sempre
    else if (previa && /^\/organizar\?(.*&)?busca=planner(&|$)/.test(req.url ?? "")) req.url = req.url!.replace("/organizar", "/organizar-planner.html");
    else if (req.url === "/organizar" || req.url?.startsWith("/organizar?")) req.url = req.url.replace("/organizar", "/landing.html");
    // 04/11: /vida = a mesma landing (o <head> vê a rota e liga a v3 + o checkout da chave CHECKOUT_HOTMART); /vida/obrigado = a página de obrigado da Hotmart
    else if (/^\/vida\/obrigado\/?(\?|$)/.test(req.url ?? "")) req.url = req.url!.replace(/^\/vida\/obrigado\/?/, "/vida-obrigado.html");
    else if (/^\/vida\/?(\?|$)/.test(req.url ?? "")) req.url = req.url!.replace(/^\/vida\/?/, "/landing.html");
    // 11/11: /simples = a mesma landing numa tela só (o <head> vê a rota: título + 3 celulares + preço + botão → checkout em tela cheia do Pix de R$ 27,90)
    else if (/^\/simples\/?(\?|$)/.test(req.url ?? "")) req.url = req.url!.replace(/^\/simples\/?/, "/landing.html");
    // 12/11: /tiktok = o mesmo /simples num link próprio (pra separar as vendas que vêm do TikTok)
    else if (/^\/tiktok\/?(\?|$)/.test(req.url ?? "")) req.url = req.url!.replace(/^\/tiktok\/?/, "/landing.html");
    // 04/11: /oferta = a mesma landing (o <head> vê a rota: página atual a R$ 67,90 + checkout Stripe; chave off → /organizar)
    else if (/^\/oferta\/?(\?|$)/.test(req.url ?? "")) req.url = req.url!.replace(/^\/oferta\/?/, "/landing.html");
    // 18/11: /escolha = a mesma landing com os 2 planos (o <head> vê a rota; chave PLANOS_PAGINA off → /oferta)
    else if (/^\/escolha\/?(\?|$)/.test(req.url ?? "")) req.url = req.url!.replace(/^\/escolha\/?/, "/landing.html");
    // 29/10: o painel do dono (/vendas → vendas.html, PWA própria com manifest e SW em /vendas/)
    else if (req.url === "/vendas" || req.url === "/vendas/" || req.url?.startsWith("/vendas?")) req.url = "/vendas.html" + (req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : "");
    next();
  };
  return {
    name: "rota-da-missao",
    configureServer(server: { middlewares: { use: (f: typeof reescrever) => void } }) { server.middlewares.use(reescrever); },
    configurePreviewServer(server: { middlewares: { use: (f: typeof reescrever) => void } }) { previa = true; server.middlewares.use(reescrever); },
  };
};

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  // Constante global, NÃO "import.meta.env.X": definir uma chave isolada de
  // import.meta.env faz o Vite substituir o objeto inteiro e derruba as
  // outras (VITE_SUPABASE_URL etc). Foi o que quebrou o smoke agora há pouco.
  define: {
    __APP_VERSION__: JSON.stringify(versaoDoApp),
    __APP_VERSION_IOS__: JSON.stringify(versaoDoAppIos),
    // 10/10: true SÓ no build de TESTE (RC_MOCK=1, do `npm run loja -- --teste`) — é o que deixa
    // o use-auth tratar a compra do mock como assinatura (lib/rc-mock). Produção: false.
    __RC_MOCK__: JSON.stringify(process.env.RC_MOCK === "1"),
  },
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  /*
   * TELA BRANCA EM ANDROID ANTIGO (03/08).
   *
   * Sem target explícito o Vite mira "navegadores de ~2020" (Chrome 87+), e o
   * bundle saía com sintaxe/globais que WebView velho não conhece —
   * `globalThis` aparecia 45× e só existe no Chrome 71+. Resultado real: um
   * aparelho de teste abriu o app numa tela branca muda, e como campanha de
   * app mira exatamente o Android popular sem atualização, cada instalação
   * dessas era dinheiro pago por alguém que nunca viu o paywall.
   *
   * es2015 é o piso de SINTAXE (esbuild transpila optional chaining, async,
   * etc). Globais de runtime que a transpilação não cobre (globalThis & cia)
   * têm polyfill inline no index.html, ANTES do bundle carregar.
   */
  build: {
    target: "es2015",
    /*
     * cssTarget EXPLÍCITO (04/08) — o es2015 acima quase desfez a si mesmo.
     *
     * Sem cssTarget, o Vite herda o build.target pro CSS. Só que "es2015"
     * não é navegador — não tem tabela de features CSS — e o esbuild PAROU
     * de rebaixar o shorthand `inset`. O target padrão (que inclui safari14)
     * expandia `inset: 0` em top/right/bottom/left; com es2015 o bundle
     * passou a entregar `inset:` puro, que WebView < Chrome 87 descarta como
     * propriedade desconhecida.
     *
     * O estrago no aparelho antigo (foto do dono, 04/08): todo overlay
     * `fixed inset-0` (paywall, spotlight, dialogs) deixava de cobrir a
     * tela, camadas de fundo `absolute inset-0` colapsavam (superfícies
     * cruas/cinzas) e a barra de progresso do funil v2 não pintava. Ou
     * seja: a mudança feita PARA os WebViews antigos quebrava o CSS
     * exatamente neles.
     *
     * chrome61: expande o inset E converte cores hex-alpha (#RRGGBBAA, que
     * é Chrome 62+) pra rgba() — mesmo piso do polyfill de globalThis.
     * Verificado por diff byte a byte: fora inset e hex→rgba, o CSS é
     * idêntico ao de antes do es2015.
     */
    cssTarget: "chrome61",
    /*
     * FUNIL DA MISSÃO (protótipo 18/10): uma 2ª página, missao.html — a 1ª tela em HTML puro (sem esperar o
     * bundle); o app carrega por trás e monta no mesmo documento (src/missao/leve.ts). Na Vercel: /missao →
     * /missao.html (vercel.json). O index.html continua igual.
     */
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, "index.html"),
        praSempre67: path.resolve(__dirname, "pra-sempre-67.html"),
        praSempre: path.resolve(__dirname, "pra-sempre.html"),
        completo: path.resolve(__dirname, "completo.html"),
        tudo: path.resolve(__dirname, "tudo.html"),
        // 26/11: /planner — a /tudo sem o módulo de gastos na vitrine (pedido do dono pro TikTok)
        planner: path.resolve(__dirname, "planner.html"),
        // 23/11: /dia — a "versão CORE do Porquim" (chave PAGINA_DIA "off" no próprio HTML)
        dia: path.resolve(__dirname, "dia.html"),
        // 23/11: /2027 — a página do carrossel 2027 (chave PAGINA_2027 "off" no próprio HTML) — HTML + src/p2027/
        p2027: path.resolve(__dirname, "2027.html"),
        conhecer: path.resolve(__dirname, "conhecer.html"),
        conhecerDemo: path.resolve(__dirname, "conhecer-demo.html"),
        missao: path.resolve(__dirname, "missao.html"),
        // 28/10: a LANDING NOVA (/organizar, chave LANDING_NOVA "off" no próprio HTML) — HTML + CSS + src/landing/landing.ts
        landing: path.resolve(__dirname, "landing.html"),
        // 22/12: /meu2027 — a brincadeira pública da retrospectiva de crochê (HTML + src/meu2027/ + o motor em canvas)
        meu2027: path.resolve(__dirname, "meu-2027.html"),
        download: path.resolve(__dirname, "download.html"),
        instalar: path.resolve(__dirname, "instalar.html"),
        instalarDemo: path.resolve(__dirname, "instalar-demo.html"),
        // 04/11: /vida/obrigado — a "página de obrigado" do checkout Hotmart da /vida (HTML estático, sem bundle)
        vidaObrigado: path.resolve(__dirname, "vida-obrigado.html"),
        // 29/10: /vendas — painel e aviso de venda do dono (PWA isolada: manifest e service worker só do /vendas)
        vendas: path.resolve(__dirname, "vendas.html"),
      },
    },
  },
  // medicaoTextos (1.0.16): o dicionário de textos do código que a medição total usa como peneira de
  // privacidade — ver vite-plugin-medicao-textos.ts. Sai num pedaço próprio, carregado só nas telas do app.
  // preloadDaHome (07/11, desempenho): com sessão no aparelho, o HTML pede os pedaços da Home junto com a entrada — ver vite-plugin-preload-home.ts
  plugins: [react(), medicaoTextos(path.resolve(__dirname)), preloadDaHome(path.resolve(__dirname)), mode === "development" && componentTagger(), rotaDaMissao(), precoDa2027(), buscaPlanner()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      // APK de TESTE (RC_MOCK=1, setado só pelo `npm run loja -- --teste`):
      // troca o plugin do RevenueCat por uma loja simulada controlável, pra
      // validar cancelamento/downsell/compra/cadastro-pós-compra no emulador.
      // O build de PRODUÇÃO aborta se RC_MOCK existir (preparar-loja.mjs).
      ...(process.env.RC_MOCK === "1"
        ? { "@revenuecat/purchases-capacitor": path.resolve(__dirname, "./src/dev/rc-plugin-mock.ts") }
        : {}),
    },
  },
}));
