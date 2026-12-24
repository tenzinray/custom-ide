/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Keeps playback mode and auto-advance local to each section of an audio mix. */
export const folderMediaMixPlaybackScript = String.raw`
	const mixTracks = new Map();
	const pendingMixTracks = new Set();
	const mixMode = index => document.getElementById(index < backgroundCount ? 'background-playback' : 'cues-playback')?.value;

	for (const id of ['background-playback', 'cues-playback']) {
		document.getElementById(id)?.addEventListener('change', () => {
			for (const [index, { player }] of mixTracks) { player.loop = mixMode(index) === 'loop'; }
			for (const index of pendingMixTracks) {
				if (mixMode(index) !== 'continue') { pendingMixTracks.delete(index); }
			}
		});
	}

	const registerMixTrack = (index, player, startNext) => {
		mixTracks.set(index, { player, startNext });
		player.loop = mixMode(index) === 'loop';
		if (pendingMixTracks.delete(index) && mixMode(index) === 'continue') { void startNext(); }
		player.addEventListener('ended', () => {
			const next = index + 1;
			const sectionEnd = index < backgroundCount ? backgroundCount : trackCount;
			if (mixTracks.get(index)?.player !== player || mixMode(index) !== 'continue' || next >= sectionEnd) { return; }
			const track = mixTracks.get(next);
			if (track) { void track.startNext(); }
			else { pendingMixTracks.add(next); vscode.postMessage({ type: 'more' }); }
		});
	};
`;
