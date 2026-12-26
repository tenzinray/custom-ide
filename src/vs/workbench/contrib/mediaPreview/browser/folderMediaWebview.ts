/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { escape } from '../../../../base/common/strings.js';
import { generateUuid } from '../../../../base/common/uuid.js';
import { localize } from '../../../../nls.js';
import { webviewGenericCspSource } from '../../webview/common/webview.js';
import { isNative } from '../../../../base/common/platform.js';
import { audioMixGainDb, maxAudioMixGain } from '../common/audioMixGain.js';
import { CuratedMedia } from '../common/curatedMedia.js';
import { FolderMediaKind } from '../common/folderMediaScan.js';
import { folderMediaAudioSelectionScript } from './folderMediaAudioSelectionScript.js';
import { folderMediaAudioScript } from './folderMediaAudioScript.js';
import { folderMediaMixPlaybackScript } from './folderMediaMixPlaybackScript.js';
import { folderMediaTempoScript } from './folderMediaTempoScript.js';
import { folderMediaWaveformScript } from './folderMediaWaveformScript.js';
import { galleryResourceDragScript } from './galleryResourceDragScript.js';

export function folderMediaHtml(kind: FolderMediaKind, title: string, curated?: CuratedMedia, showDecisions = false): string {
	const nonce = generateUuid();
	const mixHeading = (section: 'background' | 'cues', label: string) => `<div class="mix-section-heading"><h2>${escape(label)}</h2><button type="button" class="audio-controls-toggle" aria-controls="${section}-controls" aria-expanded="false">${escape(localize('folderMedia.controls', "Controls"))}</button></div><div id="${section}-controls" class="section-controls-panel" hidden><label class="mix-playback">${escape(localize('folderMedia.mixPlayback', "Playback"))}<select id="${section}-playback" aria-labelledby="${section}-playback-label"><option value="normal">${escape(localize('folderMedia.playbackNormal', "Normal"))}</option><option value="continue">${escape(localize('folderMedia.playbackContinue', "Continue"))}</option><option value="loop">${escape(localize('folderMedia.playbackLoop', "Loop"))}</option></select><span id="${section}-playback-label" hidden>${escape(localize('folderMedia.sectionPlayback', "{0} Playback", label))}</span></label><label class="section-gain">${escape(localize('folderMedia.sectionGain', "Section Gain"))}<input id="${section}-gain" type="range" min="0" max="${maxAudioMixGain}" value="100"><output>0.00 dB</output></label><label class="track-speed">${escape(localize('folderMedia.sectionSpeed', "Section Speed"))}<input id="${section}-speed" type="range" min="0.5" max="2" step="0.05" value="1" ${isNative ? '' : 'disabled'}><output>1.00×</output></label><label><input id="${section}-show-track-controls" type="checkbox">${escape(localize('folderMedia.showTrackControls', "Show All Track Controls"))}</label></div>`;
	const searchLabel = escape(kind === 'image' ? localize('folderMedia.searchImages', "Search Images") : localize('folderMedia.searchAudio', "Search Audio"));
	const attachDecisionsLabel = escape(localize('folderMedia.attachDecisions', "Add Decisions File to Pi Chat"));
	const actions = JSON.stringify(showDecisions ? curated?.actions ?? [] : []).replace(/</g, '\\u003c');
	const labels = JSON.stringify({
		trackOptions: localize('folderMedia.trackOptions', "Track Options"),
		speed: localize('folderMedia.speed', "Speed"),
		preparingSpeed: localize('folderMedia.preparingSpeed', "Preparing Preview…"),
		speedUnavailable: localize('folderMedia.speedUnavailable', "Could not prepare speed preview. FFmpeg must be installed and the track must fit the in-memory preview limit."),
		markPosition: localize('folderMedia.markPosition', "Mark Position"),
		setStart: localize('folderMedia.setRangeStart', "Set Start"),
		setEnd: localize('folderMedia.setRangeEnd', "Set End"),
		endAfterStart: localize('folderMedia.endAfterStart', "Seek to a point after the start."),
		gain: localize('folderMedia.mixGain', "Gain"),
		saveGain: localize('folderMedia.mixSaveGain', "Save Gain"),
		gainSaved: localize('folderMedia.mixGainSavedButton', "Saved"),
		gainMuted: localize('folderMedia.mixGainMuted', "−∞ dB (Mute)"),
		gainDb: localize('folderMedia.mixGainDb', "{0} dB"),
		play: localize('folderMedia.play', "Play"),
		pause: localize('folderMedia.pause', "Pause"),
		seek: localize('folderMedia.seek', "Seek"),
		resetCue: localize('folderMedia.resetCue', "Return to Start Position"),
		waveformTooLarge: localize('folderMedia.waveformTooLarge', "File exceeds the waveform preview limit."),
		waveformUnavailable: localize('folderMedia.noWaveform', "Waveform unavailable"),
		imageUnavailable: localize('folderMedia.noImage', "Image preview unavailable"),
		playbackNeedsClick: localize('folderMedia.playbackNeedsClick', "Click Play to continue."),
		audioUnavailable: localize('folderMedia.noAudio', "This audio could not be played."),
	}).replace(/</g, '\\u003c');
	return /* html */`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webviewGenericCspSource}; media-src ${webviewGenericCspSource} blob:; connect-src ${webviewGenericCspSource}; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}';">
<title>${escape(title)}</title>
<style nonce="${nonce}">
	[hidden] { display: none !important; }
	body { margin: 0; padding: 24px; color: var(--vscode-editor-foreground); font: var(--vscode-font-size) var(--vscode-font-family); }
	header { margin-bottom: 16px; }
	.decisions-bar { display: flex; justify-content: flex-end; align-items: center; gap: 4px; margin-top: 6px; }
	#attach-decisions { display: grid; place-items: center; flex: none; width: 24px; height: 24px; padding: 0; border: 0; border-radius: var(--vscode-cornerRadius-small, 4px); background: none; color: var(--vscode-icon-foreground); cursor: pointer; }
	#attach-decisions:hover { background: var(--vscode-toolbar-hoverBackground); }
	#attach-decisions:focus-visible { outline: 1px solid var(--vscode-focusBorder); }
	#decisions-path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; border: 0; background: none; color: var(--vscode-textLink-foreground); cursor: pointer; font: inherit; font-size: .8em; }
	#decisions-path:hover { text-decoration: underline; }
	#decision-error { margin: 4px 0; color: var(--vscode-errorForeground); }
	#decision-error:empty { display: none; }
	.media-actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
	.media-action { font: inherit; font-size: .9em; cursor: pointer; padding: 4px 8px; border-radius: var(--vscode-cornerRadius-small, 4px); border: 1px solid transparent; }
	.media-action[aria-pressed="false"] { background-color: color-mix(in srgb, var(--action-color) 20%, transparent); color: var(--vscode-editor-foreground); }
	.media-action:disabled { opacity: .5; cursor: default; }
	.track-selection-label { align-self: center; color: var(--vscode-descriptionForeground); font-variant-numeric: tabular-nums; }
	.track-selection-marker { position: absolute; z-index: 1; inset: 0 auto; min-width: 2px; background: var(--vscode-editorWarning-foreground); opacity: .65; pointer-events: none; }
	.waveform-seek { z-index: 2; }
	.media-action:hover { border-color: currentColor; }
	.media-action[aria-pressed="true"] { background-color: var(--action-color); color: var(--action-foreground); border-color: currentColor; box-shadow: 0 0 0 1px var(--vscode-focusBorder); }
	.curated-title { margin: 0 0 8px; font-size: 1.3em; overflow-wrap: anywhere; }
	.curated-notes { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--vscode-descriptionForeground); }
	#folder-path, #media-search { box-sizing: border-box; width: 100%; padding: 7px 10px; font: inherit; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); border-radius: var(--vscode-cornerRadius-small, 4px); }
	#folder-path:focus, #media-search:focus { outline: 1px solid var(--vscode-focusBorder); }
	#media-search { width: min(180px, 100%); margin-inline-start: auto; }
	#folder-error { color: var(--vscode-errorForeground); }
	#folder-error:empty { display: none; }
	#files, #background-files { list-style: none; padding: 0; margin: 0; }
	.mix-section-heading { display: flex; align-items: center; gap: 10px; max-width: 820px; margin: 18px 0 4px; }
	.audio-controls-toggle { flex: none; margin-inline-start: auto; cursor: pointer; padding: 4px 8px; border: 0; border-radius: var(--vscode-cornerRadius-small, 4px); background: transparent; color: var(--vscode-descriptionForeground); font: inherit; }
	.audio-controls-toggle:hover, .audio-controls-toggle[aria-expanded="true"] { background: var(--vscode-toolbar-hoverBackground); }
	.audio-controls-toggle:focus-visible { outline: 1px solid var(--vscode-focusBorder); }
	.section-controls-panel, .track-options-panel { box-sizing: border-box; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; max-width: 820px; margin: 4px 0 8px; padding: 8px; background: var(--vscode-editorWidget-background); border: 1px solid var(--vscode-widget-border, var(--vscode-editorWidget-border, transparent)); border-radius: var(--vscode-cornerRadius-small, 4px); }
	.section-controls-panel label, .track-options-panel label { display: flex; align-items: center; gap: 8px; }
	.section-gain input, .track-gain input { accent-color: var(--vscode-textLink-foreground); }
	.track-speed input { width: 120px; accent-color: var(--vscode-charts-orange, #d18616); }
	.track-speed output { font-variant-numeric: tabular-nums; }
	.track-heading { display: flex; align-items: center; gap: 8px; }
	.track-heading .file { min-width: 0; }
	.mix-section-heading h2 { font-size: 1.1em; margin: 0; }
	.mix-playback { display: inline-flex; align-items: center; gap: 4px; color: var(--vscode-descriptionForeground); font-size: .85em; }
	.mix-playback select { color: var(--vscode-dropdown-foreground); background: var(--vscode-dropdown-background); border: 1px solid var(--vscode-dropdown-border, transparent); border-radius: var(--vscode-cornerRadius-small, 4px); font: inherit; }
	#background-files { max-width: 820px; }
	.track-gain { display: flex; align-items: center; gap: 8px; color: var(--vscode-descriptionForeground); font-size: .85em; }
	.track-gain input { width: 120px; }
	.track-gain output { font-variant-numeric: tabular-nums; }
	#files.image { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(var(--tile-size, 200px), 100%), 1fr)); gap: 14px; }
	.gallery-toolbar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; column-gap: 16px; }
	.grid-size { display: inline-flex; align-items: center; gap: 8px; font-size: .85em; color: var(--vscode-descriptionForeground); }
	.grid-size input { width: 104px; accent-color: var(--vscode-textLink-foreground); }
	#files.audio { max-width: 820px; }
	.audio li { padding: 12px; border: 1px solid transparent; border-bottom-color: var(--vscode-widget-border, transparent); border-radius: var(--vscode-cornerRadius-small, 4px); }
	.audio li.is-current, .audio li.is-mix-playing { background: var(--vscode-list-inactiveSelectionBackground); border-color: var(--vscode-contrastActiveBorder, transparent); }
	.file, #more { border: 0; border-radius: var(--vscode-cornerRadius-small, 4px); font: inherit; cursor: pointer; }
	.file { display: block; width: 100%; text-align: left; background: transparent; padding: 0; color: var(--vscode-textLink-foreground); }
	.file:hover .name { text-decoration: underline; }
	.file:focus-visible, #more:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 2px; }
	.name, .path { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.path, #status, .fallback { color: var(--vscode-descriptionForeground); }
	.path { margin-top: 2px; font-size: .9em; }
	.item-note { display: block; margin-top: 4px; line-height: 1.4; color: var(--vscode-editor-foreground); white-space: pre-wrap; overflow-wrap: anywhere; }
	.audio .path { font-size: .78em; color: color-mix(in srgb, var(--vscode-descriptionForeground) 80%, var(--vscode-editor-background)); }
	.thumbnail { position: relative; display: grid; place-items: center; aspect-ratio: 1; margin-bottom: 8px; background: var(--vscode-sideBar-background); border-radius: var(--vscode-cornerRadius-small, 4px); overflow: hidden; }
	.thumbnail img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
	.track-controls { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 10px; margin-top: 6px; }
	.track-toggle { display: grid; place-items: center; width: 32px; height: 32px; padding: 0; cursor: pointer; border: 1px solid var(--vscode-button-border, var(--vscode-descriptionForeground)); border-radius: 50%; background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
	.track-toggle::before { content: ''; width: 12px; height: 12px; margin-left: 2px; background: currentColor; clip-path: polygon(14% 0, 100% 50%, 14% 100%); }
	.track-toggle.is-playing::before { margin-left: 0; width: 11px; box-sizing: border-box; border-inline: 3px solid currentColor; background: transparent; clip-path: none; }
	.track-toggle:hover { background: var(--vscode-button-secondaryHoverBackground); }
	.track-toggle:disabled { opacity: .5; cursor: default; }
	.track-toggle:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 2px; }
	.track-timing { display: flex; align-items: center; gap: 4px; }
	.track-clock { font-variant-numeric: tabular-nums; white-space: nowrap; color: var(--vscode-descriptionForeground); }
	.track-reset { display: grid; place-items: center; width: 22px; height: 22px; padding: 0; border: 0; border-radius: var(--vscode-cornerRadius-small, 4px); background: transparent; color: var(--vscode-descriptionForeground); font-size: 16px; cursor: pointer; }
	.track-reset:hover:enabled { background: var(--vscode-toolbar-hoverBackground); color: var(--vscode-editor-foreground); }
	.track-reset:focus-visible { outline: 1px solid var(--vscode-focusBorder); }
	.track-reset:disabled { opacity: .5; cursor: default; }
	.track-clock[draggable] { cursor: grab; user-select: none; }
	.track-hint { margin-left: 42px; font-size: .8em; }
	.track-hint.is-warning { color: var(--vscode-editorWarning-foreground); }
	.track-hint.is-unavailable { color: var(--vscode-charts-yellow, #ffd700); }
	.track-hint:empty { display: none; }
	.waveform { position: relative; height: 44px; color: var(--vscode-descriptionForeground); border-radius: var(--vscode-cornerRadius-small, 4px); }
	.waveform canvas, .played-waveform, .waveform-seek { position: absolute; inset: 0; width: 100%; height: 100%; }
	.waveform:not(.has-peaks)::before, .waveform:not(.has-peaks) .played-waveform::before { content: ''; position: absolute; inset: calc(50% - 1px) 0; background: currentColor; }
	.played-waveform { color: var(--vscode-textLink-foreground); clip-path: inset(0 calc(100% - var(--played, 0%)) 0 0); }
	.waveform-playhead { position: absolute; inset: 3px auto 3px clamp(0px, var(--played, 0%), calc(100% - 1px)); width: 1px; background: var(--vscode-textLink-foreground); pointer-events: none; visibility: hidden; }
	.is-current .waveform-playhead, .is-mix-playing .waveform-playhead, .waveform:has(.waveform-seek:focus-visible) .waveform-playhead { visibility: visible; }
	.waveform:has(.waveform-seek:focus-visible) .waveform-playhead { width: 2px; }
	.waveform-seek { opacity: 0; margin: 0; cursor: pointer; }
	.waveform-seek:disabled { cursor: default; }
	footer { margin-top: 20px; }
	#more { padding: 6px 12px; background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
	#more:hover { background: var(--vscode-button-secondaryHoverBackground); }
	#more:disabled { opacity: .65; cursor: default; }
</style>
</head>
<body>
<header>
	${curated ? `
	<h1 class="curated-title">${escape(curated.title || title)}</h1>
	${curated.text ? `<p class="curated-notes">${escape(curated.text)}</p>` : ''}` : `
	<form id="folder-form"><input id="folder-path" type="text" aria-label="${escape(localize('folderMedia.folderPath', "Folder Path"))}" title="${escape(localize('folderMedia.folderPathHelp', "Enter a folder path and press Enter"))}" spellcheck="false"></form>
	<p id="folder-error" role="alert"></p>`}
	<div class="gallery-toolbar">
		<p id="status" role="status">${escape(localize('folderMedia.scanning', "Scanning folders…"))}</p>
		${kind === 'image' ? `<label class="grid-size">${escape(localize('folderMedia.imageSize', "Image Size"))}<input id="image-size" type="range" min="100" max="380" step="20" value="200"></label>` : ''}
		<input id="media-search" type="search" aria-label="${searchLabel}" placeholder="${searchLabel}" spellcheck="false">
	</div>
	${showDecisions ? `<div class="decisions-bar" hidden><button id="decisions-path" type="button"></button><button id="attach-decisions" type="button" title="${attachDecisionsLabel}" aria-labelledby="attach-decisions-label"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 2.5h11v8h-7l-4 3zM8 4.5v4m-2-2h4"/></svg></button><span id="attach-decisions-label" hidden>${attachDecisionsLabel}</span></div><p id="decision-error" role="alert"></p>` : ''}
</header>
${curated?.background?.length ? `${mixHeading('background', localize('folderMedia.mixBackground', "Background Music"))}<ul id="background-files" class="audio"></ul>` : ''}
${kind === 'audio' ? mixHeading('cues', curated?.background !== undefined ? localize('folderMedia.mixCues', "Cues") : localize('folderMedia.audioTracks', "Audio Tracks")) : ''}
<ul id="files" class="${kind}"></ul>
<p id="no-matches" class="fallback" role="status" hidden>${escape(localize('folderMedia.noSearchMatches', "No matching files in this view."))}</p>
<footer><button id="more" type="button" hidden></button></footer>
<script nonce="${nonce}">
	const vscode = acquireVsCodeApi();
	const labels = ${labels};
	const actions = ${actions};
	const selection = ${JSON.stringify(showDecisions ? curated?.selection ?? null : null)};
	const selectionRows = new Map();
	let decisions = new Map();
	const rowActions = new Map();
	const decisionsPath = document.querySelector('#decisions-path');
	const decisionError = document.querySelector('#decision-error');
	decisionsPath?.addEventListener('click', () => vscode.postMessage({ type: 'open-decisions' }));
	document.querySelector('#attach-decisions')?.addEventListener('click', () => vscode.postMessage({ type: 'attach-decisions' }));
	const updateActions = index => {
		for (const [value, button] of rowActions.get(index) ?? []) {
			button.setAttribute('aria-pressed', String(decisions.get(index)?.response === value));
		}
	};
	const isImage = ${kind === 'image'};
	const mix = ${curated?.background !== undefined};
	const mixGainDb = ${JSON.stringify(kind !== 'audio' ? [] : Array.from({ length: maxAudioMixGain + 1 }, (_, value) => audioMixGainDb(value / 100)))};
	const backgroundCount = ${curated?.background?.length ?? 0};
	let galleryDone = false;
	const trackCount = backgroundCount + ${curated?.files.length ?? 0};
	const files = document.querySelector('#files');
	const backgrounds = document.querySelector('#background-files');
	const rows = new Map();
	const status = document.querySelector('#status');
	const more = document.querySelector('#more');
	const folder = document.querySelector('#folder-path');
	const folderError = document.querySelector('#folder-error');
	const search = document.querySelector('#media-search');
	const noMatches = document.querySelector('#no-matches');
	let query = '';
	const filterFiles = () => {
		let found = false;
		for (const row of rows.values()) {
			row.hidden = !row.dataset.searchText.includes(query);
			found ||= !row.hidden;
		}
		noMatches.hidden = !query || found;
	};
	search.addEventListener('input', () => {
		query = search.value.trim().toLowerCase();
		filterFiles();
	});
	const imageSize = document.querySelector('#image-size');
	if (imageSize) {
		const savedSize = vscode.getState()?.imageSize;
		if (typeof savedSize === 'number' && Number.isFinite(savedSize)) { imageSize.value = savedSize; }
		const resizeGrid = () => files.style.setProperty('--tile-size', imageSize.valueAsNumber + 'px');
		imageSize.addEventListener('input', resizeGrid);
		imageSize.addEventListener('change', () => vscode.setState({ imageSize: imageSize.valueAsNumber }));
		resizeGrid();
	}
	document.querySelector('#folder-form')?.addEventListener('submit', event => {
		event.preventDefault();
		folderError.textContent = '';
		vscode.postMessage({ type: 'folder', path: folder.value });
	});

	const make = (tag, cls, text) => {
		const node = document.createElement(tag);
		if (cls) { node.className = cls; }
		if (text) { node.textContent = text; }
		return node;
	};

	const bindAudioControls = (button, panel) => {
		const setVisible = visible => {
			panel.hidden = !visible;
			button.setAttribute('aria-expanded', String(visible));
		};
		button.addEventListener('click', () => setVisible(panel.hidden));
		return setVisible;
	};
	for (const button of document.querySelectorAll('.mix-section-heading .audio-controls-toggle')) {
		bindAudioControls(button, document.getElementById(button.getAttribute('aria-controls')));
	}

	${galleryResourceDragScript}

	${kind === 'audio' ? folderMediaWaveformScript + folderMediaMixPlaybackScript + folderMediaTempoScript + folderMediaAudioScript + folderMediaAudioSelectionScript : ''}

	const addFile = file => {
		if (rows.has(file.index)) { return; }
		const row = make('li');
		row.dataset.searchText = (file.path + '\\n' + file.resourcePath).toLowerCase();
		row.hidden = !row.dataset.searchText.includes(query);
		row.dataset.vscodeContext = JSON.stringify({ folderMediaFileIndex: file.index, folderMediaLocalFile: file.local, preventDefaultContextMenuItems: true });
		const open = make('button', 'file');
		open.type = 'button';
		open.title = file.path;
		open.draggable = true;
		open.addEventListener('dragstart', event => dragGalleryResource(event, file));
		open.addEventListener('click', () => vscode.postMessage({ type: 'open', index: file.index }));
		if (isImage) {
			const thumbnail = make('span', 'thumbnail');
			const image = make('img');
			image.alt = '';
			image.draggable = false;
			image.loading = 'lazy';
			image.decoding = 'async';
			image.addEventListener('error', () => thumbnail.replaceChildren(make('span', 'fallback', labels.imageUnavailable)), { once: true });
			image.src = file.url;
			thumbnail.append(image);
			open.append(thumbnail);
		}
		open.append(make('span', 'name', file.name));
		if (file.path !== file.name || !isImage) { open.append(make('span', 'path', !isImage ? file.resourcePath : file.path)); }
		const heading = isImage ? row : make('div', 'track-heading');
		heading.append(open);
		if (!isImage) { row.append(heading); }
		if (file.text) { row.append(make('span', 'item-note', file.text)); }
		if (!isImage) { addAudioTrack(row, file, heading); }
		if (actions.length) {
			const controls = make('div', 'media-actions');
			const buttons = new Map();
			rowActions.set(file.index, buttons);
			for (const action of actions) {
				const button = make('button', 'media-action', action.label);
				button.type = 'button';
				button.style.setProperty('--action-color', action.color);
				const channels = [1, 3, 5].map(start => parseInt(action.color.slice(start, start + 2), 16) / 255);
				const [r, g, b] = channels.map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
				button.style.setProperty('--action-foreground', .2126 * r + .7152 * g + .0722 * b > .179 ? '#000' : '#fff');
				button.addEventListener('click', () => vscode.postMessage({ type: 'decision', index: file.index, response: action.value }));
				buttons.set(action.value, button);
				controls.append(button);
			}
			updateActions(file.index);
			row.append(controls);
		}
		rows.set(file.index, row);
		(file.background ? backgrounds : files).append(row);
	};

	window.addEventListener('message', ({ data }) => {
		if (data?.type === 'folder-error' && folderError) { folderError.textContent = data.message; return; }
		if (data?.type === 'decisions' && decisionsPath) {
			decisions = new Map(data.entries.map(entry => [entry.index, entry]));
			for (const index of rowActions.keys()) { updateActions(index); }
			for (const render of selectionRows.values()) { render(); }
			decisionsPath.parentElement.hidden = !data.path;
			decisionsPath.textContent = data.path ?? '';
			decisionsPath.title = data.path ?? '';
			decisionError.textContent = '';
			return;
		}
		if (data?.type === 'decisions-error' && decisionError) { decisionError.textContent = data.message; return; }
		if (data?.type === 'tempo-result' && !isImage) { audioTempoResults.get(data.index)?.(data); return; }
		if (data?.type !== 'page') { return; }
		galleryDone = data.done;
		if (data.reset) {
			if (!isImage) { resetAudioRows(); }
			files.replaceChildren();
			backgrounds?.replaceChildren();
			rows.clear();
			rowActions.clear();
			selectionRows.clear();
			if (folder) { folder.value = data.folder; folderError.textContent = ''; }
		}
		for (const file of data.files) { addFile(file); }
		if (query) { filterFiles(); }
		status.textContent = data.status;
		more.textContent = data.loadLabel;
		more.hidden = data.done || (data.loading && rows.size === 0);
		more.disabled = data.loading;
	});
	more.addEventListener('click', () => vscode.postMessage({ type: 'more' }));
	vscode.postMessage({ type: 'ready' });
</script>
</body>
</html>`;
}
