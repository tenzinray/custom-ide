/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DataTransfers } from '../../../../base/browser/dnd.js';
import { escape } from '../../../../base/common/strings.js';
import { generateUuid } from '../../../../base/common/uuid.js';
import { localize } from '../../../../nls.js';
import { webviewGenericCspSource } from '../../webview/common/webview.js';
import { FolderMediaKind } from '../common/folderMediaScan.js';

export function folderMediaHtml(kind: FolderMediaKind, title: string): string {
	const nonce = generateUuid();
	const labels = JSON.stringify({
		waveformUnavailable: localize('folderMedia.noWaveform', "Waveform unavailable"),
		imageUnavailable: localize('folderMedia.noImage', "Image preview unavailable"),
		audioUnavailable: localize('folderMedia.noAudio', "This audio could not be played."),
	}).replace(/</g, '\\u003c');
	return /* html */`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webviewGenericCspSource}; media-src ${webviewGenericCspSource}; connect-src ${webviewGenericCspSource}; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}';">
<title>${escape(title)}</title>
<style nonce="${nonce}">
	[hidden] { display: none !important; }
	body { margin: 0; padding: 24px; color: var(--vscode-editor-foreground); font: var(--vscode-font-size) var(--vscode-font-family); }
	h1 { font-size: 1.4em; margin: 0 0 12px; overflow-wrap: anywhere; }
	header { margin-bottom: 16px; }
	#folder-path { box-sizing: border-box; width: 100%; padding: 7px 10px; font: inherit; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); border-radius: var(--vscode-cornerRadius-small, 4px); }
	#folder-path:focus { outline: 1px solid var(--vscode-focusBorder); }
	#folder-error { color: var(--vscode-errorForeground); }
	#folder-error:empty { display: none; }
	#files { list-style: none; padding: 0; margin: 0; }
	#files.image { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(180px, 100%), 1fr)); gap: 16px; }
	#files.audio { max-width: 820px; }
	.audio li { padding: 12px 0; border-bottom: 1px solid var(--vscode-widget-border, transparent); }
	.file, #more { border: 0; border-radius: var(--vscode-cornerRadius-small, 4px); font: inherit; cursor: pointer; }
	.file { display: block; width: 100%; text-align: left; background: transparent; padding: 0; color: var(--vscode-textLink-foreground); }
	.file:hover .name { text-decoration: underline; }
	.file:focus-visible, #more:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 2px; }
	.name, .path { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.path, #status, .fallback { color: var(--vscode-descriptionForeground); }
	.path { margin-top: 2px; font-size: .9em; }
	.thumbnail { position: relative; display: grid; place-items: center; aspect-ratio: 4 / 3; margin-bottom: 8px; background: var(--vscode-sideBar-background); border-radius: var(--vscode-cornerRadius-small, 4px); overflow: hidden; }
	.thumbnail img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
	.waveform { display: grid; align-items: center; min-height: 40px; margin: 6px 0; color: var(--vscode-textLink-foreground); }
	canvas { width: 100%; height: 40px; }
	audio { display: block; max-width: 100%; }
	body.vscode-dark audio, body.vscode-high-contrast audio { color-scheme: dark; }
	footer { margin-top: 20px; }
	#more { padding: 6px 12px; background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
	#more:hover { background: var(--vscode-button-secondaryHoverBackground); }
	#more:disabled { opacity: .65; cursor: default; }
</style>
</head>
<body>
<header>
	${kind === 'image' ? `<form id="folder-form"><input id="folder-path" type="text" aria-label="${escape(localize('folderMedia.folderPath', "Folder Path"))}" title="${escape(localize('folderMedia.folderPathHelp', "Enter a folder path and press Enter"))}" spellcheck="false"></form><p id="folder-error" role="alert"></p>` : `<h1>${escape(title)}</h1>`}
	<p id="status" role="status">${escape(localize('folderMedia.scanning', "Scanning folders…"))}</p>
</header>
<ul id="files" class="${kind}"></ul>
<footer><button id="more" type="button" hidden></button></footer>
<script nonce="${nonce}">
	const vscode = acquireVsCodeApi();
	const labels = ${labels};
	const isImage = ${kind === 'image'};
	const files = document.querySelector('#files');
	const status = document.querySelector('#status');
	const more = document.querySelector('#more');
	const folder = document.querySelector('#folder-path');
	const folderError = document.querySelector('#folder-error');
	document.querySelector('#folder-form')?.addEventListener('submit', event => {
		event.preventDefault();
		folderError.textContent = '';
		vscode.postMessage({ type: 'folder', path: folder.value });
	});
	const waves = new Map();
	let decoding = false;
	let playing;
	let decoder;
	const maxWaveformBytes = 8 * 1024 * 1024;

	const make = (tag, cls, text) => {
		const node = document.createElement(tag);
		if (cls) { node.className = cls; }
		if (text) { node.textContent = text; }
		return node;
	};

	const readWaveformSource = async url => {
		const response = await fetch(url);
		if (!response.ok || !response.body) { throw new Error('Cannot read audio'); }
		const reader = response.body.getReader();
		try {
			if (Number(response.headers.get('content-length')) > maxWaveformBytes) { throw new Error('Waveform size limit'); }
			let size = 0;
			const chunks = [];
			while (true) {
				const { done, value } = await reader.read();
				if (done) { break; }
				size += value.byteLength;
				if (size > maxWaveformBytes) { throw new Error('Waveform size limit'); }
				chunks.push(value);
			}
			const bytes = new Uint8Array(size);
			let offset = 0;
			for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
			return bytes.buffer;
		} finally { void reader.cancel().catch(() => {}); }
	};

	const drawWaveform = (canvas, audio) => {
		const context = canvas.getContext('2d');
		const { width, height } = canvas;
		const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
		context.fillStyle = getComputedStyle(canvas).color;
		for (let bar = 0; bar < width / 3; bar++) {
			const start = Math.floor(bar * 3 * audio.length / width);
			const end = Math.min(audio.length, Math.ceil((bar + 1) * 3 * audio.length / width));
			let peak = 0;
			for (const channel of channels) {
				for (let i = start; i < end; i++) { peak = Math.max(peak, Math.abs(channel[i])); }
			}
			const size = Math.min(height, Math.max(1, peak * height));
			context.fillRect(bar * 3, (height - size) / 2, 2, size);
		}
	};

	const decodeVisible = async () => {
		if (decoding) { return; }
		decoding = true;
		try {
			for (const [host, wave] of waves) {
				waves.delete(host);
				if (!host.isConnected) { continue; }
				observer.unobserve(host);
				try {
					const source = await readWaveformSource(wave);
					decoder ??= new OfflineAudioContext(1, 1, 8000);
					const audio = await decoder.decodeAudioData(source);
					const canvas = make('canvas');
					canvas.width = 600;
					canvas.height = 40;
					canvas.setAttribute('aria-hidden', 'true');
					if (!host.isConnected) { continue; }
					host.append(canvas);
					drawWaveform(canvas, audio);
				} catch { host.append(make('span', 'fallback', labels.waveformUnavailable)); }
			}
		} finally { decoding = false; }
	};

	const urls = new WeakMap();
	const observer = new IntersectionObserver(entries => {
		for (const { target, isIntersecting } of entries) {
			if (isIntersecting) { waves.set(target, urls.get(target)); }
			else { waves.delete(target); }
		}
		void decodeVisible();
	});

	const addFile = file => {
		if (file.index < files.children.length) { return; }
		const row = make('li');
		const open = make('button', 'file');
		open.type = 'button';
		open.title = file.path;
		open.draggable = true;
		open.addEventListener('dragstart', event => {
			event.dataTransfer.clearData();
			event.dataTransfer.effectAllowed = 'copy';
			event.dataTransfer.setData(${JSON.stringify(DataTransfers.RESOURCES)}, JSON.stringify([file.resource]));
		});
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
		if (file.path !== file.name) { open.append(make('span', 'path', file.path)); }
		row.append(open);
		if (!isImage) {
			const host = make('div', 'waveform');
			urls.set(host, file.url);
			const player = make('audio');
			player.controls = true;
			player.preload = 'none';
			player.setAttribute('aria-label', file.path);
			player.addEventListener('play', () => {
				if (playing !== player) { playing?.pause(); playing = player; }
			});
			player.addEventListener('error', () => row.append(make('span', 'fallback', labels.audioUnavailable)), { once: true });
			player.src = file.url;
			row.append(host, player);
			observer.observe(host);
		}
		files.append(row);
	};

	window.addEventListener('message', ({ data }) => {
		if (data?.type === 'folder-error' && folderError) { folderError.textContent = data.message; return; }
		if (data?.type !== 'page') { return; }
		if (data.reset) {
			observer.disconnect();
			waves.clear();
			files.replaceChildren();
			if (folder) { folder.value = data.folder; folderError.textContent = ''; }
		}
		for (const file of data.files) { addFile(file); }
		status.textContent = data.status;
		more.textContent = data.loadLabel;
		more.hidden = data.done || (data.loading && files.children.length === 0);
		more.disabled = data.loading;
	});
	more.addEventListener('click', () => vscode.postMessage({ type: 'more' }));
	vscode.postMessage({ type: 'ready' });
</script>
</body>
</html>`;
}
