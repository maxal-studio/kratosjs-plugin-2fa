import { definePluginClient } from '@maxal_studio/kratosjs-react/plugin';
import { TwoFactorChallenge } from './TwoFactorChallenge';
import { TwoFactorEnrollChallenge } from './TwoFactorEnrollChallenge';
import { TwoFactorRecoveryCodesChallenge } from './TwoFactorRecoveryCodesChallenge';
import TwoFactorSetupBlock from './TwoFactorSetupBlock';

/**
 * Client manifest for the 2FA plugin:
 * - `authChallenges['2fa-totp']` — the login code step (a TOTP or a recovery code).
 * - `authChallenges['2fa-enroll']` — the login set-up step for users who must use 2FA.
 * - `authChallenges['2fa-recovery-codes']` — the recovery codes, right after that set-up.
 * - `blocks['two-factor-setup']` — the self-service settings page block (Security nav group).
 */
export default definePluginClient({
	name: '2fa',
	authChallenges: {
		'2fa-totp': TwoFactorChallenge,
		'2fa-enroll': TwoFactorEnrollChallenge,
		'2fa-recovery-codes': TwoFactorRecoveryCodesChallenge,
	},
	blocks: {
		'two-factor-setup': TwoFactorSetupBlock,
	},
});

export { TwoFactorChallenge, TwoFactorEnrollChallenge, TwoFactorRecoveryCodesChallenge, TwoFactorSetupBlock };
