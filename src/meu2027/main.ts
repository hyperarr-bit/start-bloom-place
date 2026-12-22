import { capturarAtribuicao } from '@/landing/atribuicao';
import { idDoAparelho } from '@/landing/marcador';
import { storeForDevice } from '@/instalar/platform';
import * as motorJs from '@/components/compartilhar/prateleira/motor/index.js';

/**
 * 22/12: /meu2027, a brincadeira pública da retrospectiva de crochê. A pessoa sorteia (ou escolhe) 3 coisas, elas caem
 * na prateleira, a frase se escreve e vira uma imagem pra salvar e mandar. Sem conta e sem checkout.
 * O desenho é o MESMO motor da tela "meu2027" da retrospectiva (canvas), com o endereço da página embaixo da tábua.
 */
type Estado = { escolhas: string[]; escolhidoEm?: Record<string, number>; convite?: string };
type Quadro = { tela: string; ms: number; largura: number; altura: number; topoSeguro: number; baseSegura: number; formato: string; estado: Estado; endereco?: string; toque?: { x: number; y: number; ms: number } };
type Desejo = { id: string; rotulo: string; imagem: string; imagens: string[]; rota: string | null };
const motor = motorJs as unknown as {
  MAX_DESEJOS: number; imagensDoConvite(): string[]; desejos(): Desejo[]; sortear(o: { fora: string[] }): string[]; configurar(o: { base: string }): void; preparar(telas: string[], d: unknown): Promise<void>; carregar(nome: string): Promise<unknown>;
  textos(d: unknown, tela: string, e: Estado): { frase: string }; desenhar(ctx: CanvasRenderingContext2D, d: unknown, q: Quadro): { emRepouso: boolean };
};
const DADOS = { nome: null, ano: null, mes: { ano: 2026, mesIdx: 11, mes: 'dezembro', diasNoMes: 31, poucoUso: true, dias: [], diasComRegistro: 0, registros: 0, porSemana: [] } };
const ENDERECO = 'descubra o seu: coreaplicativo.com.br/meu2027';
const PAGINA = 'https://www.coreaplicativo.com.br/meu2027';
const SORTEIO = 3; // três coisas: cabe numa olhada e a frase fica grande (quem escolhe quais é o motor: a que faz rir vem por último)

/* ------------------------------------------------------------------ medição: a mesma tabela e o mesmo jeito da /download */
const busca = new URLSearchParams(location.search);
const QA = busca.get('qa') === '1' || !/(^|\.)coreaplicativo\.com\.br$/.test(location.hostname);
const ua = navigator.userAgent || '';
const aparelho = storeForDevice(ua, navigator.maxTouchPoints);
const DENTRO = /Instagram|FBAN|FBAV|FB_IAB|FBIOS|musical_ly|TikTok|Bytedance|Pinterest|Snapchat|Twitter/i.test(ua); // navegador de dentro de outro app
const calmo = matchMedia('(prefers-reduced-motion: reduce)').matches;
const novoId = () => { try { return crypto.randomUUID(); } catch { return `m${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`; } };
const sessao = (k: string) => {
  if (QA) return novoId();
  try { const v = sessionStorage.getItem(k) || novoId(); sessionStorage.setItem(k, v); return v; } catch { return novoId(); }
};
const guarda = (() => { try { return QA ? null : localStorage; } catch { return null; } })();
const coreSession = sessao('core_session_id');
const comum = {
  ...capturarAtribuicao(location.search, guarda, Date.now(), QA),
  path: '/meu2027', pagina: 'meu2027', funil: 'meu2027', objetivo: 'compartilhar',
  landing_session_id: sessao('landing-sessao-v1'), landing_device_id: QA ? novoId() : idDoAparelho(),
  landing_medicao_v: 2, medicao_forcada: QA, plataforma: aparelho || 'web', in_app: DENTRO, veio_de_amiga: busca.has('de'),
};
const URL_EVENTO = 'https://itoylenzvahbscgjgtqf.supabase.co/rest/v1/analytics_events';
// chave pública (anon), a mesma de /download, /instalar e /baixar
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Iml0b3lsZW56dmFoYnNjZ2pndHFmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQzMTc4NzUsImV4cCI6MjA4OTg5Mzg3NX0.G3bJEdD5B5lmc1cic6UYGeu2xv4XrbmZ9MA_afoYnLg';
type Fila = ((...a: unknown[]) => void) & { callMethod?: (...a: unknown[]) => void; queue?: unknown[][]; push?: Fila; loaded?: boolean; version?: string };
const w = window as Window & { fbq?: Fila; _fbq?: Fila; __eventosMeu2027?: Array<Record<string, unknown>> };
function evento(nome: string, dados: Record<string, string | number | boolean> = {}) {
  const corpo = { ...dados, ...comum, t_ms: Math.round(performance.now()) };
  (w.__eventosMeu2027 ??= []).push({ nome, ...corpo });
  if (QA) return;
  try {
    void fetch(URL_EVENTO, {
      method: 'POST', keepalive: true,
      headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${ANON}`, Prefer: 'return=minimal' },
      body: JSON.stringify({ user_id: null, session_id: coreSession, event_name: nome, event_data: corpo }),
    }).catch(() => {});
  } catch { /* medir nunca atrapalha o toque */ }
}

/* ------------------------------------------------------------------ a prateleira */
const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const palco = el('palco'), tela = el<HTMLCanvasElement>('tela'), montar = el('montar'), pronta = el('pronta'), grade = el('grade'), ou = el('ou');
const ctx = tela.getContext('2d')!;
const desejos = motor.desejos(), indice = (id: string) => desejos.findIndex((d) => d.id === id);
// as figuras grandes chegam depois da 1ª tela; quem for tocada (ou sorteada) antes disso passa na frente
const chegou = new Set<string>();
const trazer = (id: string) => Promise.all(desejos[indice(id)].imagens.map((n) => motor.carregar(n))).then(() => { chegou.add(id); });
let W = 0, H = 0, pe = 0, peDe = 0, peAte = 0, peT = -1e4;
let escolhas: string[] = [], quando: Record<string, number> = {};
let modo: 'montar' | 'pronta' | 'olhando' = 'montar', jeito: 'sorteio' | 'escolha' = 'sorteio', vez = 0;
let dedo: Quadro['toque'];
let vivo = false, ate = 0, girando = false, arquivo: File | null = null, versao = 0;
const zero = performance.now(), agora = () => performance.now() - zero;

function medir() {
  const r = palco.getBoundingClientRect(), d = Math.min(window.devicePixelRatio || 1, 2.5);
  W = r.width; H = r.height;
  tela.width = Math.round(W * d); tela.height = Math.round(H * d);
  ctx.setTransform(tela.width / W, 0, 0, tela.height / H, 0, 0);
}
const alturaDoPe = () => (modo === 'montar' ? montar : pronta).offsetHeight;
function mudarPe(jaPronto = false) { peDe = jaPronto ? alturaDoPe() : pe; peAte = alturaDoPe(); peT = jaPronto ? -1e4 : agora(); acordar(500); }
function pintar(ms: number, xs = escolhas, em = quando) {
  const p = Math.min(1, Math.max(0, (ms - peT) / 340)), s = p * p * (3 - 2 * p);
  pe = peDe + (peAte - peDe) * s;
  motor.desenhar(ctx, DADOS, { tela: 'meu2027', ms, largura: W, altura: H, topoSeguro: Math.max(26, Math.min(64, H * 0.055)), baseSegura: pe + 6, formato: 'story', toque: dedo, estado: { escolhas: xs, escolhidoEm: em, convite: 'toque e descubra' } });
}
function quadro() {
  const ms = agora();
  if (!girando) pintar(ms);
  if (ms < ate || girando) requestAnimationFrame(quadro); else vivo = false;
}
function acordar(porMais = 1900) { ate = Math.max(ate, agora() + porMais); if (!vivo) { vivo = true; requestAnimationFrame(quadro); } }
const treme = (ms = 9) => { try { if (!calmo) navigator.vibrate?.(ms); } catch { /* sem vibração */ } };
const frase = () => motor.textos(DADOS, 'meu2027', { escolhas }).frase;
function contar() { el('fala').textContent = frase(); tela.setAttribute('aria-label', frase()); }

/* ---- escolher uma a uma */
desejos.forEach((d, i) => {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'fig'; b.dataset.id = d.id; b.setAttribute('aria-pressed', 'false');
  b.style.setProperty('--i', String(i)); b.style.setProperty('--n', String(desejos.length));
  b.innerHTML = '<i></i><span></span>'; b.lastElementChild!.textContent = d.rotulo;
  grade.append(b);
});
const TEXTO_OU = ou.textContent!;
let completa = 0;
function marcar() {
  grade.querySelectorAll<HTMLElement>('.fig').forEach((b) => b.setAttribute('aria-pressed', String(escolhas.includes(b.dataset.id!))));
  const tem = escolhas.length > 0, antes = montar.hasAttribute('data-tem');
  montar.toggleAttribute('data-tem', tem);
  ou.textContent = tem ? (escolhas.length < motor.MAX_DESEJOS ? `Mais ${['', 'uma', 'duas', 'três', 'quatro'][motor.MAX_DESEJOS - escolhas.length]} e fica pronto` : 'Ficou pronto') : TEXTO_OU;
  if (tem !== antes && modo === 'montar') mudarPe();
}
grade.addEventListener('click', (e) => {
  const b = (e.target as Element).closest<HTMLElement>('.fig');
  if (!b || girando) return;
  const id = b.dataset.id!;
  if (escolhas.includes(id)) { escolhas = escolhas.filter((x) => x !== id); delete quando[id]; }
  else if (escolhas.length >= motor.MAX_DESEJOS) { ou.classList.remove('treme'); void ou.offsetWidth; ou.classList.add('treme'); treme(18); return; }
  else {
    escolhas = [...escolhas, id]; quando = { ...quando, [id]: Infinity }; // cai quando a figura estiver aqui (quase sempre, já está)
    const cai = () => { if (!escolhas.includes(id)) return; quando = { ...quando, [id]: agora() }; acordar(); setTimeout(treme, 400); };
    if (chegou.has(id)) cai(); else void trazer(id).then(cai);
  }
  jeito = 'escolha'; arquivo = null; versao++;
  marcar(); contar(); acordar();
  // a última caiu: a folha de salvar vem sozinha (quem mudar de ideia nesse meio-tempo fica onde está)
  clearTimeout(completa);
  if (escolhas.length === motor.MAX_DESEJOS) completa = window.setTimeout(() => { if (modo === 'montar' && escolhas.length === motor.MAX_DESEJOS) ficouPronto(); }, 1700);
});

/* ---- sortear: a prateleira gira como caça-níquel e as três caem */
let ultimas: string[] = [];
const combinados = QA ? (busca.get('saem') || '').split(',').filter(Boolean) : []; // só em teste: pra gravar a demonstração
async function sortear(de: string) {
  if (girando) return;
  const saiu = combinados.shift()?.split('.') ?? motor.sortear({ fora: ultimas });
  ultimas = saiu; jeito = 'sorteio'; vez++; arquivo = null; versao++;
  evento('meu2027_sorteou', { vez, onde: de, saiu: saiu.join('.') });
  girando = true; escolhas = saiu; quando = {}; acordar(300);
  modo = 'pronta'; trocarFolha();
  let prontas = false; const vindo = Promise.all(saiu.map(trazer)).then(() => { prontas = true; });
  if (!calmo) {
    let ultima = '';
    for (let i = 0; i < 11 || (!prontas && i < 60); i++) { // cada parada um pouco mais demorada que a outra; internet lenta gira um pouco mais
      const daqui = [...chegou].sort(() => Math.random() - 0.5).slice(0, SORTEIO);
      if (daqui.length === SORTEIO && daqui.join() !== ultima) { ultima = daqui.join(); pintar(agora(), daqui, {}); treme(4); }
      await new Promise((ok) => setTimeout(ok, 62 + Math.min(110, i * i * 1.1)));
    }
  }
  await vindo;
  const t = agora();
  saiu.forEach((id, i) => { quando[id] = calmo ? -1e6 : t + i * 420; if (!calmo) setTimeout(treme, i * 420 + 400); });
  girando = false; acordar(SORTEIO * 420 + 1500); contar(); marcar();
  setTimeout(() => void preparar(), calmo ? 60 : SORTEIO * 420 + 500);
}

/* ---- o dedo na prateleira: vazia, sorteia; cheia, cutuca (é de lã: amassa e volta) */
tela.addEventListener('click', (e) => {
  if (girando) return;
  if (!escolhas.length) { void sortear('prateleira'); return; }
  const r = tela.getBoundingClientRect();
  dedo = { x: e.clientX - r.left, y: e.clientY - r.top, ms: agora() }; treme(12); acordar(1300);
});

/* ---- as duas folhas de baixo */
function trocarFolha() {
  montar.toggleAttribute('data-fora', modo !== 'montar'); pronta.toggleAttribute('data-fora', modo === 'montar');
  el('recado').hidden = el('so-olhando').hidden = modo !== 'olhando';
  el('acoes').hidden = el('links').hidden = modo === 'olhando';
  mudarPe(); lugares();
}
function ficouPronto() {
  if (!escolhas.length) return;
  modo = 'pronta'; trocarFolha(); evento('meu2027_pronto', { jeito, quantas: escolhas.length, escolhas: escolhas.join('.') }); void preparar();
}

/* ------------------------------------------------------------------ a imagem: 1080 × 1920, feita antes do toque (o iPhone só abre a folha se o arquivo já existir) */
async function preparar(): Promise<File | null> {
  if (arquivo) return arquivo;
  const v = versao, c = document.createElement('canvas');
  c.width = 1080; c.height = 1920;
  const x = c.getContext('2d')!; x.setTransform(3, 0, 0, 3, 0, 0);
  motor.desenhar(x, DADOS, { tela: 'meu2027', ms: 1e6, largura: 360, altura: 640, topoSeguro: 84, baseSegura: 90, formato: 'story', estado: { escolhas }, endereco: ENDERECO });
  const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.93));
  if (!b || v !== versao) return null;
  return (arquivo = new File([b], 'meu-2027.jpg', { type: 'image/jpeg' }));
}
const daPraMandar = (f: File) => { try { return !!navigator.canShare?.({ files: [f] }); } catch { return false; } };
const cancelou = (e: unknown) => (e as Error)?.name === 'AbortError';
let urlAberta = '';
function segurar(f: File) {
  const d = document.createElement('div'), img = new Image(), p = document.createElement('p'), x = document.createElement('button');
  d.id = 'segurar'; if (urlAberta) URL.revokeObjectURL(urlAberta);
  img.src = urlAberta = URL.createObjectURL(f); img.alt = frase();
  p.textContent = 'Segure a imagem pra salvar, ou tire um print.'; x.type = 'button'; x.textContent = '×'; x.setAttribute('aria-label', 'Fechar');
  x.onclick = () => d.remove(); d.append(img, p, x); document.body.append(d);
  setTimeout(() => p.classList.add('some'), 4200);
}
async function salvar() {
  const f = arquivo || (await preparar()); if (!f) return;
  let como = 'segurar';
  if ((aparelho === 'ios' || DENTRO) && daPraMandar(f)) {
    try { await navigator.share({ files: [f] }); como = 'folha'; } catch (e) { if (cancelou(e)) como = 'desistiu'; else segurar(f); }
  } else if (DENTRO || aparelho === 'ios') segurar(f);
  else { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4e3); como = 'baixou'; el('salvar').textContent = 'Salvo'; setTimeout(() => (el('salvar').textContent = 'Salvar'), 2200); }
  evento('meu2027_salvou', { como, jeito, vez, escolhas: escolhas.join('.') });
}
async function mandar() {
  const f = arquivo, url = `${PAGINA}?de=${escolhas.join('.')}`, texto = `${frase()} Descubra o seu:`;
  let como = 'whatsapp';
  try {
    if (f && daPraMandar(f)) { await navigator.share({ files: [f], text: `${texto} ${url}` }); como = 'imagem'; }
    else if (navigator.share) { await navigator.share({ text: texto, url }); como = 'link'; }
    else location.href = `https://wa.me/?text=${encodeURIComponent(`${texto} ${url}`)}`;
  } catch (e) { como = cancelou(e) ? 'desistiu' : 'falhou'; if (como === 'falhou') location.href = `https://wa.me/?text=${encodeURIComponent(`${texto} ${url}`)}`; }
  evento('meu2027_mandou', { como, jeito, vez, escolhas: escolhas.join('.') });
}

/* ------------------------------------------------------------------ cada desejo tem um lugar no app (só o que o módulo faz hoje) */
const LUGAR: Record<string, [string, string]> = {
  viagem: ['Viagens', 'O destino sai do sonho e vai pra lista dos próximos.'],
  dinheiro: ['Finanças', 'Quanto dá pra gastar hoje, sem fazer conta.'],
  boleto: ['Finanças', 'As contas do mês numa lista, pra marcar quando pagar.'],
  planta: ['Casa', 'Os afazeres de cada cômodo numa lista.'],
  academia: ['Treino', 'A semana montada e a carga da última vez na tela.'],
  amor: ['Relações', 'Os aniversários e as datas de quem você ama.'],
  livro: ['Biblioteca', 'A página em que você parou.'],
  caramelo: ['Pet', 'Os cuidados do dia já vêm prontos.'],
  gato: ['Pet', 'Os cuidados do dia já vêm prontos.'],
  role: ['Rotina', 'O compromisso marcado no seu mês.'],
  diploma: ['Estudos', 'O que você aprendeu em cada aula.'],
  casa: ['Casa', 'Os afazeres de cada cômodo e a lista do mercado.'],
  emprego: ['Carreira', 'As tarefas do trabalho de hoje.'],
  carro: ['Finanças', 'Cada gasto anotado em segundos.'],
  sono: ['Saúde', 'Sono, água e remédios no mesmo lugar.'],
  celular: ['Detox', 'Escolha o que quer reduzir e marque cada dia.'],
  tempo: ['Mente', 'O que está na cabeça vai pro papel na hora.'],
  cozinha: ['Dieta', 'O cardápio da semana inteira num lugar.'],
  praia: ['Viagens', 'O destino sai do sonho e vai pra lista dos próximos.'],
  passaporte: ['Viagens', 'O destino sai do sonho e vai pra lista dos próximos.'],
  alianca: ['Relações', 'Os aniversários e as datas de quem você ama.'],
  louca: ['Casa', 'Os afazeres de cada cômodo e a lista do mercado.'],
  agua: ['Saúde', 'Sono, água e remédios no mesmo lugar.'],
  cafe: ['Rotina', 'A sua manhã montada, passo a passo.'],
  unha: ['Beleza', 'Quando foi a última unha e o dia da próxima.'],
  fatura: ['Finanças', 'Cada compra do cartão na fatura do mês certo.'],
};
/** o que não é com a gente, dito com carinho: "Ex bloqueado fica por sua conta." */
const NOSSO = new Set(Object.keys(LUGAR));
function lugares() {
  const nossas = escolhas.filter((id) => NOSSO.has(id)), resto = escolhas.filter((id) => !NOSSO.has(id));
  const xs = nossas.length ? nossas : ['dinheiro', 'academia', 'casa', 'viagem'], vistos = new Set<string>();
  el('core-titulo').lastElementChild!.textContent = !nossas.length ? 'pro resto da vida.' : resto.length ? 'pra quase tudo isso.' : xs.length === 1 ? 'pra isso.' : 'pra tudo isso.';
  const nomes = resto.map((id) => motor.textos(DADOS, 'meu2027', { escolhas: [id] }).frase.replace(/^Meu 2027 vai ter /, '').replace(/\.$/, ''));
  el('sua-conta').hidden = !resto.length;
  el('sua-conta').textContent = resto.length ? `${nomes.join(' e ').replace(/^./, (x) => x.toUpperCase())} ${resto.length > 1 ? 'ficam' : 'fica'} por sua conta.` : '';
  el('lugares').replaceChildren(...xs.filter((id) => !vistos.has(LUGAR[id][0]) && vistos.add(LUGAR[id][0])).map((id) => {
    const li = document.createElement('li'), i = document.createElement('i'), d = document.createElement('div'), b = document.createElement('b'), s = document.createElement('span');
    i.style.setProperty('--i', String(indice(id))); i.style.setProperty('--n', String(desejos.length));
    b.textContent = LUGAR[id][0]; s.textContent = LUGAR[id][1]; d.append(b, s); li.append(i, d); return li;
  }));
}

/* ------------------------------------------------------------------ começo */
el('sortear').onclick = () => void sortear('topo');
el('dado').onclick = () => void sortear('dado');
el('de-novo').onclick = () => void sortear('de_novo');
el('agora-eu').onclick = () => void sortear('amiga');
el('acabei').onclick = ficouPronto;
el('trocar').onclick = () => { if (girando) return; modo = 'montar'; marcar(); trocarFolha(); };
el('salvar').onclick = () => void salvar();
el('mandar').onclick = () => void mandar();
el('ir').addEventListener('click', () => evento('landing_cta', { onde: 'meu2027_core', destino: 'organizar', escolhas: escolhas.join('.') }));
addEventListener('resize', () => { medir(); mudarPe(true); });

const pedido = (busca.get('de') || busca.get('s') || '').split('.').filter((id) => indice(id) >= 0).slice(0, motor.MAX_DESEJOS);
motor.configurar({ base: '/retro/objetos/' });
medir(); lugares();
const letras = document.fonts ? Promise.all(['800 40px Inter', '600 16px Inter', 'italic 400 40px "Instrument Serif"'].map((f) => document.fonts.load(f, 'Açm1'))).catch(() => {}) : Promise.resolve();
void Promise.all([letras, ...['tabua', 'etiqueta', ...(pedido.length ? [] : motor.imagensDoConvite())].map((n) => motor.carregar(n)), ...pedido.map(trazer)]).then(() => {
  if (pedido.length) {
    escolhas = pedido; modo = busca.has('de') ? 'olhando' : 'pronta';
    const t = agora(); pedido.forEach((id, i) => { quando[id] = calmo ? -1e6 : t + 250 + i * 380; });
    marcar(); trocarFolha(); contar(); acordar(pedido.length * 380 + 1800); if (modo === 'pronta') void preparar();
  }
  mudarPe(true); acordar(3200);
  evento('meu2027_abriu', { pronto_ms: Math.round(performance.now()) });
  void desejos.reduce((antes, d) => antes.then(() => trazer(d.id)), Promise.resolve()); // o resto, uma por vez, sem disputar com o toque
});
if ('IntersectionObserver' in window) {
  const vistos = new Set<string>();
  const blocos = new IntersectionObserver((es) => es.forEach((e) => {
    const n = (e.target as HTMLElement).dataset.bloco!;
    if (e.isIntersecting && !vistos.has(n)) { vistos.add(n); evento('landing_bloco', { bloco: n }); }
  }), { threshold: 0.3 });
  document.querySelectorAll('[data-bloco]').forEach((x) => blocos.observe(x));
}
evento('landing_html', { tela1_ms: Math.round(performance.now()) });
if (!QA) {
  if (!w.fbq) {
    const f: Fila = (...a: unknown[]) => { if (f.callMethod) f.callMethod(...a); else f.queue!.push(a); };
    f.queue = []; f.push = f; f.loaded = true; f.version = '2.0'; w.fbq = f; w._fbq = f;
    f('init', '998037194527241'); f('init', '1104688251942954');
    const s = document.createElement('script'); s.async = true; s.src = 'https://connect.facebook.net/en_US/fbevents.js'; document.head.appendChild(s);
  }
  try { w.fbq('track', 'PageView'); } catch { /* pixel bloqueado */ }
}
