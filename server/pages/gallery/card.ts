/**
 * The page of the gallery on the server: it shows the image of the card it is given. The card was checked on the server
 * (`gallerySource.ts`): an image as a data URL and whether it fills the display. The image is only ever set as the `src`
 * of an `img` element, never written as HTML. The page reports itself as painted once the image is decoded and two
 * frames have passed, so the server captures the finished picture.
 */

/** The card of the gallery page. */
interface GalleryCard {
  readonly src: string;
  readonly cover: boolean;
}

const image = document.getElementById("image") as HTMLImageElement;

/** Tell the server the page painted (two frames after the change, so styles are applied and drawn). */
function reportPainted(): void {
  requestAnimationFrame(() => requestAnimationFrame(() => window.templateBridge.rendered()));
}

window.templateBridge.onCard((value) => {
  const card = value as GalleryCard;
  image.classList.toggle("cover", card.cover);
  image.src = card.src;
  // A failed decode is reported as well: the server then shows what is there, and the next image follows. The error
  // stays unhandled on purpose, the server logs the failed scripts of its pages.
  void image.decode().finally(reportPainted);
});
