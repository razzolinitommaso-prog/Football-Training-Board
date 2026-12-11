# Convocazioni: minimo settimanale e appelli incompleti

Una regola di una presenza su due sedute richiede una presenza effettiva registrata. Se il minimo è raggiunto, un secondo appello non compilato o una seconda seduta ancora futura non rendono il giocatore «Da verificare» per le presenze. La riga espone comunque le sedute/appelli mancanti come informazione, precisando che il minimo è raggiunto.

Restano i controlli distinti:

- Minimo non raggiunto e appelli incompleti: verifica ancora pendente; nessuna presenza inventata.
- Minimo non raggiunto con appelli completi: presenze insufficienti.
- Condotta non registrata: ammessa soltanto se la regola dell'annata lo prevede.
- Soglia di insufficienze raggiunta: blocco anche se la condotta non valutata è ammessa.
- Disponibilità amministrativa, genitori e permessi del mister: invariati.

Il calcolo server è condiviso dalla verifica di convocabilità e dai controlli di salvataggio/pubblicazione. La registrazione di un appello invalida anche la verifica partite in cache. Nella lista si esplicita la modalità di sola lettura e il motivo della riga è associato alla casella anche per le tecnologie assistive.

Regressione: `node scripts/test-match-rotation-access.cjs @electric-sql/pglite --callup-rules`. Dati sintetici, PostgreSQL isolato: fallimento riprodotto prima della correzione; dopo, minimo 1/2 con condotta ammessa e seconda seduta futura consentito; 2/2 incompleto e condotta da verificare non ammessa ancora pendenti; blocco alla soglia configurata. Conservate le prove su ruoli, annate separate e deduplicazione notifiche. Prove UI aggiunte a 390/1024 px nella suite prelaunch; la loro aggiunta non certifica il futuro esito CI.

## Eliminazione e assenza di regole

DT, DS e DG, entro l'ambito già autorizzato, possono usare Elimina regola nella card o Nessuna regola nella finestra. Le due scelte eliminano la regola di quell'annata tramite DELETE /api/callup-rules/:teamId. Richiesta conferma quando è presente una regola, messaggio di esito e aggiornamento delle verifiche in cache. Senza record la regola risulta assente e non impone limiti di presenze/condotta; restano validi disponibilità amministrativa, risposte dei genitori e gli altri controlli. Nessun allargamento dei ruoli abilitati. Una regola può essere reinserita in seguito.

La scala della condotta va da Insufficiente a Discreta, Buona e Ottima. La soglia predefinita è di 2 insufficienze e si può modificare per annata nella card Regole convocazioni. Si contano le sedute valide dal lunedì della settimana della gara fino al momento della verifica, prima del calcio d’inizio. Il conteggio considera tutte le sedute della settimana, indipendentemente dal numero usato per il minimo presenze. Nella lista convocabili il nome appare in arancione per assenze o insufficienze sotto soglia e in rosso al raggiungimento della soglia, con il motivo. Per la condotta ancora da registrare si applica l’opzione della regola.
