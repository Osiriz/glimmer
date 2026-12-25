/**
 * What a PIN of the configuration page may look like. The page uses these rules as well (`web/login.ts`), so nothing
 * here needs Node.
 */

/** The fewest digits of a PIN. */
export const PIN_MIN_DIGITS = 4;

/** The most digits of a PIN. */
export const PIN_MAX_DIGITS = 8;

/** The number of digits the page suggests. */
export const PIN_DEFAULT_DIGITS = 6;

/** The digits of the code that the display shows for setting up the PIN. */
export const CODE_DIGITS = 6;

/** A PIN: digits only. */
export const PIN_PATTERN = new RegExp(`^[0-9]{${PIN_MIN_DIGITS},${PIN_MAX_DIGITS}}$`);

/** A setup code. */
export const CODE_PATTERN = new RegExp(`^[0-9]{${CODE_DIGITS}}$`);
