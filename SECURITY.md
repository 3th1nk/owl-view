# Security Policy

owl-view renders untrusted document-derived JSON in the browser, so its
security posture is part of the design contract:

- Content is built exclusively with DOM APIs — the component never uses
  `innerHTML`/`insertAdjacentHTML`, so no markup-injection path exists.
- Link targets are protocol-filtered (`http`, `https`, `mailto` only);
  style values (colors, sizes) are validated against the IR contract before
  use; formulas are evaluated by a self-contained engine (no `eval`, no
  `Function`).
- Media binaries never live inside the IR: image refs are resolved to URLs
  the host page serves, with the same trust level as any `<img>` on your
  page.

## Supported versions

Only the latest minor of each release line receives security fixes.

| Version | Supported |
|---|---|
| 0.1.x | yes |

## Reporting a vulnerability

Use GitHub's private vulnerability reporting on this repository (Security
tab → Report a vulnerability) — please do not open a public issue. Include a
minimal IR document or page that reproduces the behavior.

Expect an acknowledgement within 7 days and a fix or a mitigation plan
within 30 days for confirmed issues; we will credit reporters by default
unless asked otherwise.
