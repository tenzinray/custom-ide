/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, append, clearNode, getWindow } from '../../../../../base/browser/dom.js';
import { DisposableStore, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { localize } from '../../../../../nls.js';
import { IMarkdownRendererService } from '../../../../../platform/markdown/browser/markdownRenderer.js';
import { CuratedMedia } from '../../../mediaPreview/common/curatedMedia.js';
import { PiChatMessage } from '../../common/pi-chat-types.js';
import { retainPiChatPreviewImages } from './PiChatImagePreview.js';
import { PiChatMessageCopy } from './PiChatMessageCopy.js';
import { renderPiChatUserText } from './PiChatFileLinks.js';
import { renderPiChatCuratedMedia } from './PiChatCuratedMedia.js';
import { renderPiChatTool } from './PiChatToolMessage.js';

export interface RenderedPiChatMessage {
	readonly element: HTMLElement;
	message: PiChatMessage;
	update(message: PiChatMessage): void;
	dispose(): void;
}

/** Owns a single row’s controls and the portion that changes when that message streams. */
export function renderPiChatMessageRow(message: PiChatMessage, markdown: IMarkdownRendererService, copy: PiChatMessageCopy, repoPath: string,
	onListen: (text: string, button: HTMLButtonElement, response: HTMLElement) => void, decorate: (element: HTMLElement, disposables: DisposableStore) => Promise<void>, openTable?: (table: HTMLTableElement) => void, openMedia?: (media: CuratedMedia) => void): RenderedPiChatMessage {
	const disposables = new DisposableStore();
	const element = $(message.role === 'user' ? '.pi-chat-message-row.pi-chat-user' : '.pi-chat-assistant-message');
	let render: (next: PiChatMessage) => void;
	if (message.role === 'user') {
		const bubble = append(element, $('.pi-chat-message-text'));
		renderPiChatUserText(bubble, message.content);
		const actions = append(bubble, $('.pi-chat-user-actions'));
		const button = copy.renderButton(actions, message.id, message.content);
		bubble.addEventListener('click', event => {
			if (!(event.target instanceof getWindow(bubble).Element && event.target.closest('a')) && getWindow(bubble).getSelection()?.isCollapsed !== false) { button.click(); }
		});
		void decorate(bubble, disposables);
		render = () => { };
	} else if (message.kind === 'text') {
		const response = append(element, $('.pi-chat-assistant-response'));
		const current = disposables.add(new MutableDisposable<DisposableStore>());
		const pending = disposables.add(new MutableDisposable<DisposableStore>());
		let text: HTMLElement | undefined;
		let content = message.content;
		const actions = append(response, $('.pi-chat-response-actions'));
		const listen = append(actions, $('button.pi-chat-listen', { type: 'button', title: localize('piChat.listenResponse', "Listen to this response") })) as HTMLButtonElement;
		listen.addEventListener('click', () => onListen(content, listen, response));
		append(listen, $('span.pi-chat-listen-icon', { 'aria-hidden': 'true' }));
		append(listen, $('span', {}, localize('piChat.listen', "Listen")));
		copy.renderButton(actions, message.id, () => content);
		render = next => {
			if (next.role !== 'assistant' || next.kind !== 'text') { return; }
			content = next.content;
			actions.hidden = !content.trim();
			const store = new DisposableStore();
			pending.value = store;
			const replacement = $('.pi-chat-assistant-text');
			replacement.appendChild(renderPiChatCuratedMedia(markdown, content, repoPath, store, openTable, openMedia));
			const commit = () => {
				if (pending.value !== store) { return; }
				if (text) { text.replaceWith(replacement); } else { response.prepend(replacement); }
				text = replacement;
				current.value = pending.clearAndLeak();
			};
			const decorated = decorate(replacement, store);
			// Keep the old preview in view while links in the updated Markdown resolve.
			// The asynchronous file-link decorator owns these preview elements.
			// eslint-disable-next-line no-restricted-syntax
			if (text?.querySelector('.pi-chat-image-preview-slot')) {
				const previous = text;
				void decorated.then(() => {
					if (pending.value !== store) { return; }
					retainPiChatPreviewImages(previous, replacement);
					commit();
				});
			} else { commit(); }
		};
	} else {
		const content = disposables.add(new DisposableStore());
		render = next => {
			if (next.role !== 'assistant' || next.kind === 'text') { return; }
			const open = element.firstElementChild?.hasAttribute('open');
			content.clear();
			clearNode(element);
			if (next.kind === 'tool') {
				renderPiChatTool(element, next);
			} else if (next.kind === 'thinking') {
				const details = append(element, $('details.pi-chat-activity-row'));
				const summary = append(details, $('summary'));
				const text = next.content.replace(/\*\*/g, '');
				append(summary, $('.codicon.codicon-cloud', { 'aria-hidden': 'true' }));
				append(summary, $('span.pi-chat-activity-target', {}, text));
				append(details, $('pre.pi-chat-activity-output', {}, text));
			} else {
				append(element, $('.pi-chat-notice' + (next.noticeType === 'warning' ? '.pi-chat-warning' : ''), {}, next.content));
			}
			if (open && element.firstElementChild?.tagName === 'DETAILS') { element.firstElementChild.setAttribute('open', ''); }
			void decorate(element, content);
		};
	}
	render(message);
	return { element, message, update(next) { this.message = next; render(next); }, dispose: () => disposables.dispose() };
}
