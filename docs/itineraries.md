# Itinerari Epocar e della community

## Installazione esterna

Progetto Supabase EPOCAR: `cgbaunizlqqhctiiogok`. La v1 editoriale rimane la base. Dopo `setup/itineraries.sql` e `setup/account-deletion-v12.sql`, revisionare e applicare `setup/itineraries-community-v2.sql`, poi distribuire il frontend corrispondente. Non occorrono nuove Edge Function. Non distribuire al progetto gestito indicato da supabase/config.toml.

La migrazione v2 è transazionale e rieseguibile; non contiene seed e non cambia i contenuti o gli slug esistenti, che restano editoriali. Estende anche i corpi delle RPC account_deletion_status/prepare mantenendone firme, controlli, grants service-only e protezione dell'ultimo admin. Non rieseguire la vecchia v12 dopo la v2 senza reinstallare subito la v2: sovrascriverebbe gli agganci alla community. I controlli di completezza vengono eseguiti prima della pulizia account e prima delle scritture dei contributori.

Le scritture dirette della v1 vengono revocate (incluse quelle per colonna); il nuovo frontend usa RPC con identità da JWT e verifiche nel database. Durante la transizione il vecchio frontend può leggere il catalogo ma non salvare; nessun fallback ripristina le vecchie scritture. Il nuovo frontend conserva la lettura v1 quando le RPC community non sono ancora installate, ma non apre i contributi. Non eliminare tabelle per effettuare rollback: ritirare i contenuti e mantenere una versione del frontend compatibile con le RPC.

## Pubblicazione e identità

Gli utenti del sito con email_confirmed_at confermato nel servizio Auth possono contribuire, senza ammissione associativa. Non si modificano globalmente le impostazioni Auth. Una richiesta di cancellazione già preparata blocca le nuove scritture.

In Area personale → I miei itinerari si sceglie una firma pubblica (2–60 caratteri, non univoca), senza copiare dati dal profilo privato. La firma si applica ai propri itinerari e alle proprie valutazioni; modificarla non attribuisce ruoli o qualità di socio. Il frontend permette il reinvio della conferma email e l'aggiornamento dello stato.

L'editor condiviso supporta bozze con solo titolo/slug e pubblicazione diretta quando descrizione breve, testo, partenza, arrivo e mappa HTTPS sono completi. Slug immutabili e revisioni impediscono sovrascritture concorrenti; UUID client e digest riconoscono i retry identici di creazione. Zona, mezzi, distanza/durata indicative e fino a 50 tappe restano facoltativi. Nessuna geolocalizzazione o generazione di percorsi.

Nel catalogo /itinerari e nelle schede /itinerari/:slug si distinguono Redazione e Community; tutti gli elenchi sono paginati (24 elementi), inclusi contributi, segnalazioni e storico. Le query private sono separate per account e ambito; la cache non sostituisce le verifiche di proprietà sul server.

## Voti, consigli e segnalazioni

Una valutazione per utente/itinerario: 1–5 stelle e testo semplice facoltativo fino a 2.000 caratteri. Si può modificare o eliminare; l'autore di un itinerario della community non può votarlo. Media e conteggio derivano dai soli voti visibili, senza cache aggregata da correggere manualmente.

Gli utenti verificati possono segnalare itinerari e valutazioni con motivo e nota fino a 1.000 caratteri. Le segnalazioni non sono pubbliche, non causano oscuramento automatico e restano al massimo una aperta per utente/contenuto. I retry non creano segnalazioni duplicate.

Limiti per account nelle 24 ore: 5 nuove creazioni, 50 salvataggi di valutazioni e 20 nuove segnalazioni. Le brevi transazioni di scrittura sono serializzate nel modulo per proteggere quote, moderazione e cancellazione account; nessun limite è affidato al browser.

## Moderazione e ritiro

In Dashboard → Itinerari sono presenti Catalogo e revisione, Segnalazioni, Da adottare e Nascosti. Gli admin possono modificare i contenuti, nascondere/ripristinare itinerari o singole valutazioni, chiudere segnalazioni e consultare lo storico riservato. Ogni decisione è registrata con operatore, motivo e data; il browser non può modificare lo storico. Lo staff può partecipare come normale account verificato, senza privilegi di moderazione.

Un autore non può riattivare un contenuto nascosto. Il ripristino di un itinerario lo riporta in bozza, senza pubblicarlo automaticamente. Nascondere una valutazione esclude anche il voto dalla media; eliminarla come autore non rimuove il blocco di moderazione, così non si può aggirarlo reinserendo lo stesso contributo.

Le bozze mai pubblicate possono essere eliminate. I percorsi già pubblicati vengono invece ritirati con stato Rimosso, conservando i contributi ricevuti. Non sono più accessibili pubblicamente.

## Copertine

Nuovo bucket privato itinerary-community-images: JPEG/PNG/WebP fino a 5 MB, oggetti nella cartella UUID dell'account e nomi casuali. Nessun ampliamento dei permessi del bucket News; le vecchie copertine editoriali continuano a funzionare.

Gli autori possono leggere le proprie immagini, gli admin quelle da revisionare; gli anonimi possono ottenere una URL firmata soltanto per immagini di un itinerario attualmente pubblicato. Le URL durano 60 secondi e vengono rinnovate dal frontend; una URL già emessa resta utilizzabile fino alla scadenza. Le policy restrittive impediscono a permessi generici di altri bucket di esporre questi file. Non sono consentite sovrascritture, cancellazioni di file altrui o cancellazioni di immagini ancora referenziate.

La rimozione dei record non elimina automaticamente file potenzialmente riutilizzabili: gli upload privati non referenziati restano riservati e richiedono un'eventuale pulizia amministrativa con Storage API, mai DELETE SQL su storage.objects. Le immagini collegate ai percorsi da adottare devono essere conservate.

## Account eliminati

La cancellazione resta esclusivamente nel delete-account esistente. Prima della pulizia, status verifica funzioni, grants, RLS, vincoli e trigger v2. La preparazione ritira i percorsi e impedisce nuove pubblicazioni, anche tra prepare e cancellazione Auth. La Tesoreria non viene modificata.

Alla cancellazione effettiva, firma pubblica e valutazioni dell'account vengono eliminate; i percorsi pubblicati almeno una volta passano alla coda privata Orfani/Da adottare. Le bozze mai pubblicate vengono eliminate. Un percorso già esplicitamente Rimosso rimane rimosso, senza tornare nella coda di adozione.

Solo un admin può adottare un orfano: diventa una bozza editoriale firmata «Proposto da un utente della community». La pubblicazione richiede revisione e un salvataggio successivo. Non si trasferisce l'autore a un altro account e non si conserva la precedente firma nei dati pubblici. I trigger Auth gestiscono atomicamente anche la fase tra eliminazione e finalize e i retry.

## Collaudo

Test SQL su PostgreSQL temporaneo con rete disabilitata: proprietà, email non verificata, permessi, rate limit concorrenti, unicità voti, oscuramento, media, storage con policy permissive estranee, preflight incompleto e cancellazione account/adozione. Test interfaccia e browser desktop/mobile con risposte sintetiche; prima del rilascio verificare sul progetto corretto anche Storage e reinvio conferma email reali.

Il modulo resta in src/lib/itineraries.ts; editor e presentazione non accedono alle tabelle private. Nessun tipo generato del progetto gestito è modificato. La community è limitata agli itinerari: nessun social generale, follower, messaggi, thread, newsletter o notifica WhatsApp.

## Consigli su dove mangiare ed esperienze (v3)

Dopo v2 applicare `setup/itineraries-recommendations-v3.sql` prima di pubblicare il frontend. Non rieseguire v2 dopo v3 senza reinstallare anche v3: v2 sostituirebbe la RPC di salvataggio. La migrazione v3 è rieseguibile e non modifica i consigli esistenti.

La sezione facoltativa contiene fino a 20 consigli ordinati per itinerario (categoria `food`/`experience`, nome, località, descrizione come testo semplice e mappa HTTPS). È condivisa tra editor community e redazione e segue proprietà, revisioni e moderazione dell’itinerario. I client precedenti che omettono `recommendations` conservano i valori esistenti; un array vuoto esplicito li rimuove. I dati precedenti si leggono come elenco vuoto. Nessun servizio di ricerca locali o prenotazione.

## PDF degli itinerari

La scheda pubblica offre “Scarica PDF”, anche senza account. Prima del download si rilegge l’itinerario pubblicato, quindi si genera un A4 con logo e font Epocar locali (licenze in src/assets/pdf), descrizione, tappe, consigli, link cliccabili e QR della mappa. Le copertine private vengono richieste con firma di 60 secondi e inserite nel documento solo se leggibili; un’immagine mancante non blocca il PDF. Nessun servizio esterno riceve il contenuto.

Il generatore è caricato soltanto al clic. Il PDF esclude recensioni, segnalazioni e dati privati. Per URL della mappa troppo grandi per il QR, il QR apre la scheda pubblica che contiene il link; il collegamento cliccabile al percorso resta presente. Le prove brevi e lunghe con accenti sono generate e renderizzate in work/itinerary-pdf-preview (artefatti locali non da committare).
