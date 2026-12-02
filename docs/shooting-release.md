# Natale su Ruote · Pubblicazione e prova di apertura

Il progetto esterno EPOCAR ha riferimento `cgbaunizlqqhctiiogok`. Il riferimento del progetto gestito in supabase/config.toml è diverso. Per ogni operazione remota controllare l'identità del progetto nella sessione MCP.

1. Con MCP Supabase autorizzato verificare i prerequisiti in sola lettura: auth.users, public.vehicles, public.vehicle_type, public.profiles, public.user_roles e public.has_role(uuid,app_role). Controllare eventuali installazioni v32/v33 e dati esistenti. Se una serata v32 è già aperta, concordare prima il luogo di ritrovo e la transizione: v33 verifica che le serate aperte abbiano un luogo.
2. Applicare tramite MCP le migrazioni `setup/shooting-requests-v32.sql`, `setup/shooting-agenda-v33.sql` e `setup/shooting-slots.sql`, in ordine. Verificare grant, RLS, due serate e, alla prima installazione, cinque slot per serata. Per aggiornare una installazione v33 eseguire solo shooting-slots.sql. La prima installazione imposta le serate chiuse.
3. Pubblicare con MCP l'Edge Function `shooting-receipt` con entrypoint index.ts e il modulo templates.ts della stessa directory. È richiesta una sessione Supabase valida. Testare che una chiamata senza sessione sia respinta.
4. In Brevo verificare il mittente per la posta transazionale. In Supabase → Edge Functions → Secrets configurare `BREVO_API_KEY` e `SHOOTING_EMAIL_FROM`. I cinque template sono inclusi nella funzione e producono HTML e testo semplice. Verificare quota disponibile prima degli invii collettivi.
5. Distribuire il frontend su Vercel con i binding pubblici Supabase del progetto EPOCAR. In una prova controllata verificare login e ritorno al modulo, una ricevuta nella casella di test, una conferma, uno spostamento e un annullamento. Il flusso maltempo chiude la serata e marca tutte le richieste coinvolte: provarlo su una serata di staging.
6. In Amministrazione → Shooting impostare luogo, testi approvati e versione, poi aprire la raccolta. Verificare le autorizzazioni individuali dei soggetti riconoscibili al momento delle foto. Nessuna foto viene pubblicata dal modulo.

## Prenotazioni manuali dalla dashboard

Applicare `setup/shooting-manual.sql` sul progetto esterno dopo `shooting-slots.sql` e `shooting-photos.sql`, poi distribuire il frontend. Non occorre aggiornare le Edge Function. La migrazione conserva tutte le richieste online e i relativi permessi di lettura.

In **Shooting → Richieste** oppure **Agenda**, scegliere la serata e aprire **Aggiungi prenotazione manuale**. Inserire nome, cognome, telefono, tipo/marca/modello del veicolo e slot concordato; targa e note sono facoltative. Ogni inserimento riserva un posto per un veicolo, anche a raccolta online chiusa. Le serate annullate e gli slot completi sono bloccati sul server con lo stesso lock degli appuntamenti online. Un retry identico restituisce la prenotazione esistente.

Le prenotazioni sono identificate come manuali, senza creare o impersonare account, senza salvare veicoli nel garage e senza registrare accettazioni dei documenti o autorizzazioni alle immagini. Nominativo e telefono restano riservati all’agenda amministratore. Il foglio fotografo indica il nominativo e la necessità di verificare i consensi; la pubblicazione in gallery resta esclusa. Le foto di questi partecipanti vanno consegnate direttamente, perché non hanno un’area personale.

Spostamenti e annullamenti usano i controlli esistenti, liberano i posti e aggiornano la coda Google Calendar. L’operatore deve comunicare direttamente conferme, cambi di orario e annullamenti, anche per maltempo: non partono email automatiche per queste prenotazioni. Ogni cambiamento registra l’operatore. Prima della messa in produzione verificare creazione, ultimo posto conteso con un appuntamento online, spostamento, annullamento e sincronizzazione Google su staging.

## Agenda per slot

L’apertura di **Shooting** mostra l’Agenda: ogni slot indica posti liberi, occupati e capienza. Su desktop gli slot sono in griglia; su telefono si espandono singolarmente, mantenendo sempre visibili orario e disponibilità. Il conteggio usa tutte le assegnazioni della risposta amministrativa, come i controlli del database, e non cambia applicando filtri alle richieste.

Dallo slot si può scegliere una richiesta in attesa oppure aprire una prenotazione manuale con l’orario già selezionato. **Dettagli** apre contatti, note, consensi, spostamento e annullamento; la targa viene letta e registrata solo premendo **Mostra targa per accesso**. Uno slot completo resta selezionabile solo per la prenotazione che lo occupa già. Il server ricontrolla sempre capienza e revisione.

La disponibilità si aggiorna ogni 30 secondi con la pagina visibile, al ritorno e dopo le operazioni; **Aggiorna** forza una lettura. Un errore conserva i dati precedenti e segnala che non sono aggiornati. I moduli aperti conservano i dati; se un altro operatore modifica la stessa prenotazione occorre riaprire i dettagli.

**Richieste** apre inizialmente le richieste in attesa, con filtro per consultare tutti gli stati. **Esporta** nell’intestazione apre le opzioni PDF/Excel. Calendario e configurazione slot sono sotto l’agenda. Questo refactor non richiede migrazioni o aggiornamenti delle funzioni.

## Operatività email

Ogni modifica crea il lavoro email nella transazione della richiesta. Il frontend avvia l'invio dopo il salvataggio. Un'interruzione del browser o l'assenza della chiave lascia l'invio recuperabile dall'admin tramite “Elabora email in coda per questa serata”. Il pulsante tenta gli stati pendente/fallito. Gli stati incerti o rimasti in invio dopo un'interruzione richiedono riconciliazione con i log transazionali Brevo prima di autorizzare un nuovo tentativo. L'accettazione API del provider e la consegna nella casella sono esiti distinti.

## Collegamento del calendario Google

1. Dall’account Google EPOCAR creare un calendario secondario **EPOCAR · Shooting**, con fuso **Europa/Roma**. Nelle impostazioni del calendario, sotto **Integra calendario**, copiare l’**ID calendario**. [Crea calendario](https://calendar.google.com/calendar/u/0/r/settings/createcalendar)
2. Nel progetto Google Cloud di EPOCAR abilitare **Google Calendar API** e creare un account di servizio dedicato. Condividere solo il calendario shooting con l’indirizzo email dell’account di servizio scegliendo **Apportare modifiche agli eventi**. Creare una chiave JSON per quell’account. [Abilita Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com) · [Account di servizio](https://console.cloud.google.com/iam-admin/serviceaccounts)
3. Nei Secrets del progetto Supabase esterno impostare `SHOOTING_GOOGLE_CALENDAR_ID` con l’ID copiato e `SHOOTING_GOOGLE_SERVICE_ACCOUNT_JSON` con l’intero contenuto del JSON. Tenere la chiave fuori dal repository e dalla chat. [Secrets del progetto EPOCAR](https://supabase.com/dashboard/project/cgbaunizlqqhctiiogok/functions/secrets)
4. Nel progetto `cgbaunizlqqhctiiogok` applicare via MCP `setup/shooting-calendar.sql` dopo `shooting-slots.sql`. Pubblicare via MCP la funzione **shooting-calendar**, entrypoint `index.ts`, includendo anche `google.ts` da `setup/functions/shooting-calendar/`. La funzione richiede una sessione amministratore e verifica il ruolo nel database.
5. Aprire **Amministrazione → Shooting → Agenda → Calendario e sincronizzazione → Sincronizza con Google**. La prima sincronizzazione verifica i permessi Google e importa gli slot già confermati. Se nel calendario dedicato ci sono eventi creati in precedenza mediante le bozze manuali, controllarli prima della prima sincronizzazione. L’integrazione gestisce solo gli eventi che ha creato.

La coda registra le modifiche nella transazione dell’appuntamento. Dopo conferma, spostamento o annullamento la dashboard avvia l’invio. **Sincronizza con Google** riprende entrambe le serate anche dopo la chiusura del browser o un’interruzione del servizio. Se una lavorazione viene interrotta, il lavoro torna disponibile dopo due minuti. Per uno slot condiviso, l’evento resta finché rimane almeno un veicolo confermato. I dati inviati a Google comprendono titolo, orario, luogo e un identificativo tecnico.

## Collaudo mobile prima dell’apertura

Dal checkout eseguire `rtk proxy npx playwright test --config tests/shooting.config.ts`. Per il Chromium di sistema impostare `CHROMIUM_PATH=/usr/bin/chromium`. Si provano accesso, registrazione con sessione immediata, ritorno al form, targa mancante nel garage, scelta immagini negativa e conferma su una serata diversa. Il test usa un sito locale e risposte Supabase simulate. Per il via libera operativo resta da verificare la ricezione in una casella di prova tramite Brevo.
