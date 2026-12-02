## Decisione aggiornata del proprietario — 2 dicembre 2026

Archivio temporaneo senza backup, per scelta esplicita del proprietario. Applicare anche
setup/shooting-media-v2.sql: rimuove soltanto il requisito di backup. Lasciare
MEDIA_BACKUP_VERIFIED_AT vuoto. Restano obbligatori controllo dello spazio, quota e
MEDIA_CAPACITY_VERIFIED_AT reale. La gallery non viene rimossa.
Le indicazioni precedenti sul backup obbligatorio riportate sotto sono superate da questa decisione.

# Archivio fotografico EPOCAR

## Eliminazione degli scatti

Applicare anche `setup/shooting-media-v4.sql` prima del frontend aggiornato.
La selezione multipla permette di eliminare foto non più necessarie, con conferma.
Solo gli amministratori possono eliminare foto già consegnate; le copie pubblicate
devono prima essere ritirate dalla Gallery. Un'elaborazione attiva va lasciata terminare.
L'operazione revoca nuove letture e registra l'intervento; i link già emessi scadono entro
60 secondi. La quota resta impegnata fino alla pulizia fisica: almeno un'ora di attesa
per far scadere le firme di upload, poi il successivo ciclo di manutenzione.
La radice `https://foto.epocarpc.com` reindirizza all'area fotografica del sito;
S3 resta privato e non offre una pagina da navigare senza autorizzazione.

## Attivazione del 2 dicembre 2026

- Ambiente Coolify `shooting-media` (`lvby8pbzeqlyjydgmnheale9`), applicazione
  `rzrkdjn8z7mvvnu2w06kkloa`, nel solo progetto EpocarPC.
- Migrazioni v1, v2 e **shooting-media-v3.sql** applicate dal proprietario.
  La v3 aggiunge il filtro sulla riga di configurazione richiesto da Supabase safe-update;
  non disabilitare questa protezione.
- Configurazione Garage incorporata nell'immagine `Dockerfile.garage`: nessun bind mount
  relativo del file TOML, che Coolify può risolvere come directory assente.
- DNS A `foto` e `s3-foto` verso `92.42.46.188`, HTTPS verificato per entrambi.
- Bucket privato, CORS limitato a `https://epocarpc.com`, pulizia multipart configurata.
- Upload attivi; quota 20 GiB, massimo file 25 MiB, massimo 40 megapixel,
  margine disco 10 GiB. Circa 127 GiB liberi al controllo; contenitore media limitato a 1 GiB.
- `/health` pubblico verificato: `ready: true`, `uploads_enabled: true`.
  Accesso anonimo all'area fotografica reindirizzato al login.
- Backup non configurato per decisione esplicita del proprietario, attestazione lasciata vuota.
  Il traffico incluso dal fornitore resta da documentare; non è misurato dal preflight.
- Test SQL isolati superati anche applicando la v3 due volte. Resta la prima consegna reale
  completa con account fotografo/destinatario: nessuna foto o prenotazione reale usata nei controlli.

Risorsa dedicata nel progetto Coolify **EpocarPC** b51m2xv0i8hcc2wlpjw17g2v.
Non modificare CMS, audio/video, altri progetti, rete condivisa o configurazioni del server.

## Stato iniziale

Il Compose nasce con upload **disabilitati**, quota zero e verifiche mancanti.
Non distribuire questa risorsa prima di aver verificato capacità e backup fuori dal server.
La nuova interfaccia è /shooting/foto; il vecchio archivio Supabase resta indipendente.

Servizi: Garage 2.6.0 (512 MiB) e API/worker Node 22 (1 GiB, una CPU).
Un solo elaboratore di immagini; upload browser concorrenti: due.
Il volume media-data contiene metadati e oggetti Garage; non usare un volume temporaneo.
Le chiavi S3 sono dedicate al solo bucket epocar-shooting. Nessun bucket pubblico.

## Prerequisiti e attivazione

1. Rilevare RAM disponibile, disco libero, traffico incluso/residuo, spazio dei backup e carico
   dei servizi già presenti. Stabilire la quota conservando almeno 2 GiB liberi,
   oltre al margine necessario agli altri servizi. I limiti dei contenitori non sono una prova
   della capacità libera dell'host.
2. Verificare un backup **esterno** di Garage e dei metadati PostgreSQL, con ripristino di prova
   e confronto SHA-256 dei file. Un'altra cartella sullo stesso disco non basta.
   Confermare anche che la destinazione possa conservare i dati privati e che abbia una
   politica di scadenza compatibile: copie ritirate/scadute non devono riapparire dopo un ripristino.
3. Applicare nel Supabase esterno EPOCAR, nell'ordine, gallery-thumbnails-v1.sql
   (se non già applicata) e shooting-media-v1.sql. Non usare il progetto Supabase gestito
   dalla configurazione locale. Le migrazioni pregresse del calendario rimangono un'attivazione separata.
4. Creare un ambiente/risorsa separato nel solo progetto autorizzato:
   base directory /deploy/shooting-media, Compose /compose.yml.
   Impostare runtime segreti dedicati, senza inserirli in Git o nei log:
   GARAGE_RPC_SECRET (64 cifre esadecimali), S3_ACCESS_KEY (GK + 32 cifre esadecimali),
   S3_SECRET_KEY (64 cifre esadecimali), SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY.
   Entrambe le chiavi Supabase devono appartenere a cgbaunizlqqhctiiogok.
5. Collegare HTTPS foto.epocarpc.com al servizio media:8080 e
   s3-foto.epocarpc.com a garage:3900. Il proxy deve conservare percorso, query,
   Host e Content-Length necessari alla firma S3. Non esporre RPC o amministrazione Garage.
6. Dopo l'avvio di Garage, eseguire nel contenitore media:
       node configure-storage.mjs
   Configura CORS per https://epocarpc.com e abortisce multipart incompleti oltre un giorno.
   Un errore interrompe il comando; non proseguire con bucket/CORS incompleti.
7. Eseguire nel contenitore media:
       npm run preflight
   L'output non contiene segreti. Documentare separatamente misura reale del server,
   piano di traffico e prova di backup/ripristino; il comando misura solo filesystem/cgroup
   e controlla la presenza delle attestazioni, non verifica da solo il backup esterno.
8. Solo dopo esito positivo impostare MEDIA_QUOTA_BYTES, MEDIA_CAPACITY_VERIFIED_AT e
   MEDIA_BACKUP_VERIFIED_AT (timestamp ISO delle verifiche reali), quindi
   MEDIA_UPLOADS_ENABLED=true e riavviare **solo questa risorsa**.
   La quota comprende riserve per elaborazione, originali e copie pubbliche;
   non coincide con i soli byte dei JPEG. Non impostare date fittizie per superare il blocco.
9. Pubblicare il frontend dopo SQL e servizio, quindi provare una piccola consegna reale:
   upload, anteprima, assegnazione, download con account destinatario, diniego ad altro account,
   pubblicazione, ritiro. Verificare che i byte delle foto arrivino dal server, non da Vercel/Supabase.

Non acquistare risorse aggiuntive per aggirare un preflight negativo.
Se uno dei prerequisiti manca, lasciare il servizio non distribuito e gli upload disabilitati.

## Limiti configurabili

- MEDIA_MAX_FILE_BYTES: 26214400 (25 MiB), massimo consentito dal DB 100 MiB.
- MEDIA_MAX_PIXELS: 40000000 (40 megapixel). Adeguare insieme a RAM e prove su foto reali.
- MEDIA_MIN_FREE_BYTES: 2147483648, margine minimo del filesystem.
- MEDIA_QUOTA_BYTES: 0 per default. Nessuna quota stimata dal numero di utenti.
- JPEG/PNG/WebP statici; RAW e immagini animate esclusi. Servono ancora quantità e peso
  tipici indicati dal fotografo prima del dimensionamento definitivo.

Non aumentare solo il limite nel browser: server e database validano nuovamente i dati.
I JPEG non vengono ridimensionati o ricompressi per la consegna; metadati descrittivi/GPS
rimossi, orientamento e profilo colore preservati. PNG/WebP diventano JPEG alla risoluzione
originale su fondo bianco. Anteprima WebP fino a 1600 px, miniatura fino a 600 px;
copia pubblica JPEG fino a 2400 px, separata dal download privato.

## Flusso e permessi

- Admin e staff: gestione delle foto di tutte le serate, senza nuovi permessi di prenotazione.
- Fotografo: account normale, abilitazione esplicita a una o più serate da parte di un admin.
- Nell'area fotografica admin: inserire l'email verificata del fotografo, abilitarlo alla serata
  e comunicargli /shooting/foto. Nessun messaggio viene spedito automaticamente.
- Assegnare non consegna. Consegna avvia una sola volta le 720 ore.
- Correzione dopo consegna: solo admin, prima ritirare eventuale pubblicazione.
  La scadenza resta invariata. Le nuove autorizzazioni di lettura non includono i destinatari rimossi.
- I link privati già emessi hanno validità massima di 60 secondi, ridotta alla scadenza della consegna;
  dopo revoca non se ne possono ottenere altri. Nessuna cache pubblica per risposte private.
- Targhe: soltanto con Mostra targa nella scelta dei destinatari, con controllo della serata
  e lettura registrata. Non compaiono nelle liste o nei filtri.
- Pubblicazione: solo admin, foto aperta e verifica esplicita per scatto, consensi controllati dal DB
  sia alla preparazione sia all'attivazione. I destinatari devono essere confermati e dello stesso slot.
- Prenotazioni manuali: riconoscibili, escluse dalla consegna tramite account. Scaricare la copia
  privata e consegnarla direttamente come nel flusso precedente; nessun consenso online inventato.
- Ritiro: il collegamento pubblico viene disattivato nel DB prima della pulizia fisica.
  Le risposte pubbliche già ricevute possono rimanere nella cache del browser fino a 60 secondi.

## Ripresa, pulizia e recupero

La chiave di deduplicazione è serata + SHA-256 del file originale.
Per riprendere riselezionare lo stesso file: le parti già ricevute non vengono ricaricate.
I file corretti dopo un errore hanno un hash diverso; i file identici non generano nuove consegne.
Il file sorgente rimane privato e non è il file di download; l'elaboratore verifica hash e formato.

Leases PostgreSQL e percorsi separati per tentativo proteggono il risultato dai retry.
Il worker recupera la coda all'avvio, dopo ogni upload completato e ogni cinque minuti;
la manutenzione è oraria e viene richiamata anche al ritiro.
Le letture autorizzate verificano sempre la scadenza, anche prima della pulizia fisica.
Il sorgente temporaneo viene rimosso dopo un'ora dall'upload elaborato, quando tutte le firme
di upload sono scadute. Upload incompleti/errati oltre 24 ore diventano eliminabili:
riselezionandoli dopo la pulizia si ricomincia il caricamento.
Le foto pronte non consegnate scadono dopo 30 giorni dal caricamento;
le consegnate dopo 30 giorni dalla consegna. Le copie pubbliche approvate restano.
Errori di cancellazione non liberano la quota finché la cancellazione non è confermata.

Backup Garage: per una copia coerente su nodo singolo sospendere i nuovi upload,
attendere il worker e fermare **solo Garage** durante la fotografia coerente di meta + objects.
Copiare su destinazione esterna cifrata e conservare anche la configurazione/chiavi in archivio
segreto. Coordinare una copia PostgreSQL EPOCAR con l'archivio: file, lotti, abilitazioni,
pubblicazioni, audit e riferimenti a gallery_images e shooting_requests devono essere ricostruibili.
Ripristinare prima in un ambiente isolato, verificare gli hash e poi rieseguire la pulizia delle
scadenze e dei ritiri prima di rendere accessibile il servizio recuperato.

Per sospendere nuovi upload: MEDIA_UPLOADS_ENABLED=false e riavvio del solo servizio media.
Per tornare al frontend precedente usare il commit precedente senza cancellare bucket o tabelle:
il vecchio archivio non è stato spostato e i nuovi file vanno mantenuti fino a scadenza.
Non riattivare link pubblici o destinatari da un backup più vecchio.

## Collaudo locale

Dalla radice del repository:
    npm test --prefix deploy/shooting-media
    npx vitest run src/test/shooting-media-sql.test.ts

I test Node usano Garage 2.6.0 isolato in Docker e credenziali sintetiche:
bucket privato, firme con dimensioni vincolate, multipart, ripresa, header download,
cancellazione e ripristino locale su secondo contenitore. Il test fotografico confronta
i pixel decodificati prima/dopo la rimozione dei metadati JPEG.
Il test SQL usa PostgreSQL 17 isolato, non Supabase di produzione.

Fonti: https://garagehq.deuxfleurs.fr/documentation/quick-start/
e https://garagehq.deuxfleurs.fr/documentation/reference-manual/s3-compatibility/
