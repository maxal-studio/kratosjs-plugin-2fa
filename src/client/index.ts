import { definePluginClient } from '@maxal_studio/kratosjs-react/plugin';
import { TwoFactorChallenge } from './TwoFactorChallenge';
import { TwoFactorEnrollChallenge } from './TwoFactorEnrollChallenge';
import TwoFactorSetupBlock from './TwoFactorSetupBlock';

/**
 * Client manifest for the 2FA plugin:
 * - `authChallenges['2fa-totp']` — the login code step (a TOTP or a recovery code).
 * - `authChallenges['2fa-enroll']` — the login set-up step for users who must use 2FA.
 * - `blocks['two-factor-setup']` — the self-service settings page block (Security nav group).
 */
export default definePluginClient({
	name: '2fa',
	authChallenges: {
		'2fa-totp': TwoFactorChallenge,
		'2fa-enroll': TwoFactorEnrollChallenge,
	},
	blocks: {
		'two-factor-setup': TwoFactorSetupBlock,
	},
});

export { TwoFactorChallenge, TwoFactorEnrollChallenge, TwoFactorSetupBlock };
