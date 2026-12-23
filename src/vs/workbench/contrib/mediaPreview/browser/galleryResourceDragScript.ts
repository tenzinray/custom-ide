/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DataTransfers } from '../../../../base/browser/dnd.js';

/** Drag from a gallery webview using native files on desktop and workbench resources otherwise. */
export const galleryResourceDragScript = `
	const dragGalleryResource = (event, item, position) => {
		vscode.postMessage({ type: 'drag', index: item.index, position });
		if (item.nativeDrag) {
			event.preventDefault();
			return;
		}
		event.dataTransfer.clearData();
		event.dataTransfer.effectAllowed = 'copy';
		event.dataTransfer.setData(${JSON.stringify(DataTransfers.RESOURCES)}, JSON.stringify([item.resource]));
	};
`;
