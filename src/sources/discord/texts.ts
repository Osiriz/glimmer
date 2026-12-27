/** The texts of the Discord source in the four languages; the title of the source is `mode.discord`. See docs/i18n.md. */

import { defineTexts } from "../../sourcekit/texts";

export const discordTexts = defineTexts({
  en: {
    "mode.discord": "Discord",
    "discord.tokenInfoLabel": "About the bot token",
    "discord.tokenInfo1":
      "Your own bot can see a server's members, but not your friends list. Create one in the Developer Portal: **New Application**, then on the **Bot** page click **Reset Token** and copy the token. It's personal — don't share it with anyone.",
    "discord.tokenInfo2":
      "On the same page, turn on **Presence Intent** and **Server Members Intent**, and **Message Content Intent** if the card should show a channel's latest message.",
    "discord.tokenInfo3":
      "A private bot needs **Installation** › **Install Link** set to **None**. Invite the bot to your server: **OAuth2** page, **URL Generator**, scope **bot**, permissions **View Channels** and **Read Message History**; open the generated URL and pick the server (you need the **Manage Server** permission there).",
    "discord.portal": "Discord Developer Portal",
    "discord.server": "Server",
    "discord.newestFrom": "Latest message from",
    "discord.noServer": "Pick a server",
    "discord.noChannel": "No channel",
    "discord.savedServer": "Saved server",
    "discord.savedChannel": "Saved channel",
    "discord.noToken": "Please enter the bot token first.",
    "discord.unauthorized": "Discord rejected the bot token. Check it in the Developer Portal.",
    "discord.notFound": "The bot can't access this server. Try inviting it again.",
    "discord.rateLimited": "Too many requests to Discord. Try again in a moment.",
    "discord.unreachable": "Couldn't reach Discord. Check your connection.",
    "discord.error": "Discord returned an unexpected response. Try again.",
    "discord.noServers": "The bot isn't on any server yet. Invite it first.",
    "discord.tokenInvalid": "A bot token has three parts separated by dots.",
    "discord.tokenMissing": "Please enter the bot token (Developer Portal → your app → Bot).",
    "discord.pickServerFirst": "Pick a server first.",
    "discord.tokenDeleted": "The saved bot token was deleted.",
  },
  de: {
    "mode.discord": "Discord",
    "discord.tokenInfoLabel": "Info zum Bot-Token",
    "discord.tokenInfo1":
      "Ein eigener Bot sieht die Mitglieder eines Servers, die Freundesliste aber nicht. Einen Bot im Developer Portal erstellen: **New Application**, dann auf der Seite **Bot** auf **Reset Token** klicken und das Token kopieren. Es ist persönlich und darf nie weitergegeben werden.",
    "discord.tokenInfo2":
      "Auf derselben Seite **Presence Intent** und **Server Members Intent** einschalten, außerdem **Message Content Intent**, wenn die Karte die neueste Nachricht eines Kanals zeigen soll.",
    "discord.tokenInfo3":
      "Bei einem privaten Bot muss **Installation** › **Install Link** auf **None** stehen. Den Bot auf den eigenen Server einladen: Seite **OAuth2**, **URL Generator**, Scope **bot**, Berechtigungen **View Channels** und **Read Message History**; die erzeugte Adresse öffnen und den Server auswählen (dafür ist dort die Berechtigung **Manage Server** nötig).",
    "discord.portal": "Discord Developer Portal",
    "discord.server": "Server",
    "discord.newestFrom": "Neueste Nachricht aus",
    "discord.noServer": "Server auswählen",
    "discord.noChannel": "Kein Kanal",
    "discord.savedServer": "Gespeicherter Server",
    "discord.savedChannel": "Gespeicherter Kanal",
    "discord.noToken": "Bitte zuerst das Bot-Token eingeben.",
    "discord.unauthorized":
      "Discord hat das Bot-Token abgelehnt. Bitte das Token im Developer Portal prüfen.",
    "discord.notFound": "Der Bot hat keinen Zugriff auf diesen Server. Bitte den Bot erneut einladen.",
    "discord.rateLimited": "Zu viele Anfragen an Discord. Bitte gleich noch einmal versuchen.",
    "discord.unreachable": "Discord ist nicht erreichbar. Die Internetverbindung prüfen.",
    "discord.error": "Discord hat unerwartet geantwortet. Erneut versuchen.",
    "discord.noServers": "Der Bot ist noch auf keinem Server. Bitte den Bot zuerst einladen.",
    "discord.tokenInvalid": "Ein Bot-Token besteht aus drei durch Punkte getrennten Teilen.",
    "discord.tokenMissing": "Bitte das Bot-Token eingeben (Developer Portal → eigene App → Bot).",
    "discord.pickServerFirst": "Bitte zuerst einen Server auswählen.",
    "discord.tokenDeleted": "Das gespeicherte Bot-Token wurde gelöscht.",
  },
  fr: {
    "mode.discord": "Discord",
    "discord.tokenInfoLabel": "À propos du jeton du bot",
    "discord.tokenInfo1":
      "Votre propre bot peut voir les membres d'un serveur, mais pas votre liste d'amis. Créez-en un dans le Developer Portal\u00A0: **New Application**, puis, sur la page **Bot**, cliquez sur **Reset Token** et copiez le jeton. Il est personnel\u00A0: ne le communiquez à personne.",
    "discord.tokenInfo2":
      "Sur la même page, activez **Presence Intent** et **Server Members Intent**, ainsi que **Message Content Intent** si la carte doit afficher le dernier message d'un salon.",
    "discord.tokenInfo3":
      "Pour un bot privé, **Installation** › **Install Link** doit être réglé sur **None**. Invitez le bot sur votre serveur\u00A0: page **OAuth2**, **URL Generator**, scope **bot**, autorisations **View Channels** et **Read Message History**\u00A0; ouvrez l'URL générée et choisissez le serveur (il vous faut pour cela l'autorisation **Manage Server** sur ce serveur).",
    "discord.portal": "Discord Developer Portal",
    "discord.server": "Serveur",
    "discord.newestFrom": "Dernier message du salon",
    "discord.noServer": "Choisir un serveur",
    "discord.noChannel": "Aucun salon",
    "discord.savedServer": "Serveur enregistré",
    "discord.savedChannel": "Salon enregistré",
    "discord.noToken": "Veuillez d'abord saisir le jeton du bot.",
    "discord.unauthorized": "Discord a refusé le jeton du bot. Vérifiez-le dans le Developer Portal.",
    "discord.notFound": "Le bot n'a pas accès à ce serveur. Invitez-le à nouveau.",
    "discord.rateLimited": "Trop de requêtes envoyées à Discord. Réessayez dans un instant.",
    "discord.unreachable": "Impossible de joindre Discord. Vérifiez votre connexion.",
    "discord.error": "Discord a renvoyé une réponse inattendue. Réessayez.",
    "discord.noServers": "Le bot n'est encore sur aucun serveur. Invitez-le d'abord.",
    "discord.tokenInvalid": "Un jeton de bot se compose de trois parties séparées par des points.",
    "discord.tokenMissing": "Veuillez saisir le jeton du bot (Developer Portal → votre application → Bot).",
    "discord.pickServerFirst": "Choisissez d'abord un serveur.",
    "discord.tokenDeleted": "Le jeton du bot enregistré a été supprimé.",
  },
  es: {
    "mode.discord": "Discord",
    "discord.tokenInfoLabel": "Acerca del token del bot",
    "discord.tokenInfo1":
      "Tu propio bot puede ver los miembros de un servidor, pero no tu lista de amigos. Crea uno en el Developer Portal: **New Application**; luego, en la página **Bot**, haz clic en **Reset Token** y copia el token. Es personal: no lo compartas con nadie.",
    "discord.tokenInfo2":
      "En la misma página, activa **Presence Intent** y **Server Members Intent**, y también **Message Content Intent** si la tarjeta debe mostrar el último mensaje de un canal.",
    "discord.tokenInfo3":
      "Un bot privado necesita que **Installation** › **Install Link** esté en **None**. Invita al bot a tu servidor: página **OAuth2**, **URL Generator**, scope **bot**, permisos **View Channels** y **Read Message History**; abre la URL generada y elige el servidor (para ello necesitas el permiso **Manage Server** en ese servidor).",
    "discord.portal": "Discord Developer Portal",
    "discord.server": "Servidor",
    "discord.newestFrom": "Último mensaje del canal",
    "discord.noServer": "Elige un servidor",
    "discord.noChannel": "Ningún canal",
    "discord.savedServer": "Servidor guardado",
    "discord.savedChannel": "Canal guardado",
    "discord.noToken": "Primero escribe el token del bot.",
    "discord.unauthorized": "Discord rechazó el token del bot. Compruébalo en el Developer Portal.",
    "discord.notFound": "El bot no tiene acceso a este servidor. Vuelve a invitarlo.",
    "discord.rateLimited": "Demasiadas solicitudes a Discord. Vuelve a intentarlo en un momento.",
    "discord.unreachable": "No se pudo conectar con Discord. Comprueba tu conexión.",
    "discord.error": "Discord devolvió una respuesta inesperada. Vuelve a intentarlo.",
    "discord.noServers": "El bot aún no está en ningún servidor. Invítalo primero.",
    "discord.tokenInvalid": "Un token de bot tiene tres partes separadas por puntos.",
    "discord.tokenMissing": "Escribe el token del bot (Developer Portal → tu aplicación → Bot).",
    "discord.pickServerFirst": "Primero elige un servidor.",
    "discord.tokenDeleted": "Se eliminó el token guardado del bot.",
  },
});
