/**
 * The transfer chart in the window of the app: connects the chart (transferChartView.ts) with the transfers this window
 * sends. The main process tells when the user cannot see the window (minimized, or sent to the tray, see
 * WindowController): nothing is drawn then, which keeps the idle cost low. The transfers are recorded all the same
 * (sceneCore.ts), so the chart is complete again when the window is back.
 */

import { fullFrameBytes } from "../../shared/display/transferHistory";
import {
  systemBridge,
  telemetryRate,
  transferAxis,
  transferBars,
  transferCountFailed,
  transferCountFull,
  transferCountRegion,
  transferHistoryBox,
  transferOverlay,
  transferOverlaySwitch,
  transferSaved,
  transferTip,
} from "../elements";
import { sceneState } from "../sceneState";
import { state } from "../state";
import { createTransferChart } from "./transferChartView";

/** Build the chart and keep it in step with every new transfer, as long as the window can be seen. */
export function wireTransferChart(): void {
  const chart = createTransferChart(
    {
      box: transferHistoryBox,
      axis: transferAxis,
      bars: transferBars,
      countRegion: transferCountRegion,
      countFull: transferCountFull,
      countFailed: transferCountFailed,
      saved: transferSaved,
      tip: transferTip,
      overlay: transferOverlay,
      overlaySwitch: transferOverlaySwitch,
      rate: telemetryRate,
    },
    {
      records: () => sceneState.transferHistory.list(),
      fullFrame: () => fullFrameBytes(state.displaySize, state.capabilities),
      partial: () => state.capabilities.partial,
      now: () => Date.now(),
    },
  );
  sceneState.transferHistory.subscribe(chart.render);
  sceneState.transferHistory.subscribeStart(chart.flash);
  systemBridge?.onVisibilityChanged(chart.setVisible);
}
