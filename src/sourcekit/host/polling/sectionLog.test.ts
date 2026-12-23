import { describe, expect, it, vi } from "vitest";
import { SectionLog } from "./sectionLog";

const history = { name: "history", kind: "server", report: "server 500" };
const upstreams = { name: "upstreams", kind: "shape", report: "shape 200" };

function setup() {
  const log = { notice: vi.fn(), warn: vi.fn() };
  return { log, sections: new SectionLog(log, "Test") };
}

describe("SectionLog", () => {
  it("says nothing about complete answers", () => {
    const { log, sections } = setup();
    sections.report([]);
    sections.report([]);
    expect(log.warn).not.toHaveBeenCalled();
    expect(log.notice).not.toHaveBeenCalled();
  });

  it("names every missing section with its reason, once", () => {
    const { log, sections } = setup();
    sections.report([history, upstreams]);
    sections.report([history, upstreams]);
    expect(log.warn).toHaveBeenCalledTimes(1);
    const line = String(log.warn.mock.calls[0]?.[0]);
    expect(line).toContain("Test");
    expect(line).toContain("history: server 500; upstreams: shape 200");
  });

  it("reports again when another section is missing or one fails in another way", () => {
    const { log, sections } = setup();
    sections.report([history]);
    sections.report([history, upstreams]);
    sections.report([{ ...history, kind: "network" }, upstreams]);
    // Another status of the same kind is no news.
    sections.report([{ ...history, kind: "network", report: "network ECONNRESET" }, upstreams]);
    expect(log.warn).toHaveBeenCalledTimes(3);
  });

  it("notes once that the answer is complete again", () => {
    const { log, sections } = setup();
    sections.report([history]);
    sections.report([]);
    sections.report([]);
    expect(log.notice).toHaveBeenCalledTimes(1);
  });

  it("starts anew after a reset, without a line of its own", () => {
    const { log, sections } = setup();
    sections.report([history]);
    sections.reset();
    sections.report([]);
    expect(log.notice).not.toHaveBeenCalled();
    sections.report([history]);
    expect(log.warn).toHaveBeenCalledTimes(2);
  });
});
