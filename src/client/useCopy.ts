import { useEffect, useRef, useState } from 'react';

export type CopyState = 'idle' | 'copied' | 'failed';

/** Whether the browser lets the page copy text (a secure context with the Clipboard API). */
export function canCopy(): boolean {
	return (
		typeof navigator !== 'undefined' &&
		!!navigator.clipboard &&
		(typeof window === 'undefined' || window.isSecureContext !== false)
	);
}

/** Copy text, and report it: `copied` for a few seconds, or `failed` until the next try. */
export function useCopy(): { state: CopyState; copy: (text: string) => Promise<void> } {
	const [state, setState] = useState<CopyState>('idle');
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	useEffect(() => () => clearTimeout(timer.current), []);

	const copy = async (text: string) => {
		clearTimeout(timer.current);
		try {
			await navigator.clipboard.writeText(text);
			setState('copied');
			timer.current = setTimeout(() => setState('idle'), 3000);
		} catch {
			setState('failed');
		}
	};
	return { state, copy };
}
