/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from 'child_process';
import { stat } from 'fs/promises';
import { promisify } from 'util';
import { VSBuffer } from '../../../base/common/buffer.js';
import { isAbsolute } from '../../../base/common/path.js';
import { findExecutable } from '../../../base/node/processes.js';

const run = promisify(execFile);

/** Apply the same atempo filter used by the mixes, with a bounded in-memory output. */
export async function previewAudioTempo(path: string, speed: number): Promise<VSBuffer> {
	if (!isAbsolute(path) || !Number.isFinite(speed) || speed < 0.5 || speed > 2 || !(await stat(path)).isFile()) {
		throw new Error('Invalid audio preview request');
	}
	const ffmpeg = await findExecutable('ffmpeg') ?? await findExecutable('/opt/homebrew/bin/ffmpeg') ?? await findExecutable('/usr/local/bin/ffmpeg');
	if (!ffmpeg) { throw new Error('FFmpeg is not installed'); }
	const { stdout } = await run(ffmpeg, ['-nostdin', '-v', 'error', '-protocol_whitelist', 'file,pipe', '-format_whitelist', 'wav,mp3,flac,mov,aac,ogg', '-i', path, '-map', '0:a:0', '-af', `atempo=${speed}`, '-c:a', 'pcm_f32le', '-f', 'wav', 'pipe:1'], { encoding: 'buffer', maxBuffer: 96 * 1024 * 1024, timeout: 45_000, windowsHide: true });
	if (stdout.length >= 12 && stdout.toString('ascii', 0, 4) === 'RIFF') {
		// FFmpeg can't finalize RIFF sizes on a pipe. Make the buffered result seekable.
		for (let offset = 12; offset + 8 <= stdout.length;) {
			if (stdout.toString('ascii', offset, offset + 4) === 'data') {
				stdout.writeUInt32LE(stdout.length - 8, 4);
				stdout.writeUInt32LE(stdout.length - offset - 8, offset + 4);
				return VSBuffer.wrap(stdout);
			}
			const size = stdout.readUInt32LE(offset + 4);
			offset += 8 + size + (size % 2);
		}
	}
	throw new Error('Invalid FFmpeg preview output');
}
