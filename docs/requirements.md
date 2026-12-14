# Harken requirements

Status: Initial draft, 2026-12-14. This captures the discussion so far; it is not a complete specification. Confirmed requirements are separated from proposals and unresolved details.

## 1. Purpose

Harken is a lightweight graphical companion for existing Claude Code sessions running on a host. It provides another presentation of the same work, rather than requiring a separate coding environment or moving work out of the terminal.

The name reflects listening closely, especially understanding the user's speech and technical vocabulary.

## 2. Confirmed requirements

### R1. Existing-session access

- Work with existing Claude Code sessions running on a host.
- Do not require Herdr. A session running in a Herdr pane is one supported use case, not the defining dependency.
- Present the same underlying session, not a second agent or an independently copied conversation.
- Preserve the ability to work directly in the original terminal.

### R2. Graphical presentation

- Provide a graphical experience in the direction of T3 Code, rather than only embedding a raw terminal.
- Remain lightweight. The user found T3 Code too heavyweight; the specific causes and measurable resource budgets remain to be defined.
- Support a custom workflow rather than assuming Ovis's feature set is sufficient.
- Detailed layout, navigation, and code/diff features are not yet specified.

### R3. Voice input that works for the user

- Accommodate the user's accent without requiring them to change how they naturally speak.
- Handle technical jargon, acronyms, and context much better than the dictation tools they have tried.
- Evaluate accuracy on the user's actual technical voice prompts, not just generic speech benchmarks.
- Reduce the effort of turning spoken intent into a correct prompt.
- Do not claim perfect transcription: the user has not found any existing tool that transcribes their prompts with 100% accuracy.

### R4. Voice output

- Include read-back of agent responses.
- Manual versus automatic playback, voice selection, and playback controls remain to be specified.

### R5. Remote access

- Support access over a VPN to the host running the session.
- Account for browser microphone security requirements if a browser client is selected; a VPN alone does not make plain HTTP a secure browser context.
- A hosted relay is not a confirmed requirement.

## 3. Proposed behavior, not yet approved

### P1. Context-aware voice pipeline

- Provide relevant project vocabulary to the speech recognizer when supported.
- Use the selected session's context to propose corrections for ambiguous technical terms.
- Preserve the raw transcript separately from any context-assisted rewrite.
- Highlight proposed corrections and allow review before sending.
- Support fast corrections, including spelling a term or replacing a phrase without repeating the full prompt.
- Learn from accepted corrections, with vocabulary scoped appropriately to a project or user.

### P2. Protect intent

- Never silently reinterpret negations, numbers, paths, command flags, or action boundaries.
- Distinguish a faithful transcription from a suggested rewrite.
- Do not automatically submit a voice prompt merely because transcription has completed.
- Do not treat a fluent rewrite as proof that the user's meaning was preserved.

### P3. Session UI

- List available sessions and clearly identify their host, project, and live state where discoverable.
- Render structured conversation messages and tool activity.
- Offer terminal access or a clear fallback for interactions that cannot be represented safely in the GUI.
- Keep the GUI synchronized when the user interacts through the original terminal.

### P4. Read-back defaults

- Start with a read-aloud button on each final assistant response.
- Optionally read new final responses automatically for the selected session.
- Avoid speaking streamed fragments, tool logs, and code blocks by default.
- Provide stop and mute controls.

## 4. Integration questions to resolve

- Which hosts and operating systems must be supported initially?
- Is the first client a browser app, desktop app, mobile app, or a combination?
- How will Harken discover sessions and associate each live process or terminal with its transcript?
- What access is available for sessions launched outside Herdr, including plain terminals and other multiplexers?
- What is the input/control interface for an already-running session? Transcript access alone does not establish an interactive control channel.
- What happens after /clear, resume, compaction, terminal disconnect, or process restart?
- How are approvals and interactive questions represented without answering the wrong prompt?
- How should simultaneous terminal and GUI input behave?
- Are multiple hosts and multiple connected clients needed in the first release?
- What authentication and transport protections are required?
- May audio, transcripts, or project context be sent to cloud providers? Which providers are acceptable?
- What may be stored, where, and for how long? Include audio, transcripts, correction history, and credentials.
- Does 'lightweight' primarily mean low CPU/RAM, simple setup, minimal UI, minimal workflow disruption, or all of these?
- Which T3 Code features should be retained, and which made it feel heavyweight?
- Which additional requirements motivated building Harken instead of adopting Ovis?

## 5. Proposed validation before a full build

### Voice feasibility

- Assemble a consented sample set of the user's real technical prompts, with corrected reference text.
- Include acronyms, names, paths, flags, numbers, negations, and mixed technical language.
- Compare raw speech recognition with vocabulary hints and context-assisted correction.
- Measure correction time, editing effort, meaning-changing errors, and latency, not just fluent-looking output.
- Agree on acceptance thresholds after establishing the baseline.

### Same-session feasibility

- Attach to an existing session without starting a second agent.
- Observe terminal-originated messages in Harken and Harken-originated messages in the same session.
- Verify identity and behavior across session lifecycle changes.
- Demonstrate safe behavior for unsupported interactive states and simultaneous input.
- Verify VPN access and, if browser-based, microphone access under the chosen deployment method.

## 6. Not committed for the first release

- A replacement terminal multiplexer or agent runtime.
- A full IDE or a complete T3 Code clone.
- Support for agents other than Claude Code.
- Hosted relay infrastructure or public internet exposure.
- Fully hands-free operation or automatic voice-prompt submission.
- Any particular speech provider, frontend framework, or session bridge implementation.

## 7. Next requirements pass

Collect the remaining workflow requirements before choosing architecture or estimating implementation effort. Prioritize the user's actual pain points; do not assume that adding dictation and read-aloud to an existing UI is sufficient.
