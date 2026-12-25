# Security

## Report a vulnerability

Please do not open a public issue. Use **Security › Report a vulnerability** on the GitHub page of this repository; the report is only visible to the maintainers. Helpful are the version (bottom of the settings dialog), whether it is the Windows app or the Docker variant, and the steps to reproduce it. Leave out real keys, tokens and addresses.

Glimmer is a spare-time project: you normally get an answer within 14 days, and there is no bounty.

## Supported versions

Only the newest version gets fixes.

## Known and intended

- **The configuration page of the Docker variant has no login.** Everyone who reaches its port can change the settings, read the problem report and use the webpage source with the login that is saved in it. It is meant for a network you trust ([docs/docker.md](docs/docker.md#security)). A way for someone to read a stored secret, to send it to another address, or to reach the page from another website is a vulnerability.
- **Plain `http://` addresses** of your own devices (Pi-hole, AdGuard Home, Uptime Kuma, Unraid, LibreHardwareMonitor, Custom API) are allowed; a login then travels unencrypted over your network.
- **The Windows packages are not signed.**

How keys are stored and what each source sends: [docs/privacy.md](docs/privacy.md).
