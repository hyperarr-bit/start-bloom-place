/**
 * CHAMADO DE 22/12 (Android 142): "como eu importo o extrato, ele não deixa anexar pdf".
 * Visto no emulador e no Simulador: os dois celulares apagavam também o .ofx no seletor (não conhecem a extensão), então quem
 * seguia o nosso passo a passo ("escolha OFX, de preferência") não conseguia tocar no arquivo.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { UserDataContext, type UserDataContextType } from "@/hooks/use-user-data";
import { ImportExtrato } from "@/components/finance/ImportExtrato";

vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ isSubscribed: true, user: null }) }));
const avisos = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast: avisos }));

const loja: UserDataContextType = { get: <T,>(_k: string, f: T) => f, set: () => undefined, loaded: true, isGuest: true, fetchKey: async () => null };
const abrir = (aparelho: string) => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(aparelho);
  const { container } = render(<MemoryRouter><UserDataContext.Provider value={loja}><ImportExtrato expenses={[]} incomes={[]} setExpenses={vi.fn()} setIncomes={vi.fn()} /></UserDataContext.Provider></MemoryRouter>);
  return container.querySelector('input[type="file"]') as HTMLInputElement;
};
const escolher = (aparelho: string, arquivo: File) => fireEvent.change(abrir(aparelho), { target: { files: [arquivo] } });
/** o arquivo como o banco salva: um byte por letra (Windows-1252) */
const bytes1252 = (t: string) => Uint8Array.from(t, (c) => c.charCodeAt(0));
const ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-A546E; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.0.0 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const ofx = (memo: string) => `OFXHEADER:100\nDATA:OFXSGML\nENCODING:USASCII\nCHARSET:1252\n\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>BRL<BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261220120000[-3:BRT]<TRNAMT>-25.90<FITID>a1<MEMO>${memo}</STMTTRN></BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
const NAO_E_EXTRATO = "Não achei lançamentos nesse arquivo. Exporta como OFX ou CSV no app do banco.";

afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); });

describe("Importar extrato: o OFX pode ser escolhido no celular", () => {
  it("Android sem filtro; iPhone e computador com o tipo genérico na lista (só a extensão deixava o .ofx apagado)", () => {
    expect(abrir(ANDROID).getAttribute("accept")).toBeNull();
    expect(abrir(IPHONE).getAttribute("accept")).toBe("application/octet-stream,.ofx,.csv,.txt");
  });
  it("o .ofx que chega sem tipo abre a revisão", async () => {
    escolher(ANDROID, new File([ofx("Padaria Teste")], "extrato.ofx", { type: "application/octet-stream" }));
    await screen.findByText("Revisar importação");
    expect(screen.getByText("Padaria Teste")).toBeInTheDocument();
  });
  it("OFX salvo em Windows-1252: o acento chega certo", async () => {
    escolher(IPHONE, new File([bytes1252(ofx("PADARIA SÃO JOÃO"))], "extrato.ofx"));
    await screen.findByText("Revisar importação");
    expect(screen.getByText("PADARIA SÃO JOÃO")).toBeInTheDocument();
  });
  it("CSV em Windows-1252 com a coluna Histórico: a descrição é achada", async () => {
    escolher(IPHONE, new File([bytes1252("Data;Histórico;Valor\n20/12/2026;Farmácia Teste;-25,90")], "extrato.csv", { type: "text/csv" }));
    await screen.findByText("Revisar importação");
    expect(screen.getByText("Farmácia Teste")).toBeInTheDocument();
  });
  it("CSV em UTF-8 segue igual", async () => {
    escolher(IPHONE, new File(["Data;Histórico;Valor\n20/12/2026;Farmácia Teste;-25,90"], "extrato.csv", { type: "text/csv" }));
    await screen.findByText("Revisar importação");
    expect(screen.getByText("Farmácia Teste")).toBeInTheDocument();
  });
  it("PDF: nada de revisão, só o aviso do que exportar, e o botão volta", async () => {
    const pdf = "%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n20/12/2026 PADARIA TESTE -25,90\nstream\nx\u009c+\u0000ÿþ;,;,\nendstream\n%%EOF";
    escolher(ANDROID, new File([bytes1252(pdf)], "extrato.pdf", { type: "application/pdf" }));
    await waitFor(() => expect(avisos.error).toHaveBeenCalledWith(NAO_E_EXTRATO));
    expect(screen.queryByText("Revisar importação")).toBeNull();
    expect(screen.getByRole("button", { name: /Importar extrato/ })).toBeEnabled();
  });
  it("vídeo escolhido sem querer: avisa sem ler o arquivo", () => {
    const ler = vi.spyOn(FileReader.prototype, "readAsText");
    const video = new File(["x"], "festa.mp4", { type: "video/mp4" });
    Object.defineProperty(video, "size", { value: 300_000_000 });
    escolher(ANDROID, video);
    expect(avisos.error).toHaveBeenCalledWith(NAO_E_EXTRATO);
    expect(ler).not.toHaveBeenCalled();
  });
});
