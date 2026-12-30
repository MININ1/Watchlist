import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

const BASE = 'https://api.themoviedb.org/3'

function call(path, params = {}) {
  const key = process.env.TMDB_API_KEY || ''
  const url = new URL(BASE + path)
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v))
  const headers = {}
  if (key.length > 40) headers.Authorization = `Bearer ${key}`
  else url.searchParams.set('api_key', key)
  return fetch(url, { headers, next: { revalidate: 3600 } })
}

// Wo gibt es den Titel im Abo oder gratis? (Daten von JustWatch, geliefert über TMDB)
export async function GET(req) {
  const sp = new URL(req.url).searchParams
  const id = sp.get('id')
  const kind = sp.get('kind')
  const region = (sp.get('region') || 'AT').toUpperCase()
  if (!/^\d+$/.test(id || '')) return NextResponse.json({ error: 'id fehlt' }, { status: 400 })
  if (!process.env.TMDB_API_KEY) return NextResponse.json({ error: 'TMDB_API_KEY fehlt' }, { status: 500 })
  const r = await call(`/${kind === 'Serie' ? 'tv' : 'movie'}/${id}/watch/providers`)
  if (!r.ok) return NextResponse.json({ error: 'TMDB-Fehler' }, { status: 502 })
  const j = await r.json()
  const res = j.results?.[region] || j.results?.DE || {}
  const seen = new Set()
  const providers = []
  for (const list of [res.flatrate, res.free, res.ads]) {
    for (const p of list || []) {
      if (seen.has(p.provider_id)) continue
      seen.add(p.provider_id)
      providers.push({ id: p.provider_id, name: p.provider_name, logo: p.logo_path })
    }
  }
  return NextResponse.json({ providers: providers.slice(0, 8), link: res.link || null })
}
