import { describe, expect, it } from "vitest";
import { createColorFollower } from "./colorFollowLogic";

/**
 * A follower on a pair of fake sliders.
 * @param shown the colours the sliders start with
 * @returns the follower, the sliders and how often they were moved
 */
function setup(shown = 10) {
  const sliders = { value: shown, locked: false, writes: 0 };
  const follower = createColorFollower<number>({
    read: () => sliders.value,
    write: (colors) => {
      sliders.value = colors;
      sliders.writes += 1;
    },
    lock: (locked) => {
      sliders.locked = locked;
    },
  });
  return { follower, sliders };
}

describe("createColorFollower", () => {
  it("saves what the sliders show while the switch has never been on", () => {
    const { follower, sliders } = setup(10);
    expect(follower.saved()).toBe(10);
    sliders.value = 20;
    expect(follower.saved()).toBe(20);
  });

  it("shows the borrowed colours and locks the sliders when the switch goes on", () => {
    const { follower, sliders } = setup(10);
    follower.sync(true, 99);
    expect(sliders.value).toBe(99);
    expect(sliders.locked).toBe(true);
  });

  it("keeps saving the own colours while borrowed ones are shown", () => {
    const { follower } = setup(10);
    follower.sync(true, 99);
    expect(follower.saved()).toBe(10);
  });

  it("follows the borrowed colours when they change, without losing the own ones", () => {
    const { follower, sliders } = setup(10);
    follower.sync(true, 99);
    follower.sync(true, 120);
    expect(sliders.value).toBe(120);
    expect(follower.saved()).toBe(10);
  });

  it("brings the own colours back and unlocks the sliders when the switch goes off", () => {
    const { follower, sliders } = setup(10);
    follower.sync(true, 99);
    follower.sync(false, 120);
    expect(sliders.value).toBe(10);
    expect(sliders.locked).toBe(false);
    expect(follower.saved()).toBe(10);
  });

  it("does not touch the sliders when the switch stays off", () => {
    const { follower, sliders } = setup(10);
    sliders.value = 33;
    follower.sync(false, 99);
    expect(sliders.value).toBe(33);
    expect(sliders.writes).toBe(0);
    expect(follower.saved()).toBe(33);
  });

  it("remembers the colours picked after the switch went off, and not the borrowed ones", () => {
    const { follower, sliders } = setup(10);
    follower.sync(true, 99);
    follower.sync(false, 99);
    sliders.value = 55;
    expect(follower.saved()).toBe(55);
    follower.sync(true, 99);
    expect(follower.saved()).toBe(55);
  });

  it("loads saved colours into the sliders, unlocked, with the switch off", () => {
    const { follower, sliders } = setup(10);
    follower.sync(true, 99);
    follower.load(42);
    expect(sliders.value).toBe(42);
    expect(sliders.locked).toBe(false);
    expect(follower.saved()).toBe(42);
  });

  it("remembers loaded colours for a switch that is turned on right after", () => {
    const { follower, sliders } = setup(10);
    follower.load(42);
    follower.sync(true, 99);
    expect(sliders.value).toBe(99);
    expect(follower.saved()).toBe(42);
    follower.sync(false, 99);
    expect(sliders.value).toBe(42);
  });

  it("works with a set of colours as well", () => {
    const sliders = { value: { a: 1, b: 2 } };
    const follower = createColorFollower({
      read: () => sliders.value,
      write: (colors) => {
        sliders.value = colors;
      },
      lock: () => undefined,
    });
    follower.sync(true, { a: 8, b: 9 });
    expect(follower.saved()).toEqual({ a: 1, b: 2 });
    follower.sync(false, { a: 8, b: 9 });
    expect(sliders.value).toEqual({ a: 1, b: 2 });
  });
});

describe("createColorFollower after a load", () => {
  it("saves what the sliders show afterwards, not an older own colour", () => {
    const { follower, sliders } = setup(10);
    follower.sync(true, 99);
    follower.load(42);
    sliders.value = 7;
    expect(follower.saved()).toBe(7);
  });
});
