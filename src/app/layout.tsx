import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  // "%s" est remplacé par le titre de chaque page : "Connexion · Original Fitness Club"
  title: {
    default: "Original Fitness Club · Dar-Chaabane El Fehri",
    template: "%s · Original Fitness Club",
  },
  description:
    "Club de sport mixte à Dar-Chaabane El Fehri (Nabeul) : musculation, cardio et cours collectifs. Réservation en ligne et accès par Pass QR.",
  icons: { icon: "/logo.jpeg" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fr">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        {children}
      </body>
    </html>
  );
}