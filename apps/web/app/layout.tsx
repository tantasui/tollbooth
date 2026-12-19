import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tollbooth",
  description: "Test and explore x402 / MPP agent payments on Stellar",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="top">
          <Link href="/" className="brand">Tollbooth</Link>
          <nav>
            <Link href="/check">Tester</Link>
            <Link href="/explorer">Explorer</Link>
          </nav>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
