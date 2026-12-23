/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../base/common/codicons.js';
import { isNative } from '../../../../base/common/platform.js';
import { URI } from '../../../../base/common/uri.js';
import { generateUuid } from '../../../../base/common/uuid.js';
import { localize, localize2 } from '../../../../nls.js';
import { Action2, MenuId, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { ContextKeyExpr } from '../../../../platform/contextkey/common/contextkey.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { IPathService } from '../../../../platform/path/common/pathService.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
import { WorkbenchStateContext } from '../../../common/contextkeys.js';
import { ACTIVE_GROUP, IEditorService } from '../../../services/editor/common/editorService.js';
import { REVEAL_IN_EXPLORER_COMMAND_ID } from '../../files/browser/fileConstants.js';
import { VIEW_ID } from '../../files/common/files.js';
import { asWebviewUri, webviewGenericCspSource } from '../../webview/common/webview.js';
import { IWebviewWorkbenchService } from '../../webviewPanel/browser/webviewWorkbenchService.js';
import { isMeditationGalleryRepo, meditationCategories, meditationGalleryContext, openMeditationGalleryCommand, readMeditationGallery } from '../common/meditationGallery.js';
import { FOLDER_MEDIA_NATIVE_DRAG_COMMAND_ID } from '../common/mediaPreview.js';
import { galleryResourceDragScript } from './galleryResourceDragScript.js';

registerAction2(class extends Action2 {
	constructor() {
		super({ id: openMeditationGalleryCommand, title: localize2('meditationGallery.open', "Open Meditation Gallery"), icon: Codicon.library,
			menu: { id: MenuId.ViewTitle, group: 'navigation', order: 32, when: ContextKeyExpr.and(ContextKeyExpr.equals('view', VIEW_ID), WorkbenchStateContext.isEqualTo('folder'), ContextKeyExpr.has(meditationGalleryContext)) },
		});
	}

	override async run(accessor: ServicesAccessor, resource?: URI): Promise<void> {
		const folders = accessor.get(IWorkspaceContextService).getWorkspace().folders;
		const home = accessor.get(IPathService).userHome({ preferLocal: true });
		if (URI.isUri(resource) && !isMeditationGalleryRepo(resource, home)) { return; }
		const repo = folders.find(folder => isMeditationGalleryRepo(folder.uri, home))?.uri;
		if (!repo) { return; }
		const files = accessor.get(IFileService);
		const webviews = accessor.get(IWebviewWorkbenchService);
		const editors = accessor.get(IEditorService);
		const commands = accessor.get(ICommandService);
		await files.activateProvider(repo.scheme);
		const provider = files.getProvider(repo.scheme);
		if (!provider) { return; }
		const entries = await readMeditationGallery(repo, provider);
		const title = localize('meditationGallery.title', "Meditation Gallery");
		const editor = webviews.openWebview({ title, options: {}, contentOptions: { localResourceRoots: [repo], allowScripts: true }, extension: undefined }, 'meditationGallery', title, undefined, { group: ACTIVE_GROUP });
		const listener = editor.webview.onMessage(({ message }) => {
			if (!Number.isInteger(message?.index)) { return; }
			const entry = entries[message.index];
			if (!entry) { return; }
			if (message.type === 'drag' && isNative) { void commands.executeCommand(FOLDER_MEDIA_NATIVE_DRAG_COMMAND_ID, entry.folder); }
			else if (message.type === 'open' && entry.script) { void editors.openEditor({ resource: entry.script, options: { pinned: true } }); }
			else if (message.type === 'open' || message.type === 'reveal-folder') { void commands.executeCommand(REVEAL_IN_EXPLORER_COMMAND_ID, entry.folder); }
		});
		const dispose = editor.onWillDispose(() => { listener.dispose(); dispose.dispose(); });
		editor.webview.setHtml(galleryHtml(entries));
	}
});

function galleryHtml(entries: Awaited<ReturnType<typeof readMeditationGallery>>): string {
	const nonce = generateUuid();
	const labels = {
		all: localize('meditationGallery.all', "All"), fulls: localize('meditationGallery.fulls', "Fulls"),
		'fulls-writting': localize('meditationGallery.writing', "Writing"), 'fulls-breathwork': localize('meditationGallery.breathwork', "Breathwork"),
		grid: localize('meditationGallery.grid', "Grid"), list: localize('meditationGallery.list', "List"),
		category: localize('meditationGallery.category', "Category"), layout: localize('meditationGallery.layout', "Layout"),
		reveal: localize('meditationGallery.revealFolder', "Reveal Folder in Explorer"),
		empty: localize('meditationGallery.empty', "No meditations in this category."),
	};
	const data = JSON.stringify({ labels, categories: ['all', ...meditationCategories], entries: entries.map(({ category, name, cover, folder }, index) => ({ index, category, name, url: cover ? asWebviewUri(cover).toString() : undefined, resource: folder.toString(), nativeDrag: isNative })) }).replace(/</g, '\\u003c');
	return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webviewGenericCspSource}; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
<style nonce="${nonce}">
body { margin: 0; padding: 24px; color: var(--vscode-editor-foreground); font: var(--vscode-font-size) var(--vscode-font-family); }
header { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px; margin-bottom: 20px; }
nav { display: flex; gap: 4px; flex-wrap: wrap; }
button { border: 0; border-radius: var(--vscode-cornerRadius-small, 4px); color: inherit; background: transparent; font: inherit; cursor: pointer; }
button:hover, button[aria-pressed=true] { background: var(--vscode-toolbar-hoverBackground); }
button:focus-visible { outline: 1px solid var(--vscode-focusBorder); }
nav button { padding: 6px 10px; }
nav button[aria-pressed=true] { color: var(--vscode-textLink-foreground); }
section:not([hidden]) ~ section { margin-top: 24px; }
h2 { margin: 0 0 8px; font-size: 1.15em; }
ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(180px, 100%), 1fr)); gap: 12px; }
.list ul { grid-template-columns: 1fr; gap: 4px; }
li { position: relative; }
.open-meditation { width: 100%; padding: 6px; display: grid; gap: 8px; text-align: start; overflow-wrap: anywhere; }
.meditation-name { padding-inline-end: 28px; min-height: 20px; }
.reveal-folder { position: absolute; inset-inline-end: 4px; bottom: 4px; display: grid; place-items: center; width: 24px; height: 24px; padding: 0; color: var(--vscode-icon-foreground); }
.list .reveal-folder { top: 50%; bottom: auto; transform: translateY(-50%); }
.cover { position: relative; display: grid; place-items: center; aspect-ratio: 1; background: var(--vscode-sideBar-background); border-radius: inherit; overflow: hidden; }
.cover img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
.list .open-meditation { grid-template-columns: 48px minmax(0, 1fr); align-items: center; gap: 12px; }
.placeholder, #empty { color: var(--vscode-descriptionForeground); }
[hidden] { display: none !important; }
</style></head><body><header><nav id="categories"></nav><nav id="layouts"></nav></header><main></main><p id="empty" hidden></p>
<template id="folder-icon"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 13.5v-10h5l1.5 2h6.5v8z"/></svg></template>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
${galleryResourceDragScript}
const { labels, categories, entries } = ${data};
const saved = vscode.getState();
let category = categories.includes(saved?.category) ? saved.category : 'all';
let layout = saved?.layout === 'list' ? 'list' : 'grid';
const main = document.querySelector('main');
const empty = document.querySelector('#empty');
const folderIcon = document.querySelector('#folder-icon');
empty.textContent = labels.empty;
const make = (tag, text) => { const el = document.createElement(tag); if (text) { el.textContent = text; } return el; };
const sections = new Map(categories.slice(1).map(key => {
  const section = make('section');
  const heading = make('h2', labels[key]);
  const list = make('ul');
  section.append(heading, list);
  main.append(section);
  return [key, { section, heading, list }];
}));
entries.forEach((entry, index) => {
  const row = make('li');
  const button = make('button');
  button.className = 'open-meditation';
  button.type = 'button';
  button.draggable = true;
  button.addEventListener('dragstart', event => dragGalleryResource(event, entry));
  const cover = make('span');
  cover.className = 'cover';
  const placeholder = () => { const icon = make('span', '♪'); icon.className = 'placeholder'; icon.setAttribute('aria-hidden', 'true'); cover.replaceChildren(icon); };
  if (entry.url) {
    const image = make('img');
    image.loading = 'lazy'; image.alt = ''; image.draggable = false; image.src = entry.url;
    image.addEventListener('error', placeholder, { once: true }); cover.append(image);
  } else { placeholder(); }
  const name = make('span', entry.name);
  name.className = 'meditation-name';
  button.append(cover, name);
  button.addEventListener('click', () => vscode.postMessage({ type: 'open', index }));
  const reveal = make('button');
  reveal.className = 'reveal-folder';
  reveal.type = 'button';
  reveal.title = labels.reveal;
  reveal.setAttribute('aria-label', labels.reveal);
  reveal.append(folderIcon.content.cloneNode(true));
  reveal.addEventListener('click', () => vscode.postMessage({ type: 'reveal-folder', index }));
  row.append(button, reveal); sections.get(entry.category).list.append(row);
});
const controls = (id, groupLabel, keys, select) => {
  const nav = document.getElementById(id);
  nav.setAttribute('aria-label', groupLabel);
  return keys.map(key => {
    const button = make('button', labels[key]); button.type = 'button';
    button.addEventListener('click', () => { select(key); update(); vscode.setState({ category, layout }); });
    nav.append(button); return [key, button];
  });
};
const filters = controls('categories', labels.category, categories, key => { category = key; });
const layouts = controls('layouts', labels.layout, ['grid', 'list'], key => { layout = key; });
function update() {
  for (const [key, button] of filters) { button.setAttribute('aria-pressed', String(category === key)); }
  for (const [key, button] of layouts) { button.setAttribute('aria-pressed', String(layout === key)); }
  main.classList.toggle('list', layout === 'list');
  let hasEntries = false;
  for (const [key, { section, heading, list }] of sections) {
    section.hidden = !list.childElementCount || (category !== 'all' && category !== key);
    heading.hidden = category !== 'all';
    hasEntries ||= !section.hidden;
  }
  empty.hidden = hasEntries;
}
update();
</script></body></html>`;
}
