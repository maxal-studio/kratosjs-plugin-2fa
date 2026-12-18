import { describe, expect, it } from 'vitest';
import crypto from 'crypto';
import { decryptSecret, encryptSecret, toKey } from './secretBox';
import { generateRecoveryCodes, hashRecoveryCode, normalizeRecoveryCode } from './recoveryCodes';

const KEY = crypto.randomBytes(32);
const SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

describe('TOTP secrets at rest', () => {
	it('stores an encrypted value that reads back for the same user only', () => {
		const stored = encryptSecret(KEY, 'user-1', SECRET);
		expect(stored).not.toContain(SECRET);
		expect(stored.startsWith('enc1:')).toBe(true);
		expect(decryptSecret([KEY], 'user-1', stored)).toEqual({ secret: SECRET, rewrap: false });
		// Copying the row to another user doesn't give them the secret
		expect(decryptSecret([KEY], 'user-2', stored)).toBeNull();
	});

	it('encrypts the same secret differently each time (random IV)', () => {
		expect(encryptSecret(KEY, 'u', SECRET)).not.toBe(encryptSecret(KEY, 'u', SECRET));
	});

	it('refuses a tampered value or a wrong key', () => {
		const stored = encryptSecret(KEY, 'u', SECRET);
		const tampered = stored.slice(0, -2) + (stored.endsWith('A') ? 'BB' : 'AA');
		expect(decryptSecret([KEY], 'u', tampered)).toBeNull();
		expect(decryptSecret([crypto.randomBytes(32)], 'u', stored)).toBeNull();
	});

	it('reads a plaintext secret saved before 4.0 and asks for it to be encrypted', () => {
		expect(decryptSecret([KEY], 'u', SECRET)).toEqual({ secret: SECRET, rewrap: true });
	});

	it('reads a secret encrypted with a previous key and asks for it to be re-encrypted', () => {
		const old = crypto.randomBytes(32);
		const stored = encryptSecret(old, 'u', SECRET);
		expect(decryptSecret([KEY, old], 'u', stored)).toEqual({ secret: SECRET, rewrap: true });
	});

	it('takes a 32-byte key or a string of at least 32 characters', () => {
		expect(toKey(KEY).equals(KEY)).toBe(true);
		expect(toKey('x'.repeat(32)).length).toBe(32);
		expect(() => toKey('short')).toThrow(/32/);
		expect(() => toKey(Buffer.alloc(16))).toThrow(/32/);
	});
});

describe('recovery codes', () => {
	it('gives distinct codes of 80 random bits in groups of four', () => {
		const codes = generateRecoveryCodes(10);
		expect(codes).toHaveLength(10);
		expect(new Set(codes).size).toBe(10);
		// Crockford base32: no i, l, o or u, so nothing looks like another character
		for (const code of codes) expect(code).toMatch(/^[0-9a-hjkmnp-tv-z]{4}(-[0-9a-hjkmnp-tv-z]{4}){3}$/);
	});

	it('hashes a code the same however it is typed, and never stores it as is', () => {
		const [code] = generateRecoveryCodes(1);
		const hash = hashRecoveryCode(code);
		expect(hash).not.toContain(code.replace(/-/g, ''));
		expect(hashRecoveryCode(` ${code.toUpperCase().replace(/-/g, ' ')} `)).toBe(hash);
		expect(normalizeRecoveryCode('AbCd-EfGh')).toBe('abcdefgh');
	});
});
