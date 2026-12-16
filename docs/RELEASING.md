# Releasing the desktop app

A pushed `v*` tag makes `.github/workflows/desktop.yml` build the app for macOS (Apple
Silicon and Intel) and Windows, check each installed copy (install, engine, launch, an
updater round trip, Windows' uninstall), and only then publish a GitHub Release holding the
installers, the updater's archives with their `.sig` files, and `latest.json`. Installed
apps read `latest.json` from the newest release and offer the update.

## Each release

1. Bump the version in `desktop/package.json`, `desktop/src-tauri/Cargo.toml`,
   `pyproject.toml` and `src/fluorostats/__init__.py` (the same `X.Y.Z` in all four;
   `tests/test_gui_desktop.py` fails otherwise). The app's version is `desktop/package.json`'s.
2. Write the release's section in `CHANGELOG.md`, headed `## [X.Y.Z]`.
3. Commit, then tag with the notes the app shows in its update sheet:
   `git tag -a vX.Y.Z -m "<what changed, for users>"` and `git push origin vX.Y.Z`.
   The notes are `CHANGELOG.md`'s section for the version when the tag holds that file; it is
   kept out of the public repository, so in practice they are the tag's message.
4. Watch the workflow. A failing check publishes nothing; fix, delete the tag
   (`git push --delete origin vX.Y.Z`), tag again.

The tag must equal `v` + `desktop/package.json`'s version, or the release job stops.

## Secrets

Add these in the repository's Settings › Secrets and variables › Actions. Each group
switches its signing on; without it that step is skipped and the build still passes.

| Secret | What |
| --- | --- |
| `TAURI_SIGNING_PRIVATE_KEY` | The updater key: the contents of `fluorostats-updater.key`. **Required for a release**: without it there are no updater archives and the release job refuses to publish. |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Its password (`fluorostats-updater.key.password`). |
| `APPLE_CERTIFICATE` | The Developer ID Application certificate as a base64 `.p12` (`base64 -i cert.p12`). |
| `APPLE_CERTIFICATE_PASSWORD` | The `.p12`'s export password. |
| `APPLE_SIGNING_IDENTITY` | `Developer ID Application: <name> (<team id>)`. |
| `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | Notarization: the Apple ID, an app-specific password for it, the team id. |
| `WINDOWS_CERTIFICATE` | A code-signing certificate as a base64 `.pfx`. |
| `WINDOWS_CERTIFICATE_PASSWORD` | The `.pfx`'s password. |

The updater key pair lives outside the repository, with the owner's private documents. Its
public half is `plugins.updater.pubkey` in `desktop/src-tauri/tauri.conf.json`. Losing the
private key means installed apps can never be updated again: they accept only updates it
signed. Rotating it takes one release signed with the old key whose app carries the new
public key.
