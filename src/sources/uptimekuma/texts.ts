/** The texts of the Uptime Kuma source in the four languages; the title of the source is `mode.uptimekuma`. See docs/i18n.md. */

import { defineTexts } from "../../sourcekit/texts";

// The menu names in the guide are those of Uptime Kuma 2 in the same language.
export const uptimekumaTexts = defineTexts({
  en: {
    "mode.uptimekuma": "Uptime Kuma",
    "uptimekuma.urlLabel": "Status page address",
    "uptimekuma.urlInfoLabel": "How to set up the status page",
    "uptimekuma.urlInfo1": "The card shows the monitors of a status page. Create one in Uptime Kuma first:",
    "uptimekuma.urlInfo2": "1. Open **Status Pages** and click **New Status Page**.",
    "uptimekuma.urlInfo3": "2. Enter a name and a slug, for example `home`, and click **Next**.",
    "uptimekuma.urlInfo4":
      "3. Click **Add Group**, then pick every monitor for the display under **Add a monitor**.",
    "uptimekuma.urlInfo5": "4. Click **Save**.",
    "uptimekuma.urlInfo6":
      "5. Copy the address of the page from the browser and paste it here, for example `http://192.168.1.10:3001/status/home`.",
    "uptimekuma.urlInfo7":
      "No login is needed: anyone who can reach Uptime Kuma can open the status page. Monitors you add later appear after about a minute. Self-signed certificates aren't supported.",
    "uptimekuma.urlInvalid": "Enter the address of a status page, e.g. http://192.168.1.10:3001/status/home.",
  },
  de: {
    "mode.uptimekuma": "Uptime Kuma",
    "uptimekuma.urlLabel": "Adresse der Statusseite",
    "uptimekuma.urlInfoLabel": "Statusseite einrichten",
    "uptimekuma.urlInfo1":
      "Die Karte zeigt die Monitore einer Statusseite. Diese zuerst in Uptime Kuma anlegen:",
    "uptimekuma.urlInfo2": "1. **Statusseiten** öffnen und auf **Neue Statusseite** klicken.",
    "uptimekuma.urlInfo3":
      "2. Einen Namen und einen Slug eingeben, zum Beispiel `home`, und auf **Weiter** klicken.",
    "uptimekuma.urlInfo4":
      "3. Auf **Gruppe hinzufügen** klicken, dann unter **Monitor hinzufügen** alle Monitore für das Display auswählen.",
    "uptimekuma.urlInfo5": "4. Auf **Speichern** klicken.",
    "uptimekuma.urlInfo6":
      "5. Die Adresse der Seite aus dem Browser kopieren und hier einfügen, zum Beispiel `http://192.168.1.10:3001/status/home`.",
    "uptimekuma.urlInfo7":
      "Eine Anmeldung ist nicht nötig: Wer Uptime Kuma erreicht, kann die Statusseite öffnen. Später hinzugefügte Monitore erscheinen nach etwa einer Minute. Selbstsignierte Zertifikate werden nicht unterstützt.",
    "uptimekuma.urlInvalid":
      "Die Adresse einer Statusseite eingeben, z. B. http://192.168.1.10:3001/status/home.",
  },
  fr: {
    "mode.uptimekuma": "Uptime Kuma",
    "uptimekuma.urlLabel": "Adresse de la page de statut",
    "uptimekuma.urlInfoLabel": "Configurer la page de statut",
    "uptimekuma.urlInfo1":
      "La carte affiche les sondes d'une page de statut. Créez-en d'abord une dans Uptime Kuma\u00A0:",
    "uptimekuma.urlInfo2": "1. Ouvrez **Pages de statut** et cliquez sur **Nouvelle page de statut**.",
    "uptimekuma.urlInfo3":
      "2. Saisissez un nom et un chemin, par exemple `home`, puis cliquez sur **Continuer**.",
    "uptimekuma.urlInfo4":
      "3. Cliquez sur **Ajouter un groupe**, puis choisissez sous **Ajouter une sonde** toutes les sondes à afficher sur l'écran.",
    "uptimekuma.urlInfo5": "4. Cliquez sur **Sauvegarder**.",
    "uptimekuma.urlInfo6":
      "5. Copiez l'adresse de la page dans le navigateur et collez-la ici, par exemple `http://192.168.1.10:3001/status/home`.",
    "uptimekuma.urlInfo7":
      "Aucune connexion à un compte n'est nécessaire\u00A0: toute personne qui peut joindre Uptime Kuma peut ouvrir la page de statut. Les sondes ajoutées plus tard apparaissent au bout d'une minute environ. Les certificats auto-signés ne sont pas pris en charge.",
    "uptimekuma.urlInvalid":
      "Saisissez l'adresse d'une page de statut, par exemple http://192.168.1.10:3001/status/home.",
  },
  es: {
    "mode.uptimekuma": "Uptime Kuma",
    "uptimekuma.urlLabel": "Dirección de la página de estado",
    "uptimekuma.urlInfoLabel": "Cómo configurar la página de estado",
    "uptimekuma.urlInfo1":
      "La tarjeta muestra los monitores de una página de estado. Primero crea una en Uptime Kuma:",
    "uptimekuma.urlInfo2": "1. Abre **Páginas de estado** y haz clic en **Nueva Página de Estado**.",
    "uptimekuma.urlInfo3": "2. Escribe un nombre y un slug, por ejemplo `home`, y haz clic en **Siguiente**.",
    "uptimekuma.urlInfo4":
      "3. Haz clic en **Agregar grupo** y elige en **Agregar un monitor** todos los monitores para la pantalla.",
    "uptimekuma.urlInfo5": "4. Haz clic en **Guardar**.",
    "uptimekuma.urlInfo6":
      "5. Copia la dirección de la página del navegador y pégala aquí, por ejemplo `http://192.168.1.10:3001/status/home`.",
    "uptimekuma.urlInfo7":
      "No hace falta iniciar sesión: cualquiera que pueda acceder a Uptime Kuma puede abrir la página de estado. Los monitores que agregues después aparecen al cabo de un minuto aproximadamente. No se admiten certificados autofirmados.",
    "uptimekuma.urlInvalid":
      "Escribe la dirección de una página de estado, p.\u00A0ej., http://192.168.1.10:3001/status/home.",
  },
});
