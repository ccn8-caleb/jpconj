// Katachi's settings for the shared concatn8 modules (src/c8/, copied from
// ccn8-caleb/concatn8-modules). This file is Katachi's own: copying a new release of the
// modules never touches it. The fields a module reads are required.

export default {
	// localStorage keys: drive keeps its sign-in token as katachi_gdrive_token
	// (unchanged from before the modules).
	storagePrefix: "katachi",

	// drive/auth.js: an OAuth 2.0 "Web application" client ID from Google Cloud Console
	// (APIs & Services → Credentials), with the Drive API enabled and the scope
	// https://www.googleapis.com/auth/drive.appdata on its consent screen. Its "Authorized
	// JavaScript origins" must list every origin the app is served from, e.g.
	// https://katachi.concatn8.com and http://localhost:1234 for local testing. Public by
	// design. Leave it empty to hide Google Drive sync; backups and transfer links work
	// either way.
	drive: { clientId: "1055288958071-7um8jnfro7bp7em20g73b4i0ln61d02c.apps.googleusercontent.com" },
};
