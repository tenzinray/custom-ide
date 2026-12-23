/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, append, clearNode } from '../../../../../base/browser/dom.js';
import { Disposable, DisposableMap, DisposableStore, toDisposable } from '../../../../../base/common/lifecycle.js';
import { equals } from '../../../../../base/common/objects.js';
import { localize } from '../../../../../nls.js';
import { IMarkdownRendererService } from '../../../../../platform/markdown/browser/markdownRenderer.js';
import { CuratedMedia } from '../../../mediaPreview/common/curatedMedia.js';
import { PiChatMessage } from '../../common/pi-chat-types.js';
import { PiChatQueuedPrompt } from '../../common/pi-chat-run-types.js';
import { renderPiChatQueuedPrompts } from './PiChatQueuedPrompts.js';
import { PiChatMessageCopy } from './PiChatMessageCopy.js';
import { RenderedPiChatMessage, renderPiChatMessageRow } from './PiChatMessageRow.js';

function sameLiveMessage(live: PiChatMessage, saved: PiChatMessage): boolean {
	if (live.id === saved.id) { return true; }
	if (live.role === 'user') { return saved.role === 'user' && live.content === saved.content; }
	return (live.kind === 'text' || live.kind === 'thinking') && saved.role === 'assistant' && saved.kind === live.kind && live.content === saved.content;
}

/** Retains unchanged rows (including their image, playback and disclosure DOM) across turn events. */
export class PiChatConversationBody extends Disposable {
	readonly element: HTMLElement;
	private readonly older: HTMLButtonElement;
	private readonly empty: HTMLElement;
	private readonly tail: HTMLElement;
	private readonly rows = this._register(new DisposableMap<string, RenderedPiChatMessage>());
	private start: number | undefined;
	private queued: readonly PiChatQueuedPrompt[] = [];

	constructor(container: HTMLElement, onLoadEarlier: () => void,
		private readonly onListen: (text: string, button: HTMLButtonElement, response: HTMLElement) => void,
		private readonly markdown: IMarkdownRendererService, private readonly copy: PiChatMessageCopy,
		private readonly onCancel: (id: string) => void, private readonly onSendNow: (id: string) => void,
		private readonly repoPath: string, private readonly decorate: (element: HTMLElement, disposables: DisposableStore) => Promise<void>, workingStatus: HTMLElement, private readonly openTable?: (table: HTMLTableElement) => void, private readonly openMedia?: (media: CuratedMedia) => void) {
		super();
		clearNode(container);
		this.element = append(container, $('.pi-chat-messages'));
		this._register(toDisposable(() => this.element.remove()));
		this.older = append(this.element, $('button.pi-chat-load-earlier', { type: 'button' }, localize('piChat.loadEarlier', "Load Earlier Messages"))) as HTMLButtonElement;
		this.older.addEventListener('click', onLoadEarlier);
		this.empty = append(this.element, $('.pi-chat-empty'));
		append(this.empty, $('h1', {}, localize('piChat.emptyConversation', "New Chat")));
		this.tail = append(this.element, $('.pi-chat-queued-prompts'));
		append(this.element, workingStatus);
	}

	/** Saved JSONL assigns different IDs to live text and user messages. Adopt the saved IDs without remounting matching rows. */
	adoptSavedMessages(live: readonly PiChatMessage[], saved: readonly PiChatMessage[], liveStart: number): void {
		const priorId = live[liveStart - 1]?.id;
		const savedStart = priorId ? saved.findIndex(message => message.id === priorId) + 1 : 0;
		let before = saved.length;
		for (let index = live.length - 1; index >= liveStart; index--) {
			const message = live[index];
			for (let candidate = before - 1; candidate >= savedStart; candidate--) {
				const persisted = saved[candidate];
				if (!sameLiveMessage(message, persisted)) { continue; }
				before = candidate;
				const row = this.rows.get(message.id);
				if (row && message.id !== persisted.id && !this.rows.has(persisted.id)) {
					this.rows.deleteAndLeak(message.id);
					this.rows.set(persisted.id, row);
					// A render may have been deferred during selection; only skip it if the row is current.
					if (sameLiveMessage(row.message, persisted)) { row.message = persisted; }
				}
				break;
			}
		}
	}

	update(messages: readonly PiChatMessage[], count: number, queued: readonly PiChatQueuedPrompt[]): void {
		// Keep the current leading row when messages arrive instead of sliding the window forward.
		const requestedStart = Math.max(0, messages.length - count);
		this.start = Math.min(this.start ?? requestedStart, requestedStart);
		const visible = messages.slice(this.start);
		const ids = new Set(visible.map(message => message.id));
		for (const [id, row] of this.rows) {
			if (!ids.has(id)) { row.element.remove(); this.rows.deleteAndDispose(id); }
		}
		this.older.hidden = this.start === 0;
		this.empty.hidden = messages.length > 0;
		let next = this.empty.nextSibling;
		for (const message of visible) {
			let row = this.rows.get(message.id);
			if (!row) {
				row = renderPiChatMessageRow(message, this.markdown, this.copy, this.repoPath, this.onListen, this.decorate, this.openTable, this.openMedia);
				this.rows.set(message.id, row);
			} else if (row.message !== message) {
				if (equals(row.message, message)) { row.message = message; }
				else { row.update(message); }
			}
			if (row.element !== next) { this.element.insertBefore(row.element, next); }
			next = row.element.nextSibling;
		}
		if (this.queued.length !== queued.length || this.queued.some((prompt, index) => prompt.id !== queued[index].id || prompt.text !== queued[index].text)) {
			this.queued = queued;
			clearNode(this.tail);
			renderPiChatQueuedPrompts(this.tail, queued, this.onCancel, this.onSendNow);
		}
	}
}
