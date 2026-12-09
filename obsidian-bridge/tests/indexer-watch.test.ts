import { describe, expect, it } from "vitest";
import { describeWatchFailure } from "../server/indexer";

/**
 * 0.32.0: a full inotify table surfaces as `ENOSPC`, which reads like a disk
 * error. The status line now says what to change and that indexing continues on
 * the reconcile timer.
 */
describe("describeWatchFailure", () => {
  it("explains ENOSPC as a watch limit, not a disk error", () => {
    const error = Object.assign(new Error("ENOSPC: no space left on device, watch"), {
      code: "ENOSPC",
    });
    const text = describeWatchFailure(error);
    expect(text).toContain("fs.inotify.max_user_watches");
    expect(text).toContain("reconcile timer");
  });

  it("detects the code even when the message is plain", () => {
    const error = Object.assign(new Error("too many watches"), { code: "ENOSPC" });
    expect(describeWatchFailure(error)).toContain("fs.inotify.max_user_watches");
  });

  it("passes any other failure through unchanged", () => {
    expect(describeWatchFailure(new Error("EACCES: permission denied"))).toBe(
      "EACCES: permission denied",
    );
    expect(describeWatchFailure("plain text")).toBe("plain text");
  });
});
