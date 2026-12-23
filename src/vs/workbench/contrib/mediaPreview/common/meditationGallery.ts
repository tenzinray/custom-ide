/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Schemas } from '../../../../base/common/network.js';
import { isEqual, joinPath } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { FileType, IFileSystemProvider } from '../../../../platform/files/common/files.js';
import { matchesFolderMedia } from './curatedMedia.js';

export const openMeditationGalleryCommand = 'workbench.files.action.openMeditationGallery';
export const meditationGalleryContext = 'meditationGalleryRepo';
export const meditationCategories = ['fulls', 'fulls-writting', 'fulls-breathwork'] as const;

export function isMeditationGalleryRepo(resource: URI | undefined, home: URI): resource is URI {
	return !!resource && resource.scheme === Schemas.file && isEqual(resource, joinPath(home, 'Documents', 'VSCode', 'ai-gen-med-songs'));
}

export async function readMeditationGallery(repo: URI, files: Pick<IFileSystemProvider, 'readdir'>) {
	const read = async (folder: URI) => {
		try { return await files.readdir(folder); } catch { return []; }
	};
	const isType = (type: FileType, expected: FileType) => type === expected;
	return (await Promise.all(meditationCategories.map(async category => {
		const root = joinPath(repo, category);
		const folders = await read(root);
		return Promise.all(folders.filter(([name, type]) => isType(type, FileType.Directory) && !name.startsWith('.')).sort(([a], [b]) => a.localeCompare(b)).map(async ([name]) => {
			const folder = joinPath(root, name);
			const entries = await read(folder);
			const images = joinPath(folder, 'images');
			const covers = entries.some(([name, type]) => name === 'images' && isType(type, FileType.Directory)) ? (await read(images)).filter(([name, type]) => isType(type, FileType.File) && matchesFolderMedia('image', name)).map(([name]) => name).sort((a, b) => a.localeCompare(b)) : [];
			const cover = covers.includes('image.png') ? 'image.png' : covers[0];
			return { category, name, folder, script: entries.some(([name, type]) => name === 'script.md' && isType(type, FileType.File)) ? joinPath(folder, 'script.md') : undefined, cover: cover ? joinPath(images, cover) : undefined };
		}));
	}))).flat();
}
