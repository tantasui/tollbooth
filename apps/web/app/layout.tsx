import type { Metadata } from "next";
import localFont from "next/font/local";
import Link from "next/link";
import { Wordmark } from "./DotArt";
import { Nav } from "./Nav";
import "./globals.css";

const DESCRIPTION = "Test and explore x402 / MPP agent payments on Stellar";

// metadataBase makes the preview image URL absolute, which link unfurlers need.
export const metadata: Metadata = {
  metadataBase: new URL("https://tollbooth.brimble.app"),
  title: "Tollbooth",
  description: DESCRIPTION,
  openGraph: { type: "website", siteName: "Tollbooth", title: "Tollbooth", description: DESCRIPTION },
  twitter: { card: "summary_large_image", title: "Tollbooth", description: DESCRIPTION },
};

// Overpass (from US Highway Gothic) and Overpass Mono, Latin subset, served from this app.
// SIL Open Font License 1.1, see app/fonts/OFL.txt.
const sans = localFont({
  src: "./fonts/overpass-latin.woff2",
  weight: "100 900",
  variable: "--font-overpass",
  display: "swap",
});
const mono = localFont({
  src: "./fonts/overpass-mono-latin.woff2",
  weight: "300 700",
  variable: "--font-overpass-mono",
  display: "swap",
});

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>
        <a href="#main" className="skip">Skip to content</a>
        <header className="top">
          <Link href="/" className="brand">Tollbooth</Link>
          <Nav />
        </header>
        <main id="main" tabIndex={-1}>{children}</main>
        <footer className="site-foot meta">
          <Wordmark />
          <p>
            Tollbooth: developer tooling for agent payments on Stellar.{" "}
            <a href="https://github.com/tantasui/tollbooth">Source on GitHub</a>
          </p>
        </footer>
      </body>
    </html>
  );
}
