import { useEffect, useMemo } from "react";
import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { CommandCenterSurface } from "./command-center-surface";
import {
  libraryPanelScreenParams,
  libraryPanelTitle,
  type LibraryPanelParams,
} from "../shared/library-panel";
import { parseScreenParams } from "../shared/screen-params";

/**
 * The Command Center library as a workspace panel (0.17.0, Paseo 0.20.0).
 *
 * The screen stays: `openScreen` is the only route from a global context, and
 * `/cc` and the ⌘K rows keep using it. The panel is the workspace-scoped
 * surface — opened *beside* an agent through `workspaceLayout.open` — and it
 * renders the same `CommandCenterSurface`, so there is one library, not two.
 *
 * `params` are the panel's contract (`view`, `q`); they are mapped onto the
 * screen params the surface already parses, which keeps the two entry points
 * describing a destination the same way.
 */
export function CommandCenterLibraryPanel({
  theme,
  host,
  layout,
  params,
  tab,
  navigation,
  openScreen,
}: PluginWorkspacePanelProps<LibraryPanelParams>) {
  const screenParams = useMemo(() => libraryPanelScreenParams(params), [params]);
  const view = parseScreenParams(screenParams).view;

  const { setTitle } = tab;
  useEffect(() => {
    setTitle(libraryPanelTitle(view));
  }, [view, setTitle]);

  return (
    <CommandCenterSurface
      theme={theme}
      host={host}
      layout={layout}
      params={screenParams}
      navigation={navigation}
      openScreen={openScreen}
      initialQuery={params.q}
    />
  );
}
