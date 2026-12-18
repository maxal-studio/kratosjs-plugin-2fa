import React, { useId } from 'react';
import { Input, Label } from '@maxal_studio/kratosjs-react';

/** `totp`: 6 digits. `recovery`: a recovery code. `any`: either (turning 2FA off). */
export type CodeKind = 'totp' | 'recovery' | 'any';

const RECOVERY_LENGTH = 16;

/** Keep the digits of a pasted or typed code ("123 456" → "123456"), at most 6. */
export const cleanTotp = (value: string) => value.replace(/\D/g, '').slice(0, 6);

export function isCompleteCode(value: string, kind: CodeKind): boolean {
	const digits = value.replace(/\s/g, '');
	const recovery = value.replace(/[\s-]/g, '').length === RECOVERY_LENGTH;
	if (kind === 'totp') return /^\d{6}$/.test(digits);
	if (kind === 'recovery') return recovery;
	return /^\d{6}$/.test(digits) || recovery;
}

/** The value to send: a 6-digit code without spaces, a recovery code as typed (trimmed). */
export function codeToSend(value: string): string {
	const trimmed = value.trim();
	return /^[\d\s]+$/.test(trimmed) ? trimmed.replace(/\s/g, '') : trimmed;
}

export interface CodeFieldProps {
	id: string;
	label: string;
	hint?: string;
	value: string;
	onChange: (value: string) => void;
	/** Shown under the field and linked to it (`aria-describedby`, `aria-invalid`). */
	error?: string | null;
	/** Change it on each failed attempt: the error is announced again even when its text is the same. */
	errorKey?: number;
	kind?: CodeKind;
	autoFocus?: boolean;
	inputRef?: React.Ref<HTMLInputElement>;
}

/**
 * A code input: a 6-digit code, a recovery code, or either. Pasted codes keep working
 * ("123 456", a code with dashes); there is no `maxLength`, which cuts a paste short.
 */
export function CodeField({
	id,
	label,
	hint,
	value,
	onChange,
	error,
	kind = 'totp',
	autoFocus,
	inputRef,
	errorKey,
}: CodeFieldProps) {
	const uid = useId();
	const hintId = `${uid}-hint`;
	const errorId = `${uid}-error`;
	// The error first: it is what the person needs to hear when focus comes back to the field
	const describedBy = [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(' ') || undefined;

	const digitsOnly = kind === 'totp';
	return (
		<div className="space-y-2">
			<Label htmlFor={id} required>
				{label}
			</Label>
			<Input
				id={id}
				ref={inputRef}
				required
				invalid={!!error}
				aria-describedby={describedBy}
				autoFocus={autoFocus}
				value={value}
				placeholder={digitsOnly ? '123456' : undefined}
				{...(digitsOnly
					? {
							inputMode: 'numeric' as const,
							autoComplete: 'one-time-code',
							pattern: '[0-9]*',
						}
					: {
							autoComplete: kind === 'any' ? 'one-time-code' : 'off',
							autoCapitalize: 'none',
							spellCheck: false,
						})}
				onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
					onChange(digitsOnly ? cleanTotp(e.target.value) : e.target.value.slice(0, 32))
				}
			/>
			{hint && (
				<p id={hintId} className="text-sm text-fg-secondary">
					{hint}
				</p>
			)}
			{error && (
				<p key={errorKey} id={errorId} role="alert" className="text-sm font-medium text-danger-hover">
					{error}
				</p>
			)}
		</div>
	);
}
