// Server catalog for the 2fa plugin. Namespace: `2fa`.
const en = {
	'page.label': 'Two-factor authentication',
	navGroup: 'Security',
	'error.auth_required': 'Sign in to change two-factor authentication.',
	'error.code_required': 'Enter a code.',
	'error.run_setup': 'Start the set-up again before turning two-factor on.',
	'error.invalid_code': 'That code is not right. Enter the code your authenticator app shows now.',
	'error.invalid_recovery_code': 'That recovery code is not right, or it was used already. Try another one.',
	'error.too_many_attempts': 'Too many wrong codes. Try again in {minutes, plural, one {# minute} other {# minutes}}.',
	'error.already_enabled':
		'Two-factor authentication is already on. Turn it off with a code before setting it up again.',
	'error.not_enabled': 'Two-factor authentication is off.',
	// Admin reset action on the user resource (resetAction)
	'reset.label': 'Reset two-factor',
	'reset.heading': 'Reset two-factor authentication',
	'reset.description':
		'This removes the user’s authenticator and recovery codes and signs them out everywhere. If two-factor is required, they set it up again at their next sign-in.',
	'reset.reason': 'Reason',
	'reset.reason_required': 'Give a reason for the reset.',
	'reset.not_allowed': 'You may not reset two-factor authentication for this user.',
	'reset.own': 'Turn off your own two-factor authentication on the Two-factor authentication page, with a code.',
	'reset.done': '{count, plural, =0 {No two-factor authentication to reset.} one {Two-factor authentication reset.} other {Two-factor authentication reset for # users.}}',
	// Front end
	// Sign-in code step
	'challenge.code_label': 'Authentication code',
	'challenge.hint': 'Enter the 6-digit code from your authenticator app.',
	'challenge.code_incomplete': 'Enter all 6 digits of the code.',
	'challenge.verify': 'Verify',
	'challenge.back': 'Back to sign in',
	'challenge.recovery_label': 'Recovery code',
	'challenge.recovery_hint':
		'Enter one of the recovery codes you saved when you set up two-factor authentication. Each code works once.',
	'challenge.recovery_incomplete': 'Enter all 16 characters of the recovery code.',
	'challenge.use_recovery': 'Use a recovery code instead',
	'challenge.use_app': 'Use the authenticator app instead',
	// Sign-in set-up step (required 2FA)
	'enroll.heading': 'Set up two-factor authentication',
	'enroll.explain':
		'Your account needs a second step to sign in: a code from an authenticator app on your phone. You have 30 minutes to finish.',
	'enroll.confirm_button': 'Confirm and continue',
	// Adding the account to an authenticator app (sign-in and settings)
	'key.step_scan':
		'Scan this QR code with an authenticator app, such as Google Authenticator or Microsoft Authenticator.',
	'key.qr_alt': 'QR code to scan with your authenticator app',
	'key.open_app': 'Open in an authenticator app on this device',
	'key.manual': 'Can’t scan the code? Enter this key in the app:',
	'key.copy': 'Copy key',
	'key.copied': 'Key copied',
	'key.copy_failed': 'Copying did not work. Select the key and copy it by hand.',
	'key.step_enter': 'Then enter the 6-digit code the app shows.',
	// Sign-in step that shows the recovery codes
	'codes.heading': 'Save your recovery codes',
	'codes.explain':
		'Two-factor authentication is on. If you lose your phone, each of these codes signs you in once. Save them now: after you continue, they are not shown again.',
	'codes.saved_check': 'I have saved my recovery codes somewhere safe',
	'codes.saved_required': 'Confirm that you saved your recovery codes.',
	'codes.continue': 'Continue',
	// Recovery codes
	'recovery.heading': 'Recovery codes',
	'recovery.explain':
		'Each code signs you in once if you lose your phone. Keep them somewhere safe, such as a password manager: they are shown only now.',
	'recovery.copy': 'Copy codes',
	'recovery.copied': 'Codes copied',
	'recovery.copy_failed': 'Copying did not work. Select the codes and copy them by hand.',
	'recovery.download': 'Download codes',
	'recovery.file_name': 'recovery-codes.txt',
	'recovery.file_heading': 'Two-factor recovery codes, made on {date}. Each code signs you in once.',
	'recovery.saved_button': 'I have saved these codes',
	'recovery.left':
		'{count, plural, =0 {You have no recovery codes left.} one {You have # recovery code left.} other {You have # recovery codes left.}}',
	'recovery.low': 'Generate new codes now, so you can still sign in if you lose your phone.',
	'recovery.regenerate_start': 'Generate new recovery codes',
	'recovery.regenerate_label': 'Code from your authenticator app',
	'recovery.regenerate_hint': 'Your old recovery codes stop working.',
	'recovery.regenerate_button': 'Generate new codes',
	'recovery.regenerated_toast': 'New recovery codes made. The old ones no longer work.',
	// Settings page
	'setup.request_failed': 'Something went wrong. Try again.',
	'setup.status_failed': 'Could not load your two-factor settings. Reload the page to try again.',
	'setup.enabled_toast': 'Two-factor authentication is on.',
	'setup.disabled_toast': 'Two-factor authentication is off.',
	'setup.heading': 'Two-factor authentication',
	'setup.subtitle': 'Sign in with your password and a code from an authenticator app on your phone.',
	'setup.active': 'Two-factor authentication is on for your account.',
	'setup.setup_heading': 'Set up your authenticator app',
	'setup.verify_label': 'Code from your authenticator app',
	'setup.enable_button': 'Turn on two-factor',
	'setup.cancel': 'Cancel',
	'setup.disable_heading': 'Turn off two-factor authentication',
	'setup.disable_label': 'Code from your authenticator app, or a recovery code',
	'setup.disable_hint':
		'Lost your phone? Sign in with a recovery code, turn two-factor off here with another one, then set it up again on your new phone. With no codes left, ask your administrator.',
	'setup.required_note':
		'Your account must use two-factor authentication: if you turn it off, you set it up again at your next sign-in.',
	'setup.disable_button': 'Turn off two-factor',
	'setup.not_set_up':
		'Two-factor authentication is off. When it is on, you enter a code from an authenticator app on your phone each time you sign in.',
	'setup.start_button': 'Set up two-factor authentication',
};

export default en;
