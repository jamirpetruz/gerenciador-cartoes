import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Gerenciador de Cartões",
  description: "Controle de compras, parcelas e faturas",
};

/** Layout raiz: só a página. O cabeçalho e o menu ficam em app/(app)/layout.tsx,
 *  que exige login; a tela de login usa só este layout. */
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
