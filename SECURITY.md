# Security

## Supported versions

Only the latest release gets fixes.

## Reporting a problem

Please do not open a public issue for a security problem. Report it privately through GitHub's
"Report a vulnerability" button on the repository's Security tab
(https://github.com/megazron/zron-engine/security/advisories/new). I will reply within a week.

## What is in scope

- The engine runtime, the editor, the CLI and the built player.
- Text to Game: specs are data, never code. `validateSpec` must turn any input into a safe spec (closed lists,
  stripped markup, clamped numbers). A spec or a project file that makes the editor or a built game run code it
  should not, is a security bug.
- Project files: imported projects can contain user scripts by design (that is what a script is); a project that
  runs code before the user opens or plays it is a bug.

The on-device model downloads its weights from public pages on Hugging Face; nothing you type is sent anywhere.
