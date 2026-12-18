import React, { useEffect, useRef, useState } from 'react';
import { Button, useTranslation, type AuthChallengeProps } from '@maxal_studio/kratosjs-react';
import { CodeField, codeToSend, isCompleteCode } from './CodeField';

/**
 * Login challenge UI for TOTP 2FA. Rendered by the host LoginPage when the server returns a
 * `2fa-totp` challenge. Submits `{ code }` back to `/auth/challenge` via `onSubmit`: a
 * 6-digit code, or a one-time recovery code when the authenticator is not at hand.
 */
export function TwoFactorChallenge({ onSubmit, onCancel, error, submitting }: AuthChallengeProps) {
	const { t } = useTranslation();
	const [code, setCode] = useState('');
	const [recovery, setRecovery] = useState(false);
	const [localError, setLocalError] = useState<string | null>(null);
	// The server's error stays until the user changes the code
	const [edited, setEdited] = useState(false);
	const input = useRef<HTMLInputElement>(null);

	// A refused code: back to the field, so the user can correct it
	useEffect(() => {
		if (error) input.current?.focus();
	}, [error]);

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault();
		if (submitting) return;
		if (!isCompleteCode(code, recovery ? 'recovery' : 'totp')) {
			setLocalError(t(recovery ? '2fa:challenge.recovery_incomplete' : '2fa:challenge.code_incomplete'));
			input.current?.focus();
			return;
		}
		setLocalError(null);
		setEdited(false);
		void onSubmit({ code: codeToSend(code) });
	};

	const toggle = () => {
		setRecovery(!recovery);
		setCode('');
		setLocalError(null);
		setEdited(true);
	};

	return (
		<form noValidate onSubmit={handleSubmit} className="space-y-5">
			{/* A new key for each kind: the field is replaced and takes the focus */}
			<CodeField
				key={recovery ? 'recovery' : 'totp'}
				id="totp-code"
				kind={recovery ? 'recovery' : 'totp'}
				label={recovery ? t('2fa:challenge.recovery_label') : t('2fa:challenge.code_label')}
				hint={recovery ? t('2fa:challenge.recovery_hint') : t('2fa:challenge.hint')}
				value={code}
				onChange={(value) => {
					setCode(value);
					setLocalError(null);
					setEdited(true);
				}}
				error={localError ?? (edited ? null : error)}
				autoFocus
				inputRef={input}
			/>

			<Button type="submit" loading={submitting} className="h-11 w-full">
				{t('2fa:challenge.verify')}
			</Button>

			<Button type="button" variant="ghost" onClick={toggle} className="w-full">
				{recovery ? t('2fa:challenge.use_app') : t('2fa:challenge.use_recovery')}
			</Button>

			<Button type="button" variant="ghost" onClick={onCancel} className="w-full">
				{t('2fa:challenge.back')}
			</Button>
		</form>
	);
}
