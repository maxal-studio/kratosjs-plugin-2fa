import crypto from 'crypto';

/**
 * TOTP secrets at rest: AES-256-GCM, bound to the user id (the additional authenticated
 * data), so a value copied to another user's row does not decrypt. Stored as
 * `enc1:<iv>.<tag>.<ciphertext>` (base64url). A value without the prefix is a plaintext
 * secret saved before 4.0.
 */

const PREFIX = 'enc1:';

/** A 32-byte key: a Buffer of 32 bytes, or a string of at least 32 characters (SHA-256). */
export function toKey(key: string | Buffer): Buffer {
	if (Buffer.isBuffer(key)) {
		if (key.length !== 32) throw new Error('[kratosjs-plugin-2fa] An encryption key Buffer must be 32 bytes.');
		return key;
	}
	if (typeof key !== 'string' || key.length < 32) {
		throw new Error('[kratosjs-plugin-2fa] An encryption key string must be at least 32 characters.');
	}
	return crypto.createHash('sha256').update(key).digest();
}

export function encryptSecret(key: Buffer, userId: string, secret: string): string {
	const iv = crypto.randomBytes(12);
	const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
	cipher.setAAD(Buffer.from(`2fa:${userId}`));
	const data = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
	const tag = cipher.getAuthTag();
	return `${PREFIX}${iv.toString('base64url')}.${tag.toString('base64url')}.${data.toString('base64url')}`;
}

/**
 * Read a stored secret with the first key that opens it. `rewrap` is true when the value
 * should be saved again with `keys[0]` (plaintext, or opened with a previous key). Null when
 * no key opens it (wrong key, tampered, another user's row).
 */
export function decryptSecret(
	keys: Buffer[],
	userId: string,
	stored: string,
): { secret: string; rewrap: boolean } | null {
	if (typeof stored !== 'string' || stored === '') return null;
	if (!stored.startsWith(PREFIX)) return { secret: stored, rewrap: true };
	const parts = stored.slice(PREFIX.length).split('.');
	if (parts.length !== 3) return null;
	const [iv, tag, data] = parts.map((part) => Buffer.from(part, 'base64url'));
	if (iv.length !== 12 || tag.length !== 16) return null;
	for (let i = 0; i < keys.length; i++) {
		try {
			const decipher = crypto.createDecipheriv('aes-256-gcm', keys[i], iv);
			decipher.setAAD(Buffer.from(`2fa:${userId}`));
			decipher.setAuthTag(tag);
			const secret = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
			return { secret, rewrap: i > 0 };
		} catch {
			// Not this key
		}
	}
	return null;
}
