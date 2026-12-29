# Releasing

How a version of the app is made. A pushed tag `vX.Y.Z` starts [.github/workflows/release.yml](../.github/workflows/release.yml): it runs the checks,
builds the installer and the portable exe, and puts both with their checksums and the changelog entry into a **draft** on GitHub Releases. Nobody but the maintainers
sees a draft. It is tested by hand and then published by hand. There is no store, the app only points to a new version (D84), and the files are unsigned (see section 6).

## 1. Before the version

1. All changes are merged into `main`, the working tree is clean.
2. `npm run typecheck && npm run lint && npm run format:check && npm run test:coverage` pass (the CI runs the same).
   Then the mutation run, the one place it is part of the work (a "full test run" after a feature does not include it, see [testing.md](testing.md) section 2): `npm run test:release` (coverage run of the app, then StrykerJS over the app, then StrykerJS over the Docker variant `server/`, see [testing.md](testing.md) section 9). It fails below 95 % (D81); look at the new survivors in the `summary.md` it names (an interrupted run goes on with the same command), and for a file with real logic that you changed in this version, close the gaps that matter or note them. Do this before the tag (section 3), so a weak spot is found before the installer is made.
3. [CHANGELOG.md](../CHANGELOG.md): move the entries of `[Unreleased]` under a new heading `[X.Y.Z] - YYYY-MM-DD`. Describe what a user notices, not the refactorings.
4. Documentation: [sources.md](sources.md) and [troubleshooting.md](troubleshooting.md) match the change. `description` in `package.json` stays one short sentence without the sources: it is the tooltip of the shortcuts, and more than 260 characters break them.

## 2. Version number

Pre-1.0 the minor number grows with a new source or a visible feature, the patch number with fixes only.
Bump the version of both packages, the app and the server (a test fails when they differ), then commit as `chore(release): bump version to X.Y.Z`:

```
npm version X.Y.Z --no-git-tag-version
npm --prefix server version X.Y.Z --no-git-tag-version
```

The settings dialog shows this number, so the person who reports a problem names the right one.

Before a release that touches `server/` or the shared code it uses, run the checks in `server/` too (AGENTS.md).

## 3. Build the draft and check the package

Merge the version commit into `main` and wait until its CI is green. Then tag it (only when the maintainer asks for it; AGENTS.md: no commits or pushes without an instruction):

```
git tag vX.Y.Z
git push origin vX.Y.Z
```

The workflow stops when the tag does not match both `package.json` files or when the changelog has no entry for the version. Download the files **from the draft**, so that the files you test are the files people get
(`npm run dist` builds the same package locally, for a try before the tag):

1. Install the installer (`Glimmer-Setup-X.Y.Z.exe`) on a clean user profile or at least over the previous version, and start it from the start menu.
2. The shortcuts on the desktop and in the start menu have the icon of Glimmer. The window opens, the settings dialog shows version X.Y.Z, nothing is shown as an error in `%APPDATA%\Glimmer\logs\Glimmer.log`.
3. Check the fuses of the installed `Glimmer.exe` (section 6).
4. Existing settings and stored keys of the previous version still load (start the new version with the profile of the old one).
5. The Media Player card works from the packaged build (the native library is unpacked from the asar: `asarUnpack`).
6. The portable exe starts, too, and keeps its data next to itself.

The same tag puts the Docker image for amd64 and arm64 into the registry as `ghcr.io/osiriz/glimmer:X.Y.Z-draft` (D131). Test exactly this image on a Docker host with
the display, in `server/docker/` of the tagged version, with this line in `.env`:

```
GLIMMER_IMAGE=ghcr.io/osiriz/glimmer:X.Y.Z-draft
```

```sh
docker compose pull
docker compose up -d --no-build
```

**Only once, after the first image:** a new package is private. Open it on GitHub (profile › **Packages** › **glimmer** › **Package settings**) and change the visibility to
public; before that, a host has to log in with `docker login ghcr.io`. A public package cannot be made private again.

## 4. Hardware test (needs the display)

Run the guided hardware test from [testing.md](testing.md) section 7 (`scripts/cdp-hwtest.mjs`, against a dev build of the same commit (the packaged app has no test access) started with
`--remote-debugging-port=9222`) and note the result in the release notes. Then check by eye, with the real display:

- connect, disconnect (the screen goes off), quit (the screen goes off) and reconnect after unplugging the USB cable;
- every source you can reach on this day (cards render, an error is shown on the screen and not as a black display);
- resume after Windows sleep.

Sources that need a service you cannot reach on the release day (Unraid, Pi-hole, Discord, ...) are named in the notes as "not tested in this release".

## 5. Publish

1. Add the result of the hardware test and what was not tested to the notes of the draft.
2. Publish the draft on GitHub. From then on [releases/latest](https://github.com/Osiriz/glimmer/releases/latest), the link in the README, leads to it, and installed apps show the version within a day (D84).
3. [publish-image.yml](../.github/workflows/publish-image.yml) then gives the tested image the tags `X.Y.Z` and `latest`. Nothing is built again. It stops when there is no image of this commit.

**Something is wrong with the draft:** delete the draft and the tag (`git push --delete origin vX.Y.Z`, `git tag -d vX.Y.Z`), fix it on `main` and tag again. **A published version is never replaced:** the fix gets a new patch version.

## 6. What the Windows package is

```bash
npm run dist            # installer + portable
npm run dist:portable   # portable only
```

Output in `release/`: `Glimmer-Setup-X.Y.Z.exe` (installer with desktop and start menu shortcuts, selectable install folder), `Glimmer-Portable-X.Y.Z.exe` (portable) and
`win-unpacked/Glimmer.exe`.

- **Portable data folder:** see [user-guide.md](user-guide.md#the-portable-version).
- **App ID** `com.github.osiriz.glimmer` (`build.appId`): the installer recognizes an existing installation by it. Never change it after the first public release, or an update becomes a second installation.
- **Not code-signed.** Windows SmartScreen may show an "Unknown publisher" warning on first start ("Run anyway").
- **Electron fuses** (`build.electronFuses` in `package.json`) are applied while packaging:
  - `runAsNode`, `enableNodeOptionsEnvironmentVariable` and `enableNodeCliInspectArguments` are **off**, so the executable cannot be used as a Node interpreter or debugged with `--inspect`
    (`--remote-debugging-port` for the renderer still works).
  - `onlyLoadAppFromAsar` and `enableEmbeddedAsarIntegrityValidation` are **on**: a modified `app.asar` does not start.
  - `enableCookieEncryption` is **on**. This is one-way: turning it off later makes saved website logins unusable.
  - `grantFileProtocolExtraPrivileges` is **off**: the pages are loaded from `glimmer://` (D115). `dist/setupFrame` lies outside the archive (`asarUnpack`), because taking over the settings of 0.20.0 and older opens one page from `file://`.
  - Verify with `npx @electron/fuses read --app "release/win-unpacked/Glimmer.exe"`.
