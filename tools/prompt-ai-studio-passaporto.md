# Prompt per Google AI Studio — restyle "passaporto vintage raffinato"

Allegati da caricare insieme a questo prompt (dalla cartella del progetto):
`index.html`, `styles.css`, `app.js`, `config.js`, `i18n/it.json`, `i18n/en.json`, `assets/world.svg`.

---

Sei un art director e front-end developer. Devi ridisegnare la grafica di **RareBorders**, un gioco di geografia quotidiano per telefono. Ti allego i file veri del gioco: lavora su quelli, non su un mockup separato.

## Cosa fa il gioco (non cambiarlo)
Ogni giorno c'è una serie di 5 round uguale per tutti. Nei round 1–4 il giocatore nomina un paese che risponde alla domanda (es. "Nomina un paese che confina con la Francia"), cercandolo per nome o toccandolo sulla mappa; più la risposta è rara, più km guadagna (fasce: Comune 40, Non comune 55, Rara 70, Rarissima 85, Enclave 100; bonus +25 se cambia continente). Il round 5 è una domanda a 4 opzioni (100 km). Massimo 575 km. Dopo ogni risposta c'è una schermata di rivelazione con tutte le risposte valide e una "nota di campo" (un fatto curioso). Alla fine c'è il riepilogo con totale, 5 quadratini da condividere, streak e conto alla rovescia alla prossima serie. C'è anche una schermata Statistiche e una di attesa ("serie non ancora disponibile").

## Cosa ti chiedo
Il design e il codice di presentazione: `styles.css` nuovo e completo, `index.html` aggiornato, e le **sole funzioni di render** di `app.js` che devi toccare per la nuova impaginazione.

### Regole dure sul codice
1. `app.js`: puoi modificare SOLO le funzioni che costruiscono il DOM: `renderHome`, `renderUnavailable`, l'intestazione dei round (quella con `round-progress` e `cat-badge`), `renderRarityRound`, `renderRarityReveal`, `renderQuizRound`, `renderQuizReveal`, `renderFinal`, `renderStats`. Non toccare stato, punteggi, streak, salvataggi (`localStorage`), condivisione, date, ricerca, logica della mappa (zoom, pan, tocchi, marcatori). Usa l'helper `el(tag, attrs, ...children)` e `t(chiave, variabili)` che ci sono già.
2. Per ogni funzione che cambi, restituiscila **intera**, con il nome invariato, così posso sostituirla. Elenca in cima quali funzioni hai cambiato e perché.
3. Nessun testo visibile scritto nel codice: tutto passa da `t('chiave')`. Le chiavi esistenti non si rinominano. Se ti serve testo nuovo (es. didascalia della mappa, footer, "indice di oggi"), aggiungi chiavi nuove e dammi i testi in **tutte e 6 le lingue** (it, en, es, de, fr, pt) in un blocco JSON per lingua.
4. Il nome del gioco viene sempre da `CFG.GAME_NAME` (vale "RareBorders"): non scriverlo a mano.
5. Nessuna risorsa esterna: niente Google Fonts, CDN, immagini remote, framework. Solo HTML, CSS, JS vanilla e SVG inline o come data URI. Deve funzionare offline e aprendo il file con doppio clic.
6. Mantieni tutte le classi e gli id che `app.js` usa per la logica (`#app`, `#brand`, `#btnStats`, `#langSelect`, `#toast`, `#btnPlay`, `.combo input`, `.suggestions`, `.map-frame`, `.map-zoom`, `.map-pick`, `.map-choices`, `.region-pill[aria-pressed]`, `.option`, `.correct`, `.wrong`, `.used`, `.selected`, `[hidden]`). Puoi aggiungere classi nuove.
7. La mappa `assets/world.svg` la generiamo noi dai dati Natural Earth, in proiezione Robinson: **non ridisegnarla e non sostituirla**. La stili solo via CSS. Struttura: `path#sphere.sphere` (contorno del mondo = oceano), `path#graticule.graticule` (paralleli e meridiani), `#land-other .land` (terre non selezionabili), `#countries path.country[data-iso][data-cont]` (paesi, con classi `.used` e `.selected`), `#markers circle.marker` (area di tocco invisibile dei micro-stati), `#marker-pins circle.marker-pin` (puntino visibile dei micro-stati, con `.used` e `.selected`). Il raggio dei puntini lo imposta il JS: non cambiarlo da CSS.
8. Se in homepage vuoi la mappa del mondo come illustrazione, usa lo stesso `world.svg` in sola lettura (es. `MAP_TEMPLATE.cloneNode(true)`, il modello già caricato da `app.js`), senza tocchi né zoom.

### Vincoli di uso
- Mobile first: 360–430 px di larghezza, niente scroll orizzontale, ogni elemento toccabile almeno 44×44 px.
- Accessibilità: contrasto AA su tutti i testi (4,5:1; 3:1 sopra i 24 px), focus visibile da tastiera, `prefers-reduced-motion` rispettato, gli stati (giusto/sbagliato/usato/selezionato, fasce di rarità) non devono dipendere solo dal colore: aggiungi simbolo, parola o motivo.
- Una sola modalità, **chiara**, curata benissimo: niente tema scuro (un passaporto è carta; un tema scuro dimezza la cura e i controlli). Togli quindi le regole `prefers-color-scheme: dark` e metti `color-scheme: light`.

## Direzione artistica: passaporto vintage raffinato
Un passaporto e un atlante degli anni Cinquanta curati da un grafico vero, non un template. Carta calda, inchiostri, timbri, francobolli, bordi perforati, strisce airmail. Deve sembrare un oggetto fisico, con un elemento firma riconoscibile in uno screenshot.

**Palette** (affinala restando in questa famiglia):
- Carta: avorio caldo `#f7ecd2` / `#efe0bd`, con texture sottile in CSS (gradienti + rumore SVG inline come data URI, opacità bassissima). Niente puntinato da quaderno.
- Inchiostro: blu-nero `#1e2a3a`; secondario seppia `#6b543a`.
- Accenti: rosso timbro `#b3402e`, blu airmail `#2e5a88`, oro vecchio `#c19a3d`. Un solo colore dominante per schermata, gli altri come dettagli.
- Le 5 fasce diventano inchiostri da timbro, ognuno con simbolo o parola: Comune grigio piombo, Non comune verde bottiglia, Rara blu oltremare, Rarissima viola ametista, Enclave carminio. Le classi sono `.tier-comune`, `.tier-non-comune`, `.tier-rara`, `.tier-rarissima`, `.tier-enclave`.

**Tipografia** (solo font di sistema):
- Titoli e numeri grandi: `Georgia, "Times New Roman", serif`, letter-spacing leggero, maiuscoletto per le etichette da documento (es. "SERIE Nº 1 · LUNEDÌ 14 DICEMBRE 2026").
- Testo e pulsanti: sans di sistema pulito.
- Numeri tabellari (`font-variant-numeric: tabular-nums`) per punteggi e km.

**Elementi firma**, 2–3 per schermata, non tutti ovunque:
- Timbro circolare o rettangolare ruotato di pochi gradi, bordo doppio, testo maiuscolo, inchiostro imperfetto (opacità e maschera leggera): per la fascia ottenuta, la serie completata, la streak.
- Francobollo con bordo perforato (`radial-gradient` ripetuto) per la scheda del paese rivelato.
- Striscia airmail rosso-blu diagonale sottile come divisore, solo in homepage e nella schermata finale.
- Rotta aerea tratteggiata con 5 tappe e un piccolo aereo come progresso dei round (sostituisce la barra di `.round-progress`; le tappe devono mostrare round fatto/attuale/da fare anche senza colore).
- Etichetta da bagaglio con foro e spago per la categoria del round (`.cat-badge`).
- Bordi: niente card bianche con ombra morbida. Bordi inchiostro 1,5–2 px, angoli quasi retti (4–8 px), ombra dura piccola color seppia trasparente.

## Schermate
**Homepage** (la più importante): copertina di passaporto/atlante.
- Titolo `CFG.GAME_NAME` grande in serif, sottotitolo breve, numero di serie e data come su un documento, timbro con la streak se > 0.
- Al centro la mappa del mondo come tavola d'atlante in cornice, con didascalia in maiuscoletto tipo "TAV. I — IL MONDO E I SUOI CONFINI".
- Pulsante principale "Gioca la serie di oggi" (`#btnPlay`) grande, come etichetta/timbro, inchiostro su oro vecchio o rosso timbro. Se la serie è già giocata, uno stato ben distinto con invito a tornare domani e il conto alla rovescia.
- Sotto: le 5 categorie di oggi come indice d'atlante con puntini di riempimento ("I · Confini ........ round 1"), senza svelare domande o risposte. Le categorie sono nella variabile `series` (serie di oggi): `series.rarityRounds[i].category` (tradotte con `t('cat.' + categoria)`), la quinta è `t('round.quiz')`.
- Lingua e Statistiche piccoli in alto, come annotazioni o timbri del documento.
- Footer discreto: "Un gioco di Confini Strani" e link di condivisione (`CFG.SHARE_URL`).

**Round**: intestazione da documento ("ROUND 2 DI 5 — CONFINI"), domanda in serif, ricerca e mappa coerenti con la homepage, progresso come rotta tratteggiata.

**Mappa**: oceano carta più chiara o azzurro polvere desaturato (sul `.sphere`, fuori dal contorno solo carta), terre avorio/sabbia con confini seppia sottili, reticolato leggerissimo, terre non selezionabili più spente. Selezionato in rosso timbro, già usato grigio carta con motivo tratteggiato o sbiadito. Hover e tocco evidenti. Deve restare leggibile a 360 px.

**Rivelazione**: la nota di campo su una scheda d'archivio, il paese scelto su un francobollo, la fascia come timbro con i km guadagnati. Le risposte valide raggruppate per fascia restano leggibili.

**Domanda finale (round 5)**: 4 opzioni come cartellini; giusta e sbagliata distinte anche con ✓ / ✕.

**Finale**: pagina di passaporto con 5 timbri dei round, totale km grande in serif, streak come timbro datato, pulsante Condividi e conto alla rovescia come annotazione a margine.

**Attesa prima del lancio** e **Statistiche**: stesso linguaggio, niente schermate bianche generiche.

## Cosa consegnare
1. `styles.css` completo.
2. `index.html` completo.
3. Le funzioni di render di `app.js` cambiate, ognuna intera, con l'elenco delle modifiche.
4. Le chiavi i18n nuove in 6 lingue (JSON).
5. Due righe sulle scelte di palette e tipografia.
