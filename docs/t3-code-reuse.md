# T3 Code reuse assessment

Initial read-only assessment, 2026-12-14. The assessment itself copied no upstream code and executed no upstream code. A subsequent user-authorized UI adaptation follows the selective-reuse recommendation; see ui/THIRD_PARTY_NOTICES for implemented attribution and exact scope. The assessment below describes the inspected upstream, not a claim that its entire UI was imported.

## Recommendation

Selective reuse, not a full fork or runtime replacement. T3's inspected provider adapters create/manage provider processes. Harken must attach to the same already-running terminal session; conversation resume is not live-process attachment. T3 does not resolve the currently identified safe-input blocker through these adapters.

Inspected upstream commit: e305ce735b1616446523182d6b9b661a346db173. Its server manifest reports 0.1.16; the locally installed t3 package reports 0.1.15. Findings refer to the pinned upstream, not a complete audit of the installed release.

All source paths below are relative to https://github.com/pingdotgg/t3code/tree/e305ce735b1616446523182d6b9b661a346db173 .

| Area | Inspected source | Reuse decision |
| --- | --- | --- |
| CLI/model picker | apps/web/src/components/chat/ProviderModelPicker.tsx; ProviderModelPicker.logic.ts | Best first candidate: isolate provider-lock/display behavior and small pure helpers. Full component depends on Effect atoms, composer scope, translations, server commands and provider-instance state. Not a drop-in widget. |
| Model/provider catalogs | apps/server/src/provider/ClaudeProvider.ts; CodexProvider.ts | Selectively extract pure normalization/display helpers after focused tests. Capability discovery can spawn CLI processes; do not import execution services just to populate a picker. Catalog entries do not prove the current TUI's active model or switching capability. |
| Claude runtime | apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts | Uses SDK query/process-group/session/resume machinery. Do not adopt as an existing-TUI attachment adapter. |
| Codex runtime | apps/server/src/provider/CodexProvider.ts | Spawns a child app-server and creates a client from it. Does not establish control of an already-running interactive Codex TUI. |
| Projects/threads | apps/web/src/components/Sidebar.tsx | Large application component tied to project/environment contracts, grouping/search/inbox state and drag-and-drop. Reuse interaction rules and isolated helpers, not its whole state model. GUI thread creation must not silently create a new agent. |
| Conversation Markdown | apps/web/src/components/ChatMarkdown.tsx | Coupled to routing, environment, media/files, PR links, settings and application commands. Keep marked + DOMPurify initially; extract individual missing behaviors only as needed. |
| SSH | apps/desktop/src/ssh/DesktopSshEnvironment.ts; packages/ssh/src/tunnel.ts | Existing SSH code includes remote Node detection and T3 installation/startup. Borrow narrowly scoped configuration/failure handling where useful, not automatic bootstrap or provider lifecycle. |
| Dependency cost | apps/web/package.json; apps/server/package.json; packages/provider-core/src/server/driver.ts | React alone is not the main obstacle. Unmodified components pull application state, contracts, Effect services, routing and commands. Full server reuse introduces another runtime/provider stack beside Rust/Python. No measured resource comparison was performed. |

## License

The inspected root LICENSE is MIT, copyright (c) 2026 T3 Tools Inc. Substantial copied or modified portions must retain the copyright and permission notice. Record the exact upstream SHA and source paths, retain a full license copy for vendored code, and check dependency/asset licenses separately. Root MIT is not a transitive-license audit or permission to imitate branding.

License source: https://github.com/pingdotgg/t3code/blob/e305ce735b1616446523182d6b9b661a346db173/LICENSE

## First implementation slice

1. Keep Harken's Tauri transport and same-session identity boundary authoritative.
2. Introduce a narrow picker model: CLI entries, model entries, verified current selection, provider-locked state, supported operations, and a capability-gated callback.
3. Extract T3's isolated lock/display behavior where it fits; retain attribution for copied code. Do not present selecting a CLI as replacing the current process.
4. Inspect a small set of pure catalog helpers and their tests before copying them. Do not freeze an upstream catalog and call it live discovery.
5. Reuse sidebar grouping/search behavior without adopting T3's agent-owning orchestration model.
6. Keep current Markdown and vanilla UI unless enough substantial, isolated widgets justify React. Do not add Effect/TanStack only to satisfy otherwise unsuitable component imports.

This is a scoped assessment, not proof that no attachment feature exists anywhere upstream. No existing-Herdr/TUI attachment interface was identified in the inspected provider and SSH paths. Codex discovery/transcript/control support remains to be implemented separately.
