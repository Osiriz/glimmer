/** The texts of the Media Player source in the four languages; the title of the source is `mode.mediaplayer`. See docs/i18n.md. */

import { defineTexts } from "../../sourcekit/texts";

export const mediaplayerTexts = defineTexts({
  en: {
    "mode.mediaplayer": "Media Player",
    "mediaplayer.priority": "Show while media is playing",
    "mediaplayer.infoLabel": "About the media player",
    "mediaplayer.info1":
      "Shows what Windows reports as playing (e.g. Spotify or a browser). Nothing to set up, nothing leaves this PC.",
    "mediaplayer.info2":
      "When this is on, the display switches to this card whenever media starts playing — even during rotation, which pauses in the meantime. When playback stops, it returns to what it was showing. A source you pick manually stays until the next playback.",
  },
  de: {
    "mode.mediaplayer": "Medienwiedergabe",
    "mediaplayer.priority": "Anzeigen, während Medien abgespielt werden",
    "mediaplayer.infoLabel": "Info zur Medienwiedergabe",
    "mediaplayer.info1":
      "Zeigt, was Windows als laufende Wiedergabe meldet (z. B. Spotify oder ein Browser). Es muss nichts eingerichtet werden, und nichts verlässt diesen PC.",
    "mediaplayer.info2":
      "Ist die Option eingeschaltet, wechselt das Display zu dieser Karte, sobald eine Wiedergabe startet – auch während des Inhaltsquellen-Wechsels, der so lange pausiert. Wenn die Wiedergabe endet, kehrt es zum vorherigen Inhalt zurück. Eine selbst gewählte Quelle bleibt bis zur nächsten Wiedergabe aktiv.",
  },
  fr: {
    "mode.mediaplayer": "Lecture multimédia",
    "mediaplayer.priority": "Afficher pendant la lecture d'un média",
    "mediaplayer.infoLabel": "À propos de la lecture multimédia",
    "mediaplayer.info1":
      "Affiche ce que Windows signale comme étant en cours de lecture (p.\u00A0ex. Spotify ou un navigateur). Rien à configurer, et rien ne quitte ce PC.",
    "mediaplayer.info2":
      "Lorsque l'option est activée, l'écran passe à cette carte dès qu'une lecture démarre – même pendant l'alternance des sources, qui est alors mise en pause. Quand la lecture s'arrête, il revient au contenu précédent. Une source que vous choisissez vous-même reste affichée jusqu'à la lecture suivante.",
  },
  es: {
    "mode.mediaplayer": "Reproducción multimedia",
    "mediaplayer.priority": "Mostrar durante la reproducción multimedia",
    "mediaplayer.infoLabel": "Acerca de la reproducción multimedia",
    "mediaplayer.info1":
      "Muestra lo que Windows indica que se está reproduciendo (p.\u00A0ej., Spotify o un navegador). No hay nada que configurar y nada sale de este equipo.",
    "mediaplayer.info2":
      "Con la opción activada, la pantalla cambia a esta tarjeta en cuanto empieza una reproducción, incluso durante la rotación de fuentes, que queda en pausa mientras tanto. Cuando la reproducción termina, vuelve al contenido anterior. Una fuente que elijas tú se mantiene hasta la siguiente reproducción.",
  },
});
