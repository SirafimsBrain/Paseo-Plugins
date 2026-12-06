import { describe, expect, it } from "vitest";
import {
  cloudflaredTunnelProvider,
  findTunnelUrl,
  probeCloudflared,
  TUNNEL_PROVIDER_ID,
} from "../server/tunnel";

describe("tunnel provider (1.4.2)", () => {
  it("registers a plugin-scoped id, never the host-wide `cloudflared` (1.4.4)", () => {
    // Paseo 0.19.1 ships the built-in `cloudflared-tunnel` plugin, which owns
    // `cloudflared`; a second registration for that id aborts the plugin start.
    expect(TUNNEL_PROVIDER_ID).toBe("remote-control-cloudflared");
    expect(cloudflaredTunnelProvider(() => undefined).id).toBe(TUNNEL_PROVIDER_ID);
  });

  it("finds the quick-tunnel URL in cloudflared's banner", () => {
    const banner = [
      "2026-12-03T09:00:00Z INF Thank you for trying Cloudflare Tunnel.",
      "2026-12-03T09:00:01Z INF |  https://fancy-lamp-quiet-owl.trycloudflare.com  |",
      "2026-12-03T09:00:01Z INF \u2502  http://127.0.0.1:4310  |",
    ].join("\n");
    expect(findTunnelUrl(banner)).toBe("https://fancy-lamp-quiet-owl.trycloudflare.com");
  });

  it("returns null while only the local address is known", () => {
    expect(findTunnelUrl("INF \u2502  http://127.0.0.1:4310  |")).toBeNull();
    expect(findTunnelUrl("")).toBeNull();
  });

  it("does not mistake the console's own URL for a tunnel", () => {
    const text = "INF serving http://127.0.0.1:4310/console and http://localhost:4310";
    expect(findTunnelUrl(text)).toBeNull();
  });

  it("reports a missing binary as null instead of throwing", async () => {
    await expect(probeCloudflared("definitely-not-a-real-binary-xyz", 1_000)).resolves.toBeNull();
  });
});
