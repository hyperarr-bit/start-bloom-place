import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { decidir, motorDoModulo } from "@/components/compartilhar/prateleira/carregar-motor";
import * as embutido from "@/components/compartilhar/prateleira/motor-embutido";

// O app das lojas (motor 1) busca este arquivo no site. Mudou o motor: subir VERSAO e gerar de novo com
// npx esbuild src/components/compartilhar/prateleira/motor/index.js --bundle --format=esm --minify --target=es2020 --outfile=public/retro/motor-N.js
it("o versao.json aponta pro motor deste código, e o app antigo aceita", async () => {
  const v = JSON.parse(readFileSync("public/retro/versao.json", "utf8"));
  expect(v.versao).toBe(embutido.motor.versao);
  expect(decidir(v, { contrato: 1, versao: 1 }, null)).toEqual({ quem: "site", versao: v.versao, url: `https://www.coreaplicativo.com.br/retro/${v.arquivo}` });
  const site = motorDoModulo(await import(/* @vite-ignore */ `../../public/retro/${v.arquivo}`), 1);
  expect(site.versao).toBe(v.versao);
});
