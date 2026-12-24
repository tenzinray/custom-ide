/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Per-track speed controls and ownership of the temporary in-memory playback URLs. */
export const folderMediaTempoScript = String.raw`
	const audioTempoResults = new Map();
	const tempoUrls = new Set();
	let tempoRequest = 0;
	const resetTempo = () => {
		audioTempoResults.clear();
		for (const url of tempoUrls) { URL.revokeObjectURL(url); }
		tempoUrls.clear();
	};
	const addTempoControls = (panel, file, apply, isPlaying, onUnchanged, onFailure) => {
		const label = make('label', 'track-speed', labels.speed);
		const speed = make('input');
		speed.type = 'range'; speed.min = '.5'; speed.max = '2'; speed.step = '.05'; speed.value = file.nativeDrag ? sectionSpeed(file.index) : 1;
		speed.disabled = !file.nativeDrag;
		const output = make('output');
		const updateSpeed = () => {
			output.value = speed.valueAsNumber.toFixed(2) + '×';
			speed.setAttribute('aria-valuetext', output.value);
		};
		const status = make('div');
		status.setAttribute('role', 'status');
		let current = 1;
		let url;
		let pendingRate;
		const replace = (rate, bytes) => {
			const previous = url;
			url = bytes ? URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' })) : undefined;
			if (url) { tempoUrls.add(url); }
			apply(url ?? file.url, rate);
			if (previous) { URL.revokeObjectURL(previous); tempoUrls.delete(previous); }
			current = rate;
		};
		speed.addEventListener('input', updateSpeed);
		const prepare = () => {
			const rate = speed.valueAsNumber;
			if (!file.nativeDrag || rate === pendingRate) { return; }
			if (!Number.isFinite(rate) || rate < .5 || rate > 2) { speed.value = current; updateSpeed(); return; }
			audioTempoResults.delete(file.index);
			pendingRate = undefined;
			status.textContent = '';
			if (rate === current) { onUnchanged(); return; }
			if (rate === 1) { replace(1); return; }
			const request = ++tempoRequest;
			pendingRate = rate;
			status.textContent = labels.preparingSpeed;
			audioTempoResults.set(file.index, data => {
				if (data.request !== request) { return; }
				audioTempoResults.delete(file.index);
				pendingRate = undefined;
				if (!data.bytes) { speed.value = current; updateSpeed(); status.textContent = labels.speedUnavailable; onFailure(); return; }
				status.textContent = '';
				replace(rate, data.bytes);
			});
			vscode.postMessage({ type: 'preview-tempo', index: file.index, request, speed: rate });
		};
		const setSpeed = rate => {
			if (!file.nativeDrag) { return; }
			speed.value = rate;
			updateSpeed();
			if (isPlaying()) { prepare(); }
			else if (pendingRate !== rate) {
				audioTempoResults.delete(file.index);
				pendingRate = undefined;
				status.textContent = '';
			}
		};
		speed.addEventListener('change', () => setSpeed(speed.valueAsNumber));
		updateSpeed();
		label.append(speed, output);
		panel.append(label, status);
		return { setSpeed, prepare, get rate() { return speed.valueAsNumber; } };
	};
`;
