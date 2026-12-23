import { isAndroid, isNativeShell } from "@/lib/native-shell";
import { trackEvent } from "@/lib/analytics";

export type ResultadoCompartilhar = "shared" | "downloaded" | "failed" | "cancelled";
type TipoArquivo = "image/png" | "video/mp4" | "text/csv" | "text/html";

const blobParaBase64 = (blob: Blob) =>
  new Promise<string>((ok, erro) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1] ?? "");
    r.onerror = () => erro(r.error);
    r.readAsDataURL(blob);
  });

type Arquivos = (typeof import("@capacitor/filesystem"))["Filesystem"];
type Destino = Omit<Parameters<Arquivos["writeFile"]>[0], "data">;
/** Acima de INTEIRO_ATE, o arquivo vai em pedaços pra ponte nativa: o filme do mês numa mensagem só passa de 10 MB de texto. */
const INTEIRO_ATE = 6 * 1024 * 1024;
const PEDACO = 3 * 1024 * 1024;

async function gravar(fs: Arquivos, destino: Destino, blob: Blob): Promise<string> {
  const passo = blob.size > INTEIRO_ATE ? PEDACO : blob.size;
  const { uri } = await fs.writeFile({ ...destino, data: await blobParaBase64(blob.slice(0, passo)) });
  for (let i = passo; i < blob.size; i += passo) await fs.appendFile({ path: destino.path, directory: destino.directory, data: await blobParaBase64(blob.slice(i, i + passo)) });
  return uri;
}

function baixar(blob: Blob, nome: string, soltarEm: number): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), soltarEm);
}

/** iPhone ou iPad, no Safari ou no app (o iPad se apresenta como Mac). */
const aparelhoDaApple = () => typeof navigator !== "undefined" && (/iPhone|iPad|iPod/i.test(navigator.userAgent || "") || (/Macintosh/.test(navigator.userAgent || "") && navigator.maxTouchPoints > 1));

/**
 * Compartilhar um arquivo (imagem desde 26/09; vídeo desde 27/09). No app
 * Android o WebView não tem Web Share (navigator.share/canShare não existem)
 * e o "baixar" por link não faz nada — os três compartilhares (perfil,
 * conquista, retrospectiva) caíam nele e o toast "Imagem salva!" mentia: 14
 * de 16 toques em compartilhar eram da web. No app: grava o arquivo no cache
 * e abre a folha nativa (Stories, WhatsApp…), pelos plugins oficiais do
 * Capacitor. Na web: Web Share com arquivo; sem ele (PC), baixa. App antigo
 * sem o plugin cai no Web Share e, sem ele, devolve "failed" — nunca finge
 * que salvou.
 */
async function compartilharArquivo(blob: Blob, nome: string, titulo: string, origem: string, tipo: TipoArquivo): Promise<ResultadoCompartilhar> {
  const fim = (resultado: ResultadoCompartilhar, via: string) => {
    trackEvent("compartilhar_resultado", { origem, resultado, via, ...(tipo === "video/mp4" ? { tipo: "video" } : {}) });
    return resultado;
  };
  if (isNativeShell()) {
    try {
      const [{ Filesystem, Directory }, { Share }] = await Promise.all([import("@capacitor/filesystem"), import("@capacitor/share")]);
      const uri = await gravar(Filesystem, { path: nome, directory: Directory.Cache }, blob);
      await Share.share({ title: titulo, files: [uri] });
      return fim("shared", "nativo");
    } catch (e) {
      if (/cancel/i.test(String((e as Error)?.message ?? e))) return fim("cancelled", "nativo");
      // plugin ausente (app de antes desta versão): tenta o Web Share abaixo
    }
  }
  const file = new File([blob], nome, { type: tipo });
  if (typeof navigator !== "undefined" && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: titulo });
      return fim("shared", "web");
    } catch (e) {
      return fim((e as Error)?.name === "AbortError" ? "cancelled" : "failed", "web");
    }
  }
  if (isNativeShell()) return fim("failed", "sem-share");
  baixar(blob, nome, 4000);
  return fim("downloaded", "download");
}

export const compartilharImagem = (blob: Blob, nome: string, titulo: string, origem: string) => compartilharArquivo(blob, nome, titulo, origem, "image/png");

/** O vídeo dos Stories (MP4 H.264): os mesmos caminhos da imagem — nativo, Web Share, download no PC. */
export const compartilharVideo = (blob: Blob, nome: string, titulo: string, origem: string) => compartilharArquivo(blob, nome, titulo, origem, "video/mp4");

/** Planilha CSV (kit primeiro mês, 18/10): os mesmos caminhos — no app abre a folha nativa (Arquivos, WhatsApp, e-mail). */
export const compartilharPlanilha = (csv: string, nome: string, titulo: string, origem: string) =>
  compartilharArquivo(new Blob([csv], { type: "text/csv;charset=utf-8" }), nome, titulo, origem, "text/csv");

/** 21/10 (Seu 2027): o Planner 2027 em HTML pronto pra imprimir — no app abre a folha nativa (Arquivos, imprimir, e-mail). */
export const compartilharHtml = (html: string, nome: string, titulo: string, origem: string) =>
  compartilharArquivo(new Blob([html], { type: "text/html;charset=utf-8" }), nome, titulo, origem, "text/html");

/**
 * 31/10 (planner 2027, versão B): VÁRIAS imagens de uma vez — as 12 folhas A4 do planner. No app (iPhone) vão todas
 * juntas pela folha nativa (Imprimir, Salvar imagens, Arquivos, AirDrop): o `<a download>` do Codex não funciona no
 * WebView. Na web: Web Share com os arquivos; sem ele (PC), baixa uma por uma. Nunca finge que salvou.
 */
/** O teto do Chromium pro Web Share (third_party/blink/.../navigator_share.cc: kMaxSharedFileCount = 10). */
export const LIMITE_DE_ARQUIVOS_CHROMIUM = 10;
export async function compartilharImagens(blobs: Blob[], nomes: string[], titulo: string, origem: string): Promise<ResultadoCompartilhar> {
  const fim = (resultado: ResultadoCompartilhar, via: string) => {
    trackEvent("compartilhar_resultado", { origem, resultado, via, arquivos: blobs.length });
    return resultado;
  };
  if (!blobs.length) return fim("failed", "vazio");
  if (isNativeShell()) {
    try {
      const [{ Filesystem, Directory }, { Share }] = await Promise.all([import("@capacitor/filesystem"), import("@capacitor/share")]);
      const uris: string[] = [];
      for (let i = 0; i < blobs.length; i++) uris.push(await gravar(Filesystem, { path: nomes[i], directory: Directory.Cache }, blobs[i]));
      await Share.share({ title: titulo, files: uris });
      return fim("shared", "nativo");
    } catch (e) {
      if (/cancel/i.test(String((e as Error)?.message ?? e))) return fim("cancelled", "nativo");
    }
  }
  const files = blobs.map((b, i) => new File([b], nomes[i], { type: "image/png" }));
  /* crítica r2 (planner, técnico ALTA 1): o Chromium recusa mais de 10 arquivos no Web Share (NotAllowedError) e o
   * canShare NÃO confere a contagem. Fora do iPhone/iPad (WebKit), com mais de 10: nem tenta — devolve "failed" pra quem
   * chamou cair na impressão. */
  const acimaDoLimite = files.length > LIMITE_DE_ARQUIVOS_CHROMIUM && !aparelhoDaApple();
  if (!acimaDoLimite && typeof navigator !== "undefined" && navigator.canShare?.({ files })) {
    try {
      await navigator.share({ files, title: titulo });
      return fim("shared", "web");
    } catch (e) {
      return fim((e as Error)?.name === "AbortError" ? "cancelled" : "failed", (e as Error)?.name === "NotAllowedError" ? "web-recusado" : "web");
    }
  }
  if (isNativeShell()) return fim("failed", "sem-share");
  if (acimaDoLimite && typeof navigator !== "undefined" && typeof navigator.share === "function" && /Android|Mobile/i.test(navigator.userAgent || "")) {
    // celular Chromium: 12 <a download> seguidos são bloqueados/viram 12 avisos — melhor a impressão (quem chamou decide)
    return fim("failed", "limite-10");
  }
  blobs.forEach((b, i) => baixar(b, nomes[i], 30_000));
  return fim("downloaded", "download");
}

/* ------------------------------------------------------------------ guardar no aparelho (22/12) */

/** Guardar abre a folha do sistema neste aparelho? No iPhone, sim: quem guarda nas Fotos é o "Salvar Imagem" dela. */
export const guardarAbreFolha = (): boolean =>
  isNativeShell() ? !isAndroid() : aparelhoDaApple() && typeof navigator.canShare === "function";

/**
 * GUARDAR, sem escolher com quem dividir (22/12): imagens ou vídeos prontos, uma ou várias.
 *  · App no Android: direto na galeria (Pictures/CORE e Movies/CORE), num toque e sem permissão. Antes do Android 11 o
 *    sistema recusa, e aí abre a folha do sistema.
 *  · iPhone, no app e no Safari: a folha do sistema (o link de baixar mandaria pro app Arquivos, não pras Fotos).
 *  · Navegador no Android e no PC: baixa.
 */
export async function guardarNoAparelho(blobs: Blob[], nomes: string[], titulo: string, origem: string): Promise<ResultadoCompartilhar> {
  const video = blobs[0]?.type === "video/mp4";
  const fim = (via: string): ResultadoCompartilhar => {
    trackEvent("compartilhar_resultado", { origem, resultado: "downloaded", via, ...(video ? { tipo: "video" } : {}), ...(blobs.length > 1 ? { arquivos: blobs.length } : {}) });
    return "downloaded";
  };
  if (isNativeShell() && isAndroid()) {
    try {
      const { Filesystem, Directory } = await import("@capacitor/filesystem");
      const agora = Date.now().toString(36); // o nome não se repete: guardar de novo não apaga o que já está lá
      for (let i = 0; i < blobs.length; i++)
        await gravar(Filesystem, { path: `${video ? "Movies" : "Pictures"}/CORE/${nomes[i].replace(/(\.\w+)$/, `-${agora}$1`)}`, directory: Directory.ExternalStorage, recursive: true }, blobs[i]);
      return fim("galeria");
    } catch { /* sem acesso à galeria: a folha do sistema */ }
  } else if (!isNativeShell() && !guardarAbreFolha()) {
    blobs.forEach((b, i) => baixar(b, nomes[i], 30_000));
    return fim("download");
  }
  return blobs.length > 1 ? compartilharImagens(blobs, nomes, titulo, origem) : (video ? compartilharVideo : compartilharImagem)(blobs[0], nomes[0], titulo, origem);
}
