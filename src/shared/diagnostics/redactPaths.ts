/**
 * Masks filesystem paths in error texts before they reach the persisted log. The
 * main process (fs errors, stacks) and the renderer (stacks with `file://` URLs)
 * both use it, so it is free of Node imports.
 */

/** A device node of Linux: the key fact of a wrong mapping, and not private. */
const DEVICE_NODE = /^\/dev\/(?:ttyACM\d+|ttyUSB\d+|bus\/usb\/\d+\/\d+)$/;
/** A script with line and column at the end of a path, as in a stack frame. */
const SCRIPT_PLACE = /[\\/]([\w.-]+\.[cm]?[jt]s:\d+:\d+)$/;

/** An apostrophe inside a word (Anna's): part of a name, not a quote that would end a path. */
const WORD_APOSTROPHE = /(?<=\p{L})'(?=\p{L})/gu;
/** What stands for it while the paths are masked: a character of private use, which no rule treats as a border. */
const HIDDEN_APOSTROPHE = "\uE000";

/**
 * What stands for a path.
 * @param path the path
 * @returns a device node as it is, the place in a script without its folder, else `<path>`
 */
function maskPath(path: string): string {
  if (DEVICE_NODE.test(path)) return path;
  return SCRIPT_PLACE.exec(path)?.[1] ?? "<path>";
}

/**
 * Cut the `file://` URL of a stack frame down to the script, its line and column.
 * @param message the text
 * @returns the text without the folders of such URLs
 */
export function shortenScriptUrls(message: string): string {
  return message.replace(/file:\/\/[^\s'"`()]*\/([\w.-]+\.[cm]?[jt]s:\d+:\d+)/g, "$1");
}

/** Replace filesystem paths in an error message with `<path>`. Node's fs errors
 *  quote the full path (`open 'C:\Users\name\...'`), which would put the user
 *  name into the persisted log. Stacks of a packaged build hold `file:///C:/Users/name/...`.
 *  An unquoted drive or UNC path can hold spaces: it goes on as long as another slash follows.
 *  @param message the raw error message
 *  @returns the message with quoted paths, drive/UNC paths and absolute Unix paths masked */
export function redactPaths(message: string): string {
  const words = message.replace(WORD_APOSTROPHE, HIDDEN_APOSTROPHE);
  return (
    shortenScriptUrls(words)
      // A user name with a space would end an unquoted path early and stay readable.
      // An apostrophe in front of a letter belongs to the name (O'Neil), any other one closes a quote.
      .replace(/([\\/](?:Users|home)[\\/])(?:[^\\/\r\n'"`]|'(?=\p{L}))+(?=[\\/])/gu, "$1<user>")
      // The path can end at the user name.
      .replace(/([\\/](?:Users|home)[\\/])(?:[^\\/\r\n'"`:,;<>|()]|'(?=\p{L}))+/gu, "$1<user>")
      // No slash before the first one: an unclosed quote would otherwise take quadratic time.
      .replace(
        /(['"`])([^'"`\r\n\\/]*[\\/][^'"`\r\n]*)\1/g,
        (match: string, quote: string, content: string) =>
          DEVICE_NODE.test(content) ? match : `${quote}<path>${quote}`,
      )
      .replace(
        /(?<![A-Za-z])[A-Za-z]:[\\/](?:[^\\/\r\n'"`:*?|]*[\\/])*(?:[^\s'"`]*[^\s'"`:,;.)\]])?/g,
        maskPath,
      )
      .replace(/\\\\(?:[^\\/\r\n'"`:*?|]*[\\/])*(?:[^\s'"`]*[^\s'"`:,;.)\]])?/g, maskPath)
      .replace(/[\\/]{2}[^\s'"`]*[^\s'"`:,;.)\]]/g, maskPath)
      // An absolute Unix path; a slash inside a word, a number or a type ("a/b", "16/9", "text/plain") is none, and
      // "/api/..." is a route of Glimmer itself.
      .replace(/(?<![\w./\\~>-])(?:~\/|\/(?!api\/))(?![/\s])[^\s'"`]*[^\s'"`:,;.)\]]/g, maskPath)
      .replaceAll(HIDDEN_APOSTROPHE, "'")
  );
}
