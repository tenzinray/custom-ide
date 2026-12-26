/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Playback and seek controls for audio rows; ordinary galleries play one track at a time. */
export const folderMediaAudioScript = String.raw`
	let playing;
	let mixAudioContext;
	let currentRow;
	const visibleTracks = new Map();
	const tracks = new WeakMap();
	let decoding = false;

	const timeLabel = (seconds, showMilliseconds = false) => {
		const milliseconds = Math.floor(seconds * 1000);
		const whole = Math.floor(milliseconds / 1000);
		const minutes = Math.floor(whole / 60);
		const secs = String(whole % 60).padStart(2, '0');
		const label = minutes < 60 ? minutes + ':' + secs : Math.floor(minutes / 60) + ':' + String(minutes % 60).padStart(2, '0') + ':' + secs;
		return showMilliseconds ? label + '.' + String(milliseconds % 1000).padStart(3, '0') : label;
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
		for (const { player } of mixTracks.values()) { player.pause(); }
		mixTracks.clear();
		if (mixAudioContext) {
			void mixAudioContext.close().catch(() => {});
			mixAudioContext = undefined;
		}
		pendingMixTracks.clear();
		resetTempo();
		playing?.pause();
		playing = undefined;
		currentRow = undefined;
		audioObserver.disconnect();
		visibleTracks.clear();
	};

	const addAudioTrack = (row, file, heading) => {
		const controls = make('div', 'track-controls');
		const toggle = make('button', 'track-toggle');
		toggle.type = 'button';
		const clock = make('span', 'track-clock');
		const positionLabel = make('span');
		const durationLabel = make('span');
		clock.append(positionLabel, ' / ', durationLabel);
		const waveform = make('div', 'waveform');
		const played = make('div', 'played-waveform');
		const playhead = make('div', 'waveform-playhead');
		const seek = make('input', 'waveform-seek');
		seek.type = 'range';
		seek.min = 0;
		seek.max = 0;
		seek.step = .001;
		seek.value = 0;
		seek.disabled = true;
		seek.setAttribute('aria-label', labels.seek + ': ' + file.name);
		const hint = make('div', 'fallback track-hint');
		const player = make('audio');
		player.hidden = true;
		player.preload = 'none';
		player.crossOrigin = 'anonymous';
		player.src = file.url;
		let gainNode;
		let multiplier = sectionGain(file.index) / 100;
		let tempo = 1;
		let resumeAfterTempo = false;
		const positionInSource = () => seekPending ?? player.currentTime * tempo;
		const setGainMultiplier = value => {
			multiplier = value / 100;
			if (gainNode) { gainNode.gain.setTargetAtTime(multiplier, mixAudioContext.currentTime, .015); }
		};
		let setTrackGain = setGainMultiplier;
		let waveformDuration;
		let seekPending = file.startAt;
		let initialCue = seekPending !== undefined;
		let unavailable = false;
		let playRequested = false;
		let continuing = false;
		let frame;
		let lastPosition;
		let lastTotal;
		clock.draggable = true;
		clock.addEventListener('dragstart', event => dragGalleryResource(event, file, timeLabel(positionInSource(), true)));
		const duration = () => Number.isFinite(player.duration) && player.duration > 0 ? (tempo === 1 ? player.duration : waveformDuration ?? player.duration * tempo) : waveformDuration;
		const reset = file.startAt === undefined ? undefined : make('button', 'track-reset', '↶');
		if (reset) {
			reset.type = 'button';
			reset.title = labels.resetCue;
			reset.setAttribute('aria-label', labels.resetCue);
			reset.addEventListener('click', () => seekTo(file.startAt, true));
		}
		const paintPosition = (position, total) => {
			const progress = total ? Math.min(1, position / total) : 0;
			if (position !== lastPosition || total !== lastTotal) {
				waveform.style.setProperty('--played', (progress * 100) + '%');
				positionLabel.textContent = timeLabel(position, true);
				lastPosition = position;
				lastTotal = total;
			}
			return progress;
		};
		const stopAnimation = () => {
			if (frame !== undefined) { cancelAnimationFrame(frame); frame = undefined; }
		};
		const animate = () => {
			frame = undefined;
			if ((!mix && playing !== player) || player.paused || player.ended || !row.isConnected) { return; }
			paintPosition(positionInSource(), duration());
			frame = requestAnimationFrame(animate);
		};
		const update = () => {
			const total = duration();
			const position = positionInSource();
			paintPosition(position, total);
			seek.max = total ?? 0;
			seek.value = Math.min(position, total ?? 0);
			seek.disabled = unavailable || !total;
			if (reset) { reset.disabled = unavailable || (total !== undefined && file.startAt >= total); }
			durationLabel.textContent = total ? timeLabel(total) : '–:––';
			seek.setAttribute('aria-valuetext', clock.textContent);
			renderSelection?.();
			const paused = (player.paused || player.ended) && !playRequested && !resumeAfterTempo;
			toggle.classList.toggle('is-playing', !paused);
			if (mix) { row.classList.toggle('is-mix-playing', !player.paused && !player.ended && !unavailable); }
			const label = paused ? labels.play : labels.pause;
			toggle.setAttribute('aria-label', label + ': ' + file.name);
			toggle.title = label;
		};
		const tracePlayback = (event, error) => vscode.postMessage({
			type: 'playback-diagnostic', index: file.index, event,
			state: {
				readyState: player.readyState, networkState: player.networkState,
				paused: player.paused, ended: player.ended, seeking: player.seeking,
				position: player.currentTime, duration: player.duration, tempo,
				audioContext: mixAudioContext?.state, source: player.src.startsWith('blob:') ? 'tempo-preview' : 'original',
				activation: navigator.userActivation?.isActive, wasActivated: navigator.userActivation?.hasBeenActive,
				mediaErrorCode: player.error?.code, mediaErrorMessage: player.error?.message,
				errorName: error?.name, errorMessage: error?.message,
			},
		});
		const playbackFailed = () => {
			const skip = continuing;
			continuing = false;
			playRequested = false;
			unavailable = true;
			toggle.disabled = true;
			stopAnimation();
			hint.classList.remove('is-warning');
			hint.classList.add('is-unavailable');
			hint.textContent = labels.audioUnavailable;
			update();
			if (skip) { queueMicrotask(() => continueAfter(file.index, player, tracePlayback)); }
		};
		const play = async () => {
			if (unavailable || (!player.paused && !player.ended) || playRequested) { return; }
			if (!mix && playing !== player) { playing?.pause(); playing = player; }
			if (tempoControls.rate !== tempo) {
				resumeAfterTempo = true;
				// Unlock the audio context while the Play gesture is still active.
				mixAudioContext ??= new AudioContext();
				void mixAudioContext.resume().catch(() => {});
				tempoControls.prepare();
				update();
				return;
			}
			playRequested = true;
			update();
			tracePlayback('play-request');
			try {
				mixAudioContext ??= new AudioContext();
				if (!gainNode) {
					gainNode = mixAudioContext.createGain();
					gainNode.gain.value = multiplier;
					mixAudioContext.createMediaElementSource(player).connect(gainNode);
					gainNode.connect(mixAudioContext.destination);
				}
				const traceFailure = (event, promise) => promise.catch(error => { tracePlayback(event, error); throw error; });
				await Promise.all([traceFailure('context-resume-rejected', mixAudioContext.resume()), traceFailure('media-play-rejected', player.play())]);
			}
			catch (error) {
				tracePlayback('play-failed', error);
				if (error.name === 'NotAllowedError') {
					continuing = false;
					hint.textContent = labels.playbackNeedsClick;
				} else if (error.name === 'AbortError') {
					continuing = false;
				} else { playbackFailed(); }
			}
			finally { playRequested = false; update(); }
		};
		toggle.addEventListener('click', () => {
			if ((!player.paused && !player.ended) || playRequested || resumeAfterTempo) {
				resumeAfterTempo = false;
				playRequested = false;
				continuing = false;
				player.pause();
				update();
			} else { void play(); }
		});
		const seekTo = (position, isCue = false) => {
			if (player.readyState) {
				seekPending = undefined;
				player.currentTime = position / tempo;
			} else { seekPending = position; initialCue = isCue; player.preload = 'metadata'; }
			update();
		};
		seek.addEventListener('input', () => {
			const total = duration();
			if (total) { seekTo(Number(seek.value)); }
		});
		const resumeTempoPlayback = () => {
			if (!resumeAfterTempo) { return; }
			resumeAfterTempo = false;
			if (mix || playing === player) { void play(); }
			else { update(); }
		};
		player.addEventListener('loadedmetadata', () => {
			if (seekPending !== undefined) {
				const total = duration();
				// A stale cue shouldn't make Play start at the very end of the file.
				player.currentTime = (initialCue && total !== undefined && seekPending >= total ? 0 : Math.min(seekPending, total ?? seekPending)) / tempo;
				seekPending = undefined;
				initialCue = false;
			}
			update();
			resumeTempoPlayback();
		});
		const options = make('button', 'audio-controls-toggle', '⋯');
		options.type = 'button';
		options.setAttribute('aria-label', labels.trackOptions + ': ' + file.name);
		options.setAttribute('aria-expanded', 'false');
		const optionsPanel = make('div', 'track-options-panel');
		optionsPanel.id = 'track-options-' + file.index;
		optionsPanel.hidden = true;
		options.setAttribute('aria-controls', optionsPanel.id);
		const setControlsVisible = bindAudioControls(options, optionsPanel);
		heading.append(options);
		const tempoControls = addTempoControls(optionsPanel, file, (url, rate) => {
			const position = positionInSource();
			resumeAfterTempo ||= !player.paused && !player.ended;
			player.pause();
			seekPending = position;
			initialCue = false;
			tempo = rate;
			player.preload = 'metadata';
			player.src = url;
			update();
		}, () => resumeAfterTempo || (!player.paused && !player.ended), resumeTempoPlayback, () => {
			continuing = false;
			resumeAfterTempo = false;
			update();
		});
		player.addEventListener('playing', () => {
			continuing = false;
			if (hint.textContent === labels.playbackNeedsClick) { hint.textContent = ''; }
			if (!mix && playing !== player) { player.pause(); return; }
			if (!mix && currentRow !== row) {
				currentRow?.classList.remove('is-current');
				currentRow = row;
				row.classList.add('is-current');
			}
			if (frame === undefined) { frame = requestAnimationFrame(animate); }
		});
		for (const type of ['pause', 'ended', 'waiting']) { player.addEventListener(type, stopAnimation); }
		for (const type of ['timeupdate', 'durationchange', 'seeking', 'seeked', 'play', 'pause', 'ended']) { player.addEventListener(type, update); }
		for (const event of ['loadedmetadata', 'playing', 'ended', 'stalled', 'error']) {
			player.addEventListener(event, () => tracePlayback(event));
		}
		player.addEventListener('error', playbackFailed, { once: true });
		waveform.append(played, playhead, seek);
		const timing = make('div', 'track-timing');
		timing.append(clock);
		if (reset) { timing.append(reset); }
		controls.append(toggle, waveform, timing);
		row.append(controls, hint, optionsPanel, player);
		{
			const label = make('label', 'track-gain', labels.gain);
			const gain = make('input');
			gain.type = 'range';
			gain.min = 0;
			gain.max = mixGainDb.length - 1;
			gain.value = sectionGain(file.index);
			gain.setAttribute('aria-label', labels.gain + ': ' + file.name);
			const output = make('output');
			const updateGain = () => {
				setGainMultiplier(gain.valueAsNumber);
				output.value = formatMixGain(mixGainDb[gain.valueAsNumber]);
				gain.setAttribute('aria-valuetext', output.value);
			};
			label.append(gain, output);
			if (selection === 'gain') {
				const save = make('button', 'media-action');
				save.type = 'button';
				save.textContent = labels.saveGain;
				let dirty = false;
				const sync = () => {
					const saved = decisions.get(file.index);
					const savedValue = saved ? Math.round(saved.gainMultiplier * 100) : undefined;
					if (!dirty && savedValue !== undefined) { gain.value = savedValue; }
					const matches = savedValue === gain.valueAsNumber;
					if (matches) { dirty = false; }
					save.disabled = matches;
					save.textContent = matches ? labels.gainSaved : labels.saveGain;
					updateGain();
				};
				setTrackGain = value => { gain.value = value; dirty = true; sync(); };
				gain.addEventListener('input', () => { dirty = true; sync(); });
				save.addEventListener('click', () => vscode.postMessage({ type: 'decision', index: file.index, gainMultiplier: gain.valueAsNumber / 100 }));
				selectionRows.set(file.index, sync);
				optionsPanel.prepend(label, save);
				sync();
			} else {
				setTrackGain = value => { gain.value = value; updateGain(); };
				gain.addEventListener('input', updateGain);
				optionsPanel.prepend(label);
				updateGain();
			}
		}
		tracks.set(controls, {
			file, player,
			setWaveform(peaks, seconds) {
				waveformDuration = seconds;
				waveform.prepend(waveformCanvas(peaks, getComputedStyle(waveform).color));
				played.append(waveformCanvas(peaks, getComputedStyle(played).color));
				waveform.classList.add('has-peaks');
				update();
			},
			setWaveformError(message) {
				if (!unavailable) { hint.classList.add('is-warning'); hint.textContent = message; }
			},
		});
		const renderSelection = selection === 'position' || selection === 'range' ? addAudioSelection(row, waveform, file.index, positionInSource, () => unavailable ? undefined : duration()) : undefined;
		registerMixTrack(file.index, player, async () => {
			if (unavailable) { continueAfter(file.index, player, tracePlayback); return; }
			if ((!player.paused && !player.ended) || playRequested || resumeAfterTempo) { return; }
			continuing = true;
			tracePlayback('continue-start');
			const cue = file.startAt ?? 0;
			seekTo(cue < (duration() ?? Infinity) ? cue : 0, true);
			await play();
		}, setTrackGain, tempoControls.setSpeed, setControlsVisible, tracePlayback, () => unavailable);
		audioObserver.observe(controls);
		update();
	};
`;
