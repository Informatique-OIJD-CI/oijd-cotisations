import "./globals.css";
export const metadata = { title: "OIJD Cotisations", description: "Suivi des cotisations de l’OIJD", robots: { index: false } };
export const viewport = { themeColor: "#063d2a" };
export default function RootLayout({ children }) {
  return <html lang="fr"><body>{children}</body></html>;
}
