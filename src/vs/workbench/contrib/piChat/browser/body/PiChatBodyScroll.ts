/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, addDisposableListener, append, getWindow } from '../../../../../base/browser/dom.js';
import { Disposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { localize } from '../../../../../nls.js';

// Only follow near the bottom so scrolling up yields control quickly.
const bottomDistanceThreshold = 20;

/** Keeps transcript scrolling user-owned while messages and images arrive. */
export class PiChatBodyScroll extends Disposable {
	private readonly button: HTMLButtonElement;
	private following = true;
	private enabled = true;
	private visible = true;
	private hiddenTop = 0;
	private followedTop: number | undefined;
	private readonly resizeObserver: ResizeObserver;

	constructor(shell: HTMLElement, private readonly body: HTMLElement) {
		super();
		this.button = append(shell, $('button.pi-chat-scroll-to-bottom', {
			type: 'button',
			'aria-label': localize('piChat.scrollToBottom', "Scroll to latest message"),
			title: localize('piChat.scrollToBottom', "Scroll to latest message")
		})) as HTMLButtonElement;
		append(this.button, $('span.codicon.codicon-arrow-down', { 'aria-hidden': 'true' }));
		this.button.hidden = true;
		this._register(addDisposableListener(body, 'scroll', () => {
			if (!this.visible || !this.body.clientHeight) { return; }
			if (this.body.scrollTop !== this.followedTop || !this.following) {
				this.following = this.distanceFromBottom() <= bottomDistanceThreshold;
			}
			this.updateButton();
		}));
		this._register(addDisposableListener(this.button, 'click', () => {
			this.following = true;
			this.pinToBottom();
			this.updateButton();
		}));
		this.resizeObserver = new (getWindow(body).ResizeObserver)(() => {
			if (!this.enabled || !this.visible || !this.body.clientHeight) { return; }
			if (this.shouldFollow) { this.pinToBottom(); }
			this.updateButton();
		});
		this._register(toDisposable(() => this.resizeObserver.disconnect()));
	}

	observeContent(content: HTMLElement | undefined): void {
		this.resizeObserver.disconnect();
		if (content) {
			this.resizeObserver.observe(content);
			this.resizeObserver.observe(this.body);
		}
	}

	get shouldFollow(): boolean {
		// A wheel/keyboard scroll may already have moved the viewport before its scroll event fires.
		if (this.visible && this.body.clientHeight && this.followedTop !== undefined && this.body.scrollTop < this.followedTop && this.distanceFromBottom() > bottomDistanceThreshold) {
			this.following = false;
		}
		return this.following;
	}

	/** Capture before hiding/detaching; restore after the transcript has layout again. */
	setVisible(visible: boolean): void {
		if (visible === this.visible) { return; }
		if (!visible) {
			void this.shouldFollow;
			this.hiddenTop = this.body.scrollTop;
		}
		this.visible = visible;
		if (visible) { this.afterRender(this.following, this.hiddenTop); }
		else { this.updateButton(); }
	}

	setEnabled(enabled: boolean): void {
		if (this.enabled === enabled) { return; }
		this.enabled = enabled;
		this.reset();
		if (!enabled) { this.body.scrollTop = 0; }
	}

	reset(): void {
		this.followedTop = undefined;
		this.following = true;
		this.hiddenTop = 0;
		this.button.hidden = true;
	}

	afterRender(follow: boolean, previousTop: number): void {
		if (!this.enabled || !this.visible || !this.body.clientHeight) { return; }
		if (follow) { this.pinToBottom(); }
		else { this.body.scrollTop = previousTop; }
		this.updateButton();
	}

	private pinToBottom(): void {
		this.body.scrollTop = this.body.scrollHeight;
		this.followedTop = this.body.scrollTop;
	}

	private distanceFromBottom(): number {
		return Math.max(0, this.body.scrollHeight - this.body.scrollTop - this.body.clientHeight);
	}

	private updateButton(): void {
		this.button.hidden = !this.enabled || !this.visible || this.body.clientHeight === 0 || this.distanceFromBottom() <= bottomDistanceThreshold;
	}
}
