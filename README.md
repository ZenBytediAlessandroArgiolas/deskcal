# DeskCal

Widget da scrivania per Windows: calendari Google e Outlook (tramite link iCal), task e note con promemoria che arrivano come notifiche di Windows.

## Avvio rapido (senza installare nulla)
1. Scarica `DeskCal 0.1.0.exe` (versione portable) e mettilo, per esempio, in `Documenti\DeskCal`.
2. Fai doppio clic. Windows SmartScreen potrebbe avvisare che l'app non è firmata: "Ulteriori informazioni" → "Esegui comunque".
3. Il widget compare in alto a destra. Trascinalo dalla parte alta, ridimensionalo dai bordi: posizione e dimensioni vengono ricordate.
4. ⚙️ → incolla il link iCal del calendario → "Aggiungi".
5. Nelle impostazioni attiva "Avvia con Windows" se vuoi che parta da solo.

Il pulsante "–" nasconde il widget: l'app resta nell'area di notifica (icona vicino all'orologio). Clic sull'icona per mostrarlo di nuovo, clic destro per le opzioni ed "Esci".

I dati (calendari, task, note) sono salvati in `%APPDATA%\DeskCal\deskcal-data.json`.

## Accesso diretto con l'account Google
Impostazioni → "Account Google" → "Collega account Google". Si apre il browser per il login; poi scegli quali calendari mostrare. Puoi collegare più account e cambiare la scelta con "Scegli calendari".

Serve una volta sola una chiave OAuth gratuita (la guida passo passo è nell'app, "Come si crea?"): progetto su console.cloud.google.com, Google Calendar API abilitata, schermata di consenso pubblicata, client di tipo **App desktop**. ID client e secret si incollano nelle impostazioni.
In alternativa si possono salvare come *Secrets* del repository (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`): la build li integra nell'installer e nessuno deve più inserirli.

L'accesso è in sola lettura (`calendar.readonly`). Il token è cifrato con le funzioni di Windows (DPAPI) nel file dati.

## Dove trovo il link iCal
- **Google Calendar**: calendar.google.com → ⚙️ Impostazioni → clic sul calendario nella colonna a sinistra → "Integra calendario" → copia "Indirizzo segreto in formato iCal". Per un calendario pubblico va bene anche "Indirizzo pubblico in formato iCal".
- **Outlook / Microsoft 365**: Outlook sul web → ⚙️ Impostazioni → Calendario → Calendari condivisi → "Pubblica un calendario" → scegli il calendario e "Può visualizzare tutti i dettagli" → Pubblica → copia il link ICS.

Puoi aggiungere quanti calendari vuoi, ognuno con il suo colore. Si aggiornano ogni 15 minuti (modificabile) o con il pulsante ⟳. Google aggiorna i feed iCal con qualche minuto di ritardo rispetto all'app web: è normale.

## Funzioni
- **Calendario**: vista Mese o Settimana (griglia oraria con eventi colorati per calendario e linea dell'ora attuale).
- **Prossimo evento**: conto alla rovescia, barra di avanzamento, pulsante "Partecipa" per Meet/Teams/Zoom; notifica N minuti prima e all'inizio.
- **Pianifica i task**: trascina un task da "Da pianificare" su un giorno (mese) o su un orario (settimana). I task con scadenza compaiono nel calendario.
- **Tema** scuro, chiaro o come Windows; trasparenza dello sfondo regolabile.
- **Ricerca** (Ctrl+F) tra eventi, task e note.
- **Pomodoro** nella scheda Focus: 25/5/15 minuti personalizzabili, notifica a fine sessione, contatore giornaliero, timer visibile in alto anche dalle altre schede.

## Novità 0.4
- **Aggiunta rapida** da qualsiasi programma con `Ctrl+Alt+N` (modificabile): "chiamare Marco domani alle 10", "nota: idee sito", "palestra ogni lunedì 19". Le date a parole funzionano anche nel campo task.
- **Task ricorrenti** (ogni giorno, feriali, settimana, mese, anno) e **sotto-attività**: clic su un task per modificarlo.
- **Importa/esporta task**: .ics, .csv (Outlook/Excel), Tasks.json di Google Takeout, elenco incollato (anche da Microsoft To Do). Un collegamento automatico con To Do e Google Tasks richiederebbe l'accesso con l'account.
- **Widget separati** (Agenda, Note, Pomodoro) e **Incolla al desktop**.
- **Backup** automatico giornaliero (OneDrive se presente) e ripristino.
- **Aggiornamenti automatici** dalla pagina Releases (solo versione installata; serve che le Releases siano raggiungibili senza login).
- **Statistiche Focus**: pomodori e task completati negli ultimi 7 giorni.

## Scorciatoie
- `Ctrl+Alt+N` aggiunta rapida (ovunque) · `Ctrl+F` cerca · `Ctrl+N` nuova nota · `Ctrl+T` nuovo task · `Ctrl+Invio` salva la nota · `Esc` chiude le finestre
- Doppio clic sul testo di un task per modificarlo; ☆ cambia la priorità; ⏰ imposta scadenza e promemoria.

## Installer automatico
Ogni modifica su `main` avvia una build su un server Windows (GitHub Actions → "Build Windows"): l'installer `DeskCal Setup x.y.z.exe` e la versione portable si scaricano dagli *Artifacts* della build. I file vengono pubblicati anche nelle *Releases* del repository, con il numero di versione preso da `package.json`.

## Sviluppo / build dal codice
Serve Node.js 20 o superiore (https://nodejs.org).
```
npm install
npm start          # avvia in modalità sviluppo
npm run dist       # crea installer (DeskCal Setup x.y.z.exe) e versione portable in dist\
```

## Struttura
- `src/main.js` finestra, tray, sincronizzazione calendari, scheduler dei promemoria
- `src/calendars.js` download e lettura dei feed iCal (ricorrenze, eccezioni, fusi orari)
- `src/store.js` salvataggio dati JSON
- `src/renderer/` interfaccia (HTML/CSS/JS)

## Prossimi passi
- Accesso diretto con account Microsoft/Outlook; creazione di eventi dall'app.
- Tema chiaro, widget più compatto "solo agenda".
