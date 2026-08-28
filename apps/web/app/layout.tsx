import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Tree Registry',
  description: 'A registry of planted trees, running on Railway.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
