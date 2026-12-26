/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '../../../../base/common/buffer.js';
import { getWindow } from '../../../../base/browser/dom.js';
import { CancellationTokenSource } from '../../../../base/common/cancellation.js';
import { MutableDisposable } from '../../../../base/common/lifecycle.js';
import { ResourceSet } from '../../../../base/common/map.js';
import { isNative } from '../../../../base/common/platform.js';
import { Schemas } from '../../../../base/common/network.js';
import { basename, dirname, isEqual, relativePath, resolvePath } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { localize } from '../../../../nls.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { FileType, IFileService } from '../../../../platform/files/common/files.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { IUntypedEditorInput } from '../../../common/editor.js';
import { EditorInput } from '../../../common/editor/editorInput.js';
import { IEditorResolverService } from '../../../services/editor/common/editorResolverService.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { IOverlayWebview, IWebviewService } from '../../webview/browser/webview.js';
import { asWebviewUri } from '../../webview/common/webview.js';
import { WebviewInput } from '../../webviewPanel/browser/webviewEditorInput.js';
import { CuratedMedia, curatedMediaFilePath, folderMediaLimit } from '../common/curatedMedia.js';
import { FolderMediaKind, FolderMediaListing, FolderMediaScan } from '../common/folderMediaScan.js';
import { AUDIO_PREVIEW_EDITOR_ID, FOLDER_MEDIA_AUDIO_TEMPO_COMMAND_ID, FOLDER_MEDIA_NATIVE_DRAG_COMMAND_ID, IMAGE_PREVIEW_EDITOR_ID } from '../common/mediaPreview.js';
import { FolderMediaDecisionsService } from './folderMediaDecisionsService.js';
import { setFolderMediaPositionDrag } from './folderMediaPositionDrag.js';
import { folderMediaHtml } from './folderMediaWebview.js';

export class FolderMediaEditorInput extends WebviewInput {
	static override readonly typeId = 'workbench.input.folderMedia';
	private readonly cancellation = this._register(new MutableDisposable<CancellationTokenSource>());
	private listing: FolderMediaListing | undefined;
	private loading = false;
	private failed = false;
	private changingFolder = false;

	get folder(): URI { return this.currentFolder; }

	constructor(
		private currentFolder: URI,
		readonly kind: FolderMediaKind,
		readonly curated: CuratedMedia | undefined,
		readonly reviewRepo: URI | undefined,
		@IWebviewService webviews: IWebviewService,
		@IThemeService themes: IThemeService,
		@IFileService private readonly fileService: IFileService,
		@IEditorService private readonly editors: IEditorService,
		@ICommandService private readonly commands: ICommandService,
		@IEditorResolverService editorResolver: IEditorResolverService,
		@ILogService logService: ILogService,
	) {
		const name = kind === 'image' ? localize('folderMedia.imageTabName', "Images") : localize('folderMedia.audioTabName', "Audio");
		const curatedFiles = curated ? [...(curated.background ?? []), ...curated.files].map(file => URI.file(curatedMediaFilePath(file))) : undefined;
		const viewType = `${FolderMediaEditorInput.typeId}.${kind}`;
		const webview: IOverlayWebview = webviews.createWebviewOverlay({
			providedViewType: viewType,
			title: name,
			options: {},
			contentOptions: { allowScripts: true, localResourceRoots: curatedFiles ? [...new ResourceSet(curatedFiles.map(dirname))] : [currentFolder] },
			extension: undefined,
		});
		super({ viewType, name, providedId: undefined, iconPath: undefined }, webview, themes);
		const decisions = reviewRepo && (curated?.actions?.length || curated?.selection) ? new FolderMediaDecisionsService(fileService, reviewRepo, curated) : undefined;
		let hasSavedDecisions = false;
		const postDecisions = async (operation: ReturnType<FolderMediaDecisionsService['load']>, saving: boolean) => {
			try {
				const entries = await operation;
				hasSavedDecisions = entries !== undefined;
				if (!this.isDisposed()) {
					void webview.postMessage({ type: 'decisions', entries: entries ?? [], path: entries ? decisions?.resource.fsPath : undefined });
				}
			} catch {
				if (!this.isDisposed()) {
					void webview.postMessage({ type: 'decisions-error', message: saving ? localize('folderMedia.saveDecisionError', "Could not save the media decision.") : localize('folderMedia.loadDecisionsError', "Could not read the media decisions.") });
				}
			}
		};
		this._register(webview.onMessage(({ message }) => {
			if (message?.type === 'playback-diagnostic' && kind === 'audio') {
				const file = this.getDisplayedFile(message.index);
				if (file && typeof message.event === 'string') {
					logService.info('[Audio Gallery] ' + message.event, { gallery: curated?.title, index: message.index, file: basename(file), state: message.state });
				}
			} else if (message?.type === 'ready') {
				if (!this.cancellation.value) { void this.reset(curatedFiles); }
				else { this.postPage(0, true); }
				if (decisions) { void postDecisions(decisions.load(), false); }
			} else if (message?.type === 'decision' && decisions && this.getDisplayedFile(message.index)) {
				void postDecisions(decisions.save(message.index, message), true);
			} else if (message?.type === 'open-decisions' && decisions && hasSavedDecisions) {
				void this.editors.openEditor({ resource: decisions.resource, options: { pinned: true } });
			} else if (message?.type === 'attach-decisions' && decisions && hasSavedDecisions) {
				void this.commands.executeCommand('piChat.attachFiles', [decisions.resource]);
			} else if (message?.type === 'more') {
				void this.loadPage();
			} else if (message?.type === 'folder' && !curated && typeof message.path === 'string') {
				void this.changeFolder(message.path);
			} else if (message?.type === 'preview-tempo' && isNative && kind === 'audio') {
				const file = this.getDisplayedFile(message.index);
				if (file?.scheme === Schemas.file && typeof message.speed === 'number' && Number.isInteger(message.request)) {
					void this.previewTempo(file, message.index, message.request, message.speed);
				}
			} else if (message?.type === 'drag') {
				const file = this.getDisplayedFile(message.index);
				if (file) {
					const window = getWindow(webview.container);
					setFolderMediaPositionDrag(window, file, this.kind === 'audio' ? message.position : undefined);
					if (isNative && file.scheme === Schemas.file) {
						void this.commands.executeCommand(FOLDER_MEDIA_NATIVE_DRAG_COMMAND_ID, file);
					}
				}
			} else if (message?.type === 'open') {
				const file = this.getDisplayedFile(message.index);
				if (file) {
					const override = this.kind === 'image' ? IMAGE_PREVIEW_EDITOR_ID
						: editorResolver.getEditors(file).find(editor => editor.id === 'audiolens.audioPreview')?.id ?? AUDIO_PREVIEW_EDITOR_ID;
					void this.editors.openEditor({ resource: file, options: { override, pinned: true } });
				}
			}
		}));
		webview.setHtml(folderMediaHtml(kind, name, curated, !!decisions));
	}

	override get typeId(): string { return FolderMediaEditorInput.typeId; }

	isFor(folder: URI, kind: FolderMediaKind): boolean {
		return !this.curated && this.kind === kind && isEqual(this.folder, folder);
	}

	override matches(other: EditorInput | IUntypedEditorInput): boolean {
		return super.matches(other) || (other instanceof FolderMediaEditorInput && !other.curated && this.isFor(other.folder, other.kind));
	}

	getDisplayedFile(index: unknown): URI | undefined {
		return typeof index === 'number' && Number.isInteger(index) ? this.listing?.files[index] : undefined;
	}

	private async previewTempo(file: URI, index: number, request: number, speed: number): Promise<void> {
		try {
			const result = await this.commands.executeCommand<VSBuffer | undefined>(FOLDER_MEDIA_AUDIO_TEMPO_COMMAND_ID, file, speed);
			if (this.isDisposed() || !isEqual(this.getDisplayedFile(index), file)) { return; }
			if (!result) { throw new Error('No audio preview data'); }
			const bytes = Uint8Array.from(result.buffer).buffer;
			void this.webview.postMessage({ type: 'tempo-result', index, request, bytes }, [bytes]);
		} catch {
			if (!this.isDisposed() && isEqual(this.getDisplayedFile(index), file)) {
				void this.webview.postMessage({ type: 'tempo-result', index, request });
			}
		}
	}

	private async changeFolder(path: string): Promise<void> {
		if (this.changingFolder || this.isDisposed()) { return; }
		this.changingFolder = true;
		try {
			if (!path.trim()) { throw new Error('Empty folder path'); }
			const target = resolvePath(this.folder, path.trim());
			const stat = await this.fileService.stat(target);
			if (!stat.isDirectory || stat.isSymbolicLink) { throw new Error('Not a regular directory'); }
			if (this.isDisposed()) { return; }
			this.currentFolder = target;
			this.webview.localResourcesRoot = [target];
			await this.reset();
		} catch {
			if (!this.isDisposed()) {
				void this.webview.postMessage({ type: 'folder-error', message: localize('folderMedia.invalidFolder', "Enter a readable folder path.") });
			}
		} finally {
			this.changingFolder = false;
		}
	}

	private async reset(curatedFiles?: URI[]): Promise<void> {
		this.cancellation.value?.cancel();
		const source = new CancellationTokenSource();
		this.cancellation.value = source;
		this.listing = curatedFiles ? new FolderMediaListing({ nextPage: async () => ({ files: curatedFiles, done: true, skipped: 0 }) }, this.kind) : undefined;
		this.failed = false;
		this.loading = false;
		await this.loadPage(true);
	}

	private async loadPage(reset = false): Promise<void> {
		const token = this.cancellation.value?.token;
		if (!token || this.loading || this.failed || this.listing?.done || this.isDisposed()) { return; }
		this.loading = true;
		const start = this.listing?.shown ?? 0;
		const folder = this.folder;
		this.postPage(start, reset);
		try {
			if (!this.listing) {
				await this.fileService.activateProvider(folder.scheme);
				const provider = this.fileService.getProvider(folder.scheme);
				if (!provider) { throw new Error('File system unavailable'); }
				const { type } = await provider.stat(folder);
				if (!(type & FileType.Directory) || (type & FileType.SymbolicLink)) { throw new Error('Not a regular directory'); }
				if (token.isCancellationRequested) { return; }
				this.listing = new FolderMediaListing(new FolderMediaScan(folder, this.kind, provider, token), this.kind);
			}
			await this.listing.loadMore();
		} catch {
			if (!token.isCancellationRequested) { this.failed = true; }
		} finally {
			if (!token.isCancellationRequested) {
				this.loading = false;
				this.postPage(start);
				const listing = this.listing;
				if (reset && listing && !this.failed) {
					void listing.countRemaining(token, () => {
						if (!this.loading) {
							const offset = listing.shown;
							listing.revealInitialPage();
							this.postPage(offset);
						}
					});
				}
			}
		}
	}

	private postPage(start: number, reset = false): void {
		if (this.isDisposed()) { return; }
		const listing = this.listing;
		const shown = listing?.shown ?? 0;
		const total = listing?.total;
		let status: string;
		if (this.failed) { status = localize('folderMedia.failed', "Could not read this folder."); }
		else if (!shown && this.loading) { status = localize('folderMedia.scanning', "Scanning folders…"); }
		else if (!shown && !total && listing?.done && !listing.skipped) { status = localize('folderMedia.empty', "No matching media files found."); }
		else if (listing?.skipped || total === undefined) { status = localize('folderMedia.countFound', "{0} shown / {1} found so far", shown, listing?.found ?? 0); }
		else { status = localize('folderMedia.countTotalSlash', "{0} shown / {1} total", shown, total); }
		if (listing?.limited) { status = localize('folderMedia.limitStatus', "{0}. Preview limited to {1} files.", status, folderMediaLimit); }
		if (listing?.skipped) { status = localize('folderMedia.skippedStatus', "{0}. Some subfolders could not be read.", status); }
		const nextCount = listing?.nextCount;
		const loadLabel = nextCount ? localize('folderMedia.loadMoreCount', "Load {0} More", nextCount) : localize('folderMedia.loadMoreGeneric', "Load More");
		void this.webview.postMessage({
			type: 'page', reset, status, loadLabel, loading: this.loading, done: this.failed || listing?.done === true,
			folder: reset ? (this.folder.scheme === Schemas.file ? this.folder.fsPath : this.folder.path) : undefined,
			files: listing?.files.slice(start).map((file, offset) => {
				const index = start + offset;
				const backgroundCount = this.curated?.background?.length ?? 0;
				const background = index < backgroundCount;
				const entry = background ? this.curated?.background?.[index] : this.curated?.files[index - backgroundCount];
				return { index, background, name: basename(file), text: typeof entry === 'object' ? entry.text : undefined, startAt: typeof entry === 'object' ? entry.startAt : undefined, path: relativePath(this.folder, file) ?? basename(file), url: asWebviewUri(file).toString(), resource: file.toString(), resourcePath: file.scheme === Schemas.file ? file.fsPath : file.path, local: file.scheme === Schemas.file, nativeDrag: isNative && file.scheme === Schemas.file };
			}) ?? [],
		});
	}

	override dispose(): void {
		this.cancellation.value?.cancel();
		super.dispose();
	}
}
