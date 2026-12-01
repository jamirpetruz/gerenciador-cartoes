import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import UsersManager from "./UsersManager";

export default function UsuariosPage() {
  return (
    <Suspense fallback={<p className="muted">Carregando…</p>}>
      <AdminOnly />
    </Suspense>
  );
}

/** Só administradores veem esta tela (a API /api/users também confere). */
async function AdminOnly() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!user.is_admin) redirect("/faturas");
  return <UsersManager currentUserId={user.id} />;
}
