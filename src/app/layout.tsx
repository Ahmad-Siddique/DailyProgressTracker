import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { QueryProvider } from "@/components/providers/query-provider";
import { THEME_MODES } from "@/lib/themes";

// Self-hosted latin variable fonts, loaded through next/font/local. A build
// must not depend on a live Google Fonts fetch: Vercel builds failed in
// next/font/google when that fetch returned an error page.
const dmSans = localFont({
  src: "./fonts/dm-sans-latin-var.woff2",
  variable: "--font-sans",
  weight: "100 1000",
  display: "swap",
});
const sora = localFont({
  src: "./fonts/sora-latin-var.woff2",
  variable: "--font-display",
  weight: "100 800",
  display: "swap",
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
const THEME_INIT_SCRIPT = `(function(){try{var M=${JSON.stringify(THEME_MODES)};var stored=localStorage.getItem("dayboard-theme");var dark=window.matchMedia("(prefers-color-scheme: dark)").matches;var mode,id;if(stored==="light"){mode="light";id="sandstone";}else if(stored==="dark"){mode="dark";id="ink";}else if(stored&&M[stored]){mode=M[stored];id=stored;}else{mode=dark?"dark":"light";id=dark?"ink":"sandstone";}var root=document.documentElement;root.classList.remove("light","dark");root.classList.add(mode);root.setAttribute("data-theme",id);root.style.colorScheme=mode;}catch(e){}})();`;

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
