# Keyboard shortcuts

Aligned with T3 Code's pinned user keybinding reference at revision e305ce735b1616446523182d6b9b661a346db173:
https://github.com/pingdotgg/t3code/blob/e305ce735b1616446523182d6b9b661a346db173/docs/user/keybindings.md

Mod means Ctrl on Windows/Linux and Cmd on macOS.

| Action | Shortcut |
| --- | --- |
| Open/close model picker | Mod+Shift+M |
| Step providers inside picker | Mod+Shift+Up/Down |
| Focus provider rail / return to picker search | Left / Right |
| Move through provider buttons | Up/Down |
| Inspect focused provider | Enter or Space |
| Close picker and restore trigger focus | Escape |
| Jump to first nine visible threads, desktop only | Mod+1 through Mod+9 |
| Send in default Enter mode | Enter |
| Insert newline | Shift+Enter |
| Send in configurable Mod+Enter mode | Mod+Enter |
| Toggle browser dictation recording | Mod+Shift+D |
| Discard recording or pending microphone permission | Escape |

Use the Send shortcut setting in the header to choose Enter or Mod+Enter; it is saved per browser/app profile. Keyboard send uses the same enabled-state, consent, idle, and delivery checks as clicking Send. Held Enter and IME composition do not submit. Plain Enter inserts a newline in Mod+Enter mode.

T3's queue/steer, send-and-next, new-thread launch, effort, permissions, workspace/branch, interrupt, and application settings shortcuts are not implemented because their actions are unsupported. Escape does not interrupt live work. Mod+Enter is not silently mapped to ordinary Send in default Enter mode because T3 gives it other semantics. Browser-reserved Mod+1..9 and Ctrl+Tab remain browser controls. Browser Find remains native; Harken does not claim T3's full-history search.

The existing slash shortcut for sidebar search remains as a Harken convenience. This is parity for supported operations, not a claim of complete T3 keyboard support.
