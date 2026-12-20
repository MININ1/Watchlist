import './globals.css'

export const metadata = {
  title: 'Meine Watchlist',
  description: 'Filme und Serien merken, bewerten und nie den Überblick verlieren.',
  manifest: '/manifest.webmanifest',
  icons: { icon: [{ url: '/favicon.ico', sizes: 'any' }, { url: '/favicon-128.png', type: 'image/png', sizes: '128x128' }], apple: '/icon-192.png' },
  appleWebApp: { capable: true, title: 'Watchlist', statusBarStyle: 'default' },
}

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0f766e',
}

export default function RootLayout({ children }) {
  return (
    <html lang="de">
      <body>{children}</body>
    </html>
  )
}
