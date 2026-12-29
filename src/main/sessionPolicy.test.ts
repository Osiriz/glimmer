import { beforeEach, describe, expect, it, vi } from "vitest";

const { defaultSession, websiteSession, electron } = vi.hoisted(() => {
  const mainSession = {
    setPermissionCheckHandler: vi.fn(),
    setPermissionRequestHandler: vi.fn(),
    setDevicePermissionHandler: vi.fn(),
    on: vi.fn(),
  };
  const otherSession = {
    setPermissionCheckHandler: vi.fn(),
    setPermissionRequestHandler: vi.fn(),
    setDevicePermissionHandler: vi.fn(),
    on: vi.fn(),
  };
  return {
    defaultSession: mainSession,
    websiteSession: otherSession,
    electron: {
      app: { on: vi.fn() },
      session: { defaultSession: mainSession, fromPartition: vi.fn(() => otherSession) },
    },
  };
});

vi.mock("electron", () => electron);

import {
  applyMainSessionPolicy,
  applyWebsiteSessionPolicy,
  refuseClientCertificates,
  WEBSITE_PARTITION,
} from "./sessionPolicy";

const mainContents = { id: "main" };
const otherContents = { id: "other" };

beforeEach(() => {
  vi.clearAllMocks();
});

/**
 * Install the policy and return the handlers it set.
 * @param current the web contents of the main window
 * @returns the check, request and device handlers
 */
function install(current: unknown) {
  applyMainSessionPolicy(() => current as never);
  return {
    check: defaultSession.setPermissionCheckHandler.mock.calls[0]![0] as (c: unknown, p: string) => boolean,
    request: defaultSession.setPermissionRequestHandler.mock.calls[0]![0] as (
      c: unknown,
      p: string,
      callback: (granted: boolean) => void,
    ) => void,
    device: defaultSession.setDevicePermissionHandler.mock.calls[0]![0] as (d: {
      deviceType: string;
    }) => boolean,
  };
}

describe("applyMainSessionPolicy", () => {
  it("allows serial for the main renderer only", () => {
    const { check } = install(mainContents);
    expect(check(mainContents, "serial")).toBe(true);
    expect(check(otherContents, "serial")).toBe(false);
    expect(check(null, "serial")).toBe(false);
  });

  it("denies every other permission, even for the main renderer", () => {
    const { check } = install(mainContents);
    expect(check(mainContents, "camera")).toBe(false);
  });

  it("answers permission requests by the same rule", () => {
    const { request } = install(mainContents);
    const callback = vi.fn();
    request(mainContents, "serial", callback);
    request(otherContents, "serial", callback);
    request(mainContents, "notifications", callback);
    expect(callback.mock.calls).toEqual([[true], [false], [false]]);
  });

  it("accepts serial devices and nothing else", () => {
    const { device } = install(mainContents);
    expect(device({ deviceType: "serial" })).toBe(true);
    expect(device({ deviceType: "hid", device: {} } as { deviceType: string })).toBe(false);
  });

  it("denies everything while there is no main window", () => {
    const { check } = install(null);
    expect(check(mainContents, "serial")).toBe(false);
  });
});

describe("applyWebsiteSessionPolicy", () => {
  it("isolates the website in its own persistent partition", () => {
    applyWebsiteSessionPolicy();
    expect(electron.session.fromPartition).toHaveBeenCalledWith(WEBSITE_PARTITION);
    expect(WEBSITE_PARTITION.startsWith("persist:")).toBe(true);
  });

  it("denies every permission, request and device", () => {
    applyWebsiteSessionPolicy();
    expect((websiteSession.setPermissionCheckHandler.mock.calls[0]![0] as () => boolean)()).toBe(false);
    const callback = vi.fn();
    (websiteSession.setPermissionRequestHandler.mock.calls[0]![0] as (...a: unknown[]) => void)(
      {},
      "camera",
      callback,
    );
    expect(callback).toHaveBeenCalledWith(false);
    expect((websiteSession.setDevicePermissionHandler.mock.calls[0]![0] as () => boolean)()).toBe(false);
  });

  it("cancels downloads", () => {
    applyWebsiteSessionPolicy();
    expect(websiteSession.on.mock.calls[0]![0]).toBe("will-download");
    const event = { preventDefault: vi.fn() };
    (websiteSession.on.mock.calls[0]![1] as (e: typeof event) => void)(event);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
  });
});

describe("applyMainSessionPolicy without a main window or a requester", () => {
  it("never treats a missing requester as the missing main window", () => {
    const { check, request } = install(null);
    expect(check(null, "serial")).toBe(false);
    const callback = vi.fn();
    request(null, "serial", callback);
    expect(callback).toHaveBeenCalledWith(false);
  });
});

describe("refuseClientCertificates", () => {
  it("answers a page that asks for a certificate with none", () => {
    refuseClientCertificates();
    const [event, handler] = electron.app.on.mock.calls[0] as unknown as [
      string,
      (...args: unknown[]) => void,
    ];
    expect(event).toBe("select-client-certificate");
    const preventDefault = vi.fn();
    const callback = vi.fn();
    handler({ preventDefault }, {}, "https://example.com/", [{ issuerName: "Company CA" }], callback);
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledWith();
  });
});
