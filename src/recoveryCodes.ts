import crypto from 'crypto';

/**
 * One-time recovery codes: 80 random bits each, shown as four groups of four Crockford
 * base32 characters (`7k3m-x9qa-2hcd-vw4e`): no i, l, o or u, so no character can be
 * mistaken for another, and O, I and L typed by mistake are read as 0, 1 and 1. Only their SHA-256 hashes are stored: 80 bits are too
 * many to brute-force from a leaked hash, so no key is needed (and rotating the encryption
 * key leaves them valid).
 */

const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';

function randomCode(): string {
	const bytes = crypto.randomBytes(10); // 80 bits = 16 base32 characters
	let bits = 0;
	let value = 0;
	let out = '';
	for (const byte of bytes) {
		value = (value << 8) | byte;
		bits += 8;
		while (bits >= 5) {
			out += ALPHABET[(value >>> (bits - 5)) & 31];
			bits -= 5;
		}
	}
	return out.match(/.{4}/g)!.join('-');
}

export function generateRecoveryCodes(count: number): string[] {
	const codes = new Set<string>();
	while (codes.size < count) codes.add(randomCode());
	return [...codes];
}

/** Lower case, without spaces or dashes, look-alikes read as digits: how codes compare. */
export function normalizeRecoveryCode(code: string): string {
	return code
		.toLowerCase()
		.replace(/[\s-]/g, '')
		.replace(/o/g, '0')
		.replace(/[il]/g, '1');
}

export function hashRecoveryCode(code: string): string {
	return crypto.createHash('sha256').update(`2fa-recovery:${normalizeRecoveryCode(code)}`).digest('hex');
}

/** Whether `input` looks like a recovery code rather than a 6-digit TOTP code. */
export function looksLikeRecoveryCode(input: string): boolean {
	return /^[0-9a-hjkmnp-tv-z]{16}$/.test(normalizeRecoveryCode(input)) && !/^\d{6}$/.test(input.trim());
}
