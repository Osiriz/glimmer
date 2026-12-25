/** The texts of the AdGuard Home source in the four languages; the title of the source is `mode.adguardhome`. See docs/i18n.md. */

import { defineTexts } from "../../sourcekit/texts";

export const adguardhomeTexts = defineTexts({
  en: {
    "mode.adguardhome": "AdGuard Home",
    "adguardhome.urlLabel": "AdGuard Home address",
    "adguardhome.urlInfoLabel": "About the AdGuard Home address",
    "adguardhome.urlInfo":
      "The address of the AdGuard Home web interface on your network, for example `192.168.1.2`, or `192.168.1.2:3000` if it uses its own port. You can paste the address from the browser as is. If you leave out the protocol, `http://` is used; only use `https://` if AdGuard Home has a certificate this PC trusts. Self-signed certificates aren't supported.",
    "adguardhome.userLabel": "Username (optional)",
    "adguardhome.userPlaceholder": "only if login is enabled",
    "adguardhome.loginInfoLabel": "About the login",
    "adguardhome.loginInfo1":
      "The username and password of the AdGuard Home web interface. If it opens without a login, leave both fields blank. The app only reads statistics and whether protection is on; it never changes anything.",
    "adguardhome.loginInfo2":
      "The password is encrypted and saved on this PC. Over HTTP it's sent unencrypted, so only use a login on a network you trust.",
    "adguardhome.urlInvalid": "Enter the AdGuard Home address, e.g. 192.168.1.2 or http://192.168.1.2:3000.",
    "adguardhome.userInvalid": "Enter the username of the web interface (no colons).",
    "adguardhome.passwordInvalid": "Enter the password of the web interface (up to 256 characters).",
  },
  de: {
    "mode.adguardhome": "AdGuard Home",
    "adguardhome.urlLabel": "AdGuard-Home-Adresse",
    "adguardhome.urlInfoLabel": "Info zur AdGuard-Home-Adresse",
    "adguardhome.urlInfo":
      "Die Adresse der Weboberfläche von AdGuard Home im Netzwerk, zum Beispiel `192.168.1.2` oder `192.168.1.2:3000`, wenn sie einen eigenen Port hat. Die Adresse aus dem Browser kann unverändert eingefügt werden. Ohne Protokollangabe wird `http://` verwendet; `https://` nur verwenden, wenn AdGuard Home ein Zertifikat hat, dem dieser PC vertraut. Selbstsignierte Zertifikate werden nicht unterstützt.",
    "adguardhome.userLabel": "Benutzername (optional)",
    "adguardhome.userPlaceholder": "nur bei aktiver Anmeldung",
    "adguardhome.loginInfoLabel": "Info zur Anmeldung",
    "adguardhome.loginInfo1":
      "Benutzername und Passwort der Weboberfläche von AdGuard Home. Öffnet sie sich ohne Anmeldung, beide Felder leer lassen. Die App liest nur die Statistik und ob der Schutz aktiv ist; sie ändert nie etwas.",
    "adguardhome.loginInfo2":
      "Das Passwort wird verschlüsselt auf diesem PC gespeichert. Über http wird es unverschlüsselt gesendet, deshalb eine Anmeldung nur in einem vertrauenswürdigen Netzwerk verwenden.",
    "adguardhome.urlInvalid":
      "Die AdGuard-Home-Adresse eingeben, z. B. 192.168.1.2 oder http://192.168.1.2:3000.",
    "adguardhome.userInvalid": "Den Benutzernamen der Weboberfläche eingeben (ohne Doppelpunkt).",
    "adguardhome.passwordInvalid": "Das Passwort der Weboberfläche eingeben (höchstens 256 Zeichen).",
  },
  fr: {
    "mode.adguardhome": "AdGuard Home",
    "adguardhome.urlLabel": "Adresse d'AdGuard Home",
    "adguardhome.urlInfoLabel": "À propos de l'adresse d'AdGuard Home",
    "adguardhome.urlInfo":
      "L'adresse de l'interface web d'AdGuard Home sur votre réseau, par exemple `192.168.1.2`, ou `192.168.1.2:3000` si elle utilise son propre port. Vous pouvez coller telle quelle l'adresse du navigateur. Sans protocole indiqué, `http://` est utilisé\u00A0; n'utilisez `https://` que si AdGuard Home possède un certificat auquel ce PC fait confiance. Les certificats auto-signés ne sont pas pris en charge.",
    "adguardhome.userLabel": "Nom d'utilisateur (facultatif)",
    "adguardhome.userPlaceholder": "seulement si l'authentification est activée",
    "adguardhome.loginInfoLabel": "À propos de l'authentification",
    "adguardhome.loginInfo1":
      "Le nom d'utilisateur et le mot de passe de l'interface web d'AdGuard Home. Si elle s'ouvre sans authentification, laissez les deux champs vides. L'application lit uniquement les statistiques et l'état de la protection\u00A0; elle ne modifie jamais rien.",
    "adguardhome.loginInfo2":
      "Le mot de passe est chiffré et enregistré sur ce PC. En HTTP, il est envoyé sans chiffrement\u00A0: n'utilisez l'authentification que sur un réseau de confiance.",
    "adguardhome.urlInvalid":
      "Saisissez l'adresse d'AdGuard Home, p.\u00A0ex. 192.168.1.2 ou http://192.168.1.2:3000.",
    "adguardhome.userInvalid": "Saisissez le nom d'utilisateur de l'interface web (sans deux-points).",
    "adguardhome.passwordInvalid":
      "Saisissez le mot de passe de l'interface web (256\u00A0caractères au maximum).",
  },
  es: {
    "mode.adguardhome": "AdGuard Home",
    "adguardhome.urlLabel": "Dirección de AdGuard Home",
    "adguardhome.urlInfoLabel": "Acerca de la dirección de AdGuard Home",
    "adguardhome.urlInfo":
      "La dirección de la interfaz web de AdGuard Home en tu red, por ejemplo `192.168.1.2`, o `192.168.1.2:3000` si usa su propio puerto. Puedes pegar tal cual la dirección del navegador. Si no indicas el protocolo, se usa `http://`; usa `https://` solo si AdGuard Home tiene un certificado en el que este equipo confía. No se admiten certificados autofirmados.",
    "adguardhome.userLabel": "Nombre de usuario (opcional)",
    "adguardhome.userPlaceholder": "solo si la autenticación está activada",
    "adguardhome.loginInfoLabel": "Acerca de la autenticación",
    "adguardhome.loginInfo1":
      "El nombre de usuario y la contraseña de la interfaz web de AdGuard Home. Si se abre sin autenticación, deja ambos campos vacíos. La aplicación solo lee las estadísticas y si la protección está activada; nunca cambia nada.",
    "adguardhome.loginInfo2":
      "La contraseña se guarda cifrada en este equipo. Por HTTP se envía sin cifrar, así que usa la autenticación solo en una red de confianza.",
    "adguardhome.urlInvalid":
      "Escribe la dirección de AdGuard Home, p.\u00A0ej., 192.168.1.2 o http://192.168.1.2:3000.",
    "adguardhome.userInvalid": "Escribe el nombre de usuario de la interfaz web (sin dos puntos).",
    "adguardhome.passwordInvalid": "Escribe la contraseña de la interfaz web (256 caracteres como máximo).",
  },
});
