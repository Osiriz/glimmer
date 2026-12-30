/** The texts of the LibreHardwareMonitor source in the four languages; the title of the source is `mode.lhm`. See docs/i18n.md. */

import { defineTexts } from "../../sourcekit/texts";

export const lhmTexts = defineTexts({
  en: {
    "mode.lhm": "LibreHardwareMonitor",
    "lhm.hostLabel": "Host / IP",
    "lhm.hostInfoLabel": "About host and port",
    "lhm.port": "Port",
    "lhm.hostInfo1":
      "The PC that runs LibreHardwareMonitor: `localhost` for this PC, or the address of another PC on your network. Sensor data is read from `http://<host>:<port>/data.json`.",
    "lhm.hostInfo2":
      "In LibreHardwareMonitor, open **Options > Remote Web Server**, turn on **Run** and note the port shown there (default `8085`). An `https://` address only works through a reverse proxy; LibreHardwareMonitor itself only serves plain HTTP.",
    "lhm.github": "LibreHardwareMonitor on GitHub",
    "lhm.userLabel": "Username (optional)",
    "lhm.loginInfoLabel": "About the login",
    "lhm.loginInfo1":
      "Only needed if the web server is password-protected: in LibreHardwareMonitor, open **Options > Remote Web Server > Authentication**. Otherwise, leave both fields blank.",
    "lhm.loginInfo2":
      "The password is encrypted and saved on this PC. Over HTTP it's sent unencrypted, so only use a login on a network you trust.",
    "lhm.userPlaceholder": "only if login is enabled",
    "lhm.cards": "Cards",
    "lhm.cardsInfoLabel": "About the cards",
    "lhm.cardsInfo1":
      "Drag up to four cards from the lower box into the upper one; their order there is the order on the display. Drag to reorder (or use Alt + arrow keys); drag a card back down or press Delete to remove it. At least one card must remain.",
    "lhm.cardsInfo2": "With fewer cards, each one is taller and shows more.",
    "lhm.cardsPool": "Available cards",
    "lhm.cardsEmpty": "Drop cards here",
    "lhm.cardRemove": "Remove {name} from the display",
    "lhm.roundHint":
      "Round displays have a fixed layout: CPU, GPU and RAM. Choose only the CPU or only the GPU card to see it alone.",
    "lhm.history": "Show history graphs",
    "lhm.portInvalid": "Enter a port between 1 and 65535 (default 8085).",
    "lhm.hostInvalid": "Enter a hostname or IP address, e.g. localhost or 192.168.1.20.",
    "lhm.userInvalid": "Enter the web server username (no colons).",
    "lhm.passwordMissing": "Enter the web server password.",
    "lhm.card.cpu": "CPU",
    "lhm.card.gpu": "GPU",
    "lhm.card.ram": "RAM",
    "lhm.card.drives": "Drives",
    "lhm.card.network": "Network",
  },
  de: {
    "mode.lhm": "LibreHardwareMonitor",
    "lhm.hostLabel": "Host / IP",
    "lhm.hostInfoLabel": "Info zu Host und Port",
    "lhm.port": "Port",
    "lhm.hostInfo1":
      "Der PC, auf dem LibreHardwareMonitor läuft: `localhost` für diesen PC oder die Adresse eines anderen PCs im Netzwerk. Die Sensoren werden von `http://<Host>:<Port>/data.json` gelesen.",
    "lhm.hostInfo2":
      "In LibreHardwareMonitor **Options > Remote Web Server** öffnen, **Run** einschalten und dort den Port ablesen (Standard `8085`). Eine `https://`-Adresse funktioniert nur über einen Reverse-Proxy; LibreHardwareMonitor selbst unterstützt nur unverschlüsseltes HTTP.",
    "lhm.github": "LibreHardwareMonitor auf GitHub",
    "lhm.userLabel": "Benutzername (optional)",
    "lhm.loginInfoLabel": "Info zur Anmeldung",
    "lhm.loginInfo1":
      "Nur nötig, wenn der Webserver mit einer Anmeldung geschützt ist: In LibreHardwareMonitor **Options > Remote Web Server > Authentication** öffnen. Andernfalls beide Felder leer lassen.",
    "lhm.loginInfo2":
      "Das Passwort wird verschlüsselt auf diesem PC gespeichert. Über HTTP wird es unverschlüsselt gesendet, deshalb eine Anmeldung nur in einem vertrauenswürdigen Netzwerk verwenden.",
    "lhm.userPlaceholder": "nur bei aktiver Anmeldung",
    "lhm.cards": "Karten",
    "lhm.cardsInfoLabel": "Info zu den Karten",
    "lhm.cardsInfo1":
      "Bis zu vier Karten aus dem unteren Feld in das obere ziehen; die Reihenfolge dort ist die Reihenfolge auf dem Display. Zum Umsortieren ziehen (Alt + Pfeiltasten auf der Tastatur); zum Entfernen eine Karte wieder nach unten ziehen oder Entf drücken. Mindestens eine Karte muss bleiben.",
    "lhm.cardsInfo2": "Je weniger Karten, desto höher ist jede und desto mehr zeigt sie.",
    "lhm.cardsPool": "Verfügbare Karten",
    "lhm.cardsEmpty": "Karten hierher ziehen",
    "lhm.cardRemove": "{name} vom Display entfernen",
    "lhm.roundHint":
      "Runde Displays haben eine feste Anordnung: CPU, GPU und RAM. Nur mit der CPU- oder nur mit der GPU-Karte erscheint diese allein.",
    "lhm.history": "Verlaufsdiagramme anzeigen",
    "lhm.portInvalid": "Einen Port von 1 bis 65535 eingeben (Standard 8085).",
    "lhm.hostInvalid": "Einen Hostnamen oder eine IP-Adresse eingeben, z. B. localhost oder 192.168.1.20.",
    "lhm.userInvalid": "Den Benutzernamen der Webserver-Anmeldung eingeben (ohne Doppelpunkt).",
    "lhm.passwordMissing": "Das Passwort der Webserver-Anmeldung eingeben.",
    "lhm.card.cpu": "CPU",
    "lhm.card.gpu": "GPU",
    "lhm.card.ram": "RAM",
    "lhm.card.drives": "Laufwerke",
    "lhm.card.network": "Netzwerk",
  },
  fr: {
    "mode.lhm": "LibreHardwareMonitor",
    "lhm.hostLabel": "Hôte / IP",
    "lhm.hostInfoLabel": "À propos de l'hôte et du port",
    "lhm.port": "Port",
    "lhm.hostInfo1":
      "Le PC sur lequel tourne LibreHardwareMonitor\u00A0: `localhost` pour ce PC, ou l'adresse d'un autre PC de votre réseau. Les données des capteurs sont lues depuis `http://<hôte>:<port>/data.json`.",
    "lhm.hostInfo2":
      "Dans LibreHardwareMonitor, ouvrez **Options > Remote Web Server**, activez **Run** et notez le port indiqué (par défaut `8085`). Une adresse `https://` ne fonctionne qu'à travers un proxy inverse\u00A0; LibreHardwareMonitor lui-même ne gère que le HTTP non chiffré.",
    "lhm.github": "LibreHardwareMonitor sur GitHub",
    "lhm.userLabel": "Nom d'utilisateur (facultatif)",
    "lhm.loginInfoLabel": "À propos de l'authentification",
    "lhm.loginInfo1":
      "Nécessaire uniquement si le serveur web est protégé par un mot de passe\u00A0: dans LibreHardwareMonitor, ouvrez **Options > Remote Web Server > Authentication**. Sinon, laissez les deux champs vides.",
    "lhm.loginInfo2":
      "Le mot de passe est chiffré et enregistré sur ce PC. En HTTP, il est envoyé sans chiffrement\u00A0: n'utilisez l'authentification que sur un réseau de confiance.",
    "lhm.userPlaceholder": "seulement si l'authentification est activée",
    "lhm.cards": "Cartes",
    "lhm.cardsInfoLabel": "À propos des cartes",
    "lhm.cardsInfo1":
      "Faites glisser jusqu'à quatre cartes de la zone du bas vers celle du haut\u00A0; leur ordre y est celui de l'écran. Faites-les glisser pour les réorganiser (ou utilisez Alt + flèches)\u00A0; pour retirer une carte, faites-la glisser vers le bas ou appuyez sur Suppr. Au moins une carte doit rester.",
    "lhm.cardsInfo2": "Moins il y a de cartes, plus chacune est haute et détaillée.",
    "lhm.cardsPool": "Cartes disponibles",
    "lhm.cardsEmpty": "Déposez des cartes ici",
    "lhm.cardRemove": "Retirer {name} de l'écran",
    "lhm.roundHint":
      "Les écrans ronds ont une disposition fixe : CPU, GPU et RAM. Choisissez uniquement la carte CPU ou uniquement la carte GPU pour l’afficher seule.",
    "lhm.history": "Afficher les graphiques d'historique",
    "lhm.portInvalid": "Saisissez un port entre 1 et 65535 (par défaut 8085).",
    "lhm.hostInvalid": "Saisissez un nom d'hôte ou une adresse IP, p.\u00A0ex. localhost ou 192.168.1.20.",
    "lhm.userInvalid": "Saisissez le nom d'utilisateur du serveur web (sans deux-points).",
    "lhm.passwordMissing": "Saisissez le mot de passe du serveur web.",
    "lhm.card.cpu": "CPU",
    "lhm.card.gpu": "GPU",
    "lhm.card.ram": "RAM",
    "lhm.card.drives": "Disques",
    "lhm.card.network": "Réseau",
  },
  es: {
    "mode.lhm": "LibreHardwareMonitor",
    "lhm.hostLabel": "Host / IP",
    "lhm.hostInfoLabel": "Acerca del host y el puerto",
    "lhm.port": "Puerto",
    "lhm.hostInfo1":
      "El equipo en el que se ejecuta LibreHardwareMonitor: `localhost` para este equipo o la dirección de otro equipo de tu red. Los datos de los sensores se leen de `http://<host>:<puerto>/data.json`.",
    "lhm.hostInfo2":
      "En LibreHardwareMonitor, abre **Options > Remote Web Server**, activa **Run** y anota el puerto que aparece (predeterminado: `8085`). Una dirección `https://` solo funciona a través de un proxy inverso; LibreHardwareMonitor solo admite HTTP sin cifrar.",
    "lhm.github": "LibreHardwareMonitor en GitHub",
    "lhm.userLabel": "Nombre de usuario (opcional)",
    "lhm.loginInfoLabel": "Acerca de la autenticación",
    "lhm.loginInfo1":
      "Solo es necesario si el servidor web está protegido con contraseña: en LibreHardwareMonitor, abre **Options > Remote Web Server > Authentication**. De lo contrario, deja ambos campos vacíos.",
    "lhm.loginInfo2":
      "La contraseña se guarda cifrada en este equipo. Por HTTP se envía sin cifrar, así que usa la autenticación solo en una red de confianza.",
    "lhm.userPlaceholder": "solo si la autenticación está activada",
    "lhm.cards": "Tarjetas",
    "lhm.cardsInfoLabel": "Acerca de las tarjetas",
    "lhm.cardsInfo1":
      "Arrastra hasta cuatro tarjetas del cuadro inferior al superior; el orden de ese cuadro es el orden en la pantalla. Arrastra para reordenar (o usa Alt + flechas); para quitar una tarjeta, arrástrala de vuelta hacia abajo o presiona Supr. Debe quedar al menos una tarjeta.",
    "lhm.cardsInfo2": "Cuantas menos tarjetas haya, más alta será cada una y más mostrará.",
    "lhm.cardsPool": "Tarjetas disponibles",
    "lhm.cardsEmpty": "Suelta tarjetas aquí",
    "lhm.cardRemove": "Quitar {name} de la pantalla",
    "lhm.roundHint":
      "Las pantallas redondas tienen una disposición fija: CPU, GPU y RAM. Elija solo la tarjeta CPU o solo la tarjeta GPU para verla sola.",
    "lhm.history": "Mostrar gráficos de historial",
    "lhm.portInvalid": "Escribe un puerto entre 1 y 65535 (predeterminado: 8085).",
    "lhm.hostInvalid": "Escribe un nombre de host o una dirección IP, p.\u00A0ej., localhost o 192.168.1.20.",
    "lhm.userInvalid": "Escribe el nombre de usuario del servidor web (sin dos puntos).",
    "lhm.passwordMissing": "Escribe la contraseña del servidor web.",
    "lhm.card.cpu": "CPU",
    "lhm.card.gpu": "GPU",
    "lhm.card.ram": "RAM",
    "lhm.card.drives": "Unidades",
    "lhm.card.network": "Red",
  },
});
