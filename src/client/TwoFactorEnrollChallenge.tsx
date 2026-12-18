import React, { useEffect, useRef, useState } from 'react';
import { Button, useTranslation, type AuthChallengeProps } from '@maxal_studio/kratosjs-react';
import { AuthenticatorKey } from './AuthenticatorKey';
import { CodeField, codeToSend, isCompleteCode } from './CodeField';
import { StepOver, isStepOver } from './StepOver';

interface EnrollData {
	secret?: string;
	otpauthUrl?: string;
	qrDataUrl?: string;
}

/**
 * Sign-in step for users who must use 2FA and haven't set it up (`required`): add the
 * account to an authenticator app and confirm with a code. The recovery codes come in the
 * next step, once the set-up works. Rendered for the `2fa-enroll` challenge; submits
 * `{ code }`.
 */
export function TwoFactorEnrollChallenge({
	data,
	onSubmit,
	onCancel,
	error,
	errorCode,
	submitting,
}: AuthChallengeProps) {
	const { t } = useTranslation();
	const [code, setCode] = useState('');
	const [localError, setLocalError] = useState<string | null>(null);
	const [edited, setEdited] = useState(false);
	const [attempt, setAttempt] = useState(0);
	const heading = useRef<HTMLHeadingElement>(null);
	const input = useRef<HTMLInputElement>(null);
	const enroll = (data ?? {}) as EnrollData;

	// A new step: start reading from its heading, not from the field at the bottom
	useEffect(() => heading.current?.focus(), []);
	useEffect(() => {
		if (error && !isStepOver(errorCode)) input.current?.focus();
	}, [error, errorCode]);

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault();
		if (submitting) return;
		if (!isCompleteCode(code, 'totp')) {
			setLocalError(t('2fa:challenge.code_incomplete'));
			setAttempt((n) => n + 1);
			input.current?.focus();
			return;
		}
		setLocalError(null);
		setEdited(false);
		void onSubmit({ code: codeToSend(code) });
	};

	if (error && isStepOver(errorCode)) return <StepOver message={error} onCancel={onCancel} />;

	return (
		<form noValidate onSubmit={handleSubmit} className="space-y-5">
			<div className="space-y-1">
				<h2 ref={heading} tabIndex={-1} className="text-base font-semibold text-fg focus:outline-none">
					{t('2fa:enroll.heading')}
				</h2>
				<p className="text-sm text-fg-secondary">{t('2fa:enroll.explain')}</p>
			</div>

			{enroll.secret && (
				<AuthenticatorKey secret={enroll.secret} otpauthUrl={enroll.otpauthUrl} qrDataUrl={enroll.qrDataUrl} />
			)}

			<CodeField
				id="enroll-code"
				label={t('2fa:setup.verify_label')}
				hint={t('2fa:key.step_enter')}
				value={code}
				onChange={(value) => {
					setCode(value);
					setLocalError(null);
					setEdited(true);
				}}
				error={localError ?? (edited ? null : error)}
				errorKey={attempt}
				inputRef={input}
			/>

			<Button type="submit" loading={submitting} className="h-11 w-full">
				{t('2fa:enroll.confirm_button')}
			</Button>

			<Button type="button" variant="ghost" onClick={onCancel} className="w-full">
				{t('2fa:challenge.back')}
			</Button>
		</form>
	);
}
