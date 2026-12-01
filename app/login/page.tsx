import { Suspense } from "react";
import LoginForm from "./LoginForm";

export const metadata = { title: "Entrar — Gerenciador de Cartões" };

export default function LoginPage() {
  return (
    <div className="login-page">
      <div className="login-card">
        <h1>Gerenciador de Cartões</h1>
        <p className="muted">Entre com seu usuário e senha.</p>
        {/* LoginForm lê ?next= da URL, que só existe na requisição. */}
        <Suspense fallback={<p className="muted">Carregando…</p>}>
          <LoginForm />
        </Suspense>
      </div>
    </div>
  );
}
