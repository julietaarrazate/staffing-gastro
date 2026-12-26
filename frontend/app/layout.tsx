import type { Metadata, Viewport } from "next";
import { Inter, Young_Serif, DM_Mono } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";
import { AuthProvider } from "@/lib/auth-context";
import TerminosNuevos from "@/components/TerminosNuevos";
import { ThemeProvider, THEME_INIT_SCRIPT } from "@/lib/theme";
import { THEME_COLOR_LIGHT } from "@/lib/theme-color";
import { PushPromptProvider } from "@/lib/push-prompt-context";
import { ToastProvider } from "@/components/ui";
import Navbar from "@/components/Navbar";
import BottomNav from "@/components/BottomNav";
import { AvisosProvider } from "@/lib/avisos";
import ImpersonationBanner from "@/components/ImpersonationBanner";
import EmailSinConfirmar from "@/components/EmailSinConfirmar";
import PerfilSinTerminar from "@/components/PerfilSinTerminar";
import CapturaOrigen from "@/components/CapturaOrigen";
import ActualizadorVersion from "@/components/ActualizadorVersion";
import RegistroServiceWorker from "@/components/RegistroServiceWorker";
import AvisoDelTelefono from "@/components/AvisoDelTelefono";
import MedicionVisitas from "@/components/MedicionVisitas";
import Analitica from "@/components/Analitica";
import { ICONO_V, SITE_URL } from "@/lib/site";
import { OG_COMUN, X_COMUN } from "@/lib/og";
import { LETRAS_PASE } from "@/components/landing/pase/letras";

// Inter: texto e interfaz (spec del diseñador). Reemplaza a Geist como sans
// por defecto de toda la app.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

// Shrikhand (OFL): la letra del «oído» (fileteado en components/landing/
// Filete.tsx, plano en el encabezado de la landing y de la app), desde el
// 2026-11-17 (antes Sancreek). Gorda e inclinada, como la letra fantasía del
// fileteado. Recorte local con sólo "o í d O ¡ !" (1,5 KB); si la marca usa
// otra palabra, regenerarlo:
//   pyftsubset Shrikhand-Regular.ttf --text="oídO¡!" --layout-features='*' \
//     --flavor=woff2 --output-file=app/fonts/shrikhand-oido.woff2
const shrikhand = localFont({
  src: "./fonts/shrikhand-oido.woff2",
  variable: "--font-shrikhand",
  weight: "400",
  adjustFontFallback: "Times New Roman",
});

// Young Serif: títulos de pantalla y titulares de la landing (`font-display`),
// desde el 2026-11-16. Libre (OFL). Reemplaza a Schibsted Grotesk (2026-10-18):
// el medidor de diseño marcó la letra de los títulos como neutra, sin voz.
// Tiene un solo peso (400): globals.css apaga la negrita sintética.
const youngSerif = Young_Serif({
  variable: "--font-young-serif",
  subsets: ["latin"],
  weight: "400",
  display: "swap",
});

// DM Mono (board v5.0): datos y precios — el precio de un turno, horarios,
// métricas. Reemplaza a Space Mono. Se expone como `font-mono`.
const dmMono = DM_Mono({
  variable: "--font-dm-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
});

// Las letras de «Pase» (Archivo, la tiza y la de la comanda) van en <html>
// desde el 2026-12-14 (ADR-0039): el adentro de la app también las usa, no
// sólo la landing y el acceso. Inter y Young Serif quedan para las landings
// anteriores (`.estilo-relieve`), que conservan sus letras.

const TAGLINE = "Personal gastronómico, ya.";
const DESCRIPTION =
  "Personal gastronómico por turno en Buenos Aires. Oído conecta locales gastronómicos con mozos, bartenders, cocineros, bacheros y baristas: publicás un turno y elegís a quién sumar.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `oído — ${TAGLINE}`, template: "%s — Oído" },
  description: DESCRIPTION,
  applicationName: "Oído",
  appleWebApp: {
    capable: true,
    title: "Oído",
    statusBarStyle: "default",
  },
  icons: {
    icon: [
      { url: `/favicon.ico${ICONO_V}`, sizes: "any" },
      { url: `/icon-192.png${ICONO_V}`, type: "image/png", sizes: "192x192" },
      { url: `/icon-512.png${ICONO_V}`, type: "image/png", sizes: "512x512" },
    ],
    apple: [{ url: `/apple-icon.png${ICONO_V}`, sizes: "180x180", type: "image/png" }],
  },
  openGraph: {
    title: `oído — ${TAGLINE}`,
    description: DESCRIPTION,
    // Sin `url`: este bloque lo heredan todas las páginas, y con "/" fijo
    // Términos, Privacidad, ingreso y registro se declaraban como la portada.
    // La dirección de cada página la da su `alternates.canonical`.
    ...OG_COMUN,
  },
  twitter: {
    ...X_COMUN,
    title: `oído — ${TAGLINE}`,
    description: DESCRIPTION,
  },
};

export const viewport: Viewport = {
  // El negro de arriba de cada pantalla (ADR-0039, 2026-12-14), igual de día
  // y de noche. Del 2026-10-19 a esa fecha fue blanca; antes, el ámbar, que
  // pintaba de naranja la barra del celular en toda la app.
  themeColor: THEME_COLOR_LIGHT,
  width: "device-width",
  initialScale: 1,
  // Sin `maximumScale` ni `userScalable:false`: la persona puede hacer zoom con
  // pellizco (accesibilidad, WCAG 1.4.4).
  // SIN esto, `env(safe-area-inset-*)` vale SIEMPRE 0 en iOS y todo el código
  // de safe-area del repo queda muerto: la barra inferior se dibuja debajo
  // del indicador de home del iPhone y el último tab queda medio tapado.
  // `cover` es lo que hace que la página use el alto real de la pantalla y
  // que iOS reporte los insets del notch/indicador (lo que ya consumen
  // `BottomNav`, `Sheet` y las utilidades `.safe-*` de globals.css).
  viewportFit: "cover",
  // La app ahora soporta claro / oscuro / sistema (ver lib/theme.tsx +
  // globals.css). Declaramos ambos esquemas para que el navegador respete
  // nuestro theming en vez de auto-invertir; el modo concreto lo fija
  // `data-theme` en <html> y los tokens de globals.css.
  colorScheme: "light dark",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="es-AR"
      className={`${inter.variable} ${youngSerif.variable} ${dmMono.variable} ${shrikhand.variable} ${LETRAS_PASE} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-background text-ink">
        {/* Anti-flash: fija data-theme antes del primer paint según la
            preferencia guardada, para que la app no salga en claro y salte a
            oscuro al hidratar. Ver lib/theme.tsx. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <ThemeProvider>
          <AuthProvider>
            <ToastProvider>
              <PushPromptProvider>
                <AvisosProvider>
                <CapturaOrigen />
                <Analitica />
                <ActualizadorVersion />
                <RegistroServiceWorker />
                <AvisoDelTelefono />
                <ImpersonationBanner />
                <EmailSinConfirmar />
                <PerfilSinTerminar />
                <TerminosNuevos />
                <Navbar />
                {/* Sin botones flotantes globales (Julieta, 2026-08-16: "no
                    quiero botones flotantes") — el asistente vive en
                    AIAssistantBar, el punto de entrada fijo de /shifts
                    (comercio) y /feed (trabajador), no en una cápsula suelta
                    sobre el resto de las pantallas. */}
                {/* `pb-[var(--chrome-bottom)]`, no `pb-20`: BottomNav le suma su
                    propio `env(safe-area-inset-bottom)` a los 80px base (mismo
                    token `--chrome-bottom` que ya usan las páginas con
                    `min-h-[calc(100dvh-var(--chrome-top)-var(--chrome-bottom))]`)
                    — con el `pb-20` fijo, el contenido con scroll quedaba corto
                    en un iPhone con home indicator y el final se tapaba
                    parcialmente detrás de la barra. Donde el inset vale 0 (todo
                    dispositivo sin notch, y cualquier entorno de test) el
                    cálculo da exactamente 5rem = 80px, igual que antes. */}
                <main className="flex-1 pb-[var(--chrome-bottom)] md:pb-0 print:pb-0">{children}</main>
                <BottomNav />
                </AvisosProvider>
              </PushPromptProvider>
            </ToastProvider>
          </AuthProvider>
        </ThemeProvider>
        <MedicionVisitas />
      </body>
    </html>
  );
}
