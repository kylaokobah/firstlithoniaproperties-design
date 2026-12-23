import type { Metadata } from "next";
import "./globals.css";
import "./portfolio.css";
import "./operations.css";
import "./inspections.css";
import "./utilities.css";
import "./listing-links.css";
import "./communications.css";
import "./monthly-cash.css";
import "./insurance.css";
import "./team.css";
import "../components/communications-sales.css";
import "./brand.css";
export const metadata: Metadata = {
  title: "CoHost — Property management",
  description:
    "Your properties, rooms, reservations, and trusted people in one place.",
  robots: { index: false, follow: false },
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
