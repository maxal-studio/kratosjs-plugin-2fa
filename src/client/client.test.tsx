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
		fireEvent.change(field('Authentication code'), { target: { value: '123 456' } });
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
		wrap(<TwoFactorChallenge {...props()} />);
		fireEvent.click(screen.getByRole('button', { name: en['challenge.use_recovery'] }));
		expect(document.activeElement).toBe(field('Recovery code'));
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

describe('sign-in set-up step', () => {
	const data = { secret: 'JBSWY3DPEHPK3PXP', otpauthUrl: 'otpauth://totp/x?secret=JBSWY3DPEHPK3PXP', qrDataUrl: 'data:image/png;base64,AA' };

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
		fireEvent.change(field('Code from your authenticator app'), { target: { value: '654321' } });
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

describe('recovery codes list', () => {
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
		vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

	it('says the settings did not load when the status request fails', async () => {
		vi.stubGlobal('fetch', respond(500, { message: 'boom' }));
		wrap(<TwoFactorSetupBlock apiBaseUrl="/api" block={BLOCK} />);
		expect(await screen.findByText(en['setup.status_failed'], {}, { timeout: 3000 })).toBeTruthy();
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
				: new Response(JSON.stringify({ secret: 'JBSWY3DPEHPK3PXP', otpauthUrl: 'otpauth://x', qrDataUrl: 'data:,' }), {
						status: 200,
					}),
		);
		vi.stubGlobal('fetch', fetch);
		wrap(<TwoFactorSetupBlock apiBaseUrl="/api" block={BLOCK} />);
		const start = await screen.findByRole('button', { name: en['setup.start_button'] }, { timeout: 3000 });
		await act(async () => fireEvent.click(start));
		expect(document.activeElement).toBe(screen.getByRole('heading', { name: en['setup.setup_heading'] }));
	});
});
