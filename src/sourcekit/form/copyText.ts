/** Copy a text to the clipboard from a page, also on a plain http address. */

/**
 * Copy the text of a field. The field has to be on the page and not inert: it is selected for the old copy command.
 * @param field the field with the text
 * @returns whether it worked
 */
export async function copyText(field: HTMLTextAreaElement): Promise<boolean> {
  field.select();
  // Without https a browser has no clipboard at all, and the app does not allow it: the old command is left.
  const { clipboard } = navigator as Partial<Pick<Navigator, "clipboard">>;
  try {
    if (clipboard === undefined) return document.execCommand("copy");
    await clipboard.writeText(field.value);
    return true;
  } catch {
    return document.execCommand("copy");
  }
}
