## Decisione aggiornata del proprietario — 2 dicembre 2026

Archivio temporaneo senza backup, per scelta esplicita del proprietario. Applicare anche
setup/shooting-media-v2.sql: rimuove soltanto il requisito di backup. Lasciare
MEDIA_BACKUP_VERIFIED_AT vuoto. Restano obbligatori controllo dello spazio, quota e
MEDIA_CAPACITY_VERIFIED_AT reale. La gallery non viene rimossa.
Le indicazioni precedenti sul backup obbligatorio riportate sotto sono superate da questa decisione.

# Caricamento e smistamento delle foto shooting

Implementazione del 2 dicembre 2026. Nuova area /shooting/foto, richiamabile anche
dalla dashboard. Griglia con selezione multipla, filtri sul database, paginazione,
assegnazione separata dalla consegna e verifica amministrativa della pubblicazione.

Il fotografo lavora soltanto sulle serate abilitate; lo staff gestisce le foto senza
ricevere permessi sulle prenotazioni. I contatti non vengono trasmessi al nuovo modulo; le targhe sono disponibili soltanto con
il comando esplicito Mostra targa e ogni lettura viene registrata.
Le foto precedenti si gestiscono da Shooting → Gallery → Consegne precedenti su Supabase;
non sono migrate né cancellate dal nuovo servizio.

## Installazione

Nuova migrazione: setup/shooting-media-v1.sql, dopo shooting-manual.sql e
gallery-thumbnails-v1.sql. Tabelle private e RPC dedicate, con accesso del servizio
limitato a un solo punto d'ingresso. Nessuna modifica alle migrazioni applicate,
ai tipi generati Supabase o al modulo di prenotazione pubblico.

Servizio e guida operativa: deploy/shooting-media/README.md.
Dominio API: foto.epocarpc.com. Dominio S3: s3-foto.epocarpc.com.
I file viaggiano direttamente fra browser e server; Supabase tratta solo metadati/autorizzazioni.
Le copie pubbliche passano dal servizio fotografico, senza trasferire file tramite Vercel.

## Stato della pubblicazione

Non sono state applicate migrazioni all'istanza esterna né create risorse sul server.
La lettura del progetto Coolify con il token locale non ha consentito di verificarne
le risorse (HTTP 403). Non sono quindi confermati spazio, RAM, traffico incluso, backup esterno
e relativo ripristino sul server reale. Il servizio rimane non distribuito e gli upload
nascono disabilitati, come richiesto dal piano. Nessun servizio a pagamento attivato.

Restano da confermare quantità/peso delle foto del fotografo prima di cambiare
i limiti iniziali di 25 MiB e 40 megapixel. Non è stato eseguito un trasferimento
massivo di immagini esistenti.

## Validazione

Le prove usano soltanto dati e account sintetici, PostgreSQL e Garage isolati.
La verifica del ripristino riguarda una copia locale di prova del bucket:
non attesta l'esistenza di un backup esterno del server.

Consultare tests/shooting-media.spec.ts per caricamento con retry, assegnazione
e consegna multipla, verifica per scatto prima della pubblicazione, ritiro,
blocco degli upload prima del preflight e layout a 390/768/1440 px.

Esito del collaudo: 24 scenari browser passati, 12 test del servizio passati,
integrazione PostgreSQL di permessi/consegne/pubblicazioni passata.
Verificate anche le regressioni di prenotazioni, agenda, PDF/Excel e gallery precedente.
TypeScript e build completati; lint senza errori (avvisi già presenti nel progetto).
Graphify aggiornato con estrazione AST locale, senza API a pagamento.
