/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, addDisposableListener, append } from '../../../../../base/browser/dom.js';
import { Gesture } from '../../../../../base/browser/touch.js';
import { ActionViewItem, IActionViewItemOptions } from '../../../../../base/browser/ui/actionbar/actionViewItems.js';
import { IAction } from '../../../../../base/common/actions.js';
import { safeIntl } from '../../../../../base/common/date.js';
import { localize } from '../../../../../nls.js';
import { PiChatOpenAIAccount } from '../../common/pi-chat-openai-account-types.js';
import { getOpenAIAccountUsage } from '../openAIAccountUsage.js';
import { formatOpenAILimitReset } from '../openAILimitReset.js';

const usagePercent = safeIntl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 });

/** Account-row presentation only; quota fetching and blocking-window selection live elsewhere. */
export class PiChatOpenAIAccountMenuItem extends ActionViewItem {
	private status: HTMLElement | undefined;
	private removeButton: HTMLButtonElement | undefined;

	constructor(action: IAction, options: IActionViewItemOptions, private account?: PiChatOpenAIAccount, private readonly onRemove?: (id: string) => void) {
		// ActionViewItem handles clicks; the lower-level isMenu mode expects Menu's separate mouse-up handler.
		super(undefined, action, { ...options, icon: false, label: true });
	}

	override render(container: HTMLElement): void {
		super.render(container);
		this.label?.setAttribute('role', 'menuitem');
		if (!this.account) { return; }
		container.classList.add('pi-chat-account-menu-row');
		this.status = append(container, $('span.pi-chat-account-usage', { 'aria-hidden': 'true' }));
		const removeButton = this.removeButton = append(container, $<HTMLButtonElement>('button.pi-chat-account-remove', { type: 'button', role: 'menuitem' }, $('span.codicon.codicon-close-compact', { 'aria-hidden': 'true' })));
		this._register(Gesture.ignoreTarget(removeButton));
		this._register(addDisposableListener(removeButton, 'click', event => {
			event.stopPropagation();
			if (this.action.enabled && this.account) { this.onRemove?.(this.account.id); }
		}));
		// Keep Enter and Space on the native button instead of triggering the row's ActionBar action.
		for (const type of ['keydown', 'keyup'] as const) {
			this._register(addDisposableListener(removeButton, type, event => {
				if (event.key === 'Enter' || event.key === ' ') { event.stopPropagation(); }
			}));
		}
		this._register(addDisposableListener(container, 'keydown', event => {
			if (event.key === 'ArrowRight' && event.target === this.label && !removeButton.disabled) {
				event.preventDefault();
				removeButton.focus();
			} else if (event.key === 'ArrowLeft' && event.target === removeButton) {
				event.preventDefault();
				this.label?.focus();
			}
		}));
		this.updateEnabled();
		this.updateAccount(this.account);
	}

	protected override updateEnabled(): void {
		super.updateEnabled();
		if (this.removeButton) { this.removeButton.disabled = !this.action.enabled; }
	}

	updateAccount(account: PiChatOpenAIAccount): void {
		this.account = account;
		this.action.label = account.email;
		if (this.removeButton) {
			const label = localize('piChat.removeAccount', "Remove {0}", account.email);
			this.removeButton.setAttribute('aria-label', label);
			this.removeButton.title = label;
		}
		if (!this.status) { return; }
		const usage = getOpenAIAccountUsage(account.limits);
		this.status.className = `pi-chat-account-usage pi-chat-account-usage-${usage.kind}`;
		this.status.textContent = '';
		let description: string;
		if (usage.kind === 'available') {
			const fiveHour = usagePercent.value.format(Math.min(99.9, usage.fiveHour) / 100);
			const weekly = usagePercent.value.format(Math.min(99.9, usage.weekly) / 100);
			this.status.textContent = localize('piChat.accountUsageAvailable', "5h {0} · Week {1}", fiveHour, weekly);
			description = localize('piChat.accountUsagePercent', "{0} used in 5 hours, {1} used this week", fiveHour, weekly);
		} else if (usage.kind === 'blocked') {
			const remaining = formatOpenAILimitReset(usage.resetsAt);
			this.status.textContent = usage.window === 'fiveHour' ? localize('piChat.accountUsageFiveHourReset', "5h resets in {0}", remaining) : localize('piChat.accountUsageWeeklyReset', "Week resets in {0}", remaining);
			description = this.status.textContent;
		} else {
			this.status.textContent = '—';
			description = localize('piChat.accountUsageUnknown', "Usage unavailable");
		}
		this.label?.setAttribute('aria-label', localize('piChat.accountUsageLabel', "{0}, {1}", account.email, description));
	}
}
