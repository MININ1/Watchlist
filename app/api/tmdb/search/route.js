import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

const BASE = 'https://api.themoviedb.org/3'

// Unterstützt den kurzen API-Schlüssel (v3) und den langen "Read Access Token"
function call(path, params = {}) {
  const key = process.env.TMDB_API_KEY || ''
  const url = new URL(BASE + path)
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v))
  const headers = {}
  if (key.length > 40) headers.Authorization = `Bearer ${key}`
  else url.searchParams.set('api_key', key)
  return fetch(url, { headers, next: { revalidate: 3600 } })
}

let genreCache = null
async function genreMap() {
  if (genreCache) return genreCache
  const map = {}
  for (const t of ['movie', 'tv']) {
    const r = await call(`/genre/${t}/list`, { language: 'de-DE' })
    if (r.ok) (await r.json()).genres.forEach((g) => (map[g.id] = g.name))
  }
  genreCache = map
  return map
}

export async function GET(req) {
  const q = new URL(req.url).searchParams.get('q')?.trim()
  if (!q) return NextResponse.json({ results: [] })
  if (!process.env.TMDB_API_KEY) return NextResponse.json({ error: 'TMDB_API_KEY fehlt' }, { status: 500 })
  const r = await call('/search/multi', { query: q, language: 'de-DE', include_adult: 'false' })
  if (!r.ok) return NextResponse.json({ error: 'TMDB-Fehler' }, { status: 502 })
  const genres = await genreMap()
  const results = (await r.json()).results
    .filter((x) => x.media_type === 'movie' || x.media_type === 'tv')
    .slice(0, 8)
    .map((x) => ({
      tmdb_id: x.id,
      kind: x.media_type === 'tv' ? 'Serie' : 'Film',
      title: x.title || x.name,
      original: x.original_title || x.original_name || '',
      year: parseInt((x.release_date || x.first_air_date || '').slice(0, 4)) || null,
      poster_path: x.poster_path || null,
      overview: x.overview || '',
      genres: (x.genre_ids || []).map((id) => genres[id]).filter(Boolean),
    }))
  return NextResponse.json({ results })
}
