# Download PDF ed Excel da browser mobile

La preparazione di un export passa da `POST /api/export-downloads`, con autenticazione dell'account. Il server mantiene il file solo in memoria, per dieci minuti, con i limiti di dimensione, numero di file per profilo e memoria complessiva già esistenti.

Un successivo tocco su un collegamento HTTP è una navigazione del browser: non può aggiungere l'header Bearer usato dall'app e può non disporre del cookie dell'API. Era la causa della risposta `Not authenticated` dopo la preparazione riuscita.

Il POST restituisce ora anche `downloadUrl`, con un ticket casuale di 256 bit, distinto dall'identificativo del file e dalla credenziale dell'account. Il ticket autorizza soltanto quel file fino alla sua scadenza o rimozione dalla cache. GET verifica ticket e durata senza richiedere un cookie di login. Il percorso senza ticket conserva autenticazione e isolamento per società, utente, ruolo e figlio. Ticket errati, malformati, scaduti o riferiti a un altro file restituiscono 404. Il ticket non autorizza altre API. Chi possiede il collegamento può scaricare quel file durante la sua breve validità.

Il frontend invia esplicitamente il Bearer durante la preparazione, controlla che il profilo non sia cambiato e usa il collegamento temporaneo per Scarica e Apri PDF. La credenziale dell'account non viene aggiunta all'URL. PDF mantiene attachment/inline; Excel rimane attachment. Le risposte sono no-store e no-referrer. I download desktop tramite Blob non cambiano.

Il collaudo HTTP verifica PDF/Excel byte per byte, autentica il POST e prova il GET senza cookie né intestazioni di login. La precedente simulazione browser autenticava automaticamente anche ogni GET: ora autentica soltanto la preparazione e richiede davvero il ticket nella navigazione. Le prove coprono finestra modale, larghezze 390/767 px, errori visibili e assenza del token account nell'indirizzo. Nessun test su telefono fisico viene dato per eseguito.

Nel referto, il pannello File pronto ha uno spazio dedicato sopra i comandi del documento. Il contenuto del referto scorre separatamente e i pulsanti Scarica PDF, Apri PDF e Chiudi restano raggiungibili. Verificato con Chromium a 390 × 600 px.
