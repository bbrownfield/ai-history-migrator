# GitHub and Code-Signing Setup Guide

This guide walks you through connecting the AI History Migrator repo to GitHub,
enabling automated CI builds, publishing releases, and—when you are ready—
adding code-signing certificates so macOS and Windows show no warnings to users.

---

## 1. Create a GitHub account

Go to [github.com](https://github.com) and sign up for a free account if you
do not already have one. Choose a username — this will also become the GitHub
organisation/owner name used in `electron-builder.yml`.

---

## 2. Create the repository

1. Click the **+** icon (top-right) → **New repository**.
2. Set:
   - **Repository name:** `ai-history-migrator`
   - **Visibility:** Public (required for free GitHub Actions minutes on public repos)
   - Leave "Initialize this repository" unchecked — you already have local commits.
3. Click **Create repository**.

---

## 3. Connect your local repo and push

Run these commands from the repo root, substituting your GitHub username:

```bash
git remote add origin https://github.com/<your-username>/ai-history-migrator.git
git branch -M main
git push -u origin main
```

After the push, the GitHub Actions CI workflow (`.github/workflows/build.yml`)
will trigger automatically on the three platforms.

---

## 4. Create a GitHub personal access token for publishing

The release workflow needs a token with permission to upload assets to GitHub
Releases.

1. Go to **GitHub → Settings → Developer settings → Personal access tokens →
   Tokens (classic)**.
2. Click **Generate new token (classic)**.
3. Give it a name, e.g. `ai-history-migrator-release`.
4. Select the **`repo`** scope (full control of private repositories; needed
   even for public repos to publish release assets).
5. Click **Generate token** and copy the value immediately — it is shown only
   once.

---

## 5. Set GH_TOKEN as a GitHub Actions secret

1. In your repository on GitHub, go to **Settings → Secrets and variables →
   Actions**.
2. Click **New repository secret**.
3. Name: `GH_TOKEN`, Value: the token you copied above.
4. Click **Add secret**.

For manual local releases you can also export it in your shell:

```bash
export GH_TOKEN=<your-token>
npm run dist --workspace packages/app   # or dist:mac / dist:linux / dist:win
```

---

## 6. Update electron-builder.yml with your real GitHub username

Open `packages/app/electron-builder.yml` and replace `placeholder-owner` with
your actual GitHub username:

```yaml
publish:
  provider: github
  owner: your-actual-github-username   # <-- change this line
  repo: ai-history-migrator
```

After saving this change, the auto-update check will become active once you
publish a release with a higher version number. Until then `isUpdateConfigured`
returns `false` and the updater is silently skipped.

---

## 7. Make your first release

1. Bump the version in `packages/app/package.json` (e.g. `"version": "0.1.0"`).
2. Commit the change: `git commit -am "chore: bump version to 0.1.0"`.
3. Tag the commit: `git tag v0.1.0`.
4. Push the tag: `git push --tags`.

The release workflow (`.github/workflows/release.yml`) will trigger, build
installers for all three platforms, and publish them as a GitHub Release draft.

---

## 8. Apple Developer Program (Mac code-signing)

Without a Developer ID certificate, macOS users will see a Gatekeeper warning
when they open the app. To remove that warning:

1. Enrol in the **Apple Developer Program** at
   [developer.apple.com](https://developer.apple.com) ($99/year).
2. Once enrolled, open **Keychain Access** on your Mac and go to
   **Certificate Assistant → Request a Certificate from a Certificate Authority**.
3. In **Certificates, Identifiers & Profiles** on developer.apple.com, create a
   **Developer ID Application** certificate using the CSR you just generated.
4. Download and install the certificate into your login keychain.
5. Export the certificate as a `.p12` file:
   - In Keychain Access, right-click the certificate → **Export**.
   - Choose `.p12` format and set a strong password.
6. Base64-encode the `.p12`: `base64 -i certificate.p12 | pbcopy`
7. Add two GitHub Actions secrets:
   - `MAC_CERT_P12` — the base64-encoded `.p12`
   - `MAC_CERT_PASSWORD` — the password you chose

8. In `.github/workflows/release.yml`, uncomment:
   ```yaml
   CSC_LINK: ${{ secrets.MAC_CERT_P12 }}
   CSC_KEY_PASSWORD: ${{ secrets.MAC_CERT_PASSWORD }}
   ```

---

## 9. Enable notarization (required for macOS 10.15+)

After adding signing credentials, enable notarization in
`packages/app/electron-builder.yml`:

```yaml
mac:
  notarize:
    teamId: YOUR_APPLE_TEAM_ID   # 10-character string from developer.apple.com
```

You will also need to add your Apple ID and an app-specific password as secrets
(`APPLE_ID` and `APPLE_ID_PASSWORD`) and reference them in the workflow. See the
[electron-builder notarization docs](https://www.electron.build/configuration/mac#notarization)
for the full configuration.

---

## 10. Windows code-signing

Without a certificate, Windows SmartScreen will warn users that the app is from
an unknown publisher. To sign the installer:

1. Purchase a **Code Signing Certificate** from a certificate authority such as
   [DigiCert](https://www.digicert.com/code-signing/) or
   [Sectigo](https://sectigo.com/signing-certificates/code-signing).
   - For the highest SmartScreen trust, choose an **Extended Validation (EV)**
     certificate (requires a hardware token).
2. Export your certificate as a `.p12` file and base64-encode it.
3. Add two GitHub Actions secrets:
   - `WIN_CERT_P12` — base64-encoded `.p12`
   - `WIN_CERT_PASSWORD` — the certificate password
4. In `.github/workflows/release.yml`, uncomment:
   ```yaml
   WIN_CSC_LINK: ${{ secrets.WIN_CERT_P12 }}
   WIN_CSC_KEY_PASSWORD: ${{ secrets.WIN_CERT_PASSWORD }}
   ```

---

## Summary checklist

- [ ] GitHub account created
- [ ] `ai-history-migrator` repository created (public)
- [ ] `git remote add origin …` and first push done
- [ ] `GH_TOKEN` secret added to repository Actions secrets
- [ ] `placeholder-owner` replaced with real username in `electron-builder.yml`
- [ ] First version tag pushed (`v0.1.0`)
- [ ] *(optional)* Apple Developer Program enrolled
- [ ] *(optional)* Developer ID certificate exported and secrets added
- [ ] *(optional)* Notarization enabled in `electron-builder.yml`
- [ ] *(optional)* Windows code-signing certificate purchased and secrets added
