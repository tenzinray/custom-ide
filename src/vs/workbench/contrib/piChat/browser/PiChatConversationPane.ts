/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, addDisposableListener, append, clearNode, DragAndDropObserver, getWindow } from '../../../../base/browser/dom.js';
import { DataTransfers } from '../../../../base/browser/dnd.js';
import { CodeDataTransfers, containsDragType, extractEditorsDropData } from '../../../../platform/dnd/browser/dnd.js';
import { Schemas } from '../../../../base/common/network.js';
import { URI } from '../../../../base/common/uri.js';
import { joinPath } from '../../../../base/common/resources.js';
import { IPathService } from '../../../../platform/path/common/pathService.js';
import { IPiChatOpenAIAccountService } from './PiChatOpenAIAccountService.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { IntervalTimer } from '../../../../base/common/async.js';
import { generateUuid } from '../../../../base/common/uuid.js';
import { localize } from '../../../../nls.js';
import { Disposable, DisposableStore, MutableDisposable } from '../../../../base/common/lifecycle.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { IMarkdownRendererService } from '../../../../platform/markdown/browser/markdownRenderer.js';
import { IClipboardService } from '../../../../platform/clipboard/common/clipboardService.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { IChatSpeechToTextService } from '../../chat/browser/speechToText/chatSpeechToTextService.js';
import { PiChatSessionHistory, PiChatSessionSummary, PiChatMessage } from '../common/pi-chat-types.js';
import { PiChatContextUsage } from '../common/pi-chat-context-usage-types.js';
import { PiChatQueuedPrompt, PiChatRunEvent, PiChatRunSnapshot } from '../common/pi-chat-run-types.js';
import { IHoverService } from '../../../../platform/hover/browser/hover.js';
import { IContextViewService } from '../../../../platform/contextview/browser/contextView.js';
import { PiChatFileLinkService } from './PiChatFileLinkService.js';
import { decoratePiChatFileLinks } from './body/PiChatFileLinks.js';
import { openPiChatTableEditor } from './body/PiChatMarkdownTable.js';
import { openCuratedMediaCommand } from '../../mediaPreview/common/curatedMedia.js';
import { takeFolderMediaPositionDrag } from '../../mediaPreview/browser/folderMediaPositionDrag.js';
import { IWebviewWorkbenchService } from '../../webviewPanel/browser/webviewWorkbenchService.js';
import { decoratePiChatPermissionLinks } from './body/PiChatPermissionLinks.js';
import { PiChatInputCacheService } from './PiChatInputCacheService.js';
import { IPiChatOpenAILimitsService } from './PiChatOpenAILimitsService.js';
import { IPiChatSelectionService, PiChatSessionOpenOptions } from './PiChatSelectionService.js';
import { PiChatConversationBody } from './body/PiChatConversationBody.js';
import { renderPiChatNewChat } from './body/PiChatNewChatBody.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { PiChatSpeakPlayback } from './body/PiChatSpeakPlayback.js';
import { PiChatListenPlayback } from './body/PiChatListenPlayback.js';
import { PiChatBodyScroll } from './body/PiChatBodyScroll.js';
import { PiChatWorkingStatus } from './body/PiChatWorkingStatus.js';
import { PiChatMessageCopy } from './body/PiChatMessageCopy.js';
import { PiChatSessionLoadService } from './PiChatSessionLoadService.js';
import { PiChatModelService } from './PiChatModelService.js';
import { isPiChatDragEvent } from './PiChatGroupDropTarget.js';
import { PiChatRepoPickerContainer } from './PiChatRepoPickerContainer.js';
import { PiChatFooterControls, renderPiChatFooter } from './footer/PiChatConversationFooter.js';
import { PiChatReasoningService } from './PiChatReasoningService.js';
import { renderPiChatHeader } from './header/PiChatConversationHeader.js';
import './media/piChat.css';

/** Smart conversation shared by the secondary view and editor tabs. */
export class PiChatConversationPane extends Disposable {
	readonly element: HTMLElement;
	private readonly header: HTMLElement;
	private readonly body: HTMLElement;
	private readonly bodyScroll: PiChatBodyScroll;
	private readonly footer: HTMLElement;
	private readonly transcript = this._register(new MutableDisposable<PiChatConversationBody>());
	private readonly turnState = this._register(new Emitter<'running' | 'completed' | 'idle'>());
	readonly onDidChangeTurnState = this.turnState.event;
	private readonly renderedMessages = this._register(new MutableDisposable<DisposableStore>());
	private readonly emptyPicker = this._register(new MutableDisposable<PiChatRepoPickerContainer>());
	private readonly playback = this._register(new MutableDisposable<PiChatListenPlayback>());
	private readonly loader: PiChatSessionLoadService;
	private readonly fileLinks: PiChatFileLinkService;
	private readonly commands: ICommandService;
	private readonly selection: IPiChatSelectionService;
	private readonly inputCache: PiChatInputCacheService;
	private readonly limitClock = this._register(new IntervalTimer());
	private readonly copy: PiChatMessageCopy;
	private readonly speakPlayback: PiChatSpeakPlayback;
	private queued: PiChatQueuedPrompt[] = [];
	private readonly footerControls = this._register(new MutableDisposable<PiChatFooterControls>());
	private sending = false;
	private readonly workingStatus = new PiChatWorkingStatus();
	private readonly reasoning: PiChatReasoningService;
	private readonly modelsForSession = new Map<string, string>();
	private models: string[] = [];
	private defaultModel: string | undefined;
	private requestId = 0;
	private history: PiChatSessionHistory | undefined;
	private summary: PiChatSessionSummary | undefined;
	private messageCount = 120;
	private liveStart = 0;
	private renderPending = false;
	private showOpenAILimits = true;
	private sessionOpenOptions: PiChatSessionOpenOptions = {};

	constructor(parent: HTMLElement, @IInstantiationService private readonly instantiationService: IInstantiationService, @IMarkdownRendererService private readonly markdown: IMarkdownRendererService, @IClipboardService clipboardService: IClipboardService, @IPiChatOpenAILimitsService private readonly openAILimits: IPiChatOpenAILimitsService, @IChatSpeechToTextService private readonly speech: IChatSpeechToTextService, @IConfigurationService private readonly configuration: IConfigurationService, @ILogService private readonly logService: ILogService, @IPiChatOpenAIAccountService private readonly accounts: IPiChatOpenAIAccountService, @IPathService private readonly paths: IPathService, @IHoverService private readonly hover: IHoverService, @INotificationService notifications: INotificationService, @IContextViewService private readonly contextViews: IContextViewService, @IWebviewWorkbenchService private readonly webviews: IWebviewWorkbenchService) {
		super();
		this.loader = instantiationService.createInstance(PiChatSessionLoadService);
		this.fileLinks = instantiationService.createInstance(PiChatFileLinkService);
		this.commands = instantiationService.invokeFunction(accessor => accessor.get(ICommandService));
		this.reasoning = new PiChatReasoningService(this.commands);
		this.selection = instantiationService.invokeFunction(accessor => accessor.get(IPiChatSelectionService));
		this.inputCache = instantiationService.createInstance(PiChatInputCacheService);
		this.copy = new PiChatMessageCopy(text => clipboardService.writeText(text));
		this.speakPlayback = this._register(new PiChatSpeakPlayback(this.commands, notifications));
		this._register(Event.any(this.selection.onDidSelectSession, this.selection.onDidUpdateSession)(session => {
			if (session && session.id === this.summary?.id) {
				if (session.sessionName !== this.summary.sessionName) { this.summary = { ...this.summary, sessionName: session.sessionName }; }
				if (!this.sending && !session.isDraft) { void this.show(session); }
			}
		}));
		void instantiationService.createInstance(PiChatModelService).loadModels().then(({ defaultModel, models }) => {
			if (this._store.isDisposed) { return; }
			this.defaultModel = defaultModel;
			this.models = models;
			this.renderFooter();
		});
		this.element = append(parent, $('.pi-chat-conversation'));
		const showFileDrop = (event: DragEvent) => {
			const acceptsFiles = !!this.summary && !isPiChatDragEvent(event) && containsDragType(event, DataTransfers.RESOURCES, DataTransfers.FILES, CodeDataTransfers.EDITORS, CodeDataTransfers.FILES);
			this.element.classList.toggle('pi-chat-file-drag-over', acceptsFiles);
			if (acceptsFiles) {
				event.preventDefault();
				event.stopPropagation();
				if (event.dataTransfer) { event.dataTransfer.dropEffect = 'copy'; }
			}
		};
		const clearFileDrop = () => this.element.classList.remove('pi-chat-file-drag-over');
		this._register(new DragAndDropObserver(this.element, {
			onDragEnter: showFileDrop,
			onDragOver: showFileDrop,
			onDragLeave: clearFileDrop,
			onDragEnd: clearFileDrop,
			onDrop: event => {
				clearFileDrop();
				const resources = extractEditorsDropData(event).flatMap(editor => editor.resource && [Schemas.file, Schemas.vscodeRemote].includes(editor.resource.scheme) ? [editor.resource] : []);
				if (this.summary && resources.length) {
					event.preventDefault();
					event.stopPropagation();
					const position = takeFolderMediaPositionDrag(getWindow(this.element), resources);
					this.footerControls.value?.insertFiles(resources, position);
				}
			},
		}));
		// A cancelled drag can end at its source, outside this conversation.
		this._register(addDisposableListener(getWindow(this.element).document, 'dragend', clearFileDrop, true));
		this.header = append(this.element, $('header.pi-chat-conversation-header'));
		this._register(openAILimits.onDidChange(() => this.renderHeader()));
		this.limitClock.cancelAndSet(() => {
			if (this.summary && this.showOpenAILimits) { this.renderHeader(); void openAILimits.load(); }
		}, 60_000);
		const bodyShell = append(this.element, $('.pi-chat-conversation-body-shell'));
		this.body = append(bodyShell, $('.pi-chat-conversation-body', { 'aria-live': 'polite' }));
		this.bodyScroll = this._register(new PiChatBodyScroll(bodyShell, this.body));
		this._register(addDisposableListener(getWindow(this.body).document, 'selectionchange', () => {
			if (this.renderPending && !this.hasSelectedText()) { this.renderPending = false; this.render(); }
		}));
		this.footer = append(this.element, $('footer.pi-chat-conversation-footer'));
		this._register(accounts.onDidChange(() => this.footerControls.value?.setAccounts(accounts.state)));
		this.renderFooter();
		this.render();
	}

	setSessionOpenOptions(options: PiChatSessionOpenOptions): void {
		this.sessionOpenOptions = options;
		if (this.emptyPicker.value) { this.emptyPicker.value.sessionOpenOptions = options; }
	}

	setVisible(visible: boolean): void {
		this.bodyScroll.setVisible(visible);
	}

	setShowOpenAILimits(show: boolean): void {
		if (show === this.showOpenAILimits) { return; }
		this.showOpenAILimits = show;
		this.renderHeader();
	}

	private renderHeader(): void {
		renderPiChatHeader(this.header, this.summary, this.history, this.openAILimits, this.showOpenAILimits);
	}

	insertFiles(resources: readonly URI[]): boolean {
		if (!this.summary) { return false; }
		this.footerControls.value?.insertFiles(resources);
		return true;
	}

	clearDraft(): void {
		if (!this.summary?.isDraft || this.sending) { return; }
		++this.requestId;
		this.reasoning.clear(this.summary.id);
		this.summary = undefined;
		this.history = undefined;
		this.queued = [];
		this.bodyScroll.reset();
		this.renderHeader();
		this.renderFooter();
		this.render();
	}

	async show(summary: PiChatSessionSummary): Promise<void> {
		if (summary.id === this.summary?.id && (this.sending || (summary === this.summary && this.history))) { return; }
		if (summary.id !== this.summary?.id) { this.sending = false; this.bodyScroll.reset(); }
		this.summary = summary;
		this.workingStatus.setState(this.sending, false);
		this.element.classList.remove('pi-chat-file-drag-over');
		void this.openAILimits.load();
		this.history = undefined;
		this.renderHeader();
		this.queued = [];
		this.messageCount = 120;
		const request = ++this.requestId;
		this.transcript.clear();
		this.playback.clear();
		this.body.textContent = summary.isDraft ? '' : localize('piChat.loadingConversation', "Loading conversation...");
		this.renderFooter();
		this.render();
		try {
			const history = await this.loader.loadSession(summary);
			if (request !== this.requestId || this._store.isDisposed) { return; }
			const previousModel = this.getModelName(summary);
			this.history = history;
			this.renderHeader();
			if (previousModel !== this.getModelName(summary)) { this.renderFooter(); }
			else if (!summary.isDraft) { this.refreshReasoning(summary); }
			void this.loadContextUsage(summary, request, history);
			const snapshot = await this.commands.executeCommand<PiChatRunSnapshot>('piChat.pollTurn', summary.id, 0);
			if (request !== this.requestId || this._store.isDisposed) { return; }
			this.queued = snapshot?.queued ?? [];
			if (!snapshot?.running) {
				const unsent = this.inputCache.getQueued(summary.id);
				if (unsent.length) {
					this.footerControls.value?.restore(unsent.map(item => item.text).join('\n\n'));
					this.inputCache.setQueued(summary.id, []);
				}
			} else {
				this.sending = true;
				this.liveStart = history.messages.length;
				this.turnState.fire('running');
				this.workingStatus.setState(true, snapshot.compacting);
				this.footerControls.value?.setBusy(true);
				void this.watchRun(summary, request);
			}
			this.render();
		} catch {
			if (request === this.requestId) { this.body.textContent = localize('piChat.openError', "Could not open this conversation. Try selecting it again."); }
		}
	}

	private async loadContextUsage(summary: PiChatSessionSummary, request: number, history: PiChatSessionHistory): Promise<void> {
		if (summary.isDraft) { return; }
		try {
			const usage = await this.commands.executeCommand<PiChatContextUsage | undefined>('piChat.contextUsage', summary.id, summary.sessionFile.fsPath, summary.repoPath);
			if (request === this.requestId && this.history === history && !this._store.isDisposed) {
				history.contextUsage = usage;
				this.renderHeader();
			}
		} catch { /* A missing or unreadable model leaves context unknown; conversation stays available. */ }
	}

	private getModelName(summary: PiChatSessionSummary | undefined): string | undefined {
		const savedModel = this.history?.modelName;
		return (summary && this.modelsForSession.get(summary.id)) || (savedModel && savedModel !== 'Unknown model' ? savedModel : this.defaultModel);
	}

	private refreshReasoning(summary: PiChatSessionSummary): void {
		const controls = this.footerControls.value;
		if (!controls) { return; }
		void this.reasoning.load(summary, this.getModelName(summary), reasoning => {
			if (this.footerControls.value === controls) { controls.setReasoning(reasoning); }
		});
	}

	private renderFooter(): void {
		const summary = this.summary;
		this.footerControls.value = renderPiChatFooter(this.footer, summary, this.getModelName(summary), this.models, this.inputCache, value => {
			if (summary) {
				this.modelsForSession.set(summary.id, value);
				this.reasoning.clear(summary.id);
				this.footerControls.value?.setReasoning(undefined);
				this.refreshReasoning(summary);
			} else { this.defaultModel = value; }
		}, level => { if (summary) { this.reasoning.select(summary.id, level); } }, text => this.send(text), async () => {
			if (!summary) { return; }
			this.logService.info('[Pi Chat] Stop turn command requested', { id: summary.id });
			try {
				const unsent = await this.commands.executeCommand<PiChatQueuedPrompt[]>('piChat.stopTurn', summary.id);
				this.logService.info('[Pi Chat] Stop turn command resolved', { id: summary.id, unsent: unsent?.length ?? 0 });
				if (unsent?.length && this.summary?.id === summary.id) {
					this.footerControls.value?.restore(unsent.map(item => item.text).join('\n\n'));
					this.queued = [];
					this.inputCache.setQueued(summary.id, []);
					this.render();
				}
			} catch (error) {
				this.logService.error('[Pi Chat] Stop turn command failed', error);
				throw error;
			}
		}, this.speech, this.configuration, this.logService, joinPath(this.paths.userHome({ preferLocal: true }), 'Documents', 'VSCode'), id => { void this.accounts.change(id); }, id => { void this.accounts.remove(id); }, this.contextViews);
		this.footerControls.value.setAccounts(this.accounts.state);
		this.footerControls.value.setBusy(this.sending);
		if (summary && (this.history || summary.isDraft)) { this.refreshReasoning(summary); }
	}

	private hasSelectedText(): boolean {
		const selection = getWindow(this.body).getSelection();
		return !!selection && !selection.isCollapsed && !!selection.anchorNode && this.body.contains(selection.anchorNode);
	}

	private render(scrollToLatest = true): void {
		// Don't modify a message while the reader is selecting text.
		if (this.hasSelectedText()) { this.renderPending = true; return; }
		this.renderPending = false;
		this.bodyScroll.setEnabled(!!this.summary && (!this.summary.isDraft || !!this.history?.messages.length));
		const follow = scrollToLatest && this.bodyScroll.shouldFollow;
		const previousTop = this.body.scrollTop;
		if (!this.history || (this.summary?.isDraft && !this.history.messages.length)) {
			this.bodyScroll.observeContent(undefined);
			this.transcript.clear();
			this.playback.clear();
		}
		this.renderedMessages.clear();
		if (this.summary) { this.emptyPicker.clear(); }
		if (!this.summary) {
			if (!this.emptyPicker.value) {
				clearNode(this.body);
				const empty = append(this.body, $('.pi-chat-empty'));
				append(empty, $('p', {}, localize('piChat.emptyChooseRepo', "Choose a repo.")));
				this.emptyPicker.value = this.instantiationService.createInstance(PiChatRepoPickerContainer, empty, undefined);
				this.emptyPicker.value.sessionOpenOptions = this.sessionOpenOptions;
			}
		} else if (this.summary.isDraft && !this.history?.messages.length) {
			this.renderedMessages.value = renderPiChatNewChat(this.body, this.summary, () => {
				if (this.sending) { return; }
				this.selection.clearSelection();
				this.clearDraft();
			});
		} else if (this.history) {
			if (!this.transcript.value) {
				const repoPath = this.summary.repoPath;
				this.transcript.value = new PiChatConversationBody(this.body, () => {
					const previousHeight = this.body.scrollHeight;
					const previousTop = this.body.scrollTop;
					this.messageCount += 120;
					this.render(false);
					this.body.scrollTop = previousTop + this.body.scrollHeight - previousHeight;
				}, (text, button, response) => {
					if (this.playback.value?.button === button) { this.playback.value.onClick(); }
					else { this.playback.value = new PiChatListenPlayback(button, response, this.commands, text); }
				}, this.markdown, this.copy, id => { void this.cancelQueued(id); }, id => { void this.sendQueuedNow(id); }, repoPath, (element, disposables) => {
					this.speakPlayback.connect(element, disposables);
					decoratePiChatPermissionLinks(element, text => this.footerControls.value?.restore(text), disposables);
					return decoratePiChatFileLinks(element, repoPath, this.fileLinks, this.hover, disposables);
				}, this.workingStatus.element, table => openPiChatTableEditor(this.webviews, table), media => { void this.commands.executeCommand(openCuratedMediaCommand, media, URI.file(repoPath)); });
				this.bodyScroll.observeContent(this.transcript.value.element);
			}
			this.transcript.value.update(this.history.messages, this.messageCount, this.queued);
		}
		this.bodyScroll.afterRender(follow, previousTop);
	}

	private async send(text: string): Promise<void> {
		const summary = this.summary;
		if (!summary) { return; }
		const request = this.requestId;
		this.logService.info('[Pi Chat] Send requested', { id: summary.id, request, sending: this.sending, textLength: text.length });
		if (this.sending) {
			const queued = await this.commands.executeCommand<PiChatQueuedPrompt[]>('piChat.queuePrompt', summary.id, generateUuid(), text);
			if (request === this.requestId && queued) { this.queued = queued; this.inputCache.setQueued(summary.id, queued); this.render(); }
			return;
		}
		this.sending = true;
		this.turnState.fire('running');
		this.workingStatus.setState(true, false);
		this.footerControls.value?.setBusy(true);
		try {
			if (!this.history) { this.history = await this.loader.loadSession(summary); }
			if (request !== this.requestId || this._store.isDisposed) { return; }
			const modelName = this.getModelName(summary);
			const reasoningLevel = this.reasoning.get(summary.id);
			this.logService.info('[Pi Chat] Start turn command requested', { id: summary.id, request, modelName });
			await this.commands.executeCommand('piChat.startTurn', summary.id, summary.sessionFile.fsPath, summary.repoPath, text, modelName, reasoningLevel);
			this.logService.info('[Pi Chat] Start turn command accepted', { id: summary.id, request });
			if (request !== this.requestId || this._store.isDisposed) { return; }
			this.liveStart = this.history?.messages.length ?? 0;
			this.history?.messages.push({ id: `live-user-${Date.now()}`, role: 'user', content: text });
			this.render();
			void this.watchRun(summary, request);
		} catch (error) {
			this.logService.error('[Pi Chat] Send failed', error);
			if (request === this.requestId && !this._store.isDisposed) {
				this.sending = false;
				this.turnState.fire('idle');
				this.workingStatus.setState(false, false);
				this.footerControls.value?.setBusy(false);
				this.showRunError(error);
			}
			throw error;
		}
	}

	private async watchRun(summary: PiChatSessionSummary, request: number): Promise<void> {
		let index = 0;
		try {
			while (request === this.requestId && !this._store.isDisposed) {
				const snapshot = await this.commands.executeCommand<PiChatRunSnapshot>('piChat.pollTurn', summary.id, index);
				if (request !== this.requestId || this._store.isDisposed) { return; }
				if (!snapshot) { throw new Error(localize('piChat.runtimeUnavailable', "Pi runtime is unavailable.")); }
				index = snapshot.nextIndex;
				this.workingStatus.setState(snapshot.running, snapshot.compacting);
				for (const event of snapshot.events) { this.applyEvent(this.history!.messages, event); }
				const changedQueue = this.queued.map(item => item.id).join(',') !== snapshot.queued.map(item => item.id).join(',');
				if (!snapshot.running && !snapshot.events.some(event => event.type === 'complete') && this.queued.length) {
					this.footerControls.value?.restore(this.queued.map(item => item.text).join('\n\n'));
				}
				this.queued = snapshot.queued;
				if (changedQueue) { this.inputCache.setQueued(summary.id, this.queued); }
				if (snapshot.events.length) { this.footerControls.value?.recordEvent(); }
				if (changedQueue || snapshot.events.some(event => event.type === 'delta' || event.type === 'tool' || event.type === 'queuedSent')) { this.render(); }
				const error = snapshot.events.find(event => event.type === 'error');
				if (error?.type === 'error') { throw new Error(error.message); }
				if (snapshot.events.some(event => event.type === 'complete')) {
					const updated: PiChatSessionSummary = { ...(this.summary?.id === summary.id ? this.summary : summary), sessionFile: URI.file(summary.sessionFile.fsPath), isDraft: false, lastMessageAt: new Date().toISOString() };
					const saved = await this.loader.loadSession(updated);
					if (request !== this.requestId || this._store.isDisposed) { return; }
					this.transcript.value?.adoptSavedMessages(this.history!.messages, saved.messages, this.liveStart);
					this.summary = updated;
					this.history = saved;
					this.renderHeader();
					void this.loadContextUsage(updated, request, this.history);
					this.inputCache.setQueued(summary.id, []);
					this.sending = false;
					this.reasoning.clear(summary.id);
					this.turnState.fire('completed');
					this.footerControls.value?.setBusy(false);
					this.refreshReasoning(updated);
					this.render();
					this.selection.updateSession(updated);
					void this.openAILimits.refresh();
					return;
				}
				if (!snapshot.running) { throw new Error(localize('piChat.turnInterrupted', "Pi turn ended without a response. Try again.")); }
				await new Promise<void>(resolve => getWindow(this.body).setTimeout(resolve, 120));
			}
		} catch (error) {
			if (request === this.requestId && !this._store.isDisposed) { this.showRunError(error); void this.openAILimits.refresh(); }
		} finally {
			if (request === this.requestId && !this._store.isDisposed) {
				if (this.sending) { this.turnState.fire('idle'); }
				this.sending = false;
				this.workingStatus.setState(false, false);
				this.footerControls.value?.setBusy(false);
			}
		}
	}

	private showRunError(error: unknown): void {
		this.history?.messages.push({ id: `live-error-${Date.now()}`, role: 'assistant', kind: 'notice', noticeType: 'warning', content: error instanceof Error ? error.message : localize('piChat.sendError', "Could not send this message.") });
		this.render();
	}

	private async cancelQueued(id: string): Promise<void> {
		if (!this.summary) { return; }
		try {
			const prompt = await this.commands.executeCommand<PiChatQueuedPrompt>('piChat.cancelPrompt', this.summary.id, id);
			if (prompt) { this.queued = this.queued.filter(item => item.id !== id); this.inputCache.setQueued(this.summary.id, this.queued); this.footerControls.value?.restore(prompt.text); this.render(); }
		} catch (error) { this.showRunError(error); }
	}

	private async sendQueuedNow(id: string): Promise<void> {
		if (!this.summary) { return; }
		try { await this.commands.executeCommand('piChat.sendPromptNow', this.summary.id, id); }
		catch (error) { this.showRunError(error); }
	}

	private applyEvent(messages: PiChatMessage[], event: PiChatRunEvent): void {
		if (event.type === 'delta') {
			const existing = messages.find(message => message.id === event.id);
			if (existing?.role === 'assistant' && (existing.kind === 'text' || existing.kind === 'thinking')) { messages[messages.indexOf(existing)] = { ...existing, content: existing.content + event.delta }; }
			else { messages.push({ id: event.id, role: 'assistant', kind: event.kind, content: event.delta }); }
		} else if (event.type === 'tool') {
			const index = messages.findIndex(message => message.id === event.message.id);
			if (index < 0) { messages.push(event.message); }
			else { messages[index] = event.message; }
		} else if (event.type === 'queuedSent' && !messages.some(message => message.id === event.prompt.id)) {
			messages.push({ id: event.prompt.id, role: 'user', content: event.prompt.text });
		}
	}
}
