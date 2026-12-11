# Tempi partita: salvataggio, terzo diviso e alternanza

La modifica conserva i contenuti del quarto tempo, i minuti personalizzati e l'ordine dei periodi quando si riapre una scheda. I valori predefiniti vengono usati per i dati mancanti. Titolari, riserve, posizioni, disegni, alternative e riferimenti alla lavagna rimangono nel piano.

## Scuola Calcio

Con quarto tempo attivo si pianificano quattro tempi completi. Senza quarto, il terzo ha una prima e una seconda parte, con liste e anteprime proprie. Le due parti sommano i minuti totali del terzo; la durata della prima parte è modificabile e la seconda si ricava per differenza. Le identità operative restano t1/t2/t3/t4: la seconda parte è annidata nel terzo, senza inventare un quinto tempo.

Durata e alternanza permette di cambiare i minuti dei tempi e mostra i minuti previsti per ciascun convocato. Sono una previsione: i dati effettivi rimangono nel resoconto.

La compilazione automatica considera tutta la sequenza attiva. Dà precedenza a chi riposa nel segmento precedente e, a parità, a chi ha meno minuti previsti; considera i portieri per i formati che li prevedono. Gestisce anche rose dispari e formati diversi tra i tempi. Non promette un minutaggio identico quando durate, numero di convocati, ruoli o scelte manuali non lo consentono.

## Confronto compatto e scelte individuali — novembre 2026

In Gara e ritrovo, Salva ritrovo aggiorna data, orario e luogo della convocazione. Un anno con più o meno di quattro cifre viene segnalato prima del salvataggio. La scheda mette il ritrovo prima dei convocati; il confronto resta aperto, con minuti previsti, tempi equivalenti e differenza fra minimo e massimo nel riepilogo autorizzato. Desktop: anteprime accanto alla tabella. Mobile: nome, segmenti e minuti sulla stessa riga senza scorrimento laterale; tempi equivalenti e totale effettivo sotto al nome. I minuti effettivi per segmento restano nelle celle quando esiste un resoconto. Famiglia: esclusivamente le righe del proprio figlio, come prima; dirigente: rosa già autorizzata. Nessun ampliamento dei permessi.

Nella Scuola Calcio, un tocco nel confronto fissa solo quella cella tramite `rotationLocks` (T/P), mantenuta nel piano JSON esistente. Le altre assegnazioni automatiche si riequilibrano subito. Dopo la compilazione iniziale si applicano scambi deterministici limitati, che riducono prima lo scarto di minuti, poi lo sbilanciamento complessivo e infine le ripetizioni consecutive, senza cambiare capacità, portieri o vincoli. Non è una ricerca esaustiva di tutte le combinazioni. Esempio verificato: otto bambini, cinque in campo, tre tempi da dodici minuti con terzo diviso: scarto di sei minuti. Scelte incompatibili con posti/portieri rifiutate con messaggio, senza modificare il piano.

Le formazioni manuali già salvate e quelle applicate dalle alternative restano protette. `Libera scelte fissate` libera i vincoli individuali; `Calcola tempi successivi` mantiene la prima formazione e richiede conferma per sostituire quelle successive. Alternative, editor completo e lavagna rimangono sotto al confronto. Applicare una formazione dalla lavagna o dalle alternative elimina i vincoli individuali del solo tempo interessato. Settore Giovanile/Prima Squadra mantengono l'assegnazione manuale preesistente. Nessun ricalcolo riscrive il resoconto effettivo.

## Ordine e colori delle schede

Nelle liste comuni: prossima gara disputabile in testa, poi le altre future in ordine cronologico; nella pagina annata, storico e rinvii richiudibili (aperti se si cerca una partita con filtri o collegamento diretto). Risultati, annullamenti e date originarie dei rinvii non vengono trattati come prossima gara. Le gare di recupero usano la data effettiva.

Grigio: nessuna preparazione; arancione: preparazione parziale; verde: ritrovo valido e tutti i segmenti con i titolari richiesti. La data passata o il risultato non rendono completa una preparazione. Il calcolo condiviso viene usato anche per l'etichetta pubblica delle famiglie e dei dirigenti: si trasmette soltanto l'enumerazione, non il piano tecnico. Nessuna migrazione o modifica automatica dei dati del club.

Le selezioni modificate manualmente, comprese quelle salvate dalla lavagna, sono protette. Ricalcola alternanza richiede conferma e rigenera dal secondo segmento in avanti mantenendo la prima formazione. È il comando da usare per rigenerare piani precedenti già compilati: le scelte salvate senza il nuovo marcatore vengono conservate prudentemente come manuali.

Disabilitare il quarto conserva la sua preparazione come dato non attivo, ripristinabile riabilitandolo; la seconda parte del terzo rimane conservata quando si passa a quattro tempi. Nessun minuto del segmento non attivo entra nei totali.

## Resoconto e compatibilità

La creazione di un nuovo resoconto precompila i cambi tra le due parti del terzo al minuto corrispondente, mantenendo tre periodi effettivi. I minuti calcolati dall'analisi del resoconto coincidono con quelli previsti dal piano nel caso automatico verificato. Schieramenti parziali incoerenti vanno completati prima della generazione: non si inventano ingressi senza uscita.

I resoconti esistenti non vengono rigenerati. Abilitando il quarto si può aggiungere un periodo vuoto al resoconto senza alterare gol o cambi precedenti; disabilitarlo viene bloccato se contiene già dati effettivi. Il mister deve correggerli esplicitamente prima della rimozione.

Il server conserva le nuove informazioni annidate se un client precedente le omette. Nessuna migrazione del database: il piano usa il campo JSON esistente. I normali piani a due tempi del settore giovanile/prima squadra mantengono il percorso precedente. La seconda parte ha anteprima e lavagna proprie; non usa né sovrascrive il riferimento del primo segmento.

## Verifiche

node scripts/test-match-period-rotation.cjs esegue il codice effettivo dei calcoli, la ricostruzione del piano estratta via AST, la protezione server estratta via AST e l'analisi effettiva del resoconto. Non importa credenziali o sessioni e non scrive dati reali.

Provati: riapertura con quarto/minuti/posizioni/alternative salvati; ordine personalizzato; terzo in 6+6 e 4+8; quattro tempi completi; totali dei minuti; stabilità di ricalcoli ripetuti; rose dispari; portieri; scelte manuali e panchina esplicitamente vuota; rimozione di un convocato da tutti i segmenti; conservazione delle preparazioni non attive; cambi a metà del terzo coerenti con il resoconto; quarto con dati effettivi non eliminabile; client precedenti; due tempi esistenti.

Typecheck frontend/API e build web/API verificati separatamente. La prova interattiva in pagina e su telefono resta da eseguire: il controllo browser integrato non è disponibile. Nessuna partita reale è stata modificata per il collaudo e nessun test con interfaccia è presentato come eseguito.

## Ripartire a mano e assegnare il portiere

“Azzera schieramenti” svuota titolari, riserve assegnate e scelte fissate in tutti i segmenti, comprese le formazioni temporaneamente inattive. Convocazione, durate, alternative e resoconto restano disponibili. Le lavagne scollegate restano nella libreria. Dopo il reset, il confronto modifica solo il segmento scelto; “Ricalcola alternanza” permette di ripristinare la proposta automatica per i segmenti successivi.

Il portiere è una scelta della formazione: si può assegnare in scheda o dalla lavagna a un singolo segmento (anche 3B) o a tutta la partita, e poi fare eccezioni per singolo segmento. Qualsiasi convocato può stare in porta; il portiere di ruolo può giocare fuori. La scelta non aggiorna la posizione anagrafica. Restano in vigore i permessi e l'ambito società/squadra già applicati al salvataggio del piano.

## Durata e frazioni nel confronto

La durata si imposta sopra la tabella dei titolari. Il selettore propone frazioni uguali e ripartisce gli eventuali secondi residui. Con due frazioni resta disponibile la durata personalizzata della prima. Tabella, schieramenti, lavagna e minuti previsti usano la stessa sequenza. Per piani con molte frazioni, il confronto mostra gruppi di colonne e mantiene visibili i totali dell'intera partita.

Ridurre il numero di frazioni conserva le formazioni escluse per un eventuale ripristino. La precompilazione di un nuovo resoconto usa i minuti cumulativi dei cambi e rispetta il limite del resoconto esistente. I resoconti già salvati restano distinti dalla pianificazione.

## Obiettivo equo e verifica post-partita

L’obiettivo indicativo divide i minuti-giocatore disponibili per i convocati e
rispetta il limite della durata totale della partita. I minuti pianificati
sommano le frazioni assegnate allo schieramento di ciascun convocato. Il
riepilogo evidenzia i minuti-giocatore scoperti nel piano e nel resoconto.

Quando lo staff apre il resoconto dopo la gara, gli schieramenti salvati
precompilano una bozza, che lo staff può correggere con i cambi reali. Il
dirigente assegnato alla squadra verifica titolari, cambi e minutaggi in
**Dirigenti → Convocazioni → Convocazione, ritrovo e minutaggi** e conferma il
resoconto dopo la conclusione della gara. Modificare il resoconto richiede
una nuova conferma. I resoconti storici sono inizialmente provvisori.

## Schieramenti e cambi nel resoconto

La griglia del resoconto riprende titolari e panchina dal piano salvato, con
una colonna per ogni frazione, comprese quelle dell’eventuale quarto tempo.
La cronologia riporta il minuto locale del tempo, le rotazioni precompilate
e le sostituzioni effettive. Lo staff può modificare, annullare o ripristinare
una rotazione nel resoconto e vedere il minutaggio ricalcolato. Le rotazioni
automatiche successive tengono conto degli ingressi già registrati nello
stesso tempo. Il dirigente conferma il resoconto completo dopo il salvataggio.

### Verificare la formazione per tempo o frazione

In **Resoconto** si seleziona un tempo o una frazione, incluso il quarto se
presente. I convocati compaiono nello stesso ordine nelle due liste. A
sinistra si legge la formazione salvata dal mister, a destra si spuntano i
titolari effettivi. Un cambio che mantiene il numero di titolari si applica
quando le due spunte sono complete. Per una variazione del numero di
titolari si usa **Applica formazione**. Le rotazioni precompilate si
ricalcolano e sotto si registrano le sole sostituzioni durante il gioco.
La durata riportata è quella dell’intero tempo. Se esclude una frazione,
il resoconto la segnala e propone la durata del piano.

Salvare convocati o schieramenti conserva il resoconto già registrato. Gli atleti già presenti nel resoconto restano nel dettaglio storico anche se vengono rimossi dalle convocazioni. Se cambia il
numero di tempi, il piano adegua solo la struttura del resoconto. La durata
e i cambi effettivi si correggono in **Resoconto**.
La conferma è accessibile dall’area Dirigenti al dirigente assegnato alla
squadra e si applica alla versione del resoconto che ha verificato.

In **Dirigente → Convocazioni → Resoconto**, a gara conclusa il dirigente
può avallare il resoconto del mister o partire da una copia per registrare
le proprie correzioni. La vista affiancata mostra titolari e riserve per
ogni tempo o frazione, incluse 3B e le frazioni del quarto tempo. Il
dirigente può correggere formazione, durata e sostituzioni e aggiungere
una nota. I marcatori restano quelli registrati dal mister.

Il riepilogo finale conserva le due versioni e mostra minutaggi, scarti,
formazioni diverse e sostituzioni diverse. Dopo l’avallo, i riepiloghi
delle presenze e delle famiglie usano il minutaggio verificato. Una
successiva modifica al resoconto del mister richiede un nuovo avallo.
Il registro presenze segnala le gare con minutaggio disponibile quando
la copertura è parziale.

La lavagna dell’area Dirigenti usa per ogni frazione le coordinate salvate,
il modulo, l’ordine della formazione e il portiere scelto dal mister. Dove
mancano le coordinate, usa lo stesso modulo della vista dello staff.

La Segreteria consulta il resoconto e gestisce la logistica e le note
pre-partita. Il salvataggio del risultato e delle note post-partita segue
i permessi di compilazione del resoconto.

## Regole convocazioni per annata

- DT, DG e DS salvano la regola dall’omonima card del Cruscotto, nei settori autorizzati. L’anteprima usa la prossima gara. Allenatori, preparatori e dirigenti consultano le regole per le squadre assegnate.
- Si impostano da 1 a 5 allenamenti settimanali e il numero minimo di presenze. Si utilizzano le ultime sedute regolari valide della settimana della gara, a partire da lunedì, già iniziate prima del calcio d’inizio. Gli appelli incompleti richiedono verifica.
- In Presenze → Condotta il mister salva una valutazione durante o dopo la seduta. Le note vengono comunicate alla famiglia. Per Insufficiente serve una motivazione. L’appello mostra la condotta in lettura. Per la gara vale l’ultima valutazione disponibile, anche da una settimana precedente.
- In Convocati sono visibili stato, presenze, condotta e motivi. Le regole si applicano alle nuove convocazioni prima della gara. Rivedi e pubblica mostra i selezionati prima di notificare le famiglie. La pubblicazione ripetuta evita avvisi identici.
- In Giocatori con segnalazioni, Tutte mostra tutti i motivi. I filtri specifici mostrano il motivo selezionato e il numero delle altre segnalazioni.

## Soluzioni complete alternative per la Scuola Calcio

Nella preparazione sono disponibili Principale · 3 tempi e Principale · 4 tempi. Due flag aprono, solo quando servono, Alternativa · 3 tempi e Alternativa · 4 tempi. Ogni soluzione conserva durate, frazioni, titolari/panchina, portieri, vincoli, posizioni, disegni e alternative dei singoli tempi. La prima apertura mantiene il programma già salvato come principale del formato corrispondente; le nuove versioni sono copie indipendenti. Le copie conservano le coordinate e i disegni ma non condividono gli identificatori delle lavagne salvate, evitando di riscrivere una lavagna usata da un'altra soluzione.

“In preparazione” identifica la soluzione nell'editor. “Per la partita” identifica quella operativa. Aprire e modificare un'alternativa non la attiva; “Usa questa soluzione per la partita” la sceglie e “Salva piano partita” conserva tutte le soluzioni e conferma la scelta. Soltanto la soluzione scelta viene materializzata nei campi operativi del piano: riepiloghi, minutaggi, famiglie, avallo dirigente e resoconto continuano a usare gli stessi lettori esistenti, senza sommare le versioni alternative. Il salvataggio filtra i giocatori rimossi dalle convocazioni anche dalle soluzioni non attive.

Le lavagne ricevono il riferimento alla soluzione e alla frazione. Il salvataggio da lavagna modifica quella soluzione, compresa una non attiva, e mantiene intatto il programma operativo. Il riferimento viene conservato anche nella lavagna salvata e nel ritorno alla partita. Un quarto tempo non può essere aggiunto dalla lavagna a una soluzione a tre tempi. Il server conserva le soluzioni omesse dai client precedenti e aggiorna la copia della soluzione operativa quando la modifica proviene da un vecchio client.

Il resoconto effettivo rimane separato: preparare versioni diverse non lo rigenera. Se si sceglie la versione a quattro tempi, può essere aggiunto il periodo vuoto con le regole già esistenti. Un quarto tempo con dati effettivi non può essere rimosso cambiando soluzione. Le autorizzazioni rimangono quelle esistenti per squadra e ruolo. Nessuna migrazione DB: le soluzioni sono nel JSON del piano.

La tabella desktop resta invariata. Per la griglia mobile è stato prodotto un mockup con nomi e minuti fissi a sinistra, tutti i giocatori nelle stesse righe e tempi scorrevoli lateralmente: è una proposta da approvare, non una modifica già applicata alla griglia.

Verifiche dedicate: test-match-solutions.cjs (snapshot indipendenti, minutaggi della sola soluzione attiva, riapertura, frazioni/portieri/vincoli/disegni, compatibilità, aggiornamento reale della frazione da lavagna e blocco quarto effettivo); test-match-rotation-access.cjs @electric-sql/pglite --match-solutions (API reali, DB isolato, quattro snapshot, scelta, conservazione resoconto, viste dirigente e permessi); due casi Playwright su interfaccia locale a 390/1280 px. Solo dati sintetici.

Typecheck workspace e build web/API superati. Superate le regressioni dei calcoli/viste e la suite HTTP generale. Sei casi Chromium eseguiti e superati: due sulle soluzioni e quattro sul titolo partita (320/390/768/1024 px). Nessuna verifica su telefono fisico né attesa del deploy.

## Griglia mobile globale approvata

Applicata la proposta mobile: a larghezze fino a 767 px il confronto mantiene tutti i giocatori in una tabella, con intestazioni condivise per tempi e frazioni. Nomi e minuti previsti rimangono nella colonna fissa a sinistra; gli effettivi, se disponibili, restano distinti sotto al nome e nelle celle. Le colonne dei tempi scorrono all'interno della tabella quando necessario. T/P conserva le azioni esistenti, con bersagli di almeno 44 px; i totali e i tempi equivalenti desktop restano nelle colonne originali. Le etichette dei tempi non vengono più ripetute per ciascun giocatore. La paginazione già presente per oltre otto frazioni rimane disponibile e i riepiloghi continuano a riferirsi all'intera partita.

Nessuna modifica ai calcoli, alle soluzioni, agli endpoint o ai permessi. Essendo il confronto un componente condiviso, la leggibilità è aggiornata anche nelle sue viste di consultazione, che rimangono in sola lettura.

Verifiche eseguite: typecheck frontend e script, build web, cinque test Chromium della griglia a 320/390/767/1280 px e della vista con un solo giocatore e minuti effettivi; due test dell'interfaccia delle quattro soluzioni a 390/1280 px. Verificati nomi fissi dopo scorrimento, clic T/P anche sull'ultima frazione, intestazioni comuni, assenza di overflow della pagina e colonne desktop originali. Ispezionati gli screenshot locali a 390/767 px. Solo dati sintetici; nessuna prova su telefono fisico o attesa deploy.

## Mobile: spazio pieno e tempi visibili senza scorrimento laterale

Rimossi soltanto su mobile i tre involucri attorno alla preparazione: pannello del workspace Schieramenti, contenitore dell'editor e cornice interna del confronto. La tabella usa la larghezza così recuperata. Celle più strette, altezza di tocco mantenuta a 44 px; colonna nomi adattiva e intestazioni dei tempi compatte con etichette accessibili complete. Per sette/otto frazioni si applica una densità aggiuntiva, conservando celle larghe almeno 24 px nei casi verificati. Desktop invariato. Nomi e minuti restano fissi nell'eventuale scorrimento residuo dovuto a impostazioni di testo/spazio diverse; non vengono nascosti tempi o giocatori. La paginazione oltre otto frazioni resta quella esistente.

La verifica locale comprende la scheda partita completa a 320/390 px senza padding/bordi intermedi e senza overflow della tabella nei programmi a tre/quattro tempi; inoltre il confronto con otto giocatori e fino a otto frazioni a 320/390/767 px, clic delle celle, consultazione e vista desktop. Nessuna modifica a calcoli, selezioni, resoconti o salvataggi.

Esito finale: 13 test Chromium superati (40,1 secondi), build e controlli tipi superati.

## Referto gara Piccoli Amici U6/U7

L’allenatore assegnato apre **Partite → Resoconto → Note post-partita → Referto gara**.
Il dirigente accompagnatore assegnato trova la stessa scheda in **Area Dirigenti → Convocazioni**, nel dettaglio della gara.

Il modulo propone data, ora prevista, luogo e società dalla partita. Se è già presente un resoconto, propone anche il numero dei tempi e la durata quando è uniforme. Si possono rettificare questi campi e compilare modalità di gioco, qualifica delle società, partecipanti, Fair Play, note disciplinari e accompagnatori. **Salva referto** condivide i dati tra gli incaricati dell’annata. **Scarica referto PDF** esporta i valori mostrati nella scheda in entrambe le pagine del modello ricevuto. Su mobile il download usa il pannello condiviso per aprire o scaricare il file.

Il referto usa un salvataggio proprio, con controllo di versione per evitare sovrascritture tra allenatore e dirigente. La partita e il suo resoconto tecnico mantengono i propri salvataggi.

### Firma e approvazione in presenza

Dopo aver salvato, lo staff assegnato apre **Firme e approvazioni** e passa il dispositivo al firmatario. L’accompagnatore indica nome, numero di tessera o matricola e società rappresentata. Il dirigente arbitro può lasciare vuota la società. Dopo aver letto il referto, il firmatario traccia la firma con dito o mouse e conferma l’approvazione della versione mostrata.

Il PDF riporta il tratto nei riquadri originali e aggiunge il registro con ruolo, nome, tessera, società, data e ora. Il server conserva il tratto, i dati dichiarati dal firmatario, l’utenza che ha raccolto la firma e una copia dei campi della versione approvata. Il salvataggio di una nuova versione lascia le firme precedenti nello storico. La raccolta è in presenza sul dispositivo di una persona autorizzata.

### Referti Primi Calci, Pulcini ed Esordienti

I tre modelli SGS Toscana sono disponibili nei medesimi percorsi di Piccoli Amici. Nel dettaglio convocazione dell’Area Dirigenti si trovano sotto **Note post-partita**. La categoria dell’annata determina il modello e i campi disponibili. I referti Primi Calci prevedono la terza società nel caso futsal. I modelli Pulcini ed Esordienti includono le valutazioni per squadra, le note Green Card e gli spazi di firma dei due tecnici da usare in caso di Green Card.

La scheda salva i dati condivisi tra gli incaricati dell’annata. L’esportazione compila le due pagine originali della categoria e, quando sono presenti firme, aggiunge il registro di approvazione. La firma usa il medesimo riquadro touch, con nome, tessera, società e ruolo associati alla versione firmata.

### Documenti nel cruscotto dirigenti

Le card **Referti gara** e **Distinte gara** aprono due elenchi per l’annata selezionata. I referti si riaprono dalla relativa partita. Le distinte si scaricano usando i convocati salvati per quella gara, con lo stesso PDF disponibile nella scheda partita.

Su mobile **Firma referto** apre un pannello a tutta larghezza con il riquadro di firma. Nel referto i gruppi di campi e le righe dei firmatari sono divisi da linee, così i controlli occupano meno spazio.

### Compilazione del referto su mobile

**Apri referto** mostra la scheda della singola partita. Le sezioni **Gara**, **Squadre e note** e **Firme** si aprono dalla barra in alto. In **Gara** la data si seleziona in un campo unico e gli orari di inizio e fine sono affiancati. I dati federali e la modalità di gioco si espandono all’occorrenza. I comandi per salvare, scaricare il PDF o chiudere il referto sono in fondo alla scheda.

### Regione, delegazione e società del referto

La sezione **Gara** propone Regione e Delegazione provinciale. Per una partita in casa usa la provincia della sede della società, se registrata, e propone il dirigente collegato e la sua tessera quando il modello prevede il dirigente responsabile. Nei modelli Esordienti il dirigente può usare i propri dati nel campo dell’arbitro se ha ricoperto quell’incarico. Nel riquadro di firma del dirigente della propria squadra sono proposti nome, tessera e società del profilo.

**Aggiungi società** permette di indicare una diversa denominazione per il referto. Con **Ricorda per i prossimi referti** viene salvata fra le opzioni del club. In trasferta la scheda propone la società ospitante e mostra chi ha in carico il referto. I PDF forniti sono i modelli SGS Toscana. La scelta territoriale offre anche le altre regioni e l’avviso ricorda quale modello PDF viene usato.

### Distinte, referti e modelli in Segreteria

In **Segreteria → Distinte e referti** si scaricano i referti salvati dagli incaricati e le copie delle distinte generate. La distinta viene archiviata al momento della generazione. Le copie con contenuto identico vengono accorpate. Le distinte generate prima dell’introduzione dell’archivio compaiono dopo una nuova generazione.

In **Carica modello per annata** si sceglie il PDF vuoto, si indicano stagione, regione e delegazione e si selezionano una o più annate. Nell’anteprima si associa ciascun campo o firma a un riquadro del PDF. **Attiva modello** condivide il modello con gli incaricati delle annate selezionate. Un referto salvato conserva il modello assegnato alla prima compilazione, anche quando viene attivata una nuova versione del PDF.

Al caricamento, FTB propone i riquadri a partire da un modello già riconosciuto, dai campi compilabili del PDF o dalle etichette lette nel documento. Per le scansioni prova il riconoscimento del testo. La segreteria controlla e conferma i riquadri prima di mettere il modello a disposizione. La firma viene raccolta sul referto della singola gara con il flusso già in uso.

## Firma nel PDF del referto e ricerca nella rosa Dirigenti

La firma usa i limiti del tratto per adattarsi alla larghezza e all’altezza del riquadro, con un margine interno. L’adattamento si applica ai PDF generati di nuovo anche con firme già salvate. Verificata la resa su due riquadri di proporzioni diverse.

In Giocatori, i dirigenti possono cercare per nome, cognome, matricola o maglia e combinare la ricerca con i filtri per tesseramento, certificato medico, annata nelle rose congiunte e situazioni da verificare.
