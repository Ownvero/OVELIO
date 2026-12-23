import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { Providers } from '@/components/providers';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Ownvero CRM', template: '%s | Ownvero CRM' },
  description: 'Marketing. Connected.',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const mode = (await cookies()).get('ownvero_crm_theme')?.value === 'dark' ? 'dark' : 'light';
  return <html lang="en" data-theme={mode}>
    <body><Providers initialMode={mode}>{children}</Providers></body>
  </html>;
}
