# Accessi e profilo personale

La pagina pubblica della società offre un accesso diretto per genitori e uno per membri. Gli accessi per settore restano disponibili per lo staff. L’accesso membri usa la società indicata nel link e i permessi già assegnati. Il percorso con i codici per i genitori esistenti rimane disponibile da `/parent/login`.

## Inviti e recupero

- Il link di attivazione dura 48 ore e può essere usato una volta. La password viene scelta dal destinatario. Gli inviti a un nuovo club per un membro con un account FTB già attivo conservano le sue credenziali.
- I nuovi delegati con recapito valido ricevono l’invito al salvataggio. Un operatore autorizzato può inviare o reinviare dalla scheda giocatore. Dopo l’attivazione il delegato usa il nuovo accesso. In caso di reset, la segreteria può ripristinare il percorso con codice e inviare un nuovo invito.
- Per email si riusa la configurazione SMTP esistente. Impostare `PUBLIC_APP_URL` sull’indirizzo pubblico del frontend statico. Se il recapito o il servizio di invio non funziona, l’app mostra che occorre riprovare.
- Per SMS configurare `ACTIVATION_SMS_WEBHOOK_URL` (HTTPS) e `ACTIVATION_SMS_WEBHOOK_TOKEN`. Il gateway riceve un POST autenticato Bearer con JSON `{ "to": "+39…", "message": "…" }`. Un esito HTTP 2xx conferma la presa in carico del gateway. Serve un numero con prefisso internazionale.
- Per un recapito condiviso fra più deleghe nella stessa società, gli accessi rimangono distinti e richiedono password diverse. Le informazioni mostrate continuano a seguire il legame già autorizzato.

## Profilo

Dal proprio avatar si raggiungono i dati personali, il cambio password, le sessioni registrate sul server e le preferenze di tema e caratteri sul dispositivo. Per i genitori c’è un collegamento ai pagamenti dei figli abilitati. I movimenti amministrativi della società restano nell’area autorizzata. In Pagamenti, la previsione mostra separatamente l’anno solare corrente e il successivo. Gli incassi seguono la data di versamento, mentre i saldi aperti seguono la scadenza e si distinguono tra non scaduti e scaduti. Le password degli accessi a codice esistenti si gestiscono dal collegamento alla chiave personale.

## Anteprima del menu per ruolo

Amministratore e Presidente possono aprire **Visualizza come** dall’avatar,
scegliere un ruolo e una squadra e consultare un’anteprima delle voci di
navigazione in sola lettura. Il ruolo e la sessione restano quelli originali.
Per verificare il contenuto di una schermata o provare un salvataggio con un
altro profilo si usa un account di test creato da **Membri**.

## Foto e documenti

La scheda giocatore e Documenti di Segreteria supportano la fotocamera e
la selezione dal dispositivo. I documenti salvati sono scaricabili anche
in consultazione. La famiglia invia file dal profilo del figlio attivo.
L’invio è visibile alla società e non modifica la scadenza del certificato.
Gli allegati del resoconto salvati con il nuovo flusso sono scaricabili.
Le vecchie righe con il solo nome richiedono di allegare il file di nuovo.

## Ingressi Genitori e Dirigenti, compatibilità delle credenziali

Il workspace membri presenta quattro card uniformi: Scuola Calcio, Settore Giovanile, Prima Squadra e Amministrazione. Area Dirigenti resta disponibile dentro ciascun settore. Genitori accede dalla modalità dedicata nella home /login-club, con il collegamento al primo accesso; le vecchie URL restano utilizzabili. Area Dirigenti usa il login specifico già esistente, con società e settore selezionati. Tutte le card hanno icona, descrizione e freccia, larghezza e altezza uguali nella stessa griglia; i testi possono andare a capo senza altezze fisse o tagli. Restano gli ingressi di settore e le vecchie URL utilizzabili.

L'accesso diretto genitori con recapito e password riconosce anche la chiave personale già impostata con il percorso storico. Prima la verifica interrogava soltanto le password da attivazione, escludendo quei genitori. Il codice iniziale personale del referente può essere usato con il suo recapito soltanto se non sostituito da credenziali attive, oppure durante un reset previsto dal flusso esistente; in quel caso viene richiesta l'impostazione della chiave personale. I codici generali della società non sono password personali. Conservati chiave da sei caratteri, normalizzazione dei recapiti, limite tentativi, delegato attivo, ambito società e richiesta di specificare la società in caso di credenziali ambigue. Password e chiavi sostituite non vengono riabilitate. Il profilo distingue la modalità attualmente utilizzabile senza esporre hash.

PasswordInput aggiunge mostra/nascondi nei campi che ne erano privi: accesso/attivazione genitori, chiavi personali, profilo account, creazione/modifica membri e creazione amministratori di società. I controlli già esistenti sugli altri login e sulla registrazione restano disponibili. Comandi type=button, etichette accessibili e aria-controls; i due campi nuova password/conferma mantengono stato indipendente e valore invariato.

Collaudo: API con database isolato e regressioni generali superate; cinque prove Chromium su card desktop/mobile, link, password attuale e nuova/conferma e regole. Typecheck e build superati. Nessuna verifica del deploy.

## Home: accesso Membri e Genitori

La home mantiene aspetto scuro e percorso Membri esistente (nome club e codice). Genitori consente accesso diretto con società obbligatoria, e-mail già registrata e password/chiave personale; se il nome identifica più società occorre sceglierne una. La verifica della sessione e l'ambito società riusano le API esistenti.

Il collegamento «Primo accesso? Usa i dati ricevuti dal club» apre il modulo storico: Codice Club, Codice Genitori e Codice Delegato personale. Dopo l'ingresso iniziale viene richiesta la chiave personale. Il modulo non raccoglie una nuova e-mail: per l'accesso successivo si usa quella già registrata per il delegato. Inviti, reset e credenziali precedentemente sostituite mantengono le regole esistenti.

## Società indipendenti

Il comando «Società e incarichi» e il selettore di società/ruolo non sono più presenti nell'app. Per lavorare in un'altra società si esce e si effettua il normale accesso separato alla società di riferimento. Le API storiche di gruppo, accessi fra società, riepilogo aggregato e cambio società restituiscono 410 SEPARATE_CLUB_LOGIN_REQUIRED; non emettono token e non modificano la società della sessione. Le funzioni autonome relative a membri, ruoli, esoneri, compensi e stato giocatori restano limitate alla società corrente. I record storici non sono cancellati.

## Ordine delle annate

Le liste e i selettori delle annate usano la categoria prima dell'anno: Piccoli Amici, Primi Calci 1°/2° anno, Pulcini 1°/2° anno, Esordienti 1°/2° anno. La regola condivisa considera nome, categoria e, per l'anno, il campo annata, mantenendo i nomi personalizzati. Non cambia assegnazioni, identificativi, filtri o dati dei giocatori.

Nella scheda giocatore la foto è visibile in formato più grande. In modifica, Scatta una foto apre la fotocamera sui dispositivi compatibili. Salva foto conferma il ritaglio e registra subito solo l’immagine sulla scheda.

Per foto giocatore e allegati, Scatta foto usa l’anteprima della fotocamera dentro FTB e restituisce il JPEG alla scheda aperta. Per la foto giocatore si conferma con Salva foto, per i documenti si usa il pulsante di invio o salvataggio del modulo. Rimane disponibile il caricamento da dispositivo.



Il ritratto occupa una riga intera anche su desktop. Toccando il ritratto si apre la foto a schermo intero. Il ritaglio conserva lo sfondo originale e usa fino a 1200 px, secondo la risoluzione disponibile. Le foto già salvate sono mantenute.

Dopo Scatta, la fotocamera mostra l’anteprima. Usa scatto chiude la fotocamera e consegna il file al modulo aperto. Rimuovi nella scheda giocatore salva subito la rimozione dopo conferma. Nell’elenco Giocatori le foto sono visualizzate a 72 px.

Nel ritaglio della foto giocatore, Rimuovi sfondo usa MediaPipe eseguito nel browser. L’anteprima mostra il risultato su bianco e consente di ripristinare lo sfondo originale prima di salvare. I file del modello sono serviti da FTB e la foto non viene inviata a un servizio di elaborazione esterno.

Per le foto giocatore, il pulsante Continua al ritaglio apre Ritaglio e sfondo. Zoom e Rimuovi sfondo sono sopra l’anteprima.

Dopo Rimuovi sfondo, Rifinisci scontorno applica un secondo passaggio con una maschera diversa. Fondale pubblicitario è un’opzione separata che usa nome, stemma e colore del club. Il fondale compare in anteprima prima del salvataggio.

Rifinisci scontorno usa il secondo passaggio sui bordi incerti e conserva le zone già definite. Annulla rifinitura recupera il primo scontorno, anche con il fondale attivo.

Il ritratto salvato è condiviso tra la scheda Giocatori, Stato figlio per i genitori e Squadra per i dirigenti. È ingrandibile toccandolo. Genitori e dirigenti vedono le foto entro il perimetro del figlio attivo o della rosa autorizzata.

Il fondale pubblicitario usa una fascia scura con il nome del club in bianco anche con colori societari molto chiari. Il nuovo stile si applica al prossimo salvataggio del fondale.

Nel fondale il bianco collegato al bordo esterno del file dello stemma viene reso trasparente per eliminare il riquadro attorno al logo.

## Presidente e accesso dei membri durante la prova

Il SuperAdmin crea il primo Presidente dalla scheda della società. La card Presidente usa esclusivamente il ruolo `presidente`; Amministrazione e contabilità usa `admin`. L'elenco Membri della società non permette di riassegnare o rimuovere l'incarico del Presidente. Il SuperAdmin vede il Presidente attuale e, se manca, può ripristinare quello originale scegliendo il relativo account esistente di amministrazione, con password e identità conservate.

Durante la prova la creazione dei membri richiede una password iniziale e l'accesso è immediato. Gli inviti staff e il reinvio sono sospesi. Un membro precedentemente invitato che dispone già di una password valida può accedere direttamente; se necessario chi ha i permessi di gestione può assegnarne una dalla modifica membro. L'eventuale link dello staff precedente viene chiuso al reset. I flussi di accesso delle famiglie rimangono operativi.

Ogni ruolo assegnabile ha una card di accesso corrispondente. I preparatori e il loro responsabile condividono la card Preparatori. Gli incarichi operativi, inclusi magazziniere, medico, autista e collaboratore, entrano nella propria area societaria con le autorizzazioni già previste. Le verifiche di accesso condividono la stessa associazione ruolo-area sul server e nell'interfaccia.

Il recupero da SuperAdmin riconosce le email storiche anche quando contengono maiuscole, preserva l'identità esistente e rifiuta i recapiti ambigui.
