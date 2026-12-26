import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { medicaoTextos } from "./vite-plugin-medicao-textos";

export default defineConfig({
  // o mesmo dicionário do build (virtual:medicao-textos) — o teste de privacidade da medição total usa o de verdade
  plugins: [react(), medicaoTextos(path.resolve(__dirname))],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    // 27/09: os testes de ciclo inteiro (Treino, Conquistas) levam 5–9 s na suíte cheia com a
    // máquina carregada (emulador/simulador) e o padrão de 5 s derrubava o hook de push sem bug nenhum.
    // 26/12: de 15 pra 30 s — cabe uma espera inteira (12 s, src/test/setup.ts) e o resto do teste.
    testTimeout: 30_000,
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
});
