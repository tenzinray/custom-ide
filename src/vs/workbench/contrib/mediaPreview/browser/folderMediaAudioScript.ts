/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Playback and seek controls for the folder audio list, with one active track at a time. */
export const folderMediaAudioScript = String.raw`
	let playing;
	const visibleTracks = new Map();
	const tracks = new WeakMap();
	let decoding = false;

	const timeLabel = seconds => {
		const whole = Math.floor(seconds);
		const minutes = Math.floor(whole / 60);
		const secs = String(whole % 60).padStart(2, '0');
		return minutes < 60 ? minutes + ':' + secs : Math.floor(minutes / 60) + ':' + String(minutes % 60).padStart(2, '0') + ':' + secs;
	};

	const waveformCanvas = (peaks, color) => {
		const canvas = make('canvas');
		canvas.width = waveformBars * 3;
		canvas.height = 44;
		canvas.setAttribute('aria-hidden', 'true');
		const context = canvas.getContext('2d');
		context.fillStyle = color;
		for (let index = 0; index < peaks.length; index++) {
			const size = Math.min(canvas.height, Math.max(1, peaks[index] * canvas.height));
			context.fillRect(index * 3, (canvas.height - size) / 2, 2, size);
		}
		return canvas;
	};

	const decodeVisible = async () => {
		if (decoding) { return; }
		decoding = true;
		try {
			for (const [element, track] of visibleTracks) {
				visibleTracks.delete(element);
				if (!element.isConnected) { continue; }
				audioObserver.unobserve(element);
				track.player.preload = 'metadata';
				try {
					const { peaks, duration } = await readWaveform(track.file.url, track.file.name);
					if (!element.isConnected) { continue; }
					track.setWaveform(peaks, duration);
				} catch (error) {
					if (element.isConnected) { track.setWaveformError(error instanceof WaveformSizeError ? labels.waveformTooLarge : labels.waveformUnavailable); }
				}
			}
		} finally { decoding = false; }
	};

	const audioObserver = new IntersectionObserver(entries => {
		for (const { target, isIntersecting } of entries) {
			if (isIntersecting) { visibleTracks.set(target, tracks.get(target)); }
			else { visibleTracks.delete(target); }
		}
		void decodeVisible();
	});

	const resetAudioRows = () => {
		playing?.pause();
		playing = undefined;
		audioObserver.disconnect();
		visibleTracks.clear();
	};

	const addAudioTrack = (row, file) => {
		const controls = make('div', 'track-controls');
		const toggle = make('button', 'track-toggle');
		toggle.type = 'button';
		const clock = make('span', 'track-clock');
		const waveform = make('div', 'waveform');
		const played = make('div', 'played-waveform');
		const seek = make('input', 'waveform-seek');
		seek.type = 'range';
		seek.min = 0;
		seek.max = 1000;
		seek.step = 1;
		seek.value = 0;
		seek.disabled = true;
		seek.setAttribute('aria-label', labels.seek + ': ' + file.name);
		const hint = make('div', 'fallback track-hint');
		const player = make('audio');
		player.hidden = true;
		player.preload = 'none';
		player.src = file.url;
		let waveformDuration;
		let seekPending;
		let unavailable = false;
		let playRequested = false;
		const duration = () => Number.isFinite(player.duration) && player.duration > 0 ? player.duration : waveformDuration;
		const update = () => {
			const total = duration();
			const position = seekPending ?? player.currentTime;
			const progress = total ? Math.min(1, position / total) : 0;
			waveform.style.setProperty('--played', (progress * 100) + '%');
			seek.value = Math.round(progress * 1000);
			seek.disabled = unavailable || !total;
			clock.textContent = timeLabel(position) + ' / ' + (total ? timeLabel(total) : '–:––');
			seek.setAttribute('aria-valuetext', clock.textContent);
			const paused = player.paused && !playRequested;
			toggle.textContent = paused ? '▶' : 'Ⅱ';
			const label = paused ? labels.play : labels.pause;
			toggle.setAttribute('aria-label', label + ': ' + file.name);
			toggle.title = label;
		};
		const playbackFailed = () => {
			playRequested = false;
			unavailable = true;
			toggle.disabled = true;
			hint.textContent = labels.audioUnavailable;
			update();
		};
		toggle.addEventListener('click', async () => {
			if (!player.paused || playRequested) {
				playRequested = false;
				player.pause();
				update();
				return;
			}
			if (playing !== player) { playing?.pause(); playing = player; }
			playRequested = true;
			update();
			try { await player.play(); }
			catch (error) { if (error.name !== 'AbortError') { playbackFailed(); } }
			finally { playRequested = false; update(); }
		});
		seek.addEventListener('input', () => {
			const total = duration();
			if (!total) { return; }
			const position = Number(seek.value) / 1000 * total;
			if (player.readyState) { player.currentTime = position; }
			else { seekPending = position; player.preload = 'metadata'; }
			update();
		});
		player.addEventListener('loadedmetadata', () => {
			if (seekPending !== undefined) {
				player.currentTime = Math.min(seekPending, duration() ?? seekPending);
				seekPending = undefined;
			}
			update();
		});
		for (const type of ['timeupdate', 'durationchange', 'seeking', 'play', 'pause', 'ended']) { player.addEventListener(type, update); }
		player.addEventListener('error', playbackFailed, { once: true });
		waveform.append(played, seek);
		controls.append(toggle, waveform, clock);
		row.append(controls, hint, player);
		tracks.set(controls, {
			file, player,
			setWaveform(peaks, seconds) {
				waveformDuration = seconds;
				waveform.prepend(waveformCanvas(peaks, getComputedStyle(waveform).color));
				played.append(waveformCanvas(peaks, getComputedStyle(played).color));
				waveform.classList.add('has-peaks');
				update();
			},
			setWaveformError(message) { if (!unavailable) { hint.textContent = message; } },
		});
		audioObserver.observe(controls);
		update();
	};
`;
