/** The form of LibreHardwareMonitor on this page: the shared one, with what "localhost" means on the server. */

import { lhmForm as sharedForm } from "../../../../src/sources/lhm/form/form";
import { type FormKit, note, type SourceForm } from "../../ui/formKit";

/**
 * Build the form.
 * @param kit what it is built with
 * @returns the fields and their check
 */
export function lhmForm(kit: FormKit): SourceForm {
  const form = sharedForm(kit);
  const [address, ...others] = form.nodes;
  return {
    ...form,
    nodes: [...(address === undefined ? [] : [address]), note("web.lhmSourceHint"), ...others],
  };
}
