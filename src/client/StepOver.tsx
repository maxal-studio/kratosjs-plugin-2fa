import React, { useEffect, useRef } from 'react';
import { Button, ErrorAlert, useTranslation } from '@maxal_studio/kratosjs-react';

/** Codes after which a sign-in step can't be answered again: only "Back to sign in" helps. */
export const isStepOver = (errorCode?: string | null) =>
	errorCode === 'challenge_expired' || errorCode === 'challenge_locked';

/**
 * What a sign-in step shows once it is over (expired, or locked after too many wrong answers):
 * the reason as a page error and "Back to sign in", which takes the focus. The email and
 * password are kept, so signing in again is one press.
 */
export function StepOver({ message, onCancel }: { message: string; onCancel: () => void }) {
	const { t } = useTranslation();
	const back = useRef<HTMLButtonElement>(null);
	useEffect(() => back.current?.focus(), []);
	return (
		<div className="space-y-5">
			<ErrorAlert message={message} />
			<Button ref={back} type="button" onClick={onCancel} className="h-11 w-full">
				{t('2fa:challenge.back')}
			</Button>
		</div>
	);
}
