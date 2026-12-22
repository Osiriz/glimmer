/** The texts of the Unraid source in the four languages; the title of the source is `mode.unraid`. See docs/i18n.md. */

import { defineTexts } from "../../sourcekit/texts";

export const unraidTexts = defineTexts({
  en: {
    "mode.unraid": "Unraid",
    "unraid.urlLabel": "Server address",
    "unraid.urlInfoLabel": "About the server address",
    "unraid.urlInfo":
      "The address of your Unraid server on your network, for example `tower.local` or `192.168.1.10`. If you leave out the protocol, `http://` is used; use `https://` if the server has a certificate this PC trusts. Self-signed certificates aren't supported.",
    "unraid.keyInfoLabel": "About the API key",
    "unraid.keyInfo1":
      'A read-only key (role **VIEWER**) is enough. Create it in Unraid under **Settings > Management Access > API Keys**, or in a terminal on the server: `unraid-api apikey --create --name "turing-screen" --roles VIEWER`',
    "unraid.keyInfo2":
      "The Unraid API is built into Unraid 7.2 and later; older versions need the Unraid API plugin.",
    "unraid.keyInfo3":
      "The key is encrypted and saved on this PC. Over HTTP it's sent unencrypted, so only use it on a network you trust.",
    "unraid.urlInvalid": "Enter the server address, e.g. http://tower.local or 192.168.1.10.",
    "unraid.keyInvalid": "An API key must be 8–256 printable characters long, with no spaces.",
    "unraid.keyMissing":
      "Please enter an API key (Unraid: Settings > Management Access > API Keys, role VIEWER).",
  },
  de: {
    "mode.unraid": "Unraid",
    "unraid.urlLabel": "Serveradresse",
    "unraid.urlInfoLabel": "Info zur Serveradresse",
    "unraid.urlInfo":
      "Die Adresse des Unraid-Servers im Netzwerk, zum Beispiel `tower.local` oder `192.168.1.10`. Ohne Protokollangabe wird `http://` verwendet; `https://` verwenden, wenn der Server ein Zertifikat hat, dem dieser PC vertraut. Selbstsignierte Zertifikate werden nicht unterstützt.",
    "unraid.keyInfoLabel": "Info zum API-Schlüssel",
    "unraid.keyInfo1":
      'Ein Schlüssel mit reinem Lesezugriff (Rolle **VIEWER**) genügt. Er wird in Unraid unter **Settings > Management Access > API Keys** erstellt oder in einem Terminal auf dem Server: `unraid-api apikey --create --name "turing-screen" --roles VIEWER`',
    "unraid.keyInfo2":
      "Die Unraid-API ist ab Unraid 7.2 integriert; ältere Versionen benötigen das Unraid-API-Plugin.",
    "unraid.keyInfo3":
      "Der Schlüssel wird verschlüsselt auf diesem PC gespeichert. Über http wird er unverschlüsselt gesendet, deshalb nur in einem vertrauenswürdigen Netzwerk verwenden.",
    "unraid.urlInvalid": "Die Serveradresse eingeben, z. B. http://tower.local oder 192.168.1.10.",
    "unraid.keyInvalid": "Ein API-Schlüssel besteht aus 8 bis 256 sichtbaren Zeichen ohne Leerzeichen.",
    "unraid.keyMissing":
      "Bitte einen API-Schlüssel eingeben (Unraid: Settings > Management Access > API Keys, Rolle VIEWER).",
  },
  fr: {
    "mode.unraid": "Unraid",
    "unraid.urlLabel": "Adresse du serveur",
    "unraid.urlInfoLabel": "À propos de l'adresse du serveur",
    "unraid.urlInfo":
      "L'adresse de votre serveur Unraid sur votre réseau, par exemple `tower.local` ou `192.168.1.10`. Sans protocole indiqué, `http://` est utilisé\u00A0; utilisez `https://` si le serveur possède un certificat auquel ce PC fait confiance. Les certificats auto-signés ne sont pas pris en charge.",
    "unraid.keyInfoLabel": "À propos de la clé API",
    "unraid.keyInfo1":
      'Une clé en lecture seule (rôle **VIEWER**) suffit. Créez-la dans Unraid sous **Settings > Management Access > API Keys**, ou dans un terminal sur le serveur\u00A0: `unraid-api apikey --create --name "turing-screen" --roles VIEWER`',
    "unraid.keyInfo2":
      "L'API Unraid est intégrée à partir d'Unraid 7.2\u00A0; les versions antérieures nécessitent le plugin Unraid API.",
    "unraid.keyInfo3":
      "La clé est chiffrée et enregistrée sur ce PC. En HTTP, elle est envoyée sans chiffrement\u00A0: utilisez-la uniquement sur un réseau de confiance.",
    "unraid.urlInvalid": "Saisissez l'adresse du serveur, p.\u00A0ex. http://tower.local ou 192.168.1.10.",
    "unraid.keyInvalid": "Une clé API comporte de 8 à 256\u00A0caractères imprimables, sans espace.",
    "unraid.keyMissing":
      "Veuillez saisir une clé API (Unraid\u00A0: Settings > Management Access > API Keys, rôle VIEWER).",
  },
  es: {
    "mode.unraid": "Unraid",
    "unraid.urlLabel": "Dirección del servidor",
    "unraid.urlInfoLabel": "Acerca de la dirección del servidor",
    "unraid.urlInfo":
      "La dirección de tu servidor Unraid en tu red, por ejemplo `tower.local` o `192.168.1.10`. Si no indicas el protocolo, se usa `http://`; usa `https://` si el servidor tiene un certificado en el que este equipo confía. No se admiten certificados autofirmados.",
    "unraid.keyInfoLabel": "Acerca de la clave de API",
    "unraid.keyInfo1":
      'Basta con una clave de solo lectura (rol **VIEWER**). Créala en Unraid en **Settings > Management Access > API Keys** o en un terminal del servidor: `unraid-api apikey --create --name "turing-screen" --roles VIEWER`',
    "unraid.keyInfo2":
      "La API de Unraid viene integrada a partir de Unraid 7.2; las versiones anteriores necesitan el plugin Unraid API.",
    "unraid.keyInfo3":
      "La clave se guarda cifrada en este equipo. Por HTTP se envía sin cifrar, así que úsala solo en una red de confianza.",
    "unraid.urlInvalid": "Escribe la dirección del servidor, p.\u00A0ej., http://tower.local o 192.168.1.10.",
    "unraid.keyInvalid": "Una clave de API tiene de 8 a 256 caracteres imprimibles, sin espacios.",
    "unraid.keyMissing":
      "Escribe una clave de API (Unraid: Settings > Management Access > API Keys, rol VIEWER).",
  },
});
