import { afterEach, describe, expect, it, vi } from 'vitest';
import { authenticator } from 'otplib';
import { generateSecret, generateToken, verifyToken, buildOtpAuthUrl, matchStep } from './totp';

// The challenge provider's verify() reduces to verifyToken(code, secret); these pin that.

describe('2FA TOTP helpers', () => {
	it('accepts a freshly generated code for its secret', () => {
		const secret = generateSecret();
		const code = generateToken(secret);
		expect(verifyToken(code, secret)).toBe(true);
	});

	it('rejects a wrong code', () => {
		const secret = generateSecret();
		expect(verifyToken('000000', secret)).toBe(false);
	});

	it('rejects a code generated for a different secret', () => {
		const secretA = generateSecret();
		const secretB = generateSecret();
		const codeForB = authenticator.generate(secretB);
		// Astronomically unlikely to collide; guards against a swapped-secret bug.
		expect(verifyToken(codeForB, secretA)).toBe(false);
	});

	it('builds an otpauth URL that embeds the secret and issuer', () => {
		const secret = generateSecret();
		const url = buildOtpAuthUrl('alice@example.com', 'KratosJs', secret);
		expect(url.startsWith('otpauth://totp/')).toBe(true);
		expect(url).toContain(`secret=${secret}`);
		expect(url).toContain('issuer=KratosJs');
	});

	describe('matchStep', () => {
		afterEach(() => vi.restoreAllMocks());

		it('matches and numbers the step at the time it is given (one clock read)', () => {
			const secret = generateSecret();
			const then = Date.now() - 10 * 60 * 1000;
			const code = authenticator.clone({ epoch: then }).generate(secret);
			expect(matchStep(code, secret, then)).toBe(Math.floor(then / 30_000));
		});

		it('gives a code the same step when the clock crosses a step boundary mid-check', () => {
			const secret = generateSecret();
			const boundary = Math.ceil(Date.now() / 30_000) * 30_000 + 30_000;
			// A code for the step that starts at the boundary
			const code = authenticator.clone({ epoch: boundary }).generate(secret);
			const step = boundary / 30_000;
			// First clock read just before the boundary, every later one just after
			let reads = 0;
			vi.spyOn(Date, 'now').mockImplementation(() => (reads++ === 0 ? boundary - 1 : boundary + 1));
			// Checked at the first read, the code isn't valid yet. Two reads matched it after the
			// boundary but numbered it with the step before, so it passed again once that step
			// was stored.
			expect(matchStep(code, secret)).toBeNull();
			vi.restoreAllMocks();
			expect(matchStep(code, secret, boundary + 1)).toBe(step);
		});
	});
});
