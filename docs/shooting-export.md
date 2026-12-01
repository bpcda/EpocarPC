# Esportazione prenotazioni shooting

In Dashboard → Shooting, “Esporta prenotazioni” permette di scaricare PDF o Excel (.xlsx). La scelta predefinita comprende tutte le serate e tutti gli stati; si può selezionare la serata corrente e uno stato specifico. È indipendente dai filtri dell’elenco, come indicato nel pannello.

Ogni riga riporta data assegnata, slot con durata effettiva, nome, cognome, tipo di veicolo, marca, modello, targa, stato e origine (Sito/Manuale). Le richieste senza slot sono indicate come da assegnare; nomi e targhe assenti sono esplicitati. Ordine: data, orario e cognome. Le prenotazioni manuali e annullate non vengono omesse quando sono selezionati tutti gli stati.

Prima di ogni esportazione viene riletta l’agenda completa tramite shooting_agenda; le targhe vengono richieste attraverso shooting_plate con massimo tre chiamate simultanee, mantenendo i controlli admin e il log di accesso esistenti. Nessuna cache con targhe, accesso diretto alla tabella o nuova migrazione. Se una lettura fallisce, non viene generato alcun file parziale.

Il PDF usa A4 orizzontale, logo e font Epocar, intestazioni ripetute e numeri di pagina. Excel usa un unico foglio con tutte le righe, filtri, intestazione bloccata e celle di testo: targhe con zeri iniziali e nomi che iniziano con = restano dati, non formule. I file vengono generati nel browser e non caricati su servizi esterni.

Verifiche con dati sintetici: filtraggio e ordinamento, permessi sulle targhe e interruzione in caso di errore, file Excel con oltre 1.000 righe, PDF su più pagine e download browser a 393/1440 pixel. Gli artefatti locali in work/shooting-export-preview non contengono dati reali e non vanno committati.
