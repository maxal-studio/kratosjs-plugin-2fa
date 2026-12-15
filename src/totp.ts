import { authenticator } from 'otplib';
import QRCode from 'qrcode';

/**
 * Thin wrappers over otplib + qrcode so the rest of the plugin (and its tests) depend on a
 * small, stable surface rather than the libraries' full APIs.
 */

/** Generate a new base32 TOTP secret. */
export function generateSecret(): string {
	return authenticator.generateSecret();
}

/** Verify a user-entered 6-digit code against a stored secret. */
export function verifyToken(token: string, secret: string): boolean {
	try {
		return authenticator.verify({ token, secret });
	} catch {
		return false;
	}
}

/**
 * The TOTP time step `token` is valid for (`floor(now / step)` plus otplib's accepted
 * drift), or null when it doesn't match. Storing the last used step makes a code single-use.
 * The clock is read once: the match and the step number use the same `now`, so a check
 * that straddles a step boundary can't number a code with the step before its own.
 */
export function matchStep(token: string, secret: string, now = Date.now()): number | null {
	try {
		const delta = authenticator.clone({ epoch: now }).checkDelta(token, secret);
		if (delta === null) return null;
		return Math.floor(now / 1000 / authenticator.allOptions().step) + delta;
	} catch {
		return null;
	}
}

/** Generate the current code for a secret (used in tests / debugging). */
export function generateToken(secret: string): string {
	return authenticator.generate(secret);
}

/** Build the `otpauth://` URL an authenticator app scans. */
export function buildOtpAuthUrl(accountName: string, issuer: string, secret: string): string {
	return authenticator.keyuri(accountName, issuer, secret);
}

/** Render an `otpauth://` URL to a PNG data URL for display. */
export async function buildQrDataUrl(otpauthUrl: string): Promise<string> {
	return QRCode.toDataURL(otpauthUrl);
}
