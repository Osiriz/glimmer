/**
 * One GPU of the host as the GPU readers give it (nvidiaSmi.ts, drmGpus.ts). Every value is optional: what a driver
 * does not show stays null and the card leaves the field empty.
 */

/** Which reader found the GPU; it picks the LHM id (`/nvidiagpu/0`, `/atigpu/0`, `/intelgpu/0`). */
export type GpuMaker = "nvidia" | "amd" | "intel";

/** One GPU. */
export interface HostGpu {
  readonly maker: GpuMaker;
  /** Its number among the GPUs of the same maker. */
  readonly index: number;
  readonly name: string;
  /** Load in percent. */
  readonly loadPercent: number | null;
  /** Temperatures in °C: the core ("edge" on AMD), the hot spot ("junction"), the memory. */
  readonly tempC: number | null;
  readonly hotSpotC: number | null;
  readonly memTempC: number | null;
  /** Video memory in MB (1024² bytes). */
  readonly memUsedMb: number | null;
  readonly memTotalMb: number | null;
  /** Power in W. */
  readonly powerW: number | null;
  /** Clocks in MHz. */
  readonly clockMhz: number | null;
  readonly memClockMhz: number | null;
}
