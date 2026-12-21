// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider, ToastProvider } from '@maxal_studio/kratosjs-react';
import en from '../lang/en';
import { TwoFactorChallenge } from './TwoFactorChallenge';
import { TwoFactorEnrollChallenge } from './TwoFactorEnrollChallenge';
import { TwoFactorRecoveryCodesChallenge } from './TwoFactorRecoveryCodesChallenge';
import { RecoveryCodesList } from './RecoveryCodesList';
import TwoFactorSetupBlock from './TwoFactorSetupBlock';

const wrap = (ui: React.ReactElement) =>
	render(
		<I18nProvider config={{ resources: { '2fa': { en } }, defaultLocale: 'en' }}>
			<ToastProvider>{ui}</ToastProvider>
		</I18nProvider>,
	);
const field = (label: string) => screen.getByLabelText(new RegExp(label)) as HTMLInputElement;
const describedText = (el: Element) =>
	(el.getAttribute('aria-describedby') ?? '')
		.split(' ')
		.map((id) => document.getElementById(id)?.textContent ?? '')
		.join(' ');

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

describe('sign-in code step', () => {
	const props = () => ({ onSubmit: vi.fn(async () => {}), onCancel: vi.fn() });

	it('accepts a pasted code with a space', () => {
		const p = props();
		wrap(<TwoFactorChallenge {...p} />);
		fireEvent.change(field('Authentication code'), {
			target: { value: '123 456' },
		});
		fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
		expect(p.onSubmit).toHaveBeenCalledWith({ code: '123456' });
	});

	it('explains an incomplete code at the field, without sending it', () => {
		const p = props();
		wrap(<TwoFactorChallenge {...p} />);
		const input = field('Authentication code');
		fireEvent.change(input, { target: { value: '123' } });
		fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
		expect(p.onSubmit).not.toHaveBeenCalled();
		expect(input.getAttribute('aria-invalid')).toBe('true');
		expect(describedText(input)).toContain(en['challenge.code_incomplete']);
		expect(document.activeElement).toBe(input);
	});

	it('moves the focus to the recovery-code field when switching', () => {
		wrap(<TwoFactorChallenge {...props()} data={{ recovery: true }} />);
		fireEvent.click(screen.getByRole('button', { name: en['challenge.use_recovery'] }));
		expect(document.activeElement).toBe(field('Recovery code'));
	});

	it('offers no recovery code in the step-up dialog (rendered without data: recovery codes are refused there)', () => {
		wrap(<TwoFactorChallenge {...props()} />);
		expect(screen.queryByRole('button', { name: en['challenge.use_recovery'] })).toBeNull();
		expect(field('Authentication code')).toBeTruthy();
	});

	it('shows a refused code at the field and focuses it, until the user types', () => {
		const p = props();
		const { rerender } = wrap(<TwoFactorChallenge {...p} />);
		rerender(
			<I18nProvider config={{ resources: { '2fa': { en } }, defaultLocale: 'en' }}>
				<ToastProvider>
					<TwoFactorChallenge {...p} error="That code is not right." />
				</ToastProvider>
			</I18nProvider>,
		);
		const input = field('Authentication code');
		expect(describedText(input)).toContain('That code is not right.');
		expect(document.activeElement).toBe(input);
		fireEvent.change(input, { target: { value: '1' } });
		expect(screen.queryByText('That code is not right.')).toBeNull();
	});
});

describe('a sign-in step that is over', () => {
	const expired = 'This sign-in step has expired. Go back and sign in again.';

	it.each([
		['code step', TwoFactorChallenge],
		['set-up step', TwoFactorEnrollChallenge],
		['recovery codes step', TwoFactorRecoveryCodesChallenge],
	] as const)('the %s shows the reason and focuses Back to sign in', (_name, Step) => {
		const onCancel = vi.fn();
		wrap(
			<Step
				data={{ recoveryCodes: ['7k2m-9qpx-c4ht-b8rw'] }}
				onSubmit={vi.fn(async () => {})}
				onCancel={onCancel}
				error={expired}
				errorCode="challenge_expired"
			/>,
		);
		expect(screen.getByRole('alert').textContent).toContain(expired);
		const back = screen.getByRole('button', { name: 'Back to sign in' });
		expect(document.activeElement).toBe(back);
		expect(screen.queryByRole('textbox')).toBeNull();
		fireEvent.click(back);
		expect(onCancel).toHaveBeenCalled();
	});

	it('keeps a wrong-answer error at the field', () => {
		wrap(
			<TwoFactorChallenge
				onSubmit={vi.fn(async () => {})}
				onCancel={vi.fn()}
				error="Verification failed. Check what you entered and try again."
				errorCode="unauthorized"
			/>,
		);
		const input = field('Authentication code');
		expect(input.getAttribute('aria-invalid')).toBe('true');
		expect(describedText(input).startsWith('Verification failed')).toBe(true);
	});
});

describe('sign-in set-up step', () => {
	const data = {
		secret: 'JBSWY3DPEHPK3PXP',
		otpauthUrl: 'otpauth://totp/x?secret=JBSWY3DPEHPK3PXP',
		qrDataUrl: 'data:image/png;base64,AA',
	};

	it('starts at its heading, links to the app, and shows the key in groups of four', () => {
		wrap(<TwoFactorEnrollChallenge data={data} onSubmit={vi.fn(async () => {})} onCancel={vi.fn()} />);
		const heading = screen.getByRole('heading', { name: en['enroll.heading'] });
		expect(document.activeElement).toBe(heading);
		expect(screen.getByRole('link', { name: en['key.open_app'] }).getAttribute('href')).toBe(data.otpauthUrl);
		expect(screen.getByText('JBSW Y3DP EHPK 3PXP')).toBeTruthy();
		expect(screen.queryByText(/recovery/i)).toBeNull();
	});

	it('sends the code', () => {
		const onSubmit = vi.fn(async () => {});
		wrap(<TwoFactorEnrollChallenge data={data} onSubmit={onSubmit} onCancel={vi.fn()} />);
		fireEvent.change(field('Code from your authenticator app'), {
			target: { value: '654321' },
		});
		fireEvent.click(screen.getByRole('button', { name: en['enroll.confirm_button'] }));
		expect(onSubmit).toHaveBeenCalledWith({ code: '654321' });
	});
});

describe('sign-in recovery codes step', () => {
	const codes = ['7k3m-x9qa-2hcd-vw4e', 'pq8r-t2v6-mn4b-zx9c'];

	it('needs the "saved" box before continuing', () => {
		const onSubmit = vi.fn(async () => {});
		wrap(<TwoFactorRecoveryCodesChallenge data={{ recoveryCodes: codes }} onSubmit={onSubmit} onCancel={vi.fn()} />);
		expect(document.activeElement).toBe(screen.getByRole('heading', { name: en['codes.heading'] }));
		expect(screen.getByText(codes[0])).toBeTruthy();

		fireEvent.click(screen.getByRole('button', { name: en['codes.continue'] }));
		expect(onSubmit).not.toHaveBeenCalled();
		const box = screen.getByRole('checkbox', { name: en['codes.saved_check'] });
		expect(document.activeElement).toBe(box);
		expect(describedText(box)).toContain(en['codes.saved_required']);

		fireEvent.click(box);
		fireEvent.click(screen.getByRole('button', { name: en['codes.continue'] }));
		expect(onSubmit).toHaveBeenCalledWith({ acknowledged: true });
	});
});

describe('sign-in recovery codes step, leaving', () => {
	it('offers Back to sign in, and shows a server error as a page error', () => {
		const onCancel = vi.fn();
		wrap(
			<TwoFactorRecoveryCodesChallenge
				data={{ recoveryCodes: ['7k2m-9qpx-c4ht-b8rw'] }}
				onSubmit={vi.fn(async () => {})}
				onCancel={onCancel}
				error="Something went wrong."
				errorCode="internal_error"
			/>,
		);
		expect(screen.getByRole('checkbox').getAttribute('aria-invalid')).toBeNull();
		expect(screen.getByRole('alert').textContent).toContain('Something went wrong.');
		fireEvent.click(screen.getByRole('button', { name: 'Back to sign in' }));
		expect(onCancel).toHaveBeenCalled();
	});
});

describe('recovery codes list', () => {
	it('is one column on narrow screens and never breaks a code', () => {
		wrap(<RecoveryCodesList codes={['7k2m-9qpx-c4ht-b8rw']} />);
		const list = screen.getByRole('list');
		expect(list.className).toContain('grid-cols-1');
		expect(list.className).toContain('sm:grid-cols-2');
		expect(screen.getByText('7k2m-9qpx-c4ht-b8rw').className).toContain('whitespace-nowrap');
	});

	it('announces a copy, and says so when copying fails', async () => {
		const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'));
		vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
		wrap(<RecoveryCodesList codes={['a', 'b']} />);
		// The list's own region (the toast region is the other one)
		const status = screen.getAllByRole('status').find((el) => !el.hasAttribute('aria-live'))!;
		await act(async () => fireEvent.click(screen.getByRole('button', { name: en['recovery.copy'] })));
		expect(writeText).toHaveBeenCalledWith('a\nb');
		expect(status.textContent).toBe(en['recovery.copied']);
		await act(async () => fireEvent.click(screen.getByRole('button', { name: en['recovery.copied'] })));
		expect(status.textContent).toBe(en['recovery.copy_failed']);
	});

	it('offers no copy button where the browser cannot copy', () => {
		vi.stubGlobal('navigator', { ...navigator, clipboard: undefined });
		wrap(<RecoveryCodesList codes={['a']} />);
		expect(screen.queryByRole('button', { name: en['recovery.copy'] })).toBeNull();
		expect(screen.getByRole('button', { name: en['recovery.download'] })).toBeTruthy();
	});
});

describe('settings page', () => {
	const BLOCK = { type: 'two-factor-setup' } as any;
	const respond = (status: number, body: unknown) =>
		vi.fn(
			async () =>
				new Response(JSON.stringify(body), {
					status,
					headers: { 'Content-Type': 'application/json' },
				}),
		);

	it('says the settings did not load when the status request fails, and nothing else', async () => {
		vi.stubGlobal('fetch', respond(500, { message: 'boom' }));
		wrap(<TwoFactorSetupBlock apiBaseUrl="/api" block={BLOCK} />);
		expect(await screen.findByText(en['setup.status_failed'], {}, { timeout: 3000 })).toBeTruthy();
		// Not the "off" state: someone with two-factor on must not read that it is off
		expect(screen.queryByText(en['setup.not_set_up'])).toBeNull();
		expect(screen.queryByRole('button', { name: en['setup.start_button'] })).toBeNull();
	});

	it("says something went wrong when the server can't be reached", async () => {
		let calls = 0;
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => {
				calls += 1;
				if (calls === 1)
					return new Response(JSON.stringify({ enabled: false, required: false }), {
						status: 200,
						headers: { 'Content-Type': 'application/json' },
					});
				throw new TypeError('Failed to fetch');
			}),
		);
		wrap(<TwoFactorSetupBlock apiBaseUrl="/api" block={BLOCK} />);
		fireEvent.click(await screen.findByRole('button', { name: en['setup.start_button'] }, { timeout: 3000 }));
		expect(await screen.findByText(en['setup.request_failed'], {}, { timeout: 3000 })).toBeTruthy();
		expect(screen.queryByText('Failed to fetch')).toBeNull();
	});

	it('warns when few recovery codes are left', async () => {
		vi.stubGlobal('fetch', respond(200, { enabled: true, required: false, recoveryCodesLeft: 1 }));
		wrap(<TwoFactorSetupBlock apiBaseUrl="/api" block={BLOCK} />);
		expect(await screen.findByText('You have 1 recovery code left.', {}, { timeout: 3000 })).toBeTruthy();
		expect(screen.getByText(en['recovery.low'])).toBeTruthy();
	});

	it('moves the focus to the set-up when it starts', async () => {
		const fetch = vi.fn(async (url: string) =>
			url.endsWith('/status')
				? new Response(JSON.stringify({ enabled: false }), { status: 200 })
				: new Response(
						JSON.stringify({
							secret: 'JBSWY3DPEHPK3PXP',
							otpauthUrl: 'otpauth://x',
							qrDataUrl: 'data:,',
						}),
						{
							status: 200,
						},
					),
		);
		vi.stubGlobal('fetch', fetch);
		wrap(<TwoFactorSetupBlock apiBaseUrl="/api" block={BLOCK} />);
		const start = await screen.findByRole('button', { name: en['setup.start_button'] }, { timeout: 3000 });
		await act(async () => fireEvent.click(start));
		expect(document.activeElement).toBe(screen.getByRole('heading', { name: en['setup.setup_heading'] }));
	});
});
