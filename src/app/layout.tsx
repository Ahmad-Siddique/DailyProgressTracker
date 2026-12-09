import type { Metadata, Viewport } from "next";
import { DM_Sans, Sora } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { QueryProvider } from "@/components/providers/query-provider";

const dmSans = DM_Sans({
  subsets: ["latin"],
  variable: "--font-sans",
  weight: ["400", "500", "600", "700"],
});
const sora = Sora({
  subsets: ["latin"],
  variable: "--font-display",
  weight: ["500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Dayboard",
  description: "Private daily tracker for tasks, goals, money, and savings.",
  applicationName: "Dayboard",
  manifest: "/manifest.webmanifest",
  formatDetection: { telephone: false, email: false, address: false },
  appleWebApp: {
    capable: true,
    title: "Dayboard",
    statusBarStyle: "default",
  },
  other: {
    // Next emits the standard mobile-web-app-capable; older iOS still reads this.
    "apple-mobile-web-app-capable": "yes",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#faf9f7" },
    { media: "(prefers-color-scheme: dark)", color: "#161412" },
  ],
};

/**
 * Applies the saved theme before first paint. This keeps the dark theme
 * flash-free without reading the profile on the server, which used to cost an
 * auth call and a database read on every navigation.
 */
const THEME_INIT_SCRIPT = `(function(){try{var stored=localStorage.getItem("dayboard-theme");var dark=window.matchMedia("(prefers-color-scheme: dark)").matches;var resolved=stored==="dark"||(stored!=="light"&&dark)?"dark":"light";var root=document.documentElement;root.classList.remove("light","dark");root.classList.add(resolved);}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${dmSans.variable} ${sora.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="font-sans">
        <ThemeProvider defaultTheme="system" attribute="class">
          <QueryProvider>{children}</QueryProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
