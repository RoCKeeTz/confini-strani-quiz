# HANDOFF — v1 costruita il 2026-12-10

## Stato
- v1 completa secondo la specifica: 5 round (4 rarità + quiz), 6 lingue, 14 serie seed dal 2026-12-14 al 2026-12-27.
- Collaudata in browser su server locale (360 px): ricerca, mappa, paese già usato, bonus continente,
  ripresa a metà serie, serie bloccata dopo la fine, salva-striscia, cambio lingua, testo di condivisione,
  schermata "non disponibile" con conto alla rovescia, nessuna richiesta di rete esterna, solo la chiave `geoquiz_v1`.

## Decisioni da ricordare
- Aperto con doppio clic (`file://`) il gioco NON parte: i browser bloccano la lettura dei JSON. Serve un server
  (Cloudflare Pages o `python -m http.server`). Alternativa possibile: spostare i dati in file .js (rompe la regola
  "solo days.json").
- Francia: aggiunti i Paesi Bassi (Saint-Martin) come risposta valida; Spagna: Regno Unito (Gibilterra).
- Danimarca e Canada esclusi da "un solo vicino" per il confine sull'isola di Hans (2022).
- Kosovo, Taiwan e Palestina non sono nel dataset paesi (194 = 193 ONU + Vaticano).
- Il massimo davvero ottenibile varia per serie (500-575 km): 575 è il tetto teorico.

## Prossimo passo
- Caricare la cartella su GitHub e collegarla a Cloudflare Pages (README, sezione 2), poi impostare SHARE_URL.
- Scrivere le serie dal 2026-12-28 in poi (README, sezione 3).
