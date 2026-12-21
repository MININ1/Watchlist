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
  return fetch(url, { headers, next: { revalidate: 86400 } })
}

// Laufzeit (Minuten) und bei Serien die Folgenzahl je Staffel
export async function GET(req) {
  const sp = new URL(req.url).searchParams
  const id = sp.get('id')
  const kind = sp.get('kind')
  if (!/^\d+$/.test(id || '')) return NextResponse.json({ error: 'id fehlt' }, { status: 400 })
  if (!process.env.TMDB_API_KEY) return NextResponse.json({ error: 'TMDB_API_KEY fehlt' }, { status: 500 })
  const r = await call(`/${kind === 'Serie' ? 'tv' : 'movie'}/${id}`, { language: 'de-DE' })
  if (!r.ok) return NextResponse.json({ error: 'TMDB-Fehler' }, { status: 502 })
  const j = await r.json()
  if (kind === 'Serie') {
    const runs = (j.episode_run_time || []).filter(Boolean)
    const runtime = runs.length ? Math.round(runs.reduce((a, b) => a + b, 0) / runs.length) : j.last_episode_to_air?.runtime || 0
    const seasons = (j.seasons || [])
      .filter((s) => s.season_number > 0)
      .sort((a, b) => a.season_number - b.season_number)
      .map((s) => s.episode_count || 0)
    return NextResponse.json({ runtime, season_episodes: seasons })
  }
  return NextResponse.json({ runtime: j.runtime || 0, season_episodes: null })
}