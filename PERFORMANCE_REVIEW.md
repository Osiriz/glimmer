# Performance-Review Glimmer

Stand: 2026-12-23, Commit `eeb0157` (Branch `fix/review-findings`), Version 0.16.0.
Electron 45.8.2 (Chromium 156, Node 24), TypeScript 7.1.2, esbuild 0.28.2, Zod 4.6.7, electron-builder 26.18.0.

## Fazit

Im Dauerbetrieb ist Glimmer sparsam: Mit der Uhr und verstecktem Fenster braucht die App 1,2 % eines CPU-Kerns und 213 MB privaten Speicher. Die installierte App zeigt ihr Fenster nach 0,2 s. Eine grundlegende Überarbeitung ist nicht nötig.

Spürbar sind einzelne Stellen:

- Die **portable EXE** braucht bei jedem Start 5,1 s bis zum Fenster, die entpackte App 0,18 s.
- **Karten** erscheinen bei jedem Start einer Quelle rund 1 s später als nötig.
- Der **Farbwechsel** verdreifacht die CPU-Last der Uhr. Außerdem blättert RSS nicht mehr um, solange er läuft. Das ist ein Funktionsfehler.
- Die **Galerie** hält mit großen Fotos rund 550 MB Arbeitsspeicher (Working Set) mehr als nötig.

## Umsetzung und Nachmessung

Stand: 2026-12-23, nach dem Review umgesetzt. Die Befunde weiter unten beschreiben den Zustand **vor** den Änderungen, auch die Zeilennummern gehören dazu. Gemessen wurde wieder am gepackten Build mit simuliertem Panel.

| Befund                                                      | Vorher           | Nachher                   | n (nachher) |
| ----------------------------------------------------------- | ---------------- | ------------------------- | ----------- |
| 1. Portable EXE bis zum Fenster, weitere Starts             | 5,1 s            | 2,2 s                     | 5           |
| 1. Portable EXE bis zum Fenster, erster Start               | 5,2 s            | 4,3 s                     | 1           |
| 2. Wechsel von der Uhr zu LibreHardwareMonitor, Sendebeginn | 1.049 ms         | 287 ms                    | 20          |
| 3. Langsamer Feed: erstes Vollbild                          | leer nach 2,05 s | fertige Karte nach 3,76 s | 5           |
| 4. RSS blättert beim Farbwechsel                            | nein             | ja                        | 2           |
| 4. Speichervorgänge beim Farbwechsel                        | 3 je Sekunde     | 0                         | 4           |
| 4. CPU, Uhr mit Farbwechsel                                 | 3,75 %           | 3,59 %                    | 2           |
| 5. Galerie, Working Set nach 40 s                           | 883 MB           | 354 MB                    | 2           |
| 5. Galerie, CPU mit Bildwechsel alle 10 s                   | 1,52 %           | 0,98 %                    | 2           |
| 5. Galerie, CPU bei gleichem Bild                           | 0,54 %           | 0,17 %                    | 2           |
| 6. Vollbilder beim Start, Uhr und Galerie                   | 2                | 1                         | 6           |
| 7. Übersprungene Sekunden in 6 Minuten                      | 2                | 0                         | 1           |
| 7. Uhr: gezeichnet bis gesendet                             | 419 ms           | 3 ms                      | 1           |
| 8. `app.asar`                                               | 2,41 MB          | 1,33 MB                   |             |
| CPU, Uhr, Fenster versteckt                                 | 1,25 %           | 0,93 %                    | 3           |

Die Testbilder der Galerie wurden für die Nachmessung neu erzeugt (gleiche Größe, anderer Inhalt), die Galeriewerte sind deshalb nur ungefähr vergleichbar.

Befund 2 und 3 wurden nach einer Nachbesserung noch einmal gemessen. Die Meldung „Karte ist gezeichnet“ kommt manchmal kurz vor dem Bild: Ohne eine kurze Wartezeit war das erste Vollbild in 9 von 20 Wechseln eine leere Karte. Seitdem wartet die App 150 ms und nimmt dann neu auf, damit war es in 20 von 20 Wechseln und 10 von 10 Starts die fertige Karte. Die übrigen Werte stammen aus dem Stand davor.

**Bewusst offen:**

- Die CPU-Last des Farbwechsels bleibt hoch, weil sich jede Sekunde das ganze Bild ändert. Nur ein langsamerer Takt würde sie senken.
- Hängende Bildserver (Befund 8): nur vermutet, nicht geändert.
- Der Versuch am echten Panel steht aus.

## So wurde gemessen

- Gemessen wurde eine gepackte Kopie des Builds außerhalb des Repositorys, mit einer Messsonde im Main-Prozess. Der Produktivcode ist unverändert.
- Das Panel war simuliert (160 KB/s, ein Vollbild mit 307.200 Byte dauert rund 2 s). Nur die Zeile „installierte App am echten Panel“ stammt von echter Hardware.
- Alle Läufe liefen nacheinander auf einem einzigen PC. Angegeben sind Median und [Minimum bis Maximum], `n` ist die Zahl der Läufe.
- CPU-Werte sind Prozent **eines Kerns**, summiert über alle Prozesse. Wenn nichts anderes dasteht, gelten sie für Software-Rendering und ein verstecktes Fenster.
- „Mit Versuchs-Fix“ heißt: in der Kopie probeweise umgesetzt und genauso gemessen. Das sind Machbarkeitsnachweise, keine fertigen Änderungen.
- **Gemessen** heißt, der Wert stammt aus einem Lauf. **Vermutet** heißt, er ist aus dem Code abgeleitet.

## Ausgangswerte und Zielwerte

Die Zielwerte sind ein Vorschlag, es waren keine vorgegeben.

| Messgröße                                            | Ziel                      | Gemessen                           | n         | Erfüllt |
| ---------------------------------------------------- | ------------------------- | ---------------------------------- | --------- | ------- |
| Prozessstart bis Fenster, Software-Rendering         | ≤ 500 ms                  | 193 ms [184 bis 216]               | 11        | ja      |
| Prozessstart bis Fenster, Hardware-Rendering         | ≤ 500 ms                  | 239 ms [233 bis 283]               | 11        | ja      |
| Portable EXE: Doppelklick bis Fenster                | ≤ 500 ms                  | 5.089 ms [5.074 bis 5.191]         | 6         | nein    |
| Erstes vollständiges Bild, Uhr                       | ≤ 4 s                     | 3,33 s [3,32 bis 3,35]             | 11        | ja      |
| Erstes vollständiges Bild, LibreHardwareMonitor      | ≤ 4 s                     | 4,05 s                             | 3         | knapp   |
| Erstes vollständiges Bild, Website                   | ≤ 4 s                     | 4,24 s                             | 3         | knapp   |
| CPU, Uhr                                             | ≤ 2 %                     | 1,21 % [1,19 bis 1,28]             | 5         | ja      |
| CPU, Uhr, Hardware-Rendering                         | ≤ 2 %                     | 1,74 % [1,69 bis 2,05]             | 5         | ja      |
| CPU, Galerie, Bildwechsel alle 10 s                  | ≤ 2 %                     | 1,52 % [1,51 bis 1,54]             | 3         | ja      |
| CPU, Uhr mit Farbwechsel                             | ≤ 2 %                     | 3,75 % [3,75 bis 3,78]             | 3         | nein    |
| CPU, LibreHardwareMonitor mit Farbwechsel            | ≤ 2 %                     | 4,63 % [4,51 bis 4,67]             | 3         | nein    |
| CPU, installierte App am echten Panel                | ≤ 2 %                     | 1,38 % [0,75 bis 1,87]             | 8         | ja      |
| Privater Speicher, Uhr, Software-Rendering           | ≤ 250 MB                  | 213 MB                             | 5         | ja      |
| Event-Loop-Verzögerung im Main-Prozess, Dauerbetrieb | p99 ≤ 20 ms, max. ≤ 50 ms | p99 16,2 bis 16,6 ms, max. 30,6 ms | je Quelle | ja      |
| Event-Loop-Verzögerung im Main-Prozess, beim Start   | max. ≤ 50 ms              | 67,8 ms [66,9 bis 71,2]            | 5         | nein    |
| Long Tasks über 50 ms im Renderer, Dauerbetrieb      | 0                         | 0                                  |           | ja      |

**CPU je Prozess** (installierte App, echtes Panel): Main 0,61 %, GPU 0,27 %, Hauptfenster 0,36 %, Karte 0,12 %.

**Größen:** `main.js` 762 KB, `renderer.js` 724 KB, `mediaplayerWorker.js` 457 KB, `app.asar` 2,41 MB, entpackte App 361 MiB, portable EXE 110,9 MB.

## Befunde, sortiert nach spürbarer Wirkung

### 1. Die portable EXE braucht 5 s bis zum Fenster

- **Symptom:** Nach dem Doppelklick passiert rund 5 s lang sichtbar nichts, bei jedem Start.
- **Messwert (gemessen):** 5.089 ms, die entpackte App braucht 183 ms (je n = 6). Davon vergehen 4.744 ms, bevor der App-Prozess überhaupt entsteht.
- **Ursache:** Die EXE entpackt bei jedem Start die ganze App, und zwar mit der langsamen 7z/LZMA-Kompression. In [package.json](package.json) (Abschnitt `build.portable`) fehlt eine Einstellung dagegen.
- **Fix:** `portable.useZip: true`. Die Varianten im Vergleich (je 4 Läufe):

  | Variante                       | Erster Start | Weitere Starts     | EXE-Größe |
  | ------------------------------ | ------------ | ------------------ | --------- |
  | heute                          | 5.150 ms     | 5.066 bis 5.097 ms | 110,9 MB  |
  | `portable.useZip: true`        | 4.582 ms     | 2.185 bis 2.236 ms | 159,0 MB  |
  | `compression: "store"`         | 2.524 ms     | 1.338 bis 1.380 ms | 378,4 MB  |
  | nur 4 statt aller Sprachpakete | 4.671 ms     | 4.603 bis 4.606 ms | 103,5 MB  |
  | fester `unpackDirName`         | 5.164 ms     | 5.066 bis 5.087 ms | 110,9 MB  |

  Dass der erste Start langsamer ist, liegt vermutlich am Virenscanner. `useZip` lässt sich mit `electronLanguages` kombinieren, das spart 46 MiB entpackte Dateien. Die Kombination ist nicht gemessen.

- **Aufwand:** klein. **Risiko:** niedrig, der Download wird 48 MB größer. Bei `electronLanguages` muss die Oberfläche in allen vier Sprachen geprüft werden.

### 2. Karten erscheinen rund 1 s später als nötig

- **Symptom:** Bei jedem Start einer Quelle bleibt das alte Bild länger stehen, auch bei jedem Wechsel durch den Content Source Switcher.
- **Messwert (gemessen):** Die LibreHardwareMonitor-Karte ist nach 1.103 ms fertig gezeichnet, gesendet wird sie erst nach 2.033 ms. Mit Versuchs-Fix sind es 1.086 ms, also **rund 0,95 s früher** (je n = 3). Gemessen wurde beim App-Start. Dass der Wechsel im Betrieb gleich viel gewinnt, ist vermutet, weil er denselben Code nutzt.
- **Ursache:** eine feste Wartezeit von 1 s ([website.ts:35](src/renderer/website.ts#L35)), die nach dem Start der Quelle neu beginnt ([templateCard.ts:69](src/sourcekit/options/templateCard.ts#L69)). Die Meldung „Karte ist gezeichnet“ beendet sie nicht ([templateCard.ts:121-123](src/sourcekit/options/templateCard.ts#L121-L123)).
- **Fix:** die Wartezeit mit der ersten gezeichneten Karte beenden, 1 s bleibt die Obergrenze. Die Website behält die feste Wartezeit, denn sie meldet nicht, wann sie fertig ist.
- **Aufwand:** klein bis mittel. **Risiko:** mittel. Eine verspätete Meldung der vorherigen Karte darf die Wartezeit nicht beenden. Quellen, die schnell zwei Karten nacheinander liefern, könnten zwei Übertragungen auslösen.

### 3. Langsame Quellen zeigen zuerst eine leere Karte

- **Symptom:** Antwortet ein Dienst langsam, zeigt das Panel zuerst nur den Hintergrund der Karte.
- **Messwert (gemessen):** Bei einem RSS-Feed mit 2,5 s Antwortzeit ging in allen 3 Läufen nach 2,05 s ein Vollbild ans Panel, die Karte war erst nach 3,61 s gezeichnet. Ihre Übertragung begann nach rund 4,25 s, weil die Leitung noch belegt war.
- **Ursache:** Nach der Wartezeit wird aufgenommen und gesendet, auch wenn noch keine Karte gezeichnet ist ([website.ts:60-79](src/renderer/website.ts#L60-L79), [website.ts:165](src/renderer/website.ts#L165)).
- **Einordnung (vermutet):** Betroffen sind vor allem der App-Start und die Rückkehr zu einer Quelle, deren Daten abgelaufen sind. Antwortet ein Server gar nicht, bleibt die leere Karte bis zum Timeout stehen (8 bis 15 s je nach Quelle).
- **Fix:** Bei Karten erst nach der ersten gezeichneten Karte senden und bis dahin das alte Bild behalten, mit einer Obergrenze von einigen Sekunden. Der Versuchs-Fix zu Befund 2 behebt das **nicht**, am besten beides zusammen umsetzen.
- **Aufwand:** mittel. **Risiko:** mittel. Ohne Obergrenze bliebe bei einem toten Server die alte Quelle stehen.

### 4. Farbwechsel: dreifache Last, und RSS blättert nicht mehr

- **Symptom:** Mehr CPU-Last, eine dauernd belegte Panel-Leitung, und bei RSS bleibt immer die erste Seite stehen. Der Farbwechsel ist standardmäßig aus.
- **Messwert (gemessen):**

  |                             | ohne Farbwechsel | mit Farbwechsel    |
  | --------------------------- | ---------------- | ------------------ |
  | CPU, Uhr (n = 3)            | 1,25 %           | 3,75 %             |
  | CPU, RSS (n = 1)            | 0,22 %           | 3,75 %             |
  | Daten zum Panel, Uhr        | 2,3 KB/s         | 152 KB/s von 160   |
  | Speichern der Einstellungen | praktisch nie    | 3-mal je Sekunde   |
  | RSS blättert nach 30 s um   | ja (3 von 3)     | **nein (0 von 3)** |

- **Ursache der Last:** Jeden Schritt ändert sich fast jedes Pixel. Das ist in D73 so beschrieben und gewollt. Nicht gewollt ist das Speichern: Jeder Schritt ruft `saveSettings()` in drei Quellen auf, auch in nicht angezeigten ([clock/options.ts:67](src/sources/clock/options/options.ts#L67), [lhm/options.ts:216](src/sources/lhm/options/options.ts#L216), [rss/options.ts:100](src/sources/rss/options/options.ts#L100)). D73 sagt ausdrücklich, dass im Takt des Farbwechsels nichts gespeichert wird. Der Anteil des Speicherns an der CPU-Last ist nicht einzeln gemessen und vermutlich klein.
- **Ursache beim Blättern:** Jeder Farbschritt schickt eine neue Karte, und jede neue Karte startet den Timer zum Umblättern von vorn ([rss/card.ts:141-149](src/sources/rss/card/card.ts#L141-L149)). Bei einem Schritt je Sekunde läuft er nie ab.
- **Fix:** Den RSS-Timer nur neu starten, wenn sich Einträge oder Seitendauer ändern. Beim Farbschritt nicht speichern. Wer auch die Last senken will, macht seltener einen Schritt, zum Beispiel alle 5 s. Das ist eine Gestaltungsfrage.
- **Aufwand:** klein. **Risiko:** niedrig.

### 5. Die Galerie hält große Bilder im Speicher und zeichnet unnötig oft

- **Symptom:** hoher Arbeitsspeicher und mehr CPU-Last als nötig, sichtbar bei großen Fotos.
- **Messwert (gemessen, Testbilder mit 12 Megapixeln):**

  |                                        | heute  | mit Versuchs-Fix |
  | -------------------------------------- | ------ | ---------------- |
  | Working Set, alle Prozesse, nach 5 min | 879 MB | 335 MB           |
  | davon Hauptfenster                     | 655 MB | 105 MB           |
  | Privater Speicher                      | 168 MB | 158 MB           |
  | CPU, Bildwechsel alle 10 s (5 min)     | 1,57 % | 0,71 %           |
  | CPU, 40 s lang dasselbe Bild           | 0,54 % | nahe 0           |

- **Einordnung:** Kein Leck. Der Wert steigt in den ersten 40 s und bleibt dann bei rund 880 MB. Der private Speicher ist fast gleich, der Unterschied liegt also in gemeinsam genutztem Speicher. Vermutlich ist das der Bild-Cache von Chromium, den Windows bei Bedarf teilweise zurückholen kann.
- **Ursache:** Das Bild bleibt in voller Auflösung geladen ([gallery.ts:45-61](src/renderer/gallery.ts#L45-L61)) und wird jede Sekunde neu verkleinert und verglichen, auch wenn sich nichts geändert hat ([loop.ts:69-85](src/renderer/loop.ts#L69-L85), [loop.ts:99](src/renderer/loop.ts#L99)).
- **Fix:** Bilder mit `createImageBitmap` laden, einmal auf Displaygröße verkleinern, das Original mit `close()` freigeben und nur bei Änderungen zeichnen.
- **Aufwand:** mittel. **Risiko:** mittel. Beim Umschalten zwischen „füllen“ und „einpassen“, beim Drehen und beim Beginn des Dunkelmodus muss neu geladen oder neu gezeichnet werden.

### 6. Beim Start geht das Vollbild doppelt ans Panel

- **Symptom:** Bei Uhr und Galerie ist das Panel rund 2 s länger belegt. Die Uhr läuft erst nach etwa 5,3 s flüssig statt nach 3,5 s.
- **Messwert (gemessen):** 2 Vollbilder in allen 6 Läufen (Uhr und Galerie), mit Versuchs-Fix 1 in allen 6. Mit Hardware-Rendering traten 2 Vollbilder in 2 von 3 Läufen auf. LibreHardwareMonitor und RSS senden nur eines.
- **Ursache:** zwei verschiedene Stellen. Mit unterdrücktem `display:changed` sendet die Galerie nur noch 1 Vollbild, die Uhr weiterhin 2 (je n = 3).
  - **Galerie:** Bei jedem Start kommt nach rund 1,66 s ein `display:changed` ([systemEvents.ts:52-71](src/main/systemEvents.ts#L52-L71)). Es verwirft den Vergleichsstand ([preview.ts:23-26](src/renderer/controls/preview.ts#L23-L26)).
  - **Uhr:** Das Ende der Wartezeit sendet, während die Verbindung noch aufgebaut wird. `renderDiff` prüft das nicht ([sceneCore.ts:119-128](src/renderer/sceneCore.ts#L119-L128)), und danach beginnt der Vergleich von vorn ([connection.ts:359-360](src/renderer/connection.ts#L359-L360)).
- **Fix:** In `renderDiff` auch `isConnecting` prüfen. Bei `display:changed` neu aufnehmen, aber den Vergleichsstand behalten.
- **Aufwand:** klein. **Risiko:** niedrig. Das erste Bild der Uhr beginnt rund 0,2 s später (1.497 statt 1.303 ms). Ein unbemerkt fehlerhaftes Panelbild würde bei Bildschirmänderungen nicht mehr nebenbei repariert, der Sync-Knopf kann das weiterhin.

### 7. Die Uhr hinkt nach und überspringt einzelne Sekunden

- **Symptom:** Die Sekunden springen leicht unregelmäßig, selten fehlt eine.
- **Messwert (gemessen):** In 6 Minuten 2 übersprungene Sekunden, mit Versuchs-Fix keine (je 1 Lauf). Zwischen gezeichneter Karte und Senden liegen im Median 419 ms [1 bis 1.012], mit Versuchs-Fix 3 ms.
- **Ursache:** Eine neue Aufnahme wartet auf die nächste Runde der Render-Schleife ([loop.ts:92-102](src/renderer/loop.ts#L92-L102)). Diese Schleife wartet nach getaner Arbeit jeweils 1 s und braucht deshalb etwas länger als 1 s je Runde ([loop.ts:116-123](src/renderer/loop.ts#L116-L123)).
- **Fix:** Direkt nach der Aufnahme senden, mit denselben Prüfungen wie in `tick()`.
- **Aufwand:** klein. **Risiko:** niedrig bis mittel. Die Markierung „Bild geändert“ darf erst nach dem tatsächlichen Senden gelöscht werden.

### 8. Kleinere Punkte

- **Zod-Sprachdateien (gemessen):** In drei Bundles stecken je rund 264 KB unbenutzte Sprachdateien, weil 53 Dateien `import { z } from "zod"` verwenden. Mit `import * as z from "zod"` schrumpft `app.asar` von 2,41 auf 1,33 MB. Der Start wird nur rund 5 ms schneller (178 auf 173 ms, n = 11), beim Speicher war kein klarer Unterschied messbar. Aufwand klein, Risiko niedrig, Nutzen gering.
- **Sichtbares Fenster (gemessen):** Die CPU-Last steigt von 1,21 auf 1,84 %. Vermutlich tragen die Vorschau und das Übertragungsdiagramm dazu bei, das zweimal je Sekunde neu gezeichnet wird. Kein Handlungsbedarf.
- **Wirkungslose Prüfungen (gemessen):** `document.hidden` war in allen Läufen mit verstecktem Fenster `false`. Die Abfragen, die dann Arbeit sparen sollen, greifen also nie ([website.ts:161](src/renderer/website.ts#L161), [gallery.ts:157](src/renderer/gallery.ts#L157)). Vermutliche Ursache ist das bewusst abgeschaltete Drosseln ([windowController.ts:101-105](src/main/windowController.ts#L101-L105)). Die Kosten sind nicht einzeln gemessen.
- **Hängende Bildserver (vermutet):** Steam-, Discord- und RSS-Karten warten auf das langsamste Bild oder den langsamsten Feed. Das fällt nur auf, wenn ein Server hängt.

## Was zuerst angehen

1. **Portable EXE auf `useZip` umstellen** (Befund 1): eine Zeile, spart rund 2,9 s bei jedem weiteren Start.
2. **RSS-Blättern und Speichern beim Farbwechsel korrigieren** (Befund 4): ein echter Fehler mit kleinem Fix.
3. **Karten früher und nie leer senden** (Befunde 2 und 3 zusammen): spürbar bei jedem Start einer Quelle.
4. **Doppeltes Vollbild und Uhr** (Befunde 6 und 7): beide klein und an derselben Stelle im Code.
5. **Galerie** (Befund 5): lohnt sich vor allem bei großen Fotos.

Die Zod-Importe können bei Gelegenheit mitlaufen.

## Geprüft und gestrichen

- **„Der Farbwechsel schreibt ständig auf die SSD“:** widerlegt. Der gespeicherte Inhalt bleibt gleich, und die Dateien des Local Storage änderten sich in 6 von 6 Läufen nicht.
- **„Quellen starten zu spät, weil sie auf die Display-Initialisierung warten“:** kein eigener Befund. Nach Fix 2 bliebe für schnelle Quellen kaum etwas übrig.
- **Ohne Befund (Code-Analyse):** synchrone Dateizugriffe im Betrieb, `@electron/remote`, Polling, Caches, nicht zerstörte Fenster und vergessene Listener. Es gibt nur einen synchronen IPC-Aufruf (`app:getLanguage` beim Laden) und keine Datenbank.

## Nicht geprüft oder gemessen

- **Echtes Panel mit den Fixes:** Alle Vergleiche liefen am simulierten Panel. Ob das Panel anders reagiert, ist offen.
- **Media Player:** In der Messkopie fehlte die native Bibliothek.
- **Echte Online-Quellen** (Steam, Discord, Wetter, OpenRouter, Unraid, Pi-hole): Gemessen wurde nur mit lokalen Testservern, ohne Anfragen nach außen.
- **Wechsel zwischen Quellen im Betrieb:** Im Review wurde Befund 2 nur beim App-Start gemessen, bei der Nachmessung dann auch der Wechsel.
- **Langzeitverhalten:** Der längste Lauf dauerte rund 6 Minuten. Langsame Lecks fallen so nicht auf.
- **Andere PCs, andere Virenscanner, Kaltstart nach einem Neustart, Spiele im exklusiven Vollbild.**
- **Die Docker-Variante** in `server/`: war nicht Teil des Reviews.
- **Kombinationen der portablen Optionen** und die Anteile der CPU-Last beim Farbwechsel.
- **Mögliches weißes Aufblitzen des Fensters** beim Start mit Hardware-Rendering: nur ein Verdacht aus dem Code.
