# CLI model selection

Open the composer model picker. Harken loads modelPicker.options from the CLI's
user settings, then project settings and local project settings for the selected
session. It reads only model/label/description entries and replaces no settings.
No private catalog values are committed or sent to an external model-list API.

Only configured entries are shown: no hard-coded provider defaults or invented
catalog. A CLI may add built-in/account-specific choices not exposed in settings;
those cannot currently be enumerated. This is not guaranteed complete parity
with every CLI's /model menu.

Click a model while the session is idle with sending enabled. A dedicated model
operation validates membership in the current catalog and sends the exact
/model MODEL command through the coordinated, durable no-retry path. Arbitrary
/model text remains blocked in general sending and queues. No new agent starts.

The selection is requested, not immediately confirmed. The CLI may reject a
configured model due to account access, runtime overrides, or provider limits.
The picker keeps last-response model metadata separate. After the next assistant
response, its model ID is evidence of the model used for that response only.
No prompt is automatically sent to test a change, and uncertain requests are not
replayed. Associated queues are paused by a selection request; inspect the CLI
and explicitly Resume afterward. Managed settings, CLI launch flags, and extra
built-in/account-specific choices are not yet resolved. Model changes inherit the existing idle/identity checks and residual
terminal-draft races. Avoid terminal typing during changes.

Tests use synthetic catalogs and mocked CLI calls; live switching is untested.
Restart the updated server and refresh the UI to use the new API. Native desktop
requires an updated build with model_select IPC support.
