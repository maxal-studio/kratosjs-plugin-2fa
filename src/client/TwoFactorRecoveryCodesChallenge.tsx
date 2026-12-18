import React, { useEffect, useId, useRef, useState } from 'react';
import { Button, ErrorAlert, useTranslation, type AuthChallengeProps } from '@maxal_studio/kratosjs-react';
import { RecoveryCodesList } from './RecoveryCodesList';
import { StepOver, isStepOver } from './StepOver';

/**
 * Sign-in step right after the set-up: the recovery codes, shown until the user confirms
 * they saved them (`{ acknowledged: true }`). Rendered for the `2fa-recovery-codes`
 * challenge. Leaving here shows the same codes at the next sign-in.
 */
export function TwoFactorRecoveryCodesChallenge({
	data,
	onSubmit,
	onCancel,
	error,
	errorCode,
	submitting,
}: AuthChallengeProps) {
	const { t } = useTranslation();
	const [saved, setSaved] = useState(false);
	const [localError, setLocalError] = useState<string | null>(null);
	const [attempt, setAttempt] = useState(0);
	const heading = useRef<HTMLHeadingElement>(null);
	const checkbox = useRef<HTMLInputElement>(null);
	const errorId = `${useId()}-error`;
	const codes = ((data ?? {}) as { recoveryCodes?: string[] }).recoveryCodes ?? [];

	useEffect(() => heading.current?.focus(), []);

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault();
		if (submitting) return;
		if (!saved) {
			setLocalError(t('2fa:codes.saved_required'));
			setAttempt((n) => n + 1);
			checkbox.current?.focus();
			return;
		}
		setLocalError(null);
		void onSubmit({ acknowledged: true });
	};

	if (error && isStepOver(errorCode)) return <StepOver message={error} onCancel={onCancel} />;

	return (
		<form noValidate onSubmit={handleSubmit} className="space-y-5">
			<div className="space-y-1">
				<h2 ref={heading} tabIndex={-1} className="text-base font-semibold text-fg focus:outline-none">
					{t('2fa:codes.heading')}
				</h2>
				<p className="text-sm text-fg-secondary">{t('2fa:codes.explain')}</p>
			</div>

			{codes.length > 0 && <RecoveryCodesList codes={codes} withHeading={false} />}

			{/* A server error is about the step, not the checkbox */}
			{error && <ErrorAlert message={error} />}

			<div className="space-y-2">
				<label className="flex cursor-pointer items-start gap-3 text-sm text-fg">
					<input
						ref={checkbox}
						type="checkbox"
						required
						checked={saved}
						aria-invalid={localError ? true : undefined}
						aria-describedby={localError ? errorId : undefined}
						onChange={(e) => {
							setSaved(e.target.checked);
							setLocalError(null);
						}}
						className="mt-0.5 h-5 w-5 shrink-0"
					/>
					<span>{t('2fa:codes.saved_check')}</span>
				</label>
				{localError && (
					<p key={attempt} id={errorId} role="alert" className="text-sm font-medium text-danger-hover">
						{localError}
					</p>
				)}
			</div>

			<Button type="submit" loading={submitting} className="h-11 w-full">
				{t('2fa:codes.continue')}
			</Button>

			<Button type="button" variant="ghost" onClick={onCancel} className="w-full">
				{t('2fa:challenge.back')}
			</Button>
		</form>
	);
}
