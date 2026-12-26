// Quando a RevenueCat falha ao mostrar as compras, o vitalício da loja não pode ser cortado: falha não é "não comprou nada".
// Roda a função de verdade (o fonte das duas), com a RevenueCat e o banco de mentira, sem rede.
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";

type Linha = { id: string; status: string; payment_method: string };
type Conferir = (admin: unknown, userId: string, email: string | null) => Promise<{ subscribed: boolean; reason?: string }>;

const abrir = (funcao: string): Conferir => {
  const fonte = readFileSync(resolve(__dirname, `../../supabase/functions/${funcao}/index.ts`), "utf8").replace(/^import [\s\S]*?;\n/gm, "");
  const js = ts.transpileModule(fonte, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  return new Function("serve", "createClient", "Deno", "console", `${js}\nreturn reconciliarRevenueCat;`)(
    () => {}, () => ({}), { env: { get: () => "chave-de-mentira" } }, { log: () => {}, error: () => {}, warn: () => {} },
  );
};

/** banco de mentira: guarda as linhas da loja e o que foi cortado ou gravado */
const banco = (linhas: Linha[]) => {
  const cortes: string[] = [], gravadas: unknown[] = [];
  const consulta = (mudar?: Partial<Linha>) => {
    const filtros: ((l: Linha) => boolean)[] = [];
    const q = {
      select: () => q, order: () => q, limit: () => q, in: () => q, not: () => q, gte: () => q, maybeSingle: () => q,
      eq: (c: keyof Linha, v: string) => { if (c === "payment_method") filtros.push((l) => l[c] === v); return q; },
      neq: (c: keyof Linha, v: string) => { filtros.push((l) => l[c] !== v); return q; },
      then: (ok: (r: { data: Linha[]; error: null }) => unknown) => {
        const achadas = linhas.filter((l) => filtros.every((f) => f(l)));
        if (mudar) for (const l of achadas) { Object.assign(l, mudar); cortes.push(l.id); }
        return Promise.resolve({ data: achadas, error: null }).then(ok);
      },
    };
    return q;
  };
  return { cortes, gravadas, from: () => ({ select: () => consulta(), update: (m: Partial<Linha>) => consulta(m), insert: async () => ({ error: null }), upsert: async (r: unknown) => { gravadas.push(r); return { error: null }; } }) };
};

const revenueCat = (compras: () => Response, assinaturas: unknown[] = []) =>
  vi.stubGlobal("fetch", vi.fn(async (u: string) => {
    if (u.endsWith("/purchases")) return compras();
    if (u.endsWith("/subscriptions")) return Response.json({ items: assinaturas });
    if (u.endsWith("/products")) return Response.json({ items: [{ id: "prodV", store_identifier: "core_vitalicio_97" }, { id: "prodA", store_identifier: "core_anual_97" }] });
    return new Response("{}", { status: 200 });
  }));
const vitalicioDaLoja = (): Linha[] => [{ id: "loja", status: "active", payment_method: "play_store" }, { id: "pix", status: "active", payment_method: "pix" }];

afterEach(() => vi.unstubAllGlobals());

describe.each(["revenuecat-sync", "revenuecat-webhook"])("%s: a RevenueCat não mostrou as compras", (funcao) => {
  it.each([500, 503, 429])("erro %i: o acesso fica como está e a função avisa que falhou", async (status) => {
    revenueCat(() => new Response("fora do ar", { status }));
    const b = banco(vitalicioDaLoja());
    await expect(abrir(funcao)(b, "u1", null)).rejects.toThrow("compras ilegíveis");
    expect(b.cortes).toEqual([]);
  });

  it("a rede caiu no meio: também não corta", async () => {
    revenueCat(() => { throw new TypeError("rede"); });
    const b = banco(vitalicioDaLoja());
    await expect(abrir(funcao)(b, "u1", null)).rejects.toThrow("compras ilegíveis");
    expect(b.cortes).toEqual([]);
  });

  it("leu e não tem compra nenhuma: corta a linha da loja, e só ela, como antes", async () => {
    for (const vazio of [() => Response.json({ items: [] }), () => new Response("não conheço", { status: 404 })]) {
      revenueCat(vazio);
      const b = banco(vitalicioDaLoja());
      expect(await abrir(funcao)(b, "u1", null)).toMatchObject({ subscribed: false, reason: "expirou" });
      expect(b.cortes).toEqual(["loja"]);
    }
  });

  it("compra devolvida corta, como antes", async () => {
    revenueCat(() => Response.json({ items: [{ id: "c1", product_id: "prodV", status: "refunded" }] }));
    const b = banco(vitalicioDaLoja());
    expect(await abrir(funcao)(b, "u1", null)).toMatchObject({ subscribed: false, reason: "expirou" });
  });
});
