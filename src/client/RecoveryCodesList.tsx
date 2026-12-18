import React from 'react';
import { Button, Icon, useTranslation } from '@maxal_studio/kratosjs-react';
import { canCopy, useCopy } from './useCopy';

export interface RecoveryCodesListProps {
	codes: string[];
	/** Show the "Recovery codes" heading and explanation (off when the page already explains). */
	withHeading?: boolean;
}

/**
 * The one-time recovery codes, shown once (only their hashes are stored), with copy and
 * download so the user can keep them somewhere safe.
 */
export function RecoveryCodesList({ codes, withHeading = true }: RecoveryCodesListProps) {
	const { t } = useTranslation();
	const { state, copy } = useCopy();
	const text = codes.join('\n');

	const download = () => {
		// A heading line, so a file found months later says what it is
		const heading = t('2fa:recovery.file_heading', {
			date: new Date().toISOString().slice(0, 10),
		});
		const url = URL.createObjectURL(new Blob([`${heading}\n\n${text}\n`], { type: 'text/plain' }));
		const link = document.createElement('a');
		link.href = url;
		link.download = t('2fa:recovery.file_name');
		document.body.appendChild(link);
		link.click();
		link.remove();
		// Revoked later: some browsers start the download after the click returns
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	};

	return (
		<div className="space-y-3 rounded-lg border border-warning bg-warning-soft p-4">
			{withHeading && (
				<div className="space-y-1">
					<h3 className="text-sm font-semibold text-fg">{t('2fa:recovery.heading')}</h3>
					<p className="text-sm text-fg-secondary">{t('2fa:recovery.explain')}</p>
				</div>
			)}
			{/* role="list": Safari drops the list role when list-style is none */}
			<ul role="list" className="grid grid-cols-1 gap-x-4 gap-y-1 font-mono text-sm text-fg sm:grid-cols-2">
				{codes.map((code) => (
					<li key={code} className="whitespace-nowrap">
						{code}
					</li>
				))}
			</ul>
			<div className="flex flex-wrap gap-2">
				{canCopy() && (
					<Button
						type="button"
						variant="secondary"
						onClick={() => void copy(text)}
						icon={<Icon name={state === 'copied' ? 'Check' : 'Copy'} className="h-4 w-4" />}
					>
						{state === 'copied' ? t('2fa:recovery.copied') : t('2fa:recovery.copy')}
					</Button>
				)}
				<Button
					type="button"
					variant="secondary"
					onClick={download}
					icon={<Icon name="Download" className="h-4 w-4" />}
				>
					{t('2fa:recovery.download')}
				</Button>
			</div>
			{/* Always in the page, so the result is announced */}
			<p role="status" className={state === 'failed' ? 'text-sm text-fg-secondary' : 'sr-only'}>
				{state === 'copied' ? t('2fa:recovery.copied') : state === 'failed' ? t('2fa:recovery.copy_failed') : ''}
			</p>
		</div>
	);
}
