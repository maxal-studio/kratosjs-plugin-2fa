import { describe, expect, it } from 'vitest';
import { createI18n } from '@maxal_studio/kratosjs';
import en from './en';
import sq from './sq';

describe('2fa catalogs', () => {
	it('have the same keys in every language', () => {
		expect(Object.keys(sq).sort()).toEqual(Object.keys(en).sort());
	});

	const i18n = createI18n({ resources: { '2fa': { en, sq } }, defaultLocale: 'en' });
	const t = (key: string, params?: Record<string, unknown>, lng = 'en') =>
		i18n.t(`2fa:${key}`, { ...params, lng } as any);

	it('say how long to wait after too many wrong codes', () => {
		expect(t('error.too_many_attempts', { minutes: 15 })).toBe('Too many wrong codes. Try again in 15 minutes.');
		expect(t('error.too_many_attempts', { minutes: 1 })).toBe('Too many wrong codes. Try again in 1 minute.');
		expect(t('error.too_many_attempts', { minutes: 15 }, 'sq')).toContain('15');
	});

	it('say there are no recovery codes left at 0', () => {
		expect(t('recovery.left', { count: 0 })).toBe('You have no recovery codes left.');
		expect(t('recovery.left', { count: 1 })).toBe('You have 1 recovery code left.');
	});
});
