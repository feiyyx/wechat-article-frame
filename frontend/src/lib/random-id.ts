// A plain-HTTP LAN address is not a secure context, so it exposes crypto without
// randomUUID. Callers must keep working with getRandomValues only, and nothing may
// run this at module scope: the router statically imports the editor modules.
export function randomId(): string {
	const source = globalThis.crypto;
	if (typeof source?.randomUUID === 'function') {
		return source.randomUUID();
	}
	const bytes = new Uint8Array(16);
	if (typeof source?.getRandomValues === 'function') {
		source.getRandomValues(bytes);
	} else {
		for (let index = 0; index < bytes.length; index++) {
			bytes[index] = Math.floor(Math.random() * 256);
		}
	}
	// RFC 4122 version 4 and the RFC 4122 variant bits.
	bytes[6] = (bytes[6]! & 0x0f) | 0x40;
	bytes[8] = (bytes[8]! & 0x3f) | 0x80;
	const hex = Array.from(bytes, (byte) => {
		return byte.toString(16).padStart(2, '0');
	}).join('');
	return [
		hex.slice(0, 8),
		hex.slice(8, 12),
		hex.slice(12, 16),
		hex.slice(16, 20),
		hex.slice(20),
	].join('-');
}
