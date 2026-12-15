// Server catalog for the 2fa plugin (Albanian). Namespace: `2fa`.
const sq = {
	'page.label': 'Autentifikim me 2 Faktorë',
	navGroup: 'Sistemi',
	'error.auth_required': 'Kërkohet autentifikim',
	'error.code_required': 'Kërkohet një kod verifikimi',
	'error.run_setup': 'Kryeni konfigurimin para se të aktivizoni 2FA',
	'error.invalid_code': 'Kod verifikimi i pavlefshëm',
	'error.too_many_attempts': 'Shumë kode të gabuara. Provoni përsëri pas 15 minutash.',
	'error.already_enabled': 'Autentifikimi me dy faktorë është tashmë aktiv. Çaktivizojeni me një kod aktual para se ta konfiguroni sërish.',
	// Front end
	'challenge.code_label': 'Kodi i autentifikimit',
	'challenge.hint': 'Shkruani kodin 6-shifror nga aplikacioni juaj i autentifikimit.',
	'challenge.verify': 'Verifiko',
	'challenge.back': 'Kthehu te hyrja',
	'setup.request_failed': 'Kërkesa dështoi',
	'setup.status_failed': 'Ngarkimi i statusit të dy-faktorëve dështoi',
	'setup.enabled_toast': 'Autentifikimi me dy faktorë u aktivizua',
	'setup.disabled_toast': 'Autentifikimi me dy faktorë u çaktivizua',
	'setup.heading': 'Autentifikimi me dy faktorë',
	'setup.subtitle': 'Shtoni një kod një-përdorimësh nga një aplikacion autentifikimi në hyrjen tuaj.',
	'setup.active': 'Autentifikimi me dy faktorë është aktiv në llogarinë tuaj.',
	'setup.disable_label': 'Shkruani një kod aktual për ta çaktivizuar',
	'setup.disable_button': 'Çaktivizo dy-faktorët',
	'setup.step_scan': 'Skanoni kodin QR me Google Authenticator (ose çdo aplikacion TOTP).',
	'setup.step_enter': 'Shkruani kodin 6-shifror që shfaqet për të konfirmuar.',
	'setup.qr_alt': 'Kodi QR i 2FA',
	'setup.manual_key': 'Ose shkruani këtë çelës manualisht:',
	'setup.verify_label': 'Kodi i verifikimit',
	'setup.enable_button': 'Aktivizo dy-faktorët',
	'setup.cancel': 'Anulo',
	'setup.not_set_up':
		"Autentifikimi me dy faktorë nuk është konfiguruar. Kur aktivizohet, do t'ju kërkohet një kod nga aplikacioni juaj i autentifikimit sa herë që hyni.",
	'setup.start_button': 'Konfiguro autentifikimin me dy faktorë',
};

export default sq;
