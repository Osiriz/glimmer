/**
 * Masks filesystem paths in error texts before they reach the persisted log. The
 * main process (fs errors, stacks) and the renderer (stacks with `file://` URLs)
 * both use it, so it is free of Node imports.
 */

/** Replace filesystem paths in an error message with `<path>`. Node's fs errors
 *  quote the full path (`open 'C:\Users\name\...'`), which would put the user
 *  name into the persisted log. Stacks of a packaged build hold `file:///C:/Users/name/...`.
 *  @param message the raw error message
 *  @returns the message with quoted paths and drive/UNC paths masked */
export function redactPaths(message: string): string {
  return message
    .replace(/(['"`])[^'"`\r\n]*[\\/][^'"`\r\n]*\1/g, "$1<path>$1")
    .replace(/[A-Za-z]:[\\/][^\s'"`]*/g, "<path>")
    .replace(/[\\/]{2}[^\s'"`]+/g, "<path>");
}
