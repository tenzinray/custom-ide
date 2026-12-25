/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, append, clearNode } from '../../../../../base/browser/dom.js';
import { URI } from '../../../../../base/common/uri.js';
import { localize } from '../../../../../nls.js';
import { IDisposable, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IContextViewService } from '../../../../../platform/contextview/browser/contextView.js';
import { getReasoningEffortLabel } from '../../../../../platform/agentHost/common/reasoningEffort.js';
import { PiChatReasoning } from '../../common/pi-chat-run-types.js';
import { IChatSpeechToTextService } from '../../../chat/browser/speechToText/chatSpeechToTextService.js';
import { basename, dirname, isEqual } from '../../../../../base/common/resources.js';
import { PiChatOpenAIAccounts } from '../../common/pi-chat-openai-account-types.js';
import { PiChatOpenAIAccountPicker } from './PiChatOpenAIAccountPicker.js';
import { PiChatDictation } from './PiChatDictation.js';
import { PiChatSessionSummary } from '../../common/pi-chat-types.js';
import { PiChatInputCacheService } from '../PiChatInputCacheService.js';
import { PiChatPromptInput } from './PiChatPromptInput.js';
import { PiChatTurnStatusBar } from './PiChatTurnStatusBar.js';

export interface PiChatFooterControls extends IDisposable {
	setBusy(busy: boolean): void;
	setReasoning(reasoning: PiChatReasoning | undefined): void;
	setAccounts(accounts: PiChatOpenAIAccounts | undefined): void;
	recordEvent(): void;
	restore(text: string): void;
	insertFiles(resources: readonly URI[], position?: string): void;
}

/** Composer presentation and local draft state; the conversation pane owns sending. */
export function renderPiChatFooter(footer: HTMLElement, summary: PiChatSessionSummary | undefined, modelName: string | undefined, models: readonly string[], cache: PiChatInputCacheService, onSelectModel: (model: string) => void, onSelectReasoning: (level: string) => void, onSend: (text: string) => Promise<void>, onStop: () => Promise<void>, speech: IChatSpeechToTextService, configuration: IConfigurationService, logService: ILogService, repoRoot: URI, onSelectAccount: (id?: string) => void, onRemoveAccount: (id: string) => void, contextViews: IContextViewService): PiChatFooterControls {
	clearNode(footer);
	const statusBar = new MutableDisposable<PiChatTurnStatusBar>();
	const statusHost = append(footer, $('.pi-chat-turn-status-host'));
	const composer = append(footer, $('.pi-chat-composer'));
	const promptInput = new PiChatPromptInput(composer, summary?.id, cache, onSend, () => update());
	const controls = append(composer, $('.pi-chat-composer-controls'));
	const selectors = append(controls, $('.pi-chat-composer-selectors'));
	let modelSelect: HTMLSelectElement | undefined;
	if (modelName) {
		const model = append(selectors, $('label.pi-chat-model'));
		append(model, $('span.pi-chat-sr-only', {}, localize('piChat.modelLabel', "Model for this chat")));
		const select = append(model, $('select', { 'aria-label': localize('piChat.modelLabel', "Model for this chat"), title: localize('piChat.chooseModel', "Choose a model") })) as HTMLSelectElement;
		for (const name of [modelName, ...models.filter(name => name !== modelName)]) {
			append(select, $('option', { value: name }, name));
		}
		modelSelect = select;
		select.value = modelName;
		select.addEventListener('change', () => onSelectModel(select.value));
		append(model, $('span.codicon.codicon-chevron-down', { 'aria-hidden': 'true' }));
	}
	let reasoningSelect: HTMLSelectElement | undefined;
	const reasoningLabel = localize('piChat.reasoningLabel', "Reasoning Level");
	if (summary) {
		const reasoning = append(selectors, $('label.pi-chat-model.pi-chat-reasoning'));
		const select = append(reasoning, $('select', { 'aria-label': reasoningLabel, title: reasoningLabel })) as HTMLSelectElement;
		reasoningSelect = select;
		select.addEventListener('change', () => onSelectReasoning(select.value));
		append(reasoning, $('span.codicon.codicon-chevron-down', { 'aria-hidden': 'true' }));
	}
	const actions = append(controls, $('.pi-chat-composer-actions'));
	const dictationStatus = append(actions, $('span.pi-chat-dictation-status', { role: 'status', 'aria-live': 'polite' }));
	const mic = append(actions, $('button.pi-chat-dictation.codicon.codicon-mic', { type: 'button' })) as HTMLButtonElement;
	const dictation = new PiChatDictation(mic, dictationStatus, promptInput, speech, configuration, logService);
	const send = append(actions, $('button.pi-chat-send.codicon.codicon-arrow-up', { 'aria-label': localize('piChat.send', "Send message"), title: localize('piChat.send', "Send message") })) as HTMLButtonElement;
	const note = append(footer, $('.pi-chat-composer-note'));
	const accountPicker = new PiChatOpenAIAccountPicker(note, onSelectAccount, onRemoveAccount, contextViews);
	if (summary) {
		const repo = URI.file(summary.repoPath);
		append(note, $('span.pi-chat-repo-label', {}, isEqual(dirname(repo), repoRoot) ? basename(repo) : summary.repoPath));
	} else { append(note, $('span.pi-chat-repo-label', {}, localize('piChat.chooseConversation', "Select a conversation or start a new chat..."))); }
	let busy = false;
	let reasoningLevels: readonly string[] = [];
	const update = () => { send.disabled = !promptInput.canSend; };
	const updateSelectors = () => {
		if (modelSelect) { modelSelect.disabled = busy; }
		if (reasoningSelect) { reasoningSelect.disabled = busy || reasoningLevels.length < 2; }
	};
	const setReasoning = (reasoning: PiChatReasoning | undefined) => {
		if (!reasoningSelect) { return; }
		reasoningLevels = reasoning?.levels ?? [];
		clearNode(reasoningSelect);
		for (const level of reasoningLevels) {
			append(reasoningSelect, $('option', { value: level }, level === 'off' ? localize('piChat.reasoningOff', "Off") : getReasoningEffortLabel(level)));
		}
		if (reasoning) { reasoningSelect.value = reasoning.level; }
		else { append(reasoningSelect, $('option', { value: '' }, reasoningLabel)); }
		updateSelectors();
	};
	const setBusy = (value: boolean) => {
		if (busy === value) { return; }
		busy = value;
		updateSelectors();
		accountPicker.setBusy(value);
		if (busy) { statusBar.value = new PiChatTurnStatusBar(statusHost, onStop); }
		else { statusBar.clear(); }
		update();
	};
	send.addEventListener('click', () => promptInput.submit());
	update();
	setReasoning(undefined);
	return { setBusy, setReasoning, setAccounts: accounts => accountPicker.update(accounts), recordEvent: () => statusBar.value?.recordEvent(), restore: text => promptInput.restore(text), insertFiles: (resources, position) => promptInput.insertFiles(resources, position), dispose: () => { accountPicker.dispose(); dictation.dispose(); statusBar.dispose(); promptInput.dispose(); } };
}
