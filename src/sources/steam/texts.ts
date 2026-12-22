/** The texts of the Steam source in the four languages; the title of the source is `mode.steam`. See docs/i18n.md. */

import { defineTexts } from "../../sourcekit/texts";

export const steamTexts = defineTexts({
  en: {
    "mode.steam": "Steam",
    "steam.idInfoLabel": "About the SteamID64",
    "steam.idInfo1": "Your account number: 17 digits, starting with `7656119`.",
    "steam.idInfo2":
      "In the Steam client, open **Settings > Interface** and turn on **Display Steam URL address bar when available**, then open your profile: the number is at the end of its address. If you've set a custom profile URL, the number isn't shown; the Steam mobile app shows it under **Account Details** (tap your profile icon).",
    "steam.keyLabel": "Web API key",
    "steam.keyInfoLabel": "About the Web API key",
    "steam.keyInfo1":
      "Your own key for the Steam Web API: sign in on the page linked below, enter any domain name (`localhost` is fine for private use) and accept the terms. The key has 32 characters. It's personal — don't share it with anyone.",
    "steam.keyInfo2":
      "Your Steam profile and its game details must be public to show games and playtime (Steam: your profile > **Edit Profile** > **Privacy Settings**).",
    "steam.keyCreate": "Create a Steam Web API key",
    "steam.keyDocs": "Steam Web API documentation",
    "steam.keyPlaceholder": "32 hex characters",
    "steam.idInvalid": "A SteamID64 has 17 digits (usually starting with 7656119).",
    "steam.keyInvalid": "An API key has 32 hexadecimal characters.",
    "steam.keyMissing": "Please enter a Web API key (steamcommunity.com/dev/apikey).",
  },
  de: {
    "mode.steam": "Steam",
    "steam.idInfoLabel": "Info zur SteamID64",
    "steam.idInfo1": "Ihre Kontonummer: 17 Ziffern, beginnend mit `7656119`.",
    "steam.idInfo2":
      "Im Steam-Client **Einstellungen > Oberfläche** öffnen und **Steam-URL-Adressleiste anzeigen, wenn verfügbar** einschalten, dann das eigene Profil öffnen: Die Nummer steht am Ende der Adresse. Bei einer benutzerdefinierten Profiladresse fehlt die Nummer; die Steam-App für Mobilgeräte zeigt sie unter **Kontodetails** an (auf das Profilsymbol tippen).",
    "steam.keyLabel": "Web-API-Schlüssel",
    "steam.keyInfoLabel": "Info zum Web-API-Schlüssel",
    "steam.keyInfo1":
      "Ihr eigener Schlüssel für die Steam Web API: Auf der Seite unten anmelden, einen beliebigen Domainnamen eingeben (für die private Nutzung genügt `localhost`) und die Bedingungen akzeptieren. Der Schlüssel hat 32 Zeichen. Er ist persönlich und darf nie weitergegeben werden.",
    "steam.keyInfo2":
      "Das Steam-Profil und die Spieldetails müssen öffentlich sein, damit Spiele und Spielzeit angezeigt werden können (Steam: Profil > **Profil bearbeiten** > **Datenschutzeinstellungen**).",
    "steam.keyCreate": "Steam-Web-API-Schlüssel erstellen",
    "steam.keyDocs": "Dokumentation der Steam Web API",
    "steam.keyPlaceholder": "32 Hexadezimalzeichen",
    "steam.idInvalid": "Eine SteamID64 besteht aus 17 Ziffern (meist beginnend mit 7656119).",
    "steam.keyInvalid": "Ein API-Schlüssel besteht aus 32 Hexadezimalzeichen.",
    "steam.keyMissing": "Bitte einen Web-API-Schlüssel eingeben (steamcommunity.com/dev/apikey).",
  },
  fr: {
    "mode.steam": "Steam",
    "steam.idInfoLabel": "À propos du SteamID64",
    "steam.idInfo1": "Le numéro de votre compte\u00A0: 17\u00A0chiffres, commençant par `7656119`.",
    "steam.idInfo2":
      "Dans le client Steam, ouvrez **Paramètres > Interface** et activez **Afficher la barre d'adresse URL Steam lorsqu'elle est disponible**, puis ouvrez votre profil\u00A0: le numéro se trouve à la fin de son adresse. Si vous avez défini une URL de profil personnalisée, le numéro n'apparaît pas\u00A0; l'application mobile Steam l'affiche sous **Détails du compte** (touchez l'icône de votre profil).",
    "steam.keyLabel": "Clé API Web",
    "steam.keyInfoLabel": "À propos de la clé API Web",
    "steam.keyInfo1":
      "Votre propre clé pour la Steam Web API\u00A0: connectez-vous sur la page ci-dessous, saisissez un nom de domaine quelconque (`localhost` suffit pour un usage privé) et acceptez les conditions. La clé comporte 32\u00A0caractères. Elle est personnelle\u00A0: ne la communiquez à personne.",
    "steam.keyInfo2":
      "Votre profil Steam et les détails de vos jeux doivent être publics pour que les jeux et le temps de jeu s'affichent (Steam\u00A0: votre profil > **Modifier le profil** > **Paramètres de confidentialité**).",
    "steam.keyCreate": "Créer une clé API Web Steam",
    "steam.keyDocs": "Documentation de la Steam Web API",
    "steam.keyPlaceholder": "32 caractères hexadécimaux",
    "steam.idInvalid": "Un SteamID64 comporte 17\u00A0chiffres (il commence généralement par 7656119).",
    "steam.keyInvalid": "Une clé API comporte 32\u00A0caractères hexadécimaux.",
    "steam.keyMissing": "Veuillez saisir une clé API Web (steamcommunity.com/dev/apikey).",
  },
  es: {
    "mode.steam": "Steam",
    "steam.idInfoLabel": "Acerca del SteamID64",
    "steam.idInfo1": "El número de tu cuenta: 17 dígitos que empiezan por `7656119`.",
    "steam.idInfo2":
      "En el cliente de Steam, abre **Parámetros > Interfaz** y activa **Mostrar la barra de direcciones URL de Steam cuando esté disponible**; luego abre tu perfil: el número está al final de su dirección. Si usas una URL de perfil personalizada, el número no aparece; la aplicación móvil de Steam lo muestra en **Detalles de la cuenta** (toca el icono de tu perfil).",
    "steam.keyLabel": "Clave de API web",
    "steam.keyInfoLabel": "Acerca de la clave de API web",
    "steam.keyInfo1":
      "Tu propia clave para la Steam Web API: inicia sesión en la página de abajo, escribe cualquier nombre de dominio (`localhost` basta para uso privado) y acepta las condiciones. La clave tiene 32 caracteres. Es personal: no la compartas con nadie.",
    "steam.keyInfo2":
      "Tu perfil de Steam y los detalles de tus juegos deben ser públicos para que se muestren los juegos y el tiempo de juego (Steam: tu perfil > **Editar perfil** > **Configuración de privacidad**).",
    "steam.keyCreate": "Crear una clave de API web de Steam",
    "steam.keyDocs": "Documentación de la Steam Web API",
    "steam.keyPlaceholder": "32 caracteres hexadecimales",
    "steam.idInvalid": "Un SteamID64 tiene 17 dígitos (normalmente empieza por 7656119).",
    "steam.keyInvalid": "Una clave de API tiene 32 caracteres hexadecimales.",
    "steam.keyMissing": "Escribe una clave de API web (steamcommunity.com/dev/apikey).",
  },
});
