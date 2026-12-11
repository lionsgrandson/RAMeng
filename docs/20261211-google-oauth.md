# Google OAuth staging configuration — December 11, 2026

The integration's authorization and token exchange use the origin of the actual request plus /api/google/callback. This is the expected behavior; do not hardcode production for the staging flow. Authorization state is now bound to the initiating callback URI to reject cross-environment completion. Existing state records lacking this field expire within ten minutes.

Register these exact Authorized redirect URIs for the OAuth web client used by the Worker:

- https://rameng-crm.rameng-crm-worker.workers.dev/api/google/callback
- https://staging-rameng-crm.rameng-crm-worker.workers.dev/api/google/callback

The staging origin is documented in docs/authentication-incident-2026-11-30.md and scripts/check-authentication-live.mjs. The production origin is documented in README.md.

Google Error 400 redirect_uri_mismatch indicates that the sent redirect_uri does not match an authorized redirect URI for that client. The repository derives the correct origin; the actual Cloud Console configuration is unverified. Compare the client ID and redirect URI shown in the existing integration settings and register only the exact callback(s) on the corresponding client. Do not add wildcards or change production credentials.

Worker Google Workspace authorization and Supabase Auth invitations/password reset are separate flows. If staging invitation/reset is needed, also allow the exact staging /?invite=1 redirect in Supabase Auth. Do not change remote settings without approval. Staging and production previews currently share bindings, as described in the authentication incident report.

Test: isolated mocked authorization for both origins and rejection of cross-origin completion; controlled live authorization is still required after configuration.
