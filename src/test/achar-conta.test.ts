/**
 * ACHAR A CONTA DE QUEM PAGOU (28/12). A Supabase só entrega a lista de contas em páginas de 1.000. A busca lia uma de cada vez e parava na 30ª:
 * o acesso demorava pra entrar e conta que ficasse depois da 30ª deixava de ser achada. Trava (os totais daqui são de mentira):
 *   1. acha em qualquer página, sem teto, lendo em grupos; página com erro não inventa conta;
 *   2. quem pagou: cria primeiro (conta nova não lê lista nenhuma); e-mail que já tem conta cai na busca e nunca vira 2ª conta.
 */
import { describe, it, expect, vi } from "vitest";
import { PAGINAS_JUNTAS, acharConta } from "../../supabase/functions/_shared/destino-hoje";
import { acharLoginPorEmail } from "../../supabase/functions/_shared/admin-acoes-suporte";
import { acharContaHotmart, type AdminHotmart } from "../../supabase/functions/_shared/hotmart";

/** `total` contas "p<n>@x.com" (id u<n>), em páginas de 1.000, com 1 volta de rede por chamada */
function lista(total: number, o: { erroNaPagina?: number } = {}) {
  const paginas: number[] = []; let voltas = 0, naRede = 0;
  const listUsers = async ({ page, perPage }: { page: number; perPage: number }) => {
    paginas.push(page); if (naRede++ === 0) voltas++;
    await new Promise((r) => setTimeout(r, 1)); naRede--;
    if (page === o.erroNaPagina) return { data: { users: [] }, error: { message: "fora do ar" } };
    const de = (page - 1) * perPage, n = Math.max(0, Math.min(perPage, total - de));
    return { data: { users: Array.from({ length: n }, (_, i) => ({ id: `u${de + i + 1}`, email: i === 0 ? null : `P${de + i + 1}@x.com` })) }, error: null };
  };
  return { admin: { auth: { admin: { listUsers } } } as never, paginas, voltas: () => voltas };
}

describe("achar a conta pelo e-mail", () => {
  it("na 1ª página: 1 leitura só", async () => {
    const l = lista(12_600);
    expect(await acharConta(l.admin, "p500@x.com")).toBe("u500");
    expect(l.paginas).toEqual([1]);
  });
  it("na última de 13 páginas: poucas voltas de rede (era 1 por página)", async () => {
    const l = lista(12_600);
    expect(await acharConta(l.admin, "p12599@x.com")).toBe("u12599");
    expect(l.voltas()).toBe(1 + Math.ceil(12 / PAGINAS_JUNTAS));
  });
  it("mais de 30 páginas: a conta antiga continua sendo achada (parava na 30ª)", async () => {
    expect(await acharConta(lista(47_300).admin, "p47250@x.com")).toBe("u47250");
    expect(await acharLoginPorEmail(lista(47_300).admin, " P47250@X.com ")).toBe("u47250"); // o painel de suporte usa a mesma busca
  });
  it("não existe: para quando a lista acaba (também com total redondo e sem nenhuma conta)", async () => {
    for (const total of [0, 1, 999, 1_000, 6_000, 12_600]) {
      const l = lista(total);
      expect(await acharConta(l.admin, "ninguem@x.com")).toBeNull();
      expect(Math.max(...l.paginas)).toBeLessThanOrEqual(Math.floor(total / 1000) + 1 + PAGINAS_JUNTAS);
    }
  });
  it("página com erro: usa o que achou nas outras; sem achar, null", async () => {
    expect(await acharConta(lista(12_600, { erroNaPagina: 4 }).admin, "p5500@x.com")).toBe("u5500");
    expect(await acharConta(lista(12_600, { erroNaPagina: 4 }).admin, "p12599@x.com")).toBeNull();
    expect(await acharConta(lista(12_600, { erroNaPagina: 1 }).admin, "p500@x.com")).toBeNull();
  });
});

describe("a conta de quem pagou", () => {
  const admin = (existe: boolean) => {
    const createUser = vi.fn(async (a: { email: string }) => (existe ? { data: { user: null }, error: { message: "email_exists" } } : { data: { user: { id: "u_nova", email: a.email } }, error: null }));
    return { createUser, admin: { auth: { admin: { createUser } } } as unknown as AdminHotmart };
  };
  it("conta nova: cria direto, sem ler a lista de contas", async () => {
    const a = admin(false), acharConta = vi.fn(async () => null);
    expect(await acharContaHotmart(a.admin, { refUserId: null, email: "ana@x.com", acharConta })).toEqual({ userId: "u_nova", email: "ana@x.com", via: "nova" });
    expect(acharConta).not.toHaveBeenCalled();
  });
  it("e-mail que já tem conta: o login recusa a 2ª e a compra vai pra conta que existe", async () => {
    const a = admin(true), acharConta = vi.fn(async () => "u_antiga");
    expect(await acharContaHotmart(a.admin, { refUserId: null, email: "ana@x.com", acharConta })).toEqual({ userId: "u_antiga", email: "ana@x.com", via: "email" });
    expect(a.createUser).toHaveBeenCalledTimes(1);
  });
  it("a lista falhou na 1ª busca: procura mais uma vez antes de desistir", async () => {
    const acharConta = vi.fn<(e: string) => Promise<string | null>>().mockResolvedValueOnce(null).mockResolvedValueOnce("u_antiga");
    expect(await acharContaHotmart(admin(true).admin, { refUserId: null, email: "ana@x.com", acharConta })).toMatchObject({ userId: "u_antiga", via: "email" });
  });
  it("não criou e não achou (fora do ar): null, e quem chama não perde a venda (alarme e reenvio de sempre)", async () => {
    expect(await acharContaHotmart(admin(true).admin, { refUserId: null, email: "ana@x.com", acharConta: async () => { throw new Error("rede"); } })).toBeNull();
  });
});
