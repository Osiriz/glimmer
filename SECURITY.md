# Security

## Report a vulnerability

Please do not open a public issue. Use **Security › Report a vulnerability** on the GitHub page of this repository; the report is only visible to the maintainers. Helpful are the version (bottom of the settings dialog), whether it is the Windows app or the Docker variant, and the steps to reproduce it. Leave out real keys, tokens and addresses.

Glimmer is a spare-time project: you normally get an answer within 14 days, and there is no bounty.

## Supported versions

Only the newest version gets fixes.

## Known and intended

- **The configuration page of the Docker variant has one PIN for everybody.** Whoever knows it can change the settings, read the problem report and use the webpage source with the login that is saved in it. The page is meant for a network you trust: over plain `http` the PIN travels unencrypted, and someone in the network can keep everybody from signing in by entering wrong PINs ([docs/docker.md](docs/docker.md#security)). A way past the PIN, or a way to read a stored secret, to send it to another address, or to reach the page from another website is a vulnerability.
- **Plain `http://` addresses** of your own devices (Pi-hole, AdGuard Home, Uptime Kuma, Beszel, Unraid, LibreHardwareMonitor, Custom API) are allowed; a login then travels unencrypted over your network.
- **The Windows packages are not signed.**

How keys are stored and what each source sends: [docs/privacy.md](docs/privacy.md).
