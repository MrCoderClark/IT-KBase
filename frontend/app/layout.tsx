import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { THEME_INIT_SCRIPT } from "@/lib/security/theme-init-script";
import { readSiteSettings } from "@/lib/settings/store";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

export async function generateMetadata(): Promise<Metadata> {
  "use cache";
  const settings = await readSiteSettings().catch(() => null);
  const metadata: Metadata = {
    title: {
      default: "TechBase — IT Knowledge Hub",
      template: "%s · TechBase",
    },
    description:
      "Enterprise IT knowledge base. Turn Word docs and PDFs into structured, searchable, versioned runbooks.",
    applicationName: "TechBase",
    authors: [{ name: "TechBase" }],
  };
  const icon = settings?.logoUrl ?? "/techbase-icon.svg";
  metadata.icons = { icon, apple: icon };
  return metadata;
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F6F8FB" },
    { media: "(prefers-color-scheme: dark)", color: "#0A0F1C" },
  ],
  colorScheme: "light dark",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col bg-canvas text-fg">
        {children}
      </body>
    </html>
  );
}
