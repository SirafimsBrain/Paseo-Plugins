import { z } from "zod";
import type { ScreenView } from "./screen-params";

/**
 * The library panel (0.17.0, Paseo 0.20.0): the Command Center as a workspace
 * tab rather than only a full screen.
 *
 * `params.view` chooses the tab, `params.q` seeds the search box. The identity
 * keys on the view alone, so `q` acts as a retargeting hint: opening *Commands*
 * with a new search reuses the Commands tab and updates its params in place
 * instead of adding a tab per query.
 */
export const LIBRARY_PANEL_ID = "command-center-library";

const VIEWS = ["library", "history", "schedules", "dashboard"] as const;

export const libraryPanelParams = z.object({
  view: z.enum(VIEWS).optional(),
  /** Initial search text for the library tab (max 200 characters). */
  q: z.string().max(200).optional(),
});

export type LibraryPanelParams = z.infer<typeof libraryPanelParams>;

export function libraryPanelIdentity(params: Readonly<LibraryPanelParams>): string {
  return params.view ?? "library";
}

/** Tab title: the place the panel is showing, not the generic plugin name. */
export function libraryPanelTitle(view: ScreenView): string {
  switch (view) {
    case "history":
      return "Command Center — History";
    case "schedules":
      return "Command Center — Schedules";
    case "dashboard":
      return "Command Center — Dashboard";
    default:
      return "Command Center — Commands";
  }
}

/**
 * The screen params the shared surface reads. `q` is carried in the same record
 * so a panel and a screen deep link describe the same destination.
 */
export function libraryPanelScreenParams(
  params: Readonly<LibraryPanelParams>,
): Record<string, string> {
  const record: Record<string, string> = { view: params.view ?? "library" };
  if (params.q !== undefined && params.q.length > 0) record.q = params.q;
  return record;
}
