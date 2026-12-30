'use client'

import { Children, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'

const PL = ['Netflix', 'Amazon Prime Video', 'Disney+', 'HBO Max', 'Apple TV+', 'Paramount+', 'WOW (Sky)', 'RTL+', 'Joyn', 'YouTube', 'Crunchyroll', 'ORF ON', 'Kino']
const GE = ['Action', 'Anime', 'Animation', 'Komödie', 'Dokumentarfilm', 'Drama', 'Fantasy', 'Horror', 'Krimi', 'Liebesfilm', 'Science Fiction', 'Thriller']
const COL = { Netflix: '#e50914', 'Amazon Prime Video': '#0b8fc4', 'Disney+': '#113ccf', 'HBO Max': '#5b2bd6', 'Apple TV+': '#3a3a3c', 'Paramount+': '#0064ff', 'WOW (Sky)': '#b91c1c', 'RTL+': '#1e3a8a', Joyn: '#e24a00', YouTube: '#d00000', Crunchyroll: '#d4600a', 'ORF ON': '#0057b8', Kino: '#92400e' }
const EMPTY = { title: '', kind: 'Film', status: 'todo', platform: '', genres: [], season: '', episode: '', note: '', poster_path: null, tmdb_id: null, year: null, overview: '', runtime: null, season_episodes: null, providers: null, watch_link: null }

const fd = (t) => (t ? new Date(t).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '')
const img = (p) => (p ? `https://image.tmdb.org/t/p/w185${p}` : null)
const uniq = (a) => [...new Set(a)].sort((x, y) => x.localeCompare(y, 'de'))
const match = (v, arr) => v === 'all' || (v === 'none' ? !arr.length : arr.includes(v))
const msg = (e) =>
  e.code === '23505' || /duplicate key/i.test(e.message || '')
    ? 'Diesen Titel gibt es schon in deiner Liste.'
    : /permission denied/i.test(e.message || '')
      ? 'Dafür fehlt die Berechtigung. Bitte melde dich ab und wieder an.'
      : 'Das hat nicht geklappt: ' + e.message
const gen = (n) => (/[sßxz]$/i.test(n) ? n + '’' : n + '’s')
const provLink = (p, x) => {
  const q = encodeURIComponent(x.title)
  const n = (p.name || '').toLowerCase()
  if (n.includes('netflix')) return `https://www.netflix.com/search?q=${q}`
  if (n.includes('amazon')) return `https://www.amazon.de/s?k=${q}&i=instant-video`
  if (n.includes('youtube')) return `https://www.youtube.com/results?search_query=${q}`
  if (n.includes('apple tv')) return `https://tv.apple.com/search?term=${q}`
  if (n.includes('crunchyroll')) return `https://www.crunchyroll.com/search?q=${q}`
  if (n.includes('joyn')) return `https://www.joyn.de/suche?q=${q}`
  return x.watch_link || `https://www.themoviedb.org/${x.kind === 'Serie' ? 'tv' : 'movie'}/${x.tmdb_id}/watch`
}
// --- Netflix-Verlauf (CSV) einlesen ---
function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '')
  const first = text.split(/\r?\n/, 1)[0]
  const d = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ','
  const rows = []
  let row = []
  let f = ''
  let q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++ } else q = false }
      else f += c
    } else if (c === '"') q = true
    else if (c === d) { row.push(f); f = '' }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = '' }
    else if (c !== '\r') f += c
  }
  if (f || row.length) { row.push(f); rows.push(row) }
  return rows
}

function parseWhen(v) {
  v = (v || '').trim()
  if (!v) return null
  let d = null
  let m
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) d = new Date(v.replace(' ', 'T') + (/[zZ+]/.test(v) || v.length <= 10 ? '' : 'Z'))
  else if ((m = v.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})/))) d = new Date(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2] - 1, +m[1])
  else if ((m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/))) {
    let a = +m[1]
    let b = +m[2]
    if (a > 12) [a, b] = [b, a]
    d = new Date(+m[3] < 100 ? 2000 + +m[3] : +m[3], a - 1, b)
  }
  return d && !isNaN(d) ? d : null
}

function parseNetflixTitle(t) {
  const parts = t.split(': ').map((x) => x.trim())
  const seasonRe = /^(Season|Staffel|Saison|Temporada|Stagione|Seizoen)\s*(\d+)/i
  const epRe = /^(Episode|Folge|Kapitel|Chapter|Épisode|Capítulo|Aflevering|Teil)\s*(\d+)/i
  const limRe = /^(Limited Series|Miniserie|Mini-Serie|Collection|Sammlung|Limitierte Serie)$/i
  for (let i = 1; i < parts.length; i++) {
    const sm = parts[i].match(seasonRe)
    if (sm || limRe.test(parts[i])) {
      const em = parts.slice(i + 1).map((r) => r.match(epRe)).find(Boolean)
      return { kind: 'Serie', name: parts.slice(0, i).join(': '), season: sm ? +sm[2] : 1, episode: em ? +em[2] : null }
    }
    if (i === 1 && epRe.test(parts[i])) return { kind: 'Serie', name: parts[0], season: 1, episode: +parts[i].match(epRe)[2] }
  }
  return { kind: 'Film', name: t.trim() }
}

const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase()
const num = (v) => (v === '' || v == null ? null : parseInt(v) || null)

// Eigene Auswahl, damit das Aufklappmenü in jedem Browser gleich aussieht
function Sel({ value, onChange, children, style, chip, chipClass = '', chipStyle, 'aria-label': aria }) {
  const [open, setOpen] = useState(false)
  const [right, setRight] = useState(false)
  const ref = useRef(null)
  const listRef = useRef(null)
  const opts = Children.toArray(children)
    .filter((c) => c && c.props)
    .map((c) => {
      const label = Children.toArray(c.props.children).join('')
      return { value: String(c.props.value ?? label), label }
    })
  const val = String(value ?? '')
  const cur = opts.find((o) => o.value === val)

  useEffect(() => {
    if (!open) return
    const off = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const esc = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', off)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', off)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  useLayoutEffect(() => {
    if (!open) { setRight(false); return }
    if (listRef.current) setRight(listRef.current.getBoundingClientRect().right > window.innerWidth - 8)
  }, [open])

  return (
    <div className="dd" ref={ref} style={style}>
      <button type="button" aria-label={aria} aria-haspopup="listbox" aria-expanded={open}
        className={chip ? chipClass : 'dd-btn'} style={chip ? chipStyle : undefined} onClick={() => setOpen(!open)}>
        {chip ?? cur?.label ?? ''}
      </button>
      {open && (
        <div ref={listRef} className="dd-list" role="listbox" style={right ? { left: 'auto', right: 0 } : undefined}>
          {opts.map((o) => (
            <button type="button" role="option" key={o.value} aria-selected={o.value === val}
              className={'dd-opt' + (o.value === val ? ' sel' : '')}
              onClick={() => { setOpen(false); onChange({ target: { value: o.value } }) }}>{o.label}</button>
          ))}
        </div>
      )}
    </div>
  )
}

export default function Page() {
  const [session, setSession] = useState(undefined)
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])
  if (session === undefined) return <main><p className="msg">Lade …</p></main>
  return session ? <Watchlist user={session.user} /> : <Login />
}

function Login() {
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [username, setUsername] = useState('')
  const [mode, setMode] = useState('in')
  const [msg, setMsg] = useState('')

  async function submit(e) {
    e.preventDefault()
    setMsg('')
    const r = mode === 'in'
      ? await supabase.auth.signInWithPassword({ email, password: pw })
      : await supabase.auth.signUp({ email, password: pw, options: { data: { username: username.trim() } } })
    if (r.error) setMsg(r.error.message)
    else if (mode === 'up' && !r.data.session) setMsg('Fast geschafft: Bestätige die E-Mail, die wir dir geschickt haben, und melde dich dann an.')
  }

  return (
    <main>
      <h1>🎬 Meine Watchlist</h1>
      <p className="m" style={{ marginBottom: 14 }}>Melde dich an, damit deine Liste auf allen Geräten gleich ist.</p>
      <form onSubmit={submit}>
        {mode === 'up' && <input placeholder="Benutzername (wird oben angezeigt)" value={username} onChange={(e) => setUsername(e.target.value)} maxLength={30} autoComplete="nickname" />}
        <input type="email" placeholder="E-Mail" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        <input type="password" placeholder="Passwort (mind. 6 Zeichen)" value={pw} onChange={(e) => setPw(e.target.value)} required minLength={6} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} />
        <button className="p" type="submit">{mode === 'in' ? 'Anmelden' : 'Konto erstellen'}</button>
        {msg && <div className="err">{msg}</div>}
        <button type="button" className="link" onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setMsg('') }}>
          {mode === 'in' ? 'Noch kein Konto? Konto erstellen' : 'Schon ein Konto? Anmelden'}
        </button>
      </form>
    </main>
  )
}

function Watchlist({ user }) {
  const name = (user?.user_metadata?.username || '').trim()
  const [items, setItems] = useState([])
  const [loaded, setLoaded] = useState(false)
  const [err, setErr] = useState('')
  const [f, setF] = useState(EMPTY)
  const [editId, setEditId] = useState(null)
  const [res, setRes] = useState([])
  const [st, setSt] = useState('all')
  const [kf, setKf] = useState('all')
  const [pf, setPf] = useState('all')
  const [gf, setGf] = useState('all')
  const [rf, setRf] = useState('all')
  const [so, setSo] = useState('az')
  const [q, setQ] = useState('')
  const [pick, setPick] = useState(null)
  const [stats, setStats] = useState(false)
  const [delId, setDelId] = useState(null)
  const [busy, setBusy] = useState(null)
  const [report, setReport] = useState(null)
  const [menu, setMenu] = useState(false)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('entries').select('*')
    if (error) setErr(error.message)
    else { setItems(data); setErr('') }
    setLoaded(true)
  }, [])

  useEffect(() => {
    load()
    const onVis = () => document.visibilityState === 'visible' && load()
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [load])

  // Tab-Titel mit Benutzername
  useEffect(() => {
    document.title = name ? `${gen(name)} Watchlist` : 'Meine Watchlist'
    return () => { document.title = 'Meine Watchlist' }
  }, [name])

  // TMDB-Suche beim Tippen
  useEffect(() => {
    const t = f.title.trim()
    if (t.length < 2 || f.tmdb_id) { setRes([]); return }
    const h = setTimeout(async () => {
      try {
        const r = await fetch('/api/tmdb/search?q=' + encodeURIComponent(t))
        const j = await r.json()
        setRes(j.results || [])
      } catch { setRes([]) }
    }, 350)
    return () => clearTimeout(h)
  }, [f.title, f.tmdb_id])

  async function update(id, patch, keepDate) {
    const row = keepDate ? patch : { ...patch, changed_at: new Date().toISOString() }
    setItems((p) => p.map((x) => (x.id === id ? { ...x, ...row } : x)))
    const { error } = await supabase.from('entries').update(row).eq('id', id)
    if (error) { await load(); setErr(msg(error)); return false }
    return true
  }

  async function submit(e) {
    e.preventDefault()
    setErr('')
    const dup = items.find((x) => x.id !== editId && x.kind === f.kind && (x.tmdb_id && f.tmdb_id ? x.tmdb_id === f.tmdb_id : same(x.title, f.title) && (!x.year || !f.year || x.year === f.year)))
    if (dup) return setErr(`„${dup.title}“ ist schon in deiner Liste.`)
    const s = f.kind === 'Serie'
    const row = {
      title: f.title.trim(), kind: f.kind, status: f.status, platform: f.platform || null, genres: f.genres,
      season: s ? num(f.season) : null, episode: s ? num(f.episode) : null, note: f.note.trim() || null,
      poster_path: f.poster_path, tmdb_id: f.tmdb_id, year: f.year, overview: f.overview || null, runtime: f.runtime ?? null, season_episodes: f.season_episodes ?? null, providers: f.providers ?? null, watch_link: f.watch_link ?? null,
    }
    if (editId) { if (!(await update(editId, row))) return }
    else {
      const { error } = await supabase.from('entries').insert(row)
      if (error) return setErr(msg(error))
      load()
    }
    setF(EMPTY); setEditId(null); setRes([])
  }

  function edit(x) {
    setEditId(x.id)
    setF({ ...EMPTY, ...x, platform: x.platform || '', genres: x.genres || [], season: x.season ?? '', episode: x.episode ?? '', note: x.note || '', overview: x.overview || '' })
    window.scrollTo(0, 0)
  }

  function setPlatform(x, v) {
    if (v === '__custom') {
      v = (prompt('Eigene Plattform:') || '').trim()
      if (!v) return
    }
    update(x.id, { platform: v || null }, true)
  }

  async function remove(id) {
    setItems((p) => p.filter((x) => x.id !== id))
    const { error } = await supabase.from('entries').delete().eq('id', id)
    if (error) { await load(); setErr(msg(error)) }
  }

  const have = (r) => items.some((x) => x.id !== editId && x.kind === r.kind && x.tmdb_id === r.tmdb_id)

  function choose(r) {
    setF({ ...f, title: r.title, kind: r.kind, tmdb_id: r.tmdb_id, poster_path: r.poster_path, year: r.year, overview: r.overview, genres: uniq([...f.genres, ...r.genres]) })
    setRes([])
    fetch(`/api/tmdb/details?kind=${r.kind}&id=${r.tmdb_id}`)
      .then((x) => x.json())
      .then((d) => { if (d.runtime != null) setF((p) => ({ ...p, runtime: d.runtime, season_episodes: d.season_episodes })) })
      .catch(() => {})
    fetch(`/api/tmdb/providers?kind=${r.kind}&id=${r.tmdb_id}`)
      .then((x) => x.json())
      .then((d) => { if (d.providers) setF((p) => ({ ...p, providers: d.providers, watch_link: d.link })) })
      .catch(() => {})
  }

  function addGenre(v) {
    if (v === '__custom') v = (prompt('Eigenes Genre:') || '').trim()
    if (v && !f.genres.includes(v)) setF({ ...f, genres: [...f.genres, v] })
  }

  function roll(kind, again) {
    const c = items.filter((x) => x.status !== 'done' && x.kind === kind)
    const c2 = c.filter((x) => x.id !== pick?.id)
    const pool = c2.length ? c2 : c
    if (!pool.length) return setPick({ empty: true, kind })
    setPick({ ...pool[Math.floor(Math.random() * pool.length)], pickKind: kind })
  }

  function download(name, text) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
    a.download = name
    a.click()
    URL.revokeObjectURL(a.href)
  }

  async function importFile(e) {
    const file = e.target.files[0]
    e.target.value = ''
    setMenu(false)
    if (!file) return
    try {
      const arr = JSON.parse(await file.text())
      const iso = (t) => (t ? new Date(t).toISOString() : new Date().toISOString())
      const rows = arr.filter((x) => x.title).map((x) => ({
        title: x.title,
        kind: x.kind === 'Serie' ? 'Serie' : 'Film',
        status: x.status === 'done' ? 'done' : 'todo',
        platform: x.platform || null,
        genres: Array.isArray(x.genres) ? x.genres : x.genre ? [x.genre] : [],
        season: num(x.season), episode: num(x.episode),
        rating: x.rating >= 1 && x.rating <= 5 ? x.rating : null,
        note: x.note || null,
        added_at: iso(x.added || x.added_at),
        changed_at: iso(x.changed || x.added || x.changed_at),
      }))
      const seen = new Set(items.map((x) => x.kind + '|' + x.title.trim().toLowerCase()))
      const fresh = rows.filter((r) => {
        const k = r.kind + '|' + r.title.trim().toLowerCase()
        if (seen.has(k)) return false
        seen.add(k)
        return true
      })
      if (!fresh.length) return alert('Alles schon vorhanden, nichts importiert.')
      const { error } = await supabase.from('entries').insert(fresh)
      if (error) setErr(msg(error))
      else { setErr(''); alert(`${fresh.length} Einträge importiert, ${rows.length - fresh.length} übersprungen (schon vorhanden).`); load() }
    } catch { setErr('Die Datei konnte nicht gelesen werden.') }
  }

  async function enrich() {
    const todo = items.filter((x) => !x.tmdb_id || x.runtime == null || x.providers == null)
    if (!todo.length) return alert('Alle Einträge haben schon Daten aus TMDB.')
    if (!confirm(`Für ${todo.length} Einträge in TMDB nachsehen und Poster, Jahr, Genres und Laufzeiten ergänzen? Titel, Notizen und Status bleiben unverändert.`)) return
    const norm = (t) => (t || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
    const miss = []
    const errs = new Set()
    let ok = 0
    let idx = 0
    setReport(null)
    setBusy({ n: 0, total: todo.length })
    async function one(x) {
      try {
        let patch = {}
        let id = x.tmdb_id
        if (!id) {
          const r = await fetch('/api/tmdb/search?q=' + encodeURIComponent(x.title))
          const j = await r.json()
          if (!j.results) errs.add('TMDB-Suche: ' + (j.error || 'keine Antwort') + ' (TMDB_API_KEY in Vercel prüfen)')
          const n = norm(x.title)
          const m = (j.results || []).find((c) => c.kind === x.kind && (norm(c.title) === n || norm(c.original) === n))
          if (!m) { miss.push(x.title); return }
          id = m.tmdb_id
          patch = { tmdb_id: m.tmdb_id, poster_path: m.poster_path, year: m.year, overview: m.overview || null, genres: uniq([...(x.genres || []), ...m.genres]) }
        }
        let d = {}
        try {
          const dr = await fetch(`/api/tmdb/details?kind=${x.kind}&id=${id}`)
          d = await dr.json()
          if (!dr.ok) errs.add('Laufzeiten: ' + (d.error || dr.status))
        } catch { errs.add('Laufzeiten konnten nicht geladen werden (fehlt die Datei app/api/tmdb/details/route.js?)') }
        if (d.runtime != null) { patch.runtime = d.runtime; patch.season_episodes = d.season_episodes }
        try {
          const pr = await fetch(`/api/tmdb/providers?kind=${x.kind}&id=${id}`)
          const pd = await pr.json()
          if (pd.providers) { patch.providers = pd.providers; patch.watch_link = pd.link }
          else errs.add('Verfügbarkeit: ' + (pd.error || pr.status))
        } catch { errs.add('Verfügbarkeit konnte nicht geladen werden (fehlt app/api/tmdb/providers/route.js?)') }
        let { error } = await supabase.from('entries').update(patch).eq('id', x.id)
        if (error && /runtime|season_episodes|providers|watch_link/.test(error.message)) {
          errs.add('In Supabase fehlen die Spalten für die Laufzeiten. Bitte den SQL-Befehl „alter table …“ ausführen.')
          const { runtime, season_episodes, providers, watch_link, ...rest } = patch
          if (Object.keys(rest).length) ({ error } = await supabase.from('entries').update(rest).eq('id', x.id))
        }
        if (error) { errs.add(error.message); miss.push(x.title) }
        else ok++
      } catch { miss.push(x.title) }
      setBusy((b) => (b ? { ...b, n: b.n + 1 } : b))
    }
    await Promise.all(Array.from({ length: 4 }, async () => {
      while (idx < todo.length) await one(todo[idx++])
    }))
    await load()
    setBusy(null)
    setReport({ ok, errs: [...errs], miss: miss.sort((a, b) => a.localeCompare(b, 'de')) })
  }

  async function importNetflix(e) {
    const file = e.target.files[0]
    e.target.value = ''
    setMenu(false)
    if (!file) return
    try {
      const rows = parseCsv(await file.text()).filter((r) => r.some((c) => c.trim()))
      const head = rows[0].map((h) => h.trim().toLowerCase())
      const col = (...n) => head.findIndex((h) => n.includes(h))
      let iT = col('title', 'titel')
      if (iT < 0 && /^(title|titel)\b/.test(head[0] || '')) iT = 0
      const iD = col('start time', 'date', 'datum')
      const iDur = col('duration', 'dauer')
      const iSup = col('supplemental video type')
      const iP = col('profile name', 'profilname')
      if (iT < 0) return setErr('In der Datei wurde keine Spalte „Title“ gefunden. Ist das die Netflix-Verlaufsdatei?')
      let data = rows.slice(1)
      if (iP >= 0) {
        const names = [...new Set(data.map((r) => r[iP]).filter(Boolean))]
        if (names.length > 1) {
          const pick = prompt('Welches Profil soll importiert werden?\n' + names.join(', ') + '\n\nLeer lassen = alle Profile', names[0])
          if (pick === null) return
          if (pick.trim()) data = data.filter((r) => r[iP] === pick.trim())
        }
      }
      const groups = new Map()
      for (const r of data) {
        let title = (r[iT] || '').trim()
        let dateStr = iD >= 0 ? r[iD] : ''
        // Manche Netflix-Dateien packen Titel und Datum in eine Spalte: Titel,"12/21/25"
        const mm = title.match(/^(.*?),\s*"?(\d{4}-\d{2}-\d{2}|\d{1,2}[/.]\d{1,2}[/.]\d{2,4})"?\s*$/)
        if (mm && !parseWhen(dateStr)) { title = mm[1].trim().replace(/^"|"$/g, ''); dateStr = mm[2] }
        if (!title || (iSup >= 0 && (r[iSup] || '').trim()) || /\((Teaser|Trailer|Hook|Preview|Recap)\b/i.test(title)) continue
        if (iDur >= 0) {
          const m = (r[iDur] || '').match(/^(\d+):(\d+):(\d+)/)
          if (m && +m[1] * 60 + +m[2] < 5) continue
        }
        const p = parseNetflixTitle(title)
        const key = p.kind + '|' + p.name.toLowerCase()
        const when = parseWhen(dateStr) || new Date()
        let g = groups.get(key)
        if (!g) { g = { kind: p.kind, name: p.name, first: when, last: when, season: 0, episode: 0 }; groups.set(key, g) }
        if (when < g.first) g.first = when
        if (when > g.last) g.last = when
        if (p.kind === 'Serie' && (p.season > g.season || (p.season === g.season && (p.episode || 0) > g.episode))) {
          g.season = p.season
          g.episode = p.episode || 0
        }
      }
      // Serien, bei denen Netflix keine Staffel nennt ("Daybreak: Folgentitel"), sonst würden sie als Filme landen
      const byPrefix = new Map()
      for (const [key, g] of groups) {
        if (g.kind !== 'Film') continue
        const i = g.name.indexOf(': ')
        if (i < 1) continue
        const pre = g.name.slice(0, i).trim()
        const pk = pre.toLowerCase()
        if (!byPrefix.has(pk)) byPrefix.set(pk, { pre, keys: [] })
        byPrefix.get(pk).keys.push(key)
      }
      const knownSeries = new Set([
        ...items.filter((x) => x.kind === 'Serie').map((x) => x.title.toLowerCase()),
        ...[...groups.values()].filter((g) => g.kind === 'Serie').map((g) => g.name.toLowerCase()),
      ])
      const cands = [...byPrefix.entries()].filter(([pk, b]) => b.keys.length >= 3 || knownSeries.has(pk))
      if (cands.length) {
        const list = cands.map(([, b]) => `${b.pre} (${b.keys.length} Titel)`).join(', ')
        const ex = prompt('Diese Titel sehen aus wie Folgen von Serien und werden als Serie importiert:\n' + list + '\n\nFalls etwas davon KEINE Serie ist, trag den Namen hier ein (mehrere mit Komma). Sonst leer lassen und OK drücken.', '')
        if (ex === null) return
        const excl = ex.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean)
        for (const [pk, b] of cands) {
          if (excl.includes(pk)) continue
          const sk = 'Serie|' + pk
          let sg = groups.get(sk)
          const isNew = !sg
          if (!sg) { sg = { kind: 'Serie', name: b.pre, first: new Date(8.64e15), last: new Date(-8.64e15), season: 0, episode: 0 }; groups.set(sk, sg) }
          for (const k of b.keys) {
            const f = groups.get(k)
            if (f.first < sg.first) sg.first = f.first
            if (f.last > sg.last) sg.last = f.last
            groups.delete(k)
          }
          if (isNew || !sg.season) { sg.season = 1; sg.episode = b.keys.length }
        }
      }
      const nk = (k, t) => k + '|' + t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
      const seen = new Set(items.map((x) => nk(x.kind, x.title)))
      const fresh = []
      let skipped = 0
      for (const g of groups.values()) {
        const k = nk(g.kind, g.name)
        if (seen.has(k)) { skipped++; continue }
        seen.add(k)
        const serie = g.kind === 'Serie'
        fresh.push({
          title: g.name, kind: g.kind, status: serie ? 'todo' : 'done', platform: 'Netflix', genres: [],
          season: serie && g.season ? g.season : null, episode: serie && g.episode ? g.episode : null,
          note: serie ? 'Aus Netflix-Verlauf' : null, added_at: g.first.toISOString(), changed_at: g.last.toISOString(),
        })
      }
      const films = fresh.filter((x) => x.kind === 'Film').length
      if (!fresh.length) return alert(`Nichts Neues gefunden (${skipped} Titel sind schon in deiner Liste).`)
      if (!confirm(`${films} Filme und ${fresh.length - films} Serien aus dem Netflix-Verlauf gefunden (${skipped} schon vorhanden). Importieren?`)) return
      for (let i = 0; i < fresh.length; i += 200) {
        const { error } = await supabase.from('entries').insert(fresh.slice(i, i + 200))
        if (error) return setErr(msg(error))
      }
      setErr('')
      await load()
      alert(`${fresh.length} Einträge importiert. Tipp: Im Menü „Poster, Laufzeiten & Streaming ergänzen“ holt die Poster dazu. Serien stehen auf „Möchte ich sehen“ mit der zuletzt gesehenen Staffel, markiere fertig geschaute mit einem Tipp auf den Status.`)
    } catch { setErr('Die Datei konnte nicht gelesen werden.') }
  }

  async function refreshProviders() {
    const todo = items.filter((x) => x.tmdb_id)
    if (!todo.length) return alert('Noch keine Einträge mit TMDB-Daten.')
    if (!confirm(`Streaming-Verfügbarkeit für ${todo.length} Einträge neu abfragen?`)) return
    const errs = new Set()
    let ok = 0
    let idx = 0
    setReport(null)
    setBusy({ n: 0, total: todo.length })
    async function one(x) {
      try {
        const r = await fetch(`/api/tmdb/providers?kind=${x.kind}&id=${x.tmdb_id}`)
        const d = await r.json()
        if (!r.ok) { errs.add('Verfügbarkeit: ' + (d.error || r.status)); return }
        const { error } = await supabase.from('entries').update({ providers: d.providers, watch_link: d.link }).eq('id', x.id)
        if (error) errs.add(error.message)
        else ok++
      } catch { errs.add('Verfügbarkeit konnte nicht geladen werden (fehlt app/api/tmdb/providers/route.js?)') }
      setBusy((b) => (b ? { ...b, n: b.n + 1 } : b))
    }
    await Promise.all(Array.from({ length: 4 }, async () => {
      while (idx < todo.length) await one(todo[idx++])
    }))
    await load()
    setBusy(null)
    setReport({ ok, errs: [...errs], miss: [] })
  }

  const plOpts = useMemo(() => uniq([...PL, ...items.map((x) => x.platform).filter(Boolean)]), [items])
  const geOpts = useMemo(() => uniq([...GE, ...items.flatMap((x) => x.genres || [])]), [items])

  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return items
      .filter((x) => (st === 'all' || x.status === st) && (kf === 'all' || x.kind === kf)
        && match(pf, x.platform ? [x.platform] : []) && match(gf, x.genres || [])
        && (rf === 'all' || (rf === 'none' ? !x.rating : x.rating === +rf))
        && (!s || (x.title + ' ' + (x.note || '')).toLowerCase().includes(s)))
      .sort((a, b) => {
        if (so === 'pl') {
          if (!a.platform && b.platform) return 1
          if (a.platform && !b.platform) return -1
          const c = (a.platform || '').localeCompare(b.platform || '', 'de')
          if (c) return c
        }
        if (so === 'rh' || so === 'rl') {
          const ra = a.rating || 0, rb = b.rating || 0
          if (!ra && rb) return 1
          if (ra && !rb) return -1
          if (ra !== rb) return so === 'rh' ? rb - ra : ra - rb
        }
        return a.title.localeCompare(b.title, 'de', { sensitivity: 'base' })
      })
  }, [items, st, kf, pf, gf, rf, so, q])

  const open = items.filter((x) => x.status !== 'done').length

  if (!loaded) return <main><p className="msg">Lade …</p></main>

  return (
    <main>
      <div className="head">
        <div>
          <h1>🎬 {name ? `${gen(name)} Watchlist` : 'Meine Watchlist'}</h1>
          <div id="count">{open} offen · {items.length - open} gesehen</div>
        </div>
        <button className="menubtn" aria-label="Menü" onClick={() => setMenu(!menu)}>{menu ? '✕' : '⋯'}</button>
      </div>
      {menu && (
        <div className="box menu">
          {items.some((x) => !x.tmdb_id || x.runtime == null || x.providers == null) && <button disabled={!!busy} onClick={() => { setMenu(false); enrich() }}>🖼 Poster, Laufzeiten & Streaming ergänzen ({items.filter((x) => !x.tmdb_id || x.runtime == null || x.providers == null).length})</button>}
          <label className="menuitem">📺 Netflix-Verlauf importieren (CSV)<input type="file" accept=".csv,text/csv" hidden onChange={importNetflix} /></label>
          <button disabled={!!busy} onClick={() => { setMenu(false); refreshProviders() }}>🔄 Streaming-Verfügbarkeit aktualisieren</button>
          <button onClick={() => { setMenu(false); download('watchlist-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(items, null, 2)) }}>⬇ Export</button>
          <label className="menuitem">⬆ Import<input type="file" accept="application/json,.json" hidden onChange={importFile} /></label>
          <button onClick={async () => {
            setMenu(false)
            const v = prompt('Dein Benutzername:', name)
            if (v === null) return
            const { error } = await supabase.auth.updateUser({ data: { username: v.trim() } })
            if (error) setErr(msg(error))
          }}>✏️ Benutzername ändern</button>
          <button onClick={() => supabase.auth.signOut()}>Abmelden</button>
          <div className="m">Poster und Daten von TMDB, Streaming-Verfügbarkeit von JustWatch.</div>
        </div>
      )}
      {err && <div className="err">{err}</div>}

      <form onSubmit={submit}>
        <div className="row">
          <input style={{ flex: 2 }} placeholder="Titel suchen oder eintippen" required maxLength={120} value={f.title}
            onChange={(e) => setF({ ...f, title: e.target.value, tmdb_id: null })} />
          <Sel value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
            <option>Film</option><option>Serie</option>
          </Sel>
        </div>
        {res.length > 0 && (
          <div className="res">
            {res.map((r) => (
              <button type="button" key={r.kind + r.tmdb_id} disabled={have(r)} onClick={() => choose(r)}>
                {img(r.poster_path) ? <img src={img(r.poster_path)} alt="" /> : <span className="noimg" />}
                <span><b>{r.title}</b><br /><span className="m">{r.kind}{r.year ? ` · ${r.year}` : ''}{have(r) ? ' · schon in deiner Liste' : ''}</span></span>
              </button>
            ))}
          </div>
        )}
        {f.tmdb_id && (
          <div className="sel">
            {img(f.poster_path) && <img src={img(f.poster_path)} alt="" />}
            <span className="m">Aus TMDB übernommen{f.year ? ` (${f.year})` : ''}.{' '}
              <button type="button" className="link" onClick={() => setF({ ...f, tmdb_id: null, poster_path: null, year: null, overview: '', runtime: null, season_episodes: null, providers: null, watch_link: null })}>Entfernen</button>
            </span>
          </div>
        )}
        <div className="row">
          <Sel value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
            <option value="todo">Möchte ich sehen</option><option value="done">Schon gesehen</option>
          </Sel>
          <Sel value={f.platform} onChange={(e) => {
            let v = e.target.value
            if (v === '__custom') v = (prompt('Eigene Plattform:') || '').trim()
            setF({ ...f, platform: v })
          }}>
            <option value="">Wo gesehen? (optional)</option>
            {uniq([...PL, ...(f.platform && !PL.includes(f.platform) ? [f.platform] : [])]).map((p) => <option key={p}>{p}</option>)}
            <option value="__custom">Andere …</option>
          </Sel>
        </div>
        <div className="row">
          <Sel value="" onChange={(e) => addGenre(e.target.value)}>
            <option value="">Genre hinzufügen</option>
            {geOpts.filter((g) => !f.genres.includes(g)).map((g) => <option key={g}>{g}</option>)}
            <option value="__custom">Andere …</option>
          </Sel>
        </div>
        {f.genres.length > 0 && (
          <div className="chips" style={{ marginTop: 0 }}>
            {f.genres.map((g) => (
              <span key={g} className="chip" style={{ cursor: 'pointer' }} title="Entfernen"
                onClick={() => setF({ ...f, genres: f.genres.filter((y) => y !== g) })}>{g} ×</span>
            ))}
          </div>
        )}
        {f.kind === 'Serie' && (
          <div className="row">
            <input type="number" min="1" inputMode="numeric" placeholder="Aktuelle Staffel" value={f.season} onChange={(e) => setF({ ...f, season: e.target.value })} />
            <input type="number" min="1" inputMode="numeric" placeholder="Aktuelle Folge" value={f.episode} onChange={(e) => setF({ ...f, episode: e.target.value })} />
          </div>
        )}
        <textarea rows={2} placeholder="Notiz (optional)" maxLength={500} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        <button className="p" type="submit">{editId ? 'Speichern' : 'Hinzufügen'}</button>
        {editId && <button type="button" className="link" onClick={() => { setEditId(null); setF(EMPTY) }}>Abbrechen</button>}
      </form>

      <div className="row tools" style={{ marginBottom: 10 }}>
        <button onClick={() => roll('Film')}>🎲 Film</button>
        <button onClick={() => roll('Serie')}>🎲 Serie</button>
        <button onClick={() => setStats(!stats)}>📊 Statistik</button>
      </div>
      <input type="search" placeholder="Suchen …" style={{ marginBottom: 10 }} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="tabs">
        {[['all', 'Alle'], ['todo', 'Möchte ich sehen'], ['done', 'Gesehen']].map(([k, l]) => <button key={k} className={st === k ? 'on' : ''} onClick={() => setSt(k)}>{l}</button>)}
      </div>
      <div className="tabs">
        {[['all', 'Filme & Serien'], ['Film', 'Filme'], ['Serie', 'Serien']].map(([k, l]) => <button key={k} className={kf === k ? 'on' : ''} onClick={() => setKf(k)}>{l}</button>)}
      </div>
      <div className="row" style={{ marginBottom: 12 }}>
        <Sel value={pf} onChange={(e) => setPf(e.target.value)}>
          <option value="all">Alle Plattformen</option>{plOpts.map((p) => <option key={p}>{p}</option>)}<option value="none">Ohne Plattform</option>
        </Sel>
        <Sel value={gf} onChange={(e) => setGf(e.target.value)}>
          <option value="all">Alle Genres</option>{geOpts.map((g) => <option key={g}>{g}</option>)}<option value="none">Ohne Genre</option>
        </Sel>
        <Sel value={rf} onChange={(e) => setRf(e.target.value)}>
          <option value="all">Alle Bewertungen</option>
          {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{'★'.repeat(n)} ({n})</option>)}
          <option value="none">Ohne Bewertung</option>
        </Sel>
        <Sel value={so} onChange={(e) => setSo(e.target.value)}>
          <option value="az">Sortierung: A–Z</option>
          <option value="pl">Sortierung: nach Plattform</option>
          <option value="rh">Sortierung: Sterne, beste zuerst</option>
          <option value="rl">Sortierung: Sterne, schlechteste zuerst</option>
        </Sel>
      </div>

      {busy && <div className="box"><b>Daten werden geholt …</b><div className="m">{busy.n} von {busy.total}. Bitte die Seite offen lassen.</div></div>}
      {report && (
        <div className="box">
          <b>{report.ok} Einträge ergänzt.</b>
          {report.errs.length > 0 && <div className="err">Probleme: {report.errs.join(' · ')}</div>}
          {report.miss.length > 0 && <div className="m">Nicht ergänzt ({report.miss.length}): {report.miss.join(', ')}</div>}
          <button onClick={() => setReport(null)}>Schließen</button>
        </div>
      )}
      {stats && <Stats items={items} />}
      {pick && (
        <div className="box">
          {pick.empty ? (
            <div className="m">Keine offenen {pick.kind === 'Film' ? 'Filme' : 'Serien'} in deiner Liste.</div>
          ) : (
            <>
              <div className="m">🎲 Heute {pick.kind === 'Film' ? 'einen Film' : 'eine Serie'} schauen:</div>
              <div className="t">{pick.title}</div>
              <div className="m">{pick.kind}{pick.platform ? ` · ${pick.platform}` : ''}</div>
              <button onClick={() => roll(pick.kind)}>Nochmal würfeln</button>
            </>
          )}
          <button style={{ marginLeft: 8 }} onClick={() => setPick(null)}>Schließen</button>
        </div>
      )}

      {!list.length && <div className="empty">{items.length ? 'Nichts gefunden.' : 'Noch nichts hier. Such oben nach deinem ersten Titel.'}</div>}
      {list.map((x) => (
        <div key={x.id} className={'item ' + (x.status === 'done' ? 'done' : 'todo')}>
          {img(x.poster_path) && <img className="poster" src={img(x.poster_path)} alt="" loading="lazy" />}
          <div className="body">
            <div className="top">
              <div className="t">{x.title}{x.year ? <span className="m"> ({x.year})</span> : null}</div>
              <button className={'badge' + (x.status === 'done' ? ' done' : '')} title="Status wechseln"
                onClick={() => update(x.id, { status: x.status === 'done' ? 'todo' : 'done' })}>
                {x.status === 'done' ? '✓ Gesehen' : 'Möchte ich sehen'}
              </button>
            </div>
            <div className="chips">
              <span className="chip">{x.kind}</span>
              {(x.genres || []).map((g) => <span key={g} className="chip">{g}</span>)}
              <Sel aria-label="Wo gesehen?" value={x.platform || ''} onChange={(e) => setPlatform(x, e.target.value)}
                chip={x.platform || '＋ Wo gesehen?'} chipClass={'chip chipbtn' + (x.platform ? ' pl' : '')}
                chipStyle={x.platform ? { background: COL[x.platform] || '#6b7280' } : undefined} style={{ display: 'inline-block' }}>
                <option value="">{x.platform ? 'Keine Plattform' : '＋ Wo gesehen?'}</option>
                {uniq([...plOpts, ...(x.platform && !plOpts.includes(x.platform) ? [x.platform] : [])]).map((p) => <option key={p}>{p}</option>)}
                <option value="__custom">Andere …</option>
              </Sel>
            </div>
            {x.kind === 'Serie' && (x.season || x.episode) && (
              <div className="ep">{x.season ? `Staffel ${x.season}` : ''}{x.season && x.episode ? ', ' : ''}{x.episode ? `Folge ${x.episode}` : ''}</div>
            )}
            {x.status === 'done' && (
              <div className="stars">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} title={`${n} von 5`} onClick={() => update(x.id, { rating: x.rating === n ? null : n }, true)}>{(x.rating || 0) >= n ? '★' : '☆'}</button>
                ))}
              </div>
            )}
            {x.providers?.length > 0 && (
              <div className="prov">
                <span className="m">Streamt auf:</span>
                {x.providers.map((p) => (
                  <a key={p.id} href={provLink(p, x)} target="_blank" rel="noopener noreferrer" title={`${p.name} öffnen`}>
                    <img src={`https://image.tmdb.org/t/p/w92${p.logo}`} alt={p.name} loading="lazy" />
                  </a>
                ))}
              </div>
            )}
            {x.note && <div className="note">{x.note}</div>}
            {!x.note && x.overview && <div className="ov">{x.overview}</div>}
            <div className="m">Hinzugefügt am {fd(x.added_at)}{x.changed_at ? ` · ${x.status === 'done' ? 'geschaut am' : 'geändert am'} ${fd(x.changed_at)}` : ''}</div>
            <div className="act">
              {x.kind === 'Serie' && <>
                <button className="hl" onClick={() => update(x.id, { season: x.season || 1, episode: (x.episode || 0) + 1 })}>+1 Folge</button>
                <button onClick={() => update(x.id, { season: (x.season || 1) + 1, episode: 1 })}>Neue Staffel</button>
              </>}
              <button onClick={() => edit(x)}>Bearbeiten</button>
              <button onClick={() => (delId === x.id ? remove(x.id) : setDelId(x.id))}>{delId === x.id ? 'Wirklich löschen?' : 'Löschen'}</button>
            </div>
          </div>
        </div>
      ))}

    </main>
  )
}

function Stats({ items }) {
  const cy = new Date().getFullYear()
  const yr = (x) => { const t = x.changed_at || x.added_at; return t ? new Date(t).getFullYear() : null }
  const done = items.filter((x) => x.status === 'done')
  const years = [...new Set([cy, ...(new Date().getMonth() === 11 ? [cy + 1] : []), ...done.map(yr).filter(Boolean)])].sort((a, b) => b - a)
  const [y, setY] = useState(String(cy))
  const all = y === 'all'
  const d = all ? done : done.filter((x) => String(yr(x)) === y)
  const top = (fn) => {
    const c = {}
    d.forEach((x) => fn(x).forEach((g) => (c[g] = (c[g] || 0) + 1)))
    const k = Object.keys(c).sort((a, b) => c[b] - c[a])[0]
    return k ? `${k} (${c[k]})` : '–'
  }
  const films = d.filter((x) => x.kind === 'Film').length
  const rated = d.filter((x) => x.rating)
  const avg = rated.length ? (rated.reduce((s, x) => s + x.rating, 0) / rated.length).toFixed(1).replace('.', ',') + ' ★' : '–'
  const added = all ? items.length : items.filter((x) => String(new Date(x.added_at).getFullYear()) === y).length
  const inYear = (x) => all || String(yr(x)) === y
  const minutes = (x) => {
    if (x.kind === 'Film') return x.runtime
    const se = x.season_episodes || []
    const s = x.season || 0
    const e = x.episode || 0
    const total = se.reduce((a, b) => a + b, 0)
    let eps = 0
    if (s || e) eps = se.slice(0, Math.max(s - 1, 0)).reduce((a, b) => a + b, 0) + e
    else if (x.status === 'done') eps = total
    if (total) eps = Math.min(eps, total)
    return eps * x.runtime
  }
  let filmMin = 0
  let serieMin = 0
  let missing = 0
  items.forEach((x) => {
    if (!inYear(x)) return
    if (x.kind === 'Film' && x.status !== 'done') return
    if (x.kind === 'Serie' && x.status !== 'done' && !x.season && !x.episode) return
    if (!x.runtime) { missing++; return }
    if (x.kind === 'Film') filmMin += minutes(x)
    else serieMin += minutes(x)
  })
  const hrs = (m) => `${Math.round(m / 60)} Std.`
  const hoursRows = [
    ['Stunden geschaut', `${hrs(filmMin + serieMin)} (Filme ${hrs(filmMin)}, Serien ${hrs(serieMin)})`],
    ...(missing ? [['Noch ohne Laufzeit', missing]] : []),
  ]
  const rows = [
    ['Geschaut', `${d.length} (${films} Filme, ${d.length - films} Serien)`],
    ['Meistgenutzte Plattform', top((x) => (x.platform ? [x.platform] : []))],
    ['Lieblingsgenre', top((x) => x.genres || [])],
    ['Ø Bewertung', avg],
    ['Neu hinzugefügt', added],
    ...hoursRows,
  ]
  return (
    <div className="box">
      <Sel style={{ width: '100%', marginBottom: 8 }} value={y} onChange={(e) => setY(e.target.value)}>
        <option value="all">Gesamt</option>{years.map((v) => <option key={v}>{v}</option>)}
      </Sel>
      {rows.map(([a, b]) => <div className="stat" key={a}><span>{a}</span><b>{b}</b></div>)}
    </div>
  )
}
