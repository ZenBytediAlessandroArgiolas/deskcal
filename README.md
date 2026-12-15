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

## Dove trovo il link iCal
- **Google Calendar**: calendar.google.com → ⚙️ Impostazioni → clic sul calendario nella colonna a sinistra → "Integra calendario" → copia "Indirizzo segreto in formato iCal". Per un calendario pubblico va bene anche "Indirizzo pubblico in formato iCal".
- **Outlook / Microsoft 365**: Outlook sul web → ⚙️ Impostazioni → Calendario → Calendari condivisi → "Pubblica un calendario" → scegli il calendario e "Può visualizzare tutti i dettagli" → Pubblica → copia il link ICS.

Puoi aggiungere quanti calendari vuoi, ognuno con il suo colore. Si aggiornano ogni 15 minuti (modificabile) o con il pulsante ⟳. Google aggiorna i feed iCal con qualche minuto di ritardo rispetto all'app web: è normale.

## Scorciatoie
- `Ctrl+N` nuova nota · `Ctrl+T` nuovo task · `Ctrl+Invio` salva la nota · `Esc` chiude le finestre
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
- Accesso diretto con account Google e Microsoft (OAuth) per vedere calendari privati senza link e creare eventi dall'app.
- Tema chiaro, widget più compatto "solo agenda".
