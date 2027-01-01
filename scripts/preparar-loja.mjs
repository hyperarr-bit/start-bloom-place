/**
 * Prepara o binário da loja: `npm run loja`
 *
 * Existe porque duas coisas já quase foram pro ar erradas (25/07):
 *
 * 1. A chave do RevenueCat. O APK de teste usa a chave do Test Store
 *    ("test_…"). Publicado com ela, o Purchases.configure sobe contra a loja
 *    de mentira, getOfferings() volta vazio e o botão de assinar fica
 *    DESABILITADO pra todo mundo — app na loja sem forma de pagamento. Esse
 *    tipo de erro não pode depender de alguém lembrar; aqui ele barra o build.
 *
 * 2. 39 MB de vídeo de marketing dentro do .aab. v3-hero.mp4, /videos/* e
 *    hero-phones são da landing page — nenhuma tela alcançável dentro do app
 *    usa isso. Ficavam no binário só porque o Capacitor copia a pasta public
 *    inteira. Sair deles derruba o app de ~46 MB pra ~7 MB.
 *
 * O que faz, na ordem: confere a chave → build → cap sync → tira o peso morto
 * → mostra o tamanho final. Depois é só rodar o gradle (bundleRelease).
 *
 * Pra gerar um APK de TESTE com a chave do Test Store: `npm run loja -- --teste`.
 */
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync, rmSync, statSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { jsComEnvVazado } from "./env-vazado.mjs";

const teste = process.argv.includes("--teste");

/*
 * DUAS LOJAS (30/08). `npm run loja` continua sendo o Android, byte por byte
 * igual ao que já vende — a entrada do iPhone não podia mexer no caminho do
 * dinheiro que está no ar. `npm run loja -- --ios` faz o mesmo ritual pro
 * binário da Apple, com as três diferenças que importam:
 *   - a pasta que o cap sync alimenta é outra (ios/App/App/public);
 *   - a chave do RevenueCat é appl_, não goog_ (chave trocada = getOfferings
 *     vazio = app na loja sem forma de pagamento, o mesmo desastre do topo);
 *   - o client token da Meta é INJETADO no Info.plist (o repo é público, então
 *     ele nasce vazio lá) em vez de virar resValue do Gradle.
 * A poda de peso morto e o strip dos pixels JS valem IGUAL nos dois: o
 * Capacitor copia a mesma pasta public pros dois lados.
 */
const alvoIOS = process.argv.includes("--ios");
const LOJA = alvoIOS
  ? { nome: "iOS", assets: "ios/App/App/public", plataforma: "ios", envKey: "VITE_REVENUECAT_IOS_KEY", prefixo: "appl_" }
  : { nome: "Android", assets: "android/app/src/main/assets/public", plataforma: "android", envKey: "VITE_REVENUECAT_ANDROID_KEY", prefixo: "goog_" };
const ASSETS = LOJA.assets;

// Peso morto: só a web alcança essas telas (a landing page e o funil /plano,
// que dentro do app redirecionam pro /inicio pela trava de rota do App.tsx).
const MORTO = ["v3-hero.mp4", "v3-hero-poster.jpg", "videos", "hero-phones.png", "hero-phones.webp", "images",
  // 02/11 (revisor da 1.0.23): a página de venda (/organizar, com pixel e Pix) e o painel de vendas do dono entraram
  // no build como entradas próprias (vite.config) e iam de carona pro binário — nenhuma rota do app chega neles.
  "landing.html", "vendas.html", "landing", "vendas",
  // 03/11: o guia em PDF de quem comprou no site (link do e-mail da compra e da /como-entrar) — só no site
  "guia",
  // 11/11 (revisão da 1.0.25): a /vitalicio (conhecer.html, com o checkout Pix/cartão do vitalício), a /instalar e as
  // duas demos entraram no build como entradas próprias (vite.config) em 09–10/11 — nenhuma rota do app chega nelas
  "conhecer.html", "conhecer-demo.html", "instalar.html", "instalar-demo.html", "download.html",
  // 16/12: as imagens da /download (o link da bio do Instagram) — só no site
  "bio",
  // 04/11: a página de obrigado da Hotmart (/vida/obrigado) — só no site
  "vida-obrigado.html",
  // 16/11 (1.0.28/140): as páginas do vitalício na web com checkout Stripe (/completo, /pra-sempre, /pra-sempre-67)
  // entraram no main em 14–15/11 como entradas próprias (vite.config) e iam de carona pro binário (+20 MB, checkout
  // de fora dentro do app) — nenhuma rota do app chega nelas
  "completo.html", "completo", "pra-sempre.html", "pra-sempre-67.html", "pra-sempre",
  // 23/11: a /tudo (a página de venda que é o checkout) — só no site
  "tudo.html", "tudo",
  // 23/11: a /dia (página de venda com o checkout Stripe) — só no site
  "dia.html", "dia",
  // 22/12: a /meu-2027 (a prateleira de crochê que qualquer um monta sem conta) — só no site. A pasta public/retro FICA:
  // são os objetos da retrospectiva de dentro do app
  "meu-2027.html", "meu2027",
  // 01/01/2027: a cópia da página de venda pra quem busca planner (vite-plugin-busca-planner.ts) — só no site
  "organizar-planner.html"];
// as páginas do site que NUNCA podem ir no binário (a trava do fim confere)
const SO_SITE = ["landing.html", "vendas.html", "vida-obrigado.html", "conhecer.html", "conhecer-demo.html", "instalar.html", "instalar-demo.html", "download.html",
  "completo.html", "pra-sempre.html", "pra-sempre-67.html", "tudo.html", "dia.html", "meu-2027.html", "organizar-planner.html"];

// Rastreadores de anúncio que moram no index.html da WEB e vinham de carona
// pro binário (o Capacitor copia a pasta public inteira).
//
// HISTÓRIA DA POLÍTICA: até 11/08 a regra era "nenhum rastreador no binário"
// pra manter o Data Safety da Play limpo. Em 12/08 o dono reverteu — o SDK
// NATIVO da Meta entrou no APK (MainActivity.java), porque sem ele campanha
// de App Promotion não mede instalação/compra e otimiza no escuro. O strip
// abaixo CONTINUA valendo mesmo assim: estes são os pixels JS da WEB, que
// dentro do app duplicariam evento com o SDK nativo (Purchase contado 2x
// estraga o CPA) e disparariam PageView de funil que não existe no app.
const ASSINATURAS = [
  { nome: "UTMify", re: /cdn\.utmify\.com\.br/i },
  { nome: "TikTok Pixel", re: /TiktokAnalyticsObject|analytics\.tiktok\.com/i },
  { nome: "Meta Pixel", re: /fbq\(|connect\.facebook\.net/i },
  { nome: "Google Ads", re: /googletagmanager\.com|gtag\(/i },
];

const sh = (cmd) => execSync(cmd, { stdio: "inherit" });

// TRAVA (14/10, bug do tutorial que voltava a cada abertura na 1.0.14): nenhum binário de loja sai sem os testes
// de "usar → fechar → reabrir" e a guarda das chaves do aparelho. Falhou = não builda. (pular só com --sem-trava)
if (!process.argv.includes("--sem-trava")) {
  console.log("\n▶ trava de reabrir o app (chaves do aparelho, tour, cartões, festa)…");
  try {
    // 14/10 (revisor, build 39): a trava rodava só 4 arquivos e um teste quebrado escapou → roda a SUÍTE INTEIRA
    // (só as 4 instáveis conhecidas de fora). Os testes de reabrir continuam dentro dela.
    execSync("npx vitest run --exclude '**/aviso-cobranca*' --exclude '**/cancelar-assinatura-da-loja*' --exclude '**/resize-observer-fallback*' --exclude '**/demo-guiada-missao*' --exclude '**/node_modules/**' --exclude '**/.claude/**'", {
      stdio: "inherit",
      // os testes rodam SEM as variáveis do build de loja (VITE_V14_LOJA=1 etc. ligariam tudo e quebrariam testes
      // que esperam as chaves no padrão) — é o mesmo ambiente do pre-push
      env: Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(VITE_|RC_MOCK$)/.test(k))),
    });
  } catch {
    console.error("\n✗ TRAVA: algum teste de reabrir o app falhou — o binário NÃO foi gerado. Conserta antes de subir pra loja.");
    process.exit(1);
  }
}
const tamanho = (p) => {
  if (!existsSync(p)) return 0;
  const s = statSync(p);
  if (!s.isDirectory()) return s.size;
  return readdirSync(p).reduce((t, f) => t + tamanho(join(p, f)), 0);
};
const mb = (b) => (b / 1024 / 1024).toFixed(1) + " MB";

// 1. a chave
const env = existsSync(".env.local") ? readFileSync(".env.local", "utf8") : "";
const chave = env.match(new RegExp(`^\\s*${LOJA.envKey}\\s*=\\s*"?([^"\\n]+)"?`, "m"))?.[1] ?? "";
if (!chave) {
  console.error(`\n✗ ${LOJA.envKey} não está no .env.local — o app ${LOJA.nome} subiria sem forma de pagamento.\n`);
  process.exit(1);
}
if (!teste && !chave.startsWith(LOJA.prefixo)) {
  console.error(`\n✗ A chave do RevenueCat é "${chave.slice(0, 12)}…", não uma chave de produção do ${LOJA.nome} (${LOJA.prefixo}).`);
  console.error("  Publicado assim, o botão de assinar nasce desabilitado pra todo mundo.");
  console.error("  Troque no .env.local, ou rode `npm run loja -- --teste` se o build é só pra testar.\n");
  process.exit(1);
}
console.log(`✓ loja: ${LOJA.nome}`);
/* 1.0.14 — BUILD DE QA (lib/v14-qa): `VITE_V14_QA=1 npm run loja:ios` liga TODAS as chaves da
 * versão só nessa build (tour, cartões, ofertas de saída, onboarding 1 tela, dia 1 cheio, cartão
 * recusado, avaliações, módulo oculta pendências, paywall enxuto, recuperação do paywall). Sem a
 * env, a build é a de LOJA, com as chaves no padrão. O aviso é pra essa build nunca subir por engano. */
if (process.env.VITE_V14_LOJA === "1") {
  console.log("\n✓ VITE_V14_LOJA=1 — 1.0.14 de LOJA: novidades da 1.0.14 ligadas no app (menos o mensal 19,90).\n");
}
/* 1.0.21 (dono 27/10): o MODO 1.0.12 (lib/modo-1012) — funil antigo com a demo, paywall longo, 2ª chance, boas-vindas
 * "Pronto, Nome.", missão 1 por dia nas telas da 1.0.12, sem tutorial/dicas, cobrança da 1.0.14 ligada. */
if (process.env.VITE_MODO_1012 === "1") {
  console.log("\n✓ VITE_MODO_1012=1 — 1.0.21 MODO 1.0.12: a experiência da 1.0.12 + Home nova + consertos de hoje.\n");
  if (process.env.VITE_V14_LOJA === "1") {
    console.error("✗ VITE_MODO_1012=1 junto com VITE_V14_LOJA=1: o modo 1.0.12 já liga só a cobrança da 1.0.14. Tire a VITE_V14_LOJA.");
    process.exit(1);
  }
}
if (process.env.VITE_V14_QA === "1") {
  console.log("\n⚠️  VITE_V14_QA=1 — BUILD DE QA: todas as chaves da 1.0.14 LIGADAS. NÃO é build de loja.\n");
} else {
  console.log("✓ chaves da 1.0.14 no padrão (build de loja)");
}
console.log(`✓ chave do RevenueCat: ${chave.slice(0, 12)}… ${teste ? "(build de TESTE)" : "(produção)"}`);

// SDK da Meta (12/08): a MainActivity só liga o SDK se o client token estiver
// preenchido no strings.xml. Ou seja, build de produção com token vazio não
// quebra nada visível — o app funciona e a campanha volta a ficar CEGA em
// silêncio. Esse tipo de silêncio é o que barra aqui.
if (!teste) {
  // Mora no key.properties (gitignored) e não no strings.xml/Info.plist: o
  // repo é público, e token vazado vira evento falso no nosso dataset.
  const props = existsSync("android/key.properties")
    ? readFileSync("android/key.properties", "utf8") : "";
  const clientToken = props.match(/^\s*metaClientToken\s*=\s*(.+)$/m)?.[1]?.trim() ?? "";
  if (!clientToken) {
    console.error("\n✗ metaClientToken não está em android/key.properties.");
    console.error("  Sem ele o SDK da Meta não liga e a atribuição de campanha morre em silêncio.");
    console.error("  Pegue em developers.facebook.com → Configurações → Avançado → Token de cliente.\n");
    process.exit(1);
  }
  console.log(`✓ client token da Meta: ${clientToken.slice(0, 6)}…`);

  /* iOS: o Gradle resolve isso com resValue; aqui é escrita direta no
   * Info.plist, IMEDIATAMENTE antes do archive. O arquivo versionado guarda
   * <string></string> vazio — se este passo não rodar, o AppDelegate
   * simplesmente não liga o SDK (falha fechada, não evento sem identidade). */
  if (alvoIOS) {
    const plist = "ios/App/App/Info.plist";
    const txt = readFileSync(plist, "utf8");
    const re = /(<key>FacebookClientToken<\/key>\s*<string>)([^<]*)(<\/string>)/;
    if (!re.test(txt)) {
      console.error(`\n✗ ${plist} não tem a chave FacebookClientToken — o bloco da Meta sumiu do plist.\n`);
      process.exit(1);
    }
    writeFileSync(plist, txt.replace(re, `$1${clientToken}$3`));
    console.log("✓ client token injetado no Info.plist");
  }
}

// Trava dupla do mock da loja (09/08): o build de teste liga RC_MOCK=1 (o
// vite troca o plugin do RevenueCat por uma loja simulada — ver
// src/dev/rc-plugin-mock.ts); o de produção ABORTA se a flag vazar do
// ambiente, porque um binário de loja com loja de mentira dentro é o app
// inteiro sem caixa.
if (!teste && process.env.RC_MOCK === "1") {
  console.error("\n✗ RC_MOCK=1 no ambiente de um build de PRODUÇÃO — o binário sairia com a loja simulada.");
  console.error("  Rode sem RC_MOCK, ou use `npm run loja -- --teste` se é build de teste.\n");
  process.exit(1);
}

// 10/10 (build 38): o falso do "abrir já logado" da Porta (lib/porta-handoff, VITE_PORTA_QA=1) entra SÓ
// no build de teste do Simulador — num binário de loja ele trocaria o resgate do código por um login fixo.
if (!teste && (process.env.VITE_PORTA_QA === "1" || process.env.VITE_PORTA_QA_EMAIL || process.env.VITE_PORTA_QA_SENHA)) {
  console.error("\n✗ VITE_PORTA_QA* no ambiente de um build de PRODUÇÃO — o resgate da Porta sairia falso.");
  console.error("  Rode sem essas variáveis, ou use `npm run loja -- --teste` se é build de teste.\n");
  process.exit(1);
}

// 2. build + sync
sh(teste ? "RC_MOCK=1 npm run build" : "npm run build");
sh(`npx cap sync ${LOJA.plataforma}`);

// 3. tira os rastreadores de anúncio do index.html do binário
const indexApp = join(ASSETS, "index.html");
if (!existsSync(indexApp)) {
  console.error(`\n✗ ${indexApp} não existe — o cap sync não rodou?\n`);
  process.exit(1);
}
let html = readFileSync(indexApp, "utf8");
for (const bloco of html.match(/<script[\s\S]*?<\/script>/gi) ?? []) {
  const achado = ASSINATURAS.find((a) => a.re.test(bloco));
  if (!achado) continue;
  html = html.replace(bloco, "");
  console.log(`  − rastreador: ${achado.nome}`);
}
// Os comentários que embrulhavam os blocos ficam órfãos e são inertes, mas um
// binário com "<!-- Meta Pixel Code -->" dentro engana quem for auditar.
html = html.replace(/[ \t]*<!--[^>]*(TikTok Pixel|Meta Pixel|Google tag)[^>]*-->\n?/gi, "");
// 20/09: a descrição do SITE diz "Pagamento único no Pix, sem mensalidade" —
// dentro do binário da loja isso cita Pix (3.1.1) e contradiz a assinatura do
// iPhone. O app das lojas leva uma descrição neutra, igual nas duas.
const DESCRICAO_APP = "O CORE junta as 16 áreas da sua vida — dinheiro, rotina, treino, saúde, casa, estudos — num aplicativo só.";
html = html.replace(/(<meta\s+(?:name|property)="(?:description|og:description|twitter:description)"\s+content=")[^"]*(")/gi, `$1${DESCRICAO_APP}$2`);
if (/Pagamento único no Pix|sem mensalidade/i.test(html)) {
  console.error("\n✗ a descrição com 'Pagamento único no Pix' sobrou no index.html do binário.\n");
  process.exit(1);
}
console.log("  ✓ descrição do app neutra (sem Pix / pagamento único)");
writeFileSync(indexApp, html);

// A prova. Se o build da Vite um dia mudar o formato do index.html e um
// rastreador escapar, o build TEM que parar — descobrir isso depois de
// publicar significa Data Safety declarado errado na loja.
const escaparam = ASSINATURAS.filter((a) => a.re.test(html)).map((a) => a.nome);
if (escaparam.length) {
  console.error(`\n✗ rastreador sobrou no binário: ${escaparam.join(", ")}`);
  console.error("  Ajuste ASSINATURAS em scripts/preparar-loja.mjs antes de publicar.\n");
  process.exit(1);
}

// 3b. (10/10) build de PRODUÇÃO não pode carregar o caminho do "assinante do mock" (lib/rc-mock):
// com __RC_MOCK__ false o esbuild elimina o código morto; se a marca sobrou, algo mudou — para.
if (!teste) {
  const dirJs = join(ASSETS, "assets");
  const comMarca = existsSync(dirJs)
    ? readdirSync(dirJs).filter((f) => f.endsWith(".js") && readFileSync(join(dirJs, f), "utf8").includes("__rc_mock_assinante"))
    : [];
  if (comMarca.length) {
    console.error(`\n✗ o JS do binário de produção carrega a marca do assinante do MOCK (${comMarca.join(", ")}).`);
    console.error("  Veja src/lib/rc-mock.ts: __RC_MOCK__ tem que ser false e o caminho tem que morrer no build.\n");
    process.exit(1);
  }
  console.log("  ✓ sem o assinante do mock no JS");
  // 10/10: idem pro falso do resgate da Porta (some junto com __RC_MOCK__ false)
  const comPortaQa = existsSync(dirJs)
    ? readdirSync(dirJs).filter((f) => f.endsWith(".js") && readFileSync(join(dirJs, f), "utf8").includes("__porta_qa_mock"))
    : [];
  if (comPortaQa.length) {
    console.error(`\n✗ o JS do binário de produção carrega o resgate FALSO da Porta (${comPortaQa.join(", ")}).`);
    console.error("  Veja src/lib/porta-handoff.ts: o ramo de QA tem que morrer com __RC_MOCK__ false.\n");
    process.exit(1);
  }
  console.log("  ✓ sem o resgate falso da Porta no JS");
  // segurança 21/10: o objeto `import.meta.env` INTEIRO colado no JS (acontece quando o código usa o env como valor,
  // ex. `import.meta.env as Record<…>`) leva TODAS as VITE_* do ambiente/.env pro binário — inclusive a senha da conta
  // de QA da Porta. A trava de cima só olha process.env; esta olha o JS que vai pra loja.
  const vazouEnv = existsSync(dirJs)
    ? readdirSync(dirJs).filter((f) => f.endsWith(".js") && jsComEnvVazado(readFileSync(join(dirJs, f), "utf8")))
    : [];
  if (vazouEnv.length) {
    console.error(`\n✗ o JS do binário carrega o env inteiro do Vite ou variável de QA (${vazouEnv.join(", ")}).`);
    console.error("  Leia cada variável pelo nome (import.meta.env.VITE_X), nunca o objeto import.meta.env.\n");
    process.exit(1);
  }
  console.log("  ✓ sem env do Vite / variável de QA no JS");
}

// 4. tira o peso morto
const antes = tamanho(ASSETS);
for (const alvo of MORTO) {
  const p = join(ASSETS, alvo);
  if (!existsSync(p)) continue;
  console.log(`  − ${alvo} (${mb(tamanho(p))})`);
  rmSync(p, { recursive: true, force: true });
}
// os chunks de ENTRADA da página de venda, do painel, da /vitalicio e da /instalar (só eles: os compartilhados também
// servem o app). Journey e Checkout são os pedaços da /vitalicio (src/conhecer) — só conhecer.html chega neles.
// 23/11: + tudo e dia (os pedaços de entrada da /tudo e da /dia levam a chave pública da Stripe e os ids de pixel; "dia-" não
// casa com dialog-/diario-, e o pedaço adiado da /dia chama dia-carga-* de propósito).
const tirados = [];
for (const f of readdirSync(join(ASSETS, "assets"))) {
  if (!/^(landing|vendas|conhecer|conhecerDemo|instalar|instalarDemo|download|Journey|Checkout|completo|praSempre|praSempre67|tudo|dia)-[\w-]+\.(js|css)$/.test(f)) continue;
  console.log(`  − assets/${f}`);
  rmSync(join(ASSETS, "assets", f), { force: true });
  tirados.push(f);
}
if (SO_SITE.some((f) => existsSync(join(ASSETS, f)))) {
  console.error("\n✗ TRAVA: página do site (venda/painel/vitalicio/instalar) continua no bundle do app");
  process.exit(1);
}
// 11/11: nenhum pedaço tirado pode ser alcançado pelo app — segue os nomes de arquivo a partir dos HTML que FICAM
// (index.html, missao.html), de pedaço em pedaço. Se um dia um arquivo do app ganhar um desses nomes, o app quebraria
// sem esta trava. (Pedaços que só a landing usava, como stripe-checkout-*, ainda citam landing-*, mas o app não chega neles.)
{
  const naPasta = [...readdirSync(join(ASSETS, "assets")), ...tirados]; // os tirados entram: é eles que a trava procura
  const citados = (txt) => naPasta.filter((f) => txt.includes(f));
  const fila = readdirSync(ASSETS).filter((f) => f.endsWith(".html")).flatMap((f) => citados(readFileSync(join(ASSETS, f), "utf8")));
  const visto = new Set();
  while (fila.length) {
    const f = fila.pop();
    if (visto.has(f)) continue;
    visto.add(f);
    if (f.endsWith(".js") && !tirados.includes(f)) fila.push(...citados(readFileSync(join(ASSETS, "assets", f), "utf8")));
  }
  const pedido = tirados.find((t) => visto.has(t));
  if (pedido) {
    console.error(`\n✗ TRAVA: assets/${pedido} foi tirado, mas o app (index.html/missao.html) chega nele`);
    process.exit(1);
  }
  console.log(`  ✓ ${tirados.length} pedaços do site tirados; o app alcança ${visto.size} pedaços, nenhum deles tirado`);
}
console.log(`\n✓ assets do app: ${mb(antes)} → ${mb(tamanho(ASSETS))}`);
if (alvoIOS) {
  // No iOS o binário não sai da linha de comando sem certificado e perfil
  // resolvidos — quem assina é o Xcode. Então o script para aqui, no mesmo
  // ponto em que o Android para antes do gradle.
  console.log("\nAgora: npx cap open ios → Product ▸ Archive (device/Any iOS Device)");
  console.log("Simulador: npx cap run ios");
} else {
  console.log(teste
    ? "\nAgora: ./android/gradlew -p android assembleDebug"
    : "\nAgora: ./android/gradlew -p android bundleRelease");
}
