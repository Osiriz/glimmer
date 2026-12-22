/** The texts of the Clock source in the four languages; the title of the source is `mode.clock`. See docs/i18n.md. */

import { defineTexts } from "../../sourcekit/texts";

export const clockTexts = defineTexts({
  en: {
    "mode.clock": "Clock",
    "clock.infoLabel": "About the clock colors",
    "clock.info1":
      "Shows the time, date and calendar week of this PC. Nothing to set up, nothing leaves this PC.",
    "clock.info2":
      "The minimal variant leaves out the calendar week and the lower tiles and centers the time on the screen.",
    "clock.info3":
      "The primary color tints the seconds, their bar and the year progress; the secondary color tints the day progress. Both colors also tint the two soft glows in the background.",
    "clock.info4":
      "With **Use app colors** on, the card takes the colors of this window (see Settings) and the sliders are locked. Turn it off to choose your own colors.",
    "clock.minimal": "Minimal (date, time and seconds bar only)",
  },
  de: {
    "mode.clock": "Uhr",
    "clock.infoLabel": "Info zu den Farben der Uhr",
    "clock.info1":
      "Zeigt die Uhrzeit, das Datum und die Kalenderwoche dieses PCs. Es muss nichts eingerichtet werden, und nichts verlässt diesen PC.",
    "clock.info2":
      "Die minimale Variante lässt die Kalenderwoche und die unteren Kacheln weg und zentriert die Uhrzeit auf dem Bildschirm.",
    "clock.info3":
      "Die Primärfarbe färbt die Sekunden, ihren Balken und den Jahresfortschritt; die Sekundärfarbe färbt den Tagesfortschritt. Beide Farben bestimmen außerdem die beiden weichen Lichtschimmer im Hintergrund.",
    "clock.info4":
      "Mit **App-Farben verwenden** übernimmt die Karte die Farben dieses Fensters (siehe Einstellungen); die Schieberegler sind dann gesperrt. Zum Wählen eigener Farben die Option ausschalten.",
    "clock.minimal": "Minimal (nur Datum, Uhrzeit und Sekundenbalken)",
  },
  fr: {
    "mode.clock": "Horloge",
    "clock.infoLabel": "À propos des couleurs de l'horloge",
    "clock.info1":
      "Affiche l'heure, la date et le numéro de semaine de ce PC. Rien à configurer, et rien ne quitte ce PC.",
    "clock.info2":
      "La variante minimale omet le numéro de semaine et les tuiles du bas, et centre l'heure sur l'écran.",
    "clock.info3":
      "La couleur principale s'applique aux secondes, à leur barre et à la progression de l'année\u00A0; la couleur secondaire, à la progression du jour. Les deux couleurs teintent aussi les deux lueurs douces de l'arrière-plan.",
    "clock.info4":
      "Avec **Utiliser les couleurs de l'application**, la carte reprend les couleurs de cette fenêtre (voir Paramètres) et les curseurs sont verrouillés. Désactivez l'option pour choisir vos propres couleurs.",
    "clock.minimal": "Affichage minimal (date, heure et barre des secondes uniquement)",
  },
  es: {
    "mode.clock": "Reloj",
    "clock.infoLabel": "Acerca de los colores del reloj",
    "clock.info1":
      "Muestra la hora, la fecha y el número de semana de este equipo. No hay nada que configurar y nada sale de este equipo.",
    "clock.info2":
      "La variante mínima omite el número de semana y los mosaicos inferiores, y centra la hora en la pantalla.",
    "clock.info3":
      "El color principal se aplica a los segundos, a su barra y al progreso del año; el color secundario, al progreso del día. Ambos colores tiñen además los dos destellos suaves del fondo.",
    "clock.info4":
      "Con **Usar los colores de la aplicación**, la tarjeta adopta los colores de esta ventana (consulta Configuración) y los controles deslizantes se bloquean. Desactiva la opción para elegir tus propios colores.",
    "clock.minimal": "Vista mínima (solo fecha, hora y barra de segundos)",
  },
});
