/*
 * Configurazione del gioco.
 * GAME_NAME  — nome del gioco: è l'unico punto in cui è scritto; interfaccia e
 *              testo di condivisione lo leggono da qui.
 * SHARE_URL  — se valorizzato (es. "https://esempio.pages.dev"), viene aggiunto
 *              come ultima riga del testo di condivisione. Vuoto = nessun URL.
 * launchDate — data della serie #1 (formato AAAA-MM-GG, fuso Europe/Rome).
 *              Deve coincidere con la prima data presente in data/days.json.
 */
window.GEOQUIZ_CONFIG = Object.freeze({
  GAME_NAME: "Confini Strani — Quiz del giorno",
  SHARE_URL: "https://confini-strani-quiz.mailserissimadajeroma.workers.dev",
  launchDate: "2026-12-14"
});
