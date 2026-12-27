/** The picture of the display in the editor: a copy of the scene that is sent to it. */

import { sceneState } from "../../../renderer/sceneState";

/** The picture is copied at this pace. */
const COPY_MS = 500;

/**
 * Show the picture until it is ended.
 * @param place where it goes
 * @returns ends it
 */
export function mountDisplayPicture(place: HTMLElement): () => void {
  const canvas = document.createElement("canvas");
  place.append(canvas);
  const copy = (): void => {
    const { canvas: scene } = sceneState;
    if (scene === null) return;
    const { width, height } = scene;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    canvas.getContext("2d")?.drawImage(scene, 0, 0);
  };
  copy();
  const timer = setInterval(copy, COPY_MS);
  return () => clearInterval(timer);
}
