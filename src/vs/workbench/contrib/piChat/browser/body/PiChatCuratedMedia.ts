/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, addDisposableListener, append } from '../../../../../base/browser/dom.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { lexer, Tokens } from '../../../../../base/common/marked/marked.js';
import { localize } from '../../../../../nls.js';
import { IMarkdownRenderer } from '../../../../../platform/markdown/browser/markdownRenderer.js';
import { CuratedMedia, curatedMediaFence, validateCuratedMedia } from '../../../mediaPreview/common/curatedMedia.js';
import { renderPiChatFileMarkdown } from './PiChatFileLinks.js';

/** Require a complete top-level fence, so streamed or quoted examples don't become actions. */
export function renderPiChatCuratedMedia(markdown: IMarkdownRenderer, content: string, repoPath: string, store: DisposableStore, openTable?: (table: HTMLTableElement) => void, openMedia?: (media: CuratedMedia) => void): HTMLElement {
	const render = (value: string) => store.add(renderPiChatFileMarkdown(markdown, value, repoPath, openTable)).element;
	if (!openMedia || !content.includes(curatedMediaFence)) { return render(content); }
	const source = content.replace(/\r\n?/g, '\n');
	let cursor = 0;
	let searchFrom = 0;
	let root: HTMLElement | undefined;
	for (const token of lexer(source)) {
		const offset = source.indexOf(token.raw, searchFrom);
		if (offset < 0) { continue; }
		searchFrom = offset + token.raw.length;
		if (token.type !== 'code') { continue; }
		const block = token as Tokens.Code;
		if (block.lang !== curatedMediaFence || !block.raw.startsWith('```' + curatedMediaFence) || !/\n```[ \t]*(?:\n|$)$/.test(block.raw.trimEnd())) { continue; }
		let media: CuratedMedia | undefined;
		try { media = validateCuratedMedia(JSON.parse(block.text)); } catch { continue; }
		if (!media) { continue; }
		const gallery = media;
		root ??= $('div');
		if (offset > cursor) { append(root, render(source.slice(cursor, offset))); }
		const label = gallery.kind === 'image' ? localize('piChat.openImages', "Open Image Multi View") : localize('piChat.openAudio', "Open Audio Multi View");
		const button = append(root, $('button.pi-chat-open-table.pi-chat-open-media', { type: 'button' }, gallery.title ? localize('piChat.openMediaTitled', "{0}: {1}", label, gallery.title) : label));
		store.add(addDisposableListener(button, 'click', () => openMedia(gallery)));
		cursor = searchFrom;
	}
	if (!root) { return render(content); }
	if (cursor < source.length) { append(root, render(source.slice(cursor))); }
	return root;
}
