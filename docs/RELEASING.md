# Releasing the desktop app

A pushed `v*` tag makes `.github/workflows/desktop.yml` build the app for macOS (Apple
Silicon and Intel) and Windows and check each installed copy (install, engine, launch, an
updater round trip, Windows' uninstall). Only if every check passes does its `release` job
publish two GitHub releases:

- `vX.Y.Z`, the release people read: the three installers (`FluoroStats_X.Y.Z_aarch64.dmg`,
  `FluoroStats_X.Y.Z_x64.dmg`, `FluoroStats_X.Y.Z_x64-setup.exe`) and `latest.json`.
- `updates-vX.Y.Z`, a pre-release: the files the app's updater downloads, which are the two
  macOS `.app.tar.gz` archives, every `.sig` and the Windows `-setup.exe`. They live apart
  so the release page lists only what a person needs.

Installed apps read `https://github.com/rsiegemit/fluorostats/releases/latest/download/latest.json`,
check the update's signature against the public key built into the app, and offer the
update. `latest.json` stays on `vX.Y.Z` because GitHub's "latest" is never a pre-release;
the download URLs inside it point at the `updates-vX.Y.Z` assets. (v0.10.0 predates the
split and lists the updater files on its own page.)

## Each release

1. Bump the same `X.Y.Z` in `pyproject.toml`, `src/fluorostats/__init__.py`,
   `desktop/package.json`, `desktop/src-tauri/Cargo.toml`, the `fluorostats-desktop` entry
   of `desktop/src-tauri/Cargo.lock`, and `CITATION.cff` (`version` and `date-released`).
   The app's version is `desktop/package.json`'s. `tests/test_gui_desktop.py` fails unless
   the first four agree; the lock file and `CITATION.cff` are not tested, so check them.
   On a machine with an NVIDIA GPU (CUDA 12) and `pip install ".[gpu]"`, run the GPU checks CI
   cannot, since its runners have no GPU and `--device auto` takes one where it finds it:
   `pytest tests/test_backend_gpu.py` (skipped without a GPU) and
   `python benchmarks/producers/b_gpu_agreement.py`. Release only when every row of
   `benchmarks/results/b_gpu_agreement.csv` still agrees, and raise the `gpu` extra's floors in
   `pyproject.toml` to the CuPy and cuCIM versions it ran on when they are newer.
2. Optionally run the workflow by hand first (Actions › Desktop app › Run workflow, on the
   release commit). It builds and checks everything the tag would but publishes nothing; the
   installers are kept as that run's artifacts for 14 days. A pull request touching
   `desktop/` or the workflow does the same.
3. Commit, then tag with the notes the app shows in its update sheet (the release page
   shows them too): `git tag -a vX.Y.Z -m "<what changed, for users>"` and
   `git push origin vX.Y.Z`. The workflow uses a `CHANGELOG.md` section whose `## ` heading
   contains the version instead, if that file is in the tag; here it is untracked, so the
   notes are the tag's message.
4. Watch the workflow. A failing check publishes nothing; fix, delete the tag
   (`git push --delete origin vX.Y.Z`), tag again. If the `release` job itself failed
   after creating a release, delete that release too, or the next run cannot create it:
   `gh release delete updates-vX.Y.Z --cleanup-tag --yes`, and `gh release delete vX.Y.Z --yes`
   if the main release exists.
5. Open the release page and check it lists only the three installers and `latest.json`,
   and that `updates-vX.Y.Z` is marked as a pre-release.

The tag must equal `v` + `desktop/package.json`'s version, or the release job stops.

## Secrets

Add these in the repository's Settings › Secrets and variables › Actions. The two
`TAURI_SIGNING_PRIVATE_KEY` secrets are already set. Each of the other groups switches its
signing on; without it that step is skipped and the build still passes, with the macOS app
signed ad hoc (Apple Silicon needs that to run it at all) and the Windows installer unsigned.
The README's first-launch steps for each platform exist because of that: remove a
platform's once its signing is in place (macOS needs the Developer ID and notarization).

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
