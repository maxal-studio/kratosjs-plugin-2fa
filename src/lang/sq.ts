// Server catalog for the 2fa plugin (Albanian). Namespace: `2fa`.
const sq = {
	'page.label': 'Autentifikimi me dy faktorë',
	navGroup: 'Siguria',
	'error.auth_required': 'Hyni për të ndryshuar autentifikimin me dy faktorë.',
	'error.code_required': 'Shkruani një kod.',
	'error.run_setup': 'Filloni sërish konfigurimin para se të aktivizoni dy faktorët.',
	'error.invalid_code': 'Ky kod nuk është i saktë. Shkruani kodin që shfaq tani aplikacioni i autentifikimit.',
	'error.invalid_recovery_code': 'Ky kod rikuperimi nuk është i saktë, ose është përdorur. Provoni një tjetër.',
	'error.too_many_attempts':
		'Shumë kode të gabuara. Provoni përsëri pas {minutes, plural, one {# minute} other {# minutash}}.',
	'error.already_enabled':
		'Autentifikimi me dy faktorë është tashmë aktiv. Çaktivizojeni me një kod para se ta konfiguroni sërish.',
	'error.not_enabled': 'Autentifikimi me dy faktorë nuk është aktiv.',
	// Admin reset action on the user resource (resetAction)
	'reset.label': 'Rivendos dy faktorët',
	'reset.heading': 'Rivendosni autentifikimin me dy faktorë',
	'reset.description':
		'Kjo heq aplikacionin e autentifikimit dhe kodet e rikuperimit të përdoruesit dhe e nxjerr nga të gjitha hyrjet. Nëse dy faktorët janë të detyrueshëm, i konfiguron sërish në hyrjen e ardhshme.',
	'reset.reason': 'Arsyeja',
	'reset.reason_required': 'Jepni një arsye për rivendosjen.',
	'reset.not_allowed': 'Nuk mund të rivendosni autentifikimin me dy faktorë për këtë përdorues.',
	'reset.own': 'Çaktivizoni autentifikimin tuaj me dy faktorë te faqja Autentifikimi me dy faktorë, me një kod.',
	'reset.done': '{count, plural, =0 {Nuk ka autentifikim me dy faktorë për të rivendosur.} one {Autentifikimi me dy faktorë u rivendos.} other {Autentifikimi me dy faktorë u rivendos për # përdorues.}}',
	// Front end
	'challenge.code_label': 'Kodi i autentifikimit',
	'challenge.hint': 'Shkruani kodin 6-shifror nga aplikacioni juaj i autentifikimit.',
	'challenge.code_incomplete': 'Shkruani të 6 shifrat e kodit.',
	'challenge.verify': 'Verifiko',
	'challenge.back': 'Kthehu te hyrja',
	'challenge.recovery_label': 'Kodi i rikuperimit',
	'challenge.recovery_hint':
		'Shkruani një nga kodet e rikuperimit që ruajtët kur konfiguruat autentifikimin me dy faktorë. Çdo kod funksionon një herë.',
	'challenge.recovery_incomplete': 'Shkruani të 16 shenjat e kodit të rikuperimit.',
	'challenge.use_recovery': 'Përdorni një kod rikuperimi',
	'challenge.use_app': 'Përdorni aplikacionin e autentifikimit',
	// Konfigurimi gjatë hyrjes (2FA e detyrueshme)
	'enroll.heading': 'Konfiguroni autentifikimin me dy faktorë',
	'enroll.explain':
		'Llogaria juaj kërkon një hap të dytë për të hyrë: një kod nga një aplikacion autentifikimi në telefonin tuaj. Keni 30 minuta për ta përfunduar.',
	'enroll.confirm_button': 'Konfirmo dhe vazhdo',
	// Shtimi i llogarisë në aplikacionin e autentifikimit
	'key.step_scan':
		'Skanoni këtë kod QR me një aplikacion autentifikimi, si Google Authenticator ose Microsoft Authenticator.',
	'key.qr_alt': 'Kod QR për ta skanuar me aplikacionin e autentifikimit',
	'key.open_app': 'Hape në një aplikacion autentifikimi në këtë pajisje',
	'key.manual': 'Nuk mund ta skanoni kodin? Shkruani këtë çelës në aplikacion:',
	'key.copy': 'Kopjo çelësin',
	'key.copied': 'Çelësi u kopjua',
	'key.copy_failed': 'Kopjimi nuk funksionoi. Përzgjidhni çelësin dhe kopjojeni me dorë.',
	'key.step_enter': 'Pastaj shkruani kodin 6-shifror që shfaq aplikacioni.',
	// Hapi që shfaq kodet e rikuperimit
	'codes.heading': 'Ruani kodet e rikuperimit',
	'codes.explain':
		'Autentifikimi me dy faktorë është aktiv. Nëse humbisni telefonin, secili nga këto kode ju lejon të hyni një herë. Ruajini tani: pasi të vazhdoni, nuk shfaqen më.',
	'codes.saved_check': 'I kam ruajtur kodet e rikuperimit në një vend të sigurt',
	'codes.saved_required': 'Konfirmoni që i keni ruajtur kodet e rikuperimit.',
	'codes.continue': 'Vazhdo',
	// Kodet e rikuperimit
	'recovery.heading': 'Kodet e rikuperimit',
	'recovery.explain':
		'Secili kod ju lejon të hyni një herë nëse humbisni telefonin. Ruajini në një vend të sigurt, si një menaxher fjalëkalimesh: shfaqen vetëm tani.',
	'recovery.copy': 'Kopjo kodet',
	'recovery.copied': 'Kodet u kopjuan',
	'recovery.copy_failed': 'Kopjimi nuk funksionoi. Përzgjidhni kodet dhe kopjojini me dorë.',
	'recovery.download': 'Shkarko kodet',
	'recovery.file_name': 'kodet-e-rikuperimit.txt',
	'recovery.file_heading':
		'Kodet e rikuperimit për dy faktorët, krijuar më {date}. Secili kod ju lejon të hyni një herë.',
	'recovery.saved_button': 'I kam ruajtur këto kode',
	'recovery.left':
		'{count, plural, =0 {Nuk ju ka mbetur asnjë kod rikuperimi.} one {Ju ka mbetur # kod rikuperimi.} other {Ju kanë mbetur # kode rikuperimi.}}',
	'recovery.low': 'Krijoni kode të reja tani, që të mund të hyni edhe nëse humbisni telefonin.',
	'recovery.regenerate_start': 'Krijoni kode të reja rikuperimi',
	'recovery.regenerate_label': 'Kodi nga aplikacioni i autentifikimit',
	'recovery.regenerate_hint': 'Kodet e vjetra të rikuperimit nuk do të funksionojnë më.',
	'recovery.regenerate_button': 'Krijo kode të reja',
	'recovery.regenerated_toast': 'U krijuan kode të reja rikuperimi. Kodet e vjetra nuk funksionojnë më.',
	// Faqja e cilësimeve
	'setup.request_failed': 'Diçka shkoi keq. Provoni përsëri.',
	'setup.status_failed': 'Cilësimet e dy faktorëve nuk u ngarkuan. Ringarkoni faqen për të provuar përsëri.',
	'setup.enabled_toast': 'Autentifikimi me dy faktorë u aktivizua.',
	'setup.disabled_toast': 'Autentifikimi me dy faktorë u çaktivizua.',
	'setup.heading': 'Autentifikimi me dy faktorë',
	'setup.subtitle': 'Hyni me fjalëkalimin dhe një kod nga një aplikacion autentifikimi në telefonin tuaj.',
	'setup.active': 'Autentifikimi me dy faktorë është aktiv në llogarinë tuaj.',
	'setup.setup_heading': 'Konfiguroni aplikacionin e autentifikimit',
	'setup.verify_label': 'Kodi nga aplikacioni i autentifikimit',
	'setup.enable_button': 'Aktivizo dy faktorët',
	'setup.cancel': 'Anulo',
	'setup.disable_heading': 'Çaktivizoni autentifikimin me dy faktorë',
	'setup.disable_label': 'Kodi nga aplikacioni i autentifikimit, ose një kod rikuperimi',
	'setup.disable_hint':
		'Humbët telefonin? Hyni me një kod rikuperimi, çaktivizoni dy faktorët këtu me një tjetër, pastaj konfigurojini sërish në telefonin e ri. Nëse nuk ju kanë mbetur kode, kërkoni ndihmë nga administratori.',
	'setup.required_note':
		'Llogaria juaj duhet të përdorë autentifikimin me dy faktorë: nëse e çaktivizoni, do ta konfiguroni sërish në hyrjen e ardhshme.',
	'setup.disable_button': 'Çaktivizo dy faktorët',
	'setup.not_set_up':
		'Autentifikimi me dy faktorë nuk është aktiv. Kur është aktiv, shkruani një kod nga aplikacioni i autentifikimit në telefon sa herë që hyni.',
	'setup.start_button': 'Konfiguro autentifikimin me dy faktorë',
};

export default sq;
