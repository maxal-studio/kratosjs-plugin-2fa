import React, { useEffect, useId, useRef, useState } from 'react';
import {
	authenticatedFetch,
	Button,
	Card,
	ErrorAlert,
	Icon,
	Spinner,
	useToast,
	useTranslation,
	translate,
	type CustomBlockComponentProps,
} from '@maxal_studio/kratosjs-react';
import { AuthenticatorKey } from './AuthenticatorKey';
import { CodeField, codeToSend, isCompleteCode, type CodeKind } from './CodeField';
import { RecoveryCodesList } from './RecoveryCodesList';

interface SetupData {
	secret: string;
	otpauthUrl: string;
	qrDataUrl: string;
}

/** Where the focus goes after the screen changes, so keyboard and screen-reader users keep their place. */
type FocusTarget = 'setup' | 'codes' | 'status' | 'start' | 'regenerate' | null;

/** Recovery codes left at which the page asks for new ones. */
const LOW_CODES = 2;

async function postJson(url: string, apiBaseUrl: string, body: unknown) {
	let res: Response;
	try {
		res = await authenticatedFetch(
			url,
			{
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body ?? {}),
			},
			apiBaseUrl,
		);
	} catch {
		// Offline, or the server can't be reached: not the browser's "Failed to fetch"
		throw new Error(translate('2fa:setup.request_failed'));
	}
	const data = await res.json().catch(() => ({}));
	if (!res.ok) {
		throw new Error(data.message || data.error || translate('2fa:setup.request_failed'));
	}
	return data;
}

/**
 * Self-service 2FA settings block. Lets the signed-in user set up two-factor (add the
 * account to an authenticator app, confirm a code), keep recovery codes, and turn it off
 * with a code or a recovery code. Calls the plugin's authenticated `/auth/2fa/*` routes.
 */
export default function TwoFactorSetupBlock({ apiBaseUrl }: CustomBlockComponentProps) {
	const base = apiBaseUrl ?? '';
	const toast = useToast();
	const { t } = useTranslation();

	const [loading, setLoading] = useState(true);
	// The status could not be read: show only that, never a guess ("off") at the state
	const [statusFailed, setStatusFailed] = useState(false);
	const [pageError, setPageError] = useState<string | null>(null);
	const [enabled, setEnabled] = useState(false);
	const [required, setRequired] = useState(false);
	const [codesLeft, setCodesLeft] = useState<number | null>(null);
	// Recovery codes just made (enable or regenerate): shown this once
	const [newCodes, setNewCodes] = useState<string[] | null>(null);
	const [regenerating, setRegenerating] = useState(false);
	const [setup, setSetup] = useState<SetupData | null>(null);
	const [code, setCode] = useState('');
	// The error of the form in use, shown at its field
	const [formError, setFormError] = useState<string | null>(null);
	// Counts refusals, so the same error twice is announced twice
	const [attempt, setAttempt] = useState(0);
	const [busy, setBusy] = useState(false);
	const statusTextId = useId();

	const [focusTarget, setFocusTarget] = useState<FocusTarget>(null);
	const setupHeading = useRef<HTMLHeadingElement>(null);
	const codesHeading = useRef<HTMLHeadingElement>(null);
	const status = useRef<HTMLDivElement>(null);
	const startButton = useRef<HTMLButtonElement>(null);
	const regenerateButton = useRef<HTMLButtonElement>(null);
	const codeInput = useRef<HTMLInputElement>(null);

	useEffect(() => {
		if (!focusTarget) return;
		const targets = {
			setup: setupHeading,
			codes: codesHeading,
			status,
			start: startButton,
			regenerate: regenerateButton,
		};
		targets[focusTarget].current?.focus();
		setFocusTarget(null);
	}, [focusTarget]);

	useEffect(() => {
		let cancelled = false;
		(async () => {
			try {
				const res = await authenticatedFetch(`${base}/auth/2fa/status`, {}, base);
				if (!res.ok) throw new Error(String(res.status));
				const data = await res.json();
				if (!cancelled) {
					setEnabled(!!data.enabled);
					setRequired(!!data.required);
					setCodesLeft(typeof data.recoveryCodesLeft === 'number' ? data.recoveryCodesLeft : null);
				}
			} catch {
				if (!cancelled) setStatusFailed(true);
			} finally {
				if (!cancelled) setLoading(false);
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [base]);

	const changeCode = (value: string) => {
		setCode(value);
		setFormError(null);
	};

	/** Check the code before sending it; false (with the reason at the field) when incomplete. */
	const readyToSend = (kind: CodeKind) => {
		if (busy) return false;
		if (isCompleteCode(code, kind)) return true;
		// Turning off takes either: letters mean a recovery code is being typed
		const recovery = kind === 'recovery' || (kind === 'any' && /[a-z]/i.test(code));
		setFormError(t(recovery ? '2fa:challenge.recovery_incomplete' : '2fa:challenge.code_incomplete'));
		setAttempt((n) => n + 1);
		codeInput.current?.focus();
		return false;
	};

	/** Send a form, showing a refusal at its field (and focusing it). */
	const send = async (work: () => Promise<void>) => {
		setBusy(true);
		setFormError(null);
		try {
			await work();
		} catch (err: any) {
			setFormError(err.message);
			setAttempt((n) => n + 1);
			codeInput.current?.focus();
		} finally {
			setBusy(false);
		}
	};

	const startSetup = async () => {
		setBusy(true);
		setPageError(null);
		try {
			const data = (await postJson(`${base}/auth/2fa/setup`, base, {})) as SetupData;
			setSetup(data);
			setCode('');
			setFormError(null);
			setFocusTarget('setup');
		} catch (err: any) {
			setPageError(err.message);
		} finally {
			setBusy(false);
		}
	};

	const enable = (e: React.FormEvent) => {
		e.preventDefault();
		if (!readyToSend('totp')) return;
		void send(async () => {
			const data = await postJson(`${base}/auth/2fa/enable`, base, {
				code: codeToSend(code),
			});
			const codes = Array.isArray(data.recoveryCodes) ? (data.recoveryCodes as string[]) : null;
			setEnabled(true);
			setSetup(null);
			setCode('');
			setNewCodes(codes);
			setCodesLeft(codes ? codes.length : 0);
			setFocusTarget(codes ? 'codes' : 'status');
			toast.success(t('2fa:setup.enabled_toast'));
		});
	};

	const disable = (e: React.FormEvent) => {
		e.preventDefault();
		if (!readyToSend('any')) return;
		void send(async () => {
			await postJson(`${base}/auth/2fa/disable`, base, {
				code: codeToSend(code),
			});
			setEnabled(false);
			setCode('');
			setNewCodes(null);
			setCodesLeft(null);
			setFocusTarget('start');
			toast.success(t('2fa:setup.disabled_toast'));
		});
	};

	const regenerate = (e: React.FormEvent) => {
		e.preventDefault();
		if (!readyToSend('totp')) return;
		void send(async () => {
			const data = await postJson(`${base}/auth/2fa/recovery-codes`, base, {
				code: codeToSend(code),
			});
			const codes = data.recoveryCodes as string[];
			setNewCodes(codes);
			setCodesLeft(codes.length);
			setRegenerating(false);
			setCode('');
			setFocusTarget('codes');
			toast.success(t('2fa:recovery.regenerated_toast'));
		});
	};

	const cancelSetup = () => {
		setSetup(null);
		setCode('');
		setFormError(null);
		setFocusTarget('start');
	};

	if (loading) {
		return (
			<div className="flex justify-center py-16">
				<Spinner size="lg" />
			</div>
		);
	}

	if (statusFailed) {
		return (
			<div className="mx-auto py-2" style={{ maxWidth: '36rem' }}>
				<ErrorAlert message={t('2fa:setup.status_failed')} />
			</div>
		);
	}

	return (
		<div className="mx-auto py-2" style={{ maxWidth: '36rem' }}>
			<Card>
				<div className="mb-6 flex items-center gap-3">
					<div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft">
						<Icon name="ShieldCheck" className="h-5 w-5 text-accent" />
					</div>
					<div>
						<h2 className="text-lg font-semibold text-fg">{t('2fa:setup.heading')}</h2>
						<p className="text-sm text-fg-secondary">{t('2fa:setup.subtitle')}</p>
					</div>
				</div>

				{pageError && <ErrorAlert message={pageError} className="mb-4" onDismiss={() => setPageError(null)} />}

				{/* Recovery codes just made: shown this once */}
				{enabled && newCodes && (
					<div className="space-y-3">
						<h3 ref={codesHeading} tabIndex={-1} className="text-base font-semibold text-fg focus:outline-none">
							{t('2fa:recovery.heading')}
						</h3>
						<p className="text-sm text-fg-secondary">{t('2fa:recovery.explain')}</p>
						<RecoveryCodesList codes={newCodes} withHeading={false} />
						<Button
							type="button"
							variant="outline"
							onClick={() => {
								setNewCodes(null);
								setFocusTarget('status');
							}}
						>
							{t('2fa:recovery.saved_button')}
						</Button>
					</div>
				)}

				{/* On: recovery codes, and turning it off */}
				{enabled && !setup && !newCodes && (
					<div className="space-y-6">
						{/* Focused after a change: a named group, so its text is read */}
						<div
							ref={status}
							tabIndex={-1}
							role="group"
							aria-labelledby={statusTextId}
							className="flex items-center gap-2 rounded-lg border border-success bg-success-soft px-4 py-3 focus:outline-none"
						>
							<Icon name="CircleCheck" className="h-5 w-5 shrink-0 text-success" />
							<span id={statusTextId} className="text-sm font-medium text-fg">
								{t('2fa:setup.active')}
							</span>
						</div>

						<div className="space-y-3">
							<h3 className="text-base font-semibold text-fg">{t('2fa:recovery.heading')}</h3>
							<p className="text-sm text-fg-secondary">{t('2fa:recovery.left', { count: codesLeft ?? 0 })}</p>
							{codesLeft !== null && codesLeft <= LOW_CODES && (
								<p className="rounded-lg border border-warning bg-warning-soft px-4 py-3 text-sm text-fg">
									{t('2fa:recovery.low')}
								</p>
							)}
							{regenerating ? (
								<form noValidate onSubmit={regenerate} className="space-y-3">
									<CodeField
										id="regenerate-code"
										label={t('2fa:recovery.regenerate_label')}
										hint={t('2fa:recovery.regenerate_hint')}
										value={code}
										onChange={changeCode}
										error={formError}
										errorKey={attempt}
										autoFocus
										inputRef={codeInput}
									/>
									<div className="flex flex-wrap gap-2">
										<Button type="submit" loading={busy}>
											{t('2fa:recovery.regenerate_button')}
										</Button>
										<Button
											type="button"
											variant="ghost"
											onClick={() => {
												setRegenerating(false);
												setCode('');
												setFormError(null);
												setFocusTarget('regenerate');
											}}
										>
											{t('2fa:setup.cancel')}
										</Button>
									</div>
								</form>
							) : (
								<Button
									ref={regenerateButton}
									type="button"
									variant="secondary"
									onClick={() => {
										setRegenerating(true);
										setCode('');
										setFormError(null);
									}}
								>
									{t('2fa:recovery.regenerate_start')}
								</Button>
							)}
						</div>

						{!regenerating && (
							<form noValidate onSubmit={disable} className="space-y-4 border-t border-border pt-6">
								<h3 className="text-base font-semibold text-fg">{t('2fa:setup.disable_heading')}</h3>
								<CodeField
									id="disable-code"
									kind="any"
									label={t('2fa:setup.disable_label')}
									hint={
										required
											? `${t('2fa:setup.disable_hint')} ${t('2fa:setup.required_note')}`
											: t('2fa:setup.disable_hint')
									}
									value={code}
									onChange={changeCode}
									error={formError}
									errorKey={attempt}
									inputRef={codeInput}
								/>
								<Button type="submit" variant="danger" loading={busy}>
									{t('2fa:setup.disable_button')}
								</Button>
							</form>
						)}
					</div>
				)}

				{/* Setting up: add the account to the app, then confirm a code */}
				{setup && (
					<form noValidate onSubmit={enable} className="space-y-5">
						<h3 ref={setupHeading} tabIndex={-1} className="text-base font-semibold text-fg focus:outline-none">
							{t('2fa:setup.setup_heading')}
						</h3>
						<AuthenticatorKey secret={setup.secret} otpauthUrl={setup.otpauthUrl} qrDataUrl={setup.qrDataUrl} />
						<CodeField
							id="enable-code"
							label={t('2fa:setup.verify_label')}
							hint={t('2fa:key.step_enter')}
							value={code}
							onChange={changeCode}
							error={formError}
							errorKey={attempt}
							inputRef={codeInput}
						/>
						<div className="flex flex-wrap gap-2">
							<Button type="submit" loading={busy}>
								{t('2fa:setup.enable_button')}
							</Button>
							<Button type="button" variant="ghost" onClick={cancelSetup}>
								{t('2fa:setup.cancel')}
							</Button>
						</div>
					</form>
				)}

				{/* Off, not setting up: invite to set it up */}
				{!enabled && !setup && (
					<div className="space-y-4">
						<p className="text-sm text-fg-secondary">{t('2fa:setup.not_set_up')}</p>
						<Button
							ref={startButton}
							onClick={startSetup}
							loading={busy}
							icon={<Icon name="ShieldCheck" className="h-4 w-4" />}
						>
							{t('2fa:setup.start_button')}
						</Button>
					</div>
				)}
			</Card>
		</div>
	);
}
