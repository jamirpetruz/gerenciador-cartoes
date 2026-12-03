import { Suspense, type ReactNode } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { MENU_COOKIE, MENU_COLLAPSED } from "@/lib/menu";
import AppShell from "@/app/components/AppShell";

/**
 * Telas protegidas. A sessão é conferida no banco a cada acesso; sem sessão
 * válida (expirada, usuário desativado), volta para o login. A leitura da
 * sessão fica dentro de <Suspense>, como pede o Cache Components.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<LoadingShell />}>
      <Authenticated>{children}</Authenticated>
    </Suspense>
  );
}

async function Authenticated({ children }: { children: ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const collapsed = (await cookies()).get(MENU_COOKIE)?.value === MENU_COLLAPSED;
  return (
    <AppShell name={user.name} isAdmin={user.is_admin} initialCollapsed={collapsed}>
      {children}
    </AppShell>
  );
}

/** Moldura vazia enquanto a sessão é conferida. */
function LoadingShell() {
  return (
    <div className="shell">
      <header className="topbar"><h1>Gerenciador de Cartões</h1></header>
      <div className="shell-body">
        <div className="sidebar" />
        <main className="main"><p className="muted">Carregando…</p></main>
      </div>
    </div>
  );
}
