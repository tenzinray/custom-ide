/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Webview-side peak analysis; PCM WAV reads are streamed to avoid whole-file decode allocations. */
export const folderMediaWaveformScript = String.raw`
	const waveformBars = 200;
	const maxDecodeBytes = 8 * 1024 * 1024;
	const maxPcmBytes = 96 * 1024 * 1024;
	let decoder;
	class WaveformSizeError extends Error {}

	const audioResponse = async (url, start, end) => {
		const response = await fetch(url, start === undefined ? undefined : { headers: { Range: 'bytes=' + start + '-' + end } });
		if (!response.ok || !response.body || (start !== undefined && response.status !== 206)) {
			void response.body?.cancel().catch(() => {});
			throw new Error('Cannot read audio');
		}
		return response;
	};

	const readAudioBytes = async (response, limit) => {
		const reader = response.body.getReader();
		try {
			if (Number(response.headers.get('content-length')) > limit) { throw new WaveformSizeError(); }
			let size = 0;
			const chunks = [];
			while (true) {
				const { done, value } = await reader.read();
				if (done) { break; }
				size += value.byteLength;
				if (size > limit) { throw new WaveformSizeError(); }
				chunks.push(value);
			}
			const bytes = new Uint8Array(size);
			let offset = 0;
			for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
			return bytes.buffer;
		} finally { void reader.cancel().catch(() => {}); }
	};

	const readPcmWaveform = async url => {
		const headLimit = 64 * 1024;
		const header = new DataView(await readAudioBytes(await audioResponse(url, 0, headLimit - 1), headLimit));
		if (header.byteLength < 12 || header.getUint32(0) !== 0x52494646 || header.getUint32(8) !== 0x57415645) { return; }
		let format, channels, rate, frameBytes, bits, dataStart, dataSize;
		for (let offset = 12; offset + 8 <= header.byteLength;) {
			const id = header.getUint32(offset);
			const size = header.getUint32(offset + 4, true);
			const start = offset + 8;
			if (id === 0x666d7420 && size >= 16 && start + 16 <= header.byteLength) {
				format = header.getUint16(start, true);
				channels = header.getUint16(start + 2, true);
				rate = header.getUint32(start + 4, true);
				frameBytes = header.getUint16(start + 12, true);
				bits = header.getUint16(start + 14, true);
				if (format === 0xfffe && size >= 40 && start + 40 <= header.byteLength) { format = header.getUint16(start + 24, true); }
			} else if (id === 0x64617461) {
				dataStart = start;
				dataSize = size;
				break;
			}
			offset = start + size + (size % 2);
		}
		const sampleBytes = bits / 8;
		if (!dataSize || !rate || !channels || channels > 32 || frameBytes !== channels * sampleBytes) { return; }
		const sample = format === 3 && bits === 32 ? (view, i) => view.getFloat32(i, true)
			: format === 1 && bits === 16 ? (view, i) => view.getInt16(i, true) / 32768
			: format === 1 && bits === 24 ? (view, i) => ((view.getInt16(i + 1, true) << 8) | view.getUint8(i)) / 8388608
			: format === 1 && bits === 32 ? (view, i) => view.getInt32(i, true) / 2147483648
			: format === 1 && bits === 8 ? (view, i) => (view.getUint8(i) - 128) / 128 : undefined;
		if (!sample) { return; }
		if (dataSize > maxPcmBytes) { throw new WaveformSizeError(); }
		const frameCount = Math.floor(dataSize / frameBytes);
		if (!frameCount) { return; }
		const peaks = new Float32Array(waveformBars);
		const reader = (await audioResponse(url, dataStart, dataStart + frameCount * frameBytes - 1)).body.getReader();
		let carry = new Uint8Array(0);
		let frame = 0;
		try {
			while (frame < frameCount) {
				const { done, value } = await reader.read();
				if (done) { break; }
				let bytes = value;
				if (carry.length) {
					bytes = new Uint8Array(carry.length + value.length);
					bytes.set(carry);
					bytes.set(value, carry.length);
				}
				const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
				const frames = Math.min(frameCount - frame, Math.floor(bytes.length / frameBytes));
				for (let i = 0; i < frames; i++) {
					const bar = Math.floor((frame + i) * waveformBars / frameCount);
					for (let channel = 0; channel < channels; channel++) {
						const value = Math.abs(sample(view, i * frameBytes + channel * sampleBytes));
						if (value > peaks[bar]) { peaks[bar] = value; }
					}
				}
				frame += frames;
				carry = bytes.slice(frames * frameBytes);
			}
		} finally { void reader.cancel().catch(() => {}); }
		if (frame !== frameCount) { throw new Error('Incomplete WAV data'); }
		return { peaks, duration: frameCount / rate };
	};

	const readWaveform = async (url, name) => {
		if (/\.wav$/i.test(name)) {
			try {
				const pcm = await readPcmWaveform(url);
				if (pcm) { return pcm; }
			} catch (error) {
				if (error instanceof WaveformSizeError) { throw error; }
			}
		}
		const source = await readAudioBytes(await audioResponse(url), maxDecodeBytes);
		decoder ??= new OfflineAudioContext(1, 1, 8000);
		const decoded = await decoder.decodeAudioData(source);
		const peaks = new Float32Array(waveformBars);
		for (let c = 0; c < decoded.numberOfChannels; c++) {
			const channel = decoded.getChannelData(c);
			for (let i = 0; i < channel.length; i++) {
				const bar = Math.floor(i * waveformBars / channel.length);
				const value = Math.abs(channel[i]);
				if (value > peaks[bar]) { peaks[bar] = value; }
			}
		}
		return { peaks, duration: decoded.duration };
	};
`;
