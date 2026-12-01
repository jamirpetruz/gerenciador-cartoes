import { Suspense, type ReactNode } from "react";
import { redirect } from "next/navigation";
import { getSessionUser, type SessionUser } from "@/lib/auth";
import Nav from "@/app/components/Nav";
import UserMenu from "@/app/components/UserMenu";

/**
 * Telas protegidas. A sessão é conferida no banco a cada acesso; sem sessão
 * válida (expirada, usuário desativado), volta para o login. A leitura da
 * sessão fica dentro de <Suspense>, como pede o Cache Components.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<Shell user={null}><p className="muted">Carregando…</p></Shell>}>
      <Authenticated>{children}</Authenticated>
    </Suspense>
  );
}

async function Authenticated({ children }: { children: ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return <Shell user={user}>{children}</Shell>;
}

function Shell({ user, children }: { user: SessionUser | null; children: ReactNode }) {
  return (
    <>
      <header className="header">
        <h1>Gerenciador de Cartões</h1>
        <span className="subtitle">Controle de compras, parcelas e faturas</span>
        {user && <UserMenu name={user.name} />}
      </header>
      <Nav isAdmin={!!user?.is_admin} />
      <main className="main">{children}</main>
    </>
  );
}
