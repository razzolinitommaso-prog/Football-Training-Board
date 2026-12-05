# Ricognizione download mobile — 05/12/2026

## Ambito e risultato

Ricerca nel frontend di link di download, navigazioni/window.open, Blob/data URL, salvataggi Excel e PDF, API che servono Content-Disposition. Analizzati i percorsi attivi e i relativi helper; questo è un controllo del codice, non una certificazione di ogni pulsante su un dispositivo fisico.

| Area | Trasporto verificato nel codice |
| --- | --- |
| Convocazioni: preparazione partita e riepilogo | Fetch autenticato del PDF, validazione, prepareExportDownload; correzione 1a5bef2 |
| Test motori: PDF ed Excel | MotorTestExport → downloadExport / exportMultiSheet |
| Presenze giocatori: PDF e CSV | AttendanceRegister → downloadExport; Stampa rimane un comando distinto con alternativa PDF |
| Presenze membri e compensi membri/Prima Squadra | downloadExport / exportMultiSheet |
| Giocatori, squadre, membri: Excel | excel-export → downloadExport |
| Quote, magazzino, modelli di importazione e statistiche KIT | excel-export → downloadExport |
| Calendari e programmi gare: Excel | match-calendar-excel → excel-export |
| Pulmino: PDF, Excel e modello | helper locale → downloadExport; save picker riservato al desktop |
| Quadrature contabili: Excel | useDownloadArtifact → prepareExportDownload |
| Archivio stagionale JSON | Fetch API autenticato → downloadExport |
| Backup società gzip | Rimosso bypass serverUrl: useDownloadArtifact → prepareExportDownload |
| Documenti giocatore, genitori, segreteria e membri | downloadDocument → downloadExport; dati letti tramite API quando necessario |
| Allegati sedute, tornei ed eventi, anche genitori | ExportFileLink → downloadDocument per documenti incorporati |
| File condivisi segreteria nel cruscotto | Fetch autenticato → downloadExport |

Il download diretto rimasto nel file `pages/tactical-board/index_backup.tsx` appartiene alla pagina di backup del sorgente, non alla lavagna QuickPage attualmente instradata. Le catture canvas della lavagna attiva salvano il disegno nell'app: non sono pulsanti di esportazione file. Le funzioni storiche di condivisione locale in callup-pdf non sono chiamate dalle pagine attive. I link LND sono fonti esterne pubbliche, non download di registri protetti.

## Difetto aggiuntivo trovato

Il backup effettuava correttamente il fetch iniziale, ma il secondo tap mobile riapriva `/api/club-backup` senza Bearer tramite l'opzione serverUrl dell'hook. Eliminata quell'opzione: i byte già ricevuti passano al trasporto condiviso, come gli altri file. Il test server locale ora rifiuta la navigazione diretta al backup con 401, invece di servirla anonimamente: il collaudo non può più mascherare questo errore.

## Prove e limiti

Regressioni browser su dati sintetici per convocazioni, PDF/Excel motori, modali, backup gzip, Excel contabile ed errori. Verifica dei byte dei download e richieste senza sessione al file autorizzato; URL senza ticket ancora rifiutato. Test HTTP dell'handler reale per PDF/XLSX, isolamento e scadenza; unità client per gli errori e i cambi profilo. Typecheck e build frontend.

Non sono stati premuti tutti i pulsanti con tutti i ruoli su un telefono reale. Il controllo dei percorsi che condividono un helper non equivale a una prova individuale di ciascuna schermata. Non verificati deploy né CI. Rimangono i limiti già presenti nel trasporto mobile: 20 MB per file, cache complessiva 100 MB, fino a tre allegati per profilo, accesso al file per dieci minuti. Un backup oltre 20 MB richiede un percorso di download per grandi archivi; non è coperto da questo collaudo e non viene dichiarato supportato.
