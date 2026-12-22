/**
 * Exclusive mode of the panel's tty (`TIOCEXCL`), so that no second program opens it while Glimmer has it open.
 *
 * node-serialport's `lock: true` is an `flock` on the device file. Every container gets a device file
 * of its own (Docker creates the node per container), so that lock does not reach a second container: on a test
 * host a second Glimmer opened the panel and both wrote into one broken picture (2026-12-19). `TIOCEXCL` belongs to
 * the tty itself: every further `open()` fails with `EBUSY`, from any container, unless the opener has
 * `CAP_SYS_ADMIN` (a privileged container). The flag holds until the last open file of the tty is closed, so it is
 * set right after Glimmer opened the port and goes away with Glimmer's own close (a reset, a loss, the stop).
 *
 * Node has no `ioctl`, and serialport does not offer this one. A one-line Perl script does it: `perl-base` is part of
 * every Debian image (Essential), so no dependency is added. 0x540C is `TIOCEXCL` on x86 and ARM alike.
 */

import { errorMessage } from "../../../src/shared/diagnostics/errorMessage";

/** Runs a program; resolves with its exit code. */
export type RunProgram = (program: string, args: readonly string[]) => Promise<number>;

/** The part of `child_process.execFile` the runner needs. */
export type ExecFileLike = (
  file: string,
  args: string[],
  options: { readonly timeout: number },
  callback: (error: (Error & { code?: unknown }) | null) => void,
) => unknown;

/** How long the helper may take. */
const HELPER_TIMEOUT_MS = 3000;

/**
 * A {@link RunProgram} over `execFile`.
 * @param execFile node's `child_process.execFile`
 * @returns the runner: the exit code, or a rejection when the program could not run (missing, killed by the timeout)
 */
export function programRunner(execFile: ExecFileLike): RunProgram {
  return (program, args) =>
    new Promise((resolve, reject) => {
      execFile(program, [...args], { timeout: HELPER_TIMEOUT_MS }, (error) => {
        if (!error) resolve(0);
        else if (typeof error.code === "number") resolve(error.code);
        else reject(error);
      });
    });
}

// Opens the tty without becoming its controlling terminal and without waiting for a carrier, then sets the flag.
const SCRIPT =
  "use Fcntl; sysopen(my $f, $ARGV[0], O_RDWR | O_NONBLOCK | O_NOCTTY) or exit 2; ioctl($f, 0x540C, 0) or exit 3;";

/** What {@link lockTtyExclusively} found. */
export type LockResult = { readonly ok: true } | { readonly ok: false; readonly reason: string };

/**
 * Put a tty into exclusive mode.
 * @param run runs the helper program
 * @param devicePath the tty, already opened by Glimmer
 * @returns whether the flag is set, and why not
 */
export async function lockTtyExclusively(run: RunProgram, devicePath: string): Promise<LockResult> {
  let code: number;
  try {
    code = await run("perl", ["-e", SCRIPT, "--", devicePath]);
  } catch (error) {
    return {
      ok: false,
      reason: `perl could not be run (${errorMessage(error)})`,
    };
  }
  if (code === 0) return { ok: true };
  return {
    ok: false,
    reason: code === 2 ? "the device could not be opened" : `the ioctl failed (exit code ${code})`,
  };
}
