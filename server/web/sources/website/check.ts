/** What the form of the website may send and when it is valid. */

import { formCheck, type FormCheck } from "../../../../src/sourcekit/form/check";

/**
 * Whether a text is a complete http(s) address.
 * @param text the trimmed text
 * @returns true for `http://` or `https://` with a host
 */
function isWebAddress(text: string): boolean {
  try {
    const url = new URL(text);
    return (url.protocol === "http:" || url.protocol === "https:") && url.hostname !== "";
  } catch {
    return false;
  }
}

/**
 * Check the form.
 * @param url the typed address
 * @returns what to send, or the text of the wrong field
 */
export function checkWebsite(url: string): FormCheck {
  const websiteUrl = url.trim();
  return formCheck({ websiteUrl: isWebAddress(websiteUrl) ? null : "website.enterFullUrl" }, { websiteUrl });
}
