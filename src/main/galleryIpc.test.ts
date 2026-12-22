import { beforeEach, describe, expect, it, vi } from "vitest";

const { handlers, env, access } = vi.hoisted(() => {
  const registry = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  return {
    handlers: registry,
    env: {
      ipc: {
        handle: vi.fn((channel: string, handler: never) => registry.set(channel, handler)),
        on: vi.fn(),
      },
      dataDir: "data-dir",
      pickPath: vi.fn(),
    },
    access: {
      adoptPickedFolder: vi.fn(),
      useSavedFolder: vi.fn(),
      readImage: vi.fn(),
      options: null as unknown,
    },
  };
});

vi.mock("../core/gallery", () => ({
  GalleryAccess: class {
    adoptPickedFolder = access.adoptPickedFolder;
    useSavedFolder = access.useSavedFolder;
    readImage = access.readImage;
    constructor(options: unknown) {
      access.options = options;
    }
  },
}));

import * as path from "node:path";
import { registerGalleryIpc } from "./galleryIpc";

const log = { warn: vi.fn() };
const event = { sender: {}, senderFrame: null };

/**
 * Call a registered handler.
 * @param channel the IPC channel
 * @param args the arguments after the event
 * @returns the handler's result
 */
function call(channel: string, ...args: unknown[]): Promise<unknown> {
  return Promise.resolve(handlers.get(channel)?.(event, ...args));
}

let authorized = true;

beforeEach(() => {
  vi.clearAllMocks();
  handlers.clear();
  authorized = true;
  registerGalleryIpc(() => authorized, env as never, log);
});

describe("registerGalleryIpc", () => {
  it("keeps the confirmed folder in the environment's data folder", () => {
    expect(access.options).toMatchObject({ stateFile: path.join("data-dir", "gallery.json"), log });
  });

  it("registers the three channels", () => {
    expect([...handlers.keys()].toSorted()).toEqual([
      "gallery:pickFolder",
      "gallery:readImage",
      "gallery:useFolder",
    ]);
  });

  it.each([
    ["gallery:pickFolder", []],
    ["gallery:useFolder", ["C:\\pics"]],
    ["gallery:readImage", ["C:\\pics\\a.png"]],
  ])("%s refuses an unauthorized sender", async (channel, args) => {
    authorized = false;
    await expect(call(channel, ...args)).rejects.toThrow();
    expect(access.adoptPickedFolder).not.toHaveBeenCalled();
    expect(access.useSavedFolder).not.toHaveBeenCalled();
    expect(access.readImage).not.toHaveBeenCalled();
  });

  it.each([
    ["gallery:pickFolder", ["unexpected"]],
    ["gallery:useFolder", []],
    ["gallery:readImage", [42]],
  ])("%s refuses malformed arguments", async (channel, args) => {
    await expect(call(channel, ...args)).rejects.toThrow();
  });
});

describe("gallery:pickFolder", () => {
  it("adopts the folder the user picked in the dialog", async () => {
    env.pickPath.mockResolvedValue("C:\\pics");
    access.adoptPickedFolder.mockResolvedValue({ folder: "C:\\pics", files: [] });
    await expect(call("gallery:pickFolder")).resolves.toEqual({ folder: "C:\\pics", files: [] });
    expect(env.pickPath).toHaveBeenCalledWith(expect.objectContaining({ kind: "folder" }));
    expect(access.adoptPickedFolder).toHaveBeenCalledWith("C:\\pics");
  });

  it("returns null when no folder was picked (cancelled, or no window)", async () => {
    env.pickPath.mockResolvedValue(null);
    await expect(call("gallery:pickFolder")).resolves.toBeNull();
    expect(access.adoptPickedFolder).not.toHaveBeenCalled();
  });

  it("returns null on a platform without a folder picker", async () => {
    const withoutPicker = { ...env, pickPath: undefined };
    registerGalleryIpc(() => authorized, withoutPicker as never, log);
    await expect(call("gallery:pickFolder")).resolves.toBeNull();
    expect(access.adoptPickedFolder).not.toHaveBeenCalled();
  });
});

describe("the other channels", () => {
  it("restores the saved folder", async () => {
    access.useSavedFolder.mockResolvedValue({ folder: "C:\\pics", files: [] });
    await expect(call("gallery:useFolder", "C:\\pics")).resolves.toEqual({ folder: "C:\\pics", files: [] });
    expect(access.useSavedFolder).toHaveBeenCalledWith("C:\\pics");
  });

  it("reads an image", async () => {
    access.readImage.mockResolvedValue("data:image/png;base64,AA==");
    await expect(call("gallery:readImage", "C:\\pics\\a.png")).resolves.toBe("data:image/png;base64,AA==");
    expect(access.readImage).toHaveBeenCalledWith("C:\\pics\\a.png");
  });

  it("keeps the file path (and the user name in it) out of a read error", async () => {
    access.readImage.mockRejectedValueOnce(
      new Error("EBUSY: resource busy or locked, open 'C:\\Users\\someone\\Pictures\\a.png'"),
    );
    const error = await call("gallery:readImage", "C:\\pics\\a.png").catch((reason: unknown) => reason);
    expect(String(error)).toContain("EBUSY");
    expect(String(error)).not.toContain("someone");
  });

  it.each([
    ["gallery:useFolder", "useSavedFolder"],
    ["gallery:pickFolder", "adoptPickedFolder"],
  ] as const)("keeps the folder path out of an error of %s", async (channel, method) => {
    if (channel === "gallery:pickFolder") {
      env.pickPath.mockResolvedValueOnce("C:\\Users\\someone\\pics");
    }
    access[method].mockRejectedValueOnce(
      new Error("EPERM: operation not permitted, scandir 'C:\\Users\\someone\\pics'"),
    );
    const args = channel === "gallery:useFolder" ? ["C:\\Users\\someone\\pics"] : [];
    const error = await call(channel, ...args).catch((reason: unknown) => reason);
    expect(String(error)).toContain("EPERM");
    expect(String(error)).not.toContain("someone");
  });

  it("passes a read failure that is no Error object on without a path", async () => {
    access.readImage.mockRejectedValueOnce("plain C:\\Users\\someone\\a.png");
    const error = await call("gallery:readImage", "C:\\pics\\a.png").catch((reason: unknown) => reason);
    expect(String(error)).not.toContain("someone");
  });
});

describe("registerGalleryIpc details", () => {
  it("does not open the dialog for an unauthorized sender", async () => {
    authorized = false;
    await expect(call("gallery:pickFolder")).rejects.toThrow();
    expect(env.pickPath).not.toHaveBeenCalled();
  });

  it.each([
    ["gallery:pickFolder", []],
    ["gallery:useFolder", ["C:\\pics"]],
    ["gallery:readImage", ["C:\\pics\\a.png"]],
  ])("%s explains the refusal of an unauthorized sender", async (channel, args) => {
    authorized = false;
    const error = await call(channel, ...args).then(
      () => null,
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toBe("");
  });

  it("gives the dialog a title", async () => {
    env.pickPath.mockResolvedValue(null);
    await call("gallery:pickFolder");
    expect(env.pickPath.mock.calls[0]?.[0]).toMatchObject({
      title: expect.stringMatching(/\S/),
    });
  });
});
