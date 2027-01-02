import type { Metadata, Viewport } from "next";
import { Didact_Gothic } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";

const didactGothic = Didact_Gothic({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-didact-gothic",
});

const liberationMono = localFont({
  src: "./fonts/LiberationMono-Regular.woff2",
  weight: "400",
  style: "normal",
  variable: "--font-liberation-mono",
});

export const metadata: Metadata = {
  title: "Words That Sound Like...",
  description:
    "Find words that sound like a given word, supporting multiple languages.",
};

export const viewport: Viewport = {
  themeColor: "#39424e",
  colorScheme: "dark",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${didactGothic.variable} ${liberationMono.variable} bg-primary font-sans text-white antialiased selection:bg-white/90 selection:text-ink`}
      >
        {children}
      </body>
    </html>
  );
}
