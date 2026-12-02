# EPOCAR — consumi e consolidamento, 2 dicembre 2026

## Dati disponibili e limiti della misura

Valori forniti dall’amministratore: egress 2,61/5 GB (52,2%), database 36/500 MB (7,2%), utenti attivi 44/50.000 (0,088%), file 0,38/1 GB (38%), ingestione log 0,53/1 GB (53%), interrogazione log 31,7/100 GB (31,7%). Periodo di accumulo e azzeramento sconosciuti. Non sono una previsione mensile.

La scoperta dei connettori non ha trovato connessioni attive Supabase/Vercel. Mancano andamento giornaliero, attribuzione per progetto/servizio, cache/origine e consumi Vercel. La verifica pubblica del sito non ha fornito una chiave anonima riconducibile al progetto esterno autorizzato: l’inventario reale delle immagini non è stato letto; è pronta la procedura e la simulazione su una foto locale pubblica. Non sono state eseguite letture di dati personali, modifiche ai piani o operazioni remote. La soglia interna del 70% è un punto di revisione, non un blocco automatico o una garanzia.

Prima del confronto mensile annotare in dashboard periodo, azzeramento, egress quotidiano per servizio/progetto, cache hit, spazio file e invocazioni. Ripetere la stessa rilevazione dopo almeno 7 giorni comparabili. I valori Supabase sono condivisi per organizzazione. Non sommare le quote cache/origine come se fossero intercambiabili. Nessun sistema di allarmi a pagamento viene aggiunto.

## Cambiamenti e misura locale

Il bundle di ingresso precedente misurava 1.991.284 byte, 583.249 byte gzip. Pagine secondarie, Consiglio, editor e sezioni amministrative vengono ora caricati su richiesta. Il confronto riproducibile è in `docs/free-tier-measurements.json`; schermate e navigazione sintetica sono in `work/cost-audit/`; riguarda il codice e percorsi sintetici, non la bolletta di produzione.

I dati Eventi/News dell’amministrazione si leggono solo nel pannello attivo, con colonne ridotte e paginazione. Lo shooting aggiorna ogni 30 secondi solo Agenda/Richieste visibili; foglio fotografo e altre viste non fanno polling. Le scritture continuano a ricontrollare la capienza nel database.

La gallery usa `/media/gallery.json`, una risposta anonima con soli metadati pubblici e cache CDN di 5 minuti, ETag e cache browser di un minuto. Il calendario usa `/calendario/eventi.ics`, cache CDN di 15 minuti e cache browser di un minuto. Non basta un ETag per evitare una lettura all’origine: il risparmio delle interrogazioni richiede un HIT della CDN. Cache in memoria non viene considerata persistente tra istanze serverless.

Le immagini nuove hanno un originale conservato e una miniatura WebP da massimo 600 pixel. Nessuna chiamata a Image Transformations Supabase Pro. Le immagini precedenti restano funzionanti con l’originale finché non vengono predisposte le miniature. Le varianti del CMS restano gestite dal CMS. Nessuna migrazione automatica di contenuti tra CMS e Supabase.

## Inventario e simulazione immagini

`scripts/gallery-thumbnail-inventory.mjs` è in sola lettura. Senza argomenti usa URL/chiave pubblici del progetto EPOCAR esterno e pagina tutti i metadati pubblici. Non accetta chiavi di servizio, non interroga bucket privati e non scrive sul server. `--input <inventario.json>` usa un elenco già esportato. `--simulate` scarica solo gli originali pubblici consentiti e misura localmente la miniatura: anche questi download consumano egress. `--sample src/assets/hero-car.jpg` prova una foto pubblica locale senza scaricare file Supabase.

Non vengono applicate conversioni massive. Il report contiene file, esclusioni, byte letti e byte simulati. Un eventuale backfill va quantificato e verificato prima di scrivere miniature o aggiornare record. Non eliminare originali o documenti per ridurre le quote.

## Pubblicazione

1. Applicare sul database esterno EPOCAR `setup/gallery-thumbnails-v1.sql` e `setup/events-calendar-v1.sql`. Non usare il progetto gestito non correlato. Gli script sono additivi e ripetibili; i tipi generati restano invariati.
2. Distribuire i commit frontend/API solo dopo la conferma SQL. Non serve ridistribuire Edge Function. Il vecchio endpoint gallery-list resta disponibile ai client precedenti.
3. Verificare su Vercel pubblico almeno una risposta `x-vercel-cache: HIT` su due richieste ravvicinate allo stesso URL senza cookie/autorizzazione, per gallery e calendario. Localmente si verificano gli header e i dati, non l’effettiva cache geografica Vercel.
4. Verificare che gli endpoint privati non ricevano cache pubblica. Il calendario contiene solo eventi pubblicati con data e notifiche minime di ritiro: nessun partecipante, targa, riunione privata o documento.
5. Il calendario conserva UID e revisioni, ritira gli appuntamenti anche dopo cancellazione dell’evento e ripristina lo stesso UID alla ripubblicazione. Un errore origine produce 503/no-store. L’aggiornamento nell’app del socio dipende da Google/Apple/Outlook e non è immediato.

## Proposta per il Consiglio

Si propone di mantenere inizialmente Supabase e Vercel gratuiti, intervenendo sugli sprechi prima di acquistare abbonamenti. Dopo il confronto dei consumi e delle risorse disponibili per il progetto EpocarPC, valutare un contributo documentato per il server esistente, fino a 10 euro mensili. Il contributo deve chiarire quota di hosting, spazio, traffico, backup esterno, gestione degli aggiornamenti e responsabilità di ripristino; non equivale a un servizio di assistenza continuativa incluso.

La capacità del server condiviso e il costo effettivo non sono ancora verificati. Non si installano servizi su altri progetti e non si cambia la configurazione condivisa. La migrazione Supabase rimane separata e richiede prova di ripristino e ritorno al sistema attuale.

Supabase Pro parte da 25 USD/mese, fuori dal tetto indicato; Vercel Pro parte da 20 USD/mese. Un server Supabase completo richiede almeno 4 GB RAM e ne raccomanda 8 o più, oltre a backup e manutenzione. Prima di mantenere Vercel Hobby verificare l’idoneità dell’uso associativo: il piano è descritto come personale non commerciale, non basta presumere che ogni associazione vi rientri.

Fonti verificate il 2 dicembre 2026: [Supabase](https://supabase.com/pricing), [egress](https://supabase.com/docs/guides/platform/manage-your-usage/egress), [self-hosting](https://supabase.com/docs/guides/self-hosting/docker), [Vercel](https://vercel.com/pricing), [condizioni Hobby](https://vercel.com/docs/limits/fair-use-guidelines).
