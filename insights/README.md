# Tavern Quiz Insights

Dashboard analitik read-only untuk realm Tavern Quiz (Gno.land, testnet
Onyx), dibangun untuk Fireworks Ultra-fast Buildathon (track Indie, solo,
model Nexus Auto — open weights only). Build week 14–20 Des 2026, submit
paling lambat 21 Des 2026 14:59 WIB.

## Status (14 Des 2026, Hari 1)

- [x] Baca data realm via RPC publik: `QuestionCount`, `GetActiveID`,
  `Leaderboard`, `GetQuestion` per soal — kartu statistik, tabel
  leaderboard, bank soal, insight deterministik lokal.
- [x] Lapisan AI Fireworks Nexus Auto (15 Des): panel di dashboard +
  proxy lokal `ai-server.mjs` — ringkasan bahasa alami dari data
  leaderboard/bank soal + usulan soal hewan baru (ditinjau manual sebelum
  `AddQuestion`). Teruji dengan mock upstream + fallback 503 tanpa key.
  Tinggal aktivasi Nexus Pass (email 15 Des 08:37 WIB, wajib email
  terdaftar yang sama) lalu isi env di bawah. API key hanya di
  server-side/local env, tidak pernah di repo publik.
- [ ] Polish, video demo singkat, submit (target jauh sebelum 21 Des).

## Menjalankan

Dengan AI: `FIREWORKS_API_KEY=... FIREWORKS_MODEL=<model Nexus Auto> node ai-server.mjs`,
lalu buka http://localhost:8787. Tanpa AI: buka `index.html` di browser,
atau sajikan folder ini dengan static server apa pun. Data diambil langsung dari
`https://rpc.onyx.testnets.gno.land:443` (abci_query `vm/qeval_json` +
`vm/qobject_json`), format yang sama dengan frontend kuis. Tidak ada
wallet/transaksi; field jawaban benar tidak dibaca maupun ditampilkan.
