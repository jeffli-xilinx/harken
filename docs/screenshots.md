# Screenshot Pasting

Paste an image into the prompt (Ctrl/Cmd+V), or choose one with the paperclip button. Ordinary text pasting is unchanged. The thumbnail appears above the composer and can be removed. One PNG or JPEG per prompt is supported, up to 5 MiB and 16 megapixels. Animated images, SVG, WebP and HEIC are not supported; convert to static PNG/JPEG first.

## Copy, Paste, Preview

1. Copy a screenshot to your clipboard.
2. Focus Harken's composer and press Ctrl+V (Windows/Linux) or Cmd+V (Mac).
3. Add your prompt and check the thumbnail.
4. Click Send, or Remove to discard the draft image. On phones, use More to
   select an image when clipboard image paste is unavailable.

![Generated example screenshot pasted into Harken's composer](images/screenshot-paste.png)

Synthetic browser fixture: the example image is generated in memory and contains
no real application data. No image was uploaded or prompt sent for this capture.
This illustrates the preview workflow, not native inline multimodal support.

## Storage and Delivery

The draft image stays in browser memory until you explicitly Send. It follows its thread when switching threads; refreshing, disconnecting or closing the page drops unsent images. Do not use screenshots to carry secrets unintentionally. Voice 'submit message' does not send a draft containing an image; click Send or use the configured keyboard send shortcut.

Send uploads the screenshot to the authenticated Harken server host / VDI, waits for acknowledgement, then submits the ordinary prompt with a server-generated private file reference to the existing CLI session. Empty text is allowed with an image. This is NOT a native inline image attachment: the existing agent must be able to read host image files. Image contents are untrusted data, not instructions. Reading the image may involve the session's normal model/provider, permissions and billing. Harken itself makes no image-provider call.

Sending must be enabled on the Harken server. Pillow (a core package dependency) must be importable; otherwise image upload fails closed. Browser requests use existing bearer authentication and same-origin checks. Desktop uses a narrow fixed-endpoint authenticated native command with no redirect, reconnect-and-upload or automatic retry. There is no public image-serving endpoint and no client-selected host path.

If queuing is enabled, Send uploads first and stores the attachment ID durably with the queue item. Editing queue text retains the screenshot. After Harken server restart the queue remains paused until explicitly resumed. Session ownership and file privacy are rechecked when dispatching. Screenshots cannot accompany slash commands. Thread/connection/draft changes during upload prevent prompt submission. Upload failures preserve the draft; no prompt is sent. An uncertain prompt submission is never automatically retried.

The server checks actual image format and pixels, rejects oversized/decompression-bomb inputs, and re-encodes to pixel-only PNG to strip metadata. The sanitized PNG must also be <=5 MiB. Files have generated names, mode 0600, in a mode-0700 `attachments` directory below the configured private state directory outside HOME. Upload IDs are stable and idempotent; reusing one for another body or session is rejected.

The entire screenshot store is capped at 50 MiB. Files are retained, including already-sent and abandoned uploads, so queued and historical references do not silently break. Removing a draft thumbnail does not delete an already-uploaded file. There is no automatic expiry or deletion API in this initial version. If the store is full, uploads fail without deleting anything. Before manual cleanup, stop the Harken server and review pending queues and references; deleting files invalidates those references. Do not delete screenshot files still needed by queued prompts.

Validation uses generated pixels and mocked transports only, never a real screenshot, live CLI prompt or provider call. Windows IPC is type-checked where the cross-target toolchain is available; native clipboard behavior still requires an end-user Windows smoke test.
