/** The texts of the Pi-hole source in the four languages; the title of the source is `mode.pihole`. See docs/i18n.md. */

import { defineTexts } from "../../sourcekit/texts";

export const piholeTexts = defineTexts({
  en: {
    "mode.pihole": "Pi-hole",
    "pihole.urlLabel": "Pi-hole address",
    "pihole.urlInfoLabel": "About the Pi-hole address",
    "pihole.urlInfo":
      "The address of your Pi-hole (version 6 or newer) on your network, for example `pi.hole` or `192.168.1.2`. You can paste the address of the web interface (`http://192.168.1.2/admin/`) as is. If you leave out the protocol, `http://` is used; only use `https://` if the Pi-hole has a certificate this PC trusts. Self-signed certificates aren't supported.",
    "pihole.passwordInfoLabel": "About the password",
    "pihole.passwordInfo1":
      "The password of the Pi-hole web interface. An **application password**, generated on the Pi-hole's settings page, works too and is required if two-factor authentication is enabled. The app signs in once and only reads statistics; it signs out when another card is shown.",
    "pihole.passwordInfo2":
      "The password is encrypted and saved on this PC. Over HTTP it's sent unencrypted, so only use it on a network you trust.",
    "pihole.urlInvalid": "Enter the Pi-hole address, e.g. http://pi.hole or 192.168.1.2.",
    "pihole.passwordInvalid": "The password must be 1–256 characters long, with no control characters.",
    "pihole.passwordMissing":
      "Please enter the password of the Pi-hole web interface (or an application password).",
    "pihole.passwordDeleted": "The saved password was deleted.",
  },
  de: {
    "mode.pihole": "Pi-hole",
    "pihole.urlLabel": "Pi-hole-Adresse",
    "pihole.urlInfoLabel": "Info zur Pi-hole-Adresse",
    "pihole.urlInfo":
      "Die Adresse des Pi-holes (Version 6 oder neuer) im Netzwerk, zum Beispiel `pi.hole` oder `192.168.1.2`. Die Adresse der Weboberfläche (`http://192.168.1.2/admin/`) kann unverändert eingefügt werden. Ohne Protokollangabe wird `http://` verwendet; `https://` nur verwenden, wenn das Pi-hole ein Zertifikat hat, dem dieser PC vertraut. Selbstsignierte Zertifikate werden nicht unterstützt.",
    "pihole.passwordInfoLabel": "Info zum Passwort",
    "pihole.passwordInfo1":
      "Das Passwort der Pi-hole-Weboberfläche. Ein **App-Passwort** (application password), das auf der Einstellungsseite des Pi-holes erzeugt wird, funktioniert ebenfalls und ist bei aktiver Zwei-Faktor-Authentifizierung nötig. Die App meldet sich einmal an und liest nur Statistiken; sobald eine andere Karte angezeigt wird, meldet sie sich wieder ab.",
    "pihole.passwordInfo2":
      "Das Passwort wird verschlüsselt auf diesem PC gespeichert. Über http wird es unverschlüsselt gesendet, deshalb nur in einem vertrauenswürdigen Netzwerk verwenden.",
    "pihole.urlInvalid": "Die Pi-hole-Adresse eingeben, z. B. http://pi.hole oder 192.168.1.2.",
    "pihole.passwordInvalid":
      "Das Passwort muss 1 bis 256 Zeichen lang sein und darf keine Steuerzeichen enthalten.",
    "pihole.passwordMissing":
      "Bitte das Passwort der Pi-hole-Weboberfläche eingeben (oder ein App-Passwort).",
    "pihole.passwordDeleted": "Das gespeicherte Passwort wurde gelöscht.",
  },
  fr: {
    "mode.pihole": "Pi-hole",
    "pihole.urlLabel": "Adresse du Pi-hole",
    "pihole.urlInfoLabel": "À propos de l'adresse du Pi-hole",
    "pihole.urlInfo":
      "L'adresse de votre Pi-hole (version 6 ou ultérieure) sur votre réseau, par exemple `pi.hole` ou `192.168.1.2`. Vous pouvez coller telle quelle l'adresse de l'interface web (`http://192.168.1.2/admin/`). Sans protocole indiqué, `http://` est utilisé\u00A0; n'utilisez `https://` que si le Pi-hole possède un certificat auquel ce PC fait confiance. Les certificats auto-signés ne sont pas pris en charge.",
    "pihole.passwordInfoLabel": "À propos du mot de passe",
    "pihole.passwordInfo1":
      "Le mot de passe de l'interface web du Pi-hole. Un **mot de passe d'application** (app password), généré sur la page des paramètres du Pi-hole, fonctionne aussi et il est nécessaire si l'authentification à deux facteurs est activée. L'application se connecte une fois et lit uniquement les statistiques\u00A0; elle se déconnecte dès qu'une autre carte s'affiche.",
    "pihole.passwordInfo2":
      "Le mot de passe est chiffré et enregistré sur ce PC. En HTTP, il est envoyé sans chiffrement\u00A0: utilisez-le uniquement sur un réseau de confiance.",
    "pihole.urlInvalid": "Saisissez l'adresse du Pi-hole, p.\u00A0ex. http://pi.hole ou 192.168.1.2.",
    "pihole.passwordInvalid":
      "Le mot de passe doit comporter de 1 à 256\u00A0caractères, sans caractère de contrôle.",
    "pihole.passwordMissing":
      "Veuillez saisir le mot de passe de l'interface web du Pi-hole (ou un mot de passe d'application).",
    "pihole.passwordDeleted": "Le mot de passe enregistré a été supprimé.",
  },
  es: {
    "mode.pihole": "Pi-hole",
    "pihole.urlLabel": "Dirección de Pi-hole",
    "pihole.urlInfoLabel": "Acerca de la dirección de Pi-hole",
    "pihole.urlInfo":
      "La dirección de tu Pi-hole (versión 6 o posterior) en tu red, por ejemplo `pi.hole` o `192.168.1.2`. Puedes pegar tal cual la dirección de la interfaz web (`http://192.168.1.2/admin/`). Si no indicas el protocolo, se usa `http://`; usa `https://` solo si el Pi-hole tiene un certificado en el que este equipo confía. No se admiten certificados autofirmados.",
    "pihole.passwordInfoLabel": "Acerca de la contraseña",
    "pihole.passwordInfo1":
      "La contraseña de la interfaz web de Pi-hole. Una **contraseña de aplicación** (app password), generada en la página de configuración de Pi-hole, también funciona y es necesaria si la autenticación de dos factores está activada. La aplicación inicia sesión una vez y solo lee estadísticas; cierra la sesión en cuanto se muestra otra tarjeta.",
    "pihole.passwordInfo2":
      "La contraseña se guarda cifrada en este equipo. Por HTTP se envía sin cifrar, así que úsala solo en una red de confianza.",
    "pihole.urlInvalid": "Escribe la dirección de Pi-hole, p.\u00A0ej., http://pi.hole o 192.168.1.2.",
    "pihole.passwordInvalid": "La contraseña debe tener entre 1 y 256 caracteres, sin caracteres de control.",
    "pihole.passwordMissing":
      "Escribe la contraseña de la interfaz web de Pi-hole (o una contraseña de aplicación).",
    "pihole.passwordDeleted": "Se eliminó la contraseña guardada.",
  },
});
