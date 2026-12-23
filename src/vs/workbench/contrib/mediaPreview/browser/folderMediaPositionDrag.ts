/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isEqual } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';

const activeDrags = new WeakMap<Window, { resource: URI; position: string; clear(): void }>();

/** Native drags carry only a file; keep the playhead position alongside it in the source window. */
export function setFolderMediaPositionDrag(window: Window, resource: URI, position: unknown): void {
	const clearPrevious = activeDrags.get(window)?.clear;
	clearPrevious?.();
	if (typeof position !== 'string') { return; }
	const clock = /^(?:(?<hours>\d{1,6}):)?(?<minutes>\d{1,2}):(?<seconds>[0-5]\d)\.(?<milliseconds>\d{3})$/.exec(position)?.groups;
	if (!clock) { return; }
	const label = `${clock.hours ? `${clock.hours}h:` : ''}${clock.minutes}m:${clock.seconds}s.${clock.milliseconds}ms`;
	const listeners = new AbortController();
	const clear = () => {
		listeners.abort();
		window.clearTimeout(expiry);
		if (activeDrags.get(window)?.clear === clear) { activeDrags.delete(window); }
	};
	const expiry = window.setTimeout(clear, 60_000);
	activeDrags.set(window, { resource, position: label, clear });
	const options = { capture: true, signal: listeners.signal };
	for (const event of ['pointerdown', 'dragstart', 'dragend'] as const) { window.addEventListener(event, clear, options); }
	// Clear even when dropped elsewhere, but let the target consume the position first.
	window.addEventListener('drop', () => window.setTimeout(clear, 0), options);
}

export function takeFolderMediaPositionDrag(window: Window, resources: readonly URI[]): string | undefined {
	const drag = activeDrags.get(window);
	drag?.clear();
	return drag && resources.length === 1 && isEqual(drag.resource, resources[0]) ? drag.position : undefined;
}
