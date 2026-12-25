/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { mainWindow } from '../../../../../base/browser/window.js';
import { timeout } from '../../../../../base/common/async.js';
import { toDisposable } from '../../../../../base/common/lifecycle.js';
import { mock } from '../../../../../base/test/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { IContextViewDelegate, IContextViewService, IOpenContextView } from '../../../../../platform/contextview/browser/contextView.js';
import { PiChatOpenAIAccountPicker } from '../../browser/footer/PiChatOpenAIAccountPicker.js';
import { PiChatOpenAIAccount } from '../../common/pi-chat-openai-account-types.js';

suite('PiChatOpenAIAccountPicker', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	function contextViews(): IContextViewService {
		return new class extends mock<IContextViewService>() {
			override showContextView(delegate: IContextViewDelegate): IOpenContextView {
				const container = mainWindow.document.createElement('div');
				mainWindow.document.body.append(container);
				const rendering = delegate.render(container);
				let closed = false;
				const view = { close: () => { if (!closed) { closed = true; delegate.onHide?.(); rendering.dispose(); container.remove(); } } };
				store.add(toDisposable(() => view.close()));
				delegate.focus?.();
				return view;
			}
		}();
	}

	test('shows only the username when closed and full emails in the account menu', async () => {
		const host = mainWindow.document.createElement('div');
		const selections: (string | undefined)[] = [];
		const picker = store.add(new PiChatOpenAIAccountPicker(host, id => selections.push(id), () => {}, contextViews()));
		picker.update({ activeId: 'a', accounts: [{ id: 'a', email: 'a@example.test' }, { id: 'b', email: 'b@example.test' }], busy: false });
		const button = host.querySelector<HTMLButtonElement>('button')!;
		button.click();
		const labels = Array.from(mainWindow.document.querySelectorAll<HTMLElement>('.pi-chat-account-menu .action-label'));
		assert.deepStrictEqual({ username: host.querySelector('.pi-chat-account-label')?.textContent, disabled: button.disabled, labels: labels.map(label => label.textContent), buttonStatus: host.querySelector('.pi-chat-account-usage') }, {
			username: 'a', disabled: false, labels: ['a@example.test', 'b@example.test', 'Add ChatGPT Account…'], buttonStatus: null,
		});
		labels[1].click();
		await timeout(0);
		button.click();
		mainWindow.document.querySelector<HTMLElement>('.pi-chat-account-menu .action-item:last-child .action-label')!.click();
		await timeout(0);
		assert.deepStrictEqual({ selections, username: host.querySelector('.pi-chat-account-label')?.textContent }, { selections: ['b', undefined], username: 'a' });
	});

	test('shows account-specific usage only in menu rows and updates an open menu', () => {
		const host = mainWindow.document.createElement('div');
		const picker = store.add(new PiChatOpenAIAccountPicker(host, () => {}, () => {}, contextViews()));
		const now = Date.now();
		const reset = Math.floor(now / 1000) + 5400;
		const accounts: PiChatOpenAIAccount[] = [
			{ id: 'ready', email: 'ready@example.test', limits: { updatedAt: now, fiveHour: { usedPercent: 50, resetsAt: reset }, weekly: { usedPercent: 30, resetsAt: reset } } },
			{ id: 'blocked', email: 'blocked@example.test', limits: { updatedAt: now, fiveHour: { usedPercent: 100, resetsAt: reset }, weekly: { usedPercent: 30, resetsAt: reset * 2 } } },
			{ id: 'unknown', email: 'unknown@example.test' },
		];
		picker.update({ activeId: 'ready', accounts, busy: false });
		host.querySelector<HTMLButtonElement>('button')!.click();
		const rows = () => Array.from(mainWindow.document.querySelectorAll('.pi-chat-account-menu-row'), row => ({ email: row.querySelector('.action-label')?.textContent, available: row.querySelector('.pi-chat-account-usage-available')?.textContent, countdown: row.querySelector('.pi-chat-account-usage-blocked')?.textContent, unknown: !!row.querySelector('.pi-chat-account-usage-unknown') }));
		assert.deepStrictEqual(rows(), [
			{ email: 'ready@example.test', available: '5h 50% · Week 30%', countdown: undefined, unknown: false },
			{ email: 'blocked@example.test', available: undefined, countdown: '5h resets in 1h 30m', unknown: false },
			{ email: 'unknown@example.test', available: undefined, countdown: undefined, unknown: true },
		]);
		picker.update({ activeId: 'ready', accounts: accounts.map(account => ({ ...account, limits: accounts[0].limits })), busy: false });
		assert.strictEqual(rows().every(row => row.available && row.countdown === undefined), true);
		assert.strictEqual(host.querySelector('.pi-chat-account-usage'), null);
	});

	test('supports keyboard selection and restores the closed button focus', async () => {
		const host = mainWindow.document.createElement('div');
		mainWindow.document.body.append(host);
		store.add(toDisposable(() => host.remove()));
		const selections: (string | undefined)[] = [];
		const picker = store.add(new PiChatOpenAIAccountPicker(host, id => selections.push(id), () => {}, contextViews()));
		picker.update({ activeId: 'a', accounts: [{ id: 'a', email: 'a@example.test' }, { id: 'b', email: 'b@example.test' }], busy: false });
		const button = host.querySelector<HTMLButtonElement>('button')!;
		button.click();
		mainWindow.document.activeElement!.dispatchEvent(new mainWindow.KeyboardEvent('keydown', { key: 'ArrowDown', keyCode: 40, bubbles: true }));
		mainWindow.document.activeElement!.dispatchEvent(new mainWindow.KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true }));
		mainWindow.document.activeElement!.dispatchEvent(new mainWindow.KeyboardEvent('keyup', { key: 'Enter', keyCode: 13, bubbles: true }));
		await timeout(0);
		assert.deepStrictEqual({ selections, expanded: button.getAttribute('aria-expanded'), focused: mainWindow.document.activeElement === button }, { selections: ['b'], expanded: 'false', focused: true });
	});

	test('asks to remove the clicked account without selecting it, only when idle', () => {
		const host = mainWindow.document.createElement('div');
		const selections: (string | undefined)[] = [];
		const removals: string[] = [];
		const picker = store.add(new PiChatOpenAIAccountPicker(host, id => selections.push(id), id => removals.push(id), contextViews()));
		picker.update({ activeId: 'a', accounts: [{ id: 'a', email: 'a@example.test' }, { id: 'b', email: 'b@example.test' }], busy: false });
		const button = host.querySelector<HTMLButtonElement>('button')!;
		button.click();
		const removeButtons = mainWindow.document.querySelectorAll<HTMLButtonElement>('.pi-chat-account-remove');
		picker.setBusy(true);
		removeButtons[1].click();
		assert.deepStrictEqual({ disabled: removeButtons[1].disabled, removals }, { disabled: true, removals: [] });
		picker.setBusy(false);
		removeButtons[1].click();
		assert.deepStrictEqual({ labels: [...removeButtons].map(button => button.getAttribute('aria-label')), selections, removals, expanded: button.getAttribute('aria-expanded') }, {
			labels: ['Remove a@example.test', 'Remove b@example.test'], selections: [], removals: ['b'], expanded: 'false',
		});
	});

	test('opens during turns and leaves account choices read-only until all turns finish', async () => {
		const host = mainWindow.document.createElement('div');
		const selections: (string | undefined)[] = [];
		const picker = store.add(new PiChatOpenAIAccountPicker(host, id => selections.push(id), () => {}, contextViews()));
		const button = host.querySelector<HTMLButtonElement>('button')!;
		const state = { activeId: 'a', accounts: [{ id: 'a', email: 'a@example.test' }, { id: 'b', email: 'b@example.test' }], busy: false };
		picker.update(state);
		picker.setBusy(true);
		button.click();
		const labels = mainWindow.document.querySelectorAll<HTMLElement>('.pi-chat-account-menu .action-label');
		labels[1].click();
		assert.deepStrictEqual({ expanded: button.getAttribute('aria-expanded'), rowDisabled: labels[1].getAttribute('aria-disabled'), selected: selections }, { expanded: 'true', rowDisabled: 'true', selected: [] });
		picker.update({ ...state, busy: true });
		picker.setBusy(false);
		labels[1].click();
		assert.strictEqual(selections.length, 0);
		picker.update(state);
		labels[1].click();
		await timeout(0);
		assert.deepStrictEqual({ expanded: button.getAttribute('aria-expanded'), selected: selections }, { expanded: 'false', selected: ['b'] });
	});
});
