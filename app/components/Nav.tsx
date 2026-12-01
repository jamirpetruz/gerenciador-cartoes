"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/faturas", label: "Faturas" },
  { href: "/nova-compra", label: "Nova compra" },
  { href: "/compras", label: "Compras" },
  { href: "/cartoes", label: "Cartões" },
];
const ADMIN_TABS = [{ href: "/usuarios", label: "Usuários" }];

function Tabs({ pathname, isAdmin }: { pathname: string | null; isAdmin: boolean }) {
  const tabs = isAdmin ? [...TABS, ...ADMIN_TABS] : TABS;
  return (
    <nav className="tabs">
      {tabs.map((t) => {
        const active = !!pathname && (pathname === t.href || pathname.startsWith(`${t.href}/`));
        return (
          <Link key={t.href} href={t.href} className={active ? "tab active" : "tab"}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

function ActiveTabs({ isAdmin }: { isAdmin: boolean }) {
  return <Tabs pathname={usePathname()} isAdmin={isAdmin} />;
}

/** O caminho só é conhecido na requisição: as abas aparecem já no pré-render,
 *  e o destaque da aba atual entra em seguida. A aba Usuários só aparece
 *  para administradores (a API também confere). */
export default function Nav({ isAdmin }: { isAdmin: boolean }) {
  return (
    <Suspense fallback={<Tabs pathname={null} isAdmin={isAdmin} />}>
      <ActiveTabs isAdmin={isAdmin} />
    </Suspense>
  );
}
