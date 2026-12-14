# Tavern Quiz Insights

Dashboard analitik read-only untuk realm Tavern Quiz (Gno.land, testnet
Onyx), dibangun untuk Fireworks Ultra-fast Buildathon (track Indie, solo,
model Nexus Auto — open weights only). Build week 14–20 Des 2026, submit
paling lambat 21 Des 2026 14:59 WIB.

## Status (14 Des 2026, Hari 1)

- [x] Baca data realm via RPC publik: `QuestionCount`, `GetActiveID`,
  `Leaderboard`, `GetQuestion` per soal — kartu statistik, tabel
  leaderboard, bank soal, insight deterministik lokal.
- [ ] Lapisan AI Fireworks Nexus Auto: ringkasan bahasa alami dari data
  leaderboard/bank soal + generator usulan soal hewan baru (ditinjau manual
  sebelum `AddQuestion`). Menunggu kupon 7 hari gratis Nexus; signup wajib
  memakai email terdaftar yang sama. API key hanya di server-side/local
  env, tidak pernah di repo publik.
- [ ] Polish, video demo singkat, submit (target jauh sebelum 21 Des).

## Menjalankan

Statis, tanpa build step: buka `index.html` di browser, atau sajikan
folder ini dengan static server apa pun. Data diambil langsung dari
`https://rpc.onyx.testnets.gno.land:443` (abci_query `vm/qeval_json` +
`vm/qobject_json`), format yang sama dengan frontend kuis. Tidak ada
wallet/transaksi; field jawaban benar tidak dibaca maupun ditampilkan.
