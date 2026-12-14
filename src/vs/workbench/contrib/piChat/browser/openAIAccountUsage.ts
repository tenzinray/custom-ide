/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { PiChatOpenAILimits } from '../common/pi-chat-openai-limits-types.js';

/** One account is usable only when both quotas are known; all blocking quotas must reset. */
export function getOpenAIAccountUsage(limits: PiChatOpenAILimits | undefined, now = Date.now()) {
	if (!limits?.fiveHour || !limits.weekly) { return { kind: 'unknown' } as const; }
	const blocked = (['fiveHour', 'weekly'] as const).filter(key => limits[key]!.usedPercent >= 100);
	const waiting = blocked.filter(key => limits[key]!.resetsAt * 1000 > now);
	const window = waiting.sort((a, b) => limits[b]!.resetsAt - limits[a]!.resetsAt)[0];
	if (window) { return { kind: 'blocked', window, resetsAt: limits[window]!.resetsAt } as const; }
	// A passed reset is not proof of fresh quota; wait for the next account-specific fetch.
	return blocked.length ? { kind: 'unknown' } as const : { kind: 'available', fiveHour: limits.fiveHour.usedPercent, weekly: limits.weekly.usedPercent } as const;
}
