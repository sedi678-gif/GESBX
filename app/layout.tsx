import './globals.css';
import type { Metadata, Viewport } from 'next';
import { UserProvider } from '@/context/UserContext';
import { SettingsProvider } from '@/context/SettingsContext';
import AppShell from '@/app/components/AppShell';
import AppBrainProvider from '@/app/components/AppBrainProvider';
import { ThemeInitScript } from '@/app/components/ThemeInitScript';
import { AppConfirmProvider } from '@/context/AppConfirmContext';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  viewportFit: 'cover',
  themeColor: '#090909',
};

export const metadata: Metadata = {
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'GESBX',
  },
  icons: {
    icon: '/gesbx-icon.png',
    apple: '/gesbx-icon.png',
  },
  formatDetection: {
    telephone: false,
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="az" suppressHydrationWarning>
      <body className="antialiased">
        <ThemeInitScript />
        <AppConfirmProvider>
          <UserProvider>
            <SettingsProvider>
              <AppBrainProvider>
                <AppShell>{children}</AppShell>
              </AppBrainProvider>
            </SettingsProvider>
          </UserProvider>
        </AppConfirmProvider>
        <div id="call-overlay-root" aria-hidden="true" />
      </body>
    </html>
  );
}