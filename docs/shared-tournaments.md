# Tornei condivisi fra annate — implementazione

## Comportamento

- Da Crea torneo si inseriscono una volta nome, luogo, date e una o più annate della stessa stagione e settore.
- Un solo record comune identifica il torneo. L'elenco delle annate mostra soltanto quelle accessibili al profilo corrente.
- Aprendo un'annata si prepara il suo programma, con gironi e finali. Le gare assegnate all'annata diventano partite ordinarie del suo calendario. Le gare fra terzi e gli accoppiamenti ancora da assegnare rimangono solo nel programma.
- I collegamenti alle partite aprono le schede esistenti per convocazioni e schieramenti. Questi dati non sono copiati tra annate.
- Nome, luogo, date e allegati appartengono al torneo comune. Programmi, punteggi e classifiche appartengono all'annata: categorie diverse non condividono una graduatoria.
- I tornei precedenti rimangono nel flusso precedente. Nessun accorpamento automatico basato soltanto sul nome.

## Permessi e protezioni

Si conservano i ruoli gestionali del calendario per creare, programmare e cambiare dati comuni. Gli allenatori e gli altri tecnici ammessi leggono le proprie annate assegnate e continuano a lavorare nelle schede partita secondo i permessi esistenti. L'iscrizione al torneo non concede accesso ad altre annate.

Le operazioni comuni richiedono accesso a tutte le annate iscritte. Le API controllano società, settore, stagione e assegnazione; nascondere un pulsante non è il controllo di sicurezza.

Creazione e aggiornamento avvengono in transazione. Gli identificativi stabili delle gare evitano doppioni al secondo salvataggio. Un numero di revisione impedisce di sovrascrivere un programma o dati comuni modificati da un'altra pagina. In caso di conflitto si ricarica prima di riprovare.

Le gare con convocazioni, schieramenti, risultato o note di preparazione/resoconto non possono essere rimosse o trasformate in un'altra gara dal programma. Il comando Elimina torneo apre una conferma con nome ed elenco di tutte le annate coinvolte. Dopo conferma esplicita elimina il torneo, tutte le gare collegate (comprese convocazioni, schieramenti, risultati e resoconti), programmi e allegati, in un’unica transazione. Non occorre cancellare prima le singole gare. Le verifiche di ruolo e accesso a tutte le annate restano obbligatorie; una revisione obsoleta richiede di ricaricare e confermare nuovamente. La cancellazione dal singolo programma conserva invece le protezioni dei dati tecnici già previste.

Le annate partecipanti vengono stabilite alla creazione; la modifica dei dati comuni non cambia silenziosamente le iscrizioni.

## Database e pubblicazione

Schema aggiuntivo: shared_tournaments, shared_tournament_teams, shared_tournament_matches e shared_tournament_documents. I programmi e punteggi restano nei tournament_states esistenti, uno per annata, con competizione canonica Torneo: nome. Il riferimento alla gara è in una tabella dedicata; un marcatore nelle note permette la selezione del torneo nell'elenco.

Il file docs/shared-tournaments.sql contiene soltanto la migrazione aggiuntiva e idempotente, corrispondente all'inizializzazione degli endpoint. Nessuna migrazione è stata eseguita sul database reale durante lo sviluppo. Non è necessario eseguire un db:push generale, che includerebbe eventuali altre modifiche locali.

API e frontend devono essere pubblicati insieme, con API disponibile prima dell'utilizzo della nuova interfaccia. Per un ritorno al codice precedente conservare le nuove tabelle e i dati; non eseguire DROP automatici. Le partite create sono normali partite con teamId e rimangono leggibili dal calendario precedente.

## Verifiche riproducibili

Il test scripts/test-shared-tournaments.cjs carica gli handler Express effettivi, la validazione effettiva e il driver Drizzle su PostgreSQL in memoria (PGlite). Non importa le credenziali applicative e non si collega al database reale. Autenticazione e risoluzione dell'ambito sono simulate nel test; l'assegnazione delle squadre viene letta con le query effettive.

Esecuzione con PGlite già disponibile: node scripts/test-shared-tournaments.cjs <percorso-del-pacchetto-@electric-sql/pglite>. Senza argomento cerca il pacchetto nel normale percorso Node.

Copertura: creazione unica per più annate, ruoli e isolamento, date non valide, rollback, gare operative e gare tra terzi, riapertura e salvataggio ripetuto, conflitto di revisione, protezione dei dati tecnici, modifica comune delle gare di entrambe le annate, allegati, eliminazione e conservazione del torneo precedente. L'esclusione concorrente del lock PostgreSQL non è simulata da questo test sequenziale.

Controlli aggiuntivi: compilazione degli schemi condivisi, typecheck frontend/API, build web e API. Il collaudo visivo mobile/desktop e il collaudo live autenticato restano da eseguire: il controllo del browser integrato non è disponibile in questa sessione. Non presentarli come verifiche effettuate.

## Più fasi nello stesso torneo

La creazione consente una o più fasi con nome e intervallo di date (ad esempio 12–13 dicembre e 9–10 gennaio). Il periodo complessivo si ricava automaticamente dalle fasi; non vengono create partite nei giorni intermedi. Le fasi sono dati comuni alle annate partecipanti e si possono modificare dai dati comuni.

Nel programma ogni gara sceglie la fase del torneo. Gironi e turni (Gironi, Finale ecc.) restano un campo distinto. Le API rifiutano gare senza fase per i nuovi tornei a fasi, riferimenti inesistenti e date fuori dalla fase scelta. Una fase usata non si può rimuovere né restringere escludendo gare salvate. Gli identificativi rimangono stabili quando cambia il nome della fase.

Compatibilità: i tornei precedenti senza fasi mantengono il comportamento precedente; un client che non invia le fasi non cancella quelle esistenti. L'aggiunta di fasi a un torneo precedente richiede che le gare già salvate rientrino nei nuovi intervalli. Alla lettura si propone l'abbinamento per data solo quando la fase è univoca. Il salvataggio dei risultati conserva il collegamento alla fase.

La migrazione aggiunge soltanto la colonna JSONB phases con valore predefinito vuoto. Test reali degli handler su database isolato coprono anche dicembre/gennaio, intervalli vuoti tra le fasi, ID e date errati, rimozione protetta, rinomina, salvataggio risultati e compatibilità con client precedenti. Nessun test di scrittura è stato eseguito in produzione.

## Importazione fra dicembre e gennaio

Nell'anteprima del programma per annata, se una data letta non rientra nelle fasi configurate, l'adattatore verifica gli anni adiacenti mantenendo giorno, mese e orario Europe/Rome. Riallinea l'anno solo se esiste una soluzione univoca compatibile con le fasi. La fase viene poi assegnata solo se univoca, come già previsto. L'anteprima segnala quante date sono state riallineate e richiede comunque il salvataggio esplicito. Date valide, ambigue, fuori periodo o non rappresentabili restano invariate e soggette ai controlli già presenti. Parser, clone, termini di ricerca e alias società non sono modificati.

## Schermata tornei comune a DT e Segreteria

La Segreteria apre Programmi tornei nella stessa pagina calendario e negli stessi componenti del DT, con dati comuni, annate, programmi e conferma di eliminazione per tutte le annate. Eliminata la finestra tornei alternativa del Supporto gare. Le altre operazioni di supporto e i permessi sulle schede tecniche partita restano separati. La cancellazione dello stato dei tornei precedenti consente anche DT e DS, coerentemente con la gestione torneo già autorizzata; restano i controlli su società e squadra. Copertura: test HTTP isolati e torneo condiviso con DT, rifiuto coach/preparatore/società estranea; test browser DT/Segreteria mobile e desktop.

## Società non riconosciuta e locandine illustrate

In Carica programma torneo (anche clone e programma per annata), se il programma completo è leggibile ma non ci sono gare della società riconosciute, prima dell'anteprima viene chiesto «Quale squadra è la nostra?». L'elenco deriva dalle squadre effettivamente lette, con numero di gare. Una scelta assegna automaticamente lato e avversario per tutte le gare di quella squadra; Annulla interrompe l'importazione. Non modifica l'anagrafica società né memorizza nuovi alias. Nel programma multiannata la scelta esplicita aggiorna anche le assegnazioni di una precedente importazione, conservando gli ID gara.

Per locandine immagine con intestazione tabellare leggibile, aggiunto recupero OCR della tabella ingrandita e delle due colonne attorno al separatore ripetuto. Si usa solo un risultato più completo, non si inventano squadre o gare mancanti. Il numero campo resta nel programma. Lo stesso percorso serve i PDF costituiti da una singola pagina scansionata priva di testo nativo. PDF con testo nativo, multi-pagina, federali, termini di ricerca e regole alias precedenti mantengono il proprio percorso.

Collaudo riproducibile: scripts/test-tournament-society-choice.cjs (selezione/reimportazione), scripts/test-tournament-image-society.cjs <locandina.jpg> (OCR reale, canvas browser e scelta UI isolata, anche PDF di scansione), regressioni scripts/test-tournament-folder.cjs e scripts/test-shared-tournament-import-ui.cjs. Nessuna scrittura in produzione.

## Nessuna sostituzione con programmi precostituiti

Rimossi i vecchi programmi fissi Esordienti/Empoli-Tau dalla visualizzazione, dall'anteprima e dal parser immagini. In particolare la sola parola WhatsApp nel titolo non può più sostituire un programma salvato con squadre e orari di un altro torneo. La scheda usa esclusivamente il programma salvato, oppure le gare realmente registrate quando il programma manca. Gironi estratti da intestazioni esplicite, senza elenchi fissi di società. Nessuna riscrittura o cancellazione automatica dei record esistenti.

Il collaudo scripts/test-tournament-image-society.cjs supporta --browser-ocr per eseguire il worker Tesseract/WebAssembly direttamente in browser con risorse locali: verifica anche la scheda torneo completa chiamata WhatsApp Image e l'assenza di Empoli/Gavinana/Policras/Romaiano/Pecciolese estranee alla locandina. Il PDF Invito Audax trovato in Downloads è un invito e non il programma gare: non è stato usato come sorgente delle partite.

Anche il tasto Carica immagine torneo usa il programma completo e la stessa scelta unica società; il suo precedente percorso senza unifiedTournamentProgram non attivava il recupero tabellare.

## Recupero dei programmi torneo PDF con pagine immagine — 18 dicembre 2026

Il programma può essere una locandina JPEG oppure un PDF contenente una o più immagini, anche precedute da una copertina. Per le pagine prive di testo estraibile viene aggiunto un recupero alla risoluzione dell'immagine originale, usando il lettore visivo già adoperato per JPG e PNG. Le pagine senza evidenza di gare non aggiungono eventi. I programmi multipagina raccolgono le gare delle pagine effettivamente lette; nei documenti misti vengono aggiunte soltanto le gare mancanti rispetto alla lettura esistente, con richiesta di verifica.

La ricostruzione delle indicazioni di campo si applica al nuovo recupero PDF: usa l'ordine ricorrente dei campi negli incontri simultanei solo quando almeno tre turni indipendenti confermano la stessa sequenza e i dati leggibili del turno interessato sono coerenti. In caso di ambiguità conserva l'indicazione esistente o lascia il dato da verificare. Nessun nome, torneo o campo è preimpostato.

Collaudo con i file reali Audax Winter Cup: JPG originale, PDF con la sola pagina programma e PDF completo con copertina. Il confronto verifica tutte le 28 gare, 8 società, coppie di squadre, campi e orari identici; le 7 gare del Borgo San Lorenzo sono incluse nel risultato completo. Il controllo OCR viene eseguito localmente in Chromium con Tesseract/WebAssembly. Il test esistente scripts/test-tournament-image-society.cjs confronta ora anche tutti gli abbinamenti e i campi del PDF con il JPG, oltre alle verifiche della scelta società. Nessun file privato è incluso nel repository.

## Elenco gare compatto e verifiche di pubblicazione — 18 dicembre 2026

Il parser PDF con recupero della risoluzione originale è stato pubblicato su Render e verificato nel codice effettivamente distribuito. Nel commit 57a1300 sono state eliminate due condizioni irraggiungibili nell'elenco tornei, risolvendo gli errori TypeScript senza cambiare l'apertura delle schede o la loro evidenziazione. Compilazione e typecheck riusciti.

Nell'anteprima e nelle finestre di creazione e modifica dei programmi torneo, comprese le finali e i programmi per annata, ogni gara occupa una riga di riepilogo con orario, squadra 1 e squadra 2. Aprendo la riga si ritrovano data, campo, girone, fasi, assegnazione e tutti i controlli previsti dall'editor interessato. I nomi lunghi possono andare a capo su schermi piccoli. Aprire o chiudere una riga non registra alcuna modifica; resta necessaria la conferma di salvataggio. Gli errori di validazione possono aprire automaticamente la riga interessata.

Collaudo locale con il foglio di stile della build di produzione: 12 e 25 gare importate da due programmi PDF testuali, righe inizialmente chiuse, apertura e richiusura dei dettagli, dimensioni compatte su desktop e mobile, nessuna scrittura in apertura, salvataggi separati per annata, reimportazione e protezione delle date. Nessun overflow del dialogo verificato nel caso mobile.

### Data e campo nel riepilogo delle gare

Per distinguere subito gli incontri distribuiti su più giorni, la riga compatta mostra anche la data completa e il campo disponibile (o il girone nei programmi precedenti che conservano quel dato nello stesso campo). Nelle finali o nelle gare senza campo assegnato viene mostrato un trattino. Su schermi stretti data, ora e campo si dispongono sopra le due squadre; sui formati più ampi restano sulla stessa riga. L'apertura della riga conserva tutti i dettagli e il salvataggio in uso.

### Convocazioni e schieramenti per giornata

Ogni data del torneo ha una convocazione unica, con elenco convocati, luogo e orario di ritrovo. Le gare della giornata sono elencate insieme e ciascuna conserva il proprio avversario, orario, campo e minutaggio. I tornei articolati su più giornate hanno convocazioni indipendenti. Ogni gara può essere impostata come un tempo unico oppure suddivisa in frazioni, con una colonna T (titolare) e R (riserva) per ciascuna frazione. La scelta manuale non ricalcola gli altri schieramenti; la proposta automatica è un comando esplicito. Il riepilogo somma i minuti previsti e, dopo i resoconti, quelli effettivi. Le partite restano registrate singolarmente per presenze e storico. Le convocazioni già elaborate sono protette, e l'area genitori raggruppa le gare di ciascuna giornata.

### Modifiche prima della disputa

Un piano o una formazione salvati in precedenza non bloccano la convocazione della giornata. Il mister può chiudere ogni schieramento tramite la relativa opzione al salvataggio. L’orario programmato non chiude automaticamente uno schieramento. I precedenti schieramenti vengono recuperati come frazioni e il piano originale viene conservato al primo salvataggio nel nuovo formato. Se lo schieramento è stato chiuso oppure la gara ha un risultato o un resoconto, restano intatti i suoi convocati e il piano registrato. Lo schieramento resta apribile in sola lettura con titolari, riserve, frazioni, minuti previsti ed effettivi. È possibile aggiornare le gare rimanenti e i minutaggi della giornata continuano a includere le gare già disputate.

### Permessi sui programmi e allegati

Il Direttore Tecnico e il Direttore Sportivo possono compilare e importare i programmi dei tornei, modificare informazioni comuni e caricare o rinominare documenti, sia per i tornei condivisi sia per le schede torneo precedenti. L'accesso è limitato alla propria società e vale per tutti i suoi settori. Anche il salvataggio dei dati del programma precedente è consentito a entrambe le direzioni.

### Gestione compatta, importazioni e allegati

Il salvataggio dei programmi manuali conserva le gare presenti; il completamento del girone avviene solo attraverso Genera mancanti. L'importazione delle gare di torneo usa l'operazione atomica e riutilizza le partite identificate, evitando duplicazioni da tentativi ripetuti. All'avvio del servizio viene effettuata una riparazione per tutte le società: vengono archiviate e rimosse solo gare duplicate riconosciute dal generatore precedente, senza risultati, referti, richieste o altri collegamenti protetti. Per duplicati accertati vengono conservati nell’archivio anche i dati delle convocazioni e delle pubblicazioni. L'originale e i dati della gara rimossa restano nella tabella tournament_fixture_repair_archive. Le corrispondenze ambigue sono lasciate in archivio operativo per verifica.

Il torneo condiviso offre sezioni distinte per programma, campi, convocazioni, risultati e informazioni comuni, con scelta dell'annata, filtro della giornata e delle gare della società. L'elenco generale non ripete le gare dei tornei condivisi. Gli allegati sono elencati con i loro metadati e scaricati tramite una richiesta autenticata al momento dell'apertura. Le schede partita chiuse non avviano le richieste individuali della rosa, delle convocazioni e della regola convocabilità.

### Convocazioni provvisorie contemporanee

Il salvataggio di una bozza è consentito anche quando il giocatore figura in un'altra convocazione, per permettere al mister di valutare la scelta. L'altra annata, avversario, data e stato della convocazione vengono mostrati come avviso. La pubblicazione controlla le convocazioni già pubblicate delle altre annate nello stesso giorno e usa un blocco transazionale per evitare doppie pubblicazioni concorrenti. Restano valide le indisponibilità e le richieste giocatore approvate da DT o DS.

Nelle schede torneo precedenti, il programma completo conserva anche le gare delle altre società. Le sole gare della società alimentano la convocazione per giornata. Il caso preesistente Winter Cup Rufina è riparato usando la corrispondenza confermata della società nel programma originale. Gli avvisi di convocazione contemporanea raggruppano le gare dello stesso torneo in un solo riepilogo.

### Protezione degli schieramenti salvati

La scheda della giornata conserva la bozza quando si passa tra convocazioni, schieramenti e resoconto, anche riaprendo la giornata nella stessa sessione del browser. La pubblicazione segnala le gare ancora senza titolari. Se un salvataggio svuota una formazione già registrata, l’API richiede una conferma esplicita e conserva le versioni precedenti e quella appena salvata in tournament_lineup_revisions, insieme all’autore e alla data. La riparazione automatica delle gare duplicate mantiene operative quelle con una formazione effettivamente compilata, anche in caso di orari o avversari errati, finché la corrispondenza non è verificata.

### Disposizione mista dei campi

Nel programma di ciascuna annata le società invitate vengono recuperate dalle gare già registrate e dalle nuove importazioni, oltre alle aggiunte manuali. Sostituisci squadra aggiorna tutte le occorrenze della partecipante nel programma mantenendo identificativi, date, orari, campi, fasi e lato della società. Le protezioni dei dati gara e dei risultati già registrati restano attive; la modifica viene confermata con il normale salvataggio del programma.

Rimuovi squadre e ricalcola gare permette di selezionare più società esterne e mostra in anteprima gare conservate, eliminate e nuovi accoppiamenti. Gli incontri rimanenti mantengono gli identificativi e la programmazione originale. Nei gironi interessati vengono aggiunti solo gli accoppiamenti mancanti, utilizzando le fasce e i campi liberati quando compatibili. Se non ci sono spazi liberi, le nuove gare devono essere completate in bozza prima del salvataggio. Le fasi e i gironi sono indipendenti; le finali non vengono generate automaticamente. Il sistema protegge i risultati già registrati e le gare con dati sportivi. L'anteprima non modifica il database fino al salvataggio esplicito del programma.

Gli avvisi di salvataggio possono contenere azioni strutturate, con descrizione e collegamento interno. Nel programma torneo il blocco mostra ogni gara interessata, la data e i dati già presenti. L'accesso alla scheda è disponibile secondo i permessi esistenti; il rientro dal calendario recupera la bozza conservata nella sessione del browser. I risultati registrati hanno un collegamento alla relativa sezione. Gli avvisi locali di data, fase e sovrapposizione campi permettono di raggiungere il controllo da correggere; una disposizione sovrapposta rimanda alla card interessata. Il componente condiviso e il gestore delle mutazioni possono mostrare gli stessi collegamenti anche in altre aree quando l'API fornisce azioni strutturate.

La lavagna comune del torneo consente di alternare campi a 3, 4, 5, 7, 9 e 11 giocatori o spazi liberi, con dimensioni, posizione e rotazione indipendenti. La disposizione è condivisa dalle annate del torneo e viene riportata nel PDF. Le misure iniziali sono orientative e modificabili. L'API consente di cambiare la disposizione a DG, DS e DT, mantenendo la gestione del programma secondo i permessi esistenti. I dati precedenti con campi uniformi continuano a essere supportati.

Selezionando qualsiasi campo sulla lavagna si possono modificare direttamente formato, lunghezza e larghezza, anche partendo da una disposizione automatica uniforme. Alla prima variazione individuale, i campi vengono conservati in disposizione mista con gli stessi numeri, coordinate e orientamenti. Le misure degli altri campi restano invariate.

La lavagna mostra esclusivamente il numero di ciascun campo al suo interno, così i campi piccoli restano leggibili anche su mobile. Formati e dimensioni sono indicati nel riepilogo sottostante.

Dal calendario del cruscotto si apre anche **Disposizione campi**, con data, impianto e fasce orarie per gare in casa e allenamenti. I tre direttori possono salvare, modificare e annullare una disposizione, assegnare uno o più spazi a una singola attività e consultare le disposizioni delle altre fasce. Le sovrapposizioni geometriche, gli spazi assegnati due volte nella stessa fascia e le disposizioni sovrapposte sullo stesso impianto vengono rifiutati. I membri autorizzati consultano le assegnazioni pertinenti alle proprie annate. Gli allenamenti annullati o spostati sono letti dal calendario effettivo.

Le assegnazioni sono consultabili nelle schede delle sedute, delle gare e delle convocazioni, e nei calendari di staff, dirigenti e genitori. Impianto, numero di campo, fascia oraria e spogliatoio sono letti dalla disposizione salvata; la lavagna evidenzia soltanto gli spazi assegnati all'attività. DG, DS e DT possono indicare lo spogliatoio nella disposizione. Se non è specificato, per un allenamento viene mostrato lo spogliatoio del programma ordinario. La consultazione delle famiglie è limitata alla squadra del figlio, inclusi gli allenamenti congiunti e le gare per le quali è convocato. L'accesso alla gestione generale dei campi rimane separato dalla consultazione della singola attività.
