import { capturarAtribuicao } from '@/landing/atribuicao';
import { idDoAparelho } from '@/landing/marcador';
import { storeForDevice } from '@/instalar/platform';

/* 16/12: /download, o link da bio do Instagram. Só leva pras lojas: nenhum checkout é importado aqui. */
const QA = new URLSearchParams(location.search).get('qa') === '1' || !/(^|\.)coreaplicativo\.com\.br$/.test(location.hostname);
const ua = navigator.userAgent || '';
const aparelho = storeForDevice(ua, navigator.maxTouchPoints);
const calmo = matchMedia('(prefers-reduced-motion: reduce)').matches;
const novoId = () => { try { return crypto.randomUUID(); } catch { return `d${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`; } };
const sessao = (k: string) => {
  if (QA) return novoId();
  try { const v = sessionStorage.getItem(k) || novoId(); sessionStorage.setItem(k, v); return v; } catch { return novoId(); }
};
const guarda = (() => { try { return QA ? null : localStorage; } catch { return null; } })();
const coreSession = sessao('core_session_id');
const comum = {
  ...capturarAtribuicao(location.search, guarda, Date.now(), QA),
  path: '/download', pagina: 'download', funil: 'download', objetivo: 'download',
  landing_session_id: sessao('landing-sessao-v1'), landing_device_id: QA ? novoId() : idDoAparelho(),
  landing_medicao_v: 2, medicao_forcada: QA, plataforma: aparelho || 'web', in_app: /FBAN|FBAV|FB_IAB|FBIOS|Instagram/i.test(ua),
};
const URL_EVENTO = 'https://itoylenzvahbscgjgtqf.supabase.co/rest/v1/analytics_events';
// chave pública (anon), a mesma de /instalar e /baixar
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Iml0b3lsZW56dmFoYnNjZ2pndHFmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQzMTc4NzUsImV4cCI6MjA4OTg5Mzg3NX0.G3bJEdD5B5lmc1cic6UYGeu2xv4XrbmZ9MA_afoYnLg';
type Fila = ((...a: unknown[]) => void) & { callMethod?: (...a: unknown[]) => void; queue?: unknown[][]; push?: Fila; loaded?: boolean; version?: string };
const w = window as Window & { fbq?: Fila; _fbq?: Fila; __eventosDownload?: Array<Record<string, unknown>> };

function evento(nome: string, dados: Record<string, string | number | boolean> = {}) {
  const corpo = { ...dados, ...comum, t_ms: Math.round(performance.now()) };
  (w.__eventosDownload ??= []).push({ nome, ...corpo });
  if (QA) return;
  try {
    void fetch(URL_EVENTO, {
      method: 'POST', keepalive: true,
      headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${ANON}`, Prefer: 'return=minimal' },
      body: JSON.stringify({ user_id: null, session_id: coreSession, event_name: nome, event_data: corpo }),
    }).catch(() => {});
  } catch { /* medir nunca atrapalha o toque */ }
}

// O celular da pessoa manda: o selo da loja dela vem primeiro e o botão fixo já abre a loja certa.
if (aparelho) {
  document.documentElement.dataset.aparelho = aparelho;
  document.querySelectorAll<HTMLAnchorElement>('a[data-auto]').forEach(a => {
    const selo = document.querySelector<HTMLAnchorElement>(`.selos a[data-loja="${aparelho}"]`);
    if (selo) { a.href = selo.href; a.dataset.loja = aparelho; a.target = '_self'; }
  });
  const nota = document.getElementById('fixo-nota');
  if (nota) nota.textContent = aparelho === 'ios' ? '4,8 na App Store' : '4,9 no Google Play';
}
document.addEventListener('click', e => {
  const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>('a[data-loja],a[data-site]') : null;
  if (!a) return;
  const id = novoId();
  if (a.dataset.site) { evento('landing_cta', { onde: a.dataset.site, destino: 'site' }); return; }
  evento('landing_loja', { loja: a.dataset.loja!, onde: `download_${a.dataset.onde}`, link_click_id: id });
  if (!QA) try { w.fbq?.('trackCustom', 'StoreClick', { loja: a.dataset.loja, onde: a.dataset.onde, pagina: 'download' }, { eventID: `download_store_${id}` }); } catch { /* pixel bloqueado */ }
}, true);
document.querySelectorAll<HTMLDetailsElement>('details').forEach(d => d.addEventListener('toggle', () => {
  if (d.open) evento('landing_duvida_aberta', { pergunta: d.querySelector('summary')?.textContent?.trim() || '' });
}));

// As áreas caem no lugar assim que a imagem do app chega (ou em 1,2 s, o que vier antes).
const palco = document.getElementById('palco')!;
const tela = document.getElementById('tela-areas') as HTMLImageElement;
const cair = () => setTimeout(() => palco.classList.add('no-lugar'), calmo ? 0 : 650);
if (tela.complete) cair(); else { const t = setTimeout(cair, 1200); tela.addEventListener('load', () => { clearTimeout(t); cair(); }, { once: true }); }

// Avaliações: rolam sozinhas, param no toque e no botão.
const rolo = document.getElementById('rolo')!;
const faixa = rolo.querySelector<HTMLElement>('.faixa')!;
const pausa = document.getElementById('pausa') as HTMLButtonElement;
const marcarPausa = (p: boolean) => { rolo.classList.toggle('parado', p); pausa.setAttribute('aria-pressed', String(p)); pausa.setAttribute('aria-label', p ? 'Continuar as avaliações' : 'Pausar as avaliações'); };
if (calmo) { pausa.hidden = true; rolo.classList.add('solto'); }
else {
  const copia = faixa.cloneNode(true) as HTMLElement; copia.setAttribute('aria-hidden', 'true'); rolo.querySelector('.trilho')!.appendChild(copia);
  pausa.addEventListener('click', () => marcarPausa(!rolo.classList.contains('parado')));
}

if ('IntersectionObserver' in window) {
  const vistos = new Set<string>();
  const blocos = new IntersectionObserver(es => es.forEach(e => {
    const n = (e.target as HTMLElement).dataset.bloco!;
    if (e.isIntersecting && !vistos.has(n)) { vistos.add(n); evento('landing_bloco', { bloco: n }); }
  }), { threshold: 0.3 });
  document.querySelectorAll('[data-bloco]').forEach(el => blocos.observe(el));
  const fixo = document.getElementById('fixo')!;
  const visivel = new Map<Element, boolean>();
  const selos = new IntersectionObserver(es => {
    es.forEach(e => visivel.set(e.target, e.isIntersecting));
    const some = [...visivel.values()].some(Boolean);
    fixo.toggleAttribute('data-on', !some); fixo.setAttribute('aria-hidden', String(some));
    fixo.querySelectorAll('a').forEach(a => { a.tabIndex = some ? -1 : 0; });
  });
  document.querySelectorAll('.selos').forEach(el => selos.observe(el));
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
