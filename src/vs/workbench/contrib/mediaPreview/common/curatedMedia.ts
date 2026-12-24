/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { parse } from '../../../../base/common/glob.js';
import { basename, isAbsolute } from '../../../../base/common/path.js';
import { AUDIO_PREVIEW_FILE_PATTERN, IMAGE_PREVIEW_FILE_PATTERN } from './mediaPreview.js';

export const curatedMediaFence = 'pide-media';
export const openCuratedMediaCommand = '_workbench.folderMedia.openCurated';
export const folderMediaLimit = 500;

export interface CuratedMediaAction {
	readonly label: string;
	readonly value: string;
	/** Hex background color, e.g. `#317b50`. */
	readonly color: string;
}

/** JSON inside a `pide-media` fence. One media kind per view; files are absolute local paths in display order. */
export interface CuratedMedia {
	readonly kind: 'image' | 'audio';
	/** Each entry is a path or an annotated file. */
	readonly files: readonly (string | {
		readonly path: string;
		readonly text?: string;
		/** Audio only: optional starting position in seconds, including fractional seconds. */
		readonly startAt?: number;
	})[];
	/** Audio only. Presence enables simultaneous playback and per-track gain. Use [] for a cues-only mix. */
	readonly background?: CuratedMedia['files'];
	/** Optional heading, at most 160 characters. */
	readonly title?: string;
	/** Optional plain-text notes, including line breaks, at most 8,000 characters. */
	readonly text?: string;
	/** Optional choices repeated on each item. The last choice for an item is saved. */
	readonly actions?: readonly CuratedMediaAction[];
	/** Audio only. Record a position or range in a review, or a per-track gain percentage in a mix. */
	readonly selection?: 'position' | 'range' | 'gain';
}

const matchesMedia = { image: parse(IMAGE_PREVIEW_FILE_PATTERN), audio: parse(AUDIO_PREVIEW_FILE_PATTERN) };

export function matchesFolderMedia(kind: CuratedMedia['kind'], name: string): boolean {
	return matchesMedia[kind](name.toLowerCase());
}

export function curatedMediaFilePath(file: CuratedMedia['files'][number]): string {
	return typeof file === 'string' ? file : file.path;
}

function isCuratedMediaAction(value: unknown): value is CuratedMediaAction {
	if (!value || typeof value !== 'object' || Array.isArray(value)) { return false; }
	const { label, value: response, color } = value as Record<string, unknown>;
	return typeof label === 'string' && !!label.trim() && label.length <= 80
		&& typeof response === 'string' && !!response.trim() && response.length <= 240
		&& typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color);
}

export function validateCuratedMedia(value: unknown): CuratedMedia | undefined {
	if (!value || typeof value !== 'object' || Array.isArray(value)) { return undefined; }
	const { kind, files, title, text, actions, selection, background } = value as Record<string, unknown>;
	if (Object.keys(value).some(key => !['kind', 'files', 'title', 'text', 'actions', 'selection', 'background'].includes(key)) || (kind !== 'image' && kind !== 'audio') || !Array.isArray(files) || !files.length || files.length > folderMediaLimit) { return undefined; }
	if (background !== undefined && (kind !== 'audio' || !Array.isArray(background) || files.length + background.length > folderMediaLimit || (selection !== undefined && selection !== 'gain') || (Array.isArray(actions) && actions.length))) { return undefined; }
	for (const file of [...files, ...(Array.isArray(background) ? background : [])] as unknown[]) {
		let path: unknown = file;
		if (file && typeof file === 'object' && !Array.isArray(file)) {
			const item = file as Record<string, unknown>;
			if (Object.keys(item).some(key => key !== 'path' && key !== 'text' && key !== 'startAt') || (item.text !== undefined && (typeof item.text !== 'string' || item.text.length > 240))) { return undefined; }
			if (item.startAt !== undefined && (kind !== 'audio' || typeof item.startAt !== 'number' || !Number.isFinite(item.startAt) || item.startAt < 0)) { return undefined; }
			path = item.path;
		}
		if (typeof path !== 'string' || path.length > 4096 || /[\0\r\n]/.test(path) || !isAbsolute(path) || path.startsWith('//') || path.startsWith('\\\\') || !matchesFolderMedia(kind, basename(path))) { return undefined; }
	}
	if ((title !== undefined && (typeof title !== 'string' || title.length > 160)) || (text !== undefined && (typeof text !== 'string' || text.length > 8000))) { return undefined; }
	if (actions !== undefined && (!Array.isArray(actions) || actions.length > 12 || !actions.every(isCuratedMediaAction) || new Set(actions.map(action => action.value)).size !== actions.length)) { return undefined; }
	if (Array.isArray(background)) {
		return selection === 'gain' ? { kind, files, title, text, background, selection } : { kind, files, title, text, background };
	}
	if (selection !== undefined) {
		if (kind !== 'audio' || (selection !== 'position' && selection !== 'range') || actions?.length) { return undefined; }
		return { kind, files, title, text, selection };
	}
	return actions?.length ? { kind, files, title, text, actions } : { kind, files, title, text };
}
