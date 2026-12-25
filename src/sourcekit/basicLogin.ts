/**
 * The optional user name and password of a server that asks for HTTP Basic Auth (LibreHardwareMonitor,
 * AdGuard Home): the input rules and the form in which the login is stored. Free of Electron/DOM access.
 */

import * as z from "zod";

/** User name of a Basic Auth login: no colon (RFC 7617), no control characters. */
export const BasicUserSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[^\p{Cc}:]+$/u);
/** Password of a Basic Auth login: no control characters. */
export const BasicPasswordSchema = z
  .string()
  .min(1)
  .max(256)
  .regex(/^\P{Cc}+$/u);
/** The stored login, `user:password` (the inner part of a Basic Auth header). */
export const BASIC_LOGIN_PATTERN = /^[^\p{Cc}:]{1,128}:\P{Cc}{1,256}$/u;
