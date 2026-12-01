# Assistenza alle domande di ammissione

## Installazione sull’istanza esterna Epocar

1. Dopo membership-sync-v6.sql e membership-application-v7/v9.sql, applicare `setup/membership-assistance-v1.sql`. È transazionale e rieseguibile; non approva domande né modifica Tesoreria o registro soci.
2. Aggiornare la Edge Function esterna `treasury-sync` con `setup/functions/treasury-sync/index.ts`, mantenendo JWT/configurazione e secret attuali. Non distribuire al progetto managed estraneo. Il vecchio sorgente in supabase/functions è legacy: non usarlo per aggiornare questo flusso.
3. Pubblicare il frontend solo dopo questi passaggi. Verificare una bozza sintetica, un invio assistito e il polling della Tesoreria prima dell’uso reale.

## Dashboard

Solo gli amministratori possono cercare e aprire il dettaglio delle domande, correggere i campi del richiedente nelle bozze elettroniche e inviare per conto loro. Gli altri ruoli mantengono le visibilità precedenti sulle domande inviate, ma non leggono bozze e relativi allegati di altre persone. Non si creano nuove domande per account assenti.

Il riepilogo distingue valori salvati, campi mancanti/non validi e accettazioni online con data. Non ricostruisce testo digitato senza salvare. I valori di formato non valido omessi dal salvataggio pubblico della bozza sono ora segnalati esplicitamente; non sono registrati in log diagnostici. La migrazione corregge anche il limite del nome completo derivato: 121 caratteri, coerente con nome e cognome da 60 caratteri ciascuno.

Le correzioni si salvano separatamente dall’invio. Il riepilogo viene bloccato per la conferma; la revisione server comprende anche le modifiche dei client precedenti. In caso di conflitto, ricaricare prima di riprovare. Un retry della stessa operazione è idempotente.

## Evidenza delle dichiarazioni

Quando mancano dichiarazioni obbligatorie occorre un documento del richiedente (PDF, JPG o PNG, massimo 10 MB), un motivo dell’assistenza e l’indicazione delle singole dichiarazioni attestate. L’operatore deve verificarne il contenuto: la presenza di un file non è una verifica automatica della sua autenticità o sufficienza. Non basta una delega generica priva delle dichiarazioni richieste.

Le date delle accettazioni online restano invariate; quelle mancanti restano NULL. Il consenso facoltativo alle comunicazioni non viene attivato dall’admin. Le dichiarazioni documentate sono registrate separatamente, con operatore, motivo, documento e fotografia dei dati in uno storico immutabile e privato. Nessuna modifica diretta a tale storico è concessa ai browser.

Gli allegati sono nel bucket privato membership-assistance, senza overwrite o cancellazione dal client. Download con URL firmati brevi, solo al richiedente della domanda o agli admin; il servizio della Tesoreria li firma per 600 secondi. I caricamenti interrotti non collegati restano privati: eventuale pulizia operativa va fatta via Storage API dopo verifica, mai cancellando solo righe SQL.

## Compatibilità Tesoreria e dati

Gli stati e le decisioni non cambiano. L’invio assistito porta solo draft → submitted. Il contratto pending conserva identificatori, paginazione e campo form; il documento dell’assistenza è usato come form se manca quello originario. I campi aggiuntivi submission_method e assistance distinguono l’intervento, con motivo, dichiarazioni documentate e documento firmato. Le versioni precedenti del client Tesoreria possono continuare a scaricare form.file_url; i nuovi campi sono opzionali.

Lo storico viene conservato come evidenza dell’intervento, non come anagrafica soci. Le procedure di cancellazione account continuano a preservare le domande inviate e gli atti; le evidenze private non vengono pubblicate né collegate ad altri account. La Tesoreria rimane la sola autorità per ammissione, tessera e quote.

Rollback applicativo: ritirare il frontend di assistenza senza rieseguire vecchie migrazioni sopra quella nuova; mantenere SQL e storico per non perdere evidenze. I client pubblici precedenti continuano a inviare le proprie domande.

## Verifiche

Test PostgreSQL isolati con i trigger reali v6/v7/v9: permessi, revisione, idempotenza, accettazioni mancanti, evidenze private, storico immutabile, compatibilità invio autonomo e pending della Tesoreria. Test UI e browser desktop/mobile con dati sintetici per correzioni, conflitti, conferma e invio documentato. Nessuna diagnosi su una persona reale è effettuata automaticamente.

## Correzione permessi delle bozze elettroniche

`setup/membership-application-grants-v2.sql` ripristina i grant UPDATE sulle sole colonne del richiedente, già previsti da v7, senza assegnare UPDATE sull’intera tabella o cambiare RLS e decisioni. Diagnosi verificata il 1 dicembre 2026 sull’istanza Epocar: INSERT era consentito, mentre UPDATE era limitato a email, file_path, filename, full_name, requested_category e status. Per questo la compilazione diretta poteva riuscire e la ripresa di una bozza elettronica fallire con permission denied. I test riproducono questi grant ridotti e verificano l’invio dopo la riparazione, la protezione degli esiti e l’isolamento tra account. Non dedurre lo stato dell’installazione dalla sola presenza delle colonne; controllare anche i privilegi.
