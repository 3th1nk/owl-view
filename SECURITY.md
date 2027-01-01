# Security Policy

owl-view renders untrusted document-derived JSON in the browser, so its
security posture is part of the design contract:

- Content is built exclusively with DOM APIs — document-derived text never
  reaches `innerHTML`/`insertAdjacentHTML` (those are used only to clear
  containers and for static built-in SVG icons), so no markup-injection path
  exists.
- Link targets are protocol-filtered (`http`, `https`, `mailto` only);
  style values (colors, sizes) are validated against the IR contract before
  use; formulas are evaluated by a self-contained engine (no `eval`, no
  `Function`).
- Media binaries never live inside the IR: image refs are resolved to URLs
  the host page serves, with the same trust level as any `<img>` on your
  page.
- Original previews (`format` attribute and `owl-preview-manifest`): text
  originals (including Markdown/HTML/CSV) are shown as plain text via
  `textContent` and never rendered as markup; manifest/source URLs are
  restricted to `http(s):`/`blob:` (`javascript:`/`data:` URLs are dropped);
  images use `<img>` (SVG scripts do not execute in image context). PDF
  originals load in the browser's native viewer through a plain `<iframe>`:
  the host must ensure the `original` URL serves the declared document type
  and never untrusted HTML.
- Archive manifests (`owl-archive-manifest`), preview-manifest `attachments` and nested manifests (an entry or attachment `ir` URL may return another archive or preview manifest): entry paths and names are display labels only and are never mapped to the local filesystem; entry IDs stay opaque; every entry/attachment `ir`/`original` URL (alias `preview` for `ir`) is restricted to `http(s):`/`blob:` and resolved through the same preview/original pipelines
  above. The host owns archive access control and serves only URLs appropriate
  for the current user.

## Supported versions

Only the latest minor of each release line receives security fixes.

| Version | Supported |
|---|---|
| 0.2.x | yes |

## Reporting a vulnerability

Use GitHub's private vulnerability reporting on this repository (Security
tab → Report a vulnerability) — please do not open a public issue. Include a
minimal IR document or page that reproduces the behavior.

Expect an acknowledgement within 7 days and a fix or a mitigation plan
within 30 days for confirmed issues; we will credit reporters by default
unless asked otherwise.
