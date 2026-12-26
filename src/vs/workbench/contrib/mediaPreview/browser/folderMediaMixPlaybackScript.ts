/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Keeps playback mode and auto-advance local to each section of an audio mix. */
export const folderMediaMixPlaybackScript = String.raw`
	const mixTracks = new Map();
	const pendingMixTracks = new Set();
	const sectionOf = index => index < backgroundCount ? 'background' : 'cues';
	const mixMode = index => document.getElementById(sectionOf(index) + '-playback')?.value;
	const formatMixGain = db => db === null ? labels.gainMuted : labels.gainDb.replace('{0}', (db > 0 ? '+' : '') + db.toFixed(2));
	const sectionGain = index => document.getElementById(sectionOf(index) + '-gain')?.valueAsNumber ?? 100;
	const committedSpeeds = new Map();
	const sectionSpeed = index => committedSpeeds.get(sectionOf(index)) ?? 1;
	const showTrackControls = section => document.getElementById(section + '-show-track-controls');
	const showSpeed = input => {
		const text = input.valueAsNumber.toFixed(2) + '×';
		input.nextElementSibling.value = text;
		input.setAttribute('aria-valuetext', text);
	};
	for (const section of ['background', 'cues']) {
		const showControls = showTrackControls(section);
		showControls?.addEventListener('change', () => {
			for (const [index, track] of mixTracks) {
				if (sectionOf(index) === section) { track.setControlsVisible(showControls.checked); }
			}
		});
		const speed = document.getElementById(section + '-speed');
		if (speed) {
			showSpeed(speed);
			speed.addEventListener('input', () => showSpeed(speed));
			speed.addEventListener('change', () => {
				committedSpeeds.set(section, speed.valueAsNumber);
				for (const [index, track] of mixTracks) {
					if (sectionOf(index) === section) { track.setSpeed(speed.valueAsNumber); }
				}
			});
		}
		const gain = document.getElementById(section + '-gain');
		gain?.addEventListener('input', () => {
			const text = formatMixGain(mixGainDb[gain.valueAsNumber]);
			gain.nextElementSibling.value = text;
			gain.setAttribute('aria-valuetext', text);
			for (const [index, track] of mixTracks) {
				if (sectionOf(index) === section) { track.setGain(gain.valueAsNumber); }
			}
		});
	}

	for (const id of ['background-playback', 'cues-playback']) {
		document.getElementById(id)?.addEventListener('change', () => {
			for (const [index, { player }] of mixTracks) { player.loop = mixMode(index) === 'loop'; }
			for (const index of pendingMixTracks) {
				if (mixMode(index) !== 'continue') { pendingMixTracks.delete(index); }
			}
		});
	}

	const continueAfter = (index, player, tracePlayback) => {
		const sectionEnd = index < backgroundCount ? backgroundCount : trackCount || Infinity;
		if (mixTracks.get(index)?.player !== player || mixMode(index) !== 'continue') { return; }
		for (let next = index + 1; next < sectionEnd; next++) {
			const track = mixTracks.get(next);
			if (track?.isUnavailable()) { tracePlayback('continue-skip-unavailable'); continue; }
			tracePlayback(track ? 'continue-next-loaded' : galleryDone ? 'continue-next-missing' : 'continue-load-next-page');
			if (track) { void track.startNext(); }
			else if (!galleryDone) { pendingMixTracks.add(next); vscode.postMessage({ type: 'more' }); }
			break;
		}
	};

	const registerMixTrack = (index, player, startNext, setGain, setSpeed, setControlsVisible, tracePlayback, isUnavailable) => {
		mixTracks.set(index, { player, startNext, setGain, setSpeed, setControlsVisible, isUnavailable });
		setControlsVisible(showTrackControls(sectionOf(index))?.checked ?? false);
		player.loop = mixMode(index) === 'loop';
		if (pendingMixTracks.delete(index) && mixMode(index) === 'continue') { void startNext(); }
		player.addEventListener('ended', () => continueAfter(index, player, tracePlayback));
	};
`;
