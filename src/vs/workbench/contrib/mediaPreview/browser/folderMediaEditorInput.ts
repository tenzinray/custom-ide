/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationTokenSource } from '../../../../base/common/cancellation.js';
import { basename, isEqual, relativePath } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { localize } from '../../../../nls.js';
import { FileType, IFileService } from '../../../../platform/files/common/files.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { IUntypedEditorInput } from '../../../common/editor.js';
import { EditorInput } from '../../../common/editor/editorInput.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { IOverlayWebview, IWebviewService } from '../../webview/browser/webview.js';
import { asWebviewUri } from '../../webview/common/webview.js';
import { WebviewInput } from '../../webviewPanel/browser/webviewEditorInput.js';
import { FolderMediaKind, folderMediaLimit, folderMediaPageSize, FolderMediaScan } from '../common/folderMediaScan.js';
import { AUDIO_PREVIEW_EDITOR_ID, IMAGE_PREVIEW_EDITOR_ID } from '../common/mediaPreview.js';
import { folderMediaHtml } from './folderMediaWebview.js';

export class FolderMediaEditorInput extends WebviewInput {
	static override readonly typeId = 'workbench.input.folderMedia';
	private readonly cancellation = this._register(new CancellationTokenSource());
	private readonly files: URI[] = [];
	private scan: FolderMediaScan | undefined;
	private loading = false;
	private done = false;
	private skipped = 0;
	private failed = false;
	private ready = false;

	constructor(
		readonly folder: URI,
		readonly kind: FolderMediaKind,
		@IWebviewService webviews: IWebviewService,
		@IThemeService themes: IThemeService,
		@IFileService private readonly fileService: IFileService,
		@IEditorService private readonly editors: IEditorService,
	) {
		const name = kind === 'image'
			? localize('folderMedia.imageTab', "Images: {0}", basename(folder) || folder.path)
			: localize('folderMedia.audioTab', "Audio: {0}", basename(folder) || folder.path);
		const viewType = `${FolderMediaEditorInput.typeId}.${kind}`;
		const webview: IOverlayWebview = webviews.createWebviewOverlay({
			providedViewType: viewType,
			title: name,
			options: {},
			contentOptions: { allowScripts: true, localResourceRoots: [folder] },
			extension: undefined,
		});
		super({ viewType, name, providedId: undefined, iconPath: undefined }, webview, themes);
		this._register(webview.onMessage(({ message }) => {
			if (message?.type === 'ready') {
				this.ready = true;
				if (!this.scan && !this.loading && !this.done) { void this.loadPage(); }
				else { this.postPage(0, true); }
			} else if (message?.type === 'more' && this.ready) {
				void this.loadPage();
			} else if (message?.type === 'open' && Number.isInteger(message.index) && this.files[message.index]) {
				const override = this.kind === 'image' ? IMAGE_PREVIEW_EDITOR_ID : AUDIO_PREVIEW_EDITOR_ID;
				void this.editors.openEditor({ resource: this.files[message.index], options: { override, pinned: true } });
			}
		}));
		webview.setHtml(folderMediaHtml(kind, name, folderMediaPageSize[kind]));
	}

	override get typeId(): string { return FolderMediaEditorInput.typeId; }

	isFor(folder: URI, kind: FolderMediaKind): boolean {
		return this.kind === kind && isEqual(this.folder, folder);
	}

	override matches(other: EditorInput | IUntypedEditorInput): boolean {
		return super.matches(other) || (other instanceof FolderMediaEditorInput && this.isFor(other.folder, other.kind));
	}

	private async loadPage(): Promise<void> {
		if (this.loading || this.done || this.isDisposed()) { return; }
		this.loading = true;
		const start = this.files.length;
		this.postPage(start);
		try {
			if (!this.scan) {
				await this.fileService.activateProvider(this.folder.scheme);
				const provider = this.fileService.getProvider(this.folder.scheme);
				if (!provider) { throw new Error('File system unavailable'); }
				const { type } = await provider.stat(this.folder);
				if (!(type & FileType.Directory) || (type & FileType.SymbolicLink)) { throw new Error('Not a regular directory'); }
				this.scan = new FolderMediaScan(this.folder, this.kind, provider, this.cancellation.token);
			}
			const page = await this.scan.nextPage(Math.min(folderMediaPageSize[this.kind], folderMediaLimit - start));
			this.files.push(...page.files);
			this.skipped = page.skipped;
			this.done = page.done || this.files.length >= folderMediaLimit;
		} catch {
			this.failed = true;
			this.done = true;
		} finally {
			this.loading = false;
			this.postPage(start);
		}
	}

	private postPage(start: number, reset = false): void {
		if (this.isDisposed()) { return; }
		let status = '';
		if (this.loading) { status = localize('folderMedia.scanning', "Scanning folders…"); }
		else if (this.failed) { status = localize('folderMedia.failed', "Could not read this folder."); }
		else if (this.files.length >= folderMediaLimit) { status = localize('folderMedia.limit', "Showing the first {0} files. Open a subfolder to see more.", folderMediaLimit); }
		else if (this.skipped) { status = localize('folderMedia.skipped', "{0} files shown. Some subfolders could not be read.", this.files.length); }
		else if (this.done && !this.files.length) { status = localize('folderMedia.empty', "No matching media files found."); }
		else if (this.files.length === 1) { status = localize('folderMedia.oneFile', "1 file shown"); }
		else { status = localize('folderMedia.count', "{0} files shown", this.files.length); }
		void this.webview.postMessage({
			type: 'page', reset, status, loading: this.loading, done: this.done,
			files: this.files.slice(start).map((file, offset) => ({ index: start + offset, name: basename(file), path: relativePath(this.folder, file) ?? basename(file), url: asWebviewUri(file).toString() })),
		});
	}

	override dispose(): void {
		this.cancellation.cancel();
		super.dispose();
	}
}
