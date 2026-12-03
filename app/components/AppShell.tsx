"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MENU_COOKIE, MENU_COLLAPSED } from "@/lib/menu";
import UserMenu from "./UserMenu";

type Item = { href: string; label: string; icon: string; adminOnly?: boolean };
type Section = { id: string; label: string; items: Item[] };

// icon: traçado de um SVG 24x24.
const SECTIONS: Section[] = [
  {
    id: "movimentacao",
    label: "Movimentação",
    items: [
      { href: "/faturas", label: "Faturas", icon: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6" },
      { href: "/compras", label: "Compras", icon: "M6 8h12l1 13H5zM9 8V6a3 3 0 0 1 6 0v2" },
      { href: "/nova-compra", label: "Nova compra", icon: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8v8M8 12h8" },
    ],
  },
  {
    id: "cadastros",
    label: "Cadastros",
    items: [
      { href: "/cartoes", label: "Cartões", icon: "M3 6h18v12H3zM3 10h18M7 15h3" },
      { href: "/usuarios", label: "Usuários", adminOnly: true, icon: "M9 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM2 20c0-4 3-6 7-6s7 2 7 6M16 4.5a4 4 0 0 1 0 7M18 14.5c2.5.8 4 2.7 4 5.5" },
    ],
  },
  {
    id: "conta",
    label: "Minha conta",
    items: [
      { href: "/conta", label: "Minha senha", icon: "M5 11h14v10H5zM8 11V8a4 4 0 0 1 8 0v3M12 15v2" },
    ],
  },
];

const MOBILE = "(max-width: 760px)"; // igual ao @media do globals.css

function Icon({ path }: { path: string }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
         strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

/** Barra superior + menu lateral. Recolhido, o menu mostra só os ícones. */
export default function AppShell({ name, isAdmin, initialCollapsed, children }: {
  name: string;
  isAdmin: boolean;
  initialCollapsed: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [drawerOpen, setDrawerOpen] = useState(false); // só no celular
  const [closed, setClosed] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDrawerOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  function toggleMenu() {
    if (window.matchMedia(MOBILE).matches) {
      setDrawerOpen(!drawerOpen);
      return;
    }
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `${MENU_COOKIE}=${next ? MENU_COLLAPSED : ""}; path=/; max-age=31536000; samesite=lax`;
  }

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <div className={`shell${collapsed ? " collapsed" : ""}${drawerOpen ? " drawer-open" : ""}`}>
      <header className="topbar">
        <button type="button" className="menu-toggle" onClick={toggleMenu}
                aria-label="Abrir ou recolher o menu" aria-controls="menu-lateral">
          <Icon path="M4 6h16M4 12h16M4 18h16" />
        </button>
        <h1>Gerenciador de Cartões</h1>
        <UserMenu name={name} />
      </header>

      <div className="shell-body">
        <nav id="menu-lateral" className="sidebar" aria-label="Menu principal">
          {SECTIONS.map((section) => {
            const items = section.items.filter((i) => !i.adminOnly || isAdmin);
            const open = !closed[section.id];
            return (
              <div key={section.id} className="menu-section">
                <button type="button" aria-expanded={open}
                        className={`section-title${!open && items.some((i) => isActive(i.href)) ? " active" : ""}`}
                        onClick={() => setClosed({ ...closed, [section.id]: open })}>
                  {section.label}
                  <span className="chevron"><Icon path="M6 9l6 6 6-6" /></span>
                </button>
                <ul className={open ? "" : "section-closed"}>
                  {items.map((item) => (
                    <li key={item.href}>
                      <Link href={item.href} title={item.label}
                            className={`menu-item${isActive(item.href) ? " active" : ""}`}
                            aria-current={isActive(item.href) ? "page" : undefined}
                            onClick={() => setDrawerOpen(false)}>
                        <Icon path={item.icon} />
                        <span className="menu-label">{item.label}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </nav>
        <div className="backdrop" onClick={() => setDrawerOpen(false)} />
        <main className="main">{children}</main>
      </div>
    </div>
  );
}
