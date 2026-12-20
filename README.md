# Meine Watchlist

Filme und Serien merken, bewerten und nie den Überblick verlieren – mit Anmeldung, Sync zwischen Handy und Computer und Postern aus TMDB.

Technik: Next.js (Oberfläche und TMDB-Suche), Supabase (Anmeldung und Datenbank), Vercel (Hosting).

## Einrichtung in 5 Schritten

### 1. Supabase einrichten
1. Auf supabase.com ein neues Projekt anlegen (Region z. B. Frankfurt).
2. Links auf **SQL Editor** gehen, **New query** wählen, den Inhalt von `supabase/schema.sql` einfügen und **Run** drücken. Damit entsteht die Tabelle, und jeder sieht nur seine eigenen Einträge.
3. Unter **Project Settings → API** zwei Werte kopieren: die **Project URL** und den **anon public** Key.
4. Optional, wenn du dich ohne E-Mail-Bestätigung registrieren willst: **Authentication → Sign In / Providers → Email** und dort „Confirm email“ ausschalten.

### 2. TMDB-Schlüssel
Auf themoviedb.org unter **Einstellungen → API** einen neuen API-Schlüssel erzeugen (der kurze „API Key“ reicht). Den alten Schlüssel, der im Chat stand, löschst du dort.

### 3. Code auf GitHub
1. Auf GitHub ein neues **privates** Repository anlegen, zum Beispiel `watchlist`.
2. Diesen Ordner entpacken und alle Dateien über **Add file → Upload files** hochladen. Der Ordner `node_modules` gehört nicht dazu, er ist auch nicht im Zip.

### 4. Auf Vercel veröffentlichen
1. Auf vercel.com **Add New → Project** wählen und dein Repository importieren.
2. Bei **Environment Variables** drei Werte eintragen:
   - `NEXT_PUBLIC_SUPABASE_URL` = deine Project URL
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = dein anon public Key
   - `TMDB_API_KEY` = dein TMDB-Schlüssel
3. **Deploy** drücken. Nach ungefähr einer Minute hast du eine Adresse wie `watchlist-xyz.vercel.app`.
4. Wenn du die E-Mail-Bestätigung eingeschaltet gelassen hast: In Supabase unter **Authentication → URL Configuration** die Vercel-Adresse als **Site URL** eintragen.

### 5. Benutzen
- Adresse öffnen, **Konto erstellen**, anmelden.
- Auf dem Handy im Browser öffnen und **Zum Startbildschirm hinzufügen** wählen. Dann startet sie wie eine App.
- Deine alten Einträge aus der Claude-Seite holst du so: dort unten auf **Export** tippen, die Datei speichern, in der neuen App unten auf **Import** tippen und die Datei wählen. Das machst du nur einmal, sonst entstehen Doppelte.

## Lokal ausprobieren (optional)
`.env.example` nach `.env.local` kopieren, Werte eintragen, dann `npm install` und `npm run dev`.

## Hinweise
- Der TMDB-Schlüssel bleibt auf dem Server und steht nie im Browser.
- Poster und Beschreibungen kommen von TMDB. Dieses Produkt nutzt die TMDB-API, wird aber von TMDB nicht unterstützt oder zertifiziert.
