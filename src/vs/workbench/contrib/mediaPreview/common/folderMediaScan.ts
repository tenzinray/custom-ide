/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../../base/common/cancellation.js';
import { parse } from '../../../../base/common/glob.js';
import { joinPath } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { FileType, IFileSystemProvider } from '../../../../platform/files/common/files.js';
import { AUDIO_PREVIEW_FILE_PATTERN, IMAGE_PREVIEW_FILE_PATTERN } from './mediaPreview.js';

export type FolderMediaKind = 'image' | 'audio';

export const folderMediaPageSize: Readonly<Record<FolderMediaKind, number>> = { image: 60, audio: 25 };
export const folderMediaLimit = 500;

const matchesMedia = { image: parse(IMAGE_PREVIEW_FILE_PATTERN), audio: parse(AUDIO_PREVIEW_FILE_PATTERN) };
const excludedFolders = new Set(['.git', 'node_modules']);
const maxEntriesPerPage = 4096;
const maxDirectoriesPerPage = 64;

export interface FolderMediaPage {
	readonly files: URI[];
	readonly done: boolean;
	readonly skipped: number;
}

/** Walks the selected provider directly so Explorer/search ignore settings do not hide media. */
export class FolderMediaScan {
	private readonly frames: { folder: URI; entries: Iterator<[string, FileType]> }[] = [];
	private nextFolder: URI | undefined;
	private skipped = 0;

	constructor(root: URI, private readonly kind: FolderMediaKind, private readonly provider: Pick<IFileSystemProvider, 'readdir'>, private readonly token: CancellationToken) {
		if (!root.path.split('/').some(part => excludedFolders.has(part))) {
			this.nextFolder = root;
		}
	}

	async nextPage(pageSize = folderMediaPageSize[this.kind]): Promise<FolderMediaPage> {
		const files: URI[] = [];
		let entries = 0;
		let directories = 0;
		while (!this.token.isCancellationRequested && files.length < pageSize && entries < maxEntriesPerPage) {
			if (this.nextFolder) {
				if (directories >= maxDirectoriesPerPage) { break; }
				const folder = this.nextFolder;
				this.nextFolder = undefined;
				directories++;
				try {
					const children = await this.provider.readdir(folder);
					if (this.token.isCancellationRequested) { break; }
					children.sort(([a], [b]) => a.localeCompare(b));
					this.frames.push({ folder, entries: children[Symbol.iterator]() });
				} catch (error) {
					if (directories === 1 && !this.frames.length) { throw error; }
					this.skipped++;
				}
				continue;
			}
			const frame = this.frames.at(-1);
			if (!frame) { break; }
			const entry = frame.entries.next();
			if (entry.done) { this.frames.pop(); continue; }
			entries++;
			const [name, type] = entry.value;
			if (type & FileType.SymbolicLink) { continue; }
			if (type & FileType.Directory) {
				if (!excludedFolders.has(name)) { this.nextFolder = joinPath(frame.folder, name); }
			} else if ((type & FileType.File) && matchesMedia[this.kind](name.toLowerCase())) {
				files.push(joinPath(frame.folder, name));
			}
		}
		return { files, done: this.token.isCancellationRequested || (!this.nextFolder && !this.frames.length), skipped: this.skipped };
	}
}
