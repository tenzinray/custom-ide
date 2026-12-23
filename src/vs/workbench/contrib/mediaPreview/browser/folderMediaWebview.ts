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

import { folderMediaAudioScript } from './folderMediaAudioScript.js';
import { folderMediaWaveformScript } from './folderMediaWaveformScript.js';

export function folderMediaHtml(kind: FolderMediaKind, title: string): string {
	const nonce = generateUuid();
	const labels = JSON.stringify({
		play: localize('folderMedia.play', "Play"),
		pause: localize('folderMedia.pause', "Pause"),
		seek: localize('folderMedia.seek', "Seek"),
		waveformTooLarge: localize('folderMedia.waveformTooLarge', "File exceeds the waveform preview limit."),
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
	.track-controls { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 10px; margin-top: 6px; }
	.track-toggle { width: 32px; height: 32px; cursor: pointer; border: 0; border-radius: var(--vscode-cornerRadius-small, 4px); background: transparent; color: var(--vscode-editor-foreground); }
	.track-toggle:hover { background: var(--vscode-toolbar-hoverBackground); }
	.track-toggle:disabled { opacity: .5; cursor: default; }
	.track-toggle:focus-visible, .waveform:focus-within { outline: 1px solid var(--vscode-focusBorder); }
	.track-clock { font-variant-numeric: tabular-nums; white-space: nowrap; color: var(--vscode-descriptionForeground); }
	.track-hint { margin-left: 42px; }
	.track-hint:empty { display: none; }
	.waveform { position: relative; height: 44px; color: var(--vscode-descriptionForeground); border-radius: var(--vscode-cornerRadius-small, 4px); }
	.waveform canvas, .played-waveform, .waveform-seek { position: absolute; inset: 0; width: 100%; height: 100%; }
	.waveform:not(.has-peaks)::before, .waveform:not(.has-peaks) .played-waveform::before { content: ''; position: absolute; inset: calc(50% - 1px) 0; background: currentColor; }
	.played-waveform { color: var(--vscode-textLink-foreground); clip-path: inset(0 calc(100% - var(--played, 0%)) 0 0); }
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

	const make = (tag, cls, text) => {
		const node = document.createElement(tag);
		if (cls) { node.className = cls; }
		if (text) { node.textContent = text; }
		return node;
	};

	${kind === 'audio' ? folderMediaWaveformScript + folderMediaAudioScript : ''}

	const addFile = file => {
		if (file.index < files.children.length) { return; }
		const row = make('li');
		row.dataset.vscodeContext = JSON.stringify({ folderMediaFileIndex: file.index, folderMediaLocalFile: file.local, preventDefaultContextMenuItems: true });
		const open = make('button', 'file');
		open.type = 'button';
		open.title = file.path;
		open.draggable = true;
		open.addEventListener('dragstart', event => {
			if (file.nativeDrag) {
				event.preventDefault();
				vscode.postMessage({ type: 'drag', index: file.index });
				return;
			}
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
		if (!isImage) { addAudioTrack(row, file); }
		files.append(row);
	};

	window.addEventListener('message', ({ data }) => {
		if (data?.type === 'folder-error' && folderError) { folderError.textContent = data.message; return; }
		if (data?.type !== 'page') { return; }
		if (data.reset) {
			if (!isImage) { resetAudioRows(); }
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
