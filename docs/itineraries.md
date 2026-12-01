# Itinerari — catalogo editoriale dalla dashboard

## Installazione

Il modulo usa esclusivamente il Supabase esterno EPOCAR `cgbaunizlqqhctiiogok`. Applicare `setup/itineraries.sql` dopo revisione e prova isolata, poi distribuire il frontend. Non serve installare nuove Edge Function né modificare Strapi. L'archivio parte vuoto: nessun percorso reale o dimostrativo viene pubblicato dalla migrazione.

Questa è un'eccezione concordata alla regola editoriale Strapi, coerente con le News della dashboard. Gli altri contenuti e servizi mantengono le proprie sorgenti. Nessuna modifica alle tabelle operative o ai tipi generati del progetto gestito.

## Uso

In `/admin?tab=itinerari` gli amministratori possono cercare, filtrare, creare, modificare ed eliminare itinerari. L'editor salva bozze con il solo titolo e indirizzo; per pubblicare richiede anche descrizione breve, testo, partenza, arrivo e mappa HTTPS. L'indirizzo è immutabile dopo il primo salvataggio, il titolo rimane modificabile. Per ritirare una scheda scegliere Bozza e salvare. I conflitti di revisione non sovrascrivono altri salvataggi: riaprire dall'elenco dopo aver conservato le proprie modifiche.

Zona, mezzi, distanza/durata indicative, copertina e tappe sono facoltativi. Ogni tappa richiede il nome e può includere località, testo e mappa HTTPS. L'ordine nell'editor è quello sul sito. Sono previste fino a 50 tappe per scheda. Gli elenchi hanno paginazione lato database: nessun taglio silenzioso del catalogo.

Copertine JPEG/PNG/WebP fino a 5 MB usano l'archivio pubblico `event-images` delle News, con le autorizzazioni già esistenti: anche un'immagine caricata per una bozza è materiale editoriale pubblico. Eliminare o ritirare una scheda non cancella le immagini potenzialmente riutilizzate da altri contenuti. Le bozze dei record restano riservate agli amministratori tramite RLS. Nessun dato personale o nota privata è previsto nel modello.

Gli utenti consultano `/itinerari` e `/itinerari/:slug`, senza account. Il collegamento alla mappa è scelto dalla redazione e si apre esternamente: non vengono calcolati percorsi, raccolta la posizione o contattate API cartografiche. Un itinerario non è un evento e non crea iscrizioni. Nessun workflow di votazione del Consiglio o contributo social è implicito nella pubblicazione editoriale.

## Manutenzione e prove

Il modulo dati `src/lib/itineraries.ts` concentra contratto, validazione e query; editor e pagine pubbliche consumano quel contratto. Le tappe JSON sono validate anche nel database. RLS concede agli anonimi e agli account ordinari solo i pubblicati; solo admin può scrivere e vedere le bozze. Revisioni, date e indirizzo non sono scrivibili dal browser. La migrazione è rieseguibile e non contiene seed.

Eseguire i test itineraries (dominio, interfaccia e PostgreSQL isolato), upcoming-features, controlli dashboard/navigazione, TypeScript, lint e build. Prima del rilascio verificare sul progetto corretto bozza, pubblicazione, ritiro, ultimo salvataggio concorrente, copertina e percorso esterno. Il rollback funzionale consiste nel ritirare le schede e ripristinare il frontend precedente; conservare la tabella e i contenuti, senza DROP automatici.

Il social rimane un progetto futuro. Eventuali GPX, mappe incorporate, contributi o cambi di fonte dati vanno aggiunti al modulo senza spostare logica di accesso nei componenti pubblici.
