import React from 'react';
import { Button, Icon, useTranslation } from '@maxal_studio/kratosjs-react';
import { canCopy, useCopy } from './useCopy';

export interface AuthenticatorKeyProps {
	secret: string;
	otpauthUrl?: string;
	qrDataUrl?: string;
}

/** The key in groups of four ("ABCD EFGH …"), easier to read and type. */
export const groupKey = (secret: string) => secret.match(/.{1,4}/g)?.join(' ') ?? secret;

/**
 * How to add the account to an authenticator app: the QR code, a link that opens the app
 * on the same device (no second screen needed), and the key to type or copy.
 */
export function AuthenticatorKey({ secret, otpauthUrl, qrDataUrl }: AuthenticatorKeyProps) {
	const { t } = useTranslation();
	const { state, copy } = useCopy();

	return (
		<div className="space-y-4">
			<p className="text-sm text-fg-secondary">{t('2fa:key.step_scan')}</p>
			{qrDataUrl && (
				<div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-base p-4">
					<img src={qrDataUrl} alt={t('2fa:key.qr_alt')} width={176} height={176} />
					{otpauthUrl && (
						<a href={otpauthUrl} className="text-sm font-medium text-accent underline">
							{t('2fa:key.open_app')}
						</a>
					)}
				</div>
			)}
			<div className="space-y-2">
				<p className="text-sm text-fg-secondary">{t('2fa:key.manual')}</p>
				<div className="flex flex-wrap items-center gap-2">
					<code className="rounded-md bg-muted px-2 py-1 font-mono text-sm tracking-wider text-fg">
						{groupKey(secret)}
					</code>
					{canCopy() && (
						<Button
							type="button"
							variant="secondary"
							onClick={() => void copy(secret)}
							icon={<Icon name={state === 'copied' ? 'Check' : 'Copy'} className="h-4 w-4" />}>
							{state === 'copied' ? t('2fa:key.copied') : t('2fa:key.copy')}
						</Button>
					)}
				</div>
				{/* Always in the page, so the result is announced */}
				<p role="status" className={state === 'failed' ? 'text-sm text-fg-secondary' : 'sr-only'}>
					{state === 'copied' ? t('2fa:key.copied') : state === 'failed' ? t('2fa:key.copy_failed') : ''}
				</p>
			</div>
			<p className="text-sm text-fg-secondary">{t('2fa:key.step_enter')}</p>
		</div>
	);
}
