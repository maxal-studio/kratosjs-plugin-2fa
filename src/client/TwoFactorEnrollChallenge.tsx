import React, { useState } from 'react';
import {
	Button,
	Input,
	Label,
	ErrorAlert,
	useTranslation,
	type AuthChallengeProps,
} from '@maxal_studio/kratosjs-react';
import { RecoveryCodesList } from './RecoveryCodesList';

interface EnrollData {
	secret?: string;
	qrDataUrl?: string;
	recoveryCodes?: string[];
}

/**
 * Sign-in step for users who must use 2FA and haven't set it up (`required`): scan the QR
 * code, keep the recovery codes, and confirm with a code. Rendered for the `2fa-enroll`
 * challenge; submits `{ code }`.
 */
export function TwoFactorEnrollChallenge({ data, onSubmit, onCancel, error, submitting }: AuthChallengeProps) {
	const { t } = useTranslation();
	const [code, setCode] = useState('');
	const enroll = (data ?? {}) as EnrollData;

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault();
		void onSubmit({ code: code.trim() });
	};

	return (
		<form onSubmit={handleSubmit} className="space-y-5">
			{error && <ErrorAlert message={error} className="mb-2" />}

			<div className="space-y-1">
				<p className="text-sm font-medium text-fg">{t('2fa:enroll.heading')}</p>
				<p className="text-sm text-fg-secondary">{t('2fa:enroll.explain')}</p>
			</div>

			{enroll.qrDataUrl && (
				<div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-base p-4">
					<img src={enroll.qrDataUrl} alt={t('2fa:setup.qr_alt')} className="h-44 w-44" />
					{enroll.secret && (
						<div className="text-center">
							<p className="text-xs text-fg-muted">{t('2fa:setup.manual_key')}</p>
							<code className="text-xs font-medium tracking-wider text-fg">{enroll.secret}</code>
						</div>
					)}
				</div>
			)}

			{enroll.recoveryCodes && enroll.recoveryCodes.length > 0 && (
				<RecoveryCodesList codes={enroll.recoveryCodes} />
			)}

			<div className="space-y-2">
				<Label htmlFor="enroll-code" required>
					{t('2fa:setup.verify_label')}
				</Label>
				<Input
					id="enroll-code"
					inputMode="numeric"
					autoComplete="one-time-code"
					pattern="[0-9]*"
					maxLength={6}
					placeholder="123456"
					value={code}
					onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
						setCode(e.target.value.replace(/\D/g, '').slice(0, 6))
					}
				/>
				<p className="text-xs text-fg-muted">{t('2fa:setup.step_enter')}</p>
			</div>

			<Button type="submit" loading={submitting} disabled={code.length < 6} className="w-full h-11">
				{t('2fa:setup.enable_button')}
			</Button>

			<Button type="button" variant="ghost" size="sm" onClick={onCancel} className="w-full">
				{t('2fa:challenge.back')}
			</Button>
		</form>
	);
}
