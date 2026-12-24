import { describe, expect, it } from "vitest";
import { presentConnection, type ConnectionView } from "./connectionView";
import { thrownMessage } from "../testUtils";

describe("presentConnection", () => {
  const idle = presentConnection({ kind: "idle" });

  it("idle: offers Connect, orientation disabled, preview dimmed", () => {
    expect(idle).toMatchObject({
      badgeState: "idle",
      buttonDisabled: false,
      orientationEnabled: false,
      previewLive: false,
    });
    expect(idle.statusText).not.toBe("");
    expect(idle.buttonLabel).not.toBe("");
    expect(idle.liveText).not.toBe("");
  });

  it("connecting: disables the button while an attempt runs", () => {
    const p = presentConnection({ kind: "connecting" });
    expect(p.buttonDisabled).toBe(true);
    expect(p.badgeState).toBe("connecting");
    expect(p.statusText).not.toBe("");
    expect(p.statusText).not.toBe(idle.statusText);
    expect(p.orientationEnabled).toBe(false);
  });

  it("connected: shows the port, offers Disconnect, goes live and enables orientation", () => {
    const p = presentConnection({ kind: "connected", portDesc: "USB 0x1a86:0x5722" });
    expect(p.badgeState).toBe("connected");
    expect(p.statusText).toContain("USB 0x1a86:0x5722");
    expect(p.buttonLabel).not.toBe(idle.buttonLabel);
    expect(p.liveText).not.toBe(idle.liveText);
    expect(p.orientationEnabled).toBe(true);
    expect(p.previewLive).toBe(true);
    expect(p.buttonDisabled).toBe(false);
  });

  it("error: shows the message as text (not only colour) and allows retrying", () => {
    const p = presentConnection({ kind: "error", failure: "other" });
    expect(p.badgeState).toBe("error");
    expect(p.statusText).not.toBe(idle.statusText);
    expect(p.hint).toBe("");
    expect(p.buttonLabel).toBe(idle.buttonLabel);
    expect(p.buttonDisabled).toBe(false);
    expect(p.previewLive).toBe(false);
  });

  it("error: says what the user can do when that is known", () => {
    const blocked = presentConnection({ kind: "error", failure: "portUnavailable" });
    const silent = presentConnection({ kind: "error", failure: "notResponding" });
    expect(blocked.hint).not.toBe("");
    expect(silent.hint).not.toBe("");
    expect(silent.hint).not.toBe(blocked.hint);
    expect(silent.statusText).not.toBe(blocked.statusText);
  });

  it("reconnecting: is neither idle nor locked, so the user can connect at once", () => {
    const p = presentConnection({ kind: "reconnecting" });
    expect(p.badgeState).toBe("connecting");
    expect(p.statusText).not.toBe(idle.statusText);
    expect(p.buttonDisabled).toBe(false);
  });

  it("has a hint only for a failure", () => {
    const views: ConnectionView[] = [
      { kind: "idle" },
      { kind: "connecting" },
      { kind: "reconnecting" },
      { kind: "connected", portDesc: "test port" },
    ];
    expect(views.map((view) => presentConnection(view).hint)).toEqual(["", "", "", ""]);
  });

  it("rejects an unknown kind", () => {
    expect(() => presentConnection({ kind: "bogus" } as never)).toThrow();
  });
});

describe("presentConnection shared parts", () => {
  const idle = presentConnection({ kind: "idle" });
  const views: ConnectionView[] = [
    { kind: "idle" },
    { kind: "connecting" },
    { kind: "connected", portDesc: "USB 0x1a86:0x5722" },
    { kind: "reconnecting" },
    { kind: "error", failure: "other" },
    { kind: "error", failure: "portUnavailable" },
    { kind: "error", failure: "notResponding" },
    { kind: "error", failure: "usbUnavailable" },
    { kind: "error", failure: "unsupported" },
  ];

  it.each(views)("$kind: always has a button label, a live text and a status text", (view) => {
    const p = presentConnection(view);
    expect(p.buttonLabel).not.toBe("");
    expect(p.liveText).not.toBe("");
    expect(p.statusText).not.toBe("");
  });

  it.each(views.filter((view) => view.kind !== "connected"))(
    "$kind: offers Connect, shows OFF, keeps orientation disabled and the preview dimmed",
    (view) => {
      const p = presentConnection(view);
      expect(p.buttonLabel).toBe(idle.buttonLabel);
      expect(p.liveText).toBe(idle.liveText);
      expect(p.orientationEnabled).toBe(false);
      expect(p.previewLive).toBe(false);
    },
  );

  it("describes the unknown kind in the error it throws", () => {
    expect(thrownMessage(() => presentConnection({ kind: "bogus" } as never))).not.toBe("");
  });
});
