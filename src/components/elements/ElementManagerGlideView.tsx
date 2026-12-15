import React from 'react';
import { GlideGridShell, type GlideShellApi, type GlideShellConfig } from '../../lib/glideShell';

/**
 * Element Manager Glide view (roadmap 330) — the shared full-height
 * `GlideGridShell` (NOT the content-height `InlineGlideTable`) driven by
 * `buildElementGlideConfig`. The composition root supplies the config built
 * over the same `useRowBuffer` write engine as the classic table.
 */
export default function ElementManagerGlideView({
  config,
  headerTarget,
  apiRef,
  repaintToken,
}: {
  config: GlideShellConfig;
  headerTarget?: HTMLElement | null;
  apiRef?: React.MutableRefObject<GlideShellApi | null>;
  repaintToken?: unknown;
}) {
  return <GlideGridShell config={config} headerTarget={headerTarget} apiRef={apiRef} repaintToken={repaintToken} />;
}
