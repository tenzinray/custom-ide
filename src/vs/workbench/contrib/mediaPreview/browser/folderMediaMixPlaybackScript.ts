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
	for (const section of ['background', 'cues']) {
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

	const registerMixTrack = (index, player, startNext, setGain) => {
		mixTracks.set(index, { player, startNext, setGain });
		player.loop = mixMode(index) === 'loop';
		if (pendingMixTracks.delete(index) && mixMode(index) === 'continue') { void startNext(); }
		player.addEventListener('ended', () => {
			const next = index + 1;
			const sectionEnd = index < backgroundCount ? backgroundCount : trackCount || Infinity;
			if (mixTracks.get(index)?.player !== player || mixMode(index) !== 'continue' || next >= sectionEnd) { return; }
			const track = mixTracks.get(next);
			if (track) { void track.startNext(); }
			else if (!galleryDone) { pendingMixTracks.add(next); vscode.postMessage({ type: 'more' }); }
		});
	};
`;
