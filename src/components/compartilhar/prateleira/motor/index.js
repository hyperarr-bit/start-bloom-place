// CORE · a retrospectiva de crochê: o motor. Desenha cada tela num canvas 2D com objetos de crochê (imagens).
// Função pura do tempo: o mesmo (dados, quadro) dá sempre o mesmo desenho. Sem React, sem rede além das imagens.
// O texto da pessoa entra por fillText, então não há HTML pra escapar; só limitamos o tamanho.
import { CATALOGO, CONTORNO } from './catalogo.js';

export const CONTRATO = 1;
export const VERSAO = 2; // 28/12: quem usou pouco também ganha telas no meio
const FIO = '#D42A80',
  TINTA = '#2A282E';
let BASE = './objetos/',
  PASTA_FONTES = null,
  esperarFontes = null,
  ONDE_FAZER = null;
/**
 * base = pasta dos objetos; fontes = pasta das fontes (ou uma função que espera por elas). Pastas terminam em "/".
 * ondeFazer = o textinho embaixo da tábua nas peças do "meu2027" ("descubra o seu: coreaplicativo.com.br/meu2027"); sem ele, nada.
 */
export function configurar(o) {
  if (o.base) BASE = o.base;
  if (o.ondeFazer !== undefined) ONDE_FAZER = o.ondeFazer || null;
  if (typeof o.fontes === 'function') esperarFontes = o.fontes;
  else if (o.fontes) PASTA_FONTES = o.fontes;
}
const LETRAS = [
  ['Inter', '800 40px Inter', 'inter-latin.woff2', { weight: '100 900' }],
  ['Inter', '600 16px Inter', 'inter-latin.woff2', { weight: '100 900' }],
  ['Instrument Serif', 'italic 400 40px "Instrument Serif"', 'instrument-serif-italic-latin.woff2', { style: 'italic' }],
];
async function fontesProntas() {
  // a página já declara as duas famílias? usa as dela; senão, busca na pasta
  if (esperarFontes) return esperarFontes();
  if (typeof document === 'undefined' || !document.fonts) return;
  for (const [familia, pedido, arq, desc] of LETRAS) {
    const tem = await document.fonts.load(pedido, 'Açm1');
    if ((tem && tem.length) || !PASTA_FONTES) continue;
    const f = new FontFace(familia, `url(${PASTA_FONTES}${arq}) format("woff2")`, desc);
    document.fonts.add(await f.load());
  }
}

// ---------------------------------------------------------------- memória: conta cara, feita uma vez por (dono, chave)
const GUARDADOS = new WeakMap(),
  COMPOSTOS = new Map();
function guarda(dono, chave, faz) {
  let m = GUARDADOS.get(dono);
  if (!m) GUARDADOS.set(dono, (m = new Map()));
  if (m.size > 240) m.clear();
  if (!m.has(chave)) m.set(chave, faz());
  return m.get(chave);
}

// ---------------------------------------------------------------- imagens
const IMG = new Map();
const novo = (w, h) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
};
function silhueta(img, w, h) {
  // sombra pronta: a forma do objeto, pequena e borrada (ampliar borra sozinho, sem ctx.filter)
  const L = 56,
    m = 8,
    A = Math.round((L * h) / w),
    c = novo(L + 2 * m, A + 2 * m),
    x = c.getContext('2d');
  x.drawImage(img, m, m, L, A);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = '#5A2E3E';
  x.fillRect(0, 0, c.width, c.height);
  let de = c;
  for (const f of [0.5, 0.5]) {
    const p = novo(de.width * f, de.height * f);
    const y = p.getContext('2d');
    y.imageSmoothingQuality = 'high';
    y.drawImage(de, 0, 0, p.width, p.height);
    de = p;
  }
  return { c: de, sobraX: m / L, sobraY: m / A };
}
const PACOTE = '/retro/objetos/';
export function carregar(nome) {
  if (!CATALOGO[nome]) return Promise.resolve(null);
  if (IMG.has(nome)) return IMG.get(nome).pronto;
  const e = { img: null, w: CATALOGO[nome][0], h: CATALOGO[nome][1], sombra: null };
  e.pronto = new Promise((ok) => {
    const i = new Image();
    i.crossOrigin = 'anonymous';
    i.decoding = 'async';
    i.onload = async () => {
      try {
        if (i.decode) await i.decode();
      } catch (_) {
        /* segue */
      }
      e.img = i;
      try {
        e.sombra = silhueta(i, e.w, e.h);
      } catch (_) {
        /* sem sombra */
      }
      ok(e);
    };
    // a figura não veio do endereço configurado (rede caiu no meio): tenta a que vai no pacote do app
    let reserva = BASE !== PACOTE;
    i.onerror = () => {
      if (!reserva) return ok(null);
      reserva = false;
      i.src = PACOTE + nome + '.webp';
    };
    i.src = BASE + nome + '.webp';
  });
  IMG.set(nome, e);
  return e.pronto;
}
const obj = (n) => {
  const e = IMG.get(n);
  return e && e.img ? e : null;
};
const prop = (n) => (CATALOGO[n] ? CATALOGO[n][0] / CATALOGO[n][1] : 1); // largura / altura

// ---------------------------------------------------------------- matemática
const lim = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const mist = (a, b, p) => a + (b - a) * p;
const suave = (p) => {
  p = lim(p);
  return p * p * (3 - 2 * p);
};
const sai = (p) => 1 - Math.pow(1 - lim(p), 3);
const salto = (p) => {
  p = lim(p);
  const c = 1.9;
  return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2);
};
function sorte(s) {
  let h = 2166136261;
  s = String(s);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}
const QUEDA = 0.3;
// objeto de pelúcia caindo: acelera, amassa no impacto, dá um pulinho e assenta. u = segundos desde que soltou
function pelucia(u, alturaDaQueda) {
  if (u < 0) return null;
  if (u < QUEDA) {
    const p = u / QUEDA;
    return { dy: -(1 - p * p) * alturaDaQueda, sx: 1 - 0.05 * p, sy: 1 + 0.07 * p };
  }
  const v = u - QUEDA,
    e = 0.19 * Math.exp(-6.5 * v) * Math.cos(v * 20);
  const P = 0.24,
    pulo = v < P ? -10 * 4 * (v / P) * (1 - v / P) : 0;
  return { dy: pulo, sx: 1 + e * 0.55, sy: 1 - e };
}
const tranco = (u) => (u <= 0 || u > 0.22 ? 0 : -3.2 * Math.sin((Math.PI * u) / 0.22)); // os vizinhos pulam quando outro cai

// ---------------------------------------------------------------- desenho básico
const PAREDES = {
  rosa: ['#FBD9E1', '#F3BFCD'],
  manteiga: ['#FBE9BC', '#F1D48C'],
  ceu: ['#D6EAF8', '#AFD2EC'],
  salvia: ['#DCEBD5', '#B9D5B2'],
  lilas: ['#E7DEF7', '#CBB9EA'],
  pessego: ['#FCDFC8', '#F3BF9A'],
  creme: ['#FBF4E8', '#EFE1C9'],
  noite: ['#3A3D73', '#22244C'],
};
const escura = (p) => p === 'noite';
const PRONTAS = new Map();
function parede(ctx, W, H, cor, alfa = 1) {
  // pintada uma vez, pequena, e esticada: degradê liso não mostra, e 2 degradês de tela cheia por quadro pesam
  const w = Math.round(W * 0.75),
    h = Math.round(H * 0.75),
    id = `${cor}|${w}|${h}`;
  let c = PRONTAS.get(id);
  if (!c) {
    c = novo(w, h);
    const x = c.getContext('2d', { alpha: false });
    x.scale(w / W, h / H);
    pintarParede(x, W, H, cor);
    if (PRONTAS.size > 12) PRONTAS.clear();
    PRONTAS.set(id, c);
  }
  ctx.save();
  ctx.globalAlpha = alfa;
  ctx.imageSmoothingQuality = 'low'; // degradê liso: esticar em 'high' custava mais que pintar
  ctx.drawImage(c, 0, 0, W, H);
  ctx.restore();
}
function pintarParede(ctx, W, H, cor, alfa = 1) {
  const [a, b] = PAREDES[cor] || PAREDES.creme;
  ctx.save();
  ctx.globalAlpha = alfa;
  const g = ctx.createLinearGradient(0, 0, W * 0.35, H);
  g.addColorStop(0, a);
  g.addColorStop(1, b);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const r = ctx.createRadialGradient(W * 0.12, H * 0.1, 0, W * 0.12, H * 0.1, H * 0.75);
  const forca = escura(cor) ? 0.1 : 0.5;
  r.addColorStop(0, `rgba(255,255,255,${forca})`);
  r.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = r;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}
let SOMBRA_TABUA = null; // a sombra da tábua na parede: pronta uma vez, com os lados macios
function sombraDaTabua() {
  if (SOMBRA_TABUA) return SOMBRA_TABUA;
  const c = novo(160, 64),
    x = c.getContext('2d'),
    v = x.createLinearGradient(0, 0, 0, 64),
    h = x.createLinearGradient(0, 0, 160, 0);
  v.addColorStop(0, 'rgba(70,35,45,.26)');
  v.addColorStop(1, 'rgba(70,35,45,0)');
  x.fillStyle = v;
  x.fillRect(0, 0, 160, 64);
  x.globalCompositeOperation = 'destination-in';
  h.addColorStop(0, 'rgba(0,0,0,0)');
  h.addColorStop(0.09, 'rgba(0,0,0,.8)');
  h.addColorStop(0.16, '#000');
  h.addColorStop(0.84, '#000');
  h.addColorStop(0.91, 'rgba(0,0,0,.8)');
  h.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = h;
  x.fillRect(0, 0, 160, 64);
  return (SOMBRA_TABUA = c);
}
function tabua(ctx, x, y, larg, k = 1) {
  // y = onde os objetos pisam
  const e = obj('tabua');
  const esp = 34 * k; // espessura total na tela
  ctx.save();
  ctx.drawImage(sombraDaTabua(), x - 4 * k, y + esp * 0.62, larg + 8 * k, esp * 2.8);
  if (e) {
    // 3 pedaços: pontas inteiras, meio esticado
    const alto = esp * 1.0,
      escala = alto / e.h,
      cap = e.w * 0.06;
    const capL = cap * escala;
    ctx.drawImage(e.img, 0, 0, cap, e.h, x, y - alto * 0.3, capL, alto);
    ctx.drawImage(e.img, cap, 0, e.w - 2 * cap, e.h, x + capL - 0.5, y - alto * 0.3, larg - 2 * capL + 1, alto);
    ctx.drawImage(e.img, e.w - cap, 0, cap, e.h, x + larg - capL, y - alto * 0.3, capL, alto);
  } else {
    ctx.fillStyle = '#E3C197';
    ctx.fillRect(x, y - 8 * k, larg, 10 * k);
    ctx.fillStyle = '#CFA675';
    ctx.fillRect(x, y + 2 * k, larg, esp * 0.62);
  }
  ctx.restore();
}
let CONTATO = null;
function contatoPronto() {
  if (CONTATO) return CONTATO;
  const c = novo(64, 64),
    x = c.getContext('2d'),
    g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(60,25,35,1)');
  g.addColorStop(0.55, 'rgba(60,25,35,.55)');
  g.addColorStop(1, 'rgba(60,25,35,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return (CONTATO = c);
}
// desenha um objeto apoiado em (x, y): x = centro, y = base. alt = altura em pontos
function pousa(ctx, nome, x, y, alt, o = {}) {
  const e = obj(nome);
  const larg = alt * prop(nome);
  const { sx = 1, sy = 1, dy = 0, giro = 0, sombra = 1, alfa = 1, contato = 1, espelho = false } = o;
  if (!e) return larg;
  ctx.save();
  ctx.globalAlpha = alfa;
  if (contato > 0) {
    const f = lim(1 + dy / 160, 0, 1) * contato;
    if (f > 0.02) {
      const rx = larg * 0.5 * (1.06 - 0.2 * (1 - f)),
        ry = Math.max(3, alt * 0.045);
      ctx.globalAlpha = alfa * 0.34 * f;
      ctx.drawImage(contatoPronto(), x - rx, y - alt * 0.012 - ry, rx * 2, ry * 2);
      ctx.globalAlpha = alfa;
    }
  }
  ctx.translate(x, y + dy);
  if (giro) ctx.rotate(giro);
  ctx.scale((espelho ? -1 : 1) * sx, sy);
  if (e.sombra && sombra > 0) {
    const S = e.sombra;
    ctx.save();
    ctx.globalAlpha = alfa * 0.2 * sombra;
    const d = alt * 0.055 * (espelho ? -1 : 1);
    ctx.drawImage(S.c, -larg / 2 - larg * S.sobraX + d, -alt - alt * S.sobraY + alt * 0.035, larg * (1 + 2 * S.sobraX), alt * (1 + 2 * S.sobraY));
    ctx.restore();
  }
  ctx.drawImage(e.img, -larg / 2, -alt, larg, alt);
  ctx.restore();
  return larg;
}
// fio de lã: a linha magenta torcida que sublinha a palavra e corre pela tábua
function fio(ctx, pontos, esp, p = 1) {
  if (p <= 0 || pontos.length < 2) return;
  let total = 0;
  const seg = [];
  for (let i = 1; i < pontos.length; i++) {
    const d = Math.hypot(pontos[i][0] - pontos[i - 1][0], pontos[i][1] - pontos[i - 1][1]);
    seg.push(d);
    total += d;
  }
  let resta = total * lim(p);
  const pts = [pontos[0]];
  for (let i = 0; i < seg.length && resta > 0; i++) {
    const f = Math.min(1, resta / seg[i]);
    pts.push([mist(pontos[i][0], pontos[i + 1][0], f), mist(pontos[i][1], pontos[i + 1][1], f)]);
    resta -= seg[i];
  }
  const traco = () => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  };
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(80,10,45,.20)';
  ctx.lineWidth = esp;
  ctx.save();
  ctx.translate(0, esp * 0.35);
  traco();
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = FIO;
  ctx.lineWidth = esp;
  traco();
  ctx.stroke();
  ctx.lineCap = 'butt';
  let and = 0;
  ctx.lineWidth = esp * 0.26; // torção
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1],
      [x1, y1] = pts[i],
      d = Math.hypot(x1 - x0, y1 - y0);
    if (!d) continue;
    const ux = (x1 - x0) / d,
      uy = (y1 - y0) / d;
    for (let s = esp * 0.8 - (and % (esp * 0.8)); s < d; s += esp * 0.8) {
      const cx = x0 + ux * s,
        cy = y0 + uy * s,
        t = esp * 0.36;
      ctx.strokeStyle = 'rgba(255,170,210,.75)';
      ctx.beginPath();
      ctx.moveTo(cx - ux * t * 0.7 + uy * t, cy - uy * t * 0.7 - ux * t);
      ctx.lineTo(cx + ux * t * 0.7 - uy * t, cy + uy * t * 0.7 + ux * t);
      ctx.stroke();
    }
    and += d;
  }
  ctx.restore();
}
const onda = (x0, x1, y, amp, passo, fase = 0) => {
  const r = [];
  for (let x = x0; x <= x1; x += 4) r.push([x, y + Math.sin((x - x0) / passo + fase) * amp]);
  return r;
};

// ---------------------------------------------------------------- texto
// "Só fui comprar *um pão.*": o trecho entre * sai em serifada itálica com o fio de lã embaixo. Espaço duro (\u00A0) não quebra
function pedacos(t) {
  const r = [];
  t.split('*').forEach((x, i) => {
    x.split(/ +/).forEach((p) => {
      if (p) r.push({ t: p, e: i % 2 === 1 });
    });
  });
  return r;
}
const juntarDestaque = (ps) => {
  const r = [];
  ps.forEach((p) => {
    const u = r[r.length - 1];
    if (p.e && u && u.e) u.t += ' ' + p.t;
    else r.push({ ...p });
  });
  return r;
};
const fonte = (e, tam) => (e ? `italic 400 ${tam * 1.14}px "Instrument Serif", Georgia, serif` : `800 ${tam}px Inter, system-ui, sans-serif`);
const APERTO = 0.035; // a Inter 800 sai apertada; o canvas do Safari não tem letterSpacing, então lá é letra por letra
const temAperto = (ctx) => 'letterSpacing' in ctx;
function larguraDe(ctx, p, tam) {
  ctx.font = fonte(p.e, tam);
  if (!p.e && temAperto(ctx)) ctx.letterSpacing = '0px';
  const w = ctx.measureText(p.t).width;
  return p.e ? w : w - tam * APERTO * ([...p.t].length - 1);
}
function escreve(ctx, p, tam, x, y) {
  ctx.font = fonte(p.e, tam);
  if (p.e) return ctx.fillText(p.t, x, y);
  if (temAperto(ctx)) {
    ctx.letterSpacing = `${-tam * APERTO}px`;
    ctx.fillText(p.t, x, y);
    ctx.letterSpacing = '0px';
    return;
  }
  const ls = [...p.t],
    onde =
      p.onde && p.onde.tam === tam
        ? p.onde
        : (p.onde = { tam, xs: ls.map((_, i) => (i ? ctx.measureText(ls.slice(0, i + 1).join('')).width - ctx.measureText(ls[i]).width - i * tam * APERTO : 0)) });
  ls.forEach((l, i) => ctx.fillText(l, x + onde.xs[i], y));
}
function quebrar(ctx, ps, tam, larg) {
  // quebra equilibrada: testa larguras menores com o mesmo número de linhas
  const esp = tam * 0.24,
    ws = ps.map((p) => larguraDe(ctx, p, tam));
  const fecha = ps.length > 2 && ps[ps.length - 1].e;
  const faz = (L) => {
    const ls = [[]];
    let x = 0;
    ps.forEach((p, i) => {
      if (x && (x + esp + ws[i] > L || (fecha && p.e && !ps[i - 1].e))) {
        ls.push([]);
        x = 0;
      }
      ls[ls.length - 1].push(i);
      x += (x ? esp : 0) + ws[i];
    });
    return ls;
  };
  let melhor = faz(larg);
  const n = melhor.length;
  if (n > 1)
    for (let L = larg; L > larg * 0.5; L -= 6) {
      const t = faz(L);
      if (t.length > n) break;
      melhor = t;
    }
  return { ls: melhor, esp, ws, cabe: Math.max(...ws) <= larg };
}
// Das quebras com o mesmo número de linhas, a mais bonita: linhas parecidas e palavra miúda nunca pendurada no fim ("Sobrevivi a / dezembro")
const MIUDA = /^(a|à|as|o|os|e|de|da|do|das|dos|em|no|na|um|uma|pra|pro|que|com|se|eu|meu|minha)$/i;
function melhorQuebra(ps, q, larg) {
  const n = q.ls.length,
    fecha = ps.length > 2 && ps[ps.length - 1].e;
  if (n < 2 || ps.length > 12) return q;
  const conta = (l) => l.reduce((s, i, j) => s + q.ws[i] + (j ? q.esp : 0), 0);
  let melhor = q.ls,
    menor = Infinity;
  const vai = (ls, i) => {
    if (i === ps.length) {
      if (ls.length !== n) return;
      const w = ls.map(conta),
        m = Math.max(...w),
        pendura = ls.slice(0, -1).filter((l) => MIUDA.test(ps[l[l.length - 1]].t)).length,
        custo = m / larg + w.reduce((s, x) => s + ((m - x) / larg) ** 2, 0) * 0.5 + pendura * 0.4;
      if (custo < menor - 1e-6) {
        menor = custo;
        melhor = ls;
      }
      return;
    }
    const u = ls[ls.length - 1],
      forca = fecha && ps[i].e && !ps[i - 1].e;
    if (!forca && conta([...u, i]) <= larg) vai([...ls.slice(0, -1), [...u, i]], i + 1);
    if (ls.length < n) vai([...ls, [i]], i + 1);
  };
  vai([[0]], 1);
  return { ...q, ls: melhor };
}
function composicao(ctx, texto, larg, altMax, tamMax, linhas, lista = false) {
  const chave = [texto, larg.toFixed(1), altMax.toFixed(1), tamMax.toFixed(2), linhas, lista].join('|');
  if (COMPOSTOS.has(chave)) return COMPOSTOS.get(chave);
  const soltos = pedacos(texto),
    juntos = juntarDestaque(soltos);
  let ps = juntos,
    tam = tamMax,
    q;
  for (; tam > 20; tam -= 2) {
    ps = juntos;
    q = quebrar(ctx, ps, tam, larg);
    if (!q.cabe && tam > tamMax * 0.86) continue;
    if (!q.cabe) {
      ps = soltos;
      q = quebrar(ctx, ps, tam, larg);
    }
    if (q.cabe && q.ls.length <= linhas && q.ls.length * tam * 1.06 <= altMax) break;
  }
  if (!lista) q = melhorQuebra(ps, q, larg);
  const sozinha = q.ls.slice(0, -1).some((l) => l.length === 1 && MIUDA.test(ps[l[0]].t)); // "Meu / dezembro teve": aqui vale diminuir um pouco mais
  for (let t2 = tam - 1; !lista && q.ls.length > 2 && t2 >= tam * (sozinha ? 0.7 : 0.76); t2 -= 1) {
    const ps2 = [juntos, soltos].find((x) => {
      const q2 = quebrar(ctx, x, t2, larg);
      return q2.cabe && q2.ls.length < q.ls.length;
    });
    if (ps2) {
      ps = ps2;
      q = quebrar(ctx, ps, t2, larg);
      tam = t2;
      break;
    }
  } // 1 linha a menos, quase do mesmo tamanho, ganha (menos na lista de desejos: ali cada um na sua linha lê melhor)
  if (COMPOSTOS.size > 60) COMPOSTOS.clear();
  if (!lista) q = melhorQuebra(ps, q, larg);
  const c = { ps, q, tam, alt: q.ls.length * tam * 1.06 };
  COMPOSTOS.set(chave, c);
  return c;
}
function pintarFrase(ctx, c, x, y, cor, t, nasce = null) {
  // nasce: a hora em que cada pedaço entra (só a frase do 2027, que se escreve junto com as quedas)
  const { ps, q, tam } = c,
    ultima = q.ls.reduce((r, l, i) => (l.some((j) => ps[j].e) ? i : r), -1),
    palavras = [];
  let yy = y + tam * 0.86,
    linha = null;
  q.ls.forEach((l, n) => {
    let xx = x,
      ini = null,
      fim = null;
    l.forEach((i, j) => {
      if (j) xx += q.esp;
      palavras.push([ps[i], xx, yy, nasce && nasce[i]]);
      if (ps[i].e) {
        if (ini == null) ini = xx;
        fim = xx + q.ws[i];
      }
      xx += q.ws[i];
    });
    if (ini != null && n === ultima) linha = onda(ini + 1, fim - 1, yy + tam * 0.205, tam * 0.03, tam * 0.34);
    yy += tam * 1.06;
  });
  if (linha) fio(ctx, linha, Math.max(3.4, tam * 0.095), nasce ? sai((t - Math.max(...nasce) - 0.1) / 0.4) : sai((t - 0.35) / 0.55)); // o fio passa por trás das pernas do g e do q
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = cor;
  palavras.forEach(([p, px, py, quando], ordem) => {
    const v = nasce ? sai((t - quando) / 0.26) : sai((t - ordem * 0.035) / 0.3);
    if (nasce && v <= 0) return;
    ctx.globalAlpha = nasce ? v : lim(0.35 + v * 0.65);
    escreve(ctx, p, tam, px, py + (1 - v) * 7);
  });
  ctx.restore();
}

// ---------------------------------------------------------------- a tela: medidas
const FAIXAS = { story: [84, 90], feed: [28, 40], papel: [250, 200], tela: [96, 96] };
function medidas(q) {
  const W = q.largura,
    H = q.altura,
    peca = q.formato !== 'tela',
    [f0, f1] = FAIXAS[q.formato] || FAIXAS.tela;
  const topo = (q.topoSeguro ?? f0) + (peca ? 0 : 14),
    pe = (q.baseSegura ?? f1) + (peca ? 0 : 10);
  const k = lim(Math.min(W / 390, (H - topo - pe) / 560), 0.55, 1.35),
    mx = Math.max(22, 28 * k);
  return { W, H, k, topo, chao: H - pe - 40 * k, mx, larg: W - mx - (peca ? mx : Math.max(mx, 54)), peca, formato: q.formato, porCima: [] }; // na tela, o X mora no alto à direita: a frase não chega lá
}

// ---------------------------------------------------------------- arrumações
const MAXIMO = 15;
const PORTE = { tigela: 0.6, osso: 0.5, ingresso: 0.8, pao_de_queijo: 0.82, creme: 0.7, panetone: 0.74, halter: 0.66, halter_lilas: 0.66, tenis: 0.9, capelo: 0.74, canecas: 0.52, livro1: 0.42, chinelo: 0.8 }; // na pilha todos têm a mesma altura; estes ficariam maiores que o dono
const porteDe = (nome) => PORTE[nome] || 1;
// onde fica a carinha de quem tem uma, em fração da figura: [esquerda, direita, alto, baixo]. Ninguém para na frente dela
const ROSTO = { coxinha: [0.22, 0.78, 0.5, 0.74], pastel: [0.22, 0.78, 0.38, 0.64], bomba: [0.14, 0.58, 0.42, 0.62], canecas: [0.16, 0.84, 0.38, 0.76], cachorro: [0.2, 0.8, 0.14, 0.54], gato: [0.18, 0.82, 0.2, 0.52] };
const rostoBaixo = (nome) => !!ROSTO[nome] && ROSTO[nome][3] > 0.6; // quem tem a cara na barriga vai na fileira da frente
const COLUNAS = 16,
  CONTORNOS = new Map();
function contorno(nome) {
  // o desenho de cada figura em 16 colunas: onde a parte cheia começa, onde acaba, e quais colunas encostam no chão
  let c = CONTORNOS.get(nome);
  if (c) return c;
  const s = CONTORNO[nome] || '0099'.repeat(COLUNAS),
    n = (i) => {
      const v = +s.slice(i, i + 2);
      return v === 99 ? 1 : v / 100;
    };
  c = { topo: [], pe: [], base: [] };
  for (let i = 0; i < COLUNAS; i++) {
    c.topo.push(n(i * 4));
    c.pe.push(n(i * 4 + 2));
  }
  const fundo = Math.max(...c.pe);
  c.pe.forEach((v, i) => v > c.topo[i] && v >= fundo - 0.1 && c.base.push(i));
  CONTORNOS.set(nome, c);
  return c;
}
/** o ponto (x, y) cai em cima do corpo de p? */
const dentroDe = (p, x, y) => {
  const w = p.alt * prop(p.nome),
    u = (x - p.x) / w + 0.5;
  if (u < 0 || u >= 1) return false;
  const c = contorno(p.nome),
    i = (u * COLUNAS) | 0,
    v = 1 + (y - p.y) / p.alt; // 0 = alto da figura, 1 = pé
  return v > c.topo[i] + 0.015 && v < c.pe[i];
};
/** até onde a turma da frente tapa em x, da tábua pra cima (negativo = pra cima). Fresta de canto arredondado não conta como buraco */
function horizonte(x, frente) {
  const vs = [];
  frente.forEach((p) => {
    const w = p.alt * prop(p.nome),
      u = (x - p.x) / w + 0.5;
    if (u < 0 || u >= 1) return;
    const c = contorno(p.nome),
      i = (u * COLUNAS) | 0;
    vs.push([p.y - p.alt * (0.7 - c.pe[i]), p.y - p.alt * (1 - c.topo[i])]);
  });
  let h = 0;
  vs.sort((a, b) => b[0] - a[0]).forEach(([pe, topo]) => {
    if (pe >= h && topo < h) h = topo;
  });
  return h;
}
/** o lugar mais alto (até `teto`) em que p, no x pedido, tem a base escondida atrás de quem está na frente. `parte` = quanto da base precisa sumir */
function subida(p, x, frente, parte, teto) {
  const c = contorno(p.nome),
    w = p.alt * prop(p.nome),
    ys = c.base.map((i) => horizonte(x - w / 2 + ((i + 0.5) / COLUNAS) * w, frente) + p.alt * (1 - c.pe[i]) + p.alt * 0.03).sort((a, b) => a - b);
  let y = Math.min(0, Math.max(-teto, ys[Math.ceil(parte * ys.length) - 1]));
  const sumiu = () => {
    // confere no desenho: cada pedaço da base está na tábua ou em cima do corpo de alguém
    const ok = c.base.filter((i) => {
      const b = y - p.alt * (1 - c.pe[i]);
      return b >= -0.03 * p.alt || frente.some((f) => dentroDe(f, x - w / 2 + ((i + 0.5) / COLUNAS) * w, b));
    });
    return ok.length >= parte * c.base.length - 0.01;
  };
  while (y < 0 && !sumiu()) y = Math.min(0, y + 0.03 * p.alt);
  return y;
}
/** quanto de um retângulo da figura fica à vista (a figura toda, ou só o rosto) */
function aVista(p, frente, [x0, x1, y0, y1] = [0, 1, 0, 1]) {
  const c = contorno(p.nome),
    w = p.alt * prop(p.nome);
  let tem = 0,
    ve = 0;
  for (let i = 0; i < 12; i++)
    for (let j = 0; j < 10; j++) {
      const u = x0 + ((x1 - x0) * (i + 0.5)) / 12,
        v = y0 + ((y1 - y0) * (j + 0.5)) / 10,
        k = (u * COLUNAS) | 0;
      if (v < c.topo[k] || v > c.pe[k]) continue;
      tem++;
      if (!frente.some((f) => dentroDe(f, p.x + (u - 0.5) * w, p.y - p.alt * (1 - v)))) ve++;
    }
  return tem ? ve / tem : 1;
}
const FILEIRAS = new Map();
function fileiras(n) {
  // as montanhas possíveis, da tábua pra cima. Até 6, cada fileira tem menos que a de baixo (6 = 3 + 2 + 1); com mais, pode repetir: a pilha cresce pra cima, não pros lados
  if (FILEIRAS.has(n)) return FILEIRAS.get(n);
  const r = [],
    vai = (ls, falta) => {
      if (!falta) return r.push(ls);
      if (ls.length >= 5) return;
      const u = ls[ls.length - 1];
      for (let q = Math.min(falta, !ls.length ? 5 : n <= 6 ? u - 1 : u); q > 0; q--) vai([...ls, q], falta - q);
    };
  vai([], n);
  FILEIRAS.set(n, r);
  return r;
}
const repetidas = (ls) => ls.filter((v, i) => i && v === ls[i - 1]).length;
const doMeioPraFora = (m) => [...Array(m).keys()].sort((a, b) => Math.abs(a - (m - 1) / 2) - Math.abs(b - (m - 1) / 2));
/**
 * Quem vai em cada lugar, fileira por fileira, da esquerda pra direita. Dois iguais nunca ficam lado a lado nem um na frente do outro, se der pra evitar;
 * quem tem o rosto na barriga vai na fileira da frente (e fora do meio, quando a desculpa para ali). A quantidade não muda nunca.
 */
function repartir(itens, ls, meioOcupado) {
  const lisos = itens.filter((x) => !rostoBaixo(x)),
    soCaras = !lisos.length,
    b = ls[0],
    maxCaras = soCaras ? b : meioOcupado && b === 2 ? 1 : Math.max(1, Math.ceil((b - (meioOcupado && b % 2 ? 1 : 0)) * 0.6)),
    grupos = [];
  let saco = itens.slice();
  ls.forEach((m, l) => {
    if (l === 1 && !soCaras) {
      let k = 0;
      saco = saco.map((x) => (rostoBaixo(x) ? lisos[k++ % lisos.length] : x)); // rosto que não coube na frente vira outro da mesma lista
    }
    const r = Array(m),
      baixo = grupos[l - 1];
    let caras = 0;
    doMeioPraFora(m).forEach((c) => {
      const x = c - (m - 1) / 2;
      let bom = null;
      saco.forEach((nome, k) => {
        const cara = !l && !soCaras && rostoBaixo(nome);
        let custo = k * 0.02 + (l ? -2 : 2) * porteDe(nome) + (r[c - 1] === nome ? 2 : 0) + (r[c + 1] === nome ? 2 : 0) + r.filter((y) => y === nome).length * 0.3; // foto de turma: os baixos na frente, os altos atrás
        if (baixo) baixo.forEach((y, j) => y === nome && (custo += 1.6 * Math.max(0, 1 - Math.abs(j - (baixo.length - 1) / 2 - x))));
        if (cara) custo += caras >= maxCaras || (meioOcupado && (b % 2 ? !x : b > 2 && Math.abs(x) < 1)) ? 50 : -3; // na frente do meio fica a desculpa: ali, rosto não
        if (!bom || custo < bom.custo - 1e-9) bom = { custo, k, cara };
      });
      if (bom.cara) caras++;
      r[c] = saco.splice(bom.k, 1)[0];
    });
    grupos.push(r);
  });
  return grupos;
}
/** uma fileira de pé na tábua, um encostado no outro pela largura de verdade; devolve os x (centro), da esquerda pra direita */
function enfileirar(ws, aperto) {
  const xs = [];
  let x = 0;
  ws.forEach((w, i) => {
    if (i) x += (ws[i - 1] + w) / 2 - aperto * Math.min(ws[i - 1], w);
    xs.push(x);
  });
  const meio = (xs[0] - ws[0] / 2 + xs[xs.length - 1] + ws[ws.length - 1] / 2) / 2;
  return xs.map((v) => v - meio);
}
// Plateia: a fila da frente na tábua, as outras aparecendo atrás. Quem está atrás desce até a base sumir atrás de quem está na frente: nada para no ar.
function empilhar(grupos, alt, sobe, aperto, emFila = false) {
  const r = [],
    filas = [];
  let i = 0;
  grupos.forEach((lugar, l) => {
    const m = lugar.length,
      ordem = emFila ? [...Array(m).keys()] : doMeioPraFora(m), // caem do meio pra fora, ou um atrás do outro
      hs = lugar.map((x) => alt * (1 - l * 0.03) * porteDe(x)),
      ws = lugar.map((x, c) => hs[c] * prop(x));
    let xs;
    const de = filas[l - 1];
    if (de && m === de.length - 1) {
      xs = de.slice(1).map((p, c) => (de[c].x + (de[c].alt * prop(de[c].nome)) / 2 + p.x - (p.alt * prop(p.nome)) / 2) / 2); // no vão entre dois da frente
      for (let v = 0; v < 6; v++)
        for (let c = 1; c < m; c++) {
          const falta = ((ws[c - 1] + ws[c]) / 2) * 0.86 - (xs[c] - xs[c - 1]);
          if (falta > 0) {
            xs[c - 1] -= falta / 2;
            xs[c] += falta / 2;
          }
        }
    } else xs = enfileirar(ws, aperto).map((x) => x + (de && m === de.length ? (l % 2 ? 0.14 : -0.14) * alt : 0)); // mesma quantidade: um tico pro lado, pra não virar coluna
    const postos = [];
    ordem.forEach((c) => {
      const p = { i: i++, nome: lugar[c], l, x: xs[c], y: 0, alt: hs[c], giro: (sorte(i + lugar[c]) - 0.5) * 0.09 };
      if (l) {
        const cara = ROSTO[p.nome],
          frente = r.filter((q) => q.l < l),
          vizinhos = r
            .filter((q) => q.l === l)
            .map((q) => ({ q, frente: frente.filter((o) => Math.abs(o.x - q.x) < (o.alt * prop(o.nome) + q.alt * prop(q.nome)) / 2) }))
            .map((o) => ({ ...o, ve: aVista(o.q, o.frente) })); // já postos nesta fileira: p entra por cima deles
        let bom = null;
        for (let d = 0; d <= 18; d++) {
          // procura um pouco pros lados: ganha quem fica mais à vista, com o rosto livre
          const x = xs[c] + (d % 2 ? 1 : -1) * Math.ceil(d / 2) * 0.05 * alt,
            perto = (o) => Math.abs(o.x - x) < (o.alt * prop(o.nome) + p.alt * prop(p.nome)) / 2, // quem nem encosta nele não entra na conta
            daqui = frente.filter(perto),
            y = subida(p, x, daqui, cara ? 0.78 : 0.93, (l * sobe + (1 - porteDe(p.nome)) * 0.8) * alt), // o baixinho pode subir mais: senão some atrás dos altos
            q = { ...p, x, y },
            nota =
              aVista(q, daqui) -
              (Math.abs(x - xs[c]) / alt) * 0.5 -
              (cara ? (1 - aVista(q, daqui, cara)) * 0.6 : 0) -
              vizinhos.reduce((t, o) => (perto(o.q) ? t + Math.max(0, o.ve - aVista(o.q, [...o.frente, q])) : t), 0);
          if (!bom || nota > bom.nota + 1e-6) bom = { nota, x, y };
        }
        p.x = bom.x;
        p.y = bom.y;
      }
      postos[c] = p;
      r.push(p);
    });
    filas.push(postos);
  });
  return r;
}
/** o menos visto da turma: quanto dele aparece com todo mundo no lugar. O número diz 12, então dá pra contar 12 */
const menosVisto = (r) => Math.min(1, ...r.filter((p) => p.l !== 9).map((p) => aVista(p, r.filter((q) => q.l < p.l || (q.l === p.l && q.i > p.i)))));
/** o buraco da silhueta, em alturas de objeto: uma montanha sobe e desce uma vez só; duas torres com um vão no meio não */
function buraco(r) {
  const alt = Math.max(...r.map((p) => p.alt)),
    beira = (p) => (p.alt * prop(p.nome)) / 2,
    x0 = Math.min(...r.map((p) => p.x - beira(p))),
    x1 = Math.max(...r.map((p) => p.x + beira(p))),
    hs = [...Array(28)].map((_, i) => {
      const x = x0 + ((x1 - x0) * (i + 0.5)) / 28;
      return Math.max(0, ...r.map((p) => (Math.abs(x - p.x) < beira(p) ? p.alt * (1 - contorno(p.nome).topo[((x - p.x) / (2 * beira(p)) + 0.5) * COLUNAS | 0]) - p.y : 0)));
    });
  return Math.max(0, ...hs.map((h, i) => Math.min(Math.max(...hs.slice(0, i + 1)), Math.max(...hs.slice(i))) - h)) / alt;
}
/** a turma no meio da tábua: quem não coube atrás e ficou de pé na ponta puxava o conjunto pro lado, e o zoom encolhia tudo */
function noMeio(r) {
  const beiras = r.flatMap((p) => [p.x - (p.alt * prop(p.nome)) / 2, p.x + (p.alt * prop(p.nome)) / 2]),
    dx = (Math.min(...beiras) + Math.max(...beiras)) / 2;
  return r.map((p) => ({ ...p, x: p.x - dx }));
}
/**
 * Das arrumações possíveis, a que fica maior na tela sem ninguém sumir e sem buraco no meio. Monta pelo menos as três mais promissoras;
 * se nenhuma for limpa, segue tentando, e depois troca a ordem da turma. No fim, a que perde menos.
 */
function aQueMostraTodos(opcoes, montar, tamanho = (r, o) => o.e) {
  let bom = null,
    feitas = 0;
  opcoes.sort((a, b) => b.e - a.e);
  for (let v = 0; v < 2; v++)
    for (const o of opcoes.slice(0, v ? 3 : 5)) {
      const r = montar(o, v),
        ve = menosVisto(r),
        vao = Math.max(0, buraco(r) - 0.55),
        nota = tamanho(r, o) * Math.min(1, 0.28 + ve * 2) * (1 - Math.min(0.4, vao * 0.3));
      if (!bom || nota > bom.nota) bom = { nota, r, o, limpa: ve >= 0.36 && !vao };
      if (++feitas >= 3 && bom.limpa) return bom;
    }
  return bom;
}
const PILHAS = new Map();
/** sobe = quanto cada fileira pode subir, em alturas de objeto. escala1 = o tamanho do primeiro, quando ele é a desculpa (o pãozinho que virou oito sacolas) */
function monte(itens, alt, sobe, zona, escala1 = 1, aperto = 0.07) {
  const chave = [itens.join(), alt.toFixed(2), sobe, zona.w.toFixed(1), zona.h.toFixed(1), escala1, aperto].join('|');
  if (PILHAS.has(chave)) return PILHAS.get(chave);
  const temDesculpa = escala1 !== 1,
    xs = temDesculpa ? itens.slice(1) : itens;
  const opcoes = [];
  for (const ls of fileiras(xs.length)) {
    const grupos = repartir(xs, ls, temDesculpa),
      w = Math.max(
        ...grupos.map((g) => {
          const ws = g.map((x) => prop(x) * porteDe(x));
          return ws.reduce((s, v) => s + v, 0) * (1 - aperto * (1 - 1 / ws.length));
        })
      ),
      h = 1 + (ls.length - 1) * sobe * 0.85;
    const gosto = (1 + 0.05 * ls.length) * Math.pow(0.9, repetidas(ls)); // mais alta que larga, e cada fileira menor que a de baixo
    opcoes.push({ e: Math.min(zona.w / w, zona.h / h) * gosto, gosto, ls, grupos });
  }
  const { r } = aQueMostraTodos(opcoes, ({ ls, grupos }, v) => {
    const turma = noMeio(empilhar(v ? repartir([...xs.slice(v), ...xs.slice(0, v)], ls, temDesculpa) : grupos, alt, sobe, aperto));
    if (!temDesculpa) return turma;
    const miudo = { i: 0, nome: itens[0], l: -1, x: 0, y: alt * 0.025, alt: alt * escala1, giro: 0 }, // na frente de todos, sem ocupar vaga na fileira
      caras = turma.filter((p) => !p.l && ROSTO[p.nome]),
      tapa = (x) => caras.reduce((t, p) => t + 1 - aVista(p, [{ ...miudo, x }], ROSTO[p.nome]), 0) * 3 + Math.abs(x) / alt;
    if (caras.length) for (let d = 1; d <= 10; d++) [-d, d].forEach((s) => tapa(s * 0.05 * alt) < tapa(miudo.x) - 1e-6 && (miudo.x = s * 0.05 * alt)); // e chega pro lado se parar na frente de um rosto
    return [miudo, ...turma.map((p) => ({ ...p, i: p.i + 1 }))];
  }, (r, o) => {
    const c = caixaDe(r);
    return Math.min(zona.w / c.w, zona.h / c.h) * alt * o.gosto; // o tamanho de verdade, já com o zoom da tela
  });
  if (PILHAS.size > 80) PILHAS.clear();
  PILHAS.set(chave, r);
  return r;
}
function torre(itens, larg, encaixe) {
  let y = 0;
  return itens.map((nome, i) => {
    const alt = larg / prop(nome);
    const p = { i, nome, l: 0, x: (sorte('t' + i + nome) - 0.5) * larg * 0.13, y: -y, alt, giro: (sorte(i + 'g') - 0.5) * 0.035 };
    y += alt * encaixe;
    return p;
  });
}
/** O grande atrás (ou dois, lado a lado) e os miúdos na frente, 1 por gasto: o grande não conta. Com poucos, eles ficam dos lados e o meio respira. */
function redor(grandes, itens, n, zona, { sobe = 0.5, porte = 0.36, teto = 0.44, aperto = 0.07, emFila = false }) {
  // porte = tamanho máximo do miúdo; teto = até onde a turma da frente sobe: a cara do bicho e a janela da casa ficam à vista. Os dois em alturas do grande
  const chave = ['redor', grandes.join('+'), itens.join(), n, zona.w.toFixed(1), zona.h.toFixed(1), sobe, porte, teto, aperto].join('|');
  if (PILHAS.has(chave)) return PILHAS.get(chave);
  const larg = grandes.reduce((t, x) => t + prop(x), 0),
    a = Math.min(zona.h * 0.82, (zona.w * (grandes.length > 1 ? 0.86 : 0.78)) / larg);
  let x0 = (-larg * a) / 2;
  const fundo = grandes.map((nome, i) => {
    const p = { i, nome, l: 9, x: x0 + (prop(nome) * a) / 2, y: 0, alt: a, giro: 0 };
    x0 += prop(nome) * a;
    return p;
  });
  const opcoes = [];
  const testa = (ls) => {
    const grupos = repartir(gira(itens, n), ls, false),
      w = Math.max(...grupos.map((g) => g.reduce((t, x) => t + prop(x) * porteDe(x), 0) * (1 - aperto * (1 - 1 / g.length)))),
      maior = Math.max(...grupos[0].map(porteDe));
    const u = Math.min(a * porte, zona.w / w, (a * teto) / (maior + (ls.length - 1) * sobe * maior * 0.8));
    opcoes.push({ e: u * (1 - 0.04 * ls.length), u, ls, grupos, w: w * u });
  };
  for (let f = Math.min(8, n); f > 0; f--) {
    // 1, 2 ou 3 fileiras, cada uma com menos que a da frente
    if (f === n) testa([n]);
    for (let g = Math.min(f - 1, n - f); g > 0; g--) {
      if (f + g === n) testa([f, g]);
      else if (n - f - g < g) testa([f, g, n - f - g]);
    }
  }
  const { r: turma, o: bom } = aQueMostraTodos(opcoes, (o, v) => noMeio(empilhar(v ? repartir(gira(itens, n + v).slice(v), o.ls, false) : o.grupos, o.u, sobe, aperto, emFila)));
  if (bom.grupos.length === 1) {
    // sobrou largura? metade pra cada lado
    const vao = Math.min(zona.w - bom.w, larg * a * 0.5),
      metade = Math.ceil(n / 2),
      deLado = turma.slice().sort((p, q) => p.x - q.x);
    if (vao > 0) deLado.forEach((p, i) => (p.x += (i < metade ? -1 : 1) * (vao / 2)));
  }
  const r = [...fundo, ...turma.map((p) => ({ ...p, i: p.i + fundo.length }))];
  if (PILHAS.size > 80) PILHAS.clear();
  PILHAS.set(chave, r);
  return r;
}
const caixaDe = (ps) => {
  let x1 = 0,
    y0 = 0;
  ps.forEach((p) => {
    const w = p.alt * prop(p.nome);
    x1 = Math.max(x1, Math.abs(p.x) + w / 2);
    y0 = Math.min(y0, p.y - p.alt);
  });
  return { w: x1 * 2, h: -y0 };
};
// a hora em que cada um é solto: o primeiro respira, os outros vêm cada vez mais rápido (a piada mora aqui)
function horas(n, ini = 0.5, total = 2.6) {
  if (n <= 1) return [ini];
  const pesos = [];
  for (let i = 1; i < n; i++) pesos.push(Math.max(0.14, Math.pow(0.8, i - 1)));
  const s = pesos.reduce((a, b) => a + b, 0);
  const dur = Math.min(total, 0.62 * (n - 1));
  const r = [ini];
  pesos.forEach((p) => r.push(r[r.length - 1] + (p / s) * dur));
  return r;
}
// a câmera abre conforme a pilha cresce
function zoomDe(ps, hs, t, zona) {
  const fit = ps.map((_, i) => {
    const c = caixaDe(ps.slice(0, i + 1));
    return Math.min(1, zona.w / c.w, zona.h / c.h);
  });
  let z = fit[0];
  for (let i = 1; i < ps.length; i++) if (fit[i] < fit[i - 1]) z = mist(z, fit[i], suave((t - hs[i] + 0.14) / 0.42));
  return z;
}
function selo(ctx, M, xDir, y, z = 1) {
  const e = obj('etiqueta');
  if (!e) return;
  const a = 27 * M.k * z,
    w = a * prop('etiqueta'),
    x = xDir - w,
    yy = y + 9 * M.k * z;
  if (e.sombra) {
    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.drawImage(e.sombra.c, x - w * e.sombra.sobraX + 1.5, yy - a * e.sombra.sobraY + 3, w * (1 + 2 * e.sombra.sobraX), a * (1 + 2 * e.sombra.sobraY));
    ctx.restore();
  }
  ctx.drawImage(e.img, x, yy, w, a);
}
function madeira(ctx, M, z = 1, x = -30, larg = M.W + 60) {
  tabua(ctx, x, M.chao, larg, M.k * mist(1, z, 0.75));
  etiqueta(ctx, M, z);
}
function etiqueta(ctx, M, z) {
  if (M.formato === 'papel') return;
  selo(ctx, M, M.W - M.mx, M.chao, mist(1, z, 0.45));
}
function cair(ctx, M, ps, hs, t, z, cx, balanco, enfeite) {
  const fim = hs[hs.length - 1] + QUEDA,
    v = t - fim;
  const meneio = balanco && v > 0 ? 0.03 * Math.sin(v * 6.5) * Math.exp(-1.5 * v) * lim(ps.length / 5, 0.25, 1.3) : 0;
  const vivos = [];
  ps.forEach((p, i) => {
    const u = t - hs[i];
    if (u >= 0) vivos.push([p, pelucia(u, (M.chao + 80) / z), i]);
  });
  ctx.save();
  ctx.translate(cx, M.chao);
  ctx.scale(z, z);
  vivos
    .sort((a, b) => b[0].l - a[0].l || a[2] - b[2])
    .forEach(([p, f, i]) => {
      let { dy, sx, sy } = f;
      for (let j = i + 1; j < ps.length; j++) {
        const u = t - hs[j] - QUEDA;
        if (balanco) {
          if (u > 0 && u < 0.8) {
            const e = 0.05 * Math.exp(-8 * u) * Math.cos(u * 20);
            sy -= e;
            sx += e * 0.5;
          }
        } else dy += tranco(u) * 0.8;
      }
      const nivel = i / Math.max(1, ps.length - 1),
        desvio = Math.sin(meneio) * -p.y * nivel;
      pousa(ctx, p.nome, p.x + desvio, p.y, p.alt, { dy, sx, sy, giro: (p.giro || 0) + meneio * nivel, contato: p.y >= 0 ? 1 : 0.3, sombra: balanco ? 0.75 : 1 });
      if (enfeite) enfeite(p, t - hs[i] - QUEDA, dy);
    });
  ctx.restore();
  return hs.filter((h) => t >= h + QUEDA * 0.92).length;
}
const existe = (xs) => xs.filter((x) => CATALOGO[x]); // o que ainda não tem figura fica de fora sem quebrar a pilha
const comDesculpa = (itens, c) => {
  // [itens, escala do primeiro]: a desculpa cai primeiro, pequena; o resto é a prova
  const p = c.primeiro;
  return p && CATALOGO[p[0]] && itens.length > 2 ? [[p[0], ...itens.slice(0, -1)], p[1]] : [itens, 1];
};
const conta = (caidos, sprites, n) => (caidos >= sprites ? n : Math.max(caidos ? 1 : 0, Math.round((caidos / sprites) * n)));

// ---------------------------------------------------------------- frases e números
const pl = (n, um, varios) => `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;
const gira = (nomes, n) => [...Array(n)].map((_, i) => nomes[i % nomes.length]);
// A frase é a desculpa que todo mundo já deu; a pilha é a prova. Embaixo vai o fato, sem brincadeira.
// `nome` entra na frase do resumo: "Meu dezembro teve delivery, boleto pago e academia usada."
export const CATEGORIAS = {
  mercado: {
    nome: 'mercado',
    parede: 'ceu',
    jeito: 'monte',
    itens: (m) => existe(m.mesIdx === 11 ? ['sacola1', 'panetone', 'sacola2', 'sacola3', 'sacola4'] : ['sacola1', 'sacola2', 'sacola3', 'sacola4']), // em dezembro vem um panetone junto
    primeiro: ['pao', 0.42],
    aperto: 0.13,
    frases: ['Só fui comprar *um pão.*', 'Era só *um item.*', 'Fui rapidinho *no mercado.*'],
    linha: (n, m) => `${pl(n, 'compra', 'compras')} no mercado em ${m}`,
  },
  delivery: {
    nome: 'delivery',
    parede: 'manteiga',
    jeito: 'torre',
    itens: ['pizza1', 'pizza2', 'pizza3'],
    topo: 'pizza_topo',
    frases: ['Amanhã *eu cozinho.*', 'Cozinhar? *Hoje não.*', 'O entregador *já é de casa.*'],
    linha: (n, m) => `${pl(n, 'pedido', 'pedidos')} de delivery em ${m}`,
  },
  presente: {
    nome: 'lembrancinha',
    parede: 'salvia',
    jeito: 'monte',
    itens: ['presente1', 'presente3', 'presente2', 'presente4'],
    primeiro: ['presente4', 0.46],
    aperto: 0.16,
    frases: (m) => ['Era só *uma lembrancinha.*', m.mesIdx === 11 ? 'O Papai Noel *fui eu.*' : 'Meu amor *vem embrulhado.*'],
    linha: (n, m) => `${pl(n, 'compra', 'compras')} de presente em ${m}`,
  },
  vestuario: {
    nome: 'roupa nova',
    parede: 'pessego',
    jeito: 'torre',
    itens: ['roupa1', 'roupa3', 'roupa2', 'roupa4'],
    frases: ['Eu não tinha *o que vestir.*', 'Eu juro que *precisava.*'],
    linha: (n, m) => `${pl(n, 'compra', 'compras')} de roupa em ${m}`,
  },
  beleza: {
    nome: 'autocuidado',
    parede: 'lilas',
    jeito: 'monte',
    sobe: 0.4,
    itens: ['esmalte', 'batom', 'perfume', 'creme'],
    frases: ['Isso é *autocuidado,* tá?', 'Ah, vai. *Eu mereço.*'],
    linha: (n, m) => `${pl(n, 'gasto', 'gastos')} com beleza em ${m}`, // salão e barbearia também caem aqui
  },
  restaurante: {
    nome: 'restaurante',
    parede: 'pessego',
    jeito: 'monte',
    itens: existe(['burger', 'pastel', 'lamen', 'coxinha', 'milkshake', 'batata']),
    primeiro: ['batata', 0.6],
    aperto: 0.2,
    frases: ['Só vou *beliscar.*', 'Nem tô com *tanta fome.*'],
    linha: (n, m) => `${pl(n, 'conta', 'contas')} de restaurante em ${m}`,
  },
  alimentacao: {
    nome: 'comida boa',
    parede: 'manteiga',
    jeito: 'monte',
    itens: CATALOGO.prato_feito ? existe(['prato_feito', 'pao_de_queijo', 'acai', 'coxinha']) : ['batata', 'burger', 'milkshake', 'lamen'],
    frases: ['Saco vazio *não para em pé.*', 'Barriga cheia, *coração em paz.*'], // padaria, açougue e hortifruti caem aqui: nada que soe culpa
    linha: (n, m) => `${pl(n, 'gasto', 'gastos')} com comida em ${m}`,
  },
  transporte: {
    nome: 'correria',
    parede: 'salvia',
    jeito: 'monte',
    itens: ['carro', 'onibus'],
    frases: ['Já tô *chegando.*', 'Tô saindo *de casa agora.*'],
    aperto: 0.24, // engarrafamento: um por cima do outro
    linha: (n, m) => `${pl(n, 'gasto', 'gastos')} de transporte em ${m}`,
  },
  combustivel: {
    nome: 'parada no posto',
    parede: 'ceu',
    jeito: 'redor',
    grande: 'carro',
    itens: ['bomba'],
    sobe: 0.66, // a carinha da bomba de trás passa por cima da bomba da frente
    porte: 0.56, // o carro é baixo e comprido: a bomba pode bater na janela
    teto: 0.68,
    aperto: 0.33, // a mangueira fica atrás da bomba seguinte
    emFila: true,
    frases: ['Ué, *eu enchi ontem.*', 'Completa, *por favor.*'],
    linha: (n, m) => `${pl(n, 'gasto', 'gastos')} com combustível em ${m}`,
  },
  lazer: {
    aperto: 0.16,
    nome: 'rolê',
    parede: 'lilas',
    jeito: 'monte',
    itens: existe(['pipoca', 'ingresso', 'globo', 'caixa_de_som']),
    frases: ['Hoje eu fico *em casa.*', 'Me chamou, *eu fui.*'],
    linha: (n, m) => `${pl(n, 'gasto', 'gastos')} com lazer em ${m}`,
  },
  pets: {
    nome: 'pet mimado',
    parede: 'pessego',
    jeito: (m) => (bichosDoGasto(m).length ? 'redor' : 'monte'), // o bicho no meio dos mimos; de outra espécie, só os potes
    grande: (m) => bichosDoGasto(m),
    itens: (m) => (bichosDoGasto(m).includes('cachorro') ? ['tigela', 'osso'] : ['tigela']),
    frases: ['Eu nem mimo *tanto assim.*', 'Quem manda aqui *não paga conta.*'],
    linha: (n, m) => `${pl(n, 'gasto', 'gastos')} com o pet em ${m}`,
  },
  casa: {
    nome: 'casa pra cuidar',
    parede: 'salvia',
    jeito: 'redor',
    grande: 'casinha',
    itens: existe(['abajur', 'filtro', 'planta3', 'canecas', 'planta2']),
    frases: ['Lar, *caro lar.*', 'Só vim dar *uma olhadinha.*'], // a 1ª serve pra almofada e pro aluguel: o extrato põe luz, água e condomínio aqui
    linha: (n, m) => `${pl(n, 'gasto', 'gastos')} com a casa em ${m}`,
  },
  viagem: {
    nome: 'viagem',
    parede: 'ceu',
    jeito: 'redor',
    grande: 'mala',
    itens: existe(['aviao', 'chinelo', 'passaporte', 'tenis']),
    frases: ['Fui ali, *já volto.*', 'Tô *sem sinal,* viu?'],
    linha: (n, m) => `${pl(n, 'gasto', 'gastos')} de viagem em ${m}`,
  },
  educacao: {
    nome: 'estudo',
    parede: 'ceu',
    jeito: 'redor',
    grande: 'capelo',
    itens: ['caderno', 'livro_frente', 'caderno', 'livro1'],
    frases: ['Não é gasto, *é investimento.*', 'Meu futuro *que me aguarde.*'],
    linha: (n, m) => `${pl(n, 'gasto', 'gastos')} com estudo em ${m}`,
  },
};
CATEGORIAS.entretenimento = CATEGORIAS.lazer;
/** os bichos que ela disse que tem e que existem em crochê: [], ['gato'], ['cachorro'] ou ['cachorro', 'gato'] */
const bichosDe = (m) => {
  const p = (m && m.pet) || {},
    es = p.especies || (p.especie ? [p.especie] : []);
  return ['cachorro', 'gato'].filter((x) => es.includes(x));
};
// no gasto valem todos os bichos da casa (`bichos`, da lista do app). Gastou com pet e nunca disse qual é: os dois
const bichosDoGasto = (m) => (m && m.bichos) || (m && m.pet ? bichosDe(m) : ['cachorro', 'gato']);
const itensDe = (cat, m) => {
  const c = CATEGORIAS[cat];
  return typeof c.itens === 'function' ? c.itens(m) : c.itens;
};
const jeitoDe = (c, m) => (typeof c.jeito === 'function' ? c.jeito(m) : c.jeito);
const grandesDe = (c, m) => (typeof c.grande === 'function' ? c.grande(m) : c.grande ? [c.grande] : []);
/** quantos objetos caem na tela da campeã: 1 por gasto, mais o grande de trás, que não conta */
const quedasDe = (m) => {
  const c = CATEGORIAS[campeaDe(m).categoria],
    s = Math.min(MAXIMO, campeaDe(m).vezes);
  return jeitoDe(c, m) === 'redor' ? s + grandesDe(c, m).length : s;
};

const nomeCurto = (s, n = 22) => {
  s = String(s || '')
    .replace(/[*\s]+/g, ' ')
    .trim();
  const ls = [...s];
  if (ls.length <= n) return s;
  const c = ls.slice(0, n - 1).join(''),
    i = ls[n - 1] === ' ' ? -1 : c.lastIndexOf(' '); // corta na palavra, e sem deixar um "de" pendurado
  return (
    (i > n * 0.35 ? c.slice(0, i) : c)
      .trim()
      .replace(/\s+(d[aeo]s?|e|a|o|as|os|com|sem|pra|pro|por|para|em|n[ao]s?|um|uma)$/i, '')
      .replace(/[\s,.;:–-]+$/, '') + '…'
  );
};
const comPonto = (s) => (/[…!?.]$/.test(s) ? s : s + '.');
const minusc = (s) => (/^[A-ZÀ-Ý][a-zà-ÿ]+(?![A-Za-zÀ-ÿ])/.test(s) ? s[0].toLowerCase() + s.slice(1) : s); // "NoSpend" fica como ela escreveu

// cada tela: quando existe (n > 0), como chama, como desenha
const T = {};
const zonaDe = (M, yTexto) => ({ w: M.W - 2 * M.mx * 0.8, h: Math.max(120, M.chao - yTexto - 26 * M.k) });
const Y_LINHA = (M, y) => y + 11 * M.k;
function cabeca(ctx, M, d, tela, est, t, cor = TINTA) {
  // a frase no alto; devolve onde acaba
  if (M.formato === 'papel') return M.topo;
  const c = composicao(ctx, textosDe(d, tela, est).frase, M.larg, M.H * (T[tela].altoFrase || 0.24), 46 * M.k, T[tela].linhasFrase || 3, !!T[tela].lista);
  M.porCima.push(() => pintarFrase(ctx, c, M.mx, M.topo, cor, t));
  return M.topo + c.alt;
}
const letraDaLinha = (s) => `600 ${s}px Inter, system-ui, sans-serif`;
function comporLinha(ctx, M, texto) {
  // cabe em 1 linha, ou parte no " · " em 2
  const larg = M.W - 2 * M.mx,
    noCelular = M.formato === 'tela', // ali se lê de verdade: nunca menor que 12 px (11, já partida em duas)
    tam = noCelular ? Math.max(12, 18 * M.k) : 18 * M.k,
    chave = `linha|${texto}|${larg.toFixed(1)}|${tam.toFixed(2)}|${noCelular ? 1 : 0}`;
  if (COMPOSTOS.has(chave)) return COMPOSTOS.get(chave);
  const mede = (x, s) => {
      ctx.font = letraDaLinha(s);
      return ctx.measureText(x).width;
    },
    encolhe = (ls, min) => {
      let s = tam;
      while (s > min && ls.some((l) => mede(l, s) > larg)) s -= 0.5;
      return s;
    };
  let ls = [texto],
    s = encolhe(ls, noCelular ? Math.max(12, 13.5 * M.k) : 13.5 * M.k);
  const ps = texto.split(' · ');
  if (mede(texto, s) > larg && ps.length > 1) {
    const meio = Math.ceil(ps.length / 2);
    ls = [ps.slice(0, meio).join(' · '), ps.slice(meio).join(' · ')];
  }
  s = encolhe(ls, noCelular ? 11 : 10);
  if (ls.some((l) => mede(l, s) > larg)) {
    s = Math.min(tam, 13);
    const p = [''];
    ls.join(' · ').split(' ').forEach((w) => {
      const j = p[p.length - 1] ? p[p.length - 1] + ' ' + w : w;
      if (p[p.length - 1] && mede(j, s) > larg) p.push(w);
      else p[p.length - 1] = j;
    });
    ls = p;
  } // tela estreitinha: quebra na palavra
  const c = { ls, s, alt: tam * 1.5 + (ls.length - 1) * s * 1.35 };
  COMPOSTOS.set(chave, c);
  return c;
}
function linhaDe(ctx, M, texto, y, t, cor = TINTA, forca = 1) {
  // a prova, miudinha
  if (!texto || M.formato === 'papel') return;
  const v = sai(t / 0.3);
  if (v <= 0) return;
  const c = comporLinha(ctx, M, texto);
  M.porCima.push(() => {
    ctx.save();
    ctx.globalAlpha = v * 0.82 * forca;
    ctx.fillStyle = cor;
    ctx.font = letraDaLinha(c.s);
    ctx.textBaseline = 'alphabetic';
    c.ls.forEach((l, i) => ctx.fillText(l, M.mx, y + 18 * M.k * 1.05 + i * c.s * 1.35));
    ctx.restore();
  });
}

// ---- quem usou pouco: as mesmas telas, com 1 registro já valendo. A frase é a piada; a linha é o fato, do tamanho que ele tem
const minimo = (m, n) => (m.poucoUso ? 1 : n);
/** a categoria que mais apareceu; no pouco uso a primeira da lista já serve (a linha só diz quantas vezes, nunca "a maior") */
const campeaDe = (m) => m.campea || (m.poucoUso && m.categorias && m.categorias.find((c) => CATEGORIAS[c.categoria])) || null;

// ---- a campeã do mês: a piada que cresce
T.campea = {
  area: 'dinheiro',
  n: (m) => (campeaDe(m) ? campeaDe(m).vezes : 0),
  parede: (m) => CATEGORIAS[campeaDe(m).categoria].parede,
  imagens: (m) => {
    const c = CATEGORIAS[campeaDe(m).categoria];
    return [...itensDe(campeaDe(m).categoria, m), c.topo, ...grandesDe(c, m), c.primeiro && CATALOGO[c.primeiro[0]] && c.primeiro[0]].filter(Boolean);
  },
  frases: (m) => {
    const f = CATEGORIAS[campeaDe(m).categoria].frases;
    return typeof f === 'function' ? f(m) : f;
  },
  linha: (m, k) => CATEGORIAS[campeaDe(m).categoria].linha(k == null ? campeaDe(m).vezes : k, m.mes),
  dur: (m) => T.campea.batidas(m).slice(-1)[0] + 2.2,
  batidas: (m) => horas(quedasDe(m)),
  desenha(ctx, M, d, est, t) {
    const m = d.mes,
      c = CATEGORIAS[campeaDe(m).categoria],
      n = campeaDe(m).vezes,
      s = Math.min(MAXIMO, n),
      jeito = jeitoDe(c, m),
      fundo = jeito === 'redor' ? grandesDe(c, m) : [];
    let [itens, escala1] = comDesculpa(gira(itensDe(campeaDe(m).categoria, m), s), c);
    if (c.topo && s > 1) itens[s - 1] = c.topo;
    const y = cabeca(ctx, M, d, 'campea', est, t),
      z0 = zonaDe(M, Y_LINHA(M, y) + 24 * M.k),
      hs = horas(quedasDe(m));
    const alt = Math.min(z0.h * 0.62, 210 * M.k);
    const ps =
      jeito === 'redor'
        ? redor(fundo, itensDe(campeaDe(m).categoria, m), s, z0, c)
        : jeito === 'torre'
        ? torre(itens, Math.min(z0.w * 0.74, 250 * M.k), c.topo ? 0.6 : 0.7)
        : monte(itens, alt, c.sobe || 0.5, z0, escala1, c.aperto);
    const z = zoomDe(ps, hs, t, z0);
    madeira(ctx, M, z);
    const k = cair(ctx, M, ps, hs, t, z, M.W / 2, jeito === 'torre') - fundo.length; // quantos gastos já caíram
    linhaDe(ctx, M, k > 0 ? T.campea.linha(m, conta(k, s, n)) : '', Y_LINHA(M, y), t - hs[fundo.length] - QUEDA);
  },
};
const tudoPago = (m) => m.contas && m.contas.pagas === m.contas.total && m.contas.total >= 3;
// ---- contas pagas: cada boleto cai e ganha o selo
T.contas = {
  area: 'dinheiro',
  n: (m) => (m.contas ? m.contas.pagas : 0),
  parede: () => 'pessego',
  imagens: () => ['boleto1', 'boleto2', 'certo'],
  frases: (m) => (tudoPago(m) ? ['Livre até o *próximo boleto.*', `${maiuscula(m.mes)} *tá pago.*`] : ['Um boleto *de cada vez.*', 'Paguei e *nem doeu.*']),
  linha: (m, k) => `${pl(k == null ? m.contas.pagas : k, 'conta paga', 'contas pagas')} em ${m.mes}`,
  dur: (m) => T.contas.batidas(m).slice(-1)[0] + 2.5,
  batidas: (m) => horas(Math.min(MAXIMO, m.contas.pagas)),
  desenha(ctx, M, d, est, t) {
    const m = d.mes,
      n = m.contas.pagas,
      s = Math.min(MAXIMO, n),
      y = cabeca(ctx, M, d, 'contas', est, t),
      z0 = zonaDe(M, Y_LINHA(M, y) + 24 * M.k),
      hs = horas(s);
    const alt = Math.min(z0.h * 0.66, 210 * M.k);
    const ps = monte(gira(['boleto1', 'boleto2'], s), alt, 0.46, z0),
      z = zoomDe(ps, hs, t, z0);
    madeira(ctx, M, z);
    const k = cair(ctx, M, ps, hs, t, z, M.W / 2, false, (p, u0, dy) => {
      const u = u0 - 0.16;
      if (u <= 0) return;
      const e = salto(u / 0.28),
        a = p.alt * 0.4,
        atras = p.l > 0,
        o = obj('certo');
      if (!o) return; // nos de trás o selo sobe pra parte que aparece
      ctx.save();
      ctx.translate(p.x + p.alt * (atras ? 0.24 : 0.2), p.y + dy - p.alt * (atras ? 0.84 : 0.3));
      ctx.rotate(-0.12 + p.giro);
      ctx.scale(mist(1.9, 1, e), mist(1.9, 1, e));
      ctx.globalAlpha = lim(u / 0.08);
      if (o.sombra) {
        ctx.save();
        ctx.globalAlpha *= 0.3;
        ctx.drawImage(o.sombra.c, -a / 2 + a * 0.03, -a / 2 + a * 0.05, a * 1.1, a * 1.1);
        ctx.restore();
      }
      ctx.drawImage(o.img, -a / 2, -a / 2, a, (a * o.h) / o.w);
      ctx.restore();
    });
    linhaDe(ctx, M, k ? T.contas.linha(m, conta(k, s, n)) : '', Y_LINHA(M, y), t - hs[0] - QUEDA);
  },
};
// ---- no azul: o porquinho ganha os óculos
T.azul = {
  area: 'dinheiro',
  n: (m) => (m.financas && m.financas.fechouNoAzul ? 1 : 0),
  parede: () => 'ceu',
  imagens: () => ['porquinho', 'oculos', 'moedas', 'moeda'],
  frases: (m) => [`Sobrou dinheiro. *Em ${m.mes}.*`, `${maiuscula(m.mes)} acabou *antes do meu dinheiro.*`],
  linha: (m) => {
    const s = m.financas.mesesSeguidosNoAzul;
    return s >= 2 ? `${s} meses seguidos no azul` : `fechei ${m.mes} no azul`;
  },
  dur: () => 4.8,
  batidas: () => [0.45, 1.0, 1.25, 1.45, 2.4],
  desenha(ctx, M, d, est, t) {
    const y = cabeca(ctx, M, d, 'azul', est, t),
      z0 = zonaDe(M, Y_LINHA(M, y) + 24 * M.k),
      a = Math.min(z0.h * 0.86, 270 * M.k);
    madeira(ctx, M);
    const ps = [
        { i: 0, nome: 'porquinho', l: 0, x: 0, y: 0, alt: a, giro: 0 },
        { i: 1, nome: 'moedas', l: 0, x: -a * 0.56, y: 0, alt: a * 0.34, giro: 0 },
        { i: 2, nome: 'moedas', l: 0, x: a * 0.56, y: 0, alt: a * 0.28, giro: 0 },
        { i: 3, nome: 'moeda', l: 0, x: a * 0.4, y: 0, alt: a * 0.19, giro: -0.1 },
      ],
      hs = [0.45, 1.0, 1.25, 1.45];
    cair(ctx, M, ps, hs, t, 1, M.W / 2, false);
    const u = t - 1.75;
    if (u > 0) {
      const p = lim(u / 0.85),
        v = 1 - Math.pow(1 - p, 2.2),
        yAlvo = M.chao - a * 0.535,
        e = 0.1 * Math.exp(-7 * Math.max(0, u - 0.85)) * Math.cos((u - 0.85) * 22) * (u > 0.85 ? 1 : 0);
      const o = obj('oculos'),
        w = a * prop('porquinho') * 0.74,
        h = w / prop('oculos');
      if (o) {
        const surge = sai(u / 0.16);
        ctx.save();
        ctx.globalAlpha = surge;
        ctx.translate(M.W / 2, mist(Math.min(yAlvo, Y_LINHA(M, y) + 24 * M.k + h * 0.7), yAlvo, v)); // surge já embaixo da linha pequena: nunca passa atrás das letras
        ctx.rotate(mist(-0.5, 0, v));
        ctx.scale(1 + e * 0.4, 1 - e);
        if (o.sombra) {
          ctx.save();
          ctx.globalAlpha = 0.22 * v * surge;
          ctx.drawImage(o.sombra.c, -w / 2, -h / 2 + h * 0.12, w * 1.08, h * 1.15);
          ctx.restore();
        }
        ctx.drawImage(o.img, -w / 2, -h / 2, w, h);
        ctx.restore();
      }
    }
    linhaDe(ctx, M, T.azul.linha(d.mes), Y_LINHA(M, y), t - 0.55);
  },
};
// ---- o cartão que dormiu
T.semgastar = {
  area: 'dinheiro',
  n: (m) => (m.semGastar && m.semGastar.dias.length >= minimo(m, 3) ? m.semGastar.dias.length : 0),
  parede: () => 'lilas',
  imagens: () => ['cartao_dormindo'],
  frases: () => ['Shhh. *Meu cartão dormiu.*', 'Meu cartão *tirou folga.*'],
  linha: (m) => `${pl(m.semGastar.dias.length, 'dia', 'dias')} sem gastar nada em ${m.mes}`,
  dur: () => 4.6,
  batidas: () => [0.45],
  desenha(ctx, M, d, est, t) {
    const y = cabeca(ctx, M, d, 'semgastar', est, t),
      z0 = zonaDe(M, Y_LINHA(M, y) + 24 * M.k),
      a = Math.min(z0.h * 0.84, z0.w * 0.86, 300 * M.k);
    madeira(ctx, M);
    const u = t - 0.45;
    const f = pelucia(u, M.chao + 80);
    const resp = u > 1.2 && t < 4.4 ? Math.sin((u - 1.2) * 3) * 0.012 : 0;
    if (f) pousa(ctx, 'cartao_dormindo', M.W / 2, M.chao, a, { ...f, sy: f.sy + resp });
    for (let i = 0; i < 3; i++) {
      const v = t - 1.5 - i * 0.42;
      if (v <= 0) continue;
      const p = sai(v / 0.7),
        tam = (26 + i * 11) * M.k;
      ctx.save();
      ctx.globalAlpha = p * 0.8;
      ctx.fillStyle = '#7A5AA8';
      ctx.font = `italic 400 ${tam}px "Instrument Serif", Georgia, serif`;
      ctx.fillText('z', M.W / 2 + a * (0.3 + i * 0.1), M.chao - a * (0.86 + i * 0.085) - p * 8);
      ctx.restore();
    }
    linhaDe(ctx, M, T.semgastar.linha(d.mes), Y_LINHA(M, y), t - 0.9);
  },
};
// ---- hábito: a planta que cresce
const estagio = (n) => (n >= 20 ? 4 : n >= 12 ? 3 : n >= 6 ? 2 : 1);
/** no pouco uso a tela de antes pode ser o broto: aqui ele já cresce um tanto, pra não ser a mesma imagem duas vezes */
const estagioDe = (m) => Math.max(m.poucoUso ? 2 : 1, estagio(m.rotina.habitoCampeao.vezes));
T.habito = {
  area: 'habitos',
  n: (m) => (m.rotina && m.rotina.habitoCampeao && m.rotina.habitoCampeao.vezes >= minimo(m, 4) ? m.rotina.habitoCampeao.vezes : 0),
  parede: () => 'rosa',
  imagens: (m) => [1, 2, 3, 4].slice(0, estagioDe(m)).map((i) => 'planta' + i),
  // "Dessa vez eu não larguei" só com o hábito de pé boa parte do mês; com poucos dias, o broto fala por ele
  frases: (m) => {
    const n = m.rotina.habitoCampeao.vezes;
    if (n < 10) return ['Um pouquinho por dia *e brotou.*', 'Tá pequeno, *mas tá vivo.*'];
    return ['Dessa vez *eu não larguei.*', n >= 20 ? 'Um pouquinho por dia *e deu flor.*' : 'Um pouquinho por dia *e brotou.*']; // com 20 a planta já tem três flores
  },
  linha: (m, k, est) => {
    const h = m.rotina.habitoCampeao,
      n = k == null ? h.vezes : k;
    return est && est.esconderNome ? `${pl(n, 'dia', 'dias')} do meu hábito em ${m.mes}` : `${pl(n, 'dia', 'dias')} de ${minusc(nomeCurto(h.nome, 28))} em ${m.mes}`;
  },
  dur: () => 5,
  batidas: (m) => [0.45, 1.15, 1.85, 2.55].slice(0, estagioDe(m)),
  desenha(ctx, M, d, est, t) {
    const n = d.mes.rotina.habitoCampeao.vezes,
      E = estagioDe(d.mes),
      y = cabeca(ctx, M, d, 'habito', est, t),
      z0 = zonaDe(M, Y_LINHA(M, y) + 24 * M.k);
    madeira(ctx, M);
    const vaso = Math.min(z0.h * 0.4, 128 * M.k);
    const altura = [0, 1.62, 1.95, 2.35, 2.62]; // altura total em vasos: o vaso fica do mesmo tamanho e a planta sobe
    const cresce = [0.45, 1.15, 1.85, 2.55];
    let e = 1;
    for (let i = 2; i <= E; i++) if (t >= cresce[i - 1]) e = i;
    const u = t - cresce[e - 1];
    const a = Math.min(vaso * altura[e], z0.h);
    let f;
    if (e === 1) f = pelucia(u, M.chao + 80);
    else {
      const p = lim(u / 0.5),
        s = 0.16 * Math.exp(-6 * u) * Math.cos(u * 19);
      f = { dy: 0, sx: 1 + s * 0.5, sy: (1 - s) * mist(0.86, 1, sai(p * 1.6)) };
    }
    if (f) pousa(ctx, 'planta' + e, M.W / 2, M.chao, a, f);
    const pf = lim((t - cresce[0] - QUEDA) / Math.max(0.4, cresce[E - 1] - cresce[0]));
    linhaDe(ctx, M, T.habito.linha(d.mes, Math.max(1, Math.round(mist(1, n, pf))), est), Y_LINHA(M, y), t - 0.75);
  },
};
// ---- os outros: treino, água, leitura, sono, manhã, foco, pele, pet, estudo, momentos, voltei, começo
const pilhaSimples = (id, cfg) => {
  // vários objetos iguais caindo em monte, 1 por dia
  T[id] = {
    area: cfg.area,
    n: cfg.n,
    parede: () => cfg.parede,
    imagens: () => [...cfg.itens, ...(cfg.primeiro && CATALOGO[cfg.primeiro[0]] ? [cfg.primeiro[0]] : [])],
    frases: () => cfg.frases,
    linha: cfg.linha,
    dur: (m) => T[id].batidas(m).slice(-1)[0] + 2.2,
    batidas: (m) => horas(Math.min(MAXIMO, cfg.n(m))),
    desenha(ctx, M, d, est, t) {
      const m = d.mes,
        n = cfg.n(m),
        s = Math.min(MAXIMO, n),
        y = cabeca(ctx, M, d, id, est, t),
        z0 = zonaDe(M, Y_LINHA(M, y) + 24 * M.k),
        hs = horas(s);
      const alt = Math.min(z0.h * (cfg.alt || 0.5), (cfg.altMax || 150) * M.k);
      const [itens, escala1] = comDesculpa(gira(cfg.itens, s), cfg);
      const ps = monte(itens, alt, cfg.sobe || 0.55, z0, escala1, cfg.aperto),
        z = zoomDe(ps, hs, t, z0);
      madeira(ctx, M, z);
      const k = cair(ctx, M, ps, hs, t, z, M.W / 2, false);
      linhaDe(ctx, M, k ? cfg.linha(m, conta(k, s, n)) : '', Y_LINHA(M, y), t - hs[0] - QUEDA);
    },
  };
};
pilhaSimples('treino', {
  area: 'treino',
  n: (m) => (m.treino && m.treino.diasDeTreino >= minimo(m, 2) ? m.treino.diasDeTreino : 0),
  parede: 'manteiga',
  itens: ['halter_lilas', 'tenis', 'halter'], // um por dia: o par de halteres contava como dois
  frases: ['Sem vontade, *mas fui.*', 'Tá *pago.*'],
  alt: 0.46,
  altMax: 140,
  sobe: 0.6,
  aperto: 0.45, // são largos: um pouco por cima do outro, senão a pilha fica miudinha
  linha: (m, k) => `${pl(k == null ? m.treino.diasDeTreino : k, 'dia', 'dias')} de treino em ${m.mes}`,
});
pilhaSimples('skincare', {
  area: 'pele',
  n: (m) => (m.skincare && m.skincare.dias.length >= minimo(m, 4) ? m.skincare.dias.length : 0),
  parede: 'salvia',
  itens: existe(['creme', 'serum', 'locao', 'protetor']),
  primeiro: ['sabonete', 0.55],
  frases: ['Só lavo com *água e sabonete.*', 'Eu acordo assim, *juro.*'],
  alt: 0.6,
  altMax: 185,
  sobe: 0.5,
  linha: (m, k) => `${pl(k == null ? m.skincare.dias.length : k, 'dia', 'dias')} cuidando da pele em ${m.mes}`,
});
pilhaSimples('guardei', {
  area: 'dinheiro',
  n: (m) => (m.guardei && m.guardei.dias.length >= minimo(m, 2) ? m.guardei.dias.length : 0),
  parede: 'manteiga',
  itens: ['moedas'],
  frases: ['Esse aqui *ninguém mexe.*', 'Escondi esse dinheiro *de mim.*'],
  alt: 0.5,
  altMax: 155,
  sobe: 0.6,
  linha: (m, k) => `guardei dinheiro em ${dias(k == null ? m.guardei.dias.length : k)} de ${m.mes}`,
});
pilhaSimples('estudos', {
  area: 'estudos',
  n: (m) => (m.estudos && m.estudos.dias.length >= minimo(m, 3) ? m.estudos.dias.length : 0),
  parede: 'ceu',
  itens: ['caderno', 'capelo', 'livro_frente'],
  alt: 0.55,
  altMax: 170,
  frases: ['Hoje não posso, *tô estudando.*', 'Só uma pausa *de 5 minutos.*'],
  linha: (m, k) => `${pl(k == null ? m.estudos.dias.length : k, 'dia', 'dias')} de estudo em ${m.mes}`,
});

const heroi = (id, cfg) => {
  // um objeto só, grande, com um gesto próprio
  T[id] = {
    area: cfg.area,
    n: cfg.n,
    parede: () => cfg.parede,
    imagens: cfg.imagens,
    frases: cfg.frases,
    linha: cfg.linha,
    fato: cfg.fato,
    dur: () => cfg.dur || 4.6,
    batidas: (m) => (typeof cfg.batidas === 'function' ? cfg.batidas(m) : cfg.batidas || [0.45]),
    desenha(ctx, M, d, est, t) {
      const m = d.mes,
        cor = escura(cfg.parede) ? '#FBF1E2' : TINTA,
        y = cabeca(ctx, M, d, id, est, t, cor),
        z0 = zonaDe(M, Y_LINHA(M, y) + 24 * M.k);
      const nome = cfg.objeto(m),
        a = Math.min(z0.h * (cfg.alt || 0.8), (z0.w * 0.86) / (cfg.larg ? cfg.larg(m) : prop(nome) * 1.05), (cfg.altMax || 270) * M.k),
        dx = typeof cfg.dx === 'function' ? cfg.dx(m) : cfg.dx || 0;
      if (cfg.antes) cfg.antes(ctx, M, m, t, a, z0);
      madeira(ctx, M);
      const f = pelucia(t - 0.45, M.chao + 80);
      if (f) pousa(ctx, nome, M.W / 2 + dx * a, M.chao, a, cfg.gesto ? { ...f, giro: cfg.gesto(t) } : f);
      if (cfg.depois) cfg.depois(ctx, M, m, t, a, z0);
      linhaDe(ctx, M, cfg.linha(m, null, est), Y_LINHA(M, y), t - (cfg.tLinha || 0.9), cor);
    },
  };
};
const dias = (n) => pl(n, 'dia', 'dias');
heroi('agua', {
  area: 'agua',
  n: (m) => (m.agua && m.agua.diasNaMeta >= minimo(m, 3) ? m.agua.diasNaMeta : 0),
  parede: 'pessego',
  imagens: () => ['copo_peixe'],
  objeto: () => 'copo_peixe',
  frases: (m) => (m.agua.diasNaMeta >= 3 ? ['Bebi tanta água que *virei peixe.*', 'Já bebi água, *tá?*'] : ['Já bebi água, *tá?*']),
  alt: 0.74,
  altMax: 240,
  linha: (m) => `${dias(m.agua.diasNaMeta)} batendo a meta de água em ${m.mes}`,
  gesto: (t) => [1.4, 2.7].reduce((g, t0) => (t > t0 && t < t0 + 0.9 ? 0.045 * Math.sin((t - t0) * 17) * Math.exp(-3.2 * (t - t0)) : g), 0), // o peixe se mexe e o copo balança
});
heroi('sono', {
  area: 'sono',
  n: (m) => (m.sono && m.sono.noitesNaMeta.length >= minimo(m, 3) ? m.sono.noitesNaMeta.length : 0),
  parede: 'noite',
  imagens: () => ['lua', 'estrela'],
  objeto: () => 'lua',
  frases: () => ['Desculpa, *eu já tava dormindo.*', 'Hoje eu *durmo cedo.*'],
  alt: 0.72,
  altMax: 230,
  dur: 5,
  linha: (m) => `${pl(m.sono.noitesNaMeta.length, 'noite', 'noites')} na meta de sono em ${m.mes}`,
  antes(ctx, M, m, t, a, z0) {
    // uma estrela por noite, todas à vista: em cima da lua elas ficam curtas, dos lados descem mais
    const n = Math.min(MAXIMO, m.sono.noitesNaMeta.length),
      topo = M.chao - z0.h - 6,
      h = (n > 10 ? 25 : 30) * M.k,
      sobra = Math.max(h * 0.5, z0.h - a - h - 6 * M.k),
      fundo = Math.max(sobra, z0.h * 0.5 - h),
      fioClaro = ctx.createLinearGradient(0, topo, 0, topo + 44 * M.k);
    fioClaro.addColorStop(0, 'rgba(255,240,210,0)'); // o fio vem do escuro: nada nasce do nada
    fioClaro.addColorStop(1, 'rgba(255,240,210,.36)');
    const ordem = [...Array(n).keys()].sort((x, y) => sorte('noite' + x) - sorte('noite' + y)); // cada uma na sua coluna, acendendo salteado
    for (let i = 0; i < n; i++) {
      const c = ordem[i],
        x = M.W * (0.08 + (0.84 * (c + 0.5)) / n),
        daLua = Math.abs(x - M.W / 2) < (a * prop('lua')) / 2 + h * 0.6,
        comp = (daLua ? sobra : fundo) * [0.12, 0.62, 1][c % 3] + h * 0.16 * sorte('e' + c),
        u = t - 1.1 - i * 0.11;
      if (u <= 0) continue;
      const p = 1 - Math.exp(-4.2 * u) * Math.cos(u * 7),
        y = topo + 6 + comp * p;
      ctx.save();
      ctx.strokeStyle = fioClaro;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x, topo);
      ctx.lineTo(x, y + h * 0.12);
      ctx.stroke();
      ctx.restore();
      pousa(ctx, 'estrela', x, y + h, h, { contato: 0, sombra: 0, giro: Math.sin(i * 2.1) * 0.15, alfa: sai(u / 0.25) });
    }
  },
});
heroi('ritual', {
  area: 'manha',
  n: (m) => (m.ritual && m.ritual.manhas.length >= minimo(m, 3) ? m.ritual.manhas.length : 0),
  parede: 'manteiga',
  imagens: () => ['caneca', 'sol'],
  objeto: () => 'caneca',
  frases: () => ['Bom dia *só depois do café.*', 'Só mais *cinco minutinhos.*'],
  alt: 0.5,
  altMax: 170,
  linha: (m) => `${dias(m.ritual.manhas.length)} de ritual da manhã em ${m.mes}`, // o que o app sabe: em quais dias ela marcou algo do ritual
  antes(ctx, M, m, t, a) {
    const p = salto((t - 1.0) / 1.0),
      S = a * 1.55;
    if (t > 1) pousa(ctx, 'sol', M.W / 2, M.chao + S * (0.62 - 0.82 * p), S, { contato: 0, sombra: 0.4, giro: 0.12 * Math.sin(p * 3) });
  },
});
heroi('foco', {
  area: 'foco',
  n: (m) => {
    // em dias: "6 horas de foco" num mês inteiro dá vergonha, "9 dias" não
    const ds = m.foco ? Object.values(m.foco.minutosPorDia).filter((v) => v > 0) : [];
    return ds.length >= minimo(m, 3) && ds.reduce((a, b) => a + b, 0) >= minimo(m, 60) ? ds.length : 0;
  },
  parede: 'lilas',
  imagens: () => existe(['celular', 'recado']),
  objeto: () => 'celular',
  frases: () => ['Só vi sua mensagem *agora.*', 'Modo avião: *ligado.*'],
  alt: 0.6,
  altMax: 200,
  dur: 5,
  linha: (m) => `${dias(T.foco.n(m))} de foco em ${m.mes}`,
  depois(ctx, M, m, t, a, z0) {
    // o celular dorme e as mensagens vão chegando, uma por dia
    if (!CATALOGO.recado) return;
    const n = Math.min(10, T.foco.n(m)),
      h = a * 0.36,
      w = h * prop('recado');
    for (let i = 0; i < n; i++) {
      const lado = i % 2 ? 1 : -1,
        andar = i >> 1,
        f = pelucia(t - 1.15 - i * 0.24, M.chao);
      if (!f) continue;
      const x = M.W / 2 + lado * Math.min(a * (0.5 + 0.03 * (andar % 2)) + w * 0.42, z0.w / 2 - w / 2);
      pousa(ctx, 'recado', x, M.chao - andar * h * 0.86, h, { ...f, giro: lado * (andar % 2 ? 0.07 : -0.05), espelho: lado < 0, contato: andar ? 0.3 : 1 });
    }
  },
});
const doisBichos = (m) => bichosDe(m).length > 1,
  LARG_DOIS = prop('cachorro') + prop('gato') * 0.95;
heroi('pet', {
  area: 'pet',
  n: (m) => (m.pet && m.pet.dias.length >= minimo(m, 3) ? m.pet.dias.length : 0),
  parede: 'pessego',
  imagens: (m) => [...bichosDe(m), 'tigela'],
  objeto: (m) => bichosDe(m)[0] || 'tigela', // calopsita, peixe, coelho: só o pote
  frases: (m, est) => (m.pet.nome && !(est && est.esconderNome) ? [`Quem manda aqui? *${comPonto(nomeCurto(m.pet.nome, 22))}*`] : ['Quem manda aqui *não paga conta.*']),
  larg: (m) => (doisBichos(m) ? LARG_DOIS : prop(bichosDe(m)[0] || 'tigela') * (bichosDe(m).length ? 1.05 : 1.5)),
  dx: (m) => (doisBichos(m) ? prop('cachorro') / 2 - LARG_DOIS / 2 : bichosDe(m).length ? -0.12 : 0),
  batidas: (m) => (doisBichos(m) ? [0.45, 1.0, 1.6] : bichosDe(m).length ? [0.45, 1.2] : [0.45]),
  linha: (m) => `${dias(m.pet.dias.length)} de cuidado em ${m.mes}`, // o nome já está na frase de cima
  fato: (m) => `${dias(m.pet.dias.length)} cuidando do pet em ${m.mes}`, // na lista do resumo, sem a frase, falta dizer de quem
  depois(ctx, M, m, t, a) {
    const dois = doisBichos(m);
    if (!bichosDe(m).length) return;
    if (dois) {
      const f = pelucia(t - 1.0, M.chao + 80);
      if (f) pousa(ctx, 'gato', M.W / 2 + (LARG_DOIS / 2 - (prop('gato') * 0.95) / 2) * a, M.chao, a * 0.95, f);
    }
    const f = pelucia(t - (dois ? 1.6 : 1.2), M.chao);
    if (f) pousa(ctx, 'tigela', M.W / 2 + a * (dois ? 0.04 : 0.46), M.chao + 5 * M.k, a * (dois ? 0.24 : 0.3), f);
  },
});
heroi('momentos', {
  area: 'momentos',
  n: (m) => (m.momentos && m.momentos.vezes >= minimo(m, 2) ? m.momentos.vezes : 0),
  parede: 'rosa',
  imagens: () => ['canecas'],
  objeto: () => 'canecas',
  frases: () => ['Depois *eu te conto.*', 'O resto *eu conto pessoalmente.*'],
  alt: 0.56,
  altMax: 190,
  linha: (m) => `${pl(m.momentos.vezes, 'lembrança guardada', 'lembranças guardadas')} em ${m.mes}`,
});
// ---- livros: a capa de verdade costurada no livro de crochê (sem capa: o título na serifada)
const CAPAS = new Map();
function carregarCapa(url) {
  if (!url) return Promise.resolve(null);
  if (CAPAS.has(url)) return CAPAS.get(url).pronto;
  const e = { img: null };
  e.pronto = new Promise((ok) => {
    const i = new Image();
    i.crossOrigin = 'anonymous';
    const fim = setTimeout(() => ok(null), 2500);
    i.onload = () => {
      clearTimeout(fim);
      e.img = i;
      ok(e);
    };
    i.onerror = () => {
      clearTimeout(fim);
      ok(null);
    };
    i.src = url;
  });
  CAPAS.set(url, e);
  return e.pronto;
}
const PANO = ['#F6D9A8', '#CFE3C8', '#D9CDF2', '#F3C3CF'];
function livro(ctx, l, i, x, y, alt, o, esconder) {
  // desenha o livro de frente e costura a capa no retângulo creme
  if (!(alt > 8)) return;
  const larg = alt * prop('livro_frente');
  pousa(ctx, 'livro_frente', x, y, alt, o);
  const e = obj('livro_frente');
  if (!e) return;
  const { sx = 1, sy = 1, dy = 0, giro = 0 } = o;
  ctx.save();
  ctx.translate(x, y + dy);
  ctx.rotate(giro);
  ctx.scale(sx, sy);
  const x0 = -larg / 2 + larg * 0.215,
    y0 = -alt + alt * 0.15,
    w = larg * 0.665,
    h = alt * 0.775,
    r = w * 0.05;
  ctx.beginPath();
  ctx.moveTo(x0 + r, y0);
  ctx.arcTo(x0 + w, y0, x0 + w, y0 + h, r);
  ctx.arcTo(x0 + w, y0 + h, x0, y0 + h, r);
  ctx.arcTo(x0, y0 + h, x0, y0, r);
  ctx.arcTo(x0, y0, x0 + w, y0, r);
  ctx.closePath();
  ctx.save();
  ctx.clip();
  const c = !esconder && l.capa && CAPAS.get(l.capa) && CAPAS.get(l.capa).img;
  if (c) {
    const f = Math.max(w / c.width, h / c.height),
      cw = c.width * f,
      ch = c.height * f;
    ctx.drawImage(c, x0 + (w - cw) / 2, y0 + (h - ch) / 2, cw, ch);
    ctx.fillStyle = 'rgba(255,245,230,.08)';
    ctx.fillRect(x0, y0, w, h);
  } else {
    ctx.fillStyle = PANO[i % PANO.length];
    ctx.fillRect(x0, y0, w, h);
    const t = esconder ? '' : nomeCurto(l.titulo, 34);
    if (t) {
      const ps = t.split(' ').map((q) => ({ t: q, e: true }));
      let tam = h * 0.22,
        q;
      for (; tam > 5; tam -= 1) {
        q = quebrar(ctx, ps, tam, w * 0.84);
        if (q.cabe && q.ls.length * tam * 1.05 < h * 0.84) break;
      }
      ctx.fillStyle = TINTA;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.font = fonte(true, tam);
      ((q && q.ls) || []).forEach((ln, j) => ctx.fillText(ln.map((k) => ps[k].t).join(' '), x0 + w / 2, y0 + h / 2 - (q.ls.length * tam * 1.05) / 2 + tam * 0.86 + j * tam * 1.05));
      ctx.textAlign = 'left';
    } else {
      const co = obj('coracao');
      if (co) ctx.drawImage(co.img, x0 + w * 0.3, y0 + h * 0.32, w * 0.4, (w * 0.4) / prop('coracao'));
    }
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,248,235,.95)';
  ctx.lineWidth = Math.max(1.4, alt * 0.011);
  ctx.setLineDash([alt * 0.034, alt * 0.02]);
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();
}
T.leitura = {
  area: 'leitura',
  n: (m) => (m.leitura && m.leitura.livros.length ? m.leitura.livros.length : 0),
  parede: () => 'salvia',
  imagens: () => ['livro_frente', 'livro1', 'livro2', 'livro3', 'coracao'],
  frases: () => ['Só mais *um capítulo.*', 'Já vou *apagar a luz.*'],
  linha: (m, k) => `${pl(k == null ? m.leitura.livros.length : k, 'livro terminado', 'livros terminados')} em ${m.mes}`,
  dur: (m) => T.leitura.batidas(m).slice(-1)[0] + 2.6,
  batidas: (m) => horas(Math.min(7, m.leitura.livros.length)),
  desenha(ctx, M, d, est, t) {
    const m = d.mes,
      ls = m.leitura.livros,
      n = ls.length,
      de = n === 4 || n === 6 ? 2 : Math.min(3, n), // 4 e 6 livros: dois embaixo, senão os de fora ficam no ar
      pilha = Math.min(4, n - de),
      y = cabeca(ctx, M, d, 'leitura', est, t),
      z0 = zonaDe(M, Y_LINHA(M, y) + 24 * M.k);
    madeira(ctx, M);
    const hs = horas(de + pilha),
      VAI = 0.9, // cada livro em pé cobre só a costura do vizinho: o título aparece inteiro
      base2 = [null, [[0]], [[-1, 1]], [[-1, 1], [0]], [[-1, 1], [-1, 1]]][pilha] || [], // com mais de 3, os primeiros viram base deitada: 1, 2 lado a lado, ou duas fileiras
      andares = base2.length,
      deitado = andares ? Math.min((z0.w * (pilha === 1 ? 0.62 : 0.47)) / prop('livro1'), (z0.h * 0.36) / andares / 0.82) : 0,
      hp = deitado * 0.82;
    const altura = Math.min(
      (z0.h - andares * hp) * 0.94,
      de === 1 ? 300 * M.k : (z0.w * 1.04) / (prop('livro_frente') * (1 + (de - 1) * VAI)),
      andares ? (2.01 * deitado * prop('livro1')) / (prop('livro_frente') * (0.5 + (de - 1) * VAI)) : Infinity // os de fora passam no máximo 1/4 da base
    );
    const base = M.chao - andares * hp;
    let k = 0,
      i0 = 0;
    base2.forEach((fila, a) =>
      fila.forEach((lado) => {
        const i = i0++,
          f = pelucia(t - hs[i], M.chao);
        if (!f) return;
        k += t >= hs[i] + QUEDA * 0.9 ? 1 : 0;
        pousa(ctx, 'livro' + ((i % 3) + 1), M.W / 2 + lado * deitado * prop('livro1') * 0.505 + (a % 2 ? 5 : -4) * M.k * (lado ? 0 : 1), M.chao - a * hp, deitado, { ...f, contato: a ? 0.3 : 1 });
      })
    );
    const ordem = de === 3 ? [0, 2, 1] : [0, 1];
    ordem.slice(0, de).forEach((i) => {
      const q = pilha + i,
        f = pelucia(t - hs[q], M.chao);
      if (!f) return;
      k += t >= hs[q] + QUEDA * 0.9 ? 1 : 0;
      const passo = altura * prop('livro_frente') * VAI,
        x = M.W / 2 + (i - (de - 1) / 2) * passo;
      for (let j = q + 1; j < hs.length; j++) f.dy += tranco(t - hs[j] - QUEDA);
      livro(ctx, ls[n - de + i], i, x, base, altura * (de === 3 && i === 1 ? 1.06 : 1), { ...f, giro: de > 1 ? (i - (de - 1) / 2) * 0.05 : 0 }, est.esconderTitulos);
    });
    linhaDe(ctx, M, k ? T.leitura.linha(m, conta(k, de + pilha, n)) : '', Y_LINHA(M, y), t - hs[0] - QUEDA);
  },
};
heroi('broto', {
  area: 'comeco',
  n: (m) => (m.poucoUso ? 1 : 0),
  parede: 'rosa',
  imagens: () => ['planta1'],
  objeto: () => 'planta1',
  frases: () => ['Comecei. *Isso já conta.*', 'Todo começo *é pequenininho.*'],
  alt: 0.62,
  altMax: 210,
  linha: (m) => (m.dias && m.dias.length ? `primeira anotação de ${m.mes}: dia ${m.dias[0]}` : null),
});
heroi('voltei', {
  area: 'volta',
  n: (m) => (m.voltou ? 1 : 0),
  parede: 'salvia',
  imagens: () => ['regador', 'planta2'],
  objeto: () => 'planta2',
  frases: () => ['Sumi. *Mas voltei.*'],
  alt: 0.62,
  altMax: 210,
  dx: 0.16,
  linha: (m) => `de volta desde o dia ${m.voltou.dia}`,
  depois(ctx, M, m, t, a) {
    const f = pelucia(t - 1.1, M.chao);
    if (f) pousa(ctx, 'regador', M.W / 2 - a * 0.46, M.chao, a * 0.62, { ...f, giro: t > 1.7 ? 0.28 * suave((t - 1.7) / 0.4) * (1 - suave((t - 2.9) / 0.4)) : 0 });
  },
});

// ---- peça do perfil do CORE: um objeto sozinho na tábua, com o título que a peça mandar (`titulo`). Não entra no roteiro de ninguém
heroi('peca', {
  area: null,
  n: () => 0,
  parede: 'ceu',
  imagens: (m) => [m.peca],
  objeto: (m) => m.peca,
  frases: () => [''],
  alt: 0.62,
  altMax: 190,
  linha: () => null,
});

// ---------------------------------------------------------------- miniaturas (a prateleira cheia)
// devolve as peças do objeto em unidade 1 (altura do grupo = tam)
const so = (nome, tam) => ({ partes: [{ nome, x: 0, y: 0, alt: 1 }], w: prop(nome), tam });
const TAM_CAT = {
  mercado: 0.74,
  delivery: 0.4,
  presente: 0.62,
  vestuario: 0.44,
  beleza: 0.52,
  restaurante: 0.56,
  alimentacao: 0.56,
  transporte: 0.48,
  combustivel: 0.8,
  lazer: 0.66,
  entretenimento: 0.66,
  pets: 0.4,
  casa: 0.8,
  viagem: 0.94,
  educacao: 0.56,
};
const miniaturaDosBichos = (bs) => {
  // um, ou os dois lado a lado
  if (bs.length < 2) return so(bs[0], 0.82);
  const [a, b] = bs.map(prop),
    w = (a + b) * 0.94;
  return { partes: [{ nome: bs[0], x: a / 2 - w / 2, y: 0, alt: 1 }, { nome: bs[1], x: w / 2 - b / 2, y: 0, alt: 0.96 }], w, tam: 0.74 };
};
function miniatura(id, m) {
  if (id.startsWith('cat:')) {
    const cat = id.slice(4),
      c = CATEGORIAS[cat];
    if (cat === 'pets') return (m.bichos || m.pet) && bichosDoGasto(m).length ? miniaturaDosBichos(bichosDoGasto(m)) : so('tigela', 0.4);
    return so(c.grande || c.topo || itensDe(cat, m)[0], TAM_CAT[cat] || 0.6);
  }
  switch (id) {
    case 'campea': {
      const c = CATEGORIAS[m.campea.categoria],
        n = m.campea.vezes;
      if (c.grande) return miniatura('cat:' + m.campea.categoria, m);
      const s = n >= 10 ? 5 : n >= 6 ? 4 : 3,
        itens = itensDe(m.campea.categoria, m);
      if (c.jeito === 'torre') {
        const it = gira(itens, s);
        if (c.topo) it[s - 1] = c.topo;
        const ps = torre(it, 1, c.topo ? 0.6 : 0.7),
          cx = caixaDe(ps);
        return { partes: ps.map((p) => ({ nome: p.nome, x: p.x / cx.h, y: p.y / cx.h, alt: p.alt / cx.h, giro: p.giro })), w: cx.w / cx.h, tam: 0.62 + s * 0.09 };
      }
      const q = n >= 8 ? 3 : n >= 3 ? 2 : 1,
        ps = monte(gira(itens, q), 1, 0.45, { w: 2, h: 1.6 }),
        cx = caixaDe(ps);
      return {
        partes: ps.slice().sort((a, b) => b.l - a.l).map((p) => ({ nome: p.nome, x: p.x / cx.h, y: p.y / cx.h, alt: p.alt / cx.h, giro: p.giro })),
        w: cx.w / cx.h,
        tam: q === 3 ? 0.98 : 0.74,
      };
    }
    case 'contas':
      return {
        partes: [
          { nome: 'boleto1', x: 0, y: 0, alt: 1 },
          { nome: 'certo', x: 0.2, y: -0.12, alt: 0.42 },
        ],
        w: 0.86,
        tam: 0.66,
      };
    case 'azul':
      return {
        partes: [
          { nome: 'porquinho', x: 0, y: 0, alt: 1 },
          { nome: 'oculos', x: 0, y: -0.535 + (0.74 * prop('porquinho')) / prop('oculos') / 2, alt: (0.74 * prop('porquinho')) / prop('oculos') },
        ],
        w: prop('porquinho'),
        tam: 0.84,
      };
    case 'semgastar':
      return so('cartao_dormindo', 0.84);
    case 'guardei':
      return so('moedas', 0.46);
    case 'habito': {
      const e = m.rotina && m.rotina.habitoCampeao ? estagioDe(m) : 1;
      return so('planta' + e, [0, 0.62, 0.78, 0.92, 1.06][e]);
    }
    case 'treino':
      return so('halteres', 0.46);
    case 'agua':
      return so('copo_peixe', 0.66);
    case 'sono':
      return so('lua', 0.8);
    case 'ritual':
      return so('caneca', 0.52);
    case 'foco':
      return so('celular', 0.6);
    case 'skincare':
      return so('creme', 0.42);
    case 'estudos':
      return so('capelo', 0.5);
    case 'pet':
      return bichosDe(m).length ? miniaturaDosBichos(bichosDe(m)) : so('tigela', 0.4);
    case 'momentos':
      return so('canecas', 0.46);
    case 'leitura': {
      const q = Math.min(3, Math.max(1, m.leitura.livros.length)),
        h = 1 / prop('livro1');
      return {
        partes: [...Array(q)].map((_, i) => ({ nome: 'livro' + (i + 1), x: (i - 1) * 0.05, y: (-i * h * 0.86) / (q * h * 0.9), alt: h / (q * h * 0.9) })),
        w: 1 / (q * h * 0.9),
        tam: 0.17 * q,
      };
    }
    case 'voltei':
      return so('regador', 0.56);
    case 'broto':
      return so('planta1', 0.72);
    default:
      return null;
  }
}
let CUTUCAO = null; // onde o dedo bateu e há quanto tempo: é de lã, amassa e volta
function grupo(ctx, g, x, y, alt, f = {}) {
  let { dx = 0, dy = 0, sx = 1, sy = 1, alfa = 1 } = f;
  const c = CUTUCAO;
  if (c && Math.abs(c.x - x) < (g.w * alt) / 2 + 6 && c.y > y - alt - 8 && c.y < y + 8) {
    const a = 0.2 * Math.exp(-4.6 * c.u) * Math.cos(c.u * 17);
    sy *= 1 - a;
    sx *= 1 + a * 0.55;
  }
  ctx.save();
  ctx.translate(x + dx, y + dy);
  ctx.scale(sx, sy);
  g.partes.forEach((p, i) =>
    pousa(ctx, p.nome, p.x * alt, p.y * alt, p.alt * alt, { giro: p.giro || 0, contato: p.y === 0 ? lim(1 + dy / 30) : 0, sombra: i && p.nome === 'oculos' ? 0.5 : 1, alfa })
  );
  ctx.restore();
}
// ---------------------------------------------------------------- as prateleiras
const VAO = 46;
const centrado = (l) => {
  const r = [];
  l.slice()
    .sort((a, b) => b.g.tam - a.g.tam)
    .forEach((o, i) => (i % 2 ? r.push(o) : r.unshift(o)));
  return r;
};
const medirTabuas = (ls, larg, alto, k) => {
  const tam = ls.map((l) => Math.max(...l.map((o) => o.g.tam)));
  const A = Math.min(...ls.map((l) => larg / l.reduce((s, o) => s + o.g.w * o.g.tam * 0.95, 0)), (alto - (ls.length - 1) * VAO * k) / tam.reduce((s, v) => s + v, 0));
  return { ls, A, maxTam: tam };
};
function arrumar(gs, larg, alto, k) {
  // em 1, 2 ou 3 tábuas: testa todas as divisões e fica com a que deixa tudo maior
  const mede = (ls) => medirTabuas(ls, larg, alto, k);
  let bom = mede([gs]);
  const n = gs.length;
  if (n > 2)
    for (const p of n > 4 ? [2, 3] : [2])
      for (let c = 0; c < Math.pow(p, n); c++) {
        const ls = [...Array(p)].map(() => []);
        let x = c;
        for (let i = 0; i < n; i++) {
          ls[x % p].push(gs[i]);
          x = (x / p) | 0;
        }
        if (ls.some((l) => !l.length)) continue;
        const larguras = ls.map((l) => l.reduce((s, o) => s + o.g.w * o.g.tam, 0));
        if (larguras.some((v, i) => i && v < larguras[i - 1] - 0.02)) continue;
        const t = mede(ls);
        t.A *= p === 3 ? 0.94 : 1;
        if (t.A > bom.A * 1.03) bom = t;
      }
  return { ...bom, ls: bom.ls.map(centrado) };
}
function estante(M, gs, z0, teto = 250, fixa = null) {
  // onde fica cada coisa: as tábuas, de cima pra baixo, e o lugar de cada objeto
  const { ls, A: A0, maxTam } = fixa ? medirTabuas(fixa, z0.w, z0.h, M.k) : arrumar(gs, z0.w, z0.h, M.k),
    A = Math.min(A0, teto * M.k),
    ys = [];
  let y = M.chao;
  for (let i = ls.length - 1; i >= 0; i--) {
    ys[i] = y;
    y -= maxTam[i] * A + VAO * M.k;
  }
  const lugar = new Map(),
    tabuas = ls.map((l, i) => {
      const total = l.reduce((s, o) => s + o.g.w * o.g.tam * A * 0.95, 0),
        curta = gs.length <= 2 || ls.length > 1,
        larg = curta ? Math.min(M.W + 60, Math.max(total + 56 * M.k, M.W * 0.56)) : M.W + 60;
      let x = (M.W - total) / 2;
      l.forEach((o) => {
        const w = o.g.w * o.g.tam * A * 0.95;
        lugar.set(o.id, { x: x + w / 2, y: ys[i], alt: o.g.tam * A, andar: ls.length - 1 - i, g: o.g });
        x += w;
      });
      return { x: (M.W - larg) / 2, y: ys[i], larg };
    });
  return {
    tabuas,
    lugar,
    queda: ls
      .slice()
      .reverse()
      .flatMap((l) => l.map((o) => o.id)),
  };
}
const chaveDe = (M, z0, resto) => [M.W, M.H, M.k.toFixed(3), z0.w.toFixed(0), z0.h.toFixed(0), M.formato === 'papel' ? 1 : 0, resto].join('|');
const assinar = (ctx, M, xDir, y, z = 1) => {
  if (M.formato !== 'papel') selo(ctx, M, xDir, y, z);
}; // papel de parede sai sem marca
function encher(ctx, M, E, t, hs) {
  // os objetos caem, da tábua de baixo pra de cima
  E.tabuas.forEach((b) => tabua(ctx, b.x, b.y, b.larg, M.k));
  const u = E.tabuas[E.tabuas.length - 1];
  assinar(ctx, M, Math.min(M.W - M.mx, u.x + u.larg - 14 * M.k), u.y);
  [...E.lugar.entries()]
    .sort((a, b) => b[1].alt - a[1].alt)
    .forEach(([id, o]) => {
      const q = E.queda.indexOf(id),
        f = pelucia(t - hs[q], o.y + 60);
      if (!f) return;
      for (let j = q + 1; j < hs.length; j++) if (E.lugar.get(E.queda[j]).andar === o.andar) f.dy += tranco(t - hs[j] - QUEDA);
      grupo(ctx, o.g, o.x, o.y, o.alt, f);
    });
}

// ---------------------------------------------------------------- telas de lugar fixo
const maiuscula = (s) => s[0].toUpperCase() + s.slice(1);
const junta = (nomes) => {
  const xs = nomes.map((x) => x.replace(/ /g, '\u00A0'));
  return xs.length > 1 ? xs.slice(0, -1).join(', ') + ' e\u00A0' + xs[xs.length - 1] : xs[0] || '';
}; // cada item inteiro na linha
T.abertura = {
  parede: () => 'rosa',
  imagens: () => ['novelo'],
  frases: (m) => [`Seu ${m.mes} *virou crochê.*`],
  linha: () => 'feito com o que você anotou no CORE',
  dur: () => 2.6,
  batidas: () => [],
  desenha(ctx, M, d, est, t) {
    const y = cabeca(ctx, M, d, 'abertura', est, t),
      z0 = zonaDe(M, Y_LINHA(M, y) + 24 * M.k),
      a = Math.min(z0.h * 0.62, 210 * M.k);
    madeira(ctx, M);
    rolarNovelo(ctx, M, M.W * 0.56, a, t + 0.15);
    linhaDe(ctx, M, T.abertura.linha(d.mes), Y_LINHA(M, y), t - 0.45);
  },
};
function rolarNovelo(ctx, M, xFim, a, u) {
  // o novelo entra rolando e deixa o fio na tábua
  const p = sai(u / 1.7),
    x = mist(-a * 0.7, xFim, p),
    giro = (x - xFim) / (a * 0.5);
  fio(ctx, onda(-20, Math.max(-19, x - a * 0.1), M.chao - 3.5 * M.k, 1.5, 22), 6.5 * M.k, 1);
  const o = obj('novelo');
  if (!o) return;
  const w = a * prop('novelo');
  ctx.save();
  ctx.globalAlpha = 0.3;
  ctx.drawImage(contatoPronto(), x - w * 0.5, M.chao - w * 0.05, w, w * 0.1);
  ctx.restore();
  ctx.save();
  ctx.translate(x, M.chao - a * 0.48);
  ctx.rotate(giro);
  if (o.sombra) {
    ctx.save();
    ctx.globalAlpha = 0.18;
    ctx.drawImage(o.sombra.c, -w * 0.5, -a * 0.48, w * 1.14, a * 1.14);
    ctx.restore();
  }
  ctx.drawImage(o.img, -w * 0.44, -a * 0.52, w, a);
  ctx.restore();
}

// ---- o resumo: a prateleira cheia
const real = (v, centavos) => 'R$ ' + (centavos ? v : Math.round(v)).toLocaleString('pt-BR', centavos ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : {});
/** "Sobrou" só pra quem passa na regra do azul: com poucos gastos anotados, a conta diria uma sobra que não existe. */
export function linhaDeValores(m) {
  const v = m.valores;
  if (!v) return null;
  const sobra = v.sobrou != null && m.financas && m.financas.fechouNoAzul,
    miudo = [v.entrou, v.saiu, sobra ? v.sobrou : null].some((x) => x != null && Math.abs(x) > 0 && Math.abs(x) < 10), // R$ 0,30 nunca vira "R$ 0"
    fecha = sobra && !miudo && v.entrou != null && v.saiu != null && Math.abs(v.entrou - v.saiu - v.sobrou) < 0.01; // "Entrou 100 · Saiu 51 · Sobrou 49": a conta de quem lê fecha
  return (
    [
      v.entrou != null && `Entrou ${real(v.entrou, miudo)}`,
      v.saiu != null && `Saiu ${real(v.saiu, miudo)}`,
      sobra && `Sobrou ${real(fecha ? Math.round(v.entrou) - Math.round(v.saiu) : v.sobrou, miudo)}`,
    ]
      .filter(Boolean)
      .join(' · ') || null
  );
}
const NOMES = {
  contas: 'boleto pago',
  azul: 'dinheiro sobrando',
  semgastar: 'cartão dormindo',
  guardei: 'dinheiro guardado',
  habito: 'constância',
  treino: 'treino feito',
  agua: 'hidratação',
  sono: 'sono em dia',
  ritual: 'manhã caprichada',
  foco: 'foco',
  skincare: 'skincare',
  estudos: 'estudo',
  pet: 'pet mimado',
  momentos: 'história pra contar',
  leitura: 'livro lido',
};
// o hábito entra com o nome dele só quando é uma palavra que todo mundo diz em voz alta; o resto ("remédio", "terapia", o nome de alguém) fica entre ela e o app
const HABITO_DE_FALAR = new Set('yoga ioga skincare leitura corrida academia caminhada meditação inglês espanhol pilates natação dança alongamento musculação crossfit crochê tricô violão jardinagem desenho pintura'.split(' '));
const nomeDoHabito = (m) => {
  const h = String((m.rotina && m.rotina.habitoCampeao && m.rotina.habitoCampeao.nome) || '')
    .trim()
    .toLowerCase();
  return HABITO_DE_FALAR.has(h) ? h : null;
};
const eGasto = (id) => id === 'campea' || id.startsWith('cat:');
const nomeDe = (id, m, est) =>
  id === 'habito'
    ? (!(est && est.esconderNome) && nomeDoHabito(m)) || NOMES.habito
    : id === 'campea'
    ? CATEGORIAS[m.campea.categoria].nome
    : id.startsWith('cat:')
    ? CATEGORIAS[id.slice(4)].nome
    : id === 'leitura' && !m.leitura.livros.length
    ? 'livro aberto'
    : NOMES[id];
/** Dois, nunca três: com três vira lista. Um gasto e uma conquista quando ela tem os dois ("delivery e yoga"); o que se conta depois fecha a frase. */
const nomesDoMes = (m, est) => {
  const ids = objetosDoMes(m),
    tira = (xs) => [...new Set(xs.map((id) => nomeDe(id, m, est)).filter(Boolean))],
    gastos = tira(ids.filter(eGasto)),
    feitos = tira(ids.filter((id) => !eGasto(id) && id !== 'momentos')),
    conta = tira(ids.filter((id) => id === 'momentos')),
    boas = [...feitos, ...conta].filter((x) => !gastos.includes(x));
  return gastos.length && boas.length ? [gastos[0], boas[0]] : [...gastos, ...boas].slice(0, 2);
};
const SEM_MES = '\u0001'; // no lugar do nome do mês, pra tirar só o que o motor escreveu (e não o "desafio de dezembro" da pessoa)
const fatosDoMes = (m, est) =>
  guarda(m, 'fatos' + (est && est.esconderNome ? '|sem nome' : ''), () => {
    const semMes = Object.assign(Object.create(m), { mes: SEM_MES });
    return (
      selecao(m)
        .filter((id) => !['azul', 'voltei'].includes(id))
        .map((id) => (T[id].fato || T[id].linha)(semMes, null, est).replace(new RegExp(` (em|de) ${SEM_MES}`), ''))
        .slice(0, 4)
        .join(' · ') || null
    );
  });
const comMiniatura = (ids, m) => ids.map((id) => ({ id, g: miniatura(id, m) })).filter((o) => o.g && o.g.partes.every((p) => CATALOGO[p.nome]));
T.resumo = {
  parede: () => 'rosa',
  imagens: (m) => comMiniatura(objetosDoMes(m), m).flatMap((o) => o.g.partes.map((p) => p.nome)),
  dur: () => 5,
  batidas: (m) => horas(comMiniatura(objetosDoMes(m), m).length, 0.4, 1.7),
  frases: (m, est, d) => {
    const nomes = nomesDoMes(m, est),
      teve = nomes.length >= 2 ? `Meu ${m.mes} teve *${junta(nomes)}.*` : null,
      provas = `Sobrevivi a ${m.mes} *e tenho provas.*`,
      defesa = m.mesIdx === 11 && objetosDoMes(m).some(eGasto) ? 'Em minha defesa, *era dezembro.*' : null;
    if (m.poucoUso) return teve ? [teve, provas] : [`${maiuscula(m.mes)} foi *só o ensaio.*`, (d && d.ano) || m.mesAnterior ? null : 'Comecei. *Isso já conta.*'].filter(Boolean);
    return (d && d.ano ? [defesa, 'Cansei só *de olhar.*', teve] : [provas, defesa, teve]).filter(Boolean);
  }, // com a estante do ano, a das provas fica com ela
  linha: (m, k, est) => (est && est.valores && linhaDeValores(m)) || (m.poucoUso ? null : fatosDoMes(m, est)),
  desenha(ctx, M, d, est, t) {
    const m = d.mes,
      y = cabeca(ctx, M, d, 'resumo', est, t),
      l = T.resumo.linha(m, null, est),
      z0 = zonaDe(M, Y_LINHA(M, y) + (l && M.formato !== 'papel' ? comporLinha(ctx, M, l).alt : 0));
    const gs = guarda(m, 'objetos', () => comMiniatura(objetosDoMes(m), m));
    encher(
      ctx,
      M,
      guarda(m, 'estante|' + chaveDe(M, z0, ''), () => estante(M, gs, z0)),
      t,
      guarda(m, 'horasResumo', () => T.resumo.batidas(m))
    );
    linhaDe(ctx, M, l, Y_LINHA(M, y), t - 0.45);
  },
};

// ---- o ano: uma tábua por mês (ou 2 e 3 meses por tábua), cada um com o que teve de mais dele
const TAMANHO_DO_ANO = [1, 2, 3];
function objetosDoAno(d, porMes) {
  // os mais marcantes de cada mês, de preferência os que ainda não apareceram no ano
  const usados = new Set();
  return d.ano.meses.map(({ mes, dados }) => {
    const chave = (id) => (id === 'campea' ? 'cat:' + dados.campea.categoria : id);
    const os = comMiniatura(objetosDoMes(dados), dados),
      novos = os.filter((o) => !usados.has(chave(o.id))),
      fica = [...novos, ...os.filter((o) => !novos.includes(o))].slice(0, porMes);
    fica.forEach((o) => usados.add(chave(o.id)));
    return { mes, objs: fica };
  });
}
function estanteDoAno(M, d, z0) {
  const n = d.ano.meses.length,
    vao = 34 * M.k;
  let bom = null;
  for (const cols of TAMANHO_DO_ANO)
    for (const porMes of [4, 3, 2, 1]) {
      if (cols > n) continue;
      const linhas = Math.ceil(n / cols),
        cw = z0.w / cols,
        ch = (z0.h - (linhas - 1) * vao) / linhas;
      if (ch < 30 * M.k) continue;
      const ms = objetosDoAno(d, porMes);
      const As = ms.map((x) =>
        Math.min((cw * (cols > 1 ? 0.9 : 0.98)) / x.objs.reduce((s, o) => s + o.g.w * o.g.tam * 0.95, 0), ch / Math.max(...x.objs.map((o) => o.g.tam)), 170 * M.k)
      );
      const base = Math.min(...As),
        usa = As.map((v) => Math.min(v, base * 1.25));
      const area = ms.reduce((s, x, i) => s + x.objs.reduce((q, o) => q + o.g.w * o.g.tam * o.g.tam, 0) * usa[i] * usa[i], 0) * (base < 40 * M.k ? 0.5 : 1);
      if (!bom || area > bom.area) bom = { area, cols, linhas, cw, ch, ms, usa };
    }
  const { cols, linhas, cw, ch, ms, usa } = bom,
    ys = [...Array(linhas)].map((_, i) => M.chao - (linhas - 1 - i) * (ch + vao)),
    itens = [],
    marcas = [];
  ms.forEach((x, i) => {
    const l = (i / cols) | 0,
      naLinha = Math.min(cols, n - l * cols),
      c = i % cols,
      x0 = (M.W - naLinha * cw) / 2 + c * cw,
      A = usa[i],
      total = x.objs.reduce((s, o) => s + o.g.w * o.g.tam * A * 0.95, 0);
    let xx = x0 + (cw - total) / 2;
    const esq = xx;
    centrado(x.objs).forEach((o) => {
      const w = o.g.w * o.g.tam * A * 0.95;
      itens.push({ g: o.g, x: xx + w / 2, y: ys[l], alt: o.g.tam * A, l, i });
      xx += w;
    });
    marcas.push({ x: Math.max(x0 + 4 * M.k, esq + 2 * M.k), y: ys[l], nome: cw < 130 * M.k ? x.mes.slice(0, 3) : x.mes, i }); // embaixo do primeiro objeto dela, não no canto da tábua
  });
  return { ys, itens, marcas };
}
function caixa(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function marcaDoMes(ctx, M, m, ate = 1 / 0) {
  // etiquetinha de pano com o nome do mês, costurada na beira da tábua
  const k = M.k;
  ctx.save();
  ctx.font = `italic 400 ${17 * k}px "Instrument Serif", Georgia, serif`;
  ctx.textBaseline = 'alphabetic';
  const w = ctx.measureText(m.nome).width + 15 * k,
    h = 20 * k,
    x = Math.min(m.x, ate - w), // o último mês não entra embaixo da etiqueta core
    y = m.y + 3 * k;
  ctx.fillStyle = 'rgba(60,25,35,.20)';
  caixa(ctx, x + 1 * k, y + 2 * k, w, h, 4 * k);
  ctx.fill();
  ctx.fillStyle = '#FFF8EC';
  caixa(ctx, x, y, w, h, 4 * k);
  ctx.fill();
  ctx.strokeStyle = 'rgba(212,42,128,.7)';
  ctx.lineWidth = 1.1 * k;
  ctx.setLineDash([3.2 * k, 2.4 * k]);
  caixa(ctx, x + 2 * k, y + 2 * k, w - 4 * k, h - 4 * k, 2.6 * k);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = TINTA;
  ctx.fillText(m.nome, x + 7.5 * k, y + h * 0.73);
  ctx.restore();
}
T.ano = {
  parede: () => 'manteiga',
  imagens: (m, d) => (d && d.ano ? [4, 3, 2, 1].flatMap((q) => objetosDoAno(d, q)).flatMap((x) => x.objs.flatMap((o) => o.g.partes.map((p) => p.nome))) : []),
  dur: () => 5.8,
  batidas: (m, d) => horas(Math.min(18, d.ano.meses.length * 3), 0.4, 2.4),
  frases: (m, est, d) => [`Sobrevivi a ${d.ano.ano} *e tenho provas.*`, `Meu ${d.ano.ano} *coube aqui.*`],
  linha: (m, k, est, d) => `${dias(d.ano.diasComRegistro)} anotados em ${d.ano.ano}`,
  desenha(ctx, M, d, est, t) {
    const y = cabeca(ctx, M, d, 'ano', est, t),
      z0 = zonaDe(M, Y_LINHA(M, y) + 22 * M.k),
      E = guarda(d, 'ano|' + chaveDe(M, z0, ''), () => estanteDoAno(M, d, z0));
    E.ys.forEach((yy) => tabua(ctx, -30, yy, M.W + 60, M.k * 0.86));
    const ultima = E.ys[E.ys.length - 1];
    E.marcas.forEach((x) => marcaDoMes(ctx, M, x, x.y === ultima && M.formato !== 'papel' ? M.W - M.mx - 27 * M.k * 0.86 * prop('etiqueta') - 6 * M.k : undefined));
    assinar(ctx, M, M.W - M.mx, ultima, 0.86);
    const hs = horas(E.itens.length, 0.4, 2.4);
    E.itens
      .map((o, q) => [o, q])
      .sort((a, b) => b[0].alt - a[0].alt)
      .forEach(([o, q]) => {
        const f = pelucia(t - hs[q], o.y + 60);
        if (!f) return;
        for (let j = q + 1; j < hs.length; j++) if (E.itens[j].i === o.i) f.dy += tranco(t - hs[j] - QUEDA);
        grupo(ctx, o.g, o.x, o.y, o.alt, f);
      });
    linhaDe(ctx, M, T.ano.linha(d.mes, null, est, d), Y_LINHA(M, y), t - 0.45);
  },
};

// ---- o ano que vem: ela toca, o objeto cai e a frase se escreve
export const MAX_DESEJOS = 3; // com cinco a frase vira lista de tarefa; com três é uma frase
const comOculos = () => ({ ...miniatura('azul'), tam: 0.84 }),
  comSelo = () => ({ ...miniatura('contas'), tam: 0.74 }),
  tresLivros = () => miniatura('leitura', { leitura: { livros: [1, 2, 3] } });
// `nome` é o que entra na frase; `rotulo`, no quadradinho. Só aparece o que tem imagem no catálogo, e nesta ordem.
// No sorteio saem dois `sonho` (o que todo mundo quer) e uma `graca` (o que faz marcar a amiga). Sem nenhum dos dois, só por escolha:
// ou é miúdo demais pra gastar a vaga do sonho, ou pode doer em alguém (bebê, aliança, terapia).
const DESEJOS = [
  { id: 'viagem', rotulo: 'Viagem', nome: 'viagem marcada', imagem: 'mala', tam: 0.96, rota: '/viagens', comeco: 'Escolher o destino', sonho: true },
  { id: 'dinheiro', rotulo: 'Dinheiro', nome: 'dinheiro sobrando', imagem: 'porquinho', g: comOculos, rota: '/financas', comeco: 'Ver meu dinheiro', sonho: true },
  { id: 'ex', rotulo: 'Ex', nome: 'ex bloqueado', imagem: 'ex', tam: 0.72, rota: null, graca: true },
  { id: 'caramelo', rotulo: 'Caramelo', nome: 'um caramelo', imagem: 'cachorro', tam: 0.88, rota: '/pet', comeco: 'Abrir o Pet', graca: true },
  { id: 'chave', rotulo: 'Casa nova', nome: 'chave da casa nova', imagem: 'chave', tam: 0.58, rota: null, sonho: true },
  { id: 'role', rotulo: 'Rolê', nome: 'rolê que acontece', imagem: 'globo', tam: 0.74, rota: null, graca: true },
  { id: 'emprego', rotulo: 'Salário', nome: 'salário novo', imagem: 'maleta', tam: 0.6, rota: '/carreira', comeco: 'Abrir a Carreira', sonho: true },
  { id: 'planta', rotulo: 'Planta', nome: 'planta viva', imagem: 'planta4', tam: 1.0, rota: '/casa', comeco: 'Cuidar da casa', graca: true },
  { id: 'amor', rotulo: 'Amor', nome: 'amor tranquilo', imagem: 'coracao', tam: 0.6, rota: '/relacionamentos', comeco: 'Anotar as datas', sonho: true },
  { id: 'pix', rotulo: 'Pix', nome: 'o Pix que me devem', imagem: 'moedas', tam: 0.56, rota: null, graca: true },
  { id: 'academia', rotulo: 'Academia', nome: 'academia até março', imagem: 'halteres', tam: 0.5, rota: '/treino', comeco: 'Montar o treino', graca: true },
  { id: 'fatura', rotulo: 'Cartão', nome: 'fatura sem susto', imagem: 'cartao_dormindo', tam: 0.8, rota: '/financas', comeco: 'Olhar a fatura', graca: true },
  { id: 'carro', rotulo: 'Carro', nome: 'carro quitado', imagem: 'carro', tam: 0.56, rota: '/financas', comeco: 'Ver meu dinheiro', sonho: true },
  { id: 'gato', rotulo: 'Gato', nome: 'um gato', imagem: 'gato', tam: 0.82, rota: '/pet', comeco: 'Abrir o Pet', graca: true },
  { id: 'praia', rotulo: 'Praia', nome: 'praia numa terça', imagem: 'guardasol', tam: 1.0, rota: '/viagens', comeco: 'Escolher a praia', graca: true },
  { id: 'diploma', rotulo: 'Diploma', nome: 'diploma na parede', imagem: 'capelo', tam: 0.58, rota: '/estudos', comeco: 'Abrir os Estudos', sonho: true },
  { id: 'feriado', rotulo: 'Feriado', nome: 'feriado emendado', imagem: 'calendario', tam: 0.62, rota: null, graca: true }, // 7/9, 12/10 e 2/11 de 2027 caem na terça
  { id: 'boleto', rotulo: 'Boleto', nome: 'boleto pago', imagem: 'boleto1', g: comSelo, rota: '/financas', comeco: 'Anotar os boletos', graca: true },
  { id: 'show', rotulo: 'Show', nome: 'show na grade', imagem: 'microfone', tam: 0.86, rota: null, sonho: true },
  { id: 'louca', rotulo: 'Louça', nome: 'louça que eu não lavei', imagem: 'pratos', tam: 0.7, rota: '/casa', comeco: 'Dividir a louça', graca: true },
  { id: 'copa', rotulo: 'Copa', nome: 'Copa no Brasil', imagem: 'bola', tam: 0.62, rota: null, sonho: true }, // a feminina, de junho a julho de 2027
  { id: 'reuniao', rotulo: 'Reunião', nome: 'reunião que vira e-mail', imagem: 'envelope', tam: 0.54, rota: null, graca: true },
  { id: 'passaporte', rotulo: 'Passaporte', nome: 'passaporte carimbado', imagem: 'passaporte', tam: 0.62, rota: '/viagens', comeco: 'Escolher o destino', sonho: true },
  { id: 'coxinha', rotulo: 'Coxinha', nome: 'coxinha toda sexta', imagem: 'coxinha', tam: 0.66, rota: null, graca: true },
  { id: 'cnh', rotulo: 'CNH', nome: 'CNH na mão', imagem: 'cnh', tam: 0.5, rota: null, sonho: true },
  { id: 'audio', rotulo: 'Áudio', nome: 'áudio curto', imagem: 'balao', tam: 0.56, rota: null, graca: true },
  { id: 'tempo', rotulo: 'Tempo', nome: 'tempo pra mim', imagem: 'ampulheta', tam: 0.76, rota: '/hiperfoco', comeco: 'Esvaziar a cabeça', sonho: true },
  { id: 'filme', rotulo: 'Filme', nome: 'filme sem cochilo', imagem: 'pipoca', tam: 0.74, rota: null, graca: true },
  { id: 'sono', rotulo: 'Sono', nome: 'sono em dia', imagem: 'lua', tam: 0.8, rota: '/saude', comeco: 'Anotar o sono', sonho: true },
  { id: 'cozinha', rotulo: 'Cozinha', nome: 'jantar sem delivery', imagem: 'frigideira', tam: 0.44, rota: '/dieta', comeco: 'Montar o cardápio', graca: true },
  { id: 'livro', rotulo: 'Livro', nome: 'livro até o fim', imagem: 'livro1', g: tresLivros, rota: '/biblioteca', comeco: 'Escolher o livro' },
  { id: 'casa', rotulo: 'Casa', nome: 'casa arrumada', imagem: 'casinha', tam: 0.84, rota: '/casa', comeco: 'Arrumar a casa' },
  { id: 'cafe', rotulo: 'Café', nome: 'café sem pressa', imagem: 'caneca', tam: 0.54, rota: '/rotina', comeco: 'Montar a manhã' },
  { id: 'rede', rotulo: 'Rede', nome: 'domingo na rede', imagem: 'rede', tam: 0.62, rota: null },
  { id: 'agua', rotulo: 'Água', nome: '2 litros de água por dia', imagem: 'copo_peixe', tam: 0.68, rota: '/saude', comeco: 'Beber um copo' },
  { id: 'unha', rotulo: 'Unha', nome: 'unha feita', imagem: 'esmalte', tam: 0.58, rota: '/beleza', comeco: 'Marcar a unha' },
  { id: 'celular', rotulo: 'Celular', nome: 'domingo sem celular', imagem: 'celular', tam: 0.46, rota: '/detox', comeco: 'Largar o celular' },
  { id: 'terapia', rotulo: 'Terapia', nome: 'terapia em dia', imagem: 'sofa', tam: 0.56, rota: null },
  { id: 'alianca', rotulo: 'Aliança', nome: 'aliança no dedo', imagem: 'aliancas', tam: 0.54, rota: '/relacionamentos', comeco: 'Anotar as datas' },
  { id: 'bebe', rotulo: 'Bebê', nome: 'um bebê', imagem: 'sapatinhos', tam: 0.42, rota: null },
];
const temImagem = (x) => !!CATALOGO[x.imagem];
export function desejos() {
  // imagens = todos os objetos que o desejo usa (o boleto leva o selo; o porquinho, os óculos); comeco = o texto do botão que leva pro módulo
  return DESEJOS.filter(temImagem).map(({ id, rotulo, imagem, rota, comeco, g }) => ({ id, rotulo, imagem, rota, comeco, imagens: g ? [...new Set(g().partes.map((p) => p.nome))] : [imagem] }));
}
// quem não sai junto no sorteio: a mesma coisa dita duas vezes
const BRIGAM = ['dinheiro fatura', 'dinheiro boleto', 'dinheiro pix', 'dinheiro emprego', 'carro boleto', 'carro fatura', 'carro cnh', 'viagem praia', 'viagem passaporte', 'passaporte praia', 'show role', 'sono tempo', 'sono filme'].map((x) => x.split(' '));
/**
 * O sorteio: duas coisas que todo mundo quer e, por último, a que faz rir (ela cai em cima e fecha a frase).
 * `fora` = o que saiu na vez anterior. Devolve os ids na ordem em que caem.
 */
export function sortear(o) {
  const { fora = [], acaso = Math.random } = o || {},
    todos = DESEJOS.filter(temImagem),
    r = [];
  const tira = (xs) => {
    const cabe = (x) => !BRIGAM.some((p) => p.includes(x.id) && r.some((y) => y !== x.id && p.includes(y))),
      bons = xs.filter((x) => !r.includes(x.id) && cabe(x)),
      novos = bons.filter((x) => !fora.includes(x.id)),
      saco = novos.length ? novos : bons;
    if (saco.length) r.push(saco[Math.floor(acaso() * saco.length)].id);
  };
  const sonhos = todos.filter((x) => x.sonho);
  tira(sonhos);
  tira(sonhos);
  tira(todos.filter((x) => x.graca));
  return r;
}
const escolhidos = (est) =>
  ((est && est.escolhas) || [])
    .map((id) => DESEJOS.find((x) => x.id === id))
    .filter((x) => x && temImagem(x))
    .slice(0, MAX_DESEJOS);
const DA_ESTANTE = {}; // dono da memória do que não depende da pessoa
const DIGITOS = ['d2', 'd0', 'd2b', 'd7'],
  temDigitos = (ano) => ano === 2027 && DIGITOS.every((x) => CATALOGO[x]);
/** as imagens da prateleira vazia do "meu2027": o que a página pública espera antes de abrir */
export const imagensDoConvite = (ano = 2027) => (temDigitos(ano) ? DIGITOS : ['novelo']);
function algarismos(ctx, M, z0, t, some = null) {
  // 2 0 2 7 caem um por um; quando ela escolhe a primeira coisa, eles pulam da tábua pra dar lugar
  const soma = DIGITOS.reduce((q, x) => q + prop(x), 0),
    a = Math.min(z0.h * 0.74, (z0.w * 0.94) / soma, 190 * M.k);
  let x = M.W / 2 - (soma * a) / 2;
  DIGITOS.forEach((nome, i) => {
    const w = prop(nome) * a,
      f = pelucia(t - 0.25 - i * 0.2, M.chao + 60);
    if (f && some == null) pousa(ctx, nome, x + w / 2, M.chao, a, { ...f, giro: (i % 2 ? 1 : -1) * 0.02 });
    else if (some != null) {
      const u = some - i * 0.03,
        y = u <= 0 ? 0 : -a * 1.6 * u + 5.2 * a * u * u;
      if (M.chao + y - a < M.H) pousa(ctx, nome, x + w / 2 + (i - 1.5) * a * 0.5 * Math.max(0, u), M.chao + y, a, { giro: (i - 1.5) * Math.max(0, u) * 0.9, contato: u > 0 ? 0 : 1 });
    }
    x += w;
  });
}
/**
 * A frase do 2027 já nasce do tamanho que vai ter com tudo escolhido: cada coisa entra na linha dela e nada encolhe nem troca de lugar quando cai a próxima.
 * xs = o que já caiu; todos = o que vai cair (no vídeo e no sorteio a lista inteira já é conhecida).
 */
function comporDesejos(ctx, M, m, xs, todos) {
  const etapas = todos.map((_, i) => pedacos(T.meu2027.frases(m, { escolhas: todos.slice(0, i + 1).map((x) => x.id) })[0])), // "A." · "A e B." · "A, B e C."
    ps = etapas[etapas.length - 1],
    chave = `desejos|${ps.map((p) => p.t).join(' ')}|${xs.length}|${M.larg.toFixed(1)}|${M.H.toFixed(0)}|${M.k.toFixed(3)}`;
  if (COMPOSTOS.has(chave)) return COMPOSTOS.get(chave);
  const teto = 46 * M.k,
    altMax = M.H * T.meu2027.altoFrase,
    largAbre = ps.filter((p) => !p.e).reduce((w, p, i) => w + larguraDe(ctx, p, teto) + (i ? teto * 0.24 : 0), 0);
  // cada etapa nas linhas da frase inteira
  const naEtapa = (q, e, tam) => {
    const ws = e.map((p) => larguraDe(ctx, p, tam)),
      ls = q.ls.map((l) => l.filter((i) => i < e.length)).filter((l) => l.length);
    return { ...q, ws, ls, cabe: ls.every((l) => l.reduce((s, i, j) => s + ws[i] + (j ? q.esp : 0), 0) <= M.larg) };
  };
  let tam = largAbre > M.larg && M.larg / largAbre > 0.82 ? Math.floor((teto * M.larg) / largAbre) : teto, // "Meu 2027 vai ter" numa linha só, se faltar pouco
    q;
  for (; ; tam -= 1) {
    q = quebrar(ctx, ps, tam, M.larg);
    if (tam <= 20 || (q.cabe && q.ls.length <= T.meu2027.linhasFrase && q.ls.length * tam * 1.06 <= altMax && etapas.every((e) => naEtapa(q, e, tam).cabe))) break;
  }
  const ja = etapas[xs.length - 1],
    c = { ps: ja, q: naEtapa(q, ja, tam), tam, alt: q.ls.length * tam * 1.06 };
  if (COMPOSTOS.size > 60) COMPOSTOS.clear();
  COMPOSTOS.set(chave, c);
  return c;
}
T.meu2027 = {
  parede: () => 'lilas',
  altoFrase: 0.285,
  linhasFrase: 6,
  lista: true,
  imagens: (m) => [...imagensDoConvite(m.ano + 1), ...new Set(desejos().flatMap((x) => x.imagens))],
  dur: () => 3,
  batidas: () => [],
  frases: (m, est) => {
    const xs = escolhidos(est),
      ano = m.ano + 1;
    return [xs.length ? `Meu ${ano} vai ter *${junta(xs.map((x) => x.nome))}.*` : `O que vai ter *no seu ${ano}?*`];
  },
  linha: (m, k, est) => (escolhidos(est).length ? null : (est && est.convite) || `escolha até ${MAX_DESEJOS}`),
  desenha(ctx, M, d, est0, t) {
    const quandoDe = (id) => (est0.escolhidoEm && est0.escolhidoEm[id] != null ? est0.escolhidoEm[id] / 1000 : -1e3),
      est = { ...est0, escolhas: (est0.escolhas || []).filter((id) => quandoDe(id) <= t) }; // no vídeo, a frase se escreve junto com as quedas
    const xs = escolhidos(est),
      todos = escolhidos(est0),
      emOrdem = xs.length && M.formato !== 'papel' && !est0.titulo && xs.every((x, i) => x === todos[i]);
    let y;
    if (emOrdem) {
      const c = comporDesejos(ctx, M, d.mes, xs, todos),
        fixas = c.ps.length - xs.length, // "Meu 2027 vai ter": entra com a primeira coisa
        horas = c.ps.map((_, i) => quandoDe(xs[Math.max(0, i - fixas)].id) + (i < fixas ? i * 0.03 : 0.08));
      M.porCima.push(() => pintarFrase(ctx, c, M.mx, M.topo, TINTA, t, horas));
      y = M.topo + c.alt;
    } else y = cabeca(ctx, M, d, 'meu2027', est, t);
    if (!xs.length) {
      const z0 = zonaDe(M, Y_LINHA(M, y) + 24 * M.k);
      madeira(ctx, M);
      if (temDigitos(d.mes.ano + 1)) algarismos(ctx, M, z0, t);
      else rolarNovelo(ctx, M, M.W * 0.3, Math.min(z0.h * 0.5, 130 * M.k), t + 0.15);
      return linhaDe(ctx, M, T.meu2027.linha(d.mes, null, est), Y_LINHA(M, y), t - 0.45);
    }
    const z0 = zonaDe(M, M.formato === 'papel' ? y : Math.max(y, M.topo + 46 * M.k * 1.06 * 2.6)),
      quando = xs.map((x) => quandoDe(x.id));
    let ult = 0;
    quando.forEach((v, i) => {
      if (v >= quando[ult]) ult = i;
    });
    const lugares = (ls) =>
      guarda(DA_ESTANTE, 'desejos|' + chaveDe(M, z0, ls.map((x) => x.id).join()), () => {
        const gs = ls.map((x) => ({ id: x.id, g: x.g ? x.g() : so(x.imagem, x.tam) }));
        const teto = gs.length === 1 ? Math.min(430, 240 / gs[0].g.tam) : gs.length === 2 ? 250 : 210; // sozinho, enche a tela
        return estante(M, gs, z0, teto, gs.length > 2 ? [gs.slice(2, 4), [...gs.slice(0, 2), ...gs.slice(4)]] : [gs]); // cada um fica na tábua em que caiu
      });
    const u = t - quando[ult];
    const tinhaNumeros = xs.length === 1 && (!M.peca || quando[0] > 1) && temDigitos(d.mes.ano + 1); // na imagem de postar as coisas já nascem no lugar; no vídeo, a primeira cai em cima do 2027
    if (tinhaNumeros && u < 0.9) algarismos(ctx, M, z0, 9, u);
    const E = lugares(xs),
      antes = xs.length > 1 && u < 0.5 ? lugares(xs.filter((_, i) => i !== ult)) : null,
      p = antes ? suave(u / 0.26) : 1; // os outros abrem espaço, o novo cai
    const encolhe = tinhaNumeros && u < 0.4 ? suave(u / 0.4) : 1; // a tábua dos números vira a tábua da primeira coisa
    E.tabuas.forEach((b, i) => {
      const v = encolhe < 1 ? { x: -30, y: b.y, larg: M.W + 60 } : antes && antes.tabuas[antes.tabuas.length - (E.tabuas.length - i)],
        p = encolhe < 1 ? encolhe : antes ? suave(u / 0.26) : 1;
      const o = v ? { x: mist(v.x, b.x, p), y: mist(v.y, b.y, p), larg: mist(v.larg, b.larg, p) } : { ...b, x: b.x + (1 - p) * M.W };
      tabua(ctx, o.x, o.y, o.larg, M.k);
      if (i === E.tabuas.length - 1) assinar(ctx, M, Math.min(M.W - M.mx, o.x + o.larg - 14 * M.k), o.y);
    });
    [...E.lugar.entries()]
      .sort((a, b) => b[1].alt - a[1].alt)
      .forEach(([id, o]) => {
        if (id === xs[ult].id) {
          const v = u - 0.1,
            f = pelucia(v, Math.max(6 * M.k, o.y - o.alt - y - 14 * M.k)), // surge já embaixo do título: nunca passa atrás das letras
            cresce = mist(0.72, 1, sai(v / 0.16));
          if (f) grupo(ctx, o.g, o.x, o.y, o.alt, { ...f, sx: f.sx * cresce, sy: f.sy * cresce, alfa: sai(v / 0.12) });
          return;
        }
        const v = antes && antes.lugar.get(id);
        const n = v ? { x: mist(v.x, o.x, p), y: mist(v.y, o.y, p), alt: mist(v.alt, o.alt, p) } : o;
        grupo(ctx, o.g, n.x, n.y, n.alt, { dy: E.lugar.get(xs[ult].id).andar === o.andar ? tranco(u - 0.1 - QUEDA) : 0 });
      });
  },
};

// ---------------------------------------------------------------- o que cada pessoa vê
const PESO = {
  campea: 9,
  azul: 8.6,
  habito: 8,
  treino: 7.8,
  leitura: 8.2,
  sono: 7,
  agua: 7.4,
  voltei: 7.2,
  contas: 7.2,
  semgastar: 7.6,
  guardei: 7,
  ritual: 6.6,
  foco: 6.4,
  pet: 7.5,
  skincare: 6.5,
  estudos: 7,
  momentos: 6.2,
};
const ALTO = {
  campea: 8,
  habito: 18,
  treino: 10,
  agua: 15,
  sono: 15,
  contas: 6,
  semgastar: 8,
  guardei: 5,
  ritual: 12,
  foco: 10,
  pet: 15,
  skincare: 15,
  estudos: 12,
  momentos: 5,
  leitura: 3,
};
const temArte = (id, m) => T[id].imagens(m).every((n) => CATALOGO[n]); // tela sem o objeto desenhado não entra
export function candidatas(m) {
  return guarda(m, 'candidatas', () =>
    Object.keys(PESO)
      .map((id) => ({ id, area: T[id].area, n: T[id].n(m) || 0 }))
      .filter((c) => c.n > 0 && temArte(c.id, m))
      .map((c) => ({ ...c, nota: PESO[c.id] + 2.2 * Math.min(1.4, c.n / (ALTO[c.id] || 1)) }))
      .sort((a, b) => b.nota - a.nota)
  );
}
/** As telas do meio. Pouco uso: ver `meio`. Uma área só: 2, ou 3 se a terceira for forte. Mais áreas: até 4. */
export function selecao(m) {
  if (m.poucoUso) return [];
  return guarda(m, 'selecao', () => {
    const cs = candidatas(m),
      areas = new Set(cs.map((c) => c.area)).size,
      porArea = areas >= 3 ? 2 : 3,
      desc = areas >= 3 ? 3 : areas === 2 ? 1 : 0,
      r = [],
      usou = {},
      resto = cs.slice();
    while (r.length < (areas > 1 ? 4 : 3) && resto.length) {
      const vale = (c) => c.nota - desc * (usou[c.area] || 0);
      resto.sort((a, b) => vale(b) - vale(a));
      const i = resto.findIndex((c) => (usou[c.area] || 0) < porArea);
      if (i < 0) break;
      const [c] = resto.splice(i, 1);
      if (areas === 1 && r.length === 2 && c.nota < 8.4) break;
      r.push(c.id);
      usou[c.area] = (usou[c.area] || 0) + 1;
    }
    return r;
  });
}
const USOU = {
  contas: (m) => m.contas && m.contas.pagas,
  treino: (m) => m.treino && m.treino.diasDeTreino,
  habito: (m) => m.rotina && m.rotina.habitosFeitos,
  leitura: (m) => m.leitura && (m.leitura.livros.length || m.leitura.lendo),
  agua: (m) => m.agua,
  skincare: (m) => m.skincare && m.skincare.dias.length,
  estudos: (m) => m.estudos && m.estudos.dias.length,
  pet: (m) => m.pet && m.pet.dias.length,
  sono: (m) => m.sono && m.sono.noitesNaMeta.length,
  ritual: (m) => m.ritual && m.ritual.manhas.length,
  foco: (m) => m.foco && Object.keys(m.foco.minutosPorDia).length,
  momentos: (m) => m.momentos && m.momentos.vezes,
  guardei: (m) => m.guardei && m.guardei.dias.length,
};
/** O que vai pra prateleira do resumo: as telas dela, as outras categorias de gasto e o resto que ela usou, nem que uma vez. Sem número. */
export function objetosDoMes(m) {
  return guarda(m, 'ids', () => {
    const teto = m.poucoUso ? 5 : 7,
      temFigura = (id) => comMiniatura([id], m).length > 0,
      r = m.poucoUso ? [] : selecao(m).filter(temFigura),
      poe = (id) => {
        if (r.length < teto && !r.includes(id) && temFigura(id)) r.push(id);
      };
    if (!m.poucoUso) candidatas(m).forEach((c) => c.id !== 'voltei' && poe(c.id));
    (m.categorias || (m.campea ? [m.campea] : []))
      .filter((c) => CATEGORIAS[c.categoria] && !(r.includes('campea') && c.categoria === m.campea.categoria))
      .slice(0, m.poucoUso ? 4 : 7)
      .forEach((c) => poe('cat:' + c.categoria));
    Object.keys(USOU).forEach((id) => USOU[id](m) && poe(id));
    if (r.length < 2) r.push('broto');
    return r;
  });
}
/**
 * O meio da retrospectiva. Quem usou pouco via só a abertura e o resumo (3 segundos): agora vê até 2 telas dela.
 * Primeiro mês no CORE: "Comecei" e a área mais forte. Quem já vinha de antes não "começou": as 2 áreas mais fortes.
 */
const meio = (d) =>
  guarda(d, 'meio', () => {
    const m = d.mes;
    if (!m.poucoUso) return selecao(m);
    const comecou = m.mesIdx === 11 && !d.ano && !m.mesAnterior, // só dezembro olha o ano inteiro; nos outros meses não dá pra saber se é o primeiro
     
      r = comecou && temArte('broto', m) ? ['broto'] : [],
      areas = [];
    candidatas(m).forEach((c) => {
      if (r.length < 2 && !areas.includes(c.area)) {
        r.push(c.id);
        areas.push(c.area);
      }
    });
    return r;
  });
const TROCA = { rosa: 'manteiga', manteiga: 'ceu', ceu: 'pessego', pessego: 'salvia', salvia: 'lilas', lilas: 'rosa' }; // duas telas seguidas nunca com a mesma parede
const sequencia = (d) =>
  guarda(d, 'sequencia', () => {
    const m = d.mes;
    return ['abertura', ...meio(d), 'resumo', ...(d.ano && d.ano.meses.length > 1 ? ['ano'] : []), ...(m.mesIdx === 11 ? ['meu2027'] : [])]; // o mês, o ano, o que vem
  });
const paredes = (d) =>
  guarda(d, 'paredes', () => {
    const r = {};
    let ant = null;
    sequencia(d).forEach((id) => {
      let p = T[id].parede(d.mes);
      if (p === ant && TROCA[p]) p = TROCA[p];
      r[id] = p;
      ant = p;
    });
    return r;
  });

// ---------------------------------------------------------------- o contrato
/** no pouco uso uma pilha de 1 ou 2 cai num instante: a tela espera dar tempo de ler */
const durDe = (m, id) => (m.poucoUso && PESO[id] ? Math.max(4.2, T[id].dur(m)) : T[id].dur(m));
export function roteiro(d) {
  const ps = paredes(d);
  return sequencia(d).map((id) => ({
    id,
    duracaoMs: Math.round(durDe(d.mes, id) * 1000),
    fundo: PAREDES[ps[id]][1],
    tom: escura(ps[id]) ? 'escuro' : 'claro',
    area: T[id].area || null,
    postavel: id !== 'abertura',
    temValores: id === 'resumo' && !!linhaDeValores(d.mes),
  }));
}
function textosDe(d, id, est) {
  const fs = est && est.titulo ? [est.titulo] : T[id].frases(d.mes, est || {}, d), // titulo: só as peças do perfil do CORE usam
    i = ((((est && est.frase && est.frase[id]) || 0) % fs.length) + fs.length) % fs.length;
  return { frase: fs[i], linha: T[id].linha ? T[id].linha(d.mes, null, est, d) : null, opcoes: fs.length };
}
export function textos(d, id, est) {
  const x = textosDe(d, id, est);
  return { ...x, frase: x.frase.replace(/\*/g, '').replace(/\u00A0/g, ' ') };
}
/** segundos: tudo caiu, dá pra cortar pro próximo trecho do filme */
export function assentou(d, id) {
  return Math.max(1.6, durDe(d.mes, id) - 1.5);
}
/** ms em que cada objeto encosta na tábua (pra vibração) */
export function batidas(d, id) {
  try {
    return T[id].batidas(d.mes, d).map((s) => Math.round((s + QUEDA) * 1000));
  } catch (_) {
    return [];
  }
}
/** as telas do filme do mês, em ordem */
export function filme(d) {
  return ['abertura', ...meio(d).slice(0, 3), 'resumo'];
}
/** os objetos que essas telas usam (nomes dos arquivos, sem ".webp") */
export function imagens(ids, d) {
  const nomes = new Set(['tabua', 'etiqueta']);
  ids.forEach((id) => {
    try {
      T[id].imagens(d.mes, d).forEach((n) => nomes.add(n));
    } catch (_) {
      /* id que não conheço, ou tela sem dado */
    }
  });
  return [...nomes];
}
export async function preparar(ids, d) {
  const capas = ids.includes('leitura') && d.mes.leitura ? d.mes.leitura.livros.slice(-3).map((l) => l.capa) : [], // só a tela dos livros espera capa da internet
    fila = imagens(ids, d),
    puxa = async () => {
      while (fila.length) await carregar(fila.shift());
    }; // 5 por vez: a tela "meu2027" tem dezenas, e tudo junto engasga aparelho fraco
  await Promise.all([fontesProntas().catch(() => {}), ...[0, 1, 2, 3, 4].map(puxa), ...capas.map(carregarCapa)]);
  COMPOSTOS.clear(); // medida feita antes da fonte chegar não vale
}
const PASSA = 0.46;
/** o endereço miudinho embaixo da tábua: sempre na página pública; no app, só na peça do "meu2027" e se ele mandou (configurar) */
function pintarEndereco(ctx, M, texto) {
  ctx.save();
  let s = 15 * M.k;
  ctx.font = letraDaLinha(s);
  const w = ctx.measureText(texto).width;
  if (w > M.W - 2 * M.mx) ctx.font = letraDaLinha((s *= (M.W - 2 * M.mx) / w));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.globalAlpha = 0.7;
  ctx.fillStyle = TINTA;
  ctx.fillText(texto, M.W / 2, M.chao + 68 * M.k);
  ctx.restore();
}
export function desenhar(ctx, d, q) {
  const M = medidas(q),
    t = q.ms / 1000,
    ps = paredes(d),
    est = q.estado || {},
    p = ps[q.tela] || T[q.tela].parede(d.mes),
    c = q.toque; // { x, y, ms }: opcional, só nas telas de prateleira
  CUTUCAO = c && q.ms >= c.ms && q.ms - c.ms < 1200 ? { x: c.x, y: c.y, u: (q.ms - c.ms) / 1000 } : null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'medium'; // 'high' amplia com filtro cúbico: 3 a 4 vezes mais caro e a trama fica igual
  const cena = (id, u, m = M) => {
    m.porCima = [];
    T[id].desenha(ctx, m, d, est, u);
    m.porCima.forEach((f) => f());
  }; // o texto por último: nada que cai passa na frente dele
  const a = q.anterior && t < PASSA && T[q.anterior.tela] ? q.anterior : null;
  if (a) {
    const v = suave(t / PASSA),
      pa = ps[a.tela] || T[a.tela].parede(d.mes),
      corte = M.W * (1 - v),
      Ma = a.baseSegura == null ? M : medidas({ ...q, tela: a.tela, baseSegura: a.baseSegura }),
      sobe = M.chao - Ma.chao, // a tela que sai começa onde estava parada e a que entra vem junto: a tábua não quebra nem pula
      metade = (x, w, dx, dy, id, u, m) => {
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, 0, w, M.H);
        ctx.clip();
        ctx.translate(dx, dy);
        cena(id, u, m);
        ctx.restore();
      };
    parede(ctx, M.W, M.H, pa);
    parede(ctx, M.W, M.H, p, v);
    metade(0, corte, -M.W * v, sobe * v, a.tela, a.ms / 1000, Ma);
    metade(corte, M.W - corte, corte, sobe * (v - 1), q.tela, t, M);
  } else {
    parede(ctx, M.W, M.H, p);
    cena(q.tela, t);
  }
  const onde = q.endereco || (q.tela === 'meu2027' && M.peca ? ONDE_FAZER : null);
  if (onde && M.formato !== 'papel') pintarEndereco(ctx, M, String(onde));
  const quedas = q.tela === 'meu2027' ? Object.values(est.escolhidoEm || {}) : []; // escolha tocada (ou marcada) mais tarde ainda vai cair
  const mexendo = !!CUTUCAO;
  CUTUCAO = null;
  return { emRepouso: !mexendo && t > Math.max(T[q.tela].dur(d.mes) - 0.4, ...quedas.map((v) => v / 1000 + 1.4)) };
}
export const motor = { contrato: CONTRATO, versao: VERSAO, MAX_DESEJOS, configurar, desejos, sortear, roteiro, textos, preparar, desenhar, assentou, batidas, filme };
export default motor;
