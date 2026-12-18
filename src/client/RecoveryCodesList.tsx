import React, { useState } from 'react';
import { Button, Icon, useTranslation } from '@maxal_studio/kratosjs-react';

/**
 * The one-time recovery codes, shown once (only their hashes are stored), with copy and
 * download so the user can keep them somewhere safe.
 */
export function RecoveryCodesList({ codes }: { codes: string[] }) {
	const { t } = useTranslation();
	const [copied, setCopied] = useState(false);
	const text = codes.join('\n');

	const copy = async () => {
		try {
			await navigator.clipboard.writeText(text);
			setCopied(true);
			setTimeout(() => setCopied(false), 2000);
		} catch {
			// Clipboard refused (insecure context): the codes stay on screen to copy by hand
		}
	};

	const download = () => {
		const url = URL.createObjectURL(new Blob([`${text}\n`], { type: 'text/plain' }));
		const link = document.createElement('a');
		link.href = url;
		link.download = 'recovery-codes.txt';
		link.click();
		URL.revokeObjectURL(url);
	};

	return (
		<div className="space-y-3 rounded-lg border border-warning/30 bg-warning-soft p-4">
			<div>
				<p className="text-sm font-medium text-fg">{t('2fa:recovery.heading')}</p>
				<p className="text-xs text-fg-secondary">{t('2fa:recovery.explain')}</p>
			</div>
			<ul className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-sm text-fg">
				{codes.map((code) => (
					<li key={code}>{code}</li>
				))}
			</ul>
			<div className="flex gap-2">
				<Button type="button" size="sm" variant="secondary" onClick={copy} icon={<Icon name="Copy" className="h-4 w-4" />}>
					{copied ? t('2fa:recovery.copied') : t('2fa:recovery.copy')}
				</Button>
				<Button
					type="button"
					size="sm"
					variant="secondary"
					onClick={download}
					icon={<Icon name="Download" className="h-4 w-4" />}>
					{t('2fa:recovery.download')}
				</Button>
			</div>
		</div>
	);
}
