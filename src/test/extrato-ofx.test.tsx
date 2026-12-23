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
import { parseExtrato, suggestCategory } from "@/lib/extrato-parser";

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
  it("UTF-8 com uma letra estragada: só ela sai feia, os outros nomes seguem certos", async () => {
    escolher(IPHONE, new File(["Data;Histórico;Valor\n20/12/2026;Farmácia São João;-25,90\n21/12/2026;Padaria Pã\uFFFD;-8,00"], "extrato.csv", { type: "text/csv" }));
    await screen.findByText("Revisar importação");
    expect(screen.getByText("Farmácia São João")).toBeInTheDocument();
  });
  it("arquivo da nuvem que não abre: avisa e o botão volta", async () => {
    vi.spyOn(FileReader.prototype, "readAsText").mockImplementation(function (this: FileReader) { setTimeout(() => this.onerror?.(new ProgressEvent("error") as ProgressEvent<FileReader>)); });
    escolher(ANDROID, new File(["x"], "extrato.csv", { type: "text/csv" }));
    await waitFor(() => expect(avisos.error).toHaveBeenCalledWith("Não deu pra ler esse arquivo. Baixa ele no celular e tenta de novo."));
    expect(screen.getByRole("button", { name: /Importar extrato/ })).toBeEnabled();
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

describe("CSV do banco: a coluna certa vira o nome do gasto", () => {
  const ler = (...linhas: string[]) => parseExtrato(linhas.join("\n"));
  it("conta do Nubank: a Descrição, não o código da coluna Identificador", () => {
    const tx = ler("Data,Valor,Identificador,Descrição", "20/12/2026,-45.90,6580a1b2-1111-4c3d,Compra no débito - Farmacia Teste", "21/12/2026,-30.00,6580a1b2-2222-4c3d,Transferência enviada pelo Pix - Fulana");
    expect(tx.map((t) => t.description)).toEqual(["Compra no débito - Farmacia Teste", "Transferência enviada pelo Pix - Fulana"]);
    expect(suggestCategory(tx[0].description, {})).toBe("farmacia");
  });
  it("conta, período e saldo antes do cabeçalho: acha o cabeçalho, e 'Data Lançamento' não vira o nome", () => {
    const antes = ["Extrato Conta Corrente", "Conta ;123456", "Período ;01/12/2026 a 20/12/2026", "Saldo ;1.234,56", ""];
    const linhas = ["Data Lançamento;Histórico;Descrição;Valor;Saldo", "20/12/2026;Pix enviado;Padaria Teste;-25,90;1.208,66"];
    const certo = [{ date: "2026-12-20", description: "Padaria Teste", amount: -25.9 }];
    expect(ler(...antes, ...linhas)).toEqual(certo);
    expect(ler(...linhas)).toEqual(certo);
    expect(ler("Data Lançamento;Valor;Saldo", "20/12/2026;-25,90;10,00")).toEqual([{ ...certo[0], description: "Lançamento" }]);
    // um resumo com data e valor em cima não é o cabeçalho
    expect(ler("Extrato", "Saldo na data 19/12/2026;Valor 1.234,56;Doc 987", ...linhas)).toEqual(certo);
  });
  it("Descrição vazia: vale o Histórico daquela linha", () => {
    expect(ler("Data;Histórico;Descrição;Valor", "20/12/2026;Supermercado Dia;;-25,90", "21/12/2026;Compra;Padaria;-8,00").map((t) => t.description)).toEqual(["Supermercado Dia", "Padaria"]);
  });
  it("o CSV que o próprio app exporta segue no aviso (os gastos dele são positivos e virariam receita)", () => {
    expect(ler("DESPESAS", "Tipo;Descrição;Categoria;Valor;Data;Forma de pagamento", "Fixa;Aluguel;Casa;1200,00;05/12/2026;Pix")).toEqual([]);
    expect(ler("RECEITAS", "Descrição;Valor;Data", "Salário;3000,00;05/12/2026", "DESPESAS", "Tipo;Descrição;Categoria;Valor;Data", "Fixa;Aluguel;Casa;1200,00;05/12/2026")).toEqual([]);
    // salvo de novo numa planilha, a 1ª linha ganha as colunas vazias
    expect(ler("DESPESAS;;;;;", "Tipo;Descrição;Categoria;Valor;Data;Forma de pagamento", "Fixa;Aluguel;Casa;1200,00;05/12/2026;Pix")).toEqual([]);
    expect(ler("DESPESAS,,,,,", "Tipo,Descrição,Categoria,Valor,Data,Forma de pagamento", 'Fixa,Aluguel,Casa,"1200,00",05/12/2026,Pix')).toEqual([]);
  });
  it("valor com letra no fim não vira um valor cem vezes maior", () => {
    expect(ler("Data;Descrição;Valor", "20/12/2026;Mercado;150,00D", "21/12/2026;Padaria;-8,00", "22/12/2026;Salário;R$ 3.000,00", "23/12/2026;Ajuste;+10.50").map((t) => [t.description, t.amount]))
      .toEqual([["Padaria", -8], ["Salário", 3000], ["Ajuste", 10.5]]);
  });
  it("Mercado Pago: o nome vem do TRANSACTION_TYPE", () => {
    expect(ler("INITIAL_BALANCE;CREDITS;DEBITS;FINAL_BALANCE", "100,00;50,00;-25,90;124,10", "RELEASE_DATE;TRANSACTION_TYPE;REFERENCE_ID;TRANSACTION_NET_AMOUNT;PARTIAL_BALANCE", "20-12-2026;Pagamento com QR Pix Padaria;123456;-25,90;74,10", "21-12-2026;Transferência Pix recebida Ana;123457;50,00;124,10"))
      .toEqual([{ date: "2026-12-20", description: "Pagamento com QR Pix Padaria", amount: -25.9 }, { date: "2026-12-21", description: "Transferência Pix recebida Ana", amount: 50 }]);
  });
  it("o que já lia certo continua: fatura do Nubank, e só o Identificador quando não há outro nome", () => {
    expect(ler("date,title,amount", "2026-12-20,Ifood,45.90")).toEqual([{ date: "2026-12-20", description: "Ifood", amount: 45.9 }]);
    expect(ler("Data,Valor,Identificador", "20/12/2026,-45.90,abc")).toEqual([{ date: "2026-12-20", description: "abc", amount: -45.9 }]);
    expect(ler("Relatório de data e valor", "20/12/2026;-45,90")).toEqual([]);
    expect(ler("qualquer coisa", "sem coluna nenhuma")).toEqual([]);
  });
});
