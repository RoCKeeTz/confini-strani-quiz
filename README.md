# RareBorders — quiz di geografia quotidiano (v1)

Gioco web giornaliero di geografia, versione giocabile della pagina social "Confini Strani".
Sito statico: HTML, CSS e JavaScript vanilla, senza dipendenze, senza backend, senza tracciamento.

## 1. Cos'è il gioco e come si gioca

Ogni giorno c'è **una sola serie, uguale per tutti**, che cambia a mezzanotte ora di Roma (Europe/Rome).
La serie ha **5 round**, senza timer:

- **Round 1-4 — rarità.** Un prompt con molte risposte valide (es. "Nomina un paese che confina con la Francia").
  Si risponde con **un solo paese**, cercandolo per nome (autocompletamento) oppure toccandolo sulla mappa.
  Ogni risposta valida ha una fascia fissata a mano nei dati:
  Comune 40 km · Non comune 55 km · Rara 70 km · Rarissima 85 km · Leggendaria 100 km. Risposta non valida: 0 km.
  **Bonus continente +25 km** (round 2, 3 e 4) se la risposta valida è su un continente diverso da quella valida del round precedente.
  Un paese si può usare una sola volta per serie.
  Dopo ogni round si vedono tutte le risposte valide per fascia e la "nota di campo".
- **Round 5 — domanda vera.** 4 opzioni, una sola giusta: 100 km o 0. Poi si vede la risposta giusta e il "fatto strano".

Punteggio massimo teorico: **575 km** (4 × 100 + 3 × 25 + 100). Il totale è sempre mostrato come "XXX / 575 km".

Finita la serie non si può rigiocare lo stesso giorno: si vedono risultato, streak, conto alla rovescia e i pulsanti
"Copia il risultato" / "Condividi". Streak, salva-striscia (un salto di un giorno perdonato ogni 7 giorni) e statistiche
vivono solo nel browser del giocatore (localStorage, chiave `geoquiz_v1`).

Lingue: italiano, inglese, spagnolo, tedesco, francese, portoghese.

## 2. Come pubblicarlo su Cloudflare Pages da GitHub

1. Crea un repository su GitHub (es. `confini-strani-quiz`) e caricaci **il contenuto di questa cartella** così com'è
   (`index.html` deve stare nella radice del repository).
2. Vai su <https://dash.cloudflare.com> → **Workers & Pages** → **Create** → scheda **Pages** → **Connect to Git**.
3. Autorizza GitHub e scegli il repository.
4. Impostazioni di build:
   - **Framework preset:** None
   - **Build command:** lascia vuoto
   - **Build output directory:** `/` (la radice)
5. **Save and Deploy.** Dopo un minuto il gioco è online su `https://<nome-progetto>.pages.dev`.
6. Da qui in poi ogni `git push` (o ogni modifica salvata su GitHub) ripubblica il sito da solo.

Prova in locale: i browser bloccano la lettura dei file `.json` quando si apre `index.html` con doppio clic
(indirizzo `file://`). Per provarlo sul computer avvia un piccolo server nella cartella e apri l'indirizzo:

```powershell
python -m http.server 8000
```

poi apri `http://localhost:8000` nel browser.

## 3. Come aggiungere la serie di un giorno nuovo

Si modifica **solo** `data/days.json`: è un elenco (array) di serie, una per data. Aggiungi un nuovo oggetto in fondo,
dopo una virgola, con la data del giorno (formato `AAAA-MM-GG`, data di Roma). Nessun codice da toccare.

Regole da rispettare:

- **Categorie dei round 1-4** secondo il ciclo fisso di 3 giorni, contato dalla serie #1 (2026-12-14):
  - giorno ciclo 1 (serie #1, #4, #7, …): `confini`, `fiumi-montagne`, `capitali-citta`, `bandiere-simboli`
  - giorno ciclo 2 (serie #2, #5, #8, …): `isole-enclavi`, `numeri`, `confini`, `fiumi-montagne`
  - giorno ciclo 3 (serie #3, #6, #9, …): `capitali-citta`, `bandiere-simboli`, `isole-enclavi`, `numeri`
  - Regola rapida: (numero serie − 1) diviso 3, resto 0 → ciclo 1, resto 1 → ciclo 2, resto 2 → ciclo 3.
- Ogni round rarità: **almeno 4 risposte valide**, **almeno 2 fasce diverse**, ed elenca **tutte** le risposte valide.
- Fasce ammesse (dalla più ovvia alla più rara): `comune`, `non-comune`, `rara`, `rarissima`, `leggendaria` (al massimo 1 per round, 2 se le risposte sono almeno 12).
- Paesi indicati col codice ISO a 2 lettere presente in `data/countries.json`.
- Quiz: esattamente 4 opzioni (`optionsIso2`) e una sola corretta (`correctIso2`, che deve essere tra le 4).
  L'ordine dei pulsanti viene mescolato dal gioco, uguale per tutti.
- Ogni testo (`prompt`, `fieldNote`, `question`, `fact`) ha le 6 lingue: `it`, `en`, `es`, `de`, `fr`, `pt`.

Esempio completo (serie #15, 2026-12-28, ciclo 3) da incollare in fondo all'elenco, dopo la `}` dell'ultima serie
e una virgola:

```json
{
  "date": "2026-12-28",
  "rarityRounds": [
    {
      "category": "capitali-citta",
      "prompt": {
        "it": "Nomina un paese che ha ospitato i Mondiali di calcio maschili (fino al 2022)",
        "en": "Name a country that has hosted the men's FIFA World Cup (up to 2022)",
        "es": "Nombra un país que haya organizado el Mundial de fútbol masculino (hasta 2022)",
        "de": "Nenne ein Land, das die Fußball-WM der Männer ausgerichtet hat (bis 2022)",
        "fr": "Citez un pays qui a accueilli la Coupe du monde de football masculine (jusqu'en 2022)",
        "pt": "Diga um país que já sediou a Copa do Mundo de futebol masculino (até 2022)"
      },
      "fieldNote": {
        "it": "Nel 2002 i Mondiali furono ospitati per la prima volta da due paesi insieme: Corea del Sud e Giappone.",
        "en": "In 2002 the World Cup was hosted by two countries for the first time: South Korea and Japan.",
        "es": "En 2002 el Mundial lo organizaron por primera vez dos países a la vez: Corea del Sur y Japón.",
        "de": "2002 wurde die WM zum ersten Mal von zwei Ländern gemeinsam ausgerichtet: Südkorea und Japan.",
        "fr": "En 2002, la Coupe du monde a été organisée pour la première fois par deux pays : la Corée du Sud et le Japon.",
        "pt": "Em 2002 a Copa foi sediada pela primeira vez por dois países: Coreia do Sul e Japão."
      },
      "answers": [
        {
          "iso2": "BR",
          "tier": "comune"
        },
        {
          "iso2": "IT",
          "tier": "comune"
        },
        {
          "iso2": "DE",
          "tier": "comune"
        },
        {
          "iso2": "FR",
          "tier": "comune"
        },
        {
          "iso2": "QA",
          "tier": "non-comune"
        },
        {
          "iso2": "RU",
          "tier": "non-comune"
        },
        {
          "iso2": "US",
          "tier": "non-comune"
        },
        {
          "iso2": "ZA",
          "tier": "non-comune"
        },
        {
          "iso2": "ES",
          "tier": "non-comune"
        },
        {
          "iso2": "AR",
          "tier": "rara"
        },
        {
          "iso2": "MX",
          "tier": "rara"
        },
        {
          "iso2": "GB",
          "tier": "rara"
        },
        {
          "iso2": "JP",
          "tier": "rara"
        },
        {
          "iso2": "KR",
          "tier": "rara"
        },
        {
          "iso2": "UY",
          "tier": "rarissima"
        },
        {
          "iso2": "CL",
          "tier": "rarissima"
        },
        {
          "iso2": "SE",
          "tier": "rarissima"
        },
        {
          "iso2": "CH",
          "tier": "leggendaria"
        }
      ]
    },
    {
      "category": "bandiere-simboli",
      "prompt": {
        "it": "Nomina un paese la cui moneta si chiama yen, yuan o won",
        "en": "Name a country whose currency is the yen, the yuan or the won",
        "es": "Nombra un país cuya moneda sea el yen, el yuan o el won",
        "de": "Nenne ein Land, dessen Währung Yen, Yuan oder Won heißt",
        "fr": "Citez un pays dont la monnaie est le yen, le yuan ou le won",
        "pt": "Diga um país cuja moeda é o iene, o yuan ou o won"
      },
      "fieldNote": {
        "it": "Yen, yuan e won vengono tutti dallo stesso carattere cinese, che significa «rotondo».",
        "en": "The yen, the yuan and the won all come from the same Chinese character, meaning \"round\".",
        "es": "El yen, el yuan y el won vienen del mismo carácter chino, que significa «redondo».",
        "de": "Yen, Yuan und Won gehen alle auf dasselbe chinesische Schriftzeichen zurück, das \"rund\" bedeutet.",
        "fr": "Le yen, le yuan et le won viennent tous du même caractère chinois, qui signifie « rond ».",
        "pt": "O iene, o yuan e o won vêm todos do mesmo caractere chinês, que significa \"redondo\"."
      },
      "answers": [
        {
          "iso2": "JP",
          "tier": "comune"
        },
        {
          "iso2": "CN",
          "tier": "comune"
        },
        {
          "iso2": "KR",
          "tier": "non-comune"
        },
        {
          "iso2": "KP",
          "tier": "leggendaria"
        }
      ]
    },
    {
      "category": "isole-enclavi",
      "prompt": {
        "it": "Nomina uno stato insulare dell'Oceano Indiano",
        "en": "Name an island country in the Indian Ocean",
        "es": "Nombra un país insular del océano Índico",
        "de": "Nenne einen Inselstaat im Indischen Ozean",
        "fr": "Citez un État insulaire de l'océan Indien",
        "pt": "Diga um país insular do Oceano Índico"
      },
      "fieldNote": {
        "it": "Le Maldive sono il paese più basso del mondo: in media il terreno è a circa un metro e mezzo sul livello del mare.",
        "en": "The Maldives is the lowest-lying country in the world: on average its land is about one and a half metres above sea level.",
        "es": "Maldivas es el país más bajo del mundo: de media, su suelo está a un metro y medio sobre el nivel del mar.",
        "de": "Die Malediven sind das am tiefsten gelegene Land der Welt: Im Schnitt liegt das Land nur etwa anderthalb Meter über dem Meer.",
        "fr": "Les Maldives sont le pays le plus bas du monde : en moyenne, le sol n'est qu'à un mètre et demi au-dessus de la mer.",
        "pt": "As Maldivas são o país mais baixo do mundo: em média, o terreno fica a cerca de um metro e meio acima do nível do mar."
      },
      "answers": [
        {
          "iso2": "MG",
          "tier": "comune"
        },
        {
          "iso2": "LK",
          "tier": "comune"
        },
        {
          "iso2": "MV",
          "tier": "non-comune"
        },
        {
          "iso2": "MU",
          "tier": "rara"
        },
        {
          "iso2": "SC",
          "tier": "rara"
        },
        {
          "iso2": "KM",
          "tier": "leggendaria"
        }
      ]
    },
    {
      "category": "numeri",
      "prompt": {
        "it": "Nomina un paese con più di 150 milioni di abitanti",
        "en": "Name a country with more than 150 million inhabitants",
        "es": "Nombra un país con más de 150 millones de habitantes",
        "de": "Nenne ein Land mit mehr als 150 Millionen Einwohnern",
        "fr": "Citez un pays de plus de 150 millions d'habitants",
        "pt": "Diga um país com mais de 150 milhões de habitantes"
      },
      "fieldNote": {
        "it": "Il Bangladesh ha circa 170 milioni di abitanti su una superficie grande circa la metà dell'Italia.",
        "en": "Bangladesh has about 170 million people in an area roughly half the size of Italy.",
        "es": "Bangladés tiene unos 170 millones de habitantes en una superficie de más o menos la mitad de Italia.",
        "de": "Bangladesch hat rund 170 Millionen Einwohner auf einer Fläche, die etwa halb so groß ist wie Italien.",
        "fr": "Le Bangladesh compte environ 170 millions d'habitants sur une superficie d'à peu près la moitié de l'Italie.",
        "pt": "Bangladesh tem cerca de 170 milhões de habitantes numa área que é mais ou menos a metade da Itália."
      },
      "answers": [
        {
          "iso2": "CN",
          "tier": "comune"
        },
        {
          "iso2": "IN",
          "tier": "comune"
        },
        {
          "iso2": "US",
          "tier": "comune"
        },
        {
          "iso2": "ID",
          "tier": "non-comune"
        },
        {
          "iso2": "BR",
          "tier": "non-comune"
        },
        {
          "iso2": "PK",
          "tier": "rara"
        },
        {
          "iso2": "NG",
          "tier": "rarissima"
        },
        {
          "iso2": "BD",
          "tier": "leggendaria"
        }
      ]
    }
  ],
  "quiz": {
    "question": {
      "it": "Oltre alla Bolivia, in quale paese si trova il lago Titicaca?",
      "en": "Besides Bolivia, which country is Lake Titicaca in?",
      "es": "Además de Bolivia, ¿en qué país está el lago Titicaca?",
      "de": "In welchem Land liegt der Titicacasee außer in Bolivien?",
      "fr": "Outre la Bolivie, dans quel pays se trouve le lac Titicaca ?",
      "pt": "Além da Bolívia, em que país fica o lago Titicaca?"
    },
    "optionsIso2": [
      "PE",
      "CL",
      "AR",
      "EC"
    ],
    "correctIso2": "PE",
    "fact": {
      "it": "Il Titicaca, a circa 3.800 metri, è spesso indicato come il lago navigabile più alto del mondo.",
      "en": "At about 3,800 m, Titicaca is often described as the highest navigable lake in the world.",
      "es": "A unos 3.800 metros, el Titicaca suele describirse como el lago navegable más alto del mundo.",
      "de": "Der Titicacasee liegt auf rund 3.800 Metern und gilt oft als höchster schiffbarer See der Welt.",
      "fr": "Situé à environ 3 800 m, le Titicaca est souvent présenté comme le plus haut lac navigable du monde.",
      "pt": "A cerca de 3.800 metros, o Titicaca é muitas vezes apontado como o lago navegável mais alto do mundo."
    }
  }
}
```

Se per una data non c'è nessuna serie, il gioco mostra "Serie di oggi non ancora disponibile" con il conto alla rovescia:
non inventa domande e non ricicla la serie del giorno prima.

## 4. Come cambiare nome del gioco e URL di condivisione

Tutto in `config.js`:

```js
window.GEOQUIZ_CONFIG = Object.freeze({
  GAME_NAME: "RareBorders",  // nome mostrato ovunque e nel testo condiviso
  SHARE_URL: "",                                   // es. "https://confini-strani.pages.dev": diventa l'ultima riga del testo condiviso
  launchDate: "2026-12-14"                         // data della serie #1 (deve essere la prima data di days.json)
});
```

Il nome non è scritto in nessun altro file. Lasciando `SHARE_URL` vuoto il testo condiviso non contiene link.

## 5. Struttura dei file e schema dei dati

```
/index.html           guscio della pagina (nessun testo visibile scritto a mano)
/styles.css           stile mobile-first, stile "passaporto vintage", solo tema chiaro
/app.js               logica del gioco
/config.js            GAME_NAME, SHARE_URL, launchDate
/data/days.json       tutte le serie, una per data
/data/countries.json  194 paesi: iso2, continente, nomi nelle 6 lingue (+ alias accettati, coordinate per la mappa)
/i18n/it.json …/pt.json  testi dell'interfaccia (stesse chiavi in tutti i file; chiave mancante → inglese)
/assets/world.svg     mappa del mondo in proiezione Robinson (Confini da Natural Earth, pubblico dominio)
/tools/gen_worldmap.py script che rigenera world.svg da Natural Earth 1:50m (non serve al sito)
/tools/build_preview.py crea lo zip di anteprima apribile con doppio clic (serie anticipate a oggi, produzione invariata)
/tools/prompt-ai-studio-passaporto.md prompt usato con Google AI Studio per il design
/README.md
```

**Schema di una serie** (`data/days.json` è un array di questi oggetti):

| Campo | Contenuto |
|---|---|
| `date` | data `AAAA-MM-GG` (Europe/Rome) |
| `rarityRounds` | 4 oggetti: `category`, `prompt` (6 lingue), `fieldNote` (6 lingue), `answers` (`[{ "iso2", "tier" }]`) |
| `quiz.question` | domanda (6 lingue) |
| `quiz.optionsIso2` | 4 codici paese |
| `quiz.correctIso2` | il codice giusto |
| `quiz.fact` | fatto strano (6 lingue) |

**Schema di un paese** (`data/countries.json`):
`{ "iso2": "IT", "continent": "EU", "lat": 42.8, "lon": 12.8, "names": { "it": "Italia", "en": "Italy", … }, "aliases": [ … ] }`.
Continenti: `EU`, `AF`, `AS`, `NA` (Nord e Centro America, Caraibi), `SA`, `OC`.
Scelte per i paesi a cavallo: Russia e Cipro = Europa; Turchia, Georgia, Armenia, Azerbaigian, Kazakistan = Asia; Egitto = Africa.

**Nomi accettati:** il nome in una qualsiasi delle 6 lingue (l'inglese è già tra queste) più gli alias; maiuscole, accenti
e apostrofi non contano. Si accetta solo un paese scelto dai suggerimenti o confermato sulla mappa.

**localStorage** (`geoquiz_v1`, unica chiave usata): `lang`, `lastCompleted`, `streak`, `bestStreak`, `played`,
`totalScore`, `bestScore`, `saverAvailable`, `saverLastUsed`, `today` (`date`, `answers`, `score`, `finished`, `saverUsed`).

## 6. Le 14 serie seed

`launchDate` = **2026-12-14**, il lunedì successivo alla data di costruzione (giovedì 2026-12-10).

| # | Data | Categorie round 1-4 | Domanda quiz |
|---|---|---|---|
| 1 | 2026-12-14 | Confini, Fiumi e montagne, Capitali e città, Bandiere e simboli | In quale paese si trova il lago Bajkal? |
| 2 | 2026-12-15 | Isole ed enclavi, Numeri, Confini, Fiumi e montagne | Baarle-Hertog è un comune fatto di decine di enclavi sparse dentro i Paesi Bassi. A quale paese appartiene? |
| 3 | 2026-12-16 | Capitali e città, Bandiere e simboli, Isole ed enclavi, Numeri | Qual è il paese più piccolo del mondo per superficie? |
| 4 | 2026-12-17 | Confini, Fiumi e montagne, Capitali e città, Bandiere e simboli | In quale paese, nel 1932, l'esercito combatté la cosiddetta «guerra degli emù»? |
| 5 | 2026-12-18 | Isole ed enclavi, Numeri, Confini, Fiumi e montagne | In quale paese si trova il Salto Angel, la cascata più alta del mondo? |
| 6 | 2026-12-19 | Capitali e città, Bandiere e simboli, Isole ed enclavi, Numeri | L'Isola dei Fagiani cambia paese ogni sei mesi: per metà anno è spagnola. A quale paese appartiene nell'altra metà? |
| 7 | 2026-12-20 | Confini, Fiumi e montagne, Capitali e città, Bandiere e simboli | Qual è l'unico paese con una bandiera nazionale non rettangolare? |
| 8 | 2026-12-21 | Isole ed enclavi, Numeri, Confini, Fiumi e montagne | Llívia è una cittadina completamente circondata dal territorio francese. A quale paese appartiene? |
| 9 | 2026-12-22 | Capitali e città, Bandiere e simboli, Isole ed enclavi, Numeri | In quale paese si trova Ushuaia, spesso chiamata «la città più a sud del mondo»? |
| 10 | 2026-12-23 | Confini, Fiumi e montagne, Capitali e città, Bandiere e simboli | In quale paese si trova Baku, la capitale più bassa del mondo, circa 28 metri sotto il livello del mare? |
| 11 | 2026-12-24 | Isole ed enclavi, Numeri, Confini, Fiumi e montagne | Contando anche i territori d'oltremare, quale paese ha più fusi orari? |
| 12 | 2026-12-25 | Capitali e città, Bandiere e simboli, Isole ed enclavi, Numeri | Quale paese ha la costa più lunga del mondo? |
| 13 | 2026-12-26 | Confini, Fiumi e montagne, Capitali e città, Bandiere e simboli | Qual è l'unico paese attraversato sia dall'equatore sia dal Tropico del Capricorno? |
| 14 | 2026-12-27 | Isole ed enclavi, Numeri, Confini, Fiumi e montagne | In quale paese si trova la maggior parte del deserto di Atacama, uno dei luoghi più aridi della Terra? |

## Statistiche anonime

- Visite, provenienza, paesi e dispositivi: Cloudflare Web Analytics, attivato sul progetto Pages (lo script lo aggiunge Cloudflare al deploy; nessuna chiave nel repo, nessun cookie).
- Eventi del gioco come "pagine virtuali" sotto `/e/` (la regola in `_redirects` mostra per tutte `e/index.html`, una pagina vuota):
  - `/e/quiz_start/s<serie>/<lingua>/<mobile|desktop>/<nuovo|ritorno>/<provenienza>/`
  - `/e/round_complete/s<serie>/<lingua>/<dispositivo>/r<1-5>/`
  - `/e/quiz_complete/s<serie>/<lingua>/<dispositivo>/<0-199|200-399|400-499|500-plus>/`
  - `/e/share_click/s<serie>/<lingua>/<dispositivo>/<copia|condividi>/`
- Dove leggerli: dashboard Cloudflare → Analytics e log → Web Analytics → rareborders.pages.dev → elenco delle pagine (filtra per `/e/`).
- Se il caricamento dell'evento fallisce o viene bloccato, il gioco continua normalmente. Nell'anteprima da file non parte nessun evento.
