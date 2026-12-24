/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const maxAudioMixGain = 150;

/** A multiplier of 1 is the original level; null dB represents mute (negative infinity). */
export function audioMixGainDb(multiplier: number): number | null {
	return multiplier === 0 ? null : Math.round(20 * Math.log10(multiplier) * 100) / 100;
}
