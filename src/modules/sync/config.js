// Deployment settings for Google Drive sync. Values here are public by design.
//
// GOOGLE_CLIENT_ID: an OAuth 2.0 "Web application" client ID from Google Cloud Console
// (APIs & Services → Credentials), with the Drive API enabled and the scope
// https://www.googleapis.com/auth/drive.appdata on its consent screen. Its "Authorized JavaScript
// origins" must list every origin the app is served from, e.g. https://katachi.concatn8.com and
// http://localhost:1234 for local testing. Leave it empty to hide Google Drive sync; backups and
// transfer links work either way.
export const GOOGLE_CLIENT_ID = "1055288958071-7um8jnfro7bp7em20g73b4i0ln61d02c.apps.googleusercontent.com";
