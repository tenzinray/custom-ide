/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Audio review controls. A range is saved only after both endpoints are set. */
export const folderMediaAudioSelectionScript = String.raw`
	const addAudioSelection = (row, waveform, index, position, duration) => {
		const controls = make('div', 'media-actions');
		const marker = make('div', 'track-selection-marker');
		marker.setAttribute('aria-hidden', 'true');
		waveform.append(marker);
		const primary = make('button', 'media-action', selection === 'range' ? labels.setStart : labels.markPosition);
		primary.type = 'button';
		const readout = make('span', 'track-selection-label');
		readout.setAttribute('aria-live', 'polite');
		let pendingStart;
		let endButton;
		const save = value => vscode.postMessage({ type: 'decision', index, ...value });
		const render = () => {
			const saved = decisions.get(index);
			const start = pendingStart ?? (selection === 'range' ? saved?.start : saved?.position);
			const end = pendingStart === undefined ? saved?.end : undefined;
			const total = duration();
			primary.disabled = !total;
			if (endButton) { endButton.disabled = !total || pendingStart === undefined; }
			marker.hidden = start === undefined || !total || start > total;
			if (!marker.hidden) {
				marker.style.left = 'min(' + (start / total * 100) + '%, calc(100% - 2px))';
				marker.style.width = end === undefined ? '2px' : ((Math.min(end, total) - start) / total * 100) + '%';
			}
			readout.textContent = start === undefined ? '' : timeLabel(start, true) + (end === undefined ? (pendingStart === undefined ? '' : ' – …') : ' – ' + timeLabel(end, true));
		};
		const time = () => Math.round(Math.min(position(), duration()) * 1000) / 1000;
		primary.addEventListener('click', () => {
			if (selection === 'position') { save({ position: time() }); }
			else { pendingStart = time(); render(); }
		});
		controls.append(primary);
		if (selection === 'range') {
			endButton = make('button', 'media-action', labels.setEnd);
			endButton.type = 'button';
			endButton.addEventListener('click', () => {
				const end = time();
				if (pendingStart === undefined || end <= pendingStart) { readout.textContent = labels.endAfterStart; return; }
				save({ start: pendingStart, end });
				pendingStart = undefined;
				render();
			});
			controls.append(endButton);
		}
		controls.append(readout);
		row.append(controls);
		selectionRows.set(index, render);
		return render;
	};
`;
