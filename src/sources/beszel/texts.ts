/** The texts of the Beszel source in the four languages; the title of the source is `mode.beszel`. See docs/i18n.md. */

import { defineTexts } from "../../sourcekit/texts";

export const beszelTexts = defineTexts({
  en: {
    "mode.beszel": "Beszel",
    "beszel.urlLabel": "Beszel address",
    "beszel.urlInfoLabel": "About the Beszel address",
    "beszel.urlInfo":
      "The address of your Beszel hub on your network, for example `192.168.1.10:8090`. You can paste the address from the browser as is. If you leave out the protocol, `http://` is used; only use `https://` with a trusted certificate. Self-signed certificates aren't supported.",
    "beszel.emailLabel": "Email",
    "beszel.emailPlaceholder": "Beszel user",
    "beszel.loginInfoLabel": "About the login",
    "beszel.loginInfo1":
      "The email and password you use to sign in to Beszel. You only enter them once: they're stored encrypted, and the login is renewed automatically.",
    "beszel.loginInfo2":
      "It's best to create a separate user for the display, with the role **readonly**: in Beszel, open the PocketBase admin panel (`/_/`), add a record to the **users** collection and then select this user in the **users** field of the servers in the **systems** collection.",
    "beszel.loginInfo3":
      "The app only reads values and never changes anything. Users that sign in with a second factor or only through another provider (OAuth) don't work.",
    "beszel.userGuide": "User accounts in the Beszel guide",
    "beszel.system": "Server",
    "beszel.noSystem": "No server selected",
    "beszel.savedSystem": "Saved server",
    "beszel.cards": "Cards",
    "beszel.cardsInfoLabel": "About the cards",
    "beszel.cardsInfo1":
      "Drag up to four cards from the lower box into the upper one; their order there is the order on the display. Drag to reorder (or use Alt + arrow keys); drag a card back down or press Delete to remove it. At least one card must remain.",
    "beszel.cardsInfo2":
      "With fewer cards, each one is taller and shows more. **Systems** lists all servers of the hub, the other cards show the selected one. Beszel measures new values once a minute.",
    "beszel.cardsPool": "Available cards",
    "beszel.cardsEmpty": "Drop cards here",
    "beszel.cardRemove": "Remove {name} from the display",
    "beszel.roundHint":
      "Round displays have a fixed layout: CPU, RAM, the fullest drive and container problems.",
    "beszel.history": "Show graphs of the last hour",
    "beszel.card.cpu": "CPU",
    "beszel.card.ram": "RAM",
    "beszel.card.drives": "Drives",
    "beszel.card.containers": "Containers",
    "beszel.card.network": "Network",
    "beszel.card.gpu": "GPU",
    "beszel.card.temperatures": "Temperatures",
    "beszel.card.systems": "Systems",
    "beszel.urlInvalid": "Enter the Beszel address, e.g. 192.168.1.10:8090 or https://beszel.example.com.",
    "beszel.emailInvalid": "Enter the email of your Beszel user (no colons).",
    "beszel.passwordInvalid": "Enter the password of your Beszel user (up to 256 characters).",
    "beszel.loginMissing": "Enter the email and password of your Beszel user.",
    "beszel.loginFirst":
      "Enter the address and login and click Load. The servers are listed here afterwards.",
    "beszel.pickSystemFirst": "Saved. Now select a server.",
    "beszel.noSystems":
      "This user can't see any servers yet. Share them in Beszel: select the user in the users field of the server.",
    "beszel.rejected": "Beszel rejected the email or password.",
    "beszel.loginDisabled":
      "Beszel doesn't accept a password alone for this user (second factor, or password login is turned off).",
    "beszel.rateLimited": "Too many logins in a short time. Try again in a minute.",
    "beszel.certificate": "The certificate of this address isn't trusted.",
    "beszel.unreachable": "Beszel can't be reached. Check the address and the network.",
    "beszel.listError": "The servers couldn't be read. Check that this is the address of a Beszel hub.",
  },
  de: {
    "mode.beszel": "Beszel",
    "beszel.urlLabel": "Beszel-Adresse",
    "beszel.urlInfoLabel": "Info zur Beszel-Adresse",
    "beszel.urlInfo":
      "Die Adresse des Beszel-Hubs im Netzwerk, zum Beispiel `192.168.1.10:8090`. Die Adresse aus dem Browser kann unverändert eingefügt werden. Ohne Protokollangabe wird `http://` verwendet; `https://` nur mit einem vertrauenswürdigen Zertifikat verwenden. Selbstsignierte Zertifikate werden nicht unterstützt.",
    "beszel.emailLabel": "E-Mail",
    "beszel.emailPlaceholder": "Beszel-Benutzer",
    "beszel.loginInfoLabel": "Info zur Anmeldung",
    "beszel.loginInfo1":
      "E-Mail und Passwort, mit denen du dich bei Beszel anmeldest. Sie werden nur einmal eingegeben und verschlüsselt gespeichert; die Anmeldung erneuert sich automatisch.",
    "beszel.loginInfo2":
      "Am besten einen eigenen Benutzer mit der Rolle **readonly** für das Display anlegen: in Beszel die PocketBase-Verwaltung (`/_/`) öffnen, in der Sammlung **users** einen Eintrag anlegen und diesen Benutzer danach in der Sammlung **systems** bei den Servern im Feld **users** auswählen.",
    "beszel.loginInfo3":
      "Die App liest nur Werte und ändert nie etwas. Benutzer mit zweitem Faktor oder mit Anmeldung nur über einen anderen Anbieter (OAuth) funktionieren nicht.",
    "beszel.userGuide": "Benutzerkonten in der Beszel-Anleitung",
    "beszel.system": "Server",
    "beszel.noSystem": "Kein Server ausgewählt",
    "beszel.savedSystem": "Gespeicherter Server",
    "beszel.cards": "Karten",
    "beszel.cardsInfoLabel": "Info zu den Karten",
    "beszel.cardsInfo1":
      "Bis zu vier Karten aus dem unteren Feld in das obere ziehen; die Reihenfolge dort ist die Reihenfolge auf dem Display. Zum Umsortieren ziehen (Alt + Pfeiltasten auf der Tastatur); zum Entfernen eine Karte wieder nach unten ziehen oder Entf drücken. Mindestens eine Karte muss bleiben.",
    "beszel.cardsInfo2":
      "Je weniger Karten, desto höher ist jede und desto mehr zeigt sie. **Systeme** listet alle Server des Hubs auf, die anderen Karten zeigen den ausgewählten. Beszel misst einmal pro Minute neue Werte.",
    "beszel.cardsPool": "Verfügbare Karten",
    "beszel.cardsEmpty": "Karten hierher ziehen",
    "beszel.cardRemove": "{name} vom Display entfernen",
    "beszel.roundHint":
      "Runde Displays haben eine feste Anordnung: CPU, RAM, das vollste Laufwerk und Probleme mit Containern.",
    "beszel.history": "Diagramme der letzten Stunde anzeigen",
    "beszel.card.cpu": "CPU",
    "beszel.card.ram": "RAM",
    "beszel.card.drives": "Laufwerke",
    "beszel.card.containers": "Container",
    "beszel.card.network": "Netzwerk",
    "beszel.card.gpu": "GPU",
    "beszel.card.temperatures": "Temperaturen",
    "beszel.card.systems": "Systeme",
    "beszel.urlInvalid":
      "Die Beszel-Adresse eingeben, z. B. 192.168.1.10:8090 oder https://beszel.example.com.",
    "beszel.emailInvalid": "Die E-Mail-Adresse des Beszel-Benutzers eingeben (ohne Doppelpunkt).",
    "beszel.passwordInvalid": "Das Passwort des Beszel-Benutzers eingeben (höchstens 256 Zeichen).",
    "beszel.loginMissing": "E-Mail und Passwort des Beszel-Benutzers eingeben.",
    "beszel.loginFirst":
      "Adresse und Anmeldung eingeben und auf „Laden“ klicken. Danach stehen hier die Server.",
    "beszel.pickSystemFirst": "Gespeichert. Jetzt einen Server auswählen.",
    "beszel.noSystems":
      "Dieser Benutzer sieht noch keinen Server. In Beszel freigeben: den Benutzer beim Server im Feld „users“ auswählen.",
    "beszel.rejected": "Beszel hat die E-Mail-Adresse oder das Passwort abgelehnt.",
    "beszel.loginDisabled":
      "Beszel lässt diesen Benutzer nicht allein mit dem Passwort anmelden (zweiter Faktor oder Passwort-Anmeldung ausgeschaltet).",
    "beszel.rateLimited": "Zu viele Anmeldungen in kurzer Zeit. In einer Minute erneut versuchen.",
    "beszel.certificate": "Dem Zertifikat dieser Adresse wird nicht vertraut.",
    "beszel.unreachable": "Beszel ist nicht erreichbar. Adresse und Netzwerk prüfen.",
    "beszel.listError":
      "Die Server konnten nicht gelesen werden. Prüfen, ob dies die Adresse eines Beszel-Hubs ist.",
  },
  fr: {
    "mode.beszel": "Beszel",
    "beszel.urlLabel": "Adresse de Beszel",
    "beszel.urlInfoLabel": "À propos de l'adresse de Beszel",
    "beszel.urlInfo":
      "L'adresse de votre hub Beszel sur votre réseau, par exemple `192.168.1.10:8090`. Vous pouvez coller telle quelle l'adresse du navigateur. Sans protocole indiqué, `http://` est utilisé\u00A0; n'utilisez `https://` qu'avec un certificat de confiance. Les certificats auto-signés ne sont pas pris en charge.",
    "beszel.emailLabel": "E-mail",
    "beszel.emailPlaceholder": "utilisateur Beszel",
    "beszel.loginInfoLabel": "À propos de l'authentification",
    "beszel.loginInfo1":
      "L'e-mail et le mot de passe avec lesquels vous vous connectez à Beszel. Vous ne les saisissez qu'une fois\u00A0: ils sont enregistrés chiffrés et la connexion est renouvelée automatiquement.",
    "beszel.loginInfo2":
      "Le mieux est de créer pour l'écran un utilisateur distinct avec le rôle **readonly**\u00A0: dans Beszel, ouvrez l'administration PocketBase (`/_/`), ajoutez une entrée à la collection **users**, puis sélectionnez cet utilisateur dans le champ **users** des serveurs de la collection **systems**.",
    "beszel.loginInfo3":
      "L'application lit uniquement des valeurs et ne modifie jamais rien. Les utilisateurs avec un second facteur, ou qui se connectent seulement par un autre fournisseur (OAuth), ne fonctionnent pas.",
    "beszel.userGuide": "Comptes utilisateur dans le guide de Beszel",
    "beszel.system": "Serveur",
    "beszel.noSystem": "Aucun serveur sélectionné",
    "beszel.savedSystem": "Serveur enregistré",
    "beszel.cards": "Cartes",
    "beszel.cardsInfoLabel": "À propos des cartes",
    "beszel.cardsInfo1":
      "Faites glisser jusqu'à quatre cartes de la zone du bas vers celle du haut\u00A0; leur ordre y est celui de l'écran. Faites-les glisser pour les réorganiser (ou utilisez Alt + flèches)\u00A0; pour retirer une carte, faites-la glisser vers le bas ou appuyez sur Suppr. Au moins une carte doit rester.",
    "beszel.cardsInfo2":
      "Moins il y a de cartes, plus chacune est haute et détaillée. **Systèmes** liste tous les serveurs du hub, les autres cartes montrent celui qui est sélectionné. Beszel mesure de nouvelles valeurs une fois par minute.",
    "beszel.cardsPool": "Cartes disponibles",
    "beszel.cardsEmpty": "Déposez des cartes ici",
    "beszel.cardRemove": "Retirer {name} de l'écran",
    "beszel.roundHint":
      "Les écrans ronds ont une disposition fixe : CPU, RAM, le disque le plus plein et les problèmes de conteneurs.",
    "beszel.history": "Afficher les graphiques de la dernière heure",
    "beszel.card.cpu": "CPU",
    "beszel.card.ram": "RAM",
    "beszel.card.drives": "Disques",
    "beszel.card.containers": "Conteneurs",
    "beszel.card.network": "Réseau",
    "beszel.card.gpu": "GPU",
    "beszel.card.temperatures": "Températures",
    "beszel.card.systems": "Systèmes",
    "beszel.urlInvalid":
      "Saisissez l'adresse de Beszel, p.\u00A0ex. 192.168.1.10:8090 ou https://beszel.example.com.",
    "beszel.emailInvalid": "Saisissez l'e-mail de votre utilisateur Beszel (sans deux-points).",
    "beszel.passwordInvalid":
      "Saisissez le mot de passe de votre utilisateur Beszel (256\u00A0caractères au maximum).",
    "beszel.loginMissing": "Saisissez l'e-mail et le mot de passe de votre utilisateur Beszel.",
    "beszel.loginFirst":
      "Saisissez l'adresse et l'authentification, puis cliquez sur Charger. Les serveurs s'afficheront ensuite ici.",
    "beszel.pickSystemFirst": "Enregistré. Sélectionnez maintenant un serveur.",
    "beszel.noSystems":
      "Cet utilisateur ne voit encore aucun serveur. Partagez-les dans Beszel\u00A0: sélectionnez l'utilisateur dans le champ users du serveur.",
    "beszel.rejected": "Beszel a refusé l'e-mail ou le mot de passe.",
    "beszel.loginDisabled":
      "Beszel n'accepte pas le mot de passe seul pour cet utilisateur (second facteur, ou connexion par mot de passe désactivée).",
    "beszel.rateLimited": "Trop de connexions en peu de temps. Réessayez dans une minute.",
    "beszel.certificate": "Le certificat de cette adresse n'est pas approuvé.",
    "beszel.unreachable": "Beszel est injoignable. Vérifiez l'adresse et le réseau.",
    "beszel.listError":
      "Impossible de lire les serveurs. Vérifiez qu'il s'agit bien de l'adresse d'un hub Beszel.",
  },
  es: {
    "mode.beszel": "Beszel",
    "beszel.urlLabel": "Dirección de Beszel",
    "beszel.urlInfoLabel": "Acerca de la dirección de Beszel",
    "beszel.urlInfo":
      "La dirección de tu hub de Beszel en tu red, por ejemplo `192.168.1.10:8090`. Puedes pegar tal cual la dirección del navegador. Si no indicas el protocolo, se usa `http://`; usa `https://` solo con un certificado de confianza. No se admiten certificados autofirmados.",
    "beszel.emailLabel": "Correo electrónico",
    "beszel.emailPlaceholder": "usuario de Beszel",
    "beszel.loginInfoLabel": "Acerca de la autenticación",
    "beszel.loginInfo1":
      "El correo y la contraseña con los que inicias sesión en Beszel. Solo los escribes una vez: se guardan cifrados y la sesión se renueva automáticamente.",
    "beszel.loginInfo2":
      "Lo mejor es crear un usuario propio para la pantalla con el rol **readonly**: en Beszel, abre la administración de PocketBase (`/_/`), añade un registro a la colección **users** y después selecciona ese usuario en el campo **users** de los servidores de la colección **systems**.",
    "beszel.loginInfo3":
      "La aplicación solo lee valores y nunca cambia nada. Los usuarios con un segundo factor, o que solo inician sesión con otro proveedor (OAuth), no funcionan.",
    "beszel.userGuide": "Cuentas de usuario en la guía de Beszel",
    "beszel.system": "Servidor",
    "beszel.noSystem": "Ningún servidor seleccionado",
    "beszel.savedSystem": "Servidor guardado",
    "beszel.cards": "Tarjetas",
    "beszel.cardsInfoLabel": "Acerca de las tarjetas",
    "beszel.cardsInfo1":
      "Arrastra hasta cuatro tarjetas del cuadro inferior al superior; el orden de ese cuadro es el orden en la pantalla. Arrastra para reordenar (o usa Alt + flechas); para quitar una tarjeta, arrástrala de vuelta hacia abajo o presiona Supr. Debe quedar al menos una tarjeta.",
    "beszel.cardsInfo2":
      "Cuantas menos tarjetas haya, más alta será cada una y más mostrará. **Sistemas** muestra todos los servidores del hub; las demás tarjetas, el seleccionado. Beszel mide valores nuevos una vez por minuto.",
    "beszel.cardsPool": "Tarjetas disponibles",
    "beszel.cardsEmpty": "Suelta tarjetas aquí",
    "beszel.cardRemove": "Quitar {name} de la pantalla",
    "beszel.roundHint":
      "Las pantallas redondas tienen una disposición fija: CPU, RAM, la unidad más llena y los problemas de contenedores.",
    "beszel.history": "Mostrar gráficos de la última hora",
    "beszel.card.cpu": "CPU",
    "beszel.card.ram": "RAM",
    "beszel.card.drives": "Unidades",
    "beszel.card.containers": "Contenedores",
    "beszel.card.network": "Red",
    "beszel.card.gpu": "GPU",
    "beszel.card.temperatures": "Temperaturas",
    "beszel.card.systems": "Sistemas",
    "beszel.urlInvalid":
      "Escribe la dirección de Beszel, p.\u00A0ej., 192.168.1.10:8090 o https://beszel.example.com.",
    "beszel.emailInvalid": "Escribe el correo de tu usuario de Beszel (sin dos puntos).",
    "beszel.passwordInvalid": "Escribe la contraseña de tu usuario de Beszel (256 caracteres como máximo).",
    "beszel.loginMissing": "Escribe el correo y la contraseña de tu usuario de Beszel.",
    "beszel.loginFirst":
      "Escribe la dirección y los datos de acceso y haz clic en Cargar. Después aparecerán aquí los servidores.",
    "beszel.pickSystemFirst": "Guardado. Ahora selecciona un servidor.",
    "beszel.noSystems":
      "Este usuario aún no ve ningún servidor. Compártelos en Beszel: selecciona el usuario en el campo users del servidor.",
    "beszel.rejected": "Beszel rechazó el correo o la contraseña.",
    "beszel.loginDisabled":
      "Beszel no acepta solo la contraseña para este usuario (segundo factor o inicio de sesión con contraseña desactivado).",
    "beszel.rateLimited": "Demasiados inicios de sesión en poco tiempo. Inténtalo de nuevo en un minuto.",
    "beszel.certificate": "El certificado de esta dirección no es de confianza.",
    "beszel.unreachable": "No se puede acceder a Beszel. Comprueba la dirección y la red.",
    "beszel.listError":
      "No se pudieron leer los servidores. Comprueba que esta sea la dirección de un hub de Beszel.",
  },
});
