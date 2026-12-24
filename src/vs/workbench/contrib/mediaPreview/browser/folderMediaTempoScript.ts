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
	const addTempoControls = (heading, file, apply) => {
		const details = make('details', 'track-options');
		const summary = make('summary', '', '⋯');
		summary.setAttribute('aria-label', labels.trackOptions + ': ' + file.name);
		const panel = make('div', 'track-options-panel');
		const label = make('label', '', labels.speed);
		const speed = make('input');
		speed.type = 'number'; speed.min = '.5'; speed.max = '2'; speed.step = '.05'; speed.value = '1';
		speed.disabled = !file.nativeDrag;
		const status = make('div');
		status.setAttribute('role', 'status');
		let current = 1;
		let url;
		const replace = (rate, bytes) => {
			const previous = url;
			url = bytes ? URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' })) : undefined;
			if (url) { tempoUrls.add(url); }
			apply(url ?? file.url, rate);
			if (previous) { URL.revokeObjectURL(previous); tempoUrls.delete(previous); }
			current = rate;
		};
		speed.addEventListener('change', () => {
			const rate = speed.valueAsNumber;
			if (!Number.isFinite(rate) || rate < .5 || rate > 2) { speed.value = current; return; }
			audioTempoResults.delete(file.index);
			status.textContent = '';
			if (rate === current) { return; }
			if (rate === 1) { replace(1); return; }
			const request = ++tempoRequest;
			status.textContent = labels.preparingSpeed;
			audioTempoResults.set(file.index, data => {
				if (data.request !== request) { return; }
				audioTempoResults.delete(file.index);
				if (!data.bytes) { speed.value = current; status.textContent = labels.speedUnavailable; return; }
				status.textContent = '';
				replace(rate, data.bytes);
			});
			vscode.postMessage({ type: 'preview-tempo', index: file.index, request, speed: rate });
		});
		label.append(speed, '×');
		panel.append(label, status);
		details.append(summary, panel);
		heading.append(details);
	};
`;
