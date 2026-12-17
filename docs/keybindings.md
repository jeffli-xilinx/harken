# Keyboard shortcuts

Aligned with T3 Code's pinned user keybinding reference at revision e305ce735b1616446523182d6b9b661a346db173:
https://github.com/pingdotgg/t3code/blob/e305ce735b1616446523182d6b9b661a346db173/docs/user/keybindings.md

Mod means Ctrl on Windows/Linux and Cmd on macOS.

| Action | Shortcut |
| --- | --- |
| Open thread switcher (browser and desktop) | Mod+Shift+K |
| Open thread switcher (desktop only) | Mod+K |
| Recent threads (desktop only) | Ctrl+Tab / Ctrl+Shift+Tab |
| Recent threads (browser and desktop alternative) | Alt+Q / Alt+Shift+Q |
| Choose / cancel recent thread | Release Ctrl/Alt or Enter / Escape |
| Navigate / choose in thread switcher | Up/Down / Enter |
| Cancel thread switcher and restore focus | Escape or backdrop click |
| Open/close model picker | Mod+Shift+M |
| Step providers inside picker | Mod+Shift+Up/Down |
| Focus provider rail / return to picker search | Left / Right |
| Move through provider buttons | Up/Down |
| Inspect focused provider | Enter or Space |
| Close picker and restore trigger focus | Escape |
| Jump to first nine visible threads | Mod+1 through Mod+9; Alt+1 through Alt+9 fallback |
| Send in default Enter mode | Enter |
| Insert newline | Shift+Enter |
| Send in configurable Mod+Enter mode | Mod+Enter |
| Toggle browser dictation recording | Mod+Shift+D |
| Discard recording or pending microphone permission | Escape |

Use the Send shortcut setting in the header to choose Enter or Mod+Enter; it is saved per browser/app profile. Keyboard send uses the same enabled-state, consent, idle, and delivery checks as clicking Send. Held Enter and IME composition do not submit. Plain Enter inserts a newline in Mod+Enter mode.

T3's queue/steer, send-and-next, new-thread launch, effort, permissions, workspace/branch, interrupt, and application settings shortcuts are not implemented because their actions are unsupported. Escape does not interrupt live work. Mod+Enter is not silently mapped to ordinary Send in default Enter mode because T3 gives it other semantics. Harken handles Mod+1..9 when the client delivers the event, but Chrome/Safari may reserve it for browser tabs. Use Alt+1..9 if intercepted, or the desktop app. Ctrl+Tab remains a browser control on the web; use Alt+Q for recent threads. Browser Find remains native; Harken does not claim T3's full-history search.

![Synthetic thread-number search in the browser switcher](images/thread-switcher.png)

Synthetic browser fixture: type a number or search by thread/project/server.
No real session names are shown.

## Recent threads

Matches T3's recent-thread interaction: a quick Ctrl+Tab in desktop returns to
the previously visited thread. Hold Ctrl and press Tab again to cycle through
most-recently-used threads; Ctrl+Shift+Tab reverses direction. Release Ctrl to
switch, Enter to choose, or Escape to cancel. Ctrl is literal on macOS too, not
Cmd. Browsers reserve Ctrl+Tab, so Harken leaves it alone there. Alt+Q and
Alt+Shift+Q provide the same held-modifier interaction in browser and desktop
when delivered by the OS/browser.

Recency is per connected endpoint for the current page lifetime, independent of
sidebar filters and order. Only visited threads appear. Highlighting does not
navigate or change recency; polling does not reorder an open list. Commit checks
the exact live ID and connection generation; a disappeared thread is never
replaced by a different row. Selection preserves drafts and focuses the composer.
Other dialogs and the model picker retain their keys. Losing window focus cancels
the switch. These interactions are covered by browser/mocked-native tests; real
Windows WebView shortcut delivery still needs runtime validation in a rebuilt app.

## Searchable thread switcher

The search icon beside Settings also opens the thread switcher. It searches titles, projects, and servers from the currently rendered sidebar (including sidebar filters). Numbers are frozen at opening, so polling cannot change what a number selects. A digits-only query selects only that exact sidebar number, including numbers above 9; zero and out-of-range numbers have no results, even if titles contain those digits. Use text to search digit-bearing titles. A disappeared identity is never replaced silently; close and reopen to refresh. Opening/canceling does not stop hands-free; choosing uses normal thread selection.

Unlike T3's Mod+K binding, browser Harken deliberately leaves Mod+K native because Chrome reserves it for the address/search bar. Desktop supports both Mod+K and Mod+Shift+K. Shortcuts work only when delivered by the browser/OS; use the search icon otherwise. Other open dialogs are not hijacked.

Reorder threads with the narrow drag handle at the left of each row, or open its `...` menu and choose Move up / Move down. The menu works with touch, Enter/Space, arrow keys, and Escape; touch users can use these explicit moves instead of dragging. Dragging uses a movement threshold and captures only the handle, leaving ordinary row scrolling alone. Polls do not rebuild the sidebar while a drag or menu is active. If the filter, selected thread, host, or visible identities change during a move, the move is canceled rather than reinterpreted.

Order is saved in this browser/app profile for each browser host (including port) or connected desktop SSH target. Newly discovered threads append; temporarily absent IDs retain their saved position. Filtered moves reorder only visible slots, leaving hidden threads in place. Sidebar numbers and Mod/Alt+1..9 follow visual order; an already-open switcher keeps its frozen number mapping. Storage-blocked profiles keep order only until reload.

The existing slash shortcut for sidebar search remains as a Harken convenience. This is parity for supported operations, not a claim of complete T3 keyboard support.
