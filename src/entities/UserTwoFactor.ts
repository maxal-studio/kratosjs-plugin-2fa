import { EntitySchema } from '@mikro-orm/core';
import { idProps, DriverKind } from '@maxal_studio/kratosjs';

/**
 * Side entity that stores a user's TOTP secret. Keyed by `userId` (unique) so the host
 * `User` entity is never modified — the same convention the permissions plugin uses for
 * its role relation.
 */
export interface IUserTwoFactor {
	id: number | string;
	/** Id of the user this secret belongs to (stringified host user id). */
	userId: string;
	/**
	 * The TOTP shared secret, encrypted (`enc1:…`, AES-256-GCM). A plaintext base32 value is
	 * one saved before 4.0: it is encrypted the next time it is used.
	 */
	secret: string;
	/** Whether 2FA enrollment has been confirmed and is enforced at login. */
	enabled: boolean;
	/** The TOTP time step of the last accepted code: a code is accepted once. */
	lastUsedStep?: number | null;
	/** JSON array of the SHA-256 hashes of the unused recovery codes. */
	recoveryCodes?: string | null;
	/**
	 * Recovery codes made at sign-in enrolment, encrypted (`enc1:…`) until the user confirms
	 * they saved them (the `2fa-recovery-codes` step). Null once saved.
	 */
	pendingRecoveryCodes?: string | null;
	createdAt: Date;
}

/**
 * Build the UserTwoFactor entity for the active database driver.
 */
export function createUserTwoFactorEntity(driver: DriverKind): EntitySchema<IUserTwoFactor> {
	return new EntitySchema<IUserTwoFactor>({
		name: 'UserTwoFactor',
		properties: {
			...idProps(driver),
			userId: { type: 'string', unique: true },
			secret: { type: 'string' },
			enabled: { type: 'boolean', default: false },
			lastUsedStep: { type: 'integer', nullable: true },
			recoveryCodes: { type: 'text', nullable: true },
			pendingRecoveryCodes: { type: 'text', nullable: true },
			createdAt: { type: 'Date', onCreate: () => new Date() },
		} as any,
	});
}
