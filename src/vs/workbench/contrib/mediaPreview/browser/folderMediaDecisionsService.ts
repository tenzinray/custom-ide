/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { SequencerByKey } from '../../../../base/common/async.js';
import { VSBuffer } from '../../../../base/common/buffer.js';
import { StringSHA1 } from '../../../../base/common/hash.js';
import { dirname, joinPath } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { FileOperationError, FileOperationResult, FileSystemProviderErrorCode, IFileService, toFileSystemProviderErrorCode } from '../../../../platform/files/common/files.js';
import { audioMixGainDb, maxAudioMixGain } from '../common/audioMixGain.js';
import { CuratedMedia, curatedMediaFilePath } from '../common/curatedMedia.js';

const writes = new SequencerByKey<string>();

type MediaDecision = { readonly index: number; readonly path: string } & ({ readonly response: string } | { readonly position: number } | { readonly start: number; readonly end: number } | { readonly gainMultiplier: number; readonly gainDb: number | null; readonly role: 'background' | 'cue' });

function isTimestamp(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/** Saves review choices only. Identical curated payloads in the same repo reopen the same review. */
export class FolderMediaDecisionsService {
	readonly resource: URI;
	private readonly paths: readonly string[];
	private readonly responses: ReadonlySet<string>;

	constructor(private readonly files: IFileService, repo: URI, private readonly media: CuratedMedia) {
		this.paths = [...(media.background ?? []), ...media.files].map(curatedMediaFilePath);
		this.responses = new Set(media.actions?.map(action => action.value));
		const hash = new StringSHA1();
		hash.update(JSON.stringify(media));
		this.resource = joinPath(repo, 'media-decisions', `${media.kind}-${hash.digest()}.json`);
	}

	async load(): Promise<readonly MediaDecision[] | undefined> {
		return (await this.read())?.decisions;
	}

	async save(index: number, value: unknown): Promise<readonly MediaDecision[]> {
		const decision = this.parseDecision(index, value);
		if (!decision) { throw new Error('Invalid media decision'); }
		return writes.queue(this.resource.toString(), async () => {
			const existing = await this.read();
			const decisions = new Map(existing?.decisions.map(decision => [decision.index, decision]));
			decisions.set(index, decision);
			const entries = [...decisions.values()].sort((a, b) => a.index - b.index);
			const content = VSBuffer.fromString(JSON.stringify({ title: this.media.title, decisions: entries }, undefined, '\t') + '\n');
			if (existing) {
				await this.files.writeFile(this.resource, content, { etag: existing.etag, mtime: existing.mtime });
			} else {
				await this.files.createFolder(dirname(this.resource));
				await this.files.createFile(this.resource, content);
			}
			return entries;
		});
	}

	private parseDecision(index: number, value: unknown, allowLegacy = false): MediaDecision | undefined {
		const path = this.paths[index];
		if (!Number.isInteger(index) || !path || !value || typeof value !== 'object') { return undefined; }
		const { response, position, start, end, gain, gainMultiplier } = value as Record<string, unknown>;
		if (this.media.selection === 'gain') {
			const multiplier = gainMultiplier ?? (allowLegacy && typeof gain === 'number' && Number.isInteger(gain) && gain >= 0 && gain <= 100 ? gain / 100 : undefined);
			if (typeof multiplier !== 'number' || !Number.isFinite(multiplier) || multiplier < 0 || multiplier > maxAudioMixGain / 100) { return undefined; }
			return { index, path, gainMultiplier: multiplier, gainDb: audioMixGainDb(multiplier), role: index < (this.media.background?.length ?? 0) ? 'background' : 'cue' };
		}
		if (this.media.selection === 'position' && isTimestamp(position)) { return { index, path, position }; }
		if (this.media.selection === 'range' && isTimestamp(start) && isTimestamp(end) && end > start) { return { index, path, start, end }; }
		if (!this.media.selection && typeof response === 'string' && this.responses.has(response)) { return { index, path, response }; }
		return undefined;
	}

	private async read() {
		try {
			const folder = await this.files.stat(dirname(this.resource));
			if (!folder.isDirectory || folder.isSymbolicLink) { throw new Error('Invalid media decisions folder'); }
			const stat = await this.files.stat(this.resource);
			if (!stat.isFile || stat.isSymbolicLink || stat.size > 4 * 1024 * 1024) { throw new Error('Invalid media decisions file'); }
			const file = await this.files.readFile(this.resource);
			const data = JSON.parse(file.value.toString()) as { decisions?: MediaDecision[] };
			if (!Array.isArray(data?.decisions)) { throw new Error('Invalid media decisions'); }
			const decisions = data.decisions.map(item => item && this.paths[item.index] === item.path ? this.parseDecision(item.index, item, true) : undefined);
			if (!decisions.every(item => item !== undefined)) { throw new Error('Invalid media decisions'); }
			return { decisions, etag: file.etag, mtime: file.mtime };
		} catch (error) {
			if ((error instanceof FileOperationError && error.fileOperationResult === FileOperationResult.FILE_NOT_FOUND) || toFileSystemProviderErrorCode(error) === FileSystemProviderErrorCode.FileNotFound) { return undefined; }
			throw error;
		}
	}
}
