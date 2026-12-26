/**
 * v1029 — D: "Você quis dizer fulana@gmail.com?" nas telas do app que pedem e-mail (/entrar, /auth). A regra é a da
 * landing, que saiu pra lib/email-sugestao sem mudar (a landing reexporta de ./regras).
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

const guiado = vi.hoisted(() => ({ v: true })); // no app a tela do código é a guiada; no site, a de sempre
vi.mock("@/lib/entrar-codigo", () => ({ entrarCodigoLigado: () => guiado.v }));
vi.mock("@/lib/analytics", async (orig) => ({
  ...(await orig<typeof import("@/lib/analytics")>()),
  trackEvent: () => {},
  instalouVindoDoSite: () => false,
}));
vi.mock("@/lib/native-shell", async (orig) => ({ ...(await orig<typeof import("@/lib/native-shell")>()), isNativeShell: () => true }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: null, loading: false, signIn: vi.fn(), signUp: vi.fn() }) }));
vi.mock("@/hooks/use-user-data", () => ({ useUserData: () => ({ set: () => {} }) }));
const otp = vi.hoisted(() => ({ erro: null as null | { message: string } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { signOut: async () => ({}), signInWithOtp: async () => ({ error: otp.erro }), verifyOtp: async () => ({ error: null }), resetPasswordForEmail: async () => ({ error: null }) } } }));
vi.mock("@/lib/auth-nativo", () => ({ entrarComGoogle: async () => ({ error: { message: "x" } }), entrarComApple: async () => ({ error: { message: "x" } }) }));
vi.mock("@/components/app/RestaurarCompras", () => ({ RestaurarCompras: () => null }));

import Entrar from "@/pages/Entrar";
import Auth from "@/pages/Auth";
import ResetPassword from "@/pages/ResetPassword";
import { sugestaoDeEmail } from "@/lib/email-sugestao";
import { sugestaoDeEmail as daLanding } from "@/landing/regras";

afterEach(cleanup);

const montar = (url: string) => render(
  <MemoryRouter initialEntries={[url]}>
    <Routes>
      <Route path="/entrar" element={<Entrar />} />
      <Route path="/auth" element={<Auth />} />
      <Route path="/reset-password" element={<ResetPassword />} />
    </Routes>
  </MemoryRouter>,
);

describe("a regra", () => {
  it("é a MESMA função da landing (nada mudou lá)", () => {
    expect(daLanding).toBe(sugestaoDeEmail);
    expect(sugestaoDeEmail("Fulana@Gmial.com")).toBe("fulana@gmail.com");
    expect(sugestaoDeEmail("fulana@hotmail.con")).toBe("fulana@hotmail.com");
    expect(sugestaoDeEmail("fulana@gmail.com")).toBeNull();
    expect(sugestaoDeEmail("fulana")).toBeNull();
  });
});

describe("/entrar: só depois que o login falhou", () => {
  afterEach(() => { guiado.v = true; });
  it.each([["no app", true], ["no site", false]])("%s: digitar o e-mail errado não sugere nada; o código num e-mail sem conta falha e aí a sugestão aparece e corrige", async (_onde, v) => {
    guiado.v = v;
    otp.erro = { message: "Signups not allowed for otp" };
    montar("/entrar");
    const campo = screen.getByLabelText(/Seu e-mail/i) as HTMLInputElement;
    fireEvent.change(campo, { target: { value: "fulana@gmial.com" } });
    expect(screen.queryByTestId("sugestao-email")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /código/i }));
    const s = await screen.findByTestId("sugestao-email");
    expect(s.textContent).toBe("Você quis dizer fulana@gmail.com?");
    fireEvent.click(s);
    expect(campo.value).toBe("fulana@gmail.com");
    expect(screen.queryByTestId("sugestao-email")).toBeNull();
    otp.erro = null;
  });
});

describe("/auth", () => {
  it("criar conta: a sugestão aparece ao digitar e o toque corrige", () => {
    montar("/auth?signup=1");
    const campo = screen.getByPlaceholderText("seu@gmail.com") as HTMLInputElement;
    fireEvent.change(campo, { target: { value: "ana@outlok.com" } });
    fireEvent.click(screen.getByTestId("sugestao-email"));
    expect(campo.value).toBe("ana@outlook.com");
  });
  it("entrar: ao digitar, nada (só depois de errar)", () => {
    montar("/auth");
    fireEvent.change(screen.getByPlaceholderText("seu@gmail.com"), { target: { value: "ana@outlok.com" } });
    expect(screen.queryByTestId("sugestao-email")).toBeNull();
  });
});

describe("/reset-password", () => {
  it("a sugestão aparece ao digitar (o link iria pro nada)", () => {
    montar("/reset-password");
    const campo = screen.getByPlaceholderText("seu@email.com") as HTMLInputElement;
    fireEvent.change(campo, { target: { value: "bia@hotmial.com" } });
    fireEvent.click(screen.getByTestId("sugestao-email"));
    expect(campo.value).toBe("bia@hotmail.com");
  });
});
