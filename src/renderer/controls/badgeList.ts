/**
 * A badge list control of the settings dialog: two boxes, the chosen badges in order on top and
 * every available badge below (the Content Source Switcher's rotation, the cards of the
 * LibreHardwareMonitor screen). Badges are moved by drag and drop; the same actions work with the
 * keyboard (click or Enter adds, Delete removes, Alt + arrow keys reorder). The list logic itself
 * lives in shared/content/badgeList.ts; this file only wires the DOM, so it owns no state: the caller keeps
 * the list and is told about every change.
 */

import { dropIndexAt, placeItem, removeItem, shiftItem } from "../../shared/content/badgeList";

/** What a badge list needs from its caller. */
export interface BadgeListOptions<T extends string> {
  /** The box with the chosen badges, in order. */
  readonly orderZone: HTMLElement;
  /** The box with every available badge. */
  readonly pool: HTMLElement;
  /** Every item that has a badge now, in the order of the pool. */
  readonly items: () => readonly T[];
  /** Read an item from a badge's data attribute (never trust the DOM or a drag payload). */
  readonly parse: (value: unknown) => T | null;
  /** The text of an item's badge. */
  readonly label: (item: T) => string;
  /** The accessible name of an item's remove button. */
  readonly removeLabel: (item: T) => string;
  /** Text of the empty order box. */
  readonly emptyText: string;
  /** The list may not get shorter than this (0 for none). */
  readonly min: number;
  /** The list may not get longer than this. */
  readonly max: number;
  /** The current list. */
  readonly getOrder: () => readonly T[];
  /** Called with the new list after every change the user makes; the caller stores it. */
  readonly onChange: (order: T[]) => void;
}

/** What {@link mountBadgeList} hands back. */
export interface BadgeList<T extends string> {
  /**
   * Draw both boxes from the current list.
   * @param focus the item whose badge gets the keyboard focus afterwards
   */
  render(focus?: T): void;
}

/**
 * Wire a badge list and draw it.
 * @param options the boxes, the items and the callbacks
 * @returns the handle to redraw the boxes after the list was changed from outside
 */
export function mountBadgeList<T extends string>(options: BadgeListOptions<T>): BadgeList<T> {
  const { orderZone, pool } = options;
  /** The badge being dragged (the drag payload is never read from the event: it could come from anywhere). */
  let dragged: T | null = null;

  const itemOf = (element: EventTarget | null): T | null => {
    if (!(element instanceof Element)) return null;
    return options.parse(element.closest<HTMLElement>("[data-item]")?.dataset["item"]);
  };

  const isFull = (): boolean => options.getOrder().length >= options.max;
  const canRemove = (): boolean => options.getOrder().length > options.min;

  const createListedBadge = (item: T): HTMLSpanElement => {
    const badge = document.createElement("span");
    badge.className = "source-badge";
    badge.dataset["item"] = item;
    badge.draggable = true;
    badge.tabIndex = 0;
    badge.setAttribute("role", "listitem");
    const label = document.createElement("span");
    label.textContent = options.label(item);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "badge-remove";
    remove.tabIndex = -1;
    remove.textContent = "×";
    remove.setAttribute("aria-label", options.removeLabel(item));
    badge.append(label, remove);
    return badge;
  };

  const createPoolBadge = (item: T, unavailable: boolean): HTMLButtonElement => {
    const badge = document.createElement("button");
    badge.type = "button";
    badge.className = unavailable ? "source-badge is-used" : "source-badge";
    badge.dataset["item"] = item;
    badge.draggable = !unavailable;
    badge.textContent = options.label(item);
    if (unavailable) badge.setAttribute("aria-disabled", "true");
    return badge;
  };

  const render = (focus?: T): void => {
    const order = options.getOrder();
    orderZone.dataset["empty"] = options.emptyText;
    orderZone.replaceChildren(...order.map(createListedBadge));
    // A pool badge is unavailable while it is in the list, and all of them while the list is full.
    pool.replaceChildren(
      ...options.items().map((item) => createPoolBadge(item, order.includes(item) || isFull())),
    );
    if (focus) {
      for (const badge of orderZone.querySelectorAll<HTMLElement>("[data-item]")) {
        if (badge.dataset["item"] === focus) badge.focus();
      }
    }
  };

  /**
   * Hand a changed list to the caller and redraw.
   * @param order the new list
   * @param focus the item to keep focused
   */
  const commit = (order: T[], focus?: T): void => {
    const current = options.getOrder();
    if (order.length !== current.length || order.some((item, index) => item !== current[index])) {
      options.onChange(order);
    }
    render(focus);
  };

  const clearDragFeedback = (): void => {
    dragged = null;
    orderZone.classList.remove("is-drop-target");
    pool.classList.remove("is-drop-target");
    for (const badge of document.querySelectorAll(".drop-before, .is-dragging")) {
      badge.classList.remove("drop-before", "is-dragging");
    }
  };

  /**
   * The badges of the order box that stay put while one of them is dragged.
   * @returns their elements in list order
   */
  const restingBadges = (): HTMLElement[] =>
    [...orderZone.querySelectorAll<HTMLElement>("[data-item]")].filter(
      (badge) => badge.dataset["item"] !== dragged,
    );

  /**
   * Whether the dragged badge may be dropped into the order box (a new one only while there is room).
   * @returns true when a drop is accepted
   */
  const acceptsDrop = (): boolean => dragged !== null && (options.getOrder().includes(dragged) || !isFull());

  // Drag start/end for both boxes.
  for (const box of [orderZone, pool]) {
    box.addEventListener("dragstart", (event) => {
      const item = itemOf(event.target);
      if (item === null || !event.dataTransfer) return;
      dragged = item;
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", item);
      if (event.target instanceof HTMLElement) event.target.classList.add("is-dragging");
    });
    box.addEventListener("dragend", clearDragFeedback);
  }

  // Order box: accepts every badge (while there is room), inserts at the pointer.
  orderZone.addEventListener("dragover", (event) => {
    if (!acceptsDrop()) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    const resting = restingBadges();
    const index = dropIndexAt(
      resting.map((badge) => badge.getBoundingClientRect()),
      event.clientX,
      event.clientY,
    );
    for (const badge of resting) badge.classList.remove("drop-before");
    resting[index]?.classList.add("drop-before");
    orderZone.classList.add("is-drop-target");
  });
  orderZone.addEventListener("dragleave", (event) => {
    if (event.relatedTarget instanceof Node && orderZone.contains(event.relatedTarget)) return;
    orderZone.classList.remove("is-drop-target");
    for (const badge of orderZone.querySelectorAll(".drop-before")) badge.classList.remove("drop-before");
  });
  orderZone.addEventListener("drop", (event) => {
    if (dragged === null || !acceptsDrop()) return;
    event.preventDefault();
    const item = dragged;
    const index = dropIndexAt(
      restingBadges().map((badge) => badge.getBoundingClientRect()),
      event.clientX,
      event.clientY,
    );
    clearDragFeedback();
    commit(placeItem(options.getOrder(), item, index, options.max));
  });

  // Pool: dropping a listed badge here takes it out of the list (as long as the minimum stays).
  const poolAcceptsDrop = (): boolean =>
    dragged !== null && options.getOrder().includes(dragged) && canRemove();
  pool.addEventListener("dragover", (event) => {
    if (!poolAcceptsDrop()) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    pool.classList.add("is-drop-target");
  });
  pool.addEventListener("dragleave", () => pool.classList.remove("is-drop-target"));
  pool.addEventListener("drop", (event) => {
    if (dragged === null || !poolAcceptsDrop()) return;
    event.preventDefault();
    const item = dragged;
    clearDragFeedback();
    commit(removeItem(options.getOrder(), item, options.min));
  });

  // Keyboard and click alternatives.
  pool.addEventListener("click", (event) => {
    const item = itemOf(event.target);
    if (item === null || options.getOrder().includes(item)) return;
    commit(placeItem(options.getOrder(), item, options.getOrder().length, options.max));
  });
  orderZone.addEventListener("click", (event) => {
    if (!(event.target instanceof Element) || !event.target.closest(".badge-remove")) return;
    const item = itemOf(event.target);
    if (item !== null) commit(removeItem(options.getOrder(), item, options.min));
  });
  orderZone.addEventListener("keydown", (event) => {
    const item = itemOf(event.target);
    if (item === null || !(event.target instanceof HTMLElement) || !event.target.matches("[data-item]"))
      return;
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      commit(removeItem(options.getOrder(), item, options.min));
      orderZone.querySelector<HTMLElement>("[data-item]")?.focus();
    } else if (event.altKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      commit(shiftItem(options.getOrder(), item, event.key === "ArrowLeft" ? -1 : 1), item);
    }
  });

  render();
  return { render };
}
