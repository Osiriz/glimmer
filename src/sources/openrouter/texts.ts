/** The texts of the OpenRouter source in the four languages; the title of the source is `mode.openrouter`. See docs/i18n.md. */

import { defineTexts } from "../../sourcekit/texts";

export const openrouterTexts = defineTexts({
  en: {
    "mode.openrouter": "OpenRouter",
    "openrouter.keyInfoLabel": "About the management key",
    "openrouter.keyInfo1":
      "Your own OpenRouter **management key**. Usage statistics are only available with a management key; a regular API key is rejected. A management key can't be used for model requests, so it can't spend credits. If offered, choose read-only access and set an expiration date.",
    "openrouter.keyInfo2":
      "The key is encrypted and saved on this PC and only sent to openrouter.ai. It's personal — don't share it with anyone.",
    "openrouter.keyCreate": "Create a management key",
    "openrouter.budgetLabel": "Monthly budget (USD, optional)",
    "openrouter.budgetInfoLabel": "About the monthly budget",
    "openrouter.budgetInfo":
      "OpenRouter doesn't offer an account-wide monthly budget. If you enter an amount, the card shows how much of it you've spent this month. Leave the field blank to show costs without a budget.",
    "openrouter.budgetInvalid": "Enter an amount like 25 or 24.50, or leave the field blank.",
    "openrouter.keyInvalid": "An OpenRouter key starts with sk-or- and contains no spaces.",
    "openrouter.keyMissing": "Please enter an OpenRouter management key.",
  },
  de: {
    "mode.openrouter": "OpenRouter",
    "openrouter.keyInfoLabel": "Info zum Management-Schlüssel",
    "openrouter.keyInfo1":
      "Ihr eigener **Management-Schlüssel** von OpenRouter. Die Nutzungsstatistik ist nur mit einem Management-Schlüssel abrufbar; ein normaler API-Schlüssel wird abgelehnt. Ein Management-Schlüssel kann nicht für Modellanfragen verwendet werden und kann daher kein Guthaben verbrauchen. Falls angeboten, Nur-Lese-Zugriff wählen und ein Ablaufdatum setzen.",
    "openrouter.keyInfo2":
      "Der Schlüssel wird verschlüsselt auf diesem PC gespeichert und nur an openrouter.ai gesendet. Er ist persönlich und darf nie weitergegeben werden.",
    "openrouter.keyCreate": "Management-Schlüssel erstellen",
    "openrouter.budgetLabel": "Monatsbudget (USD, optional)",
    "openrouter.budgetInfoLabel": "Info zum Monatsbudget",
    "openrouter.budgetInfo":
      "OpenRouter hat kein eigenes Monatsbudget für das ganze Konto. Wird ein Betrag eingegeben, zeigt die Karte, wie viel davon in diesem Monat bereits verbraucht ist. Bleibt das Feld leer, werden die Kosten ohne Budget angezeigt.",
    "openrouter.budgetInvalid": "Einen Betrag wie 25 oder 24,50 eingeben oder das Feld leer lassen.",
    "openrouter.keyInvalid": "Ein OpenRouter-Schlüssel beginnt mit sk-or- und enthält keine Leerzeichen.",
    "openrouter.keyMissing": "Bitte einen OpenRouter-Management-Schlüssel eingeben.",
  },
  fr: {
    "mode.openrouter": "OpenRouter",
    "openrouter.keyInfoLabel": "À propos de la clé de gestion",
    "openrouter.keyInfo1":
      "Votre propre **clé de gestion** OpenRouter (management key). Les statistiques d'utilisation ne sont accessibles qu'avec une clé de gestion\u00A0; une clé API ordinaire est refusée. Une clé de gestion ne peut pas servir aux requêtes de modèles et ne peut donc pas consommer de crédits. Si la page le propose, choisissez un accès en lecture seule et définissez une date d'expiration.",
    "openrouter.keyInfo2":
      "La clé est chiffrée, enregistrée sur ce PC et envoyée uniquement à openrouter.ai. Elle est personnelle\u00A0: ne la communiquez à personne.",
    "openrouter.keyCreate": "Créer une clé de gestion",
    "openrouter.budgetLabel": "Budget mensuel (USD, facultatif)",
    "openrouter.budgetInfoLabel": "À propos du budget mensuel",
    "openrouter.budgetInfo":
      "OpenRouter ne propose pas de budget mensuel pour l'ensemble du compte. Si vous saisissez un montant, la carte indique la part déjà dépensée ce mois-ci. Laissez le champ vide pour afficher les coûts sans budget.",
    "openrouter.budgetInvalid": "Saisissez un montant comme 25 ou 24,50, ou laissez le champ vide.",
    "openrouter.keyInvalid": "Une clé OpenRouter commence par sk-or- et ne contient pas d'espace.",
    "openrouter.keyMissing": "Veuillez saisir une clé de gestion OpenRouter.",
  },
  es: {
    "mode.openrouter": "OpenRouter",
    "openrouter.keyInfoLabel": "Acerca de la clave de administración",
    "openrouter.keyInfo1":
      "Tu propia **clave de administración** de OpenRouter (management key). Las estadísticas de uso solo están disponibles con una clave de administración; una clave de API normal se rechaza. Una clave de administración no puede usarse para solicitudes a modelos, así que no puede gastar créditos. Si la página lo ofrece, elige acceso de solo lectura y define una fecha de expiración.",
    "openrouter.keyInfo2":
      "La clave se guarda cifrada en este equipo y solo se envía a openrouter.ai. Es personal: no la compartas con nadie.",
    "openrouter.keyCreate": "Crear una clave de administración",
    "openrouter.budgetLabel": "Presupuesto mensual (USD, opcional)",
    "openrouter.budgetInfoLabel": "Acerca del presupuesto mensual",
    "openrouter.budgetInfo":
      "OpenRouter no ofrece un presupuesto mensual para toda la cuenta. Si escribes una cantidad, la tarjeta muestra cuánto de ella has gastado este mes. Deja el campo vacío para mostrar el gasto sin presupuesto.",
    "openrouter.budgetInvalid": "Escribe una cantidad como 25 o 24,50, o deja el campo vacío.",
    "openrouter.keyInvalid": "Una clave de OpenRouter empieza por sk-or- y no contiene espacios.",
    "openrouter.keyMissing": "Escribe una clave de administración de OpenRouter.",
  },
});
