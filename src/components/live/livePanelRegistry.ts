import type { ComponentType } from 'react';
import type { ExecutionAccountState } from '../../services/execution';
import { RITHMIC_SOURCE_ID } from '../../services/providers/rithmic';
import { RithmicConnection } from './RithmicConnection';

export interface LivePanelBodyProps {
  snapshot: ExecutionAccountState;
}

/**
 * What a provider replaces in the live panel. Omitted parts use the standard
 * sign-in form and trading body, which adapt to the provider's fields and
 * capabilities. Replacements can reuse the building blocks in this folder.
 */
export interface LivePanelContribution {
  /** Rendered above the account, for providers that connect in their own way. */
  Connection?: ComponentType;
  /** Rendered once an account is loaded. */
  Body?: ComponentType<LivePanelBodyProps>;
}

const CONTRIBUTIONS = new Map<string, LivePanelContribution>([
  [RITHMIC_SOURCE_ID, { Connection: RithmicConnection }],
]);

export function registerLivePanel(providerId: string, contribution: LivePanelContribution): void {
  CONTRIBUTIONS.set(providerId, contribution);
}

export const getLivePanel = (providerId: string): LivePanelContribution => CONTRIBUTIONS.get(providerId) ?? {};
