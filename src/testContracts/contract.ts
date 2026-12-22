/**
 * Contracts: what the app's and the server's version of an interface both have to do. A contract is a plain list of
 * cases that throw when the version breaks its promise, so the unit tests can run it (`it.each`) and, for the parts
 * that exist only in Electron, `scripts/electron-contracts.mjs` can run it in a real Electron. Not part of the app.
 */

/** One promise of an interface. */
export interface ContractCase<Subject> {
  readonly name: string;
  /** Rejects when the subject breaks the promise. */
  readonly check: (subject: Subject) => Promise<void>;
}
