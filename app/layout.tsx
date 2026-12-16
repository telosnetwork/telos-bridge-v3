import type { Metadata, Viewport } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'Telos Bridge — Maintenance',
  description: 'The Telos Bridge is temporarily unavailable while maintenance is in progress.',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Telos Bridge',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#0a0a0f]">{children}</body>
    </html>
  )
}
