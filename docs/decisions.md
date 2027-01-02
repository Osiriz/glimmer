# Decisions

Each entry: decision, why (as stated in the code, comments or README), alternatives where they are named, consequences.
Entries without a source in the repository are not listed. The entries say how things were on their date: a later entry can replace an earlier one. Until 2026-12-22 the project was the folder `ts-turing-screen/` of a clone of the Python project; "the repository root" in older entries means that one.

The Docker variant (D62 to D70) was built after a plan that is no longer part of the repository. Its phases, section numbers and codes such as E1 or F11 are still named in these entries; the decision and its reason are always in the entry itself.

## Contents

- [D1. Bundle main and preload with esbuild](#d1-bundle-main-and-preload-with-esbuild)
- [D2. Zod as the single source of truth for external data](#d2-zod-as-the-single-source-of-truth-for-external-data)
- [D3. Native `WebContentsView` instead of `<webview>`](#d3-native-webcontentsview-instead-of-webview)
- [D4. Pixel diff + frame-dropping send loop](#d4-pixel-diff--frame-dropping-send-loop)
- [D5. Fixed 115200 baud](#d5-fixed-115200-baud)
- [D6. Protocol and conversion as 1:1 ports of the Python reference, verified by parity](#d6-protocol-and-conversion-as-11-ports-of-the-python-reference-verified-by-parity)
- [D7. Device matching by serial number before VID/PID](#d7-device-matching-by-serial-number-before-vidpid)
- [D8. Reconnect only with already granted ports; hardware reset at most once per loss](#d8-reconnect-only-with-already-granted-ports-hardware-reset-at-most-once-per-loss)
- [D9. Brightness hard-capped at 60 % (was 70 %)](#d9-brightness-hard-capped-at-60--was-70-)
- [D10. Disable Chromium disk caches](#d10-disable-chromium-disk-caches)
- [D11. Run permanently, also when hidden: tray ghost window](#d11-run-permanently-also-when-hidden-tray-ghost-window)
- [D12. Security hardening of the Electron app](#d12-security-hardening-of-the-electron-app)
- [D13. Secrets only in the main process, OS-encrypted, never readable back](#d13-secrets-only-in-the-main-process-os-encrypted-never-readable-back)
- [D14. Content sources as isolated HTML templates](#d14-content-sources-as-isolated-html-templates)
- [D15. Steam: official Web API with the user's own key](#d15-steam-official-web-api-with-the-users-own-key)
- [D16. Claude usage: unofficial endpoint, token from Claude Code's credentials file](#d16-claude-usage-unofficial-endpoint-token-from-claude-codes-credentials-file)
- [D17. Message cards carry a stable `reason` code (2026-12-05)](#d17-message-cards-carry-a-stable-reason-code-2026-12-05)
- [D18. Test scope: logic at 100 %, wiring excluded on purpose](#d18-test-scope-logic-at-100--wiring-excluded-on-purpose)
- [D19. Mandatory JSDoc on exports](#d19-mandatory-jsdoc-on-exports)
- [D20. Decisions of 2026-12-05](#d20-decisions-of-2026-12-05)
- [D21. Unraid: official GraphQL API with the user's own VIEWER key, LAN-first (2026-12-05)](#d21-unraid-official-graphql-api-with-the-users-own-viewer-key-lan-first-2026-12-05)
- [D22. Network policy for a user-supplied server URL (2026-12-05)](#d22-network-policy-for-a-user-supplied-server-url-2026-12-05)
- [D23. Weather: keyless Open-Meteo forecast, polled every 30 minutes (2026-12-06)](#d23-weather-keyless-open-meteo-forecast-polled-every-30-minutes-2026-12-06)
- [D24. Weather: place search via the Open-Meteo Geocoding API (2026-12-06)](#d24-weather-place-search-via-the-open-meteo-geocoding-api-2026-12-06)
- [D25. Content Source Switcher: rotation that respects rate limits and the slow display link (2026-12-06)](#d25-content-source-switcher-rotation-that-respects-rate-limits-and-the-slow-display-link-2026-12-06)
- [D26. Drained writes and tile rectangles for the display link, no wait after a transfer (2026-12-06)](#d26-drained-writes-and-tile-rectangles-for-the-display-link-no-wait-after-a-transfer-2026-12-06)
- [D27. `main.ts` is only a composition root (2026-12-06)](#d27-maints-is-only-a-composition-root-2026-12-06)
- [D28. Template sources as a table in the renderer, `connect()` in small steps, coverage by default (2026-12-06)](#d28-template-sources-as-a-table-in-the-renderer-connect-in-small-steps-coverage-by-default-2026-12-06)
- [D29. One shared IPC for the template sources (2026-12-06)](#d29-one-shared-ipc-for-the-template-sources-2026-12-06)
- [D30. Shared renderer flows for the template sources (2026-12-06)](#d30-shared-renderer-flows-for-the-template-sources-2026-12-06)
- [D32. RSS feeds: a list of feeds, merged newest first, an own small feed reader, a check before an address is saved (2026-12-07)](#d32-rss-feeds-a-list-of-feeds-merged-newest-first-an-own-small-feed-reader-a-check-before-an-address-is-saved-2026-12-07)
- [D31. LibreHardwareMonitor: `data.json` from the user's own LHM web server, optional Basic Auth, waits for the API (2026-12-07)](#d31-librehardwaremonitor-datajson-from-the-users-own-lhm-web-server-optional-basic-auth-waits-for-the-api-2026-12-07)
- [D33. Never let Chromium treat a covered or unfocused window as hidden (2026-12-09)](#d33-never-let-chromium-treat-a-covered-or-unfocused-window-as-hidden-2026-12-09)
- [D34. Discord: the user's own bot on the official gateway, one server instead of a friends list (2026-12-09)](#d34-discord-the-users-own-bot-on-the-official-gateway-one-server-instead-of-a-friends-list-2026-12-09)
- [D35. Pi-hole: v6 REST API with one reused session, own password, English card after the mockup (2026-12-10)](#d35-pi-hole-v6-rest-api-with-one-reused-session-own-password-english-card-after-the-mockup-2026-12-10)
- [D36. Media Player: Windows SMTC through a native library in a worker thread (2026-12-10)](#d36-media-player-windows-smtc-through-a-native-library-in-a-worker-thread-2026-12-10)
- [D37. Clock replaces the test pattern as the default content; two colour sliders (2026-12-10)](#d37-clock-replaces-the-test-pattern-as-the-default-content-two-colour-sliders-2026-12-10)
- [D38. App window in the look of the Clock; two colour sliders in the settings (2026-12-11)](#d38-app-window-in-the-look-of-the-clock-two-colour-sliders-in-the-settings-2026-12-11)
- [D39. OpenRouter: usage statistics through a management key, three small requests every 5 minutes (2026-12-11)](#d39-openrouter-usage-statistics-through-a-management-key-three-small-requests-every-5-minutes-2026-12-11)
- [D40. Windows colours for the app, source cards follow the app colours (2026-12-11)](#d40-windows-colours-for-the-app-source-cards-follow-the-app-colours-2026-12-11)
- [D41. LHM and RSS get a secondary colour and a soft gradient like the Clock (2026-12-11)](#d41-lhm-and-rss-get-a-secondary-colour-and-a-soft-gradient-like-the-clock-2026-12-11)
- [D42. New default app colours: blue and light blue (2026-12-11, superseded by D44)](#d42-new-default-app-colours-blue-and-light-blue-2026-12-11-superseded-by-d44)
- [D43. Colour gradients on the LHM bars (2026-12-11)](#d43-colour-gradients-on-the-lhm-bars-2026-12-11)
- [D44. Default app colours: green and light blue, the colours of the logo (2026-12-11)](#d44-default-app-colours-green-and-light-blue-the-colours-of-the-logo-2026-12-11)
- [D45. Optional software rendering to save memory, chosen in the settings (2026-12-11)](#d45-optional-software-rendering-to-save-memory-chosen-in-the-settings-2026-12-11)
- [D46. Media Player priority: the card takes the display while media plays (2026-12-11)](#d46-media-player-priority-the-card-takes-the-display-while-media-plays-2026-12-11)
- [D47. A view that is created while the window is minimized gets no picture: wake the window invisibly (2026-12-11)](#d47-a-view-that-is-created-while-the-window-is-minimized-gets-no-picture-wake-the-window-invisibly-2026-12-11)
- [D48. Mutation testing with StrykerJS, run by hand (2026-12-12)](#d48-mutation-testing-with-strykerjs-run-by-hand-2026-12-12)
- [D49. The display size is a value, read through `initSize()`, not a constant (2026-12-12)](#d49-the-display-size-is-a-value-read-through-initsize-not-a-constant-2026-12-12)
- [D50. Simulated displays in the port dropdown, for developers (2026-12-12)](#d50-simulated-displays-in-the-port-dropdown-for-developers-2026-12-12)
- [D51. Card views lay out at the display size, shown smaller (2026-12-12)](#d51-card-views-lay-out-at-the-display-size-shown-smaller-2026-12-12)
- [D52. The window fits the display: the preview is 1:1 up to 800 px, the 7" at half size (2026-12-14)](#d52-the-window-fits-the-display-the-preview-is-11-up-to-800-px-the-7-at-half-size-2026-12-14)
- [D53. The cards render offscreen at the display size (2026-12-15)](#d53-the-cards-render-offscreen-at-the-display-size-2026-12-15)
- [D54. The website renders offscreen at the display size; it is set up in a window of its own (2026-12-15)](#d54-the-website-renders-offscreen-at-the-display-size-it-is-set-up-in-a-window-of-its-own-2026-12-15)
- [D55. The setup window scrolls the page like a picture in a frame (2026-12-15)](#d55-the-setup-window-scrolls-the-page-like-a-picture-in-a-frame-2026-12-15)
- [D56. Cards are scaled to the display by zoom (2026-12-15)](#d56-cards-are-scaled-to-the-display-by-zoom-2026-12-15)
- [D57. LibreHardwareMonitor: a history graph on the CPU, GPU, RAM and Network card, more tiles for a GPU card alone on the screen (2026-12-16)](#d57-librehardwaremonitor-a-history-graph-on-the-cpu-gpu-ram-and-network-card-more-tiles-for-a-gpu-card-alone-on-the-screen-2026-12-16)
- [D58. The portable build keeps its data next to the EXE (2026-12-16)](#d58-the-portable-build-keeps-its-data-next-to-the-exe-2026-12-16)
- [D59. The app window is available in English and German (2026-12-16)](#d59-the-app-window-is-available-in-english-and-german-2026-12-16)
- [D60. French as the third language of the app window (2026-12-16)](#d60-french-as-the-third-language-of-the-app-window-2026-12-16)
- [D61. Spanish as the fourth language of the app window (2026-12-16)](#d61-spanish-as-the-fourth-language-of-the-app-window-2026-12-16)
- [D62. The Docker variant is a headless Node server in a package of its own (2026-12-19)](#d62-the-docker-variant-is-a-headless-node-server-in-a-package-of-its-own-2026-12-19)
- [D63. The container surface (2026-12-19)](#d63-the-container-surface-2026-12-19)
- [D64. The source modules take their platform as an environment (R1, 2026-12-19)](#d64-the-source-modules-take-their-platform-as-an-environment-r1-2026-12-19)
- [D65. The server drives the display with the clock (phase 2, 2026-12-19)](#d65-the-server-drives-the-display-with-the-clock-phase-2-2026-12-19)
- [D66. The host's sensors as an LHM tree (phase 3, 2026-12-19)](#d66-the-hosts-sensors-as-an-lhm-tree-phase-3-2026-12-19)
- [D67. The other sources, the secret store and the switcher on the server (phase 4, 2026-12-19)](#d67-the-other-sources-the-secret-store-and-the-switcher-on-the-server-phase-4-2026-12-19)
- [D68. The HTTP API, events and checks of the server (phase 5, 2026-12-19)](#d68-the-http-api-events-and-checks-of-the-server-phase-5-2026-12-19)
- [D69. The configuration page (phase 6, 2026-12-19)](#d69-the-configuration-page-phase-6-2026-12-19)
- [D70. Documentation of the Docker variant (phase 7, 2026-12-19)](#d70-documentation-of-the-docker-variant-phase-7-2026-12-19)
- [D71. The host's network adapters through a read-only mount (2026-12-20)](#d71-the-hosts-network-adapters-through-a-read-only-mount-2026-12-20)
- [D72. The page of the Docker variant is the app's page in a browser (2026-12-20)](#d72-the-page-of-the-docker-variant-is-the-apps-page-in-a-browser-2026-12-20)
- [D73. The colour cycle of the app colours (2026-12-20)](#d73-the-colour-cycle-of-the-app-colours-2026-12-20)
- [D74. The dark mode of the display (2026-12-20)](#d74-the-dark-mode-of-the-display-2026-12-20)
- [D75. Mutation testing also covers the Docker variant (2026-12-21)](#d75-mutation-testing-also-covers-the-docker-variant-2026-12-21)
- [D76. The Claude usage card is removed (2026-12-22)](#d76-the-claude-usage-card-is-removed-2026-12-22)
- [D77. The shared core has its own folder (2026-12-22)](#d77-the-shared-core-has-its-own-folder-2026-12-22)
- [D78. A saved secret goes only to the address it was typed for (2026-12-22)](#d78-a-saved-secret-goes-only-to-the-address-it-was-typed-for-2026-12-22)
- [D79. One table of the card sources for the app and the server (2026-12-22)](#d79-one-table-of-the-card-sources-for-the-app-and-the-server-2026-12-22)
- [D80. One poll loop, one card output and one frame sender (2026-12-22)](#d80-one-poll-loop-one-card-output-and-one-frame-sender-2026-12-22)
- [D81. Tests against the real thing: contracts, pictures, the page and the image (2026-12-22)](#d81-tests-against-the-real-thing-contracts-pictures-the-page-and-the-image-2026-12-22)
- [D82. Secrets are bound to their address (2026-12-20)](#d82-secrets-are-bound-to-their-address-2026-12-20)
- [D83. Releases are built by CI and published by hand (2026-12-22)](#d83-releases-are-built-by-ci-and-published-by-hand-2026-12-22)
- [D84. The app looks for a new version, on by default (2026-12-22)](#d84-the-app-looks-for-a-new-version-on-by-default-2026-12-22)
- [D85. The connection of the app is a state machine (2026-12-22)](#d85-the-connection-of-the-app-is-a-state-machine-2026-12-22)
- [D86. The start of the server in named steps (2026-12-22)](#d86-the-start-of-the-server-in-named-steps-2026-12-22)
- [D87. No full-frame threshold: only the bytes decide (2026-12-22)](#d87-no-full-frame-threshold-only-the-bytes-decide-2026-12-22)
- [D88. Content sources do not import from each other (2026-12-22)](#d88-content-sources-do-not-import-from-each-other-2026-12-22)
- [D89. The card pages bundle no zod (2026-12-23)](#d89-the-card-pages-bundle-no-zod-2026-12-23)
- [D90. One folder per content source (2026-12-23)](#d90-one-folder-per-content-source-2026-12-23)
- [D91. The shared parts are sorted by purpose (2026-12-23)](#d91-the-shared-parts-are-sorted-by-purpose-2026-12-23)
- [D92. A source owns its settings, texts and channels (2026-12-23)](#d92-a-source-owns-its-settings-texts-and-channels-2026-12-23)
- [D93. Every source has its own form on the configuration page (2026-12-23)](#d93-every-source-has-its-own-form-on-the-configuration-page-2026-12-23)
- [D94. No automatic connect around a sleep of the computer (2026-12-23)](#d94-no-automatic-connect-around-a-sleep-of-the-computer-2026-12-23)
- [D95. The log explains a problem on its own (2026-12-23)](#d95-the-log-explains-a-problem-on-its-own-2026-12-23)
- [D96. When a frame goes to the display (2026-12-23)](#d96-when-a-frame-goes-to-the-display-2026-12-23)
- [D97. A minute of white and black against image retention (2026-12-23)](#d97-a-minute-of-white-and-black-against-image-retention-2026-12-23)
- [D98. Mutation tests in parts, and only for what changed (2026-12-23)](#d98-mutation-tests-in-parts-and-only-for-what-changed-2026-12-23)
- [D99. One app in two variants: a feature is built for both (2026-12-24)](#d99-one-app-in-two-variants-a-feature-is-built-for-both-2026-12-24)
- [D100. Rev B is refused, and the panel is asked for its size (2026-12-24)](#d100-rev-b-is-refused-and-the-panel-is-asked-for-its-size-2026-12-24)
- [D101. Drivers behind one interface, and every display that can be reached without a vendor driver (2026-12-24)](#d101-drivers-behind-one-interface-and-every-display-that-can-be-reached-without-a-vendor-driver-2026-12-24)
- [D102. Large displays show more, not only bigger (2026-12-24)](#d102-large-displays-show-more-not-only-bigger-2026-12-24)
- [D103. The older gaps of the Docker variant are closed (2026-12-24)](#d103-the-older-gaps-of-the-docker-variant-are-closed-2026-12-24)
- [D104. AdGuard Home: the figures of its dashboard, read-only, with an optional login (2026-12-24)](#d104-adguard-home-the-figures-of-its-dashboard-read-only-with-an-optional-login-2026-12-24)
- [D105. Calendar: ICS addresses and imported files, an own reader, stored like secrets (2026-12-25)](#d105-calendar-ics-addresses-and-imported-files-an-own-reader-stored-like-secrets-2026-12-25)
- [D106. Uptime Kuma: the public data of a status page, in our own look (2026-12-25)](#d106-uptime-kuma-the-public-data-of-a-status-page-in-our-own-look-2026-12-25)
- [D107. A PIN for the page of the Docker variant, set up with a code on the display (2026-12-25)](#d107-a-pin-for-the-page-of-the-docker-variant-set-up-with-a-code-on-the-display-2026-12-25)
- [D108. Custom API: one address, picked values, one editor for both variants (2026-12-25)](#d108-custom-api-one-address-picked-values-one-editor-for-both-variants-2026-12-25)
- [D109. Custom API: lists are fields, with options that come only from the answer (2026-12-26)](#d109-custom-api-lists-are-fields-with-options-that-come-only-from-the-answer-2026-12-26)
- [D110. Custom API: every card is a content source of its own (2026-12-27)](#d110-custom-api-every-card-is-a-content-source-of-its-own-2026-12-27)
- [D111. The website: one page on GitHub Pages that runs the real cards (2026-12-27)](#d111-the-website-one-page-on-github-pages-that-runs-the-real-cards-2026-12-27)
- [D112. One form for both variants (2026-12-27)](#d112-one-form-for-both-variants-2026-12-27)
- [D113. The connection and the state of the window in parts (2026-12-27)](#d113-the-connection-and-the-state-of-the-window-in-parts-2026-12-27)
- [D114. Saved settings go to the disk at once (2026-12-28)](#d114-saved-settings-go-to-the-disk-at-once-2026-12-28)
- [D115. The pages come from glimmer:// instead of file:// (2026-12-28)](#d115-the-pages-come-from-glimmer-instead-of-file-2026-12-28)
- [D116. What a card starts with is worked out once (2026-12-28)](#d116-what-a-card-starts-with-is-worked-out-once-2026-12-28)
- [D117. One rotation and one webpage retry; one owner of the content mode in the app (2026-12-28)](#d117-one-rotation-and-one-webpage-retry-one-owner-of-the-content-mode-in-the-app-2026-12-28)
- [D118. One settings storage for both variants (2026-12-28)](#d118-one-settings-storage-for-both-variants-2026-12-28)
- [D119. Own content sources of a newer version are kept (2026-12-28)](#d119-own-content-sources-of-a-newer-version-are-kept-2026-12-28)
- [D120. Custom API: the history in cells (2026-12-28)](#d120-custom-api-the-history-in-cells-2026-12-28)
- [D121. Custom API: area, blocks, rings and columns (2026-12-28)](#d121-custom-api-area-blocks-rings-and-columns-2026-12-28)
- [D122. Custom API: wishes for the layout (2026-12-28)](#d122-custom-api-wishes-for-the-layout-2026-12-28)
- [D123. Custom API: a token in the address (2026-12-28)](#d123-custom-api-a-token-in-the-address-2026-12-28)
- [D124. Custom API: a source as a file (2026-12-28)](#d124-custom-api-a-source-as-a-file-2026-12-28)
- [D125. Custom API: a text as a coloured dot (2026-12-28)](#d125-custom-api-a-text-as-a-coloured-dot-2026-12-28)
- [D126. The page of the sensor cards is shared (2026-12-28)](#d126-the-page-of-the-sensor-cards-is-shared-2026-12-28)
- [D127. Beszel: the login of a user, renewed by the app (2026-12-28)](#d127-beszel-the-login-of-a-user-renewed-by-the-app-2026-12-28)
- [D128. Sensor cards on the 3.5": a list gets the room the others do not need (2026-12-29)](#d128-sensor-cards-on-the-35-a-list-gets-the-room-the-others-do-not-need-2026-12-29)
- [D129. Beszel: a container that is no longer reported does not run (2026-12-29)](#d129-beszel-a-container-that-is-no-longer-reported-does-not-run-2026-12-29)
- [D130. Docker: a smaller image on plain Debian (2026-12-29)](#d130-docker-a-smaller-image-on-plain-debian-2026-12-29)
- [D131. The Docker image is released with the app, on ghcr.io (2026-12-29)](#d131-the-docker-image-is-released-with-the-app-on-ghcrio-2026-12-29)
- [D132. Docker: the container finds the group of the display itself (2026-12-29)](#d132-docker-the-container-finds-the-group-of-the-display-itself-2026-12-29)
- [D133. Website: the display check asks WebUSB and never opens the device (2026-12-29)](#d133-website-the-display-check-asks-webusb-and-never-opens-the-device-2026-12-29)
- [D134. BeadaPanel: written after the documents of the manufacturer, experimental (2026-12-29)](#d134-beadapanel-written-after-the-documents-of-the-manufacturer-experimental-2026-12-29)
- [D135. Problem report: copied, then pasted into a prefilled issue (2026-12-29)](#d135-problem-report-copied-then-pasted-into-a-prefilled-issue-2026-12-29)
- [D136. Trofeo Vision 6.86": HID, a careful greeting, darkened pixels, experimental (2026-12-29)](#d136-trofeo-vision-686-hid-a-careful-greeting-darkened-pixels-experimental-2026-12-29)
- [D137. The Lian Li panels behind the `1cbe` IDs: limits, a clock command, names, experimental (2026-12-29)](#d137-the-lian-li-panels-behind-the-1cbe-ids-limits-a-clock-command-names-experimental-2026-12-29)
- [D138. The README and the website say how likely a display is to work (2026-12-29)](#d138-the-readme-and-the-website-say-how-likely-a-display-is-to-work-2026-12-29)
- [D139. Three HID displays that share one text protocol: Thermaltake, Cooler Master, AIGO, experimental (2026-12-29)](#d139-three-hid-displays-that-share-one-text-protocol-thermaltake-cooler-master-aigo-experimental-2026-12-29)
- [D140. The LCD caps of Corsair: HID without any greeting, darkened pixels, experimental (2026-12-30)](#d140-the-lcd-caps-of-corsair-hid-without-any-greeting-darkened-pixels-experimental-2026-12-30)
- [D141. Round displays: simulated ones, and a round preview (2026-12-30)](#d141-round-displays-simulated-ones-and-a-round-preview-2026-12-30)
- [D142. Round views of the cards (2026-12-30)](#d142-round-views-of-the-cards-2026-12-30)
- [D143. The LEDs of the flagship take the primary colour (2027-01-02)](#d143-the-leds-of-the-flagship-take-the-primary-colour-2027-01-02)

## D1. Bundle main and preload with esbuild

- **Why:** the preload runs sandboxed where `require()` only resolves `electron` and a few built-ins, so unbundled runtime imports from
  `src/shared` would break silently. electron-builder ships no dev dependencies, so Zod must be inlined (`scripts/build.mjs`).
- **Alternative:** emitting with `tsc`.
- **Consequences:** esbuild does not type-check, therefore `npm run build` runs `typecheck` first. Sandboxed preloads may only import types from
  `shared/`. `package.json` declares `zod` as a dependency while `node_modules` stays out of the asar.

## D2. Zod as the single source of truth for external data

- **Why:** IPC arguments, persisted settings, Steam/Claude/Unraid/Weather responses and IPC results are untrusted; static types are derived with `z.infer`
  so runtime checks and types cannot drift (`ipc.ts`, `settings.ts`).
- **Consequences:** a new IPC channel needs a schema entry in `IpcArgsSchemas`. Compile-time guards keep enums in sync (`LOG_LEVELS_MATCH`).

## D3. Native `WebContentsView` instead of `<webview>`

- **Why:** Electron's recommended replacement for the deprecated tag (`main.ts`). Owned by the main process, so it survives renderer reloads.
- **Consequences:** positioned over the preview box via IPC (`*:setView`), frames come from `capturePage()`. `webviewTag` is `false`. **Replaced by D53 and D54:** no `WebContentsView` is left; the cards and the website render in offscreen windows, and `webviewTag` stays `false`.

## D4. Pixel diff + frame-dropping send loop

- **Why:** a full 320x480 frame takes ~27 s at 115200 baud (README section "How rendering works"). Only changed regions are sent;
  a full frame only above `fullFrameThreshold` (default 0.25) or when the byte cost of regions exceeds it. `SendLoop` keeps only the newest frame
  so slow transfers never build a backlog or freeze the GUI.
- **Consequences:** the display converges on the latest state, intermediate frames are dropped by design. The protocol has no acknowledgement, so
  the LCD layer waits the computed line time (capped by `maxTransferWaitMs`, default 6 s) to avoid overlapping transfers. Superseded by D26:
  every write is drained instead and the wait is gone. The threshold is gone too (D87).

## D5. Fixed 115200 baud

- **Why:** `constants.ts` documents that 230400 was tested: region updates worked but the initial full-frame sync was corrupted (UART receiver overflow).
- **Consequences:** do not raise `BAUDRATE` without hardware tests.

## D6. Protocol and conversion as 1:1 ports of the Python reference, verified by parity

- **Why:** `lcdRevA.ts` ports `library/lcd/lcd_comm_rev_a.py`; `rgb565.ts` ports `serialize.py`. Tests compare the conversion output byte for byte
  with a fixture generated by the Python function (`rgb565.golden.test.ts`, regenerated with `scripts/gen-rgb565-golden.py`), so CI needs no Python.
- **Consequences:** behavior changes in the protocol layer should be checked against the Python implementation first. Rev A only, 3.5", fixed 320x480.

## D7. Device matching by serial number before VID/PID

- **Why:** Rev B panels share VID/PID `0x1a86:0x5722`; the serial `USB35INCHIPSV2` is the only reliable difference (`panelModels.ts`, D101).
- **Consequences:** the stored device identity (`portKey`) is stable across reconnects.

## D8. Reconnect only with already granted ports; hardware reset at most once per loss

- **Why:** Web Serial's chooser needs a user gesture, and looping on `requestPort` caused an infinite loop on Windows. The
  reset reboots the panel and drops the USB link, so a retry loop must not reset again and every command after a reset must use a freshly opened
  session (`initSequence.ts`).
- **Consequences:** the chooser appears only on a manual "Connect". `ConnectionMachine` carries the logic (D85).

## D9. Brightness hard-capped at 60 % (was 70 %)

- **Why:** overheating protection (`BRIGHTNESS_MAX` in `settings.ts`, README). Default is 15 %. The cap was lowered from 70 % to 60 % on 2026-12-11; the settings dialog says so below the slider.
- **Consequences:** every setter and the settings schema clamp to it. A level saved under the old cap (61 to 100) is lowered to 60 when the settings are loaded instead of being dropped (a value above 100 is still invalid and falls back to the default).

## D10. Disable Chromium disk caches

- **Why:** the app needs no persisted HTTP/shader cache, and locked cache files caused noisy Windows errors (`main.ts`).
  Switches are set before `app.ready`.

## D11. Run permanently, also when hidden: tray ghost window

- **Why:** the display must keep updating with the window in the tray. `setBackgroundThrottling(false)` keeps timers fast; a really hidden window
  cannot deliver `capturePage()` frames, so view-based modes use an invisible, inert "ghost" window (`trayWindow.ts`).
- **Consequences:** `needsRenderWindow(mode)` decides ghost vs. hide (a covered window must keep rendering, see D33). Closing the window never quits; only the tray "quit" entry does.
- **Replaced by D54 (ghost window only):** nothing the display shows renders in the main window any more, so the window is hidden for real in every mode; `needsRenderWindow`, the ghost and its bookkeeping are gone. Running permanently and the disabled throttling stay.

## D12. Security hardening of the Electron app

- Sandboxed renderers, `contextIsolation`, no Node integration, strict CSP in every HTML file.
- Every IPC handler checks the sender (webContents and top-level frame URL), arguments are schema-validated.
- Permission handlers: only `serial` for the main renderer; the website and template partitions deny all. Navigation is blocked in the main window
  and in the template view; the website view allows only http/https, including redirects.
- The gallery sandbox root lives in the main process and only comes from a folder the user confirmed. UNC paths are refused to avoid
  NTLM credential leakage, also for image paths (checked before any disk access). There is no trust on first use: without a saved, user-confirmed
  folder `gallery:useFolder` refuses everything, so the folder has to be chosen once via the dialog.
- Electron fuses (`package.json`): `runAsNode`, `NODE_OPTIONS` and `--inspect` off; `onlyLoadAppFromAsar` and asar integrity validation on;
  cookie encryption on (one-way: disabling it later invalidates stored website logins); `grantFileProtocolExtraPrivileges` off since the pages
  are loaded from `glimmer://` (D115).
- **Consequence:** packaged builds cannot be debugged with `--inspect` (`--remote-debugging-port` still works).

## D13. Secrets only in the main process, OS-encrypted, never readable back

- **Why:** the Steam key is personal (API terms), the Claude token grants account access and the Unraid key grants access to a server. `KeyStore` encrypts with `safeStorage` (DPAPI on
  Windows), writes atomically (temp file + rename), refuses to store without encryption, and the renderer can only save/clear, never read.
- **Consequences:** no plain-text fallback. Logs contain only error kinds, HTTP statuses and cause codes (D95).

## D14. Content sources as isolated HTML templates

- **Why:** cards are plain HTML/CSS, rendered in a sandboxed view with its own in-memory partition (a `WebContentsView` at first, an offscreen window since D53), all network requests cancelled and navigation
  blocked. The main process fetches data and images and hands over validated cards and data URLs; the existing capture + pixel-diff pipeline sends the frame.
  More templates can be added this way (README).
- **Consequences:** a template exists only while its mode is active (view and polling are destroyed on leaving). The renderer captures a frame when the
  template reports `rendered`; there is no capture polling for templates.

## D15. Steam: official Web API with the user's own key

- **Why (README):** the key is personal and must not be shipped; no login and no unofficial protocol. The profile must be public for game data.
  Friends online are shown instead of achievements (achievements require public game details).
- **Consequences:** polling 2 min / 10 min, backoff 30 s to 10 min, an invalid key stops polling.

## D16. Claude usage: unofficial endpoint, token from Claude Code's credentials file

> Superseded by D76: the source was removed.

- **Why (README, `claude/api.ts`):** Anthropic documents no API for subscription usage. The endpoint is the one Claude Code uses, may change without notice, and
  is therefore validated strictly; unexpected data produces a status card instead of wrong numbers. The token is read from the `.credentials.json` the user picks
  (Claude Code renews it there), kept encrypted, and sent only to `api.anthropic.com`, with the app's own `User-Agent` (it does not pose as Claude Code).
  Only the access token is read; the app never refreshes it (refresh tokens are single-use, renewing one would sign Claude Code out).
- **Consequences:** polling every 3 min (the endpoint throttles hard), 429 backs off for minutes, last values are shown as stale after two failures.
  A 401 triggers a re-read of the file (`claude/credentials.ts`); without a new token only the file is re-checked once a minute, no requests are sent.

## D17. Message cards carry a stable `reason` code (2026-12-05)

- **Why:** tests and logic must not depend on translatable title/detail text (see D20). `MessageCard.reason` is an enum
  (`no-credential`, `unauthorized`, `forbidden`, `not-found`, `offline`, `rate-limited`, `unresponsive`, `internal`).
- **Consequences:** a new status card needs an existing or new reason in `MessageReasonSchema`.

## D18. Test scope: logic at 100 %, wiring excluded on purpose

- **Why:** see `vitest.config.mts` and [testing.md](testing.md). Logic is extracted into DOM-free modules; wiring is covered by manual CDP tests.
- **Consequences:** every new logic module must reach 100 %. Since D28 every file counts by default and wiring is excluded explicitly instead of logic being included explicitly.

## D19. Mandatory JSDoc on exports

- **Why:** `check-jsdoc.mjs` enforces presence, oxlint enforces quality. Types are never repeated in JSDoc.

## D20. Decisions of 2026-12-05

| Decision                       | Detail                                                                                                                |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| English everywhere             | UI text, logs, errors, message cards, templates, comments, docs and the README. Existing German text was migrated.    |
| Imports without file extension | Applied to `main.ts`, `preload.ts`, `security.test.ts`.                                                               |
| No assertions on UI wording    | Existing tests were rewritten to use stable codes and `digitGroups` (see [testing.md](testing.md)).                   |
| `.vscode/` is tracked          | Shared settings, launch and task configurations.                                                                      |
| No mutation testing            | Neither used nor planned. Reversed on 2026-12-12, see D48.                                                            |
| No PR rules                    | Not needed yet. Releases follow the manual checklist in [releasing.md](releasing.md).                                 |
| No code signing                | README "Packaging for Windows"; the package is unsigned, Windows SmartScreen may warn.                                |
| Unraid: LAN first              | Built for a server in the LAN; remote access is kept in mind but not implemented (D21, D22).                          |
| Templates make no connections  | Template cards use inline SVG and system-font fallbacks, no web fonts or icon fonts or other libraries loaded online. |

## D21. Unraid: official GraphQL API with the user's own VIEWER key, LAN-first (2026-12-05)

- **Why:** Unraid ships an official GraphQL API (`POST <origin>/graphql`, header `x-api-key`; built in from Unraid 7.2, earlier versions need the Unraid API plugin). A key with the read-only
  `VIEWER` role is enough, so the app never gets more than read access, and every user creates their own key (`unraid-api apikey --create --name "turing-screen" --roles VIEWER`), exactly like the Steam key (D15).
  One query per poll returns everything the card needs. Only fields verified against a real server are queried (`UNRAID_QUERY`), because an unknown field makes the whole GraphQL request fail.
  The CPU temperature comes from `metrics.temperature.sensors` (separate root alias `cpuSensors`; type starts with CPU, unit CELSIUS, 0..120 degrees Celsius, maximum) because
  `metrics.temperature.summary` mixes fan speeds and voltages labelled CELSIUS.
  The key is stored like every secret (D13: `userData/unraid-key.bin`, never readable from the renderer); the server URL is an ordinary setting (`unraidUrl`) and is passed with each `unraid:start`.
  Built for a server in the LAN first, with remote access kept in mind.
- **Consequences:** polling every 10 s (LAN), exponential backoff 10 s to 2 min, stale marking after 3 failed polls, an invalid key (401/403, `UNAUTHENTICATED`/`FORBIDDEN`) stops polling and shows a status card.
  The response is validated leniently (a missing or broken section becomes `null`; the sensors alone do not make a usable answer). Values are rounded and the uptime travels as boot time and is counted in
  the template (30 s ticker) so the card changes only when something visible changes (display cost, D4). The template has no network, no web fonts and no icon fonts (inline SVG, system-font fallbacks).
  A new field must be checked against a real server before it is added to the query. `unraid/api.ts` and `unraid/service.ts` are in the 100 % coverage list (D18).

## D22. Network policy for a user-supplied server URL (2026-12-05)

- **Why:** the Unraid address is typed by the user, and a request to it carries an API key, so the URL must not be able to send the key anywhere unintended. The renderer-supplied URL is re-validated in main
  (`normalizeUnraidUrl`, the same principle as `security.ts`): only `http:`/`https:`, no credentials in the URL, only the origin is kept, and the client always appends the fixed path `/graphql`.
  Redirects are refused (`redirect: "error"`) so the key cannot follow a redirect to another host. Requests time out after 8 s and the response body is capped at 256 KiB (checked on `Content-Length`
  and on the bytes actually received). Private and public addresses are treated alike, there is deliberately no private-IP filter: a user-supplied host is the point of this source.
- **Scope:** LAN first, over `http://` or `https://` with a certificate the system trusts. A server reachable through a VPN or a reverse proxy works as long as the origin is reachable and the certificate is valid.
  **There is no bypass for self-signed certificates in v1 and the app exposes nothing itself.** Remote access with self-signed certificates is a possible future opt-in; it is **not implemented**.
- **Consequences:** plain `http://` sends the key unencrypted over the LAN (README security note; the VIEWER role limits the damage). Errors and logs carry only a `kind` and an HTTP status, never the URL or the key (`UnraidApiError`).
  A server with a self-signed certificate cannot be used until the opt-in exists.

## D23. Weather: keyless Open-Meteo forecast, polled every 30 minutes (2026-12-06)

- **Why:** Open-Meteo offers a free forecast API (`GET https://api.open-meteo.com/v1/forecast`) that needs no account and no API key, so unlike Steam, Claude and Unraid (D13, D15, D16, D21) there is
  **no secret to protect**: no `KeyStore` entry, no encryption, no `weather:status`/`saveKey`/`clearKey` channels. The only personal data is the place the user picks (D24). One request per refresh returns everything the card needs:
  `current`, `minutely_15` (precipitation), `hourly` (temperature, weather code, precipitation probability, `is_day`) and `daily` (min/max, weather code, maximum precipitation probability, sunrise, sunset), with
  `forecast_days=4`, `forecast_minutely_15=12` and `forecast_hours=18` so the answer stays small.
  The response is validated with Zod: the `current` block is required, the other blocks are lenient (a missing or malformed block becomes `null` and the card has an empty section), as for Unraid.
- **Polling and cache:** every 30 minutes (48 requests per day against the free limit of 10,000 per day), backoff 1 to 15 minutes after a failure, 5 to 30 minutes after HTTP 429. The last good response is kept
  **in memory only** (nothing is written to disk): after 2 failed refreshes in a row the card shows it as stale; a failure before the first success shows a status card with a stable `reason`
  (`offline`, `rate-limited`, `internal`, `unresponsive`; D17). A resume from sleep refreshes after 5 s without cutting a running backoff short. The card view is recomputed locally every 60 s from the cached
  data (the hourly slots, the radar window and the "Today" row move on without a request) and values are rounded (whole degrees and km/h), so the card changes only when something visible changes (display cost, D4).
- **Location and privacy:** the picked place (name, region and country, latitude, longitude, IANA time zone; D24) is an ordinary setting (`weatherPlace`) in `localStorage`, passed with each `weather:start`
  (latitude, longitude, time zone, name) and re-validated in main by the channel's Zod schema (coordinates within -90..90 and -180..180, a known IANA zone, a name of 1 to 40 characters). The coordinates are **rounded to 2 decimals** (about 1 km) in the request, and they
  are **never logged** and never part of an error or a card message (`WeatherApiError` carries only a `kind` and an HTTP status). Host and path are fixed (there is no user-supplied URL, unlike D22); the request times out after 10 s.
- **Fixed units, language and clock:** degrees Celsius, km/h, mm, 24 h clock and English weekday names, with no setting. The view model uses no `Intl` and no `toLocale*`, so a card is identical on every machine
  (D20); the card works on "wall milliseconds" (the local time of the place read as UTC) plus one UTC offset.
- **Location label:** the name of the picked place (D24), shown in the card header ("Berlin · Now"). The request always passes the time zone of the place, never `auto`.
- **Appearance:** WMO weather codes are folded into 9 groups (clear, partly cloudy, overcast, fog, drizzle, rain, freezing, snow, thunderstorm; clear has a night variant) and 10 sky backdrops. The template sets a
  `data-sky` attribute on the page and the CSS selects the gradient from it, instead of a class per gradient, so a new sky is one CSS rule and the page script has a single write. The design is dark glass: the panels are white 6 % with a white 10 % hairline, the text is white in every sky, and `is_day` no longer changes the colours. The weather only tints the backdrop (each sky sets three dark gradient stops and two radial glows, e.g. a golden sun glow for clear days and violet for thunderstorms), which keeps the text readable on every sky. The icons are glass-style SVG symbols (flat shapes with soft gradients) that carry their own colours. The template has no network, no web fonts and no icon fonts (inline SVG, system-font fallbacks; D20).
- **Terms of use:** the free API is for **non-commercial use** and asks for attribution to [Open-Meteo](https://open-meteo.com/) ("Weather data by Open-Meteo.com"; Open-Meteo states that it typically provides its
  data under CC BY 4.0). The exact terms are not reproduced here; check them before distributing or using the app commercially.
  The attribution is shown in the info dialog ("Built with" → "Data and services": Open-Meteo, and GeoNames for the place data of the geocoding API, both CC BY 4.0, each linked; the two addresses are in `INFO_LINK_URLS`).
- **Consequences:** a new field must be added to the request, the schema and the tests together. `weather.ts` and `weatherView.ts` are covered as part of `src/shared/**`; `weather/api.ts` and `weather/service.ts` are
  in the 100 % coverage list (D18).

## D24. Weather: place search via the Open-Meteo Geocoding API (2026-12-06)

- **Why:** typing latitude, longitude and a time zone name is unfriendly and error-prone (the first version, D23, needed exactly that). Open-Meteo offers a free geocoding API from the same provider
  (`GET https://geocoding-api.open-meteo.com/v1/search?name=<term>&count=10&language=en&format=json`, no key) that returns name, region, country, coordinates and the IANA time zone of a place.
- **Decision:** the Weather form has a search field and a **Search** button (or Enter), a dropdown with up to 10 results and a **Load** button. The renderer calls the new channel `weather:search` (argument: the term,
  trimmed, 2 to 80 characters; the API returns nothing for shorter terms); main calls the geocoding API (`searchPlaces` in `weather/api.ts`, same error kinds, 10 s timeout and `User-Agent` as the forecast) and
  returns the places, which the renderer validates again with Zod (`WeatherPlacesSchema`). A response without a `results` key means "no match" and gives an empty list; a result without a usable name, coordinates
  or time zone is dropped, region and country are optional. The picked place is saved as the setting `weatherPlace` (replaces `weatherLatitude`, `weatherLongitude`, `weatherTimeZone`; old values are ignored), so the form
  shows it as the single preselected entry after a restart and auto-start needs no network access for it.
- **Consequences:** a second network target, `geocoding-api.open-meteo.com`, used from the main process only. The **search term is sent to Open-Meteo** (like the rounded coordinates of the forecast) and is **never
  logged**, kept or part of an error (`WeatherApiError` carries only a kind and a status). The search runs only when the user asks (button or Enter, no search-as-you-type); its requests count against the same free limit of
  10,000 requests per day as the forecast. The time zone and the coordinates come from the result, so `auto`, manual coordinate parsing and the time-zone dropdown are gone, and the card label is the place name.
  `GeocodingResponseSchema`, `WeatherPlaceSchema` and `buildWeatherPlaces` live in `shared/weather.ts` (100 % covered), `searchPlaces` in `weather/api.ts`.

## D25. Content Source Switcher: rotation that respects rate limits and the slow display link (2026-12-06)

- **Goal:** the display rotates through several content sources on its own. Two facts of the app make a naive rotation harmful: every mode switch stops the old polling service and starts the new one,
  and a started service asks its API at once (Claude's unofficial endpoint answers 429 aggressively, Steam needs five calls per start, the weather one); and almost every switch changes more than 25 % of the area, so it
  sends a full frame (about 27 s theoretical at 115200 baud).
- **Decision:** settings `switcherEnabled` (default `false`), `switcherIntervalMin` (1, 2, 5 or 10; default 1) and `switcherOrder` (default empty; the user drags badges into it). The badges are `ScreenModeSchema` without
  the test pattern. The renderer arms one `setTimeout`; the interval is counted **after** the new content is on the display (view settle time, then `SendLoop.isBusy` is false, at most 120 s). No switch without a connected
  display, with the settings dialog open or while a transfer runs (the check repeats every 5 s); no catch-up after sleep; unusable sources are skipped and fewer than two usable ones mean no rotation; a manual switch
  restarts the countdown. The Claude, Weather and Steam services **remember their last good response over `stop()`/`start()`** (same input only; `nextPollAt` records when the next request was planned): a restart inside
  the poll interval publishes the card at once and sends nothing, a later one asks again (Steam still reuses slow data younger than 10 minutes and its image cache), a failing run keeps its outdated state and backoff, and
  the Claude minimum request gap of 60 s now also holds across restarts. `forget()` drops the memory when the Steam key is cleared or the Claude login changes. Unraid is not remembered: it polls the user's own server every 10 s.
- **Consequences:** rotating never asks an API more often than the permanent mode would. The memory lives in main only and is lost on quit; it holds cards (Steam: with its avatars as data URLs, bounded by the 32-entry image
  cache). Every new content source must be addable to the switcher and must not hit its API on every re-entry (checklist in [onboarding.md](onboarding.md)). The list editing, the next-source choice, the tick decision and
  the drop position are pure functions in `shared/sourceSwitcher.ts` (100 % covered); the timer and the drag-and-drop wiring are not unit-tested, like the other wiring (D18). The rotation persists `screenMode` like
  any manual switch, so after a restart it continues from the last shown source.

## D26. Drained writes and tile rectangles for the display link, no wait after a transfer (2026-12-06)

- **Why:** the panel showed shifted rows and blocks now and then. A guided hardware test (`scripts/cdp-hwtest.mjs`, a person compares panel and preview) narrowed it down over five rounds on one Rev A unit:
  about 25 to 40 % of full frames written the old way came out shifted, independent of content (with or without 0x00/0xFF bytes), of the wait after the frame (6 s, 16 s) and of spreading the wait over the chunks.
  A full frame visibly paints in about 2.3 s (about 130 KB/s), so the panel is USB-native and the 115200 baud figure says nothing about its speed. Web Serial resolves `write()` once the data is in its 1 MiB buffer,
  and Chromium then hands the bytes to the OS in transfers of any size. User reports on the Python project (issue #7, macOS, same `1a86:5722` / `USB35INCHIPSV2`, unverified) describe the same symptom and point at
  the firmware handling every USB transfer on its own; the Python original avoids it with blocking writes (and an explicit flush on macOS).
- **Decision:** `LcdCommRevA` drain mode is on for every session: after every write (command, bitmap header, each 2560-byte chunk) the writer is closed, which resolves once the data has been transmitted, and a new
  writer is taken, so each write is its own USB transfer, and `PixelDiff` groups changes into 8x8 tiles. Result on the panel: 0 of 15 drained full frames shifted against
  5 of 12 the old way in the same session; 3 of 3 drained tile updates correct. A second run (wait cap 6 s) and a third run without any wait were correct in every step, stress
  sequences included. The wait after a transfer, its setting "Max. wait after transfer" (`maxTransferWaitMs`, default 6 s) and the wait models tried during the test were
  therefore removed.
- **Consequences:** a full frame takes about 2 s; small updates are much faster (tiles send about 4x fewer bytes for a typical card, and there is no wait).
  The old explanations (UART overflow at 230400 baud, overlapping transfers in the serial buffer) are not supported by the test. Measured without wait: a full frame 1.9 s, the 10-rectangle card test 0.12 s,
  30 updates back to back 0.36 s (old way: 6 s cap per full frame, 9.5 s for the same card test with bands). Settings saved by older versions still contain `maxTransferWaitMs`;
  it is ignored on load and dropped by the next save. Undrained writes stay switchable for the hardware test's negative control only.

## D27. `main.ts` is only a composition root (2026-12-06)

- **Why:** `main.ts` had grown to about 900 lines with some 20 module-level variables: logging, window, website view, gallery, tray, autostart, power events and four near-identical template-source blocks in one file. It was hard to read and
  the gallery sandbox rules and the autostart decision were untestable inside it.
- **Decision:** each concern is its own module in `src/main/` (list in [architecture.md](architecture.md)); state lives in small classes (`WindowController`, `TrayController`, `WebsiteViewHost`, `GalleryAccess`, `StartupGate`)
  instead of module-level variables. `main.ts` only creates them and connects them. The decision-bearing parts that need no Electron (`gallery.ts`, `startupGate.ts`) are covered at 100 %.
  The four template sources are one table (`SOURCES` in `contentSources.ts`).
- **Consequences:** the behaviour is unchanged. Differences: the session permission handlers are installed once at start-up instead of on every window creation, and a second app launch recreates the main window if it was closed.
  The Electron-bound modules stay outside the coverage gate (D18); a changed one needs a manual start (`npm start`) as a smoke test.

## D28. Template sources as a table in the renderer, `connect()` in small steps, coverage by default (2026-12-06)

- **Why:** `connect()` was 170 lines and repeated one `if (screenMode === X) autoLoadX()` block per source plus a seven-way ternary for a log label; `screenMode.ts`, `loop.ts` and the main process each listed the template modes again.
  The coverage gate only knew a hand-kept file list, so a forgotten entry meant silently untested code.
- **Decision:** `TEMPLATE_MODES` / `isTemplateMode` in `shared/settings.ts` are the single list of template modes (used by `isViewMode` and the main process's `needsRenderWindow`). `renderer/templateSources.ts` maps each of them to
  `stop`, `autoLoad` and `wire` (`Record<TemplateMode, ...>`, so a missing row does not compile). `connect()` is a few named steps (`choosePort`, `establishSession`, `enterConnectedState`, `startSavedContent`,
  `handleConnectFailure`); the Web Serial session (open, close, disconnect listener) lives in `serialSession.ts`. The coverage gate counts every file under `src/` and excludes wiring explicitly, by group and with a reason.
- **Consequences:** a new template source needs one row in `TEMPLATE_SOURCES` (and in `SOURCES` in the main process) instead of edits in several `if` chains. Reconnect, failure and connection-loss behaviour of `connect()` is covered by
  `connection.test.ts`. Afterwards the Electron wiring, the preloads, the renderer entry point, the serial session (fake `SerialPort`), scene and render loop were covered as well (mocks and fakes, no real Electron or panel). Only `controls/switcherSettings.ts` and the template page scripts stay excluded because they need a real DOM. The log line after connecting names the mode with its title (`Starting the Steam card ...`) instead of the older per-mode wording.

## D29. One shared IPC for the template sources (2026-12-06)

- **Why:** `steamIpc.ts`, `claudeIpc.ts`, `unraidIpc.ts` and `weatherIpc.ts` repeated the same authorization, `StartGuard` flow, stop, view position, capture and "painted" relay (about 60 % of each file). A fix had to be made four times and
  none of it was tested.
- **Decision:** `TemplateSourceIpc` (`main/templateSourceIpc.ts`) owns that part; `ipcMain`, the window and the template host are injected, so it is Electron-free and covered at 100 % by one test that runs for all four sources.
  Each `<name>Ipc.ts` keeps only what is specific: its secret, `status`, the arguments and checks of `start`, and when the badge says "connected". Channel names (`steam:stop`, ...) and the preload bridges are unchanged.
- **Consequences:** a new template source adds a small `<name>Ipc.ts`, not a copy of 150 lines. The per-source files stay outside the coverage gate (real `ipcMain`, key stores); their start-up is checked by hand (`npm start`).

## D30. Shared renderer flows for the template sources (2026-12-06)

- **Why:** `steam.ts`, `claude.ts`, `unraid.ts` and `weather.ts` each had the same `userMessage`, the same `set<Name>Connected`, the same 30-line start flow with its failure rollback, the same "delete the secret" flow and the same two signal handlers.
- **Decision:** `templateCard.ts` holds them once (`startTemplateCard`, `removeStoredSecret`, `wireCardSignals`, `setCardConnected`) and is covered at 100 % (`templateCard.test.ts`); `ipcErrors.ts` has the IPC error text. The per-source modules keep their form, the schema of their
  status, and what really differs (Weather also remembers the place and keeps the button disabled without a selection). The registry (D28) lost `setConnected`: the badge is shared.
- **Consequences:** a change to the start or rollback behaviour is made once. The sources shrank by about 40 lines each, the forms themselves are still wiring and stay outside the coverage gate.

## D32. RSS feeds: a list of feeds, merged newest first, an own small feed reader, a check before an address is saved (2026-12-07)

- **Goal:** the latest changes of several RSS feeds on the panel: title and a short text per entry, long text cut after three lines with an ellipsis, at first only as many entries as fit (like the Steam friend list; replaced by pages, see "Merge and pages"), every feed
  asked every 5 minutes, the look of the LibreHardwareMonitor card with the same colour switcher, and a feed address checked (valid, reachable, parseable) when it is entered.
- **Feed reader:** the app has no runtime dependency besides zod and the main process has no `DOMParser`, so `shared/rssFeed.ts` reads RSS 2.0, RSS 1.0 (RDF) and Atom itself. A feed is third-party data, so the reader is built for hostile input: a DOCTYPE
  is skipped without interpreting it (no entity definitions, no external entities, so no entity expansion), only the five XML entities and numeric references are decoded, depth (32), element count (50 000) and tag length (4096) are bounded,
  every scan is linear, `<script>`/`<style>` blocks and tags are removed from texts and the body is capped at 2 MiB by the client. The encoding comes from the XML declaration (German feeds are often ISO-8859-1). A new dependency was rejected (AGENTS.md).
- **Check on input:** `rss:check` runs the same `fetchFeed` as polling and returns a result with a stable `reason` code; the renderer words it. The address must be http(s) without credentials. An empty feed is accepted (it is a valid feed). The check
  is also the only place an address leaves the PC before it is saved. Redirects are followed (feeds move from http to https or to a feed proxy; no credential is sent, unlike D22 and D31).
- **Merge and pages:** the entries of all feeds are merged into one list, newest first (undated entries after the dated ones, a date in the future counts as now, duplicates of one feed dropped, every feed sorted by date before its newest 9 are taken, up to 9 per card). Three entries left
  spare room below, so the list has pages: 3 entries per page in rows of equal height (3 pages at most), the pages turn every 30, 60 or 100 s (dropdown, `rssPageSeconds`, `rss:setPageSeconds`, no new request) and a footer reads "Page n of N".
  The title gets up to 3 lines (fewer when short), the text the lines that are left in the row (computed in the template from the real line heights; a short title therefore gives the text 4 or more lines); what is cut ends in an ellipsis. With
  one page there is no footer. The footer is English ("Page n of N") because UI text is English (AGENTS.md). Every page turn repaints the display (about 2 s on the serial link), so the shortest time is 30 s. Besides the title and the short
  text each entry carries the name of its feed and its date on a small line (it tells the feeds apart and is easy to drop).
- **Polling:** one timer per feed, 5 minutes (`RSS_POLL_INTERVAL_MS`), a request timeout of 10 s. The first card waits for every feed to answer or fail once, so a start paints the display once instead of once per feed. A failing feed keeps its entries
  (retry 30 s doubling up to 5 min, 15 min after HTTP 429); the card is marked stale when every feed fails; a card without any entry is a message. The last answer of every feed survives `stop()`/`start()` (D25), so the switcher does not ask a
  server again inside its 5 minutes.
- **Colour and theme:** the same model as D31 (256-hue slider, separate Dark/Light dropdown, `lhmPalette`), reused as is (`rssHue`, `rssTheme`, `rss:setStyle`); the default is RSS orange on dark.
- **Storage:** the addresses are an ordinary setting (`rssFeeds`, up to 8), re-validated in main with every `rss:start`. They can carry a private token and are not encrypted (like the Unraid address); they are never logged, and an error never contains one.
  The mode is offered in the tray and the switcher as soon as one feed is saved (each was checked when it was added).
- **Consequences:** `shared/rss.ts`, `shared/rssFeed.ts`, `rss/api.ts`, `rss/service.ts`, `rssIpc.ts` and the renderer modules are covered at 100 %; `rssFeedList.ts` (DOM rows) and the page script are excluded (D28). Feeds in JSON Feed format,
  images and feeds behind a login are not supported.

## D31. LibreHardwareMonitor: `data.json` from the user's own LHM web server, optional Basic Auth, waits for the API (2026-12-07)

- **Goal:** the PC's own sensors (CPU, GPU, RAM, drives) on the panel. [LibreHardwareMonitor](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor) reads them and has a built-in web server
  (Options › Remote Web Server). The app does not read sensors itself (that needs a driver and administrator rights); it only reads that web server. LHM is installed and started by the user.
- **Endpoint:** `GET http://<host>:<port>/data.json` (the node tree LHM's own web page uses), default `localhost:8085`. It is not a documented API: the tree is parsed leniently (`parseLhmTree`: nodes with `HardwareId`
  start a hardware, nodes with `SensorId` add a sensor; depth and node count bounded) and the values are read from `RawValue` (newer versions, numbers) or from the localized `Value` text of older versions
  (`50,5 °C`, `18,5 GB`; °F converted). The sensors are picked by name with fallbacks per vendor, so a missing sensor becomes a placeholder, never a wrong number. Host and port are typed by the user and re-validated in main
  (`normalizeLhmEndpoint`: host name or IP only, origin only, fixed path, as in D22); redirects are refused, requests time out after 3 s and the body is capped at 4 MiB. LHM's web server has **no https**
  (its listener registers only `http://<ip>:<port>/` and serves `data.json` at the root). The host field therefore takes an **optional** `http://` or `https://` in front of the host (2026-12-07): without one `http://`
  is used as before; `https://` is for a reverse proxy the user puts in front of LHM, which must serve the root path (no sub-path support) with a certificate Windows trusts (no self-signed bypass, as in D22).
  Over `https://` the form does not warn about the login, and the waiting card names the proxy and the certificate instead of LHM's own setting.
- **Authentication:** optional. LHM can protect its web server with HTTP Basic Auth; user name and password are stored together (`user:password`) in a `KeyStore` (`userData/lhm-login.bin`, `safeStorage`),
  never sent to the renderer and never logged. 401/403 shows "Login required" (no login stored) or "Login rejected" and **stops** polling until a login is saved. The form warns that a login to another PC travels unencrypted.
- **Waiting for the API:** unlike the other sources, the API is local and often starts after the app (autostart at login). `network` and `server` errors therefore mean "not running yet": the card shows the styled
  **"Waiting for LibreHardwareMonitor API..."** card (reason `offline`) and retries every 3 s for 2 minutes, then every 15 s, without giving up, and switches to the numbers with the first answer. Once numbers were shown, a short
  outage keeps them (marked stale after 3 failed polls); after 30 s without an answer the waiting card returns. An answer that is not LHM data (wrong port) shows "Unexpected answer" and backs off from 5 s to 60 s. A resume from sleep
  refreshes after 2 s and gives a waiting run the fast pace again.
- **Polling:** every **2 s** while the source is active (the source is local; values are rounded so the card changes only when something visible changes, D4). Nothing is remembered over `stop()`/`start()` (D25): the
  requests go to the user's own PC, like Unraid.
- **Card:** layout after a mockup (header "LibreHW" with a Live/Stale badge; CPU with core count, temperature, load, clock and power; GPU with short name, temperature, load and VRAM),
  plus a **RAM card above the drives** in the same style (RAM matters more than the drives). With several GPUs the one with the most VRAM is shown. **All drives are rendered, and the rows that do not fit in
  height are hidden** from the first one that does not fit (two drives are enough on the panel). Portrait stacks the cards; landscape has two columns (CPU and GPU left, RAM and drives right).
- **Colour and theme:** a slider with **256 hues** (`lhmHue` 0 to 255) drives the primary and secondary colours of the card, and a **separate Dark/Light dropdown** (`lhmTheme`) picks the theme; a first
  idea that had the slider run from black over the hues to white was dropped. `lhmPalette` (`shared/lhmTheme.ts`, zod-free) derives every CSS variable from the two, the template sets them with `style.setProperty`
  (CSP, no inline styles). Changing them restyles the running card via `lhm:setStyle` without a request.
- **Cards, layout and responsive detail (2026-12-07):** the cards (CPU, GPU, RAM, Harddrives, Network) are not fixed. A **badge box** in the LHM form (the same drag-and-drop control as the Content Source Switcher's rotation, now
  the generic `controls/badgeList.ts` with `shared/badgeList.ts`) picks which cards are on the screen and in which order: one to four (`LHM_MAX_CARDS`, a fixed limit so that later cards fit the same mechanism), CPU, GPU and RAM by default for a new installation (`lhmLayout`; saved layouts stay as they are). Network was added as the fifth card: it shows the adapter that moved the most data (virtual adapters stay out of the way), speeds rounded to whole KB/s so that an idle link does not redraw the card.
  The card height is shared equally; each card **adapts to its own height** instead of having several versions: the page uses container queries on the card (size container) with the levels basic / M / L / XL, so the portrait quarter, third,
  half and full screen are served by one markup. With four cards in the classic order the portrait layout is pixel-identical to before (the minimum heights of the basic block are the measured heights of that layout). Extras were chosen
  to make sense, not to fill space, and stay empty otherwise: CPU thread loads, peak clock, power; GPU video memory bar, power, clocks and the other GPUs; RAM virtual memory (the `/vram` node), free memory and module count; more drives wherever
  they fit. **RAM frequency is not shown: LHM does not report it** (its memory modules list SPD timings and a temperature only). Known, accepted consequence: in landscape with four cards CPU and GPU, which already had spare height, now show the
  M level too. Changing the layout applies without a new request (`lhm:setLayout`).
- **Availability:** the source appears in the tray menu and the Content Source Switcher only after it was loaded once (`lhmConfigured`), so it is not offered on PCs without LHM.
- **Consequences:** a change in LHM's tree or sensor names can empty single values; the anonymized fixture `src/shared/fixtures/lhm-data.json` (the structure of a real tree; host name and hardware names replaced, network adapters removed) keeps
  the mapping tested. `lhm.ts`, `lhmView.ts`, `lhmTheme.ts`, `lhm/api.ts`, `lhm/service.ts`, `lhmIpc.ts` (mocked Electron) and the renderer modules are covered at 100 %; only the page script is excluded, like every template (D28).

## D33. Never let Chromium treat a covered or unfocused window as hidden (2026-12-09)

- **Symptom (it came back once, hence this entry):** a screen switched from the tray did nothing until the user focused the window, and a window opened by autostart did not render until it was focused.
- **Cause:** Chromium's native window occlusion on Windows. A window that other windows cover (the ghost window at its default position, or a window shown at login that Windows did not focus) counts as hidden: no frames, `capturePage()` fails. `setBackgroundThrottling(false)` only covers timers and does not help.
- **Decision:** `main.ts` sets `disable-features=CalculateNativeWinOcclusion`, `disable-backgrounding-occluded-windows` and `disable-renderer-backgrounding` before `app.ready`. A test in `main.test.ts` pins them.
- **Consequences:** do not remove or "clean up" these switches; any new way of hiding or covering the window must be checked against a tray switch while another window is in front. Slightly more GPU/CPU use while the window is covered, which is the intended permanent-display behaviour (D11).
- **Since D54** nothing that is captured lives in the main window any more (no ghost window). The switches stay all the same: whether they are still needed was not checked.

## D34. Discord: the user's own bot on the official gateway, one server instead of a friends list (2026-12-09)

- **Goal:** a Discord "second screen" after a mockup: server rail and header with the online count, an active voice channel with avatars, the newest message of a channel and a list of **online friends** with their activity.
- **Data source:** Discord gives **no friends list and no presence of friends** to apps. The only ways to them are a user token (self-botting, against Discord's terms, accounts get banned) or the local client's RPC
  (needs Discord's approval of the app, only for testers of one's own app, and Discord no longer recommends it for new projects). The server widget (`widget.json`) needs no key but gives no activities, no voice members and no
  messages. The choice is **an own bot on the official gateway** (inviting it needs the Manage Server permission), so the card shows the **members of one server** instead of friends: what a bot may see, live, and
  everything the mockup has except the friends. Each user creates their own application and bot (like the Steam key, D20); no shared bot or token exists.
- **Gateway instead of polling:** presences and voice states exist only on the gateway, so the main process keeps one WebSocket (API v10, JSON, no compression) while the card runs: Electron's `net.WebSocket` (Chromium's network stack: system proxy
  and certificate store, no dependency). The client (`discord/gateway.ts`) implements the documented lifecycle itself (Hello, Identify, jittered heartbeats, zombie detection, Resume with `resume_gateway_url`, Reconnect, Invalid Session, the close
  codes that forbid a reconnect) instead of a library such as discord.js (a large runtime dependency, AGENTS.md). REST (`discord.com/api/v10`) is used for the gateway address with the identify budget, the dropdowns and the newest message at the start.
  The User-Agent is `DiscordBot (Glimmer, 1)` (Discord asks for `DiscordBot ($url, $version)`; the app has no public address).
- **Intents (least privilege):** GUILDS, GUILD_MEMBERS, GUILD_VOICE_STATES and GUILD_PRESENCES always; GUILD_MESSAGES and MESSAGE_CONTENT only when a channel is picked. GUILD_MEMBERS, GUILD_PRESENCES and MESSAGE_CONTENT are privileged switches
  the user turns on in the Developer Portal (no verification below 100 servers). Missing intents close the gateway with 4014; the card says so. The invite asks for View Channels and Read Message History only, so a leaked token cannot write.
- **Identify budget and the switcher (D25):** Discord allows 1000 identifies a day, and the Content Source Switcher leaves and re-enters the mode every few minutes. `stop()` therefore keeps the connection for **10 minutes** without publishing (`LINGER_MS`);
  a start inside that time shows the current card at once and costs nothing, and a dropped connection is resumed. With no identify left the gateway waits for Discord's reset instead of retrying (a token that exceeds the budget is reset by Discord).
  A rejected token or missing intents are tried again every 10 minutes or at the next start, so fixing them in the portal needs no restart.
- **What the card shows where the mockup had no answer:** people online without bots, those doing something (game, stream, music, voice) first, then by status and name, at most 10 rows (the page hides those that do not fit);
  one activity per person (stream before game before music before custom status) and its running time; at most 3 voice channels by server position with 6 avatars each and a "+n"; the newest normal message or reply of the picked channel
  as plain text (mentions resolved, custom emoji as `:name:`, attachments and stickers as a note). The mockup's server rail, clock and "LIVE" tag were dropped (one server only); the online count in the header has a dot that turns grey when the data is stale.
  Discord's own colours from the mockup are used; no colour switcher like LHM/RSS (easy to add if wanted). Names the gateway does not send for servers above 250 members are requested by ID (op 8, at most every 10 s).
- **Consequences:** names, activities and messages stay in memory and are never logged (logs carry error kinds only). Avatars come from `cdn.discordapp.com` only (`ImageCache` with an allow-list, now shared with Steam).
  `discord.ts`, `discordView.ts`, the `discord/` modules, `discordIpc.ts` (mocked Electron) and the renderer module are covered at 100 %; `discordSelects.ts` (option elements) and the page script are excluded like the other DOM-only files (D28).
  A change of Discord's payloads degrades the card instead of breaking it (lenient schemas that drop broken entries).

## D35. Pi-hole: v6 REST API with one reused session, own password, English card after the mockup (2026-12-10)

- **Goal:** a permanently visible Pi-hole card (key figures, status, top lists, query history, upstream DNS) on the second screen, after a portrait and a landscape mockup.
- **API (v6 only):** the request shapes were taken from the OpenAPI document that the instance itself serves, not from memory; the old `admin/api.php` is not supported. Every call needs a session: `POST /api/auth {password}` returns a session id that is sent as `X-FTL-SID`.
  The password is the web interface password or, better, an **app password** (revocable, needed with two-factor login); it is stored like the other secrets (`userData/pihole-password.bin`, `safeStorage`, never sent to the renderer).
- **Session handling:** Pi-hole v6 allows only a limited number of sessions (more answer 429) and a session lasts 30 minutes after its last use. A login per poll would fill them up, so `PiholeApi` keeps the session id, logs in again once when a request is refused as unauthorised,
  and `PiholeService.stop()` ends it with `DELETE /api/auth` (best effort, 3 s). A session that is opened while `stop()` runs is closed at once. A hard quit of the app leaves its session to expire by itself (30 min). The id is memory only.
- **Polling:** every 30 s (the figures are rolling 24-hour values that change slowly). Seven parallel requests per poll; only the summary is required, a missing or changed section becomes `null` and its part of the card stays empty
  (lenient schemas, like Unraid). Errors: auth (400/401) shows "password rejected" and stops until a new password is saved; 429 waits from 60 s; network/server failures back off 10 s to 5 min and mark the card stale after 3 polls.
- **What the card shows where the mockup had no answer:** the numbers are **Pi-hole's rolling 24 hours**, not "since midnight", and the footers say "last 24 h". The mockup's footers ("IPv4/v6", "12 Blocklisten", "Cache 34,2 %" under the percentage) became values the API really delivers:
  clients and queries per second, unique domains, the age of the gravity list; the cache share moved into the header pill with the upstream answer time. All text is English like the rest of the app (the mockup was German); numbers use the app's usual English format.
  The graph shows total and blocked queries on **one shared y scale**, so the blocked share is visible, with the peak marked and its time named. "Most requested" is called **Top permitted**, because Pi-hole's list contains only answered, not blocked queries.
  The mockup's Tailwind and web fonts are not used (the template page has no network): the same palette is plain CSS, the font is the system one. Fixed Pi-hole colours, no colour switcher (like Discord, D34).
- **Not built:** enabling or disabling blocking from the app (read-only on purpose), self-signed `https://` certificates (like Unraid, D21), several Pi-holes, per-client names beyond what Pi-hole reports.
- **Consequences:** domain and client names stay in memory and are never logged (logs carry error kinds only). `pihole.ts`, `piholeView.ts`, the `pihole/` modules, `piholeIpc.ts` and the renderer module are covered at 100 %; the page script is excluded like the other DOM-only files (D28).
  The code was **not run against the real Pi-hole** (no password was available when it was built); it follows the instance's own API document and is tested with fakes. The first live test is Content › Pi-hole with the address and password.

## D36. Media Player: Windows SMTC through a native library in a worker thread (2026-12-10)

- **Goal:** the music that is playing on the PC on the second screen (cover, title, artist, album, progress), after a portrait and a landscape mockup, with a good ready-made library.
- **Dependency (the rule had to give way):** until now `zod` was the only runtime dependency. Reading the media sessions of Windows needs the WinRT API `Windows.Media.Control`, which Node and Electron do not expose. A library was **explicitly approved**, so
  `@coooookies/windows-smtc-monitor` (MIT, N-API, prebuilt binaries for win32 x64, ia32 and arm64, events for sessions, media, playback and timeline) is used. The alternative, a PowerShell script that calls WinRT, was rejected: a process start per poll and no events.
  It is the only runtime package that is not bundled: esbuild keeps it external for the worker, `build.files` ships `node_modules/@coooookies/**/*`, `build.asarUnpack` unpacks the `.node` files (a native module cannot be loaded from inside the asar). A packaged `--dir` build was checked and renders the card.
- **Worker thread:** the library's calls block the calling thread, so it runs in `dist/mediaplayerWorker.js` and talks to the main process by messages only. Every message is parsed again with Zod (`wire.ts`); the worker never receives messages (the service just terminates it).
  If the library cannot start (not Windows, missing binary) the worker says `fatal` and the card says "unsupported". A dead worker is restarted with a backoff (2 s doubling to 60 s), after two failures the card says "not responding".
- **Time:** Windows reports a position and a duration but **no time at which the position was valid** (the library's `lastUpdatedTime` is only "now") and no playback rate. The position is therefore stamped with the arrival of the report and the page counts on from there while the player is playing.
  A report that the running clock would have produced itself (within 2 s) publishes nothing, so a player that reports every second causes no repaint and no new cover transfer. **Known limit:** a track that is already playing when the app first listens shows the position of its last report until the next one (seek, pause, next track).
  This was not checked with a real Spotify (a fake SMTC player was used for the live tests).
- **Which session:** a playing one (the one Windows treats as current when several play), else the current one, never one without title and artist. The mode needs no setup, so it is **always offered** (no `ScreenModeSources` field); with nothing playing the card says "Nothing playing".
- **Worker lifetime:** like Discord (D25/D34) the worker lingers 10 minutes after `stop()` without publishing, so switching away and back does not restart the library and lose the stamps. `refreshSoon` (resume from sleep) restarts it.
- **Cover:** passed through unchanged as a data URL after a check of the first bytes (BMP, JPEG, PNG, GIF, WebP; at most 3 MiB). `nativeImage` cannot read BMP, which Windows often delivers, but Chromium can; re-encoding was not needed. The CSP gets `img-src data:` only.
  The cover format from a real player is **not verified live** (the fake player had no cover); the BMP path was checked with a generated file.
- **What the card shows where the mockup had no answer:** the mockup's "LOSSLESS" badge has no data source in SMTC and became the **player's name** (Spotify, Chrome, ...; the app id cut to a readable name); the "Now Playing" pill says "Paused" or "Stopped" accordingly.
  All text is English like the rest of the app (the mockup was German). The mockup's Tailwind and web fonts are not used (no network in the page): the same design as plain CSS with system fonts, landscape from a width of 400 px like the mockup's breakpoint. Fixed colours, no colour switcher (like Discord, D34).
  Without a duration (a live stream) the whole progress footer is hidden.
- **Not built:** controls (play, next; the mockup has none), volume, lyrics, a choice of the player, several players at once.
- **Consequences:** titles and covers stay in memory and are never logged. `mediaplayer.ts`, `mediaplayerView.ts`, `main/mediaplayer/{wire,sessionBook,service}.ts`, `mediaplayerIpc.ts` and the renderer module are covered at 100 %; `worker.ts` (only connects the library to the tested `wire.ts`) and the page script are excluded like the other thin or DOM-only files (D28).

## D37. Clock replaces the test pattern as the default content; two colour sliders (2026-12-10)

- **Goal:** a clock instead of the test pattern in the dropdown, after a portrait mockup (orange and turquoise accents), with the two accents changeable and a landscape layout. The test pattern code should stay for later hardware work.
- **Test pattern kept, hidden:** `"test"` stays in `ScreenModeSchema` and the scene/loop code is untouched. The dropdown has it as `<option hidden>` (so code can still select it), `availableScreenModes` (tray, switcher) no longer offers it, `DEFAULT_SETTINGS.screenMode` and the fallback of `parseScreenMode` are `"clock"`,
  and a saved `"test"` is read as `"clock"` (otherwise the dropdown would show a mode it does not list). The hardware test needed the dropdown, so dev builds got `window.__turing.showTestPattern()`, which `cdp-hwtest.mjs` calls.
- **Shape of the source:** a template source without a data source. `ClockService` only publishes the look (`{ style: { primary, secondary } }`) and republishes on `clock:setStyle`; the page counts the time itself with `mountTickingCard` (checked every 500 ms so a second is never skipped, repainted once per second). No polling, no secret, no memo (D25 does not apply). Always offered, like the Media Player.
  The card never reports "connected" (the badge would say nothing true). `refreshSoon` is empty: after a sleep the page's next tick shows the right time.
- **Colours:** the two accents are two slider positions on the 256-step colour wheel of LHM/RSS (`LhmHueSchema`, the slider and swatch controls are reused). `clockTheme.ts` derives six CSS variables from them (accent, end of the seconds-bar gradient, its glow, the two ambient glows) and lifts blue/violet a little so they stay readable.
  The defaults (positions 12 and 141 = 16.9° and 198.0°) are the nearest steps to the mockup's #FF6B2C and #38BDF8. Dark only (the mockup is an OLED design); no theme dropdown. The gradients of the mockup (two radial glows, the bar gradient and its shadow) stay and follow the sliders; a markup test checks that no accent colour is hard-coded.
- **Layout:** portrait as in the mockup. Landscape (`@media (orientation: landscape)`, 480×320): header on top, the time on the left, the two progress tiles and the UTC/Unix strip stacked on the right, the glows moved behind the time and the tiles. The digits are sized by the width of their box (`container-type: inline-size`, `cqw`), so they fit both orientations whichever monospace face the PC has.
- **Details that were open:** all text English like the rest of the app (the mockup was German: "Thu · 10 Dec 2026", "CW 50", "Day 344", "Local time"); percentages are computed, so the mockup's fixed 94.2 % reads 94.1 % at that time; the day progress ignores clock-change days (23/25 h), the year progress does not.
- **Legibility (after the first look on the panel: "too small, hard to read"):** the mockup's 9–11 px texts are too small for a 3.5" panel. Texts are 12–16 px (the digits scale with the box), bolder and brighter (80–100 % white instead of 35–60 %), the seconds bar is 6 px, and the weekday is the short form so the larger date still fits next to the week badge.
- **Cost:** three small regions change each second (seconds, seconds bar, Unix time), so the display is touched once per second. Not checked on the real panel.
- **Consequences:** `shared/clock*.ts`, `main/clock/service.ts`, `clockIpc.ts` and the renderer modules are covered at 100 %; the page script is excluded like the other templates, a markup test keeps page and script in step.

- **Minimal variant (2026-12-11):** a checkbox in the Clock form (setting `clockMinimal`, default off; `ClockCard` is now `{ style, minimal }`, `clock:start` and `clock:setStyle` take it as a third boolean argument). The page adds the class `minimal` to the card: the calendar week and the lower tiles (day and year progress, UTC, Unix) are hidden, the date line, the time with "Local time" and the seconds bar stay. The time block is laid over the whole card (`position: absolute`) so it is centered on the screen and not on the space below the date line; the primary glow moves behind it. Switching the box repaints the card at once (no new start) and saves the setting. The secondary colour tints nothing in this variant (only the lower glow). Not checked on the real panel.

## D38. App window in the look of the Clock; two colour sliders in the settings (2026-12-11)

- **Goal:** the green Material theme of the window replaced by the style of the Clock card (near-black, two accents, soft glows) and the two accents choosable in the settings.
- **Colours:** two settings `appHuePrimary` and `appHueSecondary` (slider positions 0–255, the same `LhmHueSchema` and slider control as the Clock form; defaults = the Clock's orange and turquoise; older saved settings stay complete). `shared/appTheme.ts` turns them into three CSS variables (`--primary`, its hover colour, `--secondary`) by reusing `clockPalette`, so window and card use exactly the same colours. `appThemeForm.ts` sets them on the root element (`style.setProperty`, which the strict CSP allows) and paints the slider swatches.
- **Style sheet:** `styles.css` carries the defaults, so there is no flash of another colour before the settings load. Everything else is mixed from the three variables with `color-mix` (soft badge colours, the two background glows). Surfaces are fixed neutral near-black tokens; cards and the top bar are translucent white (glass), the dialog and secondary buttons are opaque. The glows are `radial-gradient`s on the body, fixed to the window. The dark text on a primary button is a fixed near-black, which stays readable at every slider position because `clockPalette` lifts blue and violet.
- **Live preview:** unlike the Clock card (repainted on release, because every repaint of the display costs about two seconds), the window repaints while the slider moves; the colours are saved on release. The app colours do not change what is sent to the display.
- **Details that were open:** the "connected" dot uses the secondary accent instead of green (no fixed green is left in the window; the "not connected" dot stays the error colour); the sliders sit in the settings dialog below the display calibration; labels say "App primary/secondary color" so they are not confused with the Clock's.
- **Consequences:** `shared/appTheme.ts`, `appThemeForm.ts` and the dialog wiring are covered at 100 %; the style sheet is not tested (checked by eye in a browser, not yet in the packaged app).

## D39. OpenRouter: usage statistics through a management key, three small requests every 5 minutes (2026-12-11)

- **Goal:** an OpenRouter usage card (cost, tokens, requests, last seven days, models) after a portrait and a landscape mockup. The API was checked with Context7 (OpenRouter's own documentation) before building.
- **Which API:** `POST /api/v1/analytics/query` (daily totals, and the totals per model) and `GET /api/v1/credits` (balance) answer what the mockup shows; all of them need a **management key** (a normal key gets 403 "Only management keys can perform this operation"). A management key cannot make completion requests, so it cannot spend credits; the form recommends a read-only access level and an expiry. `GET /api/v1/activity` was rejected: it only covers completed UTC days, not today. Reading usage and credits has no documented rate limit.
- **What is requested:** per cycle (every 5 minutes, the numbers move slowly) two analytics queries in parallel (daily rows from the start of the month, or from six days ago when that reaches further back; the four models of the month with the highest `total_usage`) and the balance. The balance is optional: any failure of that request gives a card with "Balance —", the rest is unaffected. Every row is validated one by one (`lenientRows`); rows that do not fit are dropped, but an answer with rows of which none fits is a `shape` failure.
- **What the mockup had no answer to:**
  - **Latency** ("Latenz Ø 420 ms") does not exist in the API; the footer shows the credit balance instead.
  - **Budget** ("/$25"): OpenRouter has no account-wide monthly budget. It is an optional setting (`openrouterBudget`, a text field with `inputmode="decimal"`, up to 1 000 000 USD, comma or point), checked again in main (`OpenrouterBudgetSchema`). Without it the cost tile shows no percentage and no bar. The text caps the share at 999 %, the bar at 100 %.
  - **Period:** UTC months and UTC days, because that is how the API cuts them; the card says so only through the month label. English text and `$14.82` formatting like the other cards (the mockup was German).
  - **Model names:** `modelDisplayName` turns `anthropic/claude-3.5-sonnet:beta` into "Claude 3.5 Sonnet" (vendor and variant removed, brand spellings like GPT, DeepSeek, Gemini); unknown slugs are title-cased and cut to 48 characters.
  - **Colours:** fixed (the lime and violet of the mockup), no colour switcher; plain CSS and system fonts instead of Tailwind and web fonts (the page has no network). Texts are at least 10 px (the legibility lesson of the Clock, D37).
- **Security:** the host is fixed in the client (`https://openrouter.ai/api/v1`); nothing the renderer sends names a host. `redirect: "error"`, 15 s timeout, 512 KiB body limit. The key is encrypted in `userData/openrouter-key.bin` (`KeyStore`, pattern `sk-or-…`), never sent to the renderer, never logged; errors carry a kind and a status only. A 401 or 403 publishes a message card ("Key rejected" / "Management key needed"), stops the polling and drops the remembered response (so a new key never shows the old account's numbers).
- **Polling like Claude (D25):** the last good response survives `stop()`/`start()` of the Content Source Switcher (no new request while it is fresh, 60 s minimum gap), backoff 30 s to 10 min, 429 5 to 30 min, outdated after two failed refreshes. The budget is not part of the remembered response, so a changed budget applies at once.
- **Verified by hand (2026-12-11):** the card ran with a real management key and everything works, so the assumptions taken from the documentation (row key `model`, time key `date__day`, the current UTC day in the daily rollup, numbers possibly as strings) held. Sample data was looked at in a browser at 320×480 and 480×320 (portrait, landscape, outdated, no budget, no models, far over budget, message); the panel itself was not looked at.
- **Consequences:** `shared/openrouter*.ts`, `main/openrouter/*`, `openrouterIpc.ts` and the renderer module are covered at 100 %; the page script is excluded like the other templates, a markup test keeps page and script in step.

## D40. Windows colours for the app, source cards follow the app colours (2026-12-11)

- **Goal:** an option to take the Windows colours instead of choosing a primary and a secondary colour, and the sources with a colour choice (Clock, LHM, RSS) should follow the app colours by default.
- **Hue only:** the palettes fix saturation and lightness, so only the hue of the accent can be taken over. Electron gives one accent colour (`systemPreferences.getAccentColor()`, event `accent-color-changed`), so the secondary colour is the primary plus the distance of the two default colours (129 of 256 steps). A grey accent (chroma below 16) has no hue and gives the default colours. `nativeTheme` only knows dark/light, so it is not used; the Dark/Light dropdown of LHM and RSS is untouched.
- **Effective and own colours:** the sliders always show the colours in use (locked and greyed while borrowed); the user's own colours are remembered separately and saved as such, so unticking restores them. `colorFollowLogic.ts` is the one DOM-free follower used by the app form and the three source forms.
- **Mapping (changed by D41: LHM and RSS take both colours):** Clock takes both colours as they are, LHM and RSS the primary colour (changed after the first version: both one-colour cards must look alike; the first version let LHM take the secondary colour to keep its cyan default). With the default app colours the LHM card therefore turns from cyan to orange; its stored own colour is kept and returns when the checkbox is unticked.
- **Settings:** `appUseWindowColors` (default off), `clockUseAppColors`, `lhmUseAppColors`, `rssUseAppColors` (default on; old saved settings stay complete). The reset button switches the Windows option off and restores 12/141.
- **IPC:** invoke `app:getAccentColor` (sender check, no arguments, answer validated in the renderer) and event `system:accentColor`. The renderer repaints the window while a slider moves but saves and recolours the cards on release (a display repaint costs about two seconds).
- **Details that were open:** which colour LHM and RSS take (above); the default-on checkboxes change the look of existing installs once the app colours differ from the defaults; the real accent read on the development PC varied between a purple and a grey value, so the grey fallback matters.
- **Consequences:** the new modules and the changed forms are covered at 100 %; checked in the real app over the debugger (toggle, live accent events, per-source untick, reset, restart).

## D41. LHM and RSS get a secondary colour and a soft gradient like the Clock (2026-12-11)

- **Goal:** a secondary colour for the LibreHardwareMonitor and RSS cards with the same choice logic as the Clock (own colours or the app colours), and a subtle gradient like the Clock for both views. In the same step both cards take the **primary** app colour as their accent (before, LHM took the secondary one, see D40), and the secondary app colour as their secondary colour.
- **Shape:** `LhmStyle` is `{ hue, hue2, theme }` (`hue2` = secondary, 0–255, same slider and `LhmHueSchema`); the settings `lhmHue2` and `rssHue2` are new (old saved settings stay complete); the IPC channels `lhm:start`, `lhm:setStyle`, `rss:start` and `rss:setStyle` take `hue2` right after `hue`. `cardColorsFromApp` (shared/appTheme.ts) replaces the two single-colour mapping functions of D40; the forms use `colorFollowLogic` with the pair `{ hue, hue2 }`, so the checkbox locks and restores both sliders together.
- **Defaults of the own colours:** LHM 132 / 5, RSS 21 / 150 (the secondary is the primary plus the app's distance of 129 steps). With "Use the app colors" on (the default) the cards show the app colours instead.
- **Gradient:** the palette gets `--ambient` and `--ambient-2` (the accents at 20 % and 16 % opacity on dark, 12 % and 10 % on light) and `--accent-2` (swatch of the second slider). The page body paints two radial gradients (primary behind the upper part, secondary at the lower left) over the surface colour; in the dark theme both cards take over the look of the Clock tiles so the three sources look of one piece (first 70 % of the tinted surface colour, then black 55 %, both rejected: pink text on a violet ground was hard to read, and a tinted ground does not suit black glass): page `#07090d` (`--page`), tiles `rgba(255,255,255,0.04)` with an edge of `rgba(255,255,255,0.16)` and 12 px radius (`--panel`, `--panel-line`), header icon and waiting-card icon likewise, badge `rgba(255,255,255,0.08)` / `0.2` (`--chip`), bar tracks `rgba(255,255,255,0.14)` (`--track`), no coloured shadow around the tiles, gradient strength 12 % and 8 % as on the Clock. The light theme keeps the tinted surfaces with white tiles (60 % / 50 %). Static, no animation, so the display cost does not change. Looked at in a browser with the real style sheet; not yet on the panel.
- **Details that were open:** first the secondary colour only tinted the gradient; now it also colours the vector icons and temperatures (`--icon-2`: the hue of the secondary, saturation 85 % dark / 90 % light, the lightness the accent has at that hue, so about the same brightness as before) and the sublines (`--subline-2`: the hue of the secondary, the lightness of `--on-surface-variant`, 71 % dark / 36 % light, with a somewhat higher saturation so the hue shows) — never the raw secondary colour of the swatch. LHM: card icons, header icon, temperatures, detail and stat-label lines, waiting card; RSS: header icon, dates, entry texts, page indicator, waiting card. Bars, big numbers and the RSS feed name stay in the primary colour; the opacity values are a bit higher than the Clock's (8–12 %) because the panels cover most of the page; the light theme gets a gradient too, weaker than the dark one; the second slider sits under the first, labelled "Primary color" and "Secondary color".
- **Consequences:** the changed modules stay covered at 100 %; the style sheets are checked by a small markup test (gradient variables) and by eye.

## D42. New default app colours: blue and light blue (2026-12-11, superseded by D44)

- **Why:** a pair of colours (primary 155, secondary 140: a blue of 218° and a light blue of 197°) was chosen as the default, so "Restore default colors" and a fresh installation give this look.
- **What:** `APP_DEFAULT_STYLE` in `shared/appTheme.ts` is now `{ primary: 155, secondary: 140 }` (no longer the Clock's pair); the style sheet carries the same colours as its start values. It is the default of the settings, the target of the reset button and the fallback for a grey Windows accent. The Clock keeps its own default (12 and 141) as the colours of its own, because it only follows the app colours while its box is ticked.
- **Windows secondary:** the distance of the Windows secondary colour from the primary one was derived from the two default colours (129 steps, D40). The new defaults are only 15 steps apart, which would make the two Windows colours nearly equal, so the distance is now the fixed constant 129 (nothing changes for the Windows option).
- **Consequences:** saved settings are untouched. On a fresh installation (or after a reset) the cards that follow the app colours (Clock, LHM, RSS) are blue and light blue until their box is turned off.

## D43. Colour gradients on the LHM bars (2026-12-11)

- **Goal:** the progress bars and bar charts of the LibreHardwareMonitor card with a colour gradient like the seconds bar of the Clock, in the chosen colour.
- **How:** the palette gets `--accent-end` (the accent 16° further round the wheel and 5 % lighter, the same offsets as `--primary-2` of the Clock). `.bar-fill` runs `linear-gradient(to right, --tone, --tone-end)`; the thread bars run from `--tone` at the bottom to `--tone-end` at the height of the load (`to top`, stop at `--load`), so the lighter end is the top of every bar. The glow around the bars stays. Warning and critical bars keep their flat colour (the colour is the message there).
- **Not changed:** the RSS card has no bars; the second colour is not used in the bars.

## D44. Default app colours: green and light blue, the colours of the logo (2026-12-11)

- **Why:** D42 made the blue pair (155 / 140) the default, but the wanted colours are those of the new logo (green and light blue, sliders 78 and 140). "Restore default colors" still gave the old blue, because the default in the code was never changed.
- **What:** `APP_DEFAULT_STYLE` is now `{ primary: 78, secondary: 140 }` (a green of 110° and the same light blue of 197°); the start values of `styles.css` carry the same colours. Everything D42 says about where the default applies (settings default, reset button, grey Windows accent, cards that follow the app colours) stays.
- **Consequences:** settings that were saved earlier keep their colours; one press on "Restore default colors" gives the new pair. A fresh installation starts green and light blue.

## D45. Optional software rendering to save memory, chosen in the settings (2026-12-11)

- **Why:** the app runs permanently. Chromium's GPU process is its biggest single memory item. Users with little memory should be able to trade it for software rendering, without the others noticing anything.
- **Measured** (dev build, window shown, Clock and a website with a page that changes every second, 60 s per run, 3 runs for the Clock and 2 for the website, all processes together): memory 286 to 298 MB with the graphics card, 181 to 186 MB without (Clock), 311 to 318 MB against 212 to 219 MB (website), so about 100 MB less (about 35 %). The processor load did not differ beyond the noise of the runs (Clock 1.6 to 2.3 % of one core with, 1.4 to 2.9 % without; website 1.9 % against 1.8 %). An earlier single 40 s run that showed about +1 % of a core was noise. The capture works without the GPU (the scene is painted in all runs, also after the restart through the settings).
- **How:** `app.disableHardwareAcceleration()` must be called before `app.ready()`, so the choice cannot live in the renderer's `localStorage`. It is stored in `startup.json` in the user data directory (`{ "softwareRendering": true }`, `shared/startupConfig.ts`, `main/startupConfig.ts`) and read synchronously at the top of `main.ts`. **A missing, unreadable, oversized or invalid file means hardware acceleration, as before**; the file is written through a temporary file and a rename. The settings dialog has a box "Save memory (software rendering)"; it saves the choice (`app:setSoftwareRendering`) and, while the saved choice differs from the one of this run (`app:getRendering`), shows "Restart now" (`app:restart`: `app.relaunch()` without `--start-minimized`, so the window comes up even after an autostart).
- **Consequences:** default is off, so nothing changes for anyone who does not tick the box. The decision about the GPU process is not related to the occlusion switches of D33, which stay. A failed save reports a fixed message (the system's message names the path and with it the user name).
- **Not verified:** exclusive-fullscreen games, sleep and display changes with software rendering (the compositor freezes of D33 were seen with the hardware compositor); the display connected. The box is off by default for that reason.

## D46. Media Player priority: the card takes the display while media plays (2026-12-11)

- **Goal:** the Media Player view whenever media plays, whatever else is on the display, optionally and explained by an info button. The option is the checkbox "Show while media is playing" in the Media Player form (setting `mediaplayerPriority`, off by default).
- **Rule (edge, not level):** when media starts, the current mode is remembered and the Media Player is activated through the same path as the tray menu and the switcher (`activateMode`). When the playback has ended, the remembered mode comes back, but only while the Media Player card is still shown: a source the user picks during the playback stays, and the next playback takes over again. The Content Source Switcher stands still while the option is on and media plays (`decideSwitcherTick` gets `suspended`, the timer is not armed) and counts its full interval from the end of the playback. The rule is `stepPriority` (`shared/mediaplayerPriority.ts`); the renderer glue is `renderer/mediaplayerPriority.ts`.
- **"Dropdown content" reading:** the rotation and the dropdown both change `state.screenMode` (and with it the saved mode), so "what was shown before" is the one thing that is restored: with the rotation on, the rotation then continues from there; with it off, it is the source chosen under Content.
- **Listening while the card is not shown:** the Media Player service only ran while its mode was shown (plus the 10-minute linger, D36). With the option on, `mediaplayer:watch(true)` keeps the worker running and the service reports `mediaplayer:playing` to the window (event based, same worker, no polling, no extra messages while the state is unchanged). Turning it off lets the worker end like after leaving the mode. "Playing" is the session the card would show (`SessionBook.playing`).
- **No grace time:** both changes are reported at once (switching right away is fine for an option that is chosen on purpose). A first version waited 15 s before it said "stopped", so that a track change or a short pause would not flip the display back and forth over the slow serial link (every switch is a full frame); it was removed. **Known consequence:** if a player reports "paused" or "changing" for a moment between two tracks, the display goes back and takes over again; not checked with a real player. If the library cannot start or the media controls do not answer, nothing plays.
- **Waits:** no switch while no display is connected or the settings dialog is open; it catches up when the display connects (`connection.ts`) or the dialog closes. Pausing counts as not playing.
- **Known limit:** the switch changes the saved mode like any other switch, so quitting the app during a playback starts it on the Media Player next time (nothing is restored then). Not checked with a real player and a connected display (the logic is covered by unit tests with a fake worker).

## D47. A view that is created while the window is minimized gets no picture: wake the window invisibly (2026-12-11)

**Replaced by D53 and D54:** the cards and the website render in offscreen windows that do not depend on the main window, so there is no view to wake the window for; the wake was removed from `frameCapture.ts`.

- **Symptom:** the display stayed on its old picture after the Media Player priority (D46) switched while the window was minimized; the log said "View not captured yet after the settle time" and no frame followed. The same happens with every other switch (Content Source Switcher, tray menu, dropdown) while the window is minimized.
- **Cause (measured with a small stand-alone Electron script and in the app, with the flags of D33 set):** a view that already has a compositor surface keeps delivering distinct frames while the window is minimized (as `rendering.md` always said), but a **view that is created while the window is minimized never gets a surface**: `capturePage()` returns an empty image or throws for the whole retry window (8 of 8 captures, and `null` after 4 s in the app). Restoring the window gives the surface; minimizing it again afterwards keeps the frames flowing. The occlusion switches of D33 do not help: a minimized window is not occluded, it is hidden. The tray is not affected (a ghost window is shown, D11).
- **Decision:** the shared frame capturer (`main/frameCapture.ts`, used by the template views and the website view) wakes the window when a capture finds no frame and the window is minimized: `setOpacity(0)`, `setFocusable(false)`, `showInactive()`; after the capture (a frame, or giving up) it does `minimize()`, `setOpacity(1)`, `setFocusable(true)`. Once per capture, so at most about 4 s; a view that has a surface never wakes the window. A destroyed window is left alone.
- **Checked:** the full sequence in the app with the window minimized: the capture of the new view answers at once instead of `null` after 4 s, the window ends minimized, opaque (alpha 255) and focusable. **Not checked:** the look of the taskbar button during the wake (it may flicker for a moment), a window that was maximized before it was minimized, and a real display with a real player.

## D48. Mutation testing with StrykerJS, run by hand (2026-12-12)

- **Decision:** mutation testing is used (this reverses "no mutation testing" of D20). Two dev dependencies were added for it: `@stryker-mutator/core` and `@stryker-mutator/vitest-runner` (10.1.1). No runtime dependency changed; `npm audit` stays clean.
- **Not in CI, not for every change, but at every release:** a full run takes far longer than the unit tests, so it is a command (`npm run test:mutation`, and `npm run test:release` with the coverage run in front), not a CI step and not part of the daily checks. The release checklist ([releasing.md](releasing.md), section 1) runs it before the package is built. The score has no break threshold (`thresholds.break` is `null`; 95 % since D81). The thresholds only colour the report: 90 % high, 75 % low. The run uses `vitest.stryker.config.mts` (the normal Vitest configuration with a 60 s test timeout) because the instrumented code is much slower and the seeded PixelDiff test timed out at 5 s in the first test run (about 0.5 s normally); more or fewer workers did not help.
- **What is mutated:** the same files the coverage policy counts (`src/**/*.ts` without tests, declarations, `testUtils.ts` and the files in the coverage `exclude` list). The two lists are separate (`stryker.config.json` and `vitest.config.mts`): a file added to one exclusion list must be added to the other.
- **No TypeScript checker, and the tsconfig step is switched off:** the project uses TypeScript 7 (native compiler), which has no `parseConfigFileTextToJson` any more; Stryker's sandbox step that rewrites tsconfig paths calls it and crashes. `tsconfigFile` therefore names a file that does not exist, which skips the step (the project has no tsconfig `extends` or `references` that leave the sandbox, so nothing is lost). The effect of no checker: mutants that do not compile are not discarded in advance, they just fail the test run and count as killed (esbuild in Vitest does not typecheck, so most of them simply run). Revisit when Stryker supports TypeScript 7.
- **`coverageAnalysis: "all"`, not `perTest`, and `related: false`:** with `perTest`, a mutant in code that runs when a file is loaded (Zod schemas, constants, default objects: about 675 of the 2,376 survivors of the first run) was run only against the few tests that happened to import the module again during a test, so the tests of that file never saw it, and it survived whatever the tests said (`settings.ts` at 46 %, with tests that told every one of them apart). With `all`, every mutant runs against all tests and stops at the first failure; `settings.ts` went to 97 % with the same tests. `ignoreStatic` needs `perTest`, so it is off. `related: false` makes the first test run take every test file; `related` found no tests for single files ("Vitest failed to find test files related to mutated files").
- **Cost of `all`, measured on 2026-12-12:** a mutant that survives runs the whole suite (about 85 s in one worker), a killed one only up to its first failing test. A first full run with `all` was stopped after 47 minutes at 89 % (about 1,700 survivors, 168 timeouts); the rest would have taken hours, because it was the survivors. So the run time falls with every real survivor that is killed by a test. Work file by file (`npx stryker run --mutate src/shared/lhm.ts`, 2 to 3 minutes each) and run the whole project once the survivors are down. Per file so far: `settings.ts` 46 % to 97 %, `lhm.ts` 85 % to 97 %. After about 4,000 new tests (written from the survivor list of the first run) the whole project reached **96.65 %** on 2026-12-12 (13,665 killed, 178 timeouts, 479 survivors); three group runs (services 7,701 mutants, shared and main 2,722, renderer) took 6 to 25 minutes each. The 84.25 % of the very first run is void: it counted the static mutants wrongly. Most of the remaining survivors are equivalent mutants or UI wording, which the tests must not assert (AGENTS.md); a few files are still below 90 % (`bgra.ts`, `gallery.ts`, `hwTestPatterns.ts`, `connection.ts`).
- **Incremental (replaced by D98):** `reports/stryker-incremental.json` keeps the results of the last run, so a second run only tests the mutants whose code or tests changed. `reports/` and `.stryker-tmp/` are ignored by git and Prettier.

## D49. The display size is a value, read through `initSize()`, not a constant (2026-12-12)

- **Decision:** the size of the display is no longer written into the code as 320 and 480. `LcdCommRevA.initSize()` is the one place the app takes it from; `openSession` passes the answer to `setDisplaySize()` (sceneCore), which keeps it in `state.displaySize`. `frameSize()`, the RGB565 buffer, the orientation command, the full-frame size of the transfer chart (`fullFrameBytes()`) and the resolution text all follow it. A size that differs from the old one drops what was sized for it (RGB565 buffer, scene, pixel diff); the same size changes nothing.
- **Name:** `initSize`, not `hello`. The wire command is still command 69 of the Python original (`Command.HELLO`, "ask the screen for its model"), but that is a detail of the protocol, not what the app wants.
- **Behaviour today: unchanged, and no command is sent.** The official Turing 3.5" does not answer command 69 (`SubRevision.TURING_3_5` in `lcd_comm_rev_a.py`: "Official Turing 3.5 do not answer to HELLO command"; the Python original then falls back to 320x480). So `initSize()` returns the size the driver was built with, the 3.5" by default, without touching the serial port. Reading an answer would need a read path the app does not have (the readable side is drained and discarded, see `serialSession.ts`) and would cost a wait for an answer that never comes. A panel that answers (UsbPCMonitor 3.5", 5", 7": answer bytes 1, 2, 3 repeated six times, giving 320x480, 480x800, 600x1024) gets its exchange in `initSize()`, together with that read path.
- **No size left over in the app code or the UI:** the canvas attributes and the fixed box sizes of the preview in `index.html` and `styles.css` are gone (`resizePreview` sets them from the display size at start-up, `ensureScene()` in `renderer.ts`), the resolution text starts as a dash, the orientation options carry no pixel sizes, and the preview fallback width in `scene.ts` is the short side of `state.displaySize`. The one place that still names the 3.5" is the **default**: `TURING_3_5_SIZE` (`state.displaySize` before a panel is known, the driver's default, and the size of the template view until the renderer announces the real preview box in `templateView.ts`). The CSS comments of the cards still say "designed for 320x480": that is true until the layout step. Developer scripts keep their own sizes (`bench-rgb565.js`, `proto-pixeldiff.js`; `cdp-timing.mjs` calls a `__turing` function that no longer exists).
- **Not done, on purpose (one step towards other panels):** the layouts of the cards (CSS for 320x480 and 480x320), the top of the transfer chart's axis (`AXIS_MAX_BYTES`, 400 kB, which a full frame of a bigger panel exceeds), the pacing findings (measured on the 3.5" only, see `rendering.md`) and the revisions B, C and D (other protocols, other pixel formats). Nothing of this was tried on a panel other than the 3.5".
- **Checked:** the full test run (typecheck, lint, format, coverage 100 %); tests cover 600x1024 in the frame size, the RGB565 buffer, the orientation command, the transfer texts and the resolution text. **Verified by hand (2026-12-12):** the app ran with a real 3.5" panel after this change and works as before. **Not checked:** any panel other than the 3.5".

## D50. Simulated displays in the port dropdown, for developers (2026-12-12)

- **Why:** only the 3.5" panel is at hand for development, but the app and the card layouts have to be tried at the sizes of the 5" and 7" Rev A panels (D49). It is a tool for development only.
- **Decision:** in an **unpackaged** build (`appInfo.isPackaged()` is false, the same gate as `window.__turing`) the COM Port dropdown lists three more entries after the granted ports: a simulated 3.5" (320x480, for comparing with the real one), 5" (480x800) and 7" (600x1024) display (`shared/simulatedDisplay.ts`). A packaged build never lists them (`state.simulatedDisplaysEnabled` stays false), also not when the dropdown value says so.
- **How it works:** a simulated entry is a stand-in `SerialPort` (`renderer/simulatedPort.ts`) with real streams, so `openSession`, the drain of D26, `closeSession` and the whole send pipeline run unchanged. **Nothing is sent anywhere:** its writable stream drops every byte and its readable stream never delivers one. The size comes from the port's serial number (`SIMULATED-<inches>`), is given to the driver in `openSession` and reaches the scene through `initSize()` like a real panel's size (D49). The status and the log say "Simulated ...".
- **Safety rules:** the simulated entries never count for the automatic connect at start-up or for the reconnect when a port appears (both look at the granted ports only), they are never saved or restored, and a simulated session never starts with a RESET (it would wait for a real port to reappear). Without a granted port the hint "click Connect to choose one" stays selected, so the chooser still opens; a simulated display has to be picked on purpose.
- **Limits, to keep in mind when judging a layout:** (1) The throughput numbers of the transfer chart are meaningless, because the writes are instant. (2) The preview is scaled down by a whole number when the display is wider than the preview box (about 480 px at the default window width). The native card views take the size of the scaled box (`setView` gets the box rectangle, nothing sets a zoom), so a card is laid out at the **scaled** size: the simulated 5" in portrait fits 1:1 and is laid out correctly, the simulated 7" and every landscape orientation of the 5" and 7" are laid out too small. The same already holds for the real panel in a very narrow window. Fixed for the card views by D51 (a zoom factor on the view); the website view is still laid out at the scaled size. The scale itself changed with D52 (1:1 up to 800 px, the window grows instead). (3) Nothing about the real 5" and 7" panels is checked: their answer to the size request, their speed and their pixel format are taken from the Python project.
- **Fix after the first try:** the preview stayed at 320×480 because `setDisplaySize` left `viewFrameDrawn` set. `applyOrientation` then took the captured frame of a view mode for one that still fits (the width test ran after the size change) and skipped the preview resize. `setDisplaySize` now clears `viewFrameDrawn` when the size changes.
- **Checked:** the full test run (typecheck, lint, format, coverage 100 %). **Not checked in the running app** (the simulated entries, a connect to one, and a switch back to the real panel).

## D51. Card views lay out at the display size, shown smaller (2026-12-12)

**Replaced by D53** (2026-12-15): the cards render offscreen at the display size; the zoom is gone.

- **Why:** the preview scales down by a whole number when the display is wider than its box (D50), and the native card view had the size of the scaled box. A card for a 600x1024 display was therefore laid out at 300x512 CSS pixels and its capture stretched back up (`website.ts`). Layouts for the 5" and 7" cannot be judged like that.
- **Decision:** the card view keeps the size of the box, but its page is zoomed out by `box width / display width` (`webContents.setZoomFactor`, `TemplateHost.setView`). The page then lays out at the display size (`window.innerWidth` is the display width) and only paints smaller. The renderer announces the frame size of the current orientation to the main process on every `resizePreview` (`view:setLayoutSize`, `main/viewLayout.ts`) before it sends the view bounds; the zoom is 1 for a view as wide as the display, so the 3.5" is unchanged. The zoom is also applied when the page (re)loads. The template partition is its own, so the zoom cannot leak into the main window. Chromium accepts factors from 0.25 to 5.0, which covers a divisor up to 4.
- **Limit (known, on purpose):** `capturePage()` still returns the pixels of the box, so what is sent to a real panel is the scaled-down picture stretched up. That is fine for the simulated displays (nothing is sent) and **not good enough for a real 5" or 7"**. Real pixels at the display size need the view itself at the display size (or a capture independent of the bounds); that has to be tried on such a panel. The website view is not zoomed (it is a live page the user navigates).
- **Checked:** the full test run (typecheck, lint, format, coverage 100 %). **Not checked in the running app:** the layout of the cards at the simulated 5" and 7".

## D52. The window fits the display: the preview is 1:1 up to 800 px, the 7" at half size (2026-12-14)

- **Why:** the preview was scaled to the width of its box (about 480 px at the default window), so the 5" in landscape and the 7" in both orientations were shown smaller than the panel (D50). The app surface has to be usable for the three panel types first; the rendering of the big panels comes later (see below).
- **Decision:** the scale no longer follows the window, it follows the display (`shared/previewLayout.ts`, `previewDivisor`): the smallest whole-number divisor of both sides that brings the long side to at most 800 px. That is 1:1 for the 3.5" (both orientations) and the 5" (both orientations), and half size for the 7" (300x512 and 512x300). The right column of the page is as wide as the preview box needs (CSS variable `--preview-w`, set by `resizePreview` in `scene.ts`; `minmax(var(--preview-col), 6fr)` in `styles.css`) and the page is as wide as both columns need (`--content-max`). The numbers of the page (form column 536 px, gap, margins, frames of the card) are written down in `previewLayout.ts` **and** in `styles.css`; change them together.
- **The window follows:** when the preview box changes size, the renderer sends the content width the page needs (`view:fitWindow`, `viewLayout.fitWindow`, only when the box changed, not with every frame). `main/windowFit.ts` gives the window that width, at most what the screen holds (work area less the window frame), keeps it on the screen, and then fits the height to the page as at start-up. The window is never narrower than before it grew: the width from before is remembered and given back when a smaller preview follows (`fitContentWidth`). A window the user resized meanwhile keeps its width as the new starting point; a maximized, full-screen or minimized window is left alone. A size announced before the first settings report waits for it (the page is not complete then). The default window (1180 px content width) is enough for every preview except the 5" in landscape (1470 px needed) and the 7" in landscape (1182 px).
- **Small screens:** `previewDivisor` also takes the width of the screen (`screen.availWidth` less the window frame): when the window of a 1:1 preview does not fit the screen (the 5" in landscape needs 1470 px), the preview is halved instead. A screen too small even for that makes the page scroll. The 5" in portrait is 800 px high and needs about 1230 px of window height; on a screen with less, the window gets the height the screen has and the page scrolls vertically.
- **Not done, on purpose:** the rendering. The native card view still has the size of the preview box and is zoomed (D51), so for the 7" a real panel would still get the half-size picture stretched up (D51, "Limit"). Changing that has to be resource-friendly and must not rebuild the rendering of the 3.5" (stable today); it is the next step, with the size of the capture and the transfer of the 5" and 7" (not tried on real panels).
- **Checked:** the full test run (typecheck, lint, format, coverage 100 %). **Checked in the running app** (development build, simulated displays via the debug port): 3.5" unchanged in both orientations (window 1180 wide); 5" portrait 480x800 1:1, 5" landscape 800x480 1:1 with the window growing to 1470 and shrinking back to 1180 on the 3.5"; 7" portrait 300x512, 7" landscape 512x300 with the window at 1182. **Not checked:** a screen narrower than the needed window, a window moved near the right screen edge, and the website view at the simulated panels.

## D53. The cards render offscreen at the display size (2026-12-15)

- **Why:** the card view had the size of the preview box (D51, D52): for the 7" the box is half the display, so a real panel would have got the half-size picture stretched up. The fix had to be resource-friendly and not rebuild the 3.5"; after weighing it, one way for every display size was chosen, because it is also the simpler one.
- **Decision:** every card (`TemplateHost`, `main/templateView.ts`) renders in a `BrowserWindow` with `webPreferences.offscreen: true` that is never shown (`show: false`, no frame, no taskbar entry, not focusable). Its page is exactly the frame size of the display in the current orientation, at a device scale factor of 1, so `capturePage()` returns the display's own pixels whatever the size of the preview box and the scaling of the monitor. The size comes from `view:setLayoutSize` (`main/viewLayout.ts`, announced by `resizePreview`); a change (another display, a turn) resizes the open window at once (`onLayoutSizeChange`). The preview of a card mode is the canvas with the captured frame (`setWebsitePreviewVisible` in `scene.ts`), so it shows exactly what is sent; only the website mode still shows a native view over the box.
- **Tried first** (Electron 45.7, scripts outside the repository): an offscreen `WebContentsView` without a window stays 0x0, and one added to a window takes the size of that window, not its own bounds; both are unusable. An offscreen `BrowserWindow` renders at its content size with `devicePixelRatio` 1, follows `setContentSize` in both directions, paints nothing while its page is unchanged, and a `capturePage()` causes no paint. Windows cuts the size given to the constructor down to the screen (a 3000 px high window came out 1440 high), a size set afterwards is kept: the host therefore calls `setContentSize` once more after creating the window.
- **Removed:** the zoom of D51 (`layoutZoom`, `setZoomFactor`), the eleven `<source>:setView` channels with their schemas, preload calls and bridge methods, `hideOtherViews`, `TemplateHost.attachTo`/`setView` and `ContentSources.attachTo`. The capturer (`frameCapture.ts`) takes a `CaptureSource` (the calls of a `WebContentsView` it uses); a card's source always reports itself as visible and its capturer gets no window to wake, so the hidden-view and minimized-window handling (D47) concerns the website view only. The main window no longer has to stay an invisible "ghost" in the tray for a card (`needsRenderWindow` is true for the website only): it is hidden for real, as for the clock pattern and the gallery.
- **Resources:** one renderer process per open card as before (the window replaces the view). Cards are static (no animations, see their `card.css`), so an offscreen window paints only when a card changes; a capture still happens only after the card's "painted" signal. The frame rate of the offscreen window is left at its default (it is an upper bound, an unchanged page produces no frames).
- **Consequences:** text is rendered directly at the display's pixels instead of being rendered at the monitor's scaling and then reduced; it may look slightly different on the panel. The card layouts themselves are still made for 320x480 and look small on the 5" and 7" (done in D56). The website view is unchanged: it is interactive, and offscreen it would need every input forwarded (`sendInputEvent`) and a higher frame rate while it is used; on the 7" it still sends the half-size picture stretched up. The website followed in D54.
- **Checked:** the full test run (typecheck, lint, format, coverage 100 %). **In the running app** (development build, debug port, Media Player card): on the real 3.5" the first frame was a full frame of 300 KiB (320x480) right after the automatic connect; simulated 7" portrait: card page 600x1024 at `devicePixelRatio` 1, full frame 1200 KiB, preview at half size without stretching; 7" landscape after "Apply orientation": page 1024x600, full frame 1200 KiB; simulated 5" portrait: page 480x800, full frame 750 KiB, preview 1:1. **Not checked:** how the 3.5" panel looks with the new rendering, the tray with a card (real hide instead of ghost), a resource measurement before/after.

## D54. The website renders offscreen at the display size; it is set up in a window of its own (2026-12-15)

- **Why:** after D53 the website view was the last native view over the preview box: on the 7" it still sent the half-size picture stretched up, and it alone kept the ghost window (D11), the window wake (D47), the bounds tracking and the hiding of the view while a dialog is open. The website mode is for showing **any content that changes by itself** (stock prices, server dashboards, a responsive news page). Using the page is not part of it; it is only needed to set it up (log in, close a cookie banner), after which nobody interacts with it.
- **Decision:** the display page renders like a card in an offscreen window (`main/offscreenWindow.ts`, shared with `TemplateHost`) at the frame size of the display, in the persistent website partition, for every display size; a new display size resizes it at once. The preview is the canvas with the captured frame, so it shows exactly what is sent. The window exists only while the website mode is active (`website:clear` destroys it, its renderer process ends).
- **Setting a page up:** the button **Set up page** (`website:setup`, validated like `website:load`) opens a visible window of **exactly the display's size** (a page that is not made for a small screen should look in setup as it will on the display), modal to the main window, not resizable, without a menu, with the same partition. **Changed by D55:** the page still lays out at the display's size, but the window is at most as large as the screen, resizable, and scrolls the page. When the user closes it, the renderer loads the page for the display again, so cookies and stored settings of the setup carry over. Only one setup window exists; leaving the website mode closes it.
- **Limits (accepted):** what a page keeps only in memory or in `sessionStorage` does not carry over from the setup window to the display page (the same as after a restart of the app until now). Logins in a popup ("Sign in with ...") do not work, as before: popups stay denied in both windows (not wanted for now). The display page cannot be used directly any more; the preview is a picture.
- **Checked before (Electron 45.7, scripts outside the repository):** a page in an offscreen window that is never shown reports `visibilityState: "visible"` and `document.hidden: false`, and its timers and `requestAnimationFrame` run at full speed, so pages that update themselves keep doing so.
- **Removed:** `website:setView` with its schema (`ViewBoundsSchema`), preload call and bridge method; the preview placeholder `#preview-web`, `setWebsitePreviewVisible`, the bounds tracking (`wireViewBoundsTracking`, `pushWebsiteViewBounds`) and the hiding of the views while a dialog is open (`setViewsSuspended`); `WebsiteViewHost.attachTo` and the window hook of `WindowController` (`onWindowCreated`, `getActiveMode`); the ghost window (`ghostWindow`, `needsRenderWindow`, `sendWindowToTray`, `refreshTrayState`, `ghostIfHidden`); the window wake of D47 and the handling of a hidden view in `frameCapture.ts`. The main window is now hidden for real in every mode.
- **Frame rate:** the display page is limited to 5 frames per second (`WEBSITE_FRAME_RATE`, `webContents.setFrameRate`): the display gets one capture per second, and an animated page would otherwise paint 60 times a second for nothing. Measured (Electron 45.7, script outside the repository): at 5 fps the page paints and runs `requestAnimationFrame` 5 times a second instead of 55, the rate survives a reload, and a capture waits for the next frame (about 180 ms instead of 15 ms). The cards keep the default: they are static and paint only when a card changes.
- **No switching during the setup:** the Content Source Switcher and the Media Player priority wait while the setup window is open (`state.websiteSetupOpen`, like the settings dialog), because leaving the website mode closes the window in the middle of a login; afterwards the priority catches up and the rotation counts from there. The tray menu still switches (the user's own choice) and closes the window. The setup window follows a change of the display size like the display page. "Load" and "Set up page" are disabled while one of them runs.
- **Consequences:** text is rendered at the display's pixels, as for the cards.
- **Scroll position (the page came back unscrolled):** when the user closes the setup window, it holds the closing back (at most `SCROLL_READ_TIMEOUT_MS`, 1 s) to read where the page is scrolled to (validated, untrusted page answer), then closes for real. The renderer keeps the position with the address (`websiteScroll` in the settings; another address starts at the top) and sends it with `website:load`; the display page scrolls there after every load, also its own reloads and a crash reload, and keeps trying for `SCROLL_RETRY_MS` (5 s) while a page still builds its content. The setup window opens at the same position. Before the app quits, the setup window is destroyed at once (a held-back close would cancel the quit), and a page cannot keep it open with a "leave this page?" prompt. Only the scrolling of the page itself is kept, not that of a scrolling box inside it (some dashboards). Checked with a script outside the repository (Electron 45.7): the position is read on close (700 px) and the offscreen page with hidden scrollbars shows exactly that part afterwards.
- **Review (same day):** a capture that was retrying when the website was left kept retrying for up to 4 s on the closed page and held up the next card; the capturer now stops as soon as the page is closed. A failed card start no longer closes the window of a newer start (`TemplateHost.open`). The capturer compares the **size** of a capture with the page (2 pixels of rounding allowed) instead of its shape: the 5" and the 7" in portrait differ in shape by only 0.014, so after a change from the one to the other the old frame passed the shape test (tolerance 0.02) and was stretched; a card kept it until its next update. The position read from the setup window is saved at once (it was saved only by the load afterwards, which does not happen after a mode switch and can fail). The display page now has `backgroundThrottling: false` like the cards (the timers ran at full speed without it in the measurement above; this makes it independent of that). The width fit of D52 takes a width 2 pixels off the grown one as unchanged (rounding at a scaled screen; not observed, the exact comparison would have kept the window wide).
- **Checked:** the full test run (typecheck, lint, format, coverage 100 %). **Not checked in the running app**: the setup window, a login carrying over, a page that updates itself on the panel, the tray.

## D55. The setup window scrolls the page like a picture in a frame (2026-12-15)

- **Why:** the setup window of D54 had exactly the display's size and could not be resized. On a 1080p screen the 7" (1024 px plus the title bar) is taller than the space above the taskbar, at 125 % scaling also the 5" in portrait; the bottom of the page was off the screen and could not be scrolled in, because the window itself was as high as the page. Cookie banners and login buttons often sit at the bottom.
- **Decision:** the window is freely resizable, never larger than the room on the screen, and then scrolls the page vertically and, if needed, horizontally. The page keeps laying out at the display's size (D54), so it looks as on the display; only a part of it is seen.
- **How it works (`main/setupWindow.ts`):** the window shows a small local frame page (`src/setupFrame/index.html`, no script, CSP `default-src 'none'`) whose content is as large as the display; its scrollbars are the window's scrollbars (fixed at 14 px in `frame.css`, `SETUP_SCROLLBAR_PX`). The webpage is a `WebContentsView` of exactly the display's size inside a `View` that clips it to the part of the window outside the scrollbars, and it is moved by as much as the frame is scrolled. The frame page's sandboxed preload (`src/setupFramePreload.ts`, exposes nothing) reports its scroll position on `setupFrame:scroll` (two whole numbers, Zod schema; the sender must be the open setup window's own webContents and its top frame the frame page, `isTrustedRendererFrame`). The main process works out the visible part itself on every resize (`setupViewport`, the same rule as the browser: one scrollbar can make the other necessary) and never moves the page further than it reaches; it does not take it from the frame page, because a frame page that the webpage covers completely is not rendered and reports late (seen in a test script outside the repository without the switches of D33).
- **Size:** the window opens at the page's size when the screen holds it; otherwise at the room of the work area (less the window frame), and a side that scrolls takes the other side's scrollbar along so it does not have to scroll too (`setupContentSize`). The largest size is the page plus the scrollbars; the smallest 240x180. Another display size (a turn) fits the window anew and tells the frame page the new size (`setupFrame:size`).
- **Unchanged:** the page in the website partition with the rules of D54 (no popups, http/https only, hidden scrollbars of the page itself), the scroll position read on close, the destroy before quit. The page's `webContents` of a view is not closed with its window (Electron docs, `BaseWindow`): it is closed on `closed`.
- **Consequences:** two levels of scrolling: the mouse wheel over the webpage scrolls the page itself (as on the display), the window's scrollbars move the visible part of the display. The position that is kept for the display is still the page's own one.
- **Checked:** the full test run (typecheck, lint, format, coverage 100 %). With a test script outside the repository (Electron 45.7, the real `setupWindow.ts` and the built frame page, the switches of D33): the window opens at 600x1024 when the screen holds it, a window of 400x500 shows the page clipped to 386x486 with both scrollbars, a scroll of the frame (also with the mouse wheel) is reported at once and moves the page by exactly that much, the page keeps `innerWidth` 600; a turn gives 1024x600. **Not checked in the running app:** the setup window with a real login, and a screen that is really too small.

## D56. Cards are scaled to the display by zoom (2026-12-15)

- **Why:** since D53 a card page has the display's pixel size, but the CSS of every card is written in fixed px for the 3.5" (320x480 / 480x320). On the 5" and 7" the text stayed small and the one flexible panel (the rain radar) took all the extra height.
- **Decision:** the layouts stay drawn for the 3.5". `fitToDisplay()` (`templates/runtime.ts`) sets CSS `zoom` on `<html>` to `displayScale()` (`shared/displayScale.ts`): the short side of the page divided by 320 (1.5 for the 5", 1.875 for the 7", never below 1), re-applied on every `resize`. A zoom by the short side cannot overflow: the long side is then 11 to 14 % longer than the layout expects (320x533 / 320x546 in portrait, 533x320 / 546x320 in landscape). Text size, spacing and card proportions are therefore those of the 3.5".
- **The extra length:** in landscape the two columns of the grid take the extra width. In portrait the page script offers the extra height as the custom property `--extra` (layout px, 0 on the 3.5" and in landscape). The Weather CSS adds shares of it to the padding of the hero (20 %), the hourly strip (25 %) and the daily outlook (20 %); the radar keeps what is left (35 %). Decision: the radar must not take all of it (rain is not that important without rain). With `--extra` at 0 every value is the 3.5" value, so the 3.5" renders as before.
- **Not chosen:** rewriting every length as `calc(var(--u) * ...)` (about 500 lines per card, 11 cards, same result).
- **Hairlines (after the first look, "the 1 px lines disturb"):** Chromium cuts a border of 1.5 or 1.875 device pixels down to 1, so the lines looked thinner than on the 3.5". `displayScale()` therefore also returns `hairline` (1 at zoom 1, otherwise `(round(zoom) + 0.01) / zoom`, the 0.01 keeps rounding errors from cutting it to one pixel less) and `fitToDisplay()` sets it as `--hair`; the Weather borders use `var(--hair, 1px)`. The lines are 2 device pixels on the 5" and the 7" (checked by reading the pixels of a screenshot: 1 row on the 3.5", 2 rows on the others, both orientations).
- **All cards:** Weather was done first, the other ten (Claude usage, Clock, Discord, LibreHardwareMonitor, Media Player, OpenRouter, Pi-hole, RSS, Steam, Unraid) followed the same day, one agent per card with its own copy of the rules above: `fitToDisplay()` in `card.ts`, 1 px lines as `var(--hair, 1px)`, and the extra height as shares of `--extra` on paddings, gaps and heights (0.56 to 0.7 in total per card, the flexible area keeps the rest). With `--extra` at 0 every value is the 3.5" value. **Not a hairline, left as it is:** borders of 2 px and more (avatar frames, rings), and the strokes of the Pi-hole graph (an SVG with `preserveAspectRatio="none"`, `non-scaling-stroke` would change the 3.5").
- **Per card, worth knowing:**
  - **Media Player:** the landscape layout was chosen by `min-width: 400px`, true for the 5" and 7" in portrait; it uses `orientation: landscape` now.
  - **Clock:** the digits are sized by `cqw` of their box, which is wider in landscape on the 5" and 7" (533 or 546 instead of 480 layout px), so they are 12 to 20 % larger there than the rest of the scaled layout. Decision (the most readable option): they keep growing with their column; the time is what a second screen is looked at for.
  - **Unraid:** "16 Threads" was cut off at the 5" in portrait (the text rounds differently under zoom); `.reading` has a gap of 8 px at 1x and 4 px when `--extra` is above 0 (`calc(8px - min(var(--extra, 0px), 1px) * 4)`, commented in the CSS).
  - **LibreHardwareMonitor:** the "what fits" logic (container queries and `fitEntries`) works in layout px and chooses the same detail level as on the 3.5" at every size. The thread bars may grow by a share of `--extra` (0.25 at the L level, 0.6 at XL; they are flexible, so they only take room that is there), so a single card on the 5" and 7" leaves about as much room below its content as on the 3.5" (about 41 % of the card) instead of 47 %.
- **Older overflows fixed with it (with the most readable option each time; the 3.5" must not change):** every fix acts only when the content does not fit, so every normal sample card renders byte-identical on the 3.5" (compared with the last commit, clock frozen); only the broken worst cases look different, also on the 3.5".
  - **OpenRouter:** in landscape the models column is as wide as its longest row, and a model name of about 40 characters squeezed the key figures on the left to 7 px. The name part of a row (`.row-main`) is capped at 146 px in landscape and ends in an ellipsis; the usual names (up to 130 px) keep their width. A second track of `minmax(0, 1.15fr)` was tried and rejected: the normal 3.5" layout depends on the content width.
  - **Pi-hole:** a long blocking state with Stale pushed the clock out of the header and hid Stale under the DNS pill. Logo, name, state, Stale and clock no longer shrink; only the DNS pill is cut with an ellipsis. Cutting the state as well was tried and rejected: `overflow: hidden` on it clipped one glyph pixel of "Active" on the normal card.
  - **Steam:** a long "Playing ..." was cut without an ellipsis (the ellipsis sat on the flex row, not on its text). The text span has its own ellipsis with `overflow: clip` and `overflow-clip-margin: 2px`; `overflow: hidden` clipped one pixel of the last glyph of a text that fits.
  - **Unraid:** a long cache pool name pushed its size out of the panel in portrait; the pool name is cut with an ellipsis in both orientations now (it was only in landscape).
  - **Discord:** with many members in a voice channel the "+N" was cut off in the narrow landscape column of the 3.5". `fitMembers` (called by `fitRows`) hides the last avatars that do not fit and counts them into "+N"; with room for all nothing changes.
  - **Left as it is:** the Pi-hole graph strokes (an SVG with `preserveAspectRatio="none"`; `non-scaling-stroke` would change the 3.5"), the clamped Discord message text (reported as outside its box, but clipped and not visible), the blurred Media Player backdrop (larger than the page on purpose).
- **Checked:** the full test run (typecheck, lint, format, coverage 100 %). Every card was rendered offscreen in Electron with the real template preload at 320x480, 480x800, 600x1024, 480x320, 800x480 and 1024x600 with several sample cards (normal, worst case, empty, message): the page fills the window in every size and nothing visible sticks out. The 3.5" sizes were compared byte for byte with a build of the last commit (clock frozen): identical for every normal card of all eleven sources. A new card must call `fitToDisplay()` and use `--hair` for 1 px lines. **Not checked:** a real 5" or 7" panel, and the 3.5" panel after this change (the rendering is byte-identical).
- **Low upright pages (2026-12-29):** a square or upright page lower than 480 layout pixels (400x400) is not enlarged and has less height than the layouts need. There the cards leave optional parts out or make them smaller and keep their text sizes: the media query `(orientation: portrait) and (max-height: 479px)`, in scripts `isLowUprightPage` (`displayScale.ts`). Landscape and every page from 480 pixels of height on render as before.

## D57. LibreHardwareMonitor: a history graph on the CPU, GPU, RAM and Network card, more tiles for a GPU card alone on the screen (2026-12-16)

- **Why:** with only the CPU or only the GPU card on the screen (D31 layout of one card) the card reached the XL level and still left a lot of empty room; a history graph of the load was wanted there, with the thread strip made smaller, and more information where it makes sense. Later the same day came a layout of **two** cards (CPU and GPU): the graph was missing there and the thread bars and tiles had the room, so the graph now has a place in every layout of one or two cards (below). Then followed the same graph on the RAM and the Network card, with one look for all cards.
- **Decisions:** the graph covers **2.5 minutes** (`LHM_HISTORY_MS`, one point per poll: `LHM_HISTORY_POINTS` = 75; first 5 minutes, halved the same day). It **starts empty with every start** of the source (rotation, Media Player priority, restart): nothing is polled while another source is on the display, as before (D31). The graph also shows the **temperature** as a second line in the secondary colour (same scale, 0 to 100 °C, like the temperature in the card header). The GPU card gets **Hot Spot**, **VRAM Temp** and **FPS** tiles (LHM's "Fullscreen FPS", shown only while a fullscreen app runs: LHM reports -1 otherwise). Hot Spot is left out when the GPU reports no core temperature (the hot spot is the header temperature then).
- **Where the graph is drawn (changed by D102: larger displays also draw it with three or four cards, and arrange the cards by `planLhmCards`; the heights and priorities below hold for the 3.5"):** on every card but the drives (CPU, GPU, RAM, Network) when the layout has **at most two cards** (`lhmGraphCard`, `LHM_GRAPH_MAX_CARDS`, `shared/lhmView.ts`, zod-free so the page can use it), in portrait and in landscape, whichever the other card is. With three or four cards a card has about 114 px of content (portrait) and there is no room: nothing changed there (pixel-identical; the card carries no history, so a value that nobody sees cannot change the card, D31). The first version had it for a card **alone** on the screen only (`lhmSoloCard`, still there); that is what the **GPU extras** (Hot Spot, VRAM Temp, FPS) still need: only a card alone is tall enough for the second row of tiles, so they are read only then.
- **Data:** the status card has `history: { cpu, gpu, ram, network }`, each the points of that card or null (`LhmHistoriesSchema`; the first three are load and temperature points, the network one is `LhmRateHistorySchema`: download and upload in bytes per second); the page gives the card `data-graph` (per card, not on the whole page, so a RAM card beside a CPU card is not touched).
- **How it works:** the service keeps an `LhmHistoryLog` (`main/lhm/history.ts`) per run; every successful poll adds the CPU and GPU load and temperature, the RAM in use and module temperature, and the download and upload speed (unknown points for a card not on the screen, so both keep the same time axis; the log goes on also in a layout without graphs, which hands out none); a stale card and a layout change show the history so far without adding a point. `graphView` and, for the network card, `rateGraphView` (`shared/lhmView.ts`) turn it into SVG path data (newest point at the right edge, lines broken at unknown points, rounded to a tenth of a percent of the plot height), the page only writes the paths. The lines first had a soft glow in their own colour (CSS `drop-shadow`, like the glow of the bars); **it was removed again** (2026-12-16, it does not look good on small graphs), so they are plain lines now (the bars keep theirs). A filled area and then a short fade below the load line were tried and dropped. The graph has `vector-effect: non-scaling-stroke`, so the lines keep their width in the stretched view box; it is a new card, so the reason the Pi-hole graph does without it (D56) does not apply.
- **Axis (same day):** a very coarse and small axis on each side of the plot: **100, 50 and 0** (8 px, monospace), the load on the **left** in the colour of the load line (accent) and the temperature on the **right** in the colour of the temperature line (secondary colour), so it is green and blue with the default look and follows the hue sliders (first both columns stood side by side on the left, the second one was moved to the right). Both lines use the same 0 to 100 scale, so the numbers are the same on both sides (% and °C; the legend above names which colour is which). The labels are HTML next to the SVG (text inside the stretched view box would be distorted) and sit on the 100, 50 and 0 lines of the view box (the digits of Cascadia Mono sit high in their line box, so the labels are moved down by 1 px: measured at 320x480, the middle of the digits is then exactly on the line, on both sides); the temperature axis is hidden together with its legend key while no temperature is known. The plot is narrower by the two axes (about 30 px together), its height is unchanged.
- **RAM and Network (same day):** the same graph, built from one template in `index.html` (`#graph`, cloned into each card by `card.ts`), the same size, grid and axis. **RAM:** the first line is the **memory in use** in percent (legend "Used"), the second the hottest module temperature (legend "Temp", hidden together with the right axis while no module reports one, which is the usual case); the order is bar, graph, **virtual memory bar**, tiles, like the video memory bar below the graph of the GPU card. **Network:** the first line is the **download** (legend "Down", the accent colour), the second the **upload** ("Up", the secondary colour); the order is bar, graph, tiles, other adapters. Speeds are not percentages, so the two lines have **their own axes with real rates**, left for the download and right for the upload (for example 20M / 10M / 0 and 200K / 100K / 0), and each line is scaled to the smallest axis that holds its highest speed in the window. The axes come from a fixed ladder (100K, 200K, 400K, 800K, 2M, 4M, 10M, 20M, 40M, 100M, 200M, 400M, 800M; 1 K = 1024 B like `formatRate`): every top is an even number of its unit, so the middle label is whole, and none has more than three digits, so the labels stay short; an idle line stays near the bottom of the first axis (100K). A speed beyond 800M (the card schema caps a speed at 1e9 B/s) uses a 2G axis (the line is never cut: the cap is below 2 GiB/s). Download and upload were chosen over a single line of the adapter's utilization (which sits near zero on a fast line). When the scale changes, the whole line moves at once; the legend above does not name the scale, the axes do.
- **One head for all cards (same day):** title, big value and the first bar (CPU load, GPU load, RAM in use, network utilization) are the same height in every card, so the graph starts at the same height: measured at 320x480 (title 9, value 31, bar 65, graph 83 px from the top of the card; the CPU card puts its thread strip between the bar and the graph while it has room) and at 480x320 (value 31, bar 69, graph 87).
- **Order in the GPU card (same day):** the graph sits directly under the load bar and the video memory bar below it (first the other way round). The heights are the same, only the order differs.
- **Grid (same day):** a minimal look: the middle line at 50 % keeps the colour of the tracks, the fine lines at 25 and 75 % are half as strong (`stroke-opacity: 0.5`). They are two paths for that (`LHM_GRAPH_GRID` for 25 and 75 %, `LHM_GRAPH_MIDLINE` for 50 %), because one path has one opacity.
- **Height (same day):** the plot is at most **30 % of the display's height** (144 of 480 layout px in portrait plus 30 % of `--extra`, 96 of 320 in landscape), because the moving graph changes all its pixels with every poll and every changed pixel costs serial bandwidth. That is the **maximum**, not a fixed height (decided later): a card with less room has a lower plot (the flex item shrinks down to 56 px with its legend); a card with more room keeps the rest as air below its content (the CPU card in portrait about 85 px).
- **Priority (same day):** the graph is more important than the CPU's thread strip and than the tiles. What is below it gives way as soon as the card is too short for the plot at its full height, and the plot takes the room that frees: the **CPU** card drops its thread strip, the **GPU** card its tiles (the second row first, then the first). Container queries on the card (`card.css`), with the heights of the content box that each stack needs with the plot at its maximum: CPU 319 px with the thread strip, GPU 350 px with two rows of tiles and 307 px with one row, RAM 307 px with its tiles (the same stack as the GPU's), Network less than that (its three tiles fit in the card of two). So: **one card alone** in portrait (396 px or more) shows everything, as before; **two cards** in portrait (about 183 px each) show the CPU card with the graph (plot about 51 px) and its three tiles but no strip, and the GPU card with the video memory bar and the graph (plot about 66 px) but no tiles; the **RAM** card there looks like the GPU card (virtual memory bar and graph, plot about 66 px, no tiles; its tiles would have run 20 px past the card) and the **Network** card like the CPU card (graph with plot about 51 px and its three tiles); the **single card of landscape** (246 px; two cards side by side have 246 px each) has the plot at its full 96 px, no strip and no GPU or RAM tiles (the CPU and Network tiles stay: 236 px). Before, the RAM tiles left the plot 78 px in landscape. Before, the strip and the tiles squeezed the plot to 78 px (CPU) and 41 px (GPU, where the content also ran about 5 px past the card). A GPU without a video memory bar needs 28 px less, which the fixed numbers do not use (it then shows no tiles although one row would fit). The numbers are those of the 3.5" layout in layout pixels; the extra height of a bigger panel only adds room.
- **Switch (2026-12-16):** the history is optional: the setting `lhmHistory` (checkbox "Show history graphs" in the LHM form, **off by default**, an older saved setting counts as off) goes to the service with `lhm:start` and changes with `lhm:setHistory` (no new request, the card is rebuilt from the last answer like with a new layout). While it is off the service **does not record** a point and the card carries no history, so no graph is drawn and the card looks as it does with three or four cards; turning it on starts an empty history, turning it off drops the recorded points (nothing is kept in the background). The log goes on in a layout without graphs only while the switch is on.
- **Consequences:** while the graph is on the screen the card changes with every poll (every 2 s), also when the rounded values stay the same, because the graph moves; with two cards both graphs move, with three or more nothing changed. The other GPUs show only at the XL level (portrait), as before. In the landscape layout with two cards the three CPU tiles are narrow (their values are cut with an ellipsis, as before the graph).
- **Checked:** the full test run (typecheck, lint, format, coverage 100 %). The built page was rendered in Chromium with sample cards (every card alone, CPU and GPU, CPU and RAM, RAM and Network, GPU and Network, CPU and GPU with RAM) at 320x480, 480x320 and 600x1024: no script errors, nothing runs past a card, graph and tiles fit as described above, and the head of all four cards has the same height. **Not checked:** the real panel, and a real fullscreen game for the FPS tile.

## D58. The portable build keeps its data next to the EXE (2026-12-16)

- **Goal:** the portable `Glimmer X.Y.Z.exe` to store its data in the folder of the EXE, so the app can be carried on a stick. During a code review the same cause showed up in autostart: the portable launcher unpacks the app into a temporary folder and deletes it on exit, so `process.execPath` (what autostart registered) points at a file that is gone after the next login (finding M-01).
- **Decisions:** the electron-builder launcher sets `PORTABLE_EXECUTABLE_DIR` (folder of the EXE) and `PORTABLE_EXECUTABLE_FILE` (the EXE). When the first is an absolute path, `main/portableData.ts` creates `<dir>\GlimmerData`, tests that it can be written (a probe file; `accessSync` does not check ACLs on Windows) and sets `userData`, `sessionData` (localStorage, cookies, caches) and the logs folder (`GlimmerData\logs`) there. This runs first in `main.ts`, before the first path is read, because `app.setPath` has to come before `ready`. All other code keeps using `app.getPath(...)`. The installer build and the development run do not set the variable and are unchanged.
- **Fallback:** if the folder cannot be created or written, the normal `userData` is used, silently (the logger does not exist yet at that point).
- **No migration:** data in `%APPDATA%\Glimmer` is not copied. The user copies it by hand ([user-guide.md](user-guide.md) says how). The saved keys are DPAPI-bound to the Windows account, so on another account they must be entered again.
- **Autostart (M-01):** `setAutostart` registers `PORTABLE_EXECUTABLE_FILE` when it is an absolute path, otherwise `process.execPath`; `isAutostartEnabled` asks with the same `path` and `args`, because on Windows `getLoginItemSettings` compares them.
- **Checked:** unit tests (100 % coverage), and a minimal Electron app that bundles the module and runs with `PORTABLE_EXECUTABLE_DIR` set: `userData`, `sessionData` and the logs folder were in `GlimmerData`, `Local Storage` and caches were created there and nothing in `%APPDATA%`. **Not checked:** a real portable build (`npm run dist:portable`) and a real login with the autostart entry.

## D59. The app window is available in English and German (2026-12-16)

- **Goal:** the app in German as well as English, chosen in the app (system language, English, German; default the system language, fallback always English), with the texts managed in one place so that new views, changes and further languages do not mean touching every file.
- **Scope:** "Content Source Views" are the cards on the display (`src/templates/*`, `shared/*View.ts`, `*Format.ts`); they stay English. The source forms in the window, the settings, status and validation messages, the tray menu, the dialogs of the main process and the KeyStore messages are translated. Logs, the problem report and developer text stay English.
- **Catalogue:** `src/shared/i18n/`, flat typed keys, `en.ts` is the source and `de.ts` must have every key (compile error), a missing text shows English at run time. `t()`, `tn()` (plural by `Intl.PluralRules`) and `formatNumber`; the little markup `**bold**` and `\`code\``is built into DOM nodes (no`innerHTML`). `index.html`holds no text, only`data-i18n*` bindings. Details and rules: [i18n.md](i18n.md).
- **Where the choice lives:** `startup.json` (`language`), because the main process needs it before any window exists, and the tray menu and dialogs are built there. The preload asks synchronously once, so the first frame is already in the right language.
- **Changing it reloads the window** (the proven crash-recovery path) instead of re-rendering live: no module needs a "language changed" handler. The tray menu is rebuilt.
- **Units and dates:** numbers in the window use `en-US` or `de-DE` (decimal comma, dot for thousands). The app window shows no dates; the dates and times on the cards are part of the (untouched) cards.
- **German wording:** impersonal or infinitive, formal "Sie" only where a person is addressed; "Display" is the device, "Bildschirm" the screen; names and menu paths of other programs are not translated, for Steam the German labels are used (checked on the web).
- **Installer:** electron-builder's NSIS installer is already multi-language (all bundled languages, picked from the language of Windows), so nothing had to be added; it has no texts of its own.
- **Checked:** the full test run (typecheck, lint, format, coverage 100 %); the built app was started in German and English (switching reloads the window and the page follows) and every source form, the settings and the about dialog were looked at for broken layouts at 1180 px and at the minimum width of 900 px. The tray menu and the installer were not clicked through by hand.

## D60. French as the third language of the app window (2026-12-16)

- **Why:** French was added without a native speaker at hand, so the translation had to be checked in another way: translated from English and German together, then compared key by key with English, then checked by a script and in the running app.
- **Wording:** _vous_ and the imperative in instructions, infinitive on buttons, the words of French Windows; menu paths of other programs keep that program's wording: Steam in its French labels (_Paramètres > Interface_, _Afficher la barre d'adresse URL Steam lorsqu'elle est disponible_, _Modifier le profil_, checked on the web), Discord's Developer Portal, Unraid and LibreHardwareMonitor in English as in German. _Détails du compte_ (Steam mobile app) and _Paramètres de confidentialité_ were not confirmed by a source.
- **Placeholders:** French agreement made two texts wrong for some values: "toutes les 1 s" (the refresh box shows 1 s for the clock, the website and the media player) and "toutes les 1 minute" (the switcher). The French texts are worded around it (_intervalle de {interval}_, _Durée par source_); the English and German texts did not change. `error.noEncryption` avoids a participle that would have to agree with the label.
- **Transfer legend:** the count and the word are separate in the page, so no plural form can be chosen; French uses the plural (_zones_, _complètes_, _échecs_), right for every count above 1 (English and German show the singular for every count, as before).
- **Checked:** `messages.test.ts` (keys, places, markup); a script for French typography (no-break spaces, « », `…`), leftover English and much longer labels; the built app started in French with a separate data folder (the portable data variable, so existing settings stayed untouched) and every source form with its info panels, the settings and the about dialog looked at in screenshots at 1180 px and 900 px, with no overflowing text found; the full test run. Steam: the German label of the privacy settings is _Datenschutzeinstellungen_ (checked on the web); an earlier unchecked change to _Privatsphäreeinstellungen_ was taken back.

## D61. Spanish as the fourth language of the app window (2026-12-16)

- **Why:** Spanish was added under the same conditions as French: without a native speaker at hand, so it was translated from English, German and French together and checked the same way (key by key against English, a script, screenshots of the running app).
- **Which Spanish:** one neutral Spanish for Spain and Latin America, because the app has one `es` entry and Windows reports both (`es-ES`, `es-MX`, `es-419` all pick it). Regional words were avoided (_este equipo_ instead of _el PC_ / _la PC_, _Agregar_, _cantidad_, _gasto_); _Clima_ for the weather card (_El tiempo_ in Spain would clash with time next to the clock). Numbers use `es-ES`. Address: _tú_, as Microsoft, Google and Apple write Spanish today (German uses _Sie_, French _vous_: each language follows its own app conventions).
- **Menu paths of other programs:** Steam in its Spanish labels: _Parámetros > Interfaz_ was confirmed on the web; the wording of the URL bar option, _Editar perfil_, _Configuración de privacidad_ and _Detalles de la cuenta_ were not confirmed by a source (Spanish sources also show _Modificar perfil_ and _Mi configuración de privacidad_). Windows: _Horizontal (volteado)_ / _Vertical (volteado)_ confirmed. Discord's Developer Portal, Unraid and LibreHardwareMonitor stay English.
- **Placeholders and plurals:** _cada {interval}_ and _Cambiar cada_ + _1 minuto_ are right for every value, so no text had to be reworded around a number (unlike French). Spanish uses the plural for 0, so the transfer legend (_zonas_, _completas_, _fallidas_) is only wrong for exactly 1. `error.noEncryption` avoids a participle that would have to agree with the label.
- **Tests:** Spanish had been the example of an unknown language in five tests; that is Italian now.
- **Checked:** `messages.test.ts`; a script for Spanish typography (no space before `:`, paired ¿? ¡!, « », no-break spaces), leftover English or French, regional words and _usted_ forms (all hits were possessives such as _su dirección_, which are right); the built app started in Spanish with a separate data folder, every source form with its info panels, the settings and the about dialog looked at in screenshots at 1180 px and 900 px, with no overflowing text; the full test run.

## D62. The Docker variant is a headless Node server in a package of its own (2026-12-19)

- **Goal:** the app in two forms, the Windows exe on the PC or a container on a home server, driving the same display one at a time, with the Electron app first: the second form must never affect it (the build plan, sections 1, 7.1 and 7.14; decisions E6 and E8).
- **Decisions:** a console application without a window, window manager or VNC: one Node process with its own display engine built from the pure modules of `src/shared/`, Chromium headless shell (Playwright) for the cards, `serialport` for the panel and a configuration page it serves. It lives in `server/`, a private package with its own `package.json` and lockfile (runtime dependencies `serialport`, `playwright-core`, `pngjs`, E5), configs, tests at the same 100 % rule, build and Linux workflow (`glimmer-server.yml`). It uses the development tools and the one zod of the Electron package from `../node_modules`. The install script of `@serialport/bindings-cpp` is denied in `allowScripts`: the package ships prebuilt binaries for `linux-x64` and `linux-arm64`, so nothing is compiled.
- **Boundary:** the server build fails when its bundle reaches `electron`, `@coooookies/*`, `src/renderer/`, `src/main.ts` or a preload (`server/src/build/boundary.ts`, an esbuild plugin; indirect imports are caught because esbuild resolves every import). The Electron side only ignores `server/` (`.prettierignore`, `.oxlintrc.json`) and excludes it from its workflow's `paths`; `check-jsdoc.mjs` takes a folder argument. The server workflow also runs on changes to `src/shared`, `src/main` and `src/templates`, but it is not a required check for them (E8).
- **Phase 0 (spike, 2026-12-17/19):** go. The results that shaped the design are in the plan, section 3: the panel comes back after a reset and a replug in the container, Chromium needs Playwright's seccomp profile for its sandbox as non-root, `SerialPort.list()` does not work without udev, a write to a closed `serialport` never calls back, a panel left in the middle of a bitmap ignores even `RESET`.
- **Checked (phase 1):** the full test run of the Electron app on Windows (one test of the gallery runs only on Windows now: it checks Windows path semantics); typecheck, lint, format and coverage of the server; a real `electron` import, direct and through `main/templateView.ts`, fails the server build; the packed Electron app holds no file of `server/`. **Not checked yet:** the image build and the workflow on GitHub (Docker Desktop was not running).

## D63. The container surface (2026-12-19)

- **Why:** decisions E1 to E4 on the review of the build plan and the measurements of phase 0.
- **Decisions:** bridge network with `ports:` (E1; host network only as an option for the host's network counters); the page listens on all addresses without a login, its protections are host and origin checks (E2, plan 7.8); the display is passed with `devices:` (E3, variant A; Docker then refuses to start the container while it is unplugged, which phase 0 confirmed; variant B with a cgroup rule and `/dev` stays a documented option, also tested); on `docker stop` the running transfer is finished and the display switched off (E4). The image runs as user 10001 with a private `/data` (mode 0700, `umask 077`), `read_only`, `cap_drop: ALL`, `no-new-privileges` and the seccomp profile; logs go to stdout only. Free fonts replace the Windows names of the card CSS through fontconfig (Selawik for Segoe UI, Cascadia Mono, Caladea for Cambria); the card CSS is not changed.
- **Environment variables:** the server reads its own (`server/src/config/env.ts`, all optional, validated with Zod; a wrong value stops the start and names the variable, never its value). The Electron app still reads none but the two of the portable launcher.

## D64. The source modules take their platform as an environment (R1, 2026-12-19)

- **Why:** the Docker variant has to run the same source modules as the exe (validation, key stores, start and stop exist once), but
  eleven `<name>Ipc.ts` imported `ipcMain`, `net`, `safeStorage`, `app` and `dialog` from `electron` directly. R1 was chosen on
  2026-12-17 (the build plan, section 7.3).
- **Decision:** `main/sourceEnvironment.ts` describes what a source module needs from its platform: `ipc` (`IpcRegistrar`), `fetchFn`,
  `openWebSocket` (Discord), `safeStorage`, `dataDir` and an optional `pickPath` (file or folder chosen by the user; Claude, gallery).
  Steam, Claude, OpenRouter, Unraid, Weather, LHM, RSS, Discord, Pi-hole, Clock and the gallery take it as a parameter and import
  nothing from `electron`; `mediaplayerIpc.ts` stays Electron-bound (Windows media sessions). The exe builds its environment once in
  `main.ts` (`main/electronSourceEnvironment.ts`: `ipcMain`, `net.fetch`, `net.WebSocket`, `safeStorage`, `userData`, the open dialog
  on the main window) and hands it to the gallery and to `registerContentSources`. Without `pickPath` the pick channels answer `null`,
  like a cancelled dialog.
- **Moves before it:** `StartGuard` to `main/startGuard.ts` (`TemplateSourceIpc` no longer loads `electron`); `initSequence.ts`,
  `connectionLogic.ts` and `galleryLogic.ts` from `src/renderer/` to `src/shared/` (they were DOM-free already; the server's engine uses
  the same init order and reset rule).
- **Behaviour:** unchanged, with one exception: the gallery's folder dialog now also gives up when the main window is destroyed (the
  check Claude's dialog already had), instead of letting Electron throw.
- **Not done yet:** `IpcSenderEvent` still names Electron's `WebContents` and `WebFrameMain` (types only, so the server still builds and
  type-checks). What a sender is on the server comes with its HTTP registrar (phase 4, section 7.8); the type changes then.
- **Checked:** the full test run (the module tests use a fake environment instead of a mocked `electron`; the dialog cases moved to
  `electronSourceEnvironment.test.ts`); the server's boundary test bundles the eleven modules, `startGuard.ts` and
  `sourceEnvironment.ts` and fails when one of them reaches `electron`, and checks that `mediaplayerIpc.ts` and
  `electronSourceEnvironment.ts` stay out. The exe was started after the change and still works (2026-12-19).

## D65. The server drives the display with the clock (phase 2, 2026-12-19)

- **Why:** phase 2 of the build plan: the Docker variant has to show the clock on the real panel, survive unplugging,
  restarts and `docker stop`, and report its state, before the other sources and the web page follow.
- **Display:** `DISPLAY_PATH` is a device path, `auto` (sysfs scan, variant B) or `simulated:<inches>` (the D50 sizes; the picture
  goes to `simulated.png` in the data folder, for developers and the CI; it never gets a reset). `display/displayLinks.ts` builds the
  transport: node-serialport with lock and flow control (`SERIAL_RTSCTS=auto` is on), the identity check before every open (a warning
  when the path is not the panel or the panel sits under a name the container cannot open), and after a reset a watch of sysfs for
  3 s. A panel that does not leave sysfs ignored the reset (phase 0): the state becomes "not responding" and the status page asks to
  unplug it briefly; the engine runs on.
- **Exclusive mode:** serialport's `lock: true` (an `flock` on the device file) does not reach another container, because Docker
  gives every container a device file of its own (variant A); on the test host a second Glimmer opened the panel and both wrote
  one broken picture. Right after the port opened, `display/exclusiveLock.ts` therefore sets `TIOCEXCL` on the tty with a one-line
  `perl` call (Node has no `ioctl`; `perl-base` is in every Debian image, so no dependency is added). A further open then fails with
  `EBUSY`, which maps to "port locked". If the call fails, a warning is logged and the display keeps running. Chosen
  over a mere warning in the docs (2026-12-19).
- **Chromium's sandbox and `cap_drop: ALL`:** on the test host the sandbox did not start with `cap_drop: ALL` (`sys_chroot` failed;
  `no-new-privileges` and `read_only` were no problem). `compose.yaml` adds `SYS_CHROOT` back; Glimmer runs as uid 10001 with
  `no-new-privileges`, so no process of the container holds it outside Chromium's own namespace.
- **Connection:** `engine/connectionLifecycle.ts` uses the exe's `runInitSequence`, `shouldResetOnConnect` and
  `nextReconnectDelayMs`. A missing device, a locked port and a path that is no serial device are states with retries, never an exit;
  `/healthz` stays healthy and names the state. Every wait (reset, reconnect delay, reset watch) ends at once on a stop. On stop the
  running transfer finishes, `screenOff()` goes out and the port closes (E4).
- **Frames:** `engine/displayEngine.ts` makes a `FramePipeline` per connection and keeps the newest picture of the source: it is sent
  in full after every reconnect and is the preview. Every transfer is logged at debug level (kind, rectangles, bytes, time). Brightness
  and orientation come from the settings, the brightness clamped to `BRIGHTNESS_MAX` once more.
- **Clock:** the exe's own `registerClockIpc` registers on an in-process registrar (`sources/inProcessIpc.ts`); the server starts it
  with `clock:start` and the hues of the settings. Its card page runs in headless Chromium (`render/chromiumCardHost.ts`, the
  server's `SourceHost`; `render/chromiumBrowser.ts` is the Playwright glue): no network but `file:`, the time zone of `TZ`, the
  language of `UI_LANGUAGE`, the template preload rebuilt as an init script, a crashed page replaced at most once per 5 s. The page's
  "painted" signal goes straight to a `CaptureFeed` (no IPC relay; `isTemplateContents` is always false), which captures the page and
  folds signals that arrive during a capture into one more. The server's calls carry one fixed event (`SERVER_CALL`), cast to
  `IpcSenderEvent` until the HTTP registrar gives callers a type of their own. If Chromium cannot start, the server keeps running
  without the clock and logs the cause.
- **Settings:** `settings.json` in the data folder is only read in this phase (edited by hand until the web page writes it), with the
  exe's lenient schema; a broken file falls back to `settings.json.bak`, then to the defaults. A screen mode other than the clock is
  logged and the clock is shown.
- **Secrets:** none yet. The Node environment has no encryption (`NO_SECRET_STORAGE`), so `KeyStore` stores nothing; the file store of
  section 7.5 comes with the sources that need it (phase 4).
- **Status page:** `/` is a read-only page (English like the logs, no scripts, reloads every 5 s, its own CSP, only relative URLs);
  `/preview.png` is the newest picture as PNG.
- **Build:** the server build bundles the card pages of the offered sources for Chromium 160 and copies their `index.html` and
  `card.css` unchanged into `server/dist/templates/`.
- **Checked:** the server's checks (typecheck, lint, format, 249 tests at 100 % coverage) and the server build with its boundary
  check. One run of the built server on Windows with the simulated display and an installed Chromium 159 headless shell (not the
  pinned 160): the clock was drawn completely, a full frame first, then only the changed regions (about 2.5 KB per second).
  On the test host (image built there, 2026-12-19): the clock on the panel with the reset at start; unplugging and replugging
  (about 37 s until the picture was back); `docker compose restart` and `stop` (screen off in about 55 ms); the exclusive mode (a
  second Glimmer got "Device or resource busy" and waits as "locked", the clock stayed intact). The panel
  was watched in every step. **Not checked yet:** the 24-hour run (postponed), `arm64`, and the CI test against a reference PNG (section 9).

## D66. The host's sensors as an LHM tree (phase 3, 2026-12-19)

- **Why:** phase 3 of the build plan: the LibreHardwareMonitor card shows the host the container runs on, with the exe's own source, client, service and card unchanged.
- **Decision:** `server/src/sensors/` reads `/proc` and `/sys` and builds the tree of LibreHardwareMonitor's `data.json` (appendix A of the plan); `hostFetch` answers `GET http://<loopback>:<any port>/data.json` from it and gives every other request to the real network function. The settings' default address (`localhost:8085`) therefore means this host, any other address a LibreHardwareMonitor in the LAN, through the same source. `startLhmSource` and the clock share `startTemplateSource` (page in headless Chromium, capture feed, display); `screenMode: "lhm"` in `settings.json` shows the card, with the app colours while "use the app colors" is ticked, as in the exe.
- **Readers (pure parsers over injected file access; the stateful ones keep their previous reading, so the first answer has no rates):** CPU load per thread from `/proc/stat` (idle plus iowait, like `top`), clocks from cpufreq, temperatures from hwmon (coretemp, k10temp/zenpower, ARM SoC chips; NVMe and `drivetemp` chips are matched to a drive by their device path), RAPL power (masked in Docker: left empty, the mask is not lifted), memory as MemTotal − MemAvailable (like `free`) with swap as LHM's "Virtual Memory", drives from `statfs` of the mounts under `/hostfs/<name>` (never the host's root), network from `/proc/net/dev` for physical adapters only and only with `HOST_NETWORK=true`, NVIDIA through `nvidia-smi` (never called again when it does not exist, retried after 60 s on other failures), AMD and Intel GPUs from sysfs (Intel: the clock only). Threads of one core are named like LibreHardwareMonitor's (`CPU Core #2 Thread #1`).
- **Missing is missing:** a value that a host cannot give is left out of the tree, never replaced by a guess; the card then leaves the field empty. In the bridge network the Network part stays empty and the log says why once at start.
- **Diagnostics:** `GET /api/diagnostics` (linked from the status page) downloads the raw excerpts the readers use plus the tree, anonymized (host name, drive folder names and mount sources are replaced; serials and addresses are never read), so that users of other hardware can send fixtures.
- **Checked:** the server's checks (typecheck, lint, format, 399 tests at 100 % coverage), the server build with its boundary check; the tree goes through the exe's own `parseLhmTree` and `buildLhmStatus` in the tests. The readers also ran on a real kernel (Linux 6.18, WSL2, 16 threads; no hwmon or cpufreq there) and their files are fixtures, with names and sizes replaced (`readers/fixtures/real-*`). The built server on Windows drew the card in headless Chromium 159 (not the pinned 160), once empty for `localhost` (Windows has no `/proc`), once with those real values through a LAN address.
- **Not checked yet:** the values against `top`, `free`, `nvidia-smi` and sysfs on the test host, drives mounted under `/hostfs` in a container, RAPL, the host-network option, and AMD, Intel and NVIDIA GPUs (built from documentation, F25); the image build with the changes.

## D67. The other sources, the secret store and the switcher on the server (phase 4, 2026-12-19)

- **Why:** phase 4 of the build plan: the server offers every source of the exe except the two that need Windows (the
  Media Player and the Windows colours), keeps their secrets, and rotates through the picked ones.
- **Sources:** `sources/sourceCatalog.ts` has one entry per card source: the exe's own `register…Ipc` module, how the exe's renderer starts it
  from the settings (`<name>:start` with the same arguments, the app colours while "use the app colors" is ticked), and when it counts as set up
  (`availableScreenModes` of the exe; "a key is stored" is asked from the module, `<name>:status`). `templateSource.ts` registers a module once
  and can show and hide it any number of times; only the source that is shown has a page and a service. The source table has the kinds
  `template`, `page` (the gallery, its page is `server/pages/gallery`) and `website`; a test keeps the table and the catalog in step.
- **One source at a time:** `sources/sourceManager.ts` puts one source on the display; the changes queue; a source that cannot start (no key,
  an invalid address) is replaced by the one shown before, and at the start of the server by the clock; the log names the cause.
- **Switcher** (one implementation for both since D117): `shared/content/rotation.ts` uses the decisions in `shared/content/sourceSwitcher.ts`: one timer, the next set-up source in the order of
  the settings, no rotation while the display is not connected or a transfer runs (it checks again after 5 s), never a catch-up, nothing with
  fewer than two sources. The exe's "dialog open" and "media priority" conditions do not exist on the server.
- **Secrets (weakens the Windows rule "OS credential store" on purpose, as section 7.5 planned):** `secrets/fileSafeStorage.ts` is a
  `SafeStorageLike`: AES-256-GCM, a random 96-bit IV for every write, a format byte in front. The key (64 hexadecimal characters) is the file
  `SECRET_KEY_FILE`, else `/data/secret.key`, created with mode 0600 (`wx`, never overwritten) when it is missing; where it cannot be read or
  created, `KeyStore` refuses to store, as always, and the log says so once. The server runs with `umask 077`, the data folder has mode 0700, so the
  `*.bin` files of the modules are 0600. This protects against casual reading of backups and copies of the data folder, **not** against
  someone who has the volume and the key together (best: the key as a Docker secret outside the volume). The exe's `KeyStore` and modules
  are unchanged.
- **Secrets from the environment:** `STEAM_API_KEY`, `OPENROUTER_API_KEY`, `UNRAID_API_KEY`, `DISCORD_BOT_TOKEN`, `PIHOLE_PASSWORD`,
  `LHM_LOGIN` (`user:password`), each also as `<NAME>_FILE` (the file wins; a trailing newline is dropped), and `CLAUDE_CREDENTIALS_FILE` (the
  path of Claude Code's `.credentials.json`, which the module keeps reading when the stored token is rejected, so it can be mounted
  read-only). They "win" by being written into the encrypted store of their source at every start (`secrets/secretSeed.ts`), so the modules
  know nothing about the environment; a value that is the same as the stored one writes nothing, a value in the wrong format is skipped with a
  warning that names the variable, never the value. Consequence: a value from a Docker secret also ends up (encrypted) in the data volume, and
  removing the variable does not remove the stored secret (the web page of phase 6 will delete it).
- **Discord:** the module's own gateway runs over Node's `WebSocket` (`env.openWebSocket`), no change to the module.
- **Gallery:** the exe's `GalleryAccess` reads the files (only images, at most 50 MB, real paths inside the folder), on a page of the
  server's own in headless Chromium (`server/pages/gallery`, one image on black, `cover` or contain). The folder of the settings must lie
  under an allowed root, judged by real paths (a link out of a root does not count): `/data` and `/media` (F11), the root itself is allowed, a
  network path, a relative path or a path outside is refused without the path in the message. The folder is scanned once per start of the
  source, like the exe after a pick.
- **Website:** its own Chromium with a persistent context (`launchPersistentContext`, storage in `/data/browser`, no permissions, no
  downloads, popups closed), started when the website is shown and closed when it is taken off; every request is checked (`websiteAddress.ts`:
  http and https only, and not to the server itself: `localhost`, `127.0.0.0/8`, `0.0.0.0`, `::1`, mapped IPv4 forms and `169.254.0.0/16`,
  F1). Addresses in the LAN stay allowed. A name that resolves to a refused address (DNS rebinding) and WebSocket connections of the page are
  not checked. The page is captured once a second and sent when it changed; the saved scroll position of the settings is used when it belongs to the
  address; a crashed page is replaced at most once per 5 s. Logging in and closing a cookie banner are not possible (F30).
- **Not offered:** the Media Player and the Windows colours (`windowsMediaSessions`), as decided in section 7.15.
- **Checked:** the server's checks (typecheck of the server, its tests and the page, lint, format, 518 tests at 100 % coverage) and the
  server build with its boundary check. **Not checked yet (by hand with the real services, the acceptance of phase 4):** real data of every
  source, a wrong key (message card), offline (stale data), the rotation on the panel, the mode of the secret files in the container, a gallery
  path outside the roots, the website with a login that persists across a restart, Discord's live events, the image build with the changes.

## D68. The HTTP API, events and checks of the server (phase 5, 2026-12-19)

**Context:** until phase 5 the settings were read once from `settings.json` and the secrets came only from the environment or `*_FILE`
(D67). The configuration page of phase 6 needs an API that changes both while the server runs, and the page has no login (E2), so the
checks of D68 had to exist before any route that changes something.

- **Routes** (`http/httpServer.ts`): `GET /healthz`, `/`, `/preview.png`, `/api/diagnostics`, `/api/state`, `/api/events`; `POST /api/settings`;
  `POST /api/retention` (D97); `POST /api/<channel>`. A GET to a route that changes something is answered 405 (`Allow: POST`), a POST to a read route 405 (`Allow: GET, HEAD`).
  Answers are JSON `{ ok, … }`.
- **Checks** (`http/requestGuard.ts`): every request needs an allowed `Host` (`localhost`, any IP literal, the names of `ALLOWED_HOSTS`, the host of
  `PUBLIC_URL`); the refusal is a short page that names `ALLOWED_HOSTS`. A request that changes something must be `application/json`
  (415 otherwise), its `Origin`, if there is one, must be the page's own origin or `PUBLIC_URL`, its `Sec-Fetch-Site`, if there is one, `same-origin`
  or `none` (403). A request without `Origin` (curl, scripts) is let through: an attacker's page cannot send one. `X-Forwarded-Host` and
  `-Proto` count only with `TRUST_PROXY=true`. A body is at most 64 KiB (413: the answer goes out at once, the rest is read and thrown away),
  and a request must arrive within 30 s.
- **Channels** (`http/apiRegistrar.ts`): the page may call the channels that keep or ask for a secret or answer a question (`<name>:status`,
  `saveKey`/`clearKey`, `saveLogin`/`clearLogin`, `saveToken`/`clearToken`, `savePassword`/`clearPassword`, `claude:clearToken`, `weather:search`,
  `rss:check`, `discord:guilds`, `discord:channels`), as a JSON list of arguments checked with the exe's `IpcArgsSchemas` (400 `invalidArguments`) and
  once more by the module. Everything that starts, stops or captures a source (`<name>:start`, `capture`, `setStyle`, …) is **not** reachable: the
  server starts sources from the settings. A status answer is cut down to `{ hasKey, encryptionAvailable }`, `GET /api/state` says per source whether a
  secret is stored and never more, so a secret cannot be read back. A module's error message is passed on (422) with quoted paths masked.
  `claude:pickCredentials` is not offered: the login of Claude comes from `CLAUDE_CREDENTIALS_FILE`.
- **Settings** (`store/settingsStore.ts`): `POST /api/settings` takes an object with some fields. Each is checked with the field schema of the exe
  (an unknown field, a wrong value, a screen mode the server does not offer or an option of `unavailableOptions.ts` turned on makes the whole
  change fail, 400 with the names). The file is written atomically (`settings.json.tmp` mode 0600, flushed, the old file copied to
  `settings.json.bak`, rename) and only then taken over; a failed write changes nothing (500 `writeFailed`). Changes run one after the other.
  `settings.json` can still be edited by hand while the server is stopped.
- **Applying a change** (`sources/contentController.ts`): a new brightness goes to the panel at once (capped again); a new orientation connects the
  panel again without a reset (`ConnectionLifecycle.reconfigure`) and drops the old picture; a changed switcher setting starts the rotation again;
  a changed screen mode shows that source; a changed setting of the source on the display (the table `MODE_SETTING_KEYS`) starts it again. Saving
  or deleting a secret starts the source again when it is on the display, or when the settings ask for it, the display shows something else only
  because it could not start before, and the rotation is off. A source that cannot start is reported in the answer (`outcome.error`), the one
  shown before stays; the settings stay saved.
- **Events** (`http/eventHub.ts`): `GET /api/events` is a server-sent event stream with `Cache-Control: no-cache`, `X-Accel-Buffering: no` and a
  heartbeat comment every 15 s, at most 16 listeners (503 beyond). Events carry no data (`state`, `display`, `frame`, `status`): the page asks
  `GET /api/state` itself, so no secret and no setting travels through the stream. `frame` is throttled to one per 500 ms.
- **Behind a proxy:** `BASE_PATH` is cut off when the proxy leaves it on the path; a proxy that cuts it off needs nothing; `/glimmer` is
  redirected to `/glimmer/`.
- **Start:** the server logs a warning that the page has no login.
- **Checked:** 702 tests at 100 % coverage, among them the checks of host, origin and content type, the 413, the stream under `BASE_PATH`, the
  brightness 100 arriving as 60 % at a simulated panel, a settings change that survives a restart, and a preview that equals the panel
  bit for bit (RGB565). **Not checked yet:** a browser behind a real Nginx, the page itself (phase 6).

## D69. The configuration page (phase 6, 2026-12-19)

- **Own page, same rules.** The forms of the exe read the renderer's globals, so they cannot run behind a bridge. The page (`server/web/`) has forms of its own
  with the same fields, texts and checks. `forms.ts` is a `Record` over the sources the server offers (a test compares it with `availableModes()`, so a
  source without a form does not pass); `formLogic.ts` checks a form with the exe's rules (`src/shared/*`) and builds the patch and the secret calls;
  `api.ts` is the only code that talks to the server (`fetch` comes in, so every way a call can fail is tested); `state.ts` reads `/api/state` with zod.
  Only `web/ui/` touches the DOM; it is excluded from coverage and was checked in a browser.
- **Texts.** All texts come from the catalogue in the four languages (`web.*` for the new ones, otherwise the exe's keys). The server sets its language from
  `UI_LANGUAGE`, so module errors and the page speak it. Nothing is written as HTML: nodes are built with `textContent`.
- **Apply.** A form checks itself, saves its settings, stores typed secrets through the secret channels, then saves the settings with the screen mode (this order since 2026-12-23, D82). A request that names
  `screenMode` puts that source on the display again even when nothing changed, so a start that failed can be retried. Brightness, orientation and the app
  colours save at once; the switcher has its own Apply. A form nobody has typed into is redrawn when another page changes the state (events), one with
  input is not; the message of the last save survives the redraw.
- **Lists** (cards, rotation, feeds) change with buttons (earlier, later, remove, add), not by dragging. A feed is checked when it is added (`rss:check`).
- **Served** from memory with `Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'`
  and no inline code; addresses are relative, so `BASE_PATH` works. The read-only status page of phase 2 is gone: `/api/state` and the page replace it.
- **Checked:** 749 tests at 100 % coverage in the server package. By hand in a browser (simulated display): the page loads, the LHM form saves and the
  setting survives a restart, the switcher saves its order, a new orientation reaches a second open page without reloading, German texts.
  **Not checked:** live sources (this machine has no Chromium for the pinned Playwright, so the weather, RSS and Discord widgets and a running LHM card were
  not exercised), a browser behind Nginx, the French and Spanish layout, a screen reader.

## D70. Documentation of the Docker variant (phase 7, 2026-12-19)

- **One user page, [docs/docker.md](docker.md):** start, the configuration page, where settings and secrets live, update, backup and restore, the
  display (variant A as default, variant B as an option, the Python container, a hung panel), the host's sensors, a reverse proxy, security, other
  hosts, troubleshooting by the texts of the page, resources. The plan stays the place for reasons; the page says how.
- **Honest limits are part of the text.** Everything not done is marked: a real Nginx, the seven-day run, other hosts (Unraid as a server OS, Synology,
  ARM), `NODE_EXTRA_CA_CERTS`, the size of the real image. The measured numbers are those of the spike.
- **Rules updated:** AGENTS.md (the variant is built; the page's protections must not be weakened; a new source needs a form), README (a chapter and
  the platform notes), CHANGELOG, architecture (a section on the server), onboarding, testing (the server's coverage policy and the manual page check) and
  releasing (no image is published yet).
- **Not done here:** the image build and the CI run (the Docker daemon was not available), the seven-day run, publishing (phase 8).

## D71. The host's network adapters through a read-only mount (2026-12-20)

- **Why:** the Network card was empty in the default bridge network, and the only way to fill it was `network_mode: host`, which puts the
  container into the host's network. A read-only view of the host is preferred over sharing the host's network (found on a real host
  with a running container).
- **Decision:** the folder `/sys/class/net/<name>` of the host is mounted read-only under `/hostnet/<name>`. A mount of sysfs shows the counters of
  the host's adapter whatever the container's network is. The reader (`createMountedNetworkReader`) reads `statistics/rx_bytes`,
  `statistics/tx_bytes` and `speed` from there. It follows the rule of the drives (F11): the user mounts what may be seen, each mount by hand, and
  the card shows the folder name. A folder without readable counters is no adapter and is left out. `HOST_NETWORK=true` still works and then wins:
  with the host network `/proc/net/dev` is read, and the mounts are not.
- **Not checked:** on a real host. The behaviour of a bind mount of a sysfs symlink is that of the kernel (the mount
  resolves to the adapter's folder under `/sys/devices`); the readers are tested with fake files only.

## D72. The page of the Docker variant is the app's page in a browser (2026-12-20)

- **Why:** the first page (D69) had its own look and flow; the page should feel like the Windows app and need little code.
- **Decision:** the build puts the app's `src/renderer/styles.css` unchanged in front of `server/web/web.css` (which only adds what a browser page needs), and
  the page's `index.html` mirrors the app's structure (top bar, cards, bezel, dialogs). The page reuses `i18n.ts`, `modalDialog.ts` and `badgeList.ts`
  of the renderer and the pure shared modules (palette, preview layout, refresh text, info links, language). The boundary check allows exactly
  those three renderer files (`allowRendererFiles`); what they import is still checked. The info texts are the app's catalogue keys.
- **Language:** the page's language is per browser (`localStorage`, default the browser's). The server's own texts follow `LANG`; `UI_LANGUAGE` was
  removed (it is ignored without an error). An unknown `LANG` such as `C.UTF-8` means English; the server never refuses to start for it.
- **Configuration:** `.env` and `compose.yaml` hold host and container details only, never settings that the page offers. Host-specific mounts live in
  a per-host `compose.override.yaml`; `compose.override.example.yaml` shows them. The gallery's folder is `/media/pictures` (from `MEDIA_DIR`, or an
  empty named volume), a sibling layout because a read-only `/media` cannot hold more mounts. Secrets from the environment stay supported and still
  replace stored values at every start.
- **Left out of the page:** the app's connect and disconnect buttons, the transfer chart and link speed (the server owns the display), the tray, the
  window and the Media Player.
- **Not checked:** the image build in CI, the real Chromium preview, a real host and a real Nginx.

## D73. The colour cycle of the app colours (2026-12-20)

- **Goal:** a colour cycle in the app settings (Windows app and Docker page): the primary colour moves one step along the colour slider every second (256 positions, so one round takes 256 seconds), the secondary colour is the complementary one.
- **Decision:** the setting is `appColorCycleSince` (milliseconds since 1970, `null` = off), not a boolean. The colours are a pure function of the user's own primary colour, the start time and the time now (`shared/colorCycle.ts`: `cycleStyle`, `shownAppStyle`, `msToNextStep`), so the window, the page and the cards agree without talking to each other, a restart continues in phase, and nothing is saved at the pace of the cycle. The own colours stay saved while it runs (as with the Windows colours) and come back when it is off. The secondary colour is the primary plus 128 (exactly half of 256); the Windows colours keep their 129 (D40/D42).
- **Windows app:** the cycle is a second source of borrowed colours next to the Windows colours in `renderer/appThemeForm.ts` and reuses the colour follower (sliders locked, own colours remembered). One timer that is set again for the next step boundary (no fixed interval, so no step is skipped); every step goes through `notifyAppStyleChange`, so Clock, LHM and RSS take it like a slider release, but without saving the settings. The cycle wins over the Windows colours: ticking one unticks the other, and **Restore default colors** ends the cycle.
- **Server:** the saved settings keep the own colours; the sources read `withShownColors(settings, now)` (`sources/colorCycle.ts`), so a card that starts during the cycle starts with the colours of the moment. Each step sends `<name>:setStyle` (Clock, LHM, RSS) to the shown card, only when it follows the app colours: no restart, no new request (D25), no write to `settings.json`. Turning the cycle on or off starts the card once (`MODE_SETTING_KEYS`), which also brings back the own colours. The settings store stamps the start with the server's wall clock whatever a browser sent (a wrong browser clock must not stop or skip the cycle). The wall clock is its own dependency (`ServerDeps.wallClock`); `ServerDeps.now` is the monotonic `performance.now()` of the sensors, and using that by mistake was caught only in the browser check.
- **Page:** its own timer from the saved start paints the page and moves the locked sliders (settings and the card forms), until the form is gone.
- **Details that were open:** complement = +128; the cycle starts at the primary colour the user had; the cards that follow the app colours follow the cycle too (the existing box, default on); the cycle overrides the Windows colours; a restart continues the cycle; the info text of the app colours got one more paragraph (`settings.colorCycleInfo`) instead of a text of its own.
- **Consequences:** a followed card changes colour every second, so the whole display is repainted continuously (about 2.3 s per full frame, D26): the picture keeps up with the newest colour, not with every step.
- **Not checked:** the cycle on a real panel (pixel errors with back-to-back full frames, heat), the cards on a real Chromium, the French and Spanish text in the running app (D60/D61 ask for a screenshot check).

## D74. The dark mode of the display (2026-12-20)

- **Why:** bright, unchanging areas can burn into the panel. An optional dark mode, always on or between two times of day, removes the colour from the picture (only greys) and dims the bright spots a little; it should also make the display less conspicuous at night.
- **Decision:** the mode is applied **in the rendering path, once**, never in a card or source: in the app `captureFrame` darkens the `ImageData` before the RGB565 conversion (`shared/darkMode.ts`: `darkenPixels`), in the server `DisplayEngine` darkens a copy of every picture before it goes to the frame pipeline and to the preview. The golden test of the conversion is untouched, because the conversion itself did not change. There is no override per source.
- **Settings:** `darkModeEnabled`, `darkModeFrom`, `darkModeTo` (minutes since midnight). 00:00 to 00:00 is all day; an end before the start runs past midnight; the end itself is not part of the period. Own section _Dark mode_ below _Colors_ in the dialog of the app and of the page (switch, two time fields, the fields disabled while it is off).
- **Look:** grey = (54 R + 183 G + 19 B) / 256; unchanged up to 128, above that linearly down to 200 for white (about 78 %). Meant as "a little darker": it dims the bright areas that burn in and leaves the dark parts of a card as they are.
- **Time:** the local time of the machine that renders: the PC, or the process of the container with its `TZ`. The server checks once a second (as the loop of the app ticks), so the mode starting or ending, or a changed setting, reaches the panel within about a second. In the app the loop forces a new frame when the state changed, because a view mode (website, cards) would otherwise send nothing.
- **Details that were open:** the default when it is switched on is all day (00:00 to 00:00); two equal times other than 00:00 are an empty period (never active), not all day; the app's preview approximates the grey with a CSS filter (white about 78 %, colour removed) instead of being the exact picture, the page's preview is exact; the disconnect's black frame stays black; the setting is not part of the settings of a source.
- **Consequences:** when the mode starts or ends, the whole screen is sent once (about 2.3 s, D26). The panel's RGB565 has 32 red and blue and 64 green levels, so a grey can carry a faint tint of up to 4/255 (the conversion truncates and was not changed).
- **Not checked:** the effect on a real panel (look of the dimmed white, banding of greys without dithering), the look of the time fields in the running app and the page, the French and Spanish text in the running app (D60/D61 ask for a screenshot check).

## D75. Mutation testing also covers the Docker variant (2026-12-21)

- **Why:** `npm run test:mutation` (D48) mutates `src/**/*.ts` only, and its Vitest configuration only includes `src/**/*.test.ts`, so `server/` (its own package, its own tests, 100 % coverage) was never mutated and `npm run test:release` said nothing about the quality of its tests. The build plan (section 9) had named it a release step.
- **Decision:** a second Stryker configuration, `stryker.server.config.json` in the Electron package directory, with the script `test:mutation:server`; `test:release` runs the coverage run, the app run and the server run. It mutates `server/src/**` and `server/web/**` (without tests, declarations and the files in the server's coverage `exclude` list) and runs the server's tests through `server/vitest.stryker.config.mts` (`vitest.dir` is `server`). No dependency was added: Stryker is the one of the Electron package, as the server already uses that package's tools.
- **Why from this directory and not from `server/`:** the server imports `../src` (shared code and the source modules). Stryker copies the working directory into a sandbox, so a run from `server/` would not find those files; from the Electron package directory the sandbox holds both. The two runs have separate incremental files and reports (`reports/stryker-server-incremental.json`, `reports/mutation-server.html`), so one does not invalidate the other. Still no failing threshold, still not in CI.
- **Checked:** two files of the server (`web/previewScale.ts`, `store/settingsFile.ts`, the latter imports `../src`) run through the sandbox, then the whole server (first full run, 2026-12-21, 27 min 38 s, 56 tests per mutant on average): score 85.81 % (4,543 killed, 138 timeouts, 760 survived, 14 without coverage, 0 errors); `server/src` 85.19 %, `server/web` 89.73 %. Weakest files: `web/previewScale.ts` 57 % and `store/settingsFile.ts` 63 % (both few mutants), `web/pageLanguage.ts` 67 %, `secrets/secretSeed.ts` 67 % (26 survivors), `sources/templateSource.ts` 68 %, `sources/gallerySource.ts` 72 % (32 survivors), `secrets/fileSafeStorage.ts` 80 %, `engine/connectionLifecycle.ts` 78 % (40 survivors), `sensors/diagnostics.ts` 77 %, `main.ts` 76 %. Best: everything in `http/` is 85 to 100 %, `requestGuard.ts` 95 %.
- **Not done:** the survivors are not looked at yet (equivalent or missing test is not decided for any of them); the incremental file now makes the next run shorter.
- **Survivors worked off (2026-12-21):** ten agents wrote tests for the survivors of the first full run (hand-checked: the mutated line was put into the source, the test file run, the line restored; no Stryker run, a central run follows). About 400 of the 760 survivors are counted as killed; the rest is equivalent or not observable and named per file in the agents' reports (typical: `clearTimeout(null)`, `REGEX.test(null)`, defaults behind a successful match). Test files only, with two exceptions below.
- **Two changes in `server/src` that came out of it:** `websiteSource.ts` closes a page that was crashed or hidden while it was being opened, instead of keeping it as the current page (real race, CHANGELOG "Fixed"); `ServerDeps` has an optional `sleep` that `main.ts` hands to the display engine, so `mainApi.test.ts` no longer waits for real (10.3 s to 2.8 s; the colour-cycle test runs on fake timers). The server's real start does not pass it.
- **First check run (2026-12-21, 10 min 54 s, incremental):** 94.16 % (5,097 killed, 44 timeouts, 305 survived, 14 without coverage, 1 error). 145 of the survivors are static mutants whose result was taken over from the old run (`testsCompleted` 859, the size of the old suite; the suite has 1,085 tests now); several were killed by hand (for example `build/boundary.ts` L30:29, which fails `boundary.test.ts` at once), so the real number is lower. A run with `--force` (testing.md, section 9) gives the true one. The one error is `websiteSource.ts` L159:9 (`current === blockedPage` to `false`): the test runner crashed with `Cannot convert object to primitive value`; counted as not killed.
- **`render/chromiumCardHost.ts` and `render/pngFrame.ts`** were missed by the agents (the agent said there was no list); 15 of their 19 survivors are killed now (page callbacks of a replaced page, loading page not captured, crash interval boundary, log texts, PNG colour type), 5 are equivalent (`pageReady` flags while no page exists, the failure of a load after `close()`, `pixel <= width * height` past the end of a typed array).
- **Final run (2026-12-21, with `--force`, 21 min 21 s, 45.4 tests per mutant):** 96.98 % (5,157 killed, 137 timeouts, 151 survived, 14 without coverage, 2 errors; 97.23 % of the covered ones); `server/src` 96.73 %, `server/web` 98.53 %. The first full run had 85.81 % (760 survivors). Weakest files now: `sensors/readers/drmGpus.ts` 90.9 % (12 survivors), `readers/network.ts` 90.7 % (11), `web/formLogic.ts` 95.6 % (10), `sources/gallerySource.ts` 91.2 % (10), `readers/nvidiaSmi.ts` 89.5 % (8 without coverage, the unreachable defaults named below), `sources/templateSource.ts` 89.3 %, `store/settingsFile.ts` 90.2 %, `engine/captureFeed.ts` 90.9 %. The two errors are `websiteSource.ts` (see above) and one in `readers/procStat.ts`, both counted as not killed. The remaining survivors are not sorted into equivalent or missing test yet.
- **Second pass (2026-12-21, `--force --concurrency 8`, 31 min, 33 tests per mutant):** 97.00 % (5,166 killed, 130 timeouts, 150 survived, 14 without coverage, 1 error). Three mutants fell (`CLEAR` falling through into `RESET` on a landscape panel, the generation counter of the gallery, the dummy window of the template source) and the capture feed's log text is asserted now. The rest was read by hand, one by one, and is equivalent or not observable: guards whose operand is passed to a regular expression (`COUNTER.test(null)` is `false` like the guard, so the guard before it can go: `network`, `cpuInfo`, `cpufreq`, `sysfsPorts`, `drmGpus`, `hwmon`, `rapl`, `drives`), `if (timer !== null) clearTimeout(timer)` made unconditional, `text ?? ""` with another text, `basePath !== ""` in `httpServer.ts` (an empty base path slices nothing), `row <= height` in `simulatedPanel.ts` (the index lies behind the array and is dropped), `field.save !== undefined` in `formLogic.ts` (the type makes `save` required), `.trim()` of `LANG` (the language resolver trims itself), `relative.startsWith("../")` in `boundary.ts` (such a path matches no forbidden prefix anyway), flags that are set again before they are read. A few are only the texts of log lines or error messages of the stop steps in `main.ts` and of the `FatalSerialError` reasons; no test asserts them and none is planned. The count of 150 is therefore close to the floor of this method.
- **Known but not changed:** eight destructuring defaults in `nvidiaSmi.ts` (line 86) cannot be reached, because `fields.length !== 8` is checked before; they stay survivors until the code is simplified.

## D76. The Claude usage card is removed (2026-12-22)

- **Why:** the card (D16) read the login token of Claude Code and kept an encrypted copy of it. Anthropic intends that login for its own apps, and the endpoint is undocumented. The source is removed before the project is published.
- **Decision:** the source is gone from the app and the server, with its settings form, texts, IPC channels and `CLAUDE_CREDENTIALS_FILE`. There is no replacement.
- **Upgrades:** `main/removedSources.ts` deletes the stored token and file path at every start of the app and the server (a missing file is fine). A saved `screenMode` of `claude` becomes the clock. A saved rotation drops only the unknown entry (`SavedSwitcherOrderSchema`); before, one unknown entry discarded the whole list.

## D77. The shared core has its own folder (2026-12-22)

- **Why:** the content sources, the key store and the security helpers serve the app and the Docker server, but lay in `src/main/` next to code that only the app uses. Nobody could see from a path whether a change touches both.
- **Decision:** they are in `src/core/` now (40 modules, moved without a change of behavior). `src/shared/` stays what it is: pure logic that also runs in the browser. `src/main/` belongs to the Electron app alone. Older entries in this file name the old paths.
- **Checked by:** `no-restricted-imports` in `.oxlintrc.json` (core and shared import no platform package and nothing from `main/`, `renderer/` or `server/`), and the server's build, which now refuses all of `src/main/` (`server/src/build/boundary.ts`).
- **Two types changed for it:** `IpcSenderEvent` describes the parts of an event it needs instead of naming Electron's classes, and the checks that know a window moved to `main/rendererAuth.ts`.
- **Not done:** no npm workspaces (E6). The app and the server still each have their own table of sources.

## D78. A saved secret goes only to the address it was typed for (2026-12-22)

- **Why:** the page names the address of Pi-hole, Unraid and LibreHardwareMonitor, and the main process sends the stored secret there. A page that was taken over could have named a host of its own. The Docker server already deletes a secret when its address changes; the app had no such rule.
- **Decision:** `core/originBinding.ts` remembers the address of the first start after a secret was saved. For another address Pi-hole and Unraid refuse to start and ask for the secret again; LibreHardwareMonitor starts without the login, which is optional. A secret saved by an older version is bound at its next start.
- **Not deleted on purpose:** a typing mistake in the address must not cost the saved password. The server keeps its stricter rule (its page has no login) and gets this check in addition, because it uses the same modules.

## D79. One table of the card sources for the app and the server (2026-12-22)

- **Why:** the folder, schema, secret, settings and "is it set up" rule of a source were written down up to four times (main process, tray, server catalog, server secrets, build scripts), and nothing compared the copies. A new source touched about 42 files.
- **Decision:** `src/shared/sources.ts` has one entry per card source. Both variants derive their lists from it: page folders, secret files and channels, container variables, what a changed setting starts again, what the tray and the switcher offer. The build finds the card pages by their folders. The preload calls that every card has come from one function.
- **Not in the table on purpose:** which module runs a source (the main process and the server decide that for themselves, the Media Player needs Windows) and the arguments of its start: the app takes them from its form, which can hold colours that are not saved (the Windows colours), the server from the settings (refined by D116).
- **Difference that stays:** the app offers LibreHardwareMonitor only after one successful load; on the server the default address is its own host.
- **Server build:** Node cannot load the table directly (imports without file extensions), so `server/scripts/build.mjs` bundles `sourceTable.ts` in memory first.

## D80. One poll loop, one card output and one frame sender (2026-12-22)

- **Why:** seven polling services carried their own copy of the timer, the two failure counters, the backoff, the "log a kind only once" rule and the "publish only a changed card" check. The app and the server each had their own code to send a frame. A fix in one copy did not reach the others.
- **Decision:** `src/core/polling/` has `PollLoop` (when to ask next), `CardOutput` (only changed cards) and `SourceApiError` (the base of the API errors). Unraid, Pi-hole, OpenRouter, Weather, RSS, LibreHardwareMonitor and Steam use them; RSS has one loop per feed. `src/shared/sendFrame.ts` sends a frame in both variants, `src/shared/errorMessage.ts` reads the text of a thrown value.
- **Stays in the services on purpose:** what is asked, which card a failure shows and how long the waits are. These differ for good reasons (LibreHardwareMonitor waits for a server that is not there yet, OpenRouter keeps a minimum gap, a refused key ends most runs but not Steam's).
- **Not moved:** Discord, Media Player and Clock are driven by events or a clock, they do not poll.
- **Log text of an unexpected error:** its message with masked paths, but only its name for Weather, RSS and Steam: their requests carry the place, the feed address or the key in the address. Steam called such an error "shape" before, now "internal" like the others.

## D81. Tests against the real thing: contracts, pictures, the page and the image (2026-12-22)

- **Why:** the unit tests run against fakes. A fake that behaves unlike Electron, Chromium or the serial driver hides a fault, and nothing looked at the cards or at the configuration page.
- **Contracts:** `src/testContracts/` says once what a `fetch`, a key store and a serial writer have to do. The app's and the server's adapters run the same cases; `npm run test:electron` runs those for Electron in a real one. The first run found a real difference: in Electron `reader.cancel()` on a `net.fetch` body left the connection open until the timeout; the adapter closes it now.
- **Pictures of the cards:** `server/integration/cards.integration.ts` draws every card page with made-up data and a clock that stands still, upright and sideways, and compares it with `server/integration/references/`. It runs in a stage of the Dockerfile, because another Chromium or other fonts draw other pixels. The references are for `linux/amd64`.
- **Tolerance:** a pixel counts as different when a channel is off by more than 8, and 0.1 % of the pixels may be. Measured: equal runs differ in up to 0.05 % (scaled avatars on the Discord card), one missing small avatar in about 0.2 %. A change of a few pixels passes unseen.
- **The configuration page:** `page.integration.ts` drives it in a real browser against the built server with a simulated display. Its DOM layer stays outside the coverage.
- **Smoke test:** `server/scripts/smoke-image.mjs` starts the image with the options of `compose.yaml` and waits for a picture on the simulated display. The health check alone does not notice a Chromium that cannot start.
- **Mutation score:** a run below 95 % fails (both configurations).
- **Not covered:** the Media Player card (Windows only, not in the image), the cards in Electron's own Chromium with the Windows fonts, and a real panel.

## D82. Secrets are bound to their address (2026-12-20)

_Numbered D74 by mistake until 2026-12-22, like the dark mode; older than D78, which builds on it._

- **Why:** the page has no login (E2), and `POST /api/settings` can change `piholeUrl`, `unraidUrl` and `lhmHost`. The server would then log in at the new address with the stored password, key or login: a secret could be taken without ever being read. Found in the security audit of the Docker variant.
- **Rule:** `server/src/http/secretBinding.ts`: when the normalized origin of one of these three addresses changes (host, port, scheme, or becomes empty or unusable), `apiRoutes.ts` calls the source's own clear channel before the change is applied; the secret has to be typed again. `SettingsStore.update` returns `previous` for this. The Windows app is not touched.
- **Details:** an address that was empty or unusable before binds nothing (a key saved before the address is typed stays); the other sources talk to fixed addresses and need no binding.
- **Order of the page (2026-12-23):** `sendForm` in `server/web/formCheck.ts` saves the address, then the secret, then puts the source on the display. The other way round a stored secret started the source at the old address, was sent there and was then deleted by this rule. While the sources do not run, a change that would delete a secret is refused (503), because nothing could delete it; the store asks `secretsToClear` before it writes. With the secret the page sends the settings it was typed for: when somebody changed the address between the two requests, `typedForOtherAddress` refuses to store it (409). A call with the plain argument list (a script) has no such check.
- **Known limit:** a secret from the environment is written again at every start for the saved address; the docs say that such a setup needs a protected page.
- **Also:** the webpage source refuses IPv6 link-local (`fe80::/10`) and `fd00:ec2::254`; `docker.md` names the `ufw` bypass, the readable `/api/state`, the feed check as a probe and the 16 event places.

## D83. Releases are built by CI and published by hand (2026-12-22)

- **Goal:** a download for people who do not want to build the app, from a build that everyone can follow.
- **Decision:** a tag `vX.Y.Z` runs `.github/workflows/release.yml`: checks, installer, portable exe, SHA-256 checksums, and a **draft** release with the changelog entry.
- **Why a draft:** CI has no display. The files of the draft are tested with a real one, and exactly these files are published.
- **Two jobs:** the one that installs and runs dependencies can only read the repository; the one that may write runs none of their code.
- **File names without spaces** (`Glimmer-Setup-X.Y.Z.exe`, `Glimmer-Portable-X.Y.Z.exe`): GitHub renames uploaded files with spaces, and the checksum list would then name other files.
- **App ID:** `com.github.osiriz.glimmer`, after the GitHub account of the repository, set before the first public release because a later change installs the app twice.
- **Left out for now:** code signing and a published Docker image.

## D84. The app looks for a new version, on by default (2026-12-22)

- **Goal:** people hear about a new version without following the repository.
- **Decision:** `src/core/updateCheck.ts` (moved from `src/main/` by D103) asks GitHub's API for the newest published release 30 s after the start and once a day (after an hour when there was no answer). A newer version appears in the top bar, in the settings and in the tray menu; a click opens the release page.
- **An exception to a rule:** otherwise the app only contacts services the user set up as a source. It is on by default all the same, because a check that has to be found and turned on first would reach almost nobody. README and [privacy.md](privacy.md#the-update-check) name the exception, and a switch in the settings turns it off.
- **No automatic installation:** it would need another runtime dependency, the files are unsigned, so a planted update could not be told apart, and the portable exe cannot replace itself.
- **What is trusted:** only a tag of the form `vX.Y.Z` is read from the answer. The address of the page is built in the app, so an answer cannot lead anywhere else. Redirects are refused, the answer is limited to 1 MiB and 10 s.
- **The choice** is in `startup.json` (`updateCheck`), because the main process runs the check and knows no settings of the page.
- **Limits:** renaming the repository or the account ends the check in installed apps (redirects are refused). A development build only checks on request. The Docker variant has the check since D103.

## D85. The connection of the app is a state machine (2026-12-22)

- **Why:** seven fields of `state` (`isConnecting`, `isDisconnecting`, `wantConnected`, ...) described the connection together. Any module could set any of them, and combinations without a meaning were possible.
- **Decision:** `src/renderer/connectionMachine.ts` holds one phase (`idle`, `connecting`, `connected`, `closing`), the wish for a connection, the retries and the RESET marker. They change only through its methods. It knows no DOM and no Web Serial; `connection.ts` does the work.
- **Stays on `state`:** the port, the LCD, the send loop and the timers. They are resources, not state.
- **An attempt owns the connection** until it is closed. Before, a connect attempt that a suspend had interrupted still ran its own cleanup afterwards and could close the session of the attempt after it. Now it notices that it is no longer the owner and only logs.
- **A connect starts only from `idle`:** one that comes while the session closes is refused; the port poll that starts afterwards connects when a connection is still wanted.
- **Not shared with the server:** its `connectionLifecycle.ts` is one loop that connects, waits and repeats, and has no user gesture and no port chooser.

## D86. The start of the server in named steps (2026-12-22)

- **Why:** `startServer` was one function of 283 lines whose parts shared variables that were set later.
- **Decision:** `startServer` is the order of the steps only. What is on the display (sources, switcher, colour cycle) is `ContentRuntime`, which exists before the sources do and answers that nothing runs until then. `startServerApi` joins the HTTP parts, `createSources` prepares the secrets and registers the sources.
- **The stop** is a list of steps in their order; a failing one is logged and the rest runs. This now holds for every step.
- **Unchanged:** the order of the start and of the stop, the API and the log messages.

## D87. No full-frame threshold: only the bytes decide (2026-12-22)

- **Why:** a change of 25 % of the area or more sent the whole frame (setting "Full-frame threshold"). The rule came from the time of the picture faults that D26 fixed, and from the assumption that many small transfers are expensive.
- **Measured** on a Rev A panel with the rectangles of `PixelDiff` (pyserial on Windows, each write flushed, one block and up to 32 separate cards): the panel takes 160 KB/s whatever the chunk size and the number of rectangles.

  | Changed area | With the 25 % threshold | Without                          |
  | ------------ | ----------------------- | -------------------------------- |
  | 10 %         | 192 ms                  | 192 ms                           |
  | 26 %         | 1920 ms                 | 500 ms                           |
  | 40 %         | 1920 ms                 | 768 ms                           |
  | 60 %         | 1920 ms                 | 1152 ms                          |
  | 80 %         | 1920 ms                 | 1536 ms (block), 1703 ms (cards) |

- **Decision:** `PixelDiff` sends a full frame on the first update and when the regions would cost at least as many bytes. No threshold can be faster than that, so the option and the setting are removed in the app and the server. A value saved by an older version is ignored and dropped by the next save.
- **Limits:** only the time was measured, on one panel. Whether large regions are free of picture faults has to be judged by eye; they are written exactly like full frames (header, drained 2560-byte chunks).

## D88. Content sources do not import from each other (2026-12-22)

- **Why:** helpers lay in the source that needed them first: every card took its message card from Steam, Pi-hole took its address rule from Unraid, the app window took its colours from the Clock and LibreHardwareMonitor. Nobody could change or remove one source without looking at the others.
- **Decision:** `src/sourcekit/` has what several sources use, `src/shared/appearance/` what the app window uses as well. Names of a source on a shared helper are gone (`normalizeUnraidUrl` is `normalizeServerUrl`, `lhmPalette` is `cardPalette`, `clockPalette` is `accentPalette`, `LhmStyle` is `CardStyle`). Older entries in this file use the old names.
- **The image cache** of Steam and Discord is `src/core/imageCache.ts`. It has no default for the allowed addresses any more: every source names its own CDN.
- **Two functions were called `formatCount`** and did different things: `formatInteger` ("1,234") and `formatQuantity` ("6 Disks").
- **Zod stays out** of `format.ts`, `cardPalette.ts`, `hue.ts` and `accentPalette.ts`, because the card pages bundle them.
- **No change of behavior;** saved settings keep their keys (`lhmHue`, `lhmTheme`).

## D89. The card pages bundle no zod (2026-12-23)

- **Why:** five card pages (Clock, LibreHardwareMonitor, Media Player, RSS, Steam) were about 460 KB minified instead of 3 to 13 KB. They took one constant or helper from a file that also imports zod or the texts of the app, and esbuild cannot drop zod. A card gets data that was checked before (`cardSchema`), so it needs only the types.
- **Decision:** `intervals.ts` (split from `refreshRate.ts`), `rssView.ts` and `steamFormat.ts` hold what the pages use, without zod.
- **Checked by:** `src/templates/markup.test.ts` bundles every card and fails when it contains a package from `node_modules`.

## D90. One folder per content source (2026-12-23)

- **Why:** the files of one source were spread over `shared/`, `core/`, `renderer/` and `templates/`. Who works on a source should find it in one place and hardly touch the core.
- **Decision:** `src/sources/<name>/` is cut by source first and by where the code runs second: `model.ts` and `view.ts` (pure), `host/` (Node), `card/` (card page), `options/` (app window). All ten card sources moved, without a change of behavior; Website and Gallery show no card and stay where they are. Media Player has `hostWindows/` instead of `host/`, because it needs Electron and a native Windows library. The card folder of Steam is now called `steam` instead of `steam-profile`, like the source.
- **Every source writes its own block of options** as HTML and code. A declarative description of the forms was rejected: it would need exceptions again and again. D112 refines this.
- **Checked by:** the lint rules per folder, and the server's build, which refuses `options/` and `hostWindows/` everywhere and `host/` in the web page.
- `settings.ts`, `ipc.ts`, `bridges.ts`, the preload and the texts still named every source; D92 changed that.

## D91. The shared parts are sorted by purpose (2026-12-23)

- **Why:** `core/` and `shared/` still mixed what only content sources need with the rules of the app, and `shared/` was one long list.
- **Decision:** `src/sourcekit/` has the same parts as a source: pure files, `host/` (polling, IPC base, secrets, image cache, `SourceEnvironment`), `card/` (page runtime) and `options/` (start of a card). The source table is `src/sources/registry.ts`. `src/templates/` is gone; the built pages are still in `dist/templates/`.
- **`src/shared/`** has `display/`, `appearance/`, `content/`, `diagnostics/`, `app/` and `i18n/`. `settings.ts`, `ipc.ts` and `bridges.ts` stay at the top: they are the contract between the processes.
- **Checked by:** `src/sources/imports.test.ts` (no source imports from another one, `core/` and `sourcekit/` from none), the lint rules per folder and the server's build.
- Older entries in this file use the old paths.

## D92. A source owns its settings, texts and channels (2026-12-23)

- **Why:** after D90 a new source still meant edits in long central files: settings, defaults, IPC schemas, bridges, preload, four language files.
- **Decision:** the folder of a source also has `settings.ts`, `texts.ts` (all four languages), `ipc.ts`, `intervals.ts` and `source.ts` (its entry in the source table). The central files only put them together, one line per source. `src/sources/names.ts` lists the names; a name that is missing in a table does not compile.
- **One bridge for all card sources:** `window.cardSources` has `invoke`, `send` and `on`, and refuses every channel that does not start with the name of a source. The typed calls of a source are in its `options/bridge.ts`. The channels stay `<name>:<action>`: one shared channel with the name as an argument would need a second lookup of the schema and make logs and the server's API harder to read, without any gain.
- **Checks stay in the core:** `TemplateSourceIpc.handle` and `on` check the sender and the arguments before any code of a source runs; `handleSecret` saves and deletes a secret and forgets the address it belonged to (D78). The channels of all secrets are now called `saveSecret` and `clearSecret`.
- **Unchanged for users:** the names of the saved settings and of the secret files.
- **The runtime state** of a form is in its `options/state.ts`; `renderer/state.ts` names no source any more.
- **Still central:** the entry in the dropdown, and on the server `sourceTable.ts`, `sourceCatalog.ts` and the forms of the configuration page (split per source in D93).

## D93. Every source has its own form on the configuration page (2026-12-23)

- **Why:** the page described its forms as data in one file (`forms.ts`, D69), with special kinds of fields for the weather, RSS, Discord and LibreHardwareMonitor. That is the pattern D90 rejected for the app: every new source needed a change in the shared parts.
- **Decision:** `server/web/sources/<name>/` has `check.ts` (what the form may send and when it is valid, tested) and `form.ts` (the fields, written by hand). They use the shared parts of `ui/formKit.ts`: text, secret, switch, dropdown, the two colours with their lock. `ui/sourceForms.ts` has one line per source; a missing one does not compile. The forms stay in `server/`, because `src/` never imports from it (changed by D112).
- **Unchanged for users:** the old and the new page were compared in a browser, with and without stored secrets: same markup and same requests.
- **The preload bundles no zod:** it took `parseLanguageState` from a file that imports zod and was 760 KB. Now the renderer checks the answer, as it does for every other bridge, and `preload.test.ts` fails when a package from `node_modules` gets into the bundle.

## D94. No automatic connect around a sleep of the computer (2026-12-23)

- **Why:** after Windows sleep the display stayed off until the app was restarted. The suspend closed the port, but the port poll found the display again and connected at once, while the computer was going to sleep. After waking up a write hung ("Serial drain timed out"), and because the writer kept its lock, Chromium refused to close the port on every later try ("Cannot abort a locked stream").
- **Decision:** from the suspend until `RESUME_SETTLE_MS` (5 s) after the resume nothing connects by itself (`fellAsleep()` and `wokeUp()` of `connectionMachine.ts`: `shouldReconnect` and `claimAutoStart()` say no). A click on Connect works at any time and ends the pause.
- **A writer that cannot close is released** after its abort (`closeSession`), so that the port can be closed as soon as the write in flight ends. Chromium still waits for that write: a write that never ends needs a replug or a restart of the app.

## D95. The log explains a problem on its own (2026-12-23)

- **Why:** a review found hardly any careless catch, but a log file that could not explain most problems: no version, no end of an outage, no sleep, and one word (`network`) for a wrong name, a closed port and a refused certificate.
- **A fourth persisted level, `notice`**, for the start of the app with its version, the end of an outage that was logged, and suspend and resume. Using `warn` for them would have made warnings meaningless. Nothing else becomes a notice, so the file stays short.
- **Cause codes:** next to kind and HTTP status, a log line and an error may carry a code from a fixed form (`networkCause`, `shapeCause` in `src/core/http.ts`). The original message stays out: an invalid header makes Chromium quote its value, and that is the key.
- **One place per rule:** paths are masked in the sink of the log file, `OutageLog` writes an outage once also when the Content Source Switcher starts the source again and again, and `KeyStore` tells when a stored secret cannot be used instead of only acting as if there was none.
- **Nothing gives up for good:** a page that keeps crashing is loaded again with growing delays, and a webpage that cannot be loaded is tried again after 15 s up to 5 min.
- **Saving in `startup.json`** (D45) refuses when the file exists but cannot be read: writing the defaults would have turned a disabled update check on again. At the start an unreadable file still means the defaults.
- **A failed start** of the app shows an error box with the log folder and exits. Before, it kept running without a window and held the single-instance lock.
- **Docker variant:** a Chromium that ends on its own stops the server with exit code 1, and the restart policy brings it back. One that cannot start still leaves the page running (D65), and `/healthz` stays healthy; it only says `sourcesRunning`.

## D96. When a frame goes to the display (2026-12-23)

- **Why:** a performance review (measured with a simulated panel) found that every card appeared about one second later than it was painted, that a slow source sent an empty card first, that the clock and the gallery sent their first full frame twice at every start, and that the clock skipped a second now and then.
- **One place decides** (`sendChangedFrame` and `renderDiff` in `renderer/sceneCore.ts`): nothing goes out while connecting, disconnecting or during a hold; a frame that is held back stays marked and goes out afterwards. A capture calls it directly instead of waiting for the next tick of the render loop.
- **A card ends its own hold** 150 ms after its first "painted" signal instead of after a fixed second. Without these 150 ms 9 of 20 measured switches sent an empty card first, with them none of 20: the signal can come before the picture. A second capture one second later makes sure that a source with rare updates does not leave such a picture on the display. The upper limit is 5 s: longer would show the old source under the new name, shorter would show an empty card more often. A page without a card reports nothing (`templatePreload.ts`).
- **A change of the monitors keeps the diff baseline.** Windows reports one at every start. A picture that is wrong on the panel without the app knowing is therefore no longer repaired by accident; the Sync button does that.
- **The gallery keeps display-sized pictures only** and draws when the picture changes; the photo in full size is released right after scaling. A picture is valid for one frame size and one fit mode, otherwise it is loaded again. The data URL is decoded by hand (the CSP forbids `fetch`), and the scaling asks for high quality, because an `ImageBitmap` aliases at the default.
- **The portable exe is packed with zip instead of 7z** (`portable.useZip`): it unpacks itself at every start, which took about 5 s and now about 2 s, for a download that is about 48 MB larger.
- **The preview is drawn only while the window can be seen**, as the main process reports it: `document.hidden` stays false in the tray, because background throttling is off.
- **Not checked:** the behaviour on a real panel.

## D97. A minute of white and black against image retention (2026-12-23)

- **Why:** bright areas that stay in one place for a long time leave a shadow on the panel that fades by itself. On an LCD this is image retention (charges that collect in the liquid crystal), not the wear of an OLED. Manufacturers advise a uniform or changing picture against it.
- **Decision:** a button in the settings (section _Display_) sends full white and full black frames in turn for one minute, with a countdown, and then the content again. A second click or a lost connection ends it.
- **Not proven:** that alternating is better than a plain white, a plain black or a switched-off panel, and that one minute is enough. The texts therefore say "may".
- **Full contrast on purpose:** the dark mode does not apply to these frames. The brightness stays as it is set.
- **Both variants:** the configuration page of the Docker variant has the same button. The server runs the minute, so it goes on when the page is closed, and every open page shows the countdown and can end it (`POST /api/retention`).

## D98. Mutation tests in parts, and only for what changed (2026-12-23)

- **Why:** Stryker writes its result only at the very end. A full run of the app was interrupted after 65 minutes at 83 % and left nothing, and nobody could tell meanwhile whether it was still working.
- **Decision:** `npm run test:mutation` starts [scripts/mutation.mjs](../scripts/mutation.mjs) instead of Stryker. It tests only the files changed since the branch left `main`; the whole project needs `--all` and belongs to a release (`npm run test:release`). The work is cut into parts whose results are kept one by one, an interrupted run goes on, and a line every minute says where it stands.
- **No incremental mode any more** (D48): it kept old results for surviving static mutants when only tests were added, so its score was not reliable without `--force`. Every part is a full test of its files; the time is saved by testing fewer files.
- **A finished part counts only for the same state** of code, tests and configuration (a hash of the files), because every mutant runs against all tests.
- **Compared with the last full run on the same computer** (`reports/` is not in git): the summary lists the new survivors first. A mutant is recognised by its code and not by its line number.
- **Rejected:** a mutation run in CI (hours of computing time for every pull request) and a lower number of mutants by leaving out kinds of them (it would hide real gaps).

## D99. One app in two variants: a feature is built for both (2026-12-24)

- **Why:** the button against image retention (D97) was first built only for the Windows app, although nothing technical spoke against the server. It was noticed after the release had been tagged.
- **Decision:** the Windows app (Electron) and the Docker variant (Linux) are one app. Every new feature, option and fix is built for both in the same change. The only exception is a technical reason: it needs Windows or Electron, or makes no sense on a home server (the Media Player: nothing is played there). An exception is named before the work starts, not afterwards.
- **Shared code first:** the logic goes to `src/shared/`, `src/core/`, `src/sourcekit/` or the folder of the source; each variant adds only its own wiring.
- **Checked by a test:** `server/web/variants.test.ts` compares the controls of both pages. A control that only the app has fails it, unless it is listed there with its reason. It sees only what is in the two HTML files; a feature without a control there still needs the look at the other variant.
- **Older gaps:** closed by D103.

## D100. Rev B is refused, and the panel is asked for its size (2026-12-24)

- **Partly replaced by D101:** Rev B, Rev C and the `1CBE` displays are supported now. The size question below still applies.
- **Why:** a Rev B panel has the USB IDs of Rev A and was accepted through them, although it speaks another protocol. The UsbPCMonitor 5" and 7" speak exactly the Rev A protocol, so they need only their size.
- **Rev B:** its serial number `2017-2-25` (`lcd_comm_rev_b.py`) rules it out (`isRevBPort`). The app shows a message of its own and does not try again; the server refuses the path before it opens the port.
- **Unknown serial numbers stay accepted** with the VID/PID: the one of the UsbPCMonitor 5" and 7" is not documented, and a list of allowed numbers could lock them out. Another device with these IDs (the manufacturer mentions some) is therefore still possible.
- **Size (changes D49):** `initSize()` sends command 69 at every connect and reads the answer: byte 1, 2 or 3 six times for 320x480, 480x800 and 600x1024. It asks twice and waits 500 ms each time. The official 3.5" never answers, so its connect takes about 1 s longer, and it stays at 320x480. A simulated display is not asked.
- **Server:** the engine takes over the size of the connected panel, drops the old picture and has the source on the display drawn again.
- **Not possible without another protocol:** the Turing 5", 8.8" and 2.1" (Rev C) and the `1CBE` USB models, which also need a WinUSB driver.
- **Verified by hand (2026-12-24):** the Windows app with a real 3.5" panel: connecting and reconnecting after an unplug work with command 69, and the picture is clean.
- **Not checked:** any 5" or 7" panel, and the Docker variant with a real panel after this change. A full frame of the 7" is 1.2 MB, about 8 s at the 160 KB/s measured on the 3.5" (D87).

## D101. Drivers behind one interface, and every display that can be reached without a vendor driver (2026-12-24)

- **Why:** the app should run on as many displays as possible. Everything above the protocol (cards, diff, send loop, connection) does not depend on the panel.
- **Interface:** `PanelDriver` (`panelDriver.ts`) with `capabilities` (`dimming`, `reset`, `pixelFormat`, `partial`, `rectOverheadBytes`). The callers ask for the ability, never for the model. `panelModels.ts` recognises a device, `panelDrivers.ts` builds the driver; only these two files know which protocols exist. A new model is an entry there, a new protocol one more class in `drivers/`.
- **Replaces the refusal of Rev B in D100** and extends D7: the serial number still counts more than the USB IDs.
- **Sources:** the protocols are ports of `library/lcd/` of the Python project (GPL-3.0-or-later like Glimmer, credited in each file). The list of the USB models, their sizes and which picture format they like come from the documentation of TurzxOpenSource (MIT); no code was taken from there. Where both differ, the manufacturer counts (9.2": 464 columns, not 462).
- **Byte comparison:** `scripts/gen-panel-golden.py` records what the Python drivers send; the tests compare our drivers with it: the bytes and their order, not the pauses or the size of each write (those have tests of their own). The PNG, JPEG and DES code of the USB displays is our own, to keep the app free of new dependencies.
- **Model setting:** it only chooses within a family that shares an identity (Rev A or B; the sizes of Rev C). A choice of another family is ignored, so a wrong one never sends the commands of one family to a panel of another. Rev A and B are the exception by nature: Rev B asks HELLO three times (30 bytes, five whole Rev A commands) and sends nothing else without an answer.
- **No dimming:** XuanFang A01 and A02 only know on and off. They run at full brightness (the cap of D9 cannot apply), the slider is locked and says why, and a saved 0 % does not leave the display dark.
- **Rev C:** asleep it is one USB device, awake another. The app opens the sleeping port up to 15 times and then uses the new one. The IDs of the awake device belong to the USB gadget driver of Linux, so other devices may have them: they come after every sure match, and without the right answer to HELLO nothing else is sent.
- **USB displays (vendor `1cbe`):** WebUSB in the app, the npm package `usb` in the server only (native, the same WebUSB interface). Always the whole picture: PNG, or JPEG for the models that prefer it and for pictures over 950,000 bytes. The panel's own rotation is not used; the picture is turned before it is sent.
- **Windows driver:** these displays need `winusb.sys`, the generic driver of Microsoft. Glimmer ships and installs none; the README describes how to assign it. Models that need a driver or a firmware of the manufacturer are left out.
- **Layouts** (more in D102)**:** no new templates. `displayScale` (D56) limits the zoom by the long side too, so a square display shows the whole layout. The WeAct 0.96" and the USB models 1.6", 1.8" and 12.68" are left out: nothing would be readable.
- **Differences from the originals, on purpose:** Rev B needs a complete answer to HELLO (the original goes on as A01), and the LEDs on the back of the "flagship" are not set. Rev C is not restarted at every start (0x84) and is asked five times, not forever. WeAct is recognised by its USB IDs only, not by a serial number that starts with `AB`, and is not asked for its version. Rev D gets 64 packets in one write.
- **A picture that is cut off** (crash, unplugged host, killed container) may leave a panel waiting for its pixels, so it takes the next commands for them. Rev A gets its reset after a loss. Rev B and Rev C have none here and may have to be unplugged briefly; owners of a Rev C 5" report exactly that (issues 1030 and 1075 of the Python project). The original sends Rev B a whole white picture at every start, which would end that; it is left out until an owner confirms the problem. New settings wait for the running picture.
- **USB displays on Linux:** a kernel driver on the interface is not detached (the original does): these displays have an interface of their own class, so none should claim it, and the call could take the display from another program.
- **Assumptions nobody could check without the hardware:** that a missing answer of a USB display is harmless, whether Windows assigns WinUSB by itself (the manufacturer expects a driver to be installed and opens the generic interface of `winusb.sys`), and that Rev C needs no repeated picture (its status answer is read and ignored).
- **Settled with the two projects (2026-12-24):** USB panels built in landscape take a landscape picture as it is (`RotateToNative` of the manufacturer). The pause of 50 ms of Rev B is needed: the original notes far fewer corrupted pictures with it. WeAct needs no version request: the original ignores the answer and goes on without one.
- **Rev C as its owners report it** (issues 870, 1022, 1030, 1054 and 1075 of the Python project): the sleeping device can stay visible while the panel is awake, so an awake one that is there already is taken. `CT21INCH` is the serial number of 2.1", 2.8" and 5" panels and says nothing about the size; the 2.1" even answers `chs_5inch`. Awake, `1d6b:0121` was reported for a 2.1" (one owner) and `1d6b:0106` for the 5". Without a size the 5" is assumed; the setting corrects it. A 5" can also sleep as `1a86:ca50`, the 8.8" as `1a86:ca88`.
- **Known risk:** on Linux the serial driver can block with a Rev C display ([issue 1075](https://github.com/mathoudebine/turing-smart-screen-python/issues/1075) of the Python project). A blocked write ends after the timeout and the server connects again.
- **Verified by hand (2026-12-24):** the Windows app with a real 3.5" Rev A panel connects, sends full pictures and regions, and connects again for another model and language; the log is clean. The picture itself was not looked at. Every other model ran against simulated devices only; the Docker image was not built.

## D102. Large displays show more, not only bigger (2026-12-24)

- **Why:** D56 enlarges the layout of the 3.5" on every display. From 7" on that left large empty areas, and the history graphs were missing with three cards, although there was room for them.
- **Scale:** from a short side of 600 pixels on, the page has 400 layout pixels on its short side instead of 320 (`ROOMY_FROM_SHORT_SIDE`, `ROOMY_SHORT_SIDE` in `displayScale.ts`). These displays are physically larger, so the text is still larger than on the 3.5". This replaces the zoom of 1.875 for the 7" (D56). Smaller displays, the 5" included, keep their zoom.
- **The host sends more, the page shows what fits.** The host does not know the display. The lists have a fixed upper limit, and the page hides the rows without room: RSS 30 entries in at most 3 pages, Discord 30 members and 6 voice channels, Steam 30 friends, Pi-hole 10 per list, OpenRouter 10 models, Weather 7 days and 8 hourly values, Unraid 32 disk temperatures and 5 cache pools. No source sends more requests for it, only Discord and Steam load more avatars.
- **Graphs (changes D57):** the service hands out the history of every card on the screen, and the page decides, card by card (`planLhmCards`): on a display larger than the 3.5" a card draws its graph when its content is at least 135 layout pixels high. A tall card beside two low ones can therefore be the only one with a graph (800x480), and four cards on 800x1280 or 600x1024 have none.
- **One head for all sensor cards:** title, percentage and first bar have one size on the whole screen, chosen for the lowest card (`headStep`). Before, every card chose it by its own height, so the figures, bars and graphs of cards side by side started at different heights. Below the head come, the most important first: graph, thread strip or second bar, tiles, further devices. Cards of the same height get plots of the same height, and rows of tiles are full. The 3.5" keeps its fixed layouts in `card.css` (`lhmSmallDisplay`); the heights and priorities of D57 hold only there.
- **Height of the graph:** the limit of 30 % of the display (D57) is lifted from a short side of 640 or a long side of 1280 pixels on. The 7" keeps it: it has the slow serial connection.
- **The size of a step belongs to the display, not to one panel.** What stands side by side has the same head, row height and edges in every source. A panel without data gives its room to the others.
- **Lists:** Discord and Steam use the largest row size that shows everybody. RSS rows are as high as their text, few entries get larger text, the entries are spread evenly over the pages, and the newest one covers columns that would stay empty.
- **Long, wide and nearly square displays:** container queries in layout pixels and `aspect-ratio` choose the arrangement. The clock and the Media Player use the portrait arrangement on nearly square displays. No new templates.
- **Unchanged:** 320x480, 480x320 and 480x480. The example cards were compared pixel by pixel with the state before.
- **Consequence:** with the history turned on, a layout of three or four cards changes with every poll, also on a display that shows no graph. The page is captured then, but an equal picture is not sent.
- **Limits:** a source with little data (one friend, one feed entry) leaves room on a very long display, and so does a RAM card alone without history. When sensors are missing, cards side by side can end at different heights.
- **Not checked:** a real large display, and an Unraid server with several pools. The card takes every cache device that reports a size as one pool.

## D103. The older gaps of the Docker variant are closed (2026-12-24)

- **Why:** D99 asks for the same features in both variants; some older ones existed only in the app.
- **Added to the server:** a webpage that cannot be loaded is tried again, the chart of the last transfers with the changed regions, speed and connection, the update check, the problem report, and setting up the webpage.
- **Update check:** the class and the start-up file moved to `src/core/`. On by default, as in the app (D84). A check on request asks GitHub at most once a minute, because the page has no login. A server without a version (`dev`) starts no check by itself.
- **Problem report:** the server keeps the last 500 log lines (`notice` and above) in memory, because it writes no log file. Paths and device names are masked. `GET /api/report` has the same guards as the diagnostics.
- **Setting up the webpage:** a container has no screen for a window. The page asks for pictures of the webpage and sends clicks, scrolling, text and a fixed list of keys back (`websiteSetup.ts`). It acts on the page that is on the display, so its profile and its address rules hold without a second browser. The Content Source Switcher waits meanwhile.
- **Inputs:** one at a time and in order. The page sends an input again until the server has answered; its number keeps the server from entering it twice.
- **End of a setup:** saves the scroll position and loads the webpage again when it is still on the display. It never changes the picked source.
- **Safeguards:** one setup at a time; it ends 5 minutes after the last input or 30 s after the last request for a picture; nothing that is entered is logged, not even the error of an input.
- **Accepted risk:** the page has no login, so whoever reaches it can use the login saved in the webpage. The dialog, [docker.md](docker.md#security) and SECURITY.md say so.
- **Only in the app, on purpose:** the folder dialog of the gallery (the path is typed), the Disconnect button (stopping the container turns the display off), and what needs Windows. `variants.test.ts` lists each with its reason.
- **Limits:** no popups, and the opened list of a selection field is not visible (it works with the arrow keys).
- **Not checked:** the Docker image, a real panel and touch devices.

## D104. AdGuard Home: the figures of its dashboard, read-only, with an optional login (2026-12-24)

- **Goal:** a card for AdGuard Home next to the one for Pi-hole (D35), in both variants (D99), in the colours of its web interface. The logo is only hinted at with a small inline drawing, no image file.
- **Data:** the REST API of the web interface (`/control/...`), checked against its `openapi.yaml` and the source code of v1.0.3. The four figures are those of its dashboard, so the card and the web interface agree.
- **Login:** Basic Auth, because AdGuard Home has no tokens, app passwords or read-only users. It is optional, as AdGuard Home also runs without a user. The shared parts of the LibreHardwareMonitor login (schemas, header, form handling) moved to `src/sourcekit/`.
- **A refused login ends the polling, and the statistics are asked for alone.** AdGuard Home blocks an address after five failed logins for 15 minutes. Three parallel requests with a wrong password would use up three of them, and polling on would keep the block alive. A blocked address gets the same empty 401, so the card names both causes. For the same reason a form of the server page starts its source once, with its last save, and no longer also when the secret is stored.
- **Statistics switched off:** AdGuard Home then goes on answering with the figures from before. Only `GET /control/stats/config` tells, so it is asked with every poll and the card says that the statistics are off.
- **24 hours:** `recent=86400000`, known since v0.107.72. Older versions ignore it and answer with the whole period they keep; a server that keeps less than 24 hours answers 400 and is asked again without it. The card always names the period it got.
- **Colours:** the dark theme of AdGuard Home with outlined tiles and coloured figures. Coloured text on its lighter panel colour would have had too little contrast.
- **Layouts:** one page for every display (D102): 2×2 figures in portrait, four in a row in landscape and on nearly square displays, all lists below each other on tall bars, the graph beside the lists on wide bars. Only the bars show the upstreams. A list is as high as its rows, and what the lists leave goes to the graph.
- **Shared with Pi-hole:** the geometry of the graph (`sourcekit/queryGraph.ts`), `formatCount` and `formatClock`. The cards stay separate pages.
- **Not built:** switching the protection (nothing on a display can be clicked, and the app only reads), self-signed certificates (like Unraid, D21), several instances.
- **Checked:** the client and the service against v0.107.77 in a local container: login, client names, a pause, a period of 6 hours and of 7 days, statistics switched off, a wrong login and the block after five of them.
- **Limits:** the figures of threats and adult websites stay at 0 while these services are off. A period of days follows the days of UTC, as AdGuard Home counts them.

## D105. Calendar: ICS addresses and imported files, an own reader, stored like secrets (2026-12-25)

- **Goal:** the next events on the display, also those of a waste collection calendar that a town offers as a file. Any ICS address and any ICS file, in both variants (D99), in the look of the Clock, LibreHardwareMonitor and RSS cards.
- **Own reader instead of a library:** the project adds no runtime dependency for a format it can read itself (D32). `ical.js` 2.2.1 was tried: an impossible rule (`FREQ=SECONDLY;BYMONTH=2;BYMONTHDAY=30`) did not finish within 15 s, and 500 weekly series since 2010 took 6 s, because it walks every series from its beginning. A calendar is third-party data and is read on the main thread, so the own reader jumps to the shown range and every loop is bounded. Its dates were compared with those of `ical.js` and `python-dateutil` for 10,000 random rules; the differences left are open points of the standard or limits of `ical.js`.
- **An address is a secret.** The "secret address" of Google Calendar opens the whole calendar, and the page of the Docker variant shows the settings to everyone who reaches it. Unlike the RSS addresses (D32), addresses and files are therefore encrypted by the host and never handed out; the settings hold an id, the kind and a name. They are not a `secret` of the source table: that has room for one value per source and a variable of the container, and a list of calendars has neither.
- **A name is never made from the path of an address**, only from the calendar itself or the host, because the path can be the key.
- **Files are copied, not linked.** The path of a file means nothing on the server, and in the app a link would break when the file is moved. The text goes through the same channel in both variants. `POST /api/calendar:import` is therefore the only path of the server with a larger body limit; every other one keeps 64 KiB, and only one file is imported at a time, so that the bodies cannot fill the memory.
- **The list is saved when a calendar is added,** not with **Load**: the address is stored by then, and an unsaved list would leave it behind. What is left behind anyway is deleted after an hour, at a later start or as soon as another calendar is added to a full store, so that a form that is still open loses nothing. At most 32 calendars are stored, so that nobody can fill the disk through the open page.
- **No pages:** every page turn repaints the display (about 2 s on the 3.5"), and the events that come first are the ones that matter.
- **Midnight, beginning and end without a request:** the host works out when the card changes next. It makes the card again at least every 15 minutes, in case the clock or the time zone was changed, and at most every 10 seconds, so that a calendar with an event every second does not keep the display busy.
- **Order:** by the beginning, but whole days that began before today (holidays, a trip) come after today and tomorrow. They would otherwise be the large event for weeks and hide the bins of tomorrow.
- **12 months ahead,** so that a yearly event always has its next date in the range.
- **Not built:** CalDAV and logins, reminders, tasks, the colours of a calendar, renaming a calendar.
- **Same identity, different event:** some programs give every event of a file the same UID. Events with the same UID and SEQUENCE are therefore all kept when their beginning or title differs. The price: two versions of one event with different titles and the same SEQUENCE both show.
- **Limits:** a series that repeats hourly or more often shows only its first date, and `RANGE=THISANDFUTURE` changes only the date it names.

## D106. Uptime Kuma: the public data of a status page, in our own look (2026-12-25)

- **Goal:** see at a glance whether a monitored service is down, in both variants (D99).
- **A status page instead of the API key.** An API key of Uptime Kuma opens only `/metrics`, which has no history and, in 1.23 and 2.0, no uptime; the first key also switches the login of `/metrics` off for good. The Socket.IO interface of the dashboard needs the full login. The JSON behind a status page has the latest checks and the uptime, needs no secret, and the user picks and orders the monitors there. The price: the page is public to everyone who reaches Uptime Kuma, and its cache delays a failure by up to a minute.
- **One field:** the address of the page as the browser shows it. Only the origin and the slug are used; the guide for creating the page is behind the "i" of the field.
- **Never up when in doubt.** Uptime Kuma goes on answering with the last state of a paused monitor, and a status page does not say that it is paused. A monitor whose latest check is much older than its usual gap is therefore shown without a state ("No check"). The usual gap is the median of the latest five, without the retries after a pending check: over all known checks a raised interval would count only after days. The same happens to the monitors of an outdated card after a few minutes. Ages are measured with the clock of the server.
- **An unknown page in 1.23** gets no answer at all (later versions send 404). A page request that times out next to an empty but successful list of checks counts as "not found", so that the card does not blame the network.
- **Look:** the design language of the LibreHardwareMonitor, RSS and Calendar cards, not that of Uptime Kuma. The strip of checks follows the thread strip of the CPU card and shows the response times. The accent can be any colour, also red while the colour cycle runs, so problems have fixed colours, a full cell and a text.
- **Shared code:** the colour part of the forms was nearly the same in three sources and moved to `sourcekit/options/cardColors.ts` instead of being copied a fourth time.
- **D25:** own server that answers from a cache, so nothing is remembered over `stop()`/`start()`.
- **Not built:** several status pages, incidents, maintenance notes, the expiry of certificates, self-signed certificates (like Unraid, D21).
- **Limits:** the answer of about 500 monitors with 100 checks each fits into the size limit. A new monitor with an interval of more than a few minutes is unknown until its second check.

## D107. A PIN for the page of the Docker variant, set up with a code on the display (2026-12-25)

- **Replaces E2** ("the page has no login") and what later entries say about a page that everybody in the network can use. The planned source for any JSON or XML address would have let everybody who reaches the page read any address of the LAN through the server.
- **Mandatory, without a switch.** With an optional PIN every existing installation would stay open until somebody thinks of it. The price: with a proxy that has its own login, one signs in twice.
- **Set up on the page, not in a variable.** A variable is readable with `docker inspect`, cannot be changed on the page and protects only those who set it.
- **The code on the display** closes the gap of a first setup in the browser, where whoever comes first would choose the PIN: only someone who sees the display can read the code. It is shown only once somebody opens the page, so an update does not disturb the display, and lies over the content as an overlay of the engine. It is in the log as well, for a display that stays dark because of a wrong device path; otherwise the page that says why could not be opened.
- **Digits only, 4 to 8, 6 preselected.** The window shows exactly as many fields as the PIN has digits, so the length is no secret.
- **Stored** as a salted scrypt hash (N = 2^15), encrypted with the file encryption of the other secrets. A file that cannot be read means a new setup with a code, never an open page. Deleting the file resets the PIN and nothing else.
- **One wait for everybody** after five wrong entries, 30 s to 15 min. Behind Docker's port mapping all visitors often have the same address, so a wait per address would protect no one or be easy to get around. Someone in the network can therefore keep the others from signing in; sessions that exist go on.
- **Sessions in memory,** 12 hours after the last page load or change. Reads do not count: an open tab reads all the time and would never be signed out. A restart ends them, which needs no file with sessions.
- **The cookie** is `HttpOnly` and `SameSite=Lax` (with `Strict`, a link from a dashboard would ask for the PIN every time). `Secure` follows the origin of the login request, because the same container can be open over HTTPS at a proxy and over HTTP at its address, and both names differ, as a browser does not let a plain page replace a `Secure` cookie. The name contains an id of the PIN, so two containers on one host do not sign each other out.
- **The gate is before the body:** a request without a session is refused before anything of it is read, only the login takes a small one. `/healthz` says no more than that the server runs.
- **A session that ends while the page is open** covers the page instead of loading it anew: half-filled forms stay, and nothing can be read behind the window.
- **Only in the Docker variant** (exception to D99 with a technical reason): the Windows app has no page in the network.
- **Limits:** plain `http` is not encrypted, cookies do not tell ports apart, and a copy of the whole volume with its key allows trying out a short PIN ([docker.md](docker.md#security)).

## D108. Custom API: one address, picked values, one editor for both variants (2026-12-25)

- **Goal:** show values of any API that has no source of its own, in both variants (D99). A first version that is useful on its own; what is missed is added later.
- **One address, `GET`, JSON and XML.** Several addresses would need a list with a login each before anything can be shown. `POST` and GraphQL could change something, which does not fit a source that only reads and a page that others may open.
- **Pick from a sample instead of typing paths.** The editor loads the answer and lists it; a click makes a field with a name, a type and a look. Typed paths and expressions were left out: they need documentation, and a typing error shows nothing.
- **The type is fixed when the value is picked.** A guess with every answer would let a card jump between a graph and a text. A value that does not fit is "—", never something else. XML has no types, so numbers and yes/no are recognized from the text; `007` stays a text.
- **Entries of a list by a name.** `sensors[3]` shows another sensor as soon as the order changes. Where a well-known name (`name`, `id`, …) tells the entries apart, the path holds its value; other names and the position can be chosen.
- **Address and login are one secret.** An address often holds a key, and a login must never go to another address (D78). One encrypted record solves both without a binding to an origin; the price is that a new login needs the address again.
- **A refused login ends the polling** and is remembered over a change of the source, because some servers block an address after a few attempts (like D104). Without a login nothing can be locked out, so the polling goes on.
- **The graph survives the switcher (D25):** the points stay in memory for the same address, login and interval, with a gap for the time in between. Without that it would nearly always be empty.
- **The editor is a dialog in `editor/`** and the same code in the app and on the server page. The form column is too narrow for the tree, the cards and the picture of the display. What differs (how a sample is loaded and the setup saved) comes in as an object.
- **The picture is the real display,** not a rebuilt preview that would differ from it some day. Whether everything fits is calculated with the same plan as on the card page. The rotation and the Media Player priority wait meanwhile; the server page says every 20 s that its editor is open, so a closed browser ends the wait by itself.
- **Unsaved changes** are asked about, also with Esc, and survive a dialog that is closed in another way.
- **What the server allows:** loopback and link-local addresses are refused, in the app only link-local ones. Everyone who can use the page can read every value of an address the container reaches. Shortening the sample or hiding fields named `token` would only look like protection, because every value can be put on a card; the risk is documented instead ([docker.md](docker.md#security)).
- **After the review (2026-12-25):** what is removed in the editor can be undone; a number that cannot be used keeps its card open instead of being dropped; a mode picked in the tray menu closes the editor and keeps its changes. Samples are asked one after the other, so two open pages do not end each other's request.
- **No cache and no cookies in the app:** `net.fetch` answered from Chromium's cache (also without a cache header, by the age of the file) and kept cookies, so an old answer looked live and a wrong login could seem right. All sources now ask with `no-store` and without cookies, as Node's `fetch` does on the server.
- **DOM helpers twice, on purpose:** `editor/dom.ts` resembles `server/web/ui/dom.ts`. `src/` must not import from `server/`; the helpers move to a shared place when a second source gets an editor.
- **Not built:** several addresses, `POST`, GraphQL, OAuth, self-signed certificates (like Unraid, D21), typed paths, formulas.
- **Limits:** a DNS name that resolves to a refused address is not caught. A list row or a field that does not fit is left out and counted, not made smaller.
- **After the second review (2026-12-26):** an answer with none of the picked values (an error body sent with 200) is a failure, not "Live"; after three of them the card says so instead of keeping stale values. An API that answers is asked no more often than the interval, and `Retry-After` is kept; an unreachable one is still looked for sooner. A redirect has a kind and a text of its own, but is still not followed and its target is not shown. In XML an empty element, or one with attributes only, is an empty list where a path goes on by an element name, a path goes into the first of repeated elements, and an object row offers the list button. A typed end of a graph axis is exactly its end. Whole numbers beyond the safe integers keep their digits as text. The logic of the editor dialog moved into `editor/dialogLogic.ts`, which is tested; the dialog is split into a few DOM files.
- **After the review of the editor (2026-12-26):** a number that cannot be used stays marked through every redraw, and its options cannot be closed. A typed `1.000` is read as 1 with a hint instead of being refused, because it is a valid factor or limit. Saving does not wait for a sample; one of another address that arrives later is dropped (`EditorSession.ask`/`arrived`). A host says whether the setup is saved apart from whether the card started. The hint about a login over `http://` leaves out the own machine.
- **Kilobytes and megabytes (2026-12-26):** the limits of an amount of data are stored in the unit the user picked, so 500 MB is typed as 500 and an empty "Full at" means 100 MB. Durations keep their limits in seconds, because saved cards have them so. Bytes saved without a unit are bytes. The shortest interval is 2 s; a pause of up to 25 s is no gap in a graph, because a slow answer or a retry takes longer than 2.5 short intervals.
- **Lists** became normal fields with conditions, attributes and calculations: [D109](#d109-custom-api-lists-are-fields-with-options-that-come-only-from-the-answer-2026-12-26).

## D109. Custom API: lists are fields, with options that come only from the answer (2026-12-26)

- **Replaces the list card of D108,** which had one name and one value per row and took a whole card. A list is now a field like any other and shares its card with single values and other lists.
- **The editor knows no API.** Every attribute, comparison and suggestion comes from the entries of the sample and their types; nothing is proposed as good or bad (a yes starts as a neutral dot). Names help only with the start, as they do for single values: of several texts that tell the entries apart, a usual name such as `name` or `title` is taken first, and a plain number counts as a time when it is called like one (`updated`). All of it can be changed, and no option depends on a name. An example API may show whether something is possible, never what the options are.
- **Three questions for every list:** how is it shown (table, boxes, one number), which entries (conditions and order), what per entry (or which number). Data and look are apart, so changing the look keeps the conditions and the attributes.
- **Three forms of entries:** a list, an object with objects built alike, and lists of the same length side by side. Many APIs give no real list. The form is stored with the field, so an answer with only one entry later is still read the same way. In XML a single element can be an entry or hold the entries; the editor then offers both.
- **Conditions are all combined with "and",** without groups or "or": this is enough to pick entries, and a dropdown stays a dropdown. A condition that is not complete lets every entry through, so the card does not go empty while one is typed. A card with a condition that goes by the time is built again every 30 s from the last answer, without a request.
- **"Unknown when"** belongs to the number and not to a condition, because the same stand-in (0, -1) would spoil limits, order and averages as well.
- **What does not fit:** the last attributes go first, then the last entries; both are counted on the card, and the attributes are named in the editor. Rows line up in columns over the whole table.
- **After a review with sixteen invented APIs on four display sizes (2026-12-26):** a missing attribute is told in the line of the names, because a list that silently lacks "Cancelled" is wrong, not only short. A division is chosen by what it leaves out (a value counts most, then an attribute as three entries, then the entries); low graphs count as one entry, a small first value with even lower graphs as four. When cards compete for height, each further entry is worth less than the one before, so a long list does not push a short one out. Height that is left goes to the first value (at most 44 px), the rows and the tiles, never to a "—". Percentages in lists end at 100, by the unit "%" the user typed, not by the name of an attribute.
- **Width of a table (2026-12-26):** each table is only as wide as its own names and attributes need, so a single short value stands near its name and not at the far edge of the card. A table with a bar keeps the full width, because the bar needs it and leads the eye along the row.
- **Setups of 0.19.0 are converted when they are read:** a list card becomes a card with one list, a count becomes a list shown as one number. Going back is not supported: 0.19.0 drops a setup with lists or an interval below 10 s, and reads limits typed in KB, MB or GB as bytes.
- **After the review (2026-12-26):** lists side by side are limited to 500,000 values, counted with the gaps of the shorter ones: a small answer with one long list beside many empty ones used up all memory. An empty list where an object is expected, and empty lists beside other values, are "No entries" and not "Values not found". The condition that goes by the time is checked during a long wait after a failure too. On the server page the address is saved before the cards, as in the app. Units in texts are not converted when sorting, because the editor knows no units.
- **After the check of the editor (2026-12-26):** a condition without a value still lets every entry through, but the row says so. What cannot work is refused where it is typed (hours of 0 or less, half an IP address, which the URL parser fills up to another device); what is only unlikely, such as an end that all values are beyond, gets a hint and can be saved, because the sample is one moment. Limits keep their numbers when the format is changed, with a hint until one is typed or the setup is saved: emptying them would lose input, and converting them would guess what was meant.
- **Regular expressions for texts (2026-12-27):** an optional expression belongs to the look of a text, so it works for single values, attributes and the names of entries. Conditions and the order keep the value of the answer. The text comes from the API and some expressions take practically forever on certain texts, so the host runs them in `node:vm` with a limit of 100 ms (`host/limitedMatch.ts`); the script is fixed, the expression is only its data. An expression that was too slow is skipped for the rest of the card. The editor runs in a browser, where no such limit exists: an extreme expression can freeze its window, but not the server.
- **Not built:** formulas, joining two lists, graphs per entry, lists inside entries, templates of one's own.

## D110. Custom API: every card is a content source of its own (2026-12-27)

- **Goal:** a card that is set up behaves like the built-in ones: it has its name in the dropdown, the switcher and the tray menu, and can be edited or deleted. "Set up your own content source" is an action above the dropdown, not a source that shows nothing yet.
- **A content mode per card,** `customapi:<id>`. The id is random and stays when the name changes, so the selection and the rotation keep the card. `BuiltInModeSchema` holds the modes that are always there, `ScreenModeSchema` takes the own ones too, and `cardSource` leads all of them to the one source `customapi` with its page, service and channels. A source per card would have meant pages and channels that come and go.
- **One name.** The title of the setup is the entry in the menus and the heading on the display. It is required and unique, without regard to case. The up to four parts of a card are called sections, so that "card" always means the whole.
- **An address and a login per card,** each in a file of its own. Cards do not share an address: a shared one would need a place of its own to manage, and deleting it would break several cards. The last answer, the graphs and a refused login are kept per card, so two cards never mix them up. Only the card on the display asks its API.
- **At most 8 cards.** The settings of the server are sent as a whole and the menus have to stay readable.
- **The server page changes one card at a time** (`POST /api/own-card`, one after the other), and `/api/settings` refuses the list: two open pages would overwrite each other's cards. A card that was deleted in another window does not come back when it is saved. The address is saved before the card, and deleted again when a new card could not be saved.
- **Deleting** removes the address and the login first; if that fails, the card stays and it can be tried again. The card leaves the selection and the rotation, and the clock is shown when it was the selected one.
- **The card of 0.19.0** becomes the first own card with the id `main`. It keeps its file, `CUSTOMAPI_CONNECTION`, its colours and its place in the rotation. Without a heading it is called "Custom API". Going back to 0.19.0 loses the cards.
- **Privacy:** the log and the problem report never name a card; a mode is written with its id.
- **Not built:** duplicating and exporting cards, an address for several cards.

## D111. The website: one page on GitHub Pages that runs the real cards (2026-12-27)

- **Hosting:** GitHub Pages is free for a public repository and needs no server. A workflow builds the page and publishes the result (`pages.yml`), instead of a `gh-pages` branch or `/docs`: no built files in the history, and `docs/` stays documentation.
- **Real cards instead of pictures:** the card pages need only `window.templateBridge`, so the build copies them as they are and adds a small bridge (`site/src/bridge.ts`). What the website shows is what the display shows, and it cannot grow old: the invented cards are typed by the app, and a new card source without one does not compile. The comparison of the transfers uses `PixelDiff` and the measured 160 KB/s (D87), the editable example the code of the Custom API.
- **Honest claims only:** the 3.5" Rev. A is named as the one tested display, everything else as experimental, and the page says that the data is invented, the files are unsigned and that the update check exists.
- **Nothing from third parties:** the fonts lie in the repository (all OFL; the subset of Selawik has another name because its name is reserved), there is no analytics and no cookie, and the content security policy allows only the page's own files. The page keeps the privacy promise it makes.
- **No framework and no new dependency:** esbuild is already there. Tailwind from a CDN, as in the first sketch, would load code from a third party with every visit.
- **Motion:** one button stops all of it, and with "reduce motion" the page stands still from the start.
- **English only,** like the documentation.
- **Readable without the script:** the build writes the texts of all sources into the HTML, because many crawlers of AI services run no script. No `softwareVersion` in the structured data: the page is published with the version bump, before the release is.
- **No Zod in the page:** the page takes the code of the Custom API, but never checks a card. The constants that code needs are in `customapi/constants.ts`, apart from the schemas; importing a value from `model.ts` would bring back 100 KB, two thirds of the script.
- **Not covered by the unit tests:** `site/` is type-checked, linted and formatted with the app, and looked at in a browser.

## D112. One form for both variants (2026-12-27)

- **Why:** every source had two forms, and they drifted apart: the password of Pi-hole could have 256 characters in the app and 4,096 on the server page, and only the app warned about a password sent over plain HTTP.
- **Decision:** a form can live in `src/sources/<name>/form/` (`check.ts` and `form.ts`), written by hand from the parts in `src/sourcekit/form/`. Pi-hole was the trial; Steam, OpenRouter, Unraid, AdGuard Home, Clock, Uptime Kuma, LibreHardwareMonitor, RSS, Calendar, Weather and Discord followed. Custom API shares its editor already (D108), and Media Player exists only in the app.
- **Still not declarative** (D90): a form is code that calls parts and may add what only it needs. A part comes into the kit only when at least two sources need it, and gets no option for a single one.
- **The variants differ in one place each:** `FormHost` says whether a secret is stored, how it is removed, whether everything stays on this PC, which colours the app has, how a field asks the source something (is this a feed?) and what happens when a control changes a setting: the app window recolours the card and saves at once, the page of the server saves when the form is loaded, as before. A card whose content is picked in the form (feeds, calendars, a Discord server) starts again in the app when that changes. The app saves over IPC (`sourcekit/options/cardForm.ts`, `cardFormActions.ts`), the page over HTTP (`server/web/ui/sourceForm.ts`). A form never asks where it runs.
- **Changed in the app:** typed text is saved when the form is loaded, not while something else is saved, and errors are lines below the fields instead of the bubbles of the browser.
- **Changed on the server page:** it warns about plain HTTP for Unraid, AdGuard Home and LibreHardwareMonitor too, and ignores spaces around a pasted key, as the app did.
- **Only on the server page:** what "localhost" means there is a note that `server/web/sources/lhm/form.ts` puts into the shared form. A text of one variant is no reason for a part of the kit.
- **The list of calendars** is saved whenever it changes, and that differs: the app writes its settings, the server has a list that other browsers change too. The form gets it as a `CalendarStore` (`calendar/form/calendarStore.ts`), from `calendar/options/ownCalendars.ts` or `server/web/sources/calendar/form.ts`.
- **Discord** reads its servers when the form is on the screen: the app builds all forms when it starts, and nothing may be asked then. A saved server or channel that is not in the list stays as "Saved server", because a list can also be incomplete for a while.
- **Not shared:** the login with the PIN. It protects a page that everybody in the network can open; the window of the app has no such page.

## D113. The connection and the state of the window in parts (2026-12-27)

- **Why:** `connection.ts` did everything around the connection, from the port dropdown to the start of the content, and its test had 2,000 lines and mocked nine modules. `state.ts` held 56 fields; nothing said which module a field belonged to, and some names were wrong (`websiteFrameDirty` was also set for cards and the gallery).
- **Decision:** `connection.ts` keeps only the lifecycle. `portList.ts`, `reconnectTimer.ts`, `connectionPanel.ts`, `applyOrientation.ts` and `savedContent.ts` have the rest. `PortList` gets the connect function from outside, so the two do not import each other.
- **State next to its part:** gallery, website, switcher and scene have an object of their own (`galleryState.ts`, ...), like the sources in their `options/state.ts`. `state.ts` keeps what many modules need. What only one module needs is private there (the port list, the timer) or exported by it (`sessionStreams` of `serialSession.ts`).
- **Not done:** one connection class for app and server. They share the rules that matter (init, reset, backoff), and the server has no port dropdown and no standby.
- **No change in behaviour.** Older entries of this file name fields where they were at the time.

## D114. Saved settings go to the disk at once (2026-12-28)

> Replaced by D118: the settings are no longer in `localStorage`.

- **Why:** Chromium writes `localStorage` late: 5 s after a change, and after 80 quick saves (a dragged slider) not within 25 s. Whoever ended the app hard meanwhile (Ctrl+C in the terminal, a crash) found the old settings at the next start, for example without the calendar just added.
- **Decision:** the renderer tells the main process after every save (`app:settingsSaved`), which calls `flushStorageData()` a second later, once for all saves of that second (`main/settingsFlush.ts`).
- **Along with it:** a card whose content is picked in the form says what is missing also when it starts by itself (source chosen, display connected), and starts with the first pick. Before, the display stayed black without a word.

## D115. The pages come from glimmer:// instead of file:// (2026-12-28)

- **Why:** Electron advises against `file://` for local pages: they get more privileges than a website, and all files share one origin. The fuse that takes these privileges away could not be set as long as the app used it.
- **Decision:** `glimmer://app/<folder>/<file>` (`main/appProtocol.ts`), registered as `standard` and `secure` and nothing else (no fetch, no CORS, no CSP bypass). An address must match one pattern (letters, one or two folders, known file types), so no path can lead out of the bundle folder. Each session gets only its own folders; the website partition gets no handler. The sender check of the IPC compares the address of the page instead of a file path. The fuse `grantFileProtocolExtraPrivileges` is off.
- **The settings move once** (`main/settingsMove.ts`): localStorage belongs to the origin. Before the window opens, a hidden one reads the old settings at `file://`, writes them at the new address, and `startup.json` remembers it (`settingsMoved`). A mark next to the new settings says that they were copied: after a failed try the app has saved its defaults there, and the next try replaces them. The old ones stay for a return to an older version. After 5 s, or with an error, the app starts without them and logs it. The move can be removed once nobody updates from 0.20.0 or older any more. Since D118 it writes `settings.json` instead.
- **`webSecurity: false` in that hidden window only:** with the fuse off, Chromium refuses `file://` pages their localStorage; found in a packaged build, a development build does not show it. The window opens two pages of the app without a script and is destroyed at once.
- **The Docker variant** has no window of Electron: its page comes over HTTP, and its cards are opened by its own Chromium from the image. Nothing changes there.
- **Checked:** settings written by the previous version, then a packaged build (`--win dir`) on the same data folder: all settings there, serial ports listed, cards, setup window and a second start fine.

## D116. What a card starts with is worked out once (2026-12-28)

- **Why:** D79 left the arguments of a start out of the source table, because the colours of the app may not be saved. The app and the server each turned the settings into the arguments of `<name>:start` and `<name>:setStyle`. Two hues in the wrong order have the same type, so the compiler finds no difference between the copies.
- **Decision:** `src/sources/<name>/start.ts` has pure functions that take the saved settings and the colours the card shows, and return the arguments. Which colours these are is still decided by each variant, with the same rule (`cardColors`). Clock, OpenRouter, Weather, LibreHardwareMonitor, RSS, Calendar and Uptime Kuma have one.
- **Without one on purpose:** Steam, Unraid, Pi-hole, AdGuard Home and Discord hand over one or two settings as they are, and the Custom API takes its look from the open form in the app. Media Player exists only in the app.
- **Not shared:** when a start is refused. The app says so in the form before it asks the main process; the server leaves it to the module, whose message says what is wrong (only a missing place of the Weather it has to notice itself). LibreHardwareMonitor must have been loaded once in the app only (D79).

## D117. One rotation and one webpage retry; one owner of the content mode in the app (2026-12-28)

- **Why:** the app and the server had their own timer for the Content Source Switcher and their own retry of a webpage, and each was better in another place. The app stopped at a source that could not be started, with the old picture frozen on the display. The server counted the interval from the start of a source and not from its picture. In the app, five modules wrote the content mode.
- **Rotation:** `shared/content/rotation.ts` runs in both. A source that cannot be started is skipped, the one before stays, and the rotation says so once in the log (in the app the card or the webpage logs its cause itself). The interval counts from the moment the picture is transferred. What differs is handed in as conditions: the Media Player priority, open dialogs and the editor in the app, the holders of the configuration page on the server.
- **Webpage retry:** `WebsiteRetry` in `shared/content/websiteRetry.ts`. The app keeps the failures of an address over a switch (`cancel`), so that a rotation does not log an unreachable page every round; the server starts from the beginning (`forget`), as before.
- **Content mode in the app:** `renderer/contentSwitch.ts` is the only place that switches. `state.screenMode` is written in one function (`applyScreenModeUi`), from the dropdown. The start of a card or a webpage no longer selects its mode; when another one was selected meanwhile, it does nothing.
- **`SourceManager` stays on the server:** it runs one change after the other. In the app a click must win at once over a webpage that is still loading, so a newer switch replaces an older one instead of waiting for it. Only the rotation brings the source before back: who picks a source by hand sees in its form why it does not start and can correct it there.

## D118. One settings storage for both variants (2026-12-28)

- **Why:** the app kept its settings in the `localStorage` of its window, the server in `settings.json`. The app had no backup, wrote all settings with every change, and what was saved belonged to the window: nothing else in the app could read or change it. Everything that protects saved data had to be built twice.
- **Decision:** `src/core/settingsFile.ts` and `settingsStore.ts` (they come from the server) are used by both: `settings.json` in the data folder, checked field by field, written to a second file first and then renamed, the version before in `settings.json.bak`. The main process owns the settings of the app as the server owns its own. The limits of the server (smaller requests, no Media Player) stay in `server/src/store/settingsLimits.ts`.
- **The window** gets the settings once (`settings:load`) and sends only what is different (`settings:save`, `renderer/settingsSaver.ts`), one call after the other. A setting that the main process changed meanwhile is not overwritten. What could not be saved goes along with the next change, and the settings dialog says so.
- **Own cards** are saved, recoloured and deleted one at a time and together with their address, in both variants with the same code (`customapi:change`, `src/sources/customapi/host/cardChanges.ts`). Before, the app saved the address and the list in two steps from the window. The server only decides what belongs on the display afterwards.
- **The move** (`main/settingsMove.ts`) runs once per data folder, before the window opens. It takes the settings of 0.21.0 from `glimmer://`, or those of 0.20.0 and older from `file://`. The old ones stay where they are: an older version that is started again shows the settings of the day of the move. Marks in `startup.json` (`settingsInFile`) and next to the old settings say that it is done; one of them is enough.
- **Errors found on the way, corrected for both:** the backup was overwritten with a damaged `settings.json` before the new one was written, so a write that then failed lost all settings. A file that another program holds for a moment (a virus scanner) counted as damaged; now it is tried again for about 0.8 s, and nothing is written over a file that still cannot be read.
- **No settings are thrown away unread:** a file that was locked at the start is read again before the first change, which is then made to its settings; what runs already follows after a restart. The backup also counts when `settings.json` is missing, so starting anew means deleting both files. A damaged file is kept as `settings.json.broken` before it is replaced, and what a second try of the move replaces as `settings.json.replaced`.
- **Not done:** settings are not carried from one variant to the other. Secrets are encrypted for the computer they are on, and folders and addresses differ.

## D119. Own content sources of a newer version are kept (2026-12-28)

- **Why:** an own card with a detail that a version does not know, a new kind of display for example, was dropped when the settings were read, and the next save removed it from the file. Going back one version cost the card for good.
- **Decision:** `takeOutKeptCards` (`src/sources/customapi/keptCards.ts`) takes such a card out before the settings are checked, and `withKeptCards` puts it back with every save: unchanged, at its place in the list and in the rotation. The settings store of both variants does this (D118), so nothing else can lose one.
- **Always the whole card.** Showing what can be read of it was rejected: the next change would save the card without the rest.
- **What counts:** a card with a valid id of its own, and a readable one beyond the limit of 8. A kept card counts towards that limit, and its id is taken: it can neither be overwritten nor recoloured. Something without a valid id cannot be found again and is dropped, as before.
- **On both pages** a line below the button for a new content source names the card and says that it needs a newer version; it can only be deleted there, with its address and login. The dropdown, the rotation and the tray menu do not offer it. The log has the number, never the name.
- **Consequence:** this only helps when the version that is gone back to has it. It is released before the setup of a card gets anything new.
- **Only own cards are kept.** Another setting of a newer version is ignored and dropped with the next save, as before: it has a default, and nothing the user built is lost with it.

## D120. Custom API: the history in cells (2026-12-28)

- **Decision:** a number can be shown as bars over time (`show: "history"`), a yes or no and a text with a dot can have a strip with their states (`history: true`). Both cover the 120 requests of a graph, in at most 50 cells (`cells.ts`, `sourcekit/strip.ts`, which the Uptime Kuma card uses as well).
- **A cell sums up several requests:** the average of the numbers and the worst mark. Showing only the last 50 requests was rejected: the time beside the name would be another one than that of a graph, and an outage would be gone sooner.
- **Fixed borders:** the cells begin at fixed points in time and not at "now". Otherwise every request would divide the values anew and all bars would change a little each time.
- **No false gaps:** with a short interval, an answer can take longer than the time of a cell. A cell without a request keeps the value before as long as a graph would draw its line on.
- **Bars start at 0** unless an end is typed or a value is negative; a line may start higher.
- **States are stored as they were understood** (good, bad, on, off, unknown), never as the text of the API. When the meaning, the good text or the expression changes, the strip starts anew.
- **Not done:** a history for each entry of a list, and one the API sends itself.
- **Consequence:** a version before this one cannot read a card with `show: "history"`; from D119 on it keeps it. The strip of a state is only an addition: an older version drops it with its next save and shows the dot.

## D121. Custom API: area, blocks, rings and columns (2026-12-28)

- **Decision:** four more looks: `area` (a graph with its area filled), `segments` (a bar of blocks) and `ring` for a number, `chart` (columns side by side) for a list. They are variants of what is there: an area is a graph, blocks and rings are bars with another drawing, so ends, limits, colours and hints are the same.
- **An area starts at 0**, as the bars of a history do (D120): a filled area says how much there is, and from anywhere else small differences would look large. A line may start higher.
- **Blocks are 20, 10 or 5**, so that each is a round share. Only an empty bar has none lit, and only a full one has all of them.
- **Rings hold their number** and stand side by side where the first one is, whatever the order of the values. A ring for each value on its own line would leave most of the width empty. The text is drawn in the SVG, so its size follows the ring without measuring.
- **Columns show one attribute**, the first that is a number, and an axis or the numbers themselves, never both. Several attributes per entry would be too narrow at 320 pixels. Their axis follows the entries that have room on the display (`chartScale`), so one that cannot be seen does not press the others flat, unlike the bars of a table, because its labels tell what it goes by.
- **The words of the ends** ("Empty at", "Full at") no longer name the bar, because a ring has them too.
- **Not done:** a half circle, which needs as much width for less, and rings in lists.
- **Consequence:** as in D120, a version before this one keeps such a card but cannot show it.

## D122. Custom API: wishes for the layout (2026-12-28)

- **Decision:** a value can be asked to be large or small (`size`), a section to go over the whole width (`wide`), and all sections to stand in one or two columns (`columns`). Without any of them the layout is exactly the one from before.
- **They are wishes, not positions.** One setup is shown on displays from 320 x 480 to 1920 x 480, and the length of its values changes with every answer. Coordinates, sizes in pixels or own CSS would only fit the display they were made on.
- **When a wish counts** (`planBoard`): the page is planned without and with the wishes. They count when no value and no attribute gets lost by them and each list keeps at least half of the entries it would show. Entries may give way, because a long list never has room for all of them, and next to one no wish would ever count otherwise. When they do not all go together, they are added one after another: the whole width first, then the columns, then the sizes in their order.
- **The text may get smaller** by a wish: that costs nothing but size, and the user asked for it.
- **Small can be withdrawn as well:** a small first value moves behind the bars and the graphs, where the room ends, so it could be the very value that is lost. The first value says the most and stays.
- **The editor says which wish was withdrawn**, right at the choice, and goes by the same plan as the display. Otherwise it would look like an error.
- **A single section between two wide ones** gets the whole width as well, instead of leaving a hole beside it. The order of the sections stays.
- **Not for** lists, rings (they share a row and grow with it) and dots without a text.
- **No option to hide a name:** an empty name is not shown, and the field says so.
- **Consequence:** the wishes are additions. An older version ignores them, shows the automatic layout and drops them with its next save.

## D123. Custom API: a token in the address (2026-12-28)

- **Why:** many APIs want their key in the address (`?key=...`, `/bot.../`). It worked before, but the key was readable while typing, and the address could not be shown or passed on without it.
- **Decision:** a fourth kind of login, `{"type":"address","value":"..."}`. The address has `{token}` where the token belongs, and `requestAddress` (`connection.ts`) puts it in only for the request.
- **`{token}` counts in the path and the query only.** In the name of the host the token would decide who is asked. Checking an address encodes braces in a path (`%7Btoken%7D`) but not in a query, so both spellings are understood. With another login braces mean nothing, so saved addresses stay as they are.
- **The token is URL-encoded**, so it cannot add a parameter or another path. Only a colon stays, because some services document it that way in a path. A token copied from an address, where it is encoded already, is decoded when it is entered; in `CUSTOMAPI_CONNECTION` it is given as it is.
- **The editor offers to move a key** out of a typed address (`addressToken.ts`): a parameter with a usual name, or a long mixed part of the path. It is an offer, because a long part can also be an ordinary id. An address with a key in it can still be saved.
- **One login per source:** a token in the address and one in a header at the same time are not possible.
- **Consequence:** an older version reports such a stored connection as damaged and asks for the address and the login again.

## D124. Custom API: a source as a file (2026-12-28)

- **Why:** a content source that somebody has set up should be easy to pass on, and an AI should be able to write one, without a server and without an account.
- **Decision:** the editor saves a source as a JSON file and loads one, the same in both variants. The format is described in [source-format.md](source-format.md). `setup` has the form it has in the settings, so there is one definition and one set of conversions. `sourceFile.ts` writes and reads the file.
- **Never in a file:** user name, password, header value, token, values of the API, the internal id and the colours. The kind of the login and the name of its header are in it, because without them the other person would only see an error 401. For a stored connection the host tells the editor just these two (`loginKind`).
- **The address is optional and typed again.** The stored one is still never given out. A key in an address cannot be recognized for sure, so all values of the query, parts of the path that may be a key and hosts in a home network become placeholders until the user shows them one by one (`fileAddress.ts`), and the editor shows the exact text that goes into the file.
- **`placeholders` lists what has to be filled in.** Only these names stop a request: braces can also belong to an address, as in GraphQL.
- **What a version does not know is left out in the smallest piece that is still right without it, and is always reported.** An unknown condition takes the whole list with it, because the list would show entries that should not be there. For that a strict variant is derived from the same Zod definition (`strictSchema.ts`), only for files: the settings stay lenient.
- **`formatVersion` only rises when something that exists gets another meaning.** A higher one is refused. `savedWith` decides nothing.
- **Loading asks for nothing and saves nothing.** A sample that was there is dropped, an address with its login stays, and it can be undone. As long as the address of a file has not answered, the editor names the host the login goes to, because a foreign file could point to a foreign server.
- **Regular expressions of others:** the editor has no time limit of its own. So the host tries every expression of the source on the whole shortened sample (100 ms each, 500 ms together) and names the slow ones. The editor runs an expression that was not typed in it only after that check, and the functions that need a runner have no default for it.
- **For an AI** there is only a text to copy, with the format, the size of the display with what about fits on it, and a short sample in which likely keys, everything below a name such as `credentials`, addresses of a home network or with a login, mail and device addresses are hidden, also in the names of an object. It can be read and changed before it is copied. Nothing is sent by Glimmer.
- **Consequence:** a new option of a source needs a line in the guide (a test compares its words with the schema), and each format version keeps an example file as a test.

## D125. Custom API: a text as a coloured dot (2026-12-28)

- **Why:** a text with a dot only knows green for one text and red for all others. Levels such as low, high and critical need more colours, and in a table a dot takes much less room than the word.
- **Decision:** a look of its own, `{"kind":"colors"}`, with up to 12 texts and their colours, and one colour for all other texts. The dot stands alone or beside its text.
- **The whole text is compared**, without regard to case, after the regular expression. Looking for a part would find "high" in "highway"; for a part there is the expression.
- **Seven named colours** instead of a free choice: each has a shade for the dark and one for the light theme, and they can be told apart as small dots on the display.
- **The editor knows no words.** It fills in the texts of the sample with colours in a fixed order, as a start. What they mean is for the user to say.
- **A text without a match** of the expression is not known and gets the empty ring, not the colour of the other texts.
- **In a history** the most alarming colour of a cell wins, in the order of `RANKING` in `cells.ts`.
- **The name of an entry** always keeps its text, because the dot alone would not tell the entries apart.
- **Consequence:** a version before this one keeps such a source but cannot show it (D119).

## D126. The page of the sensor cards is shared (2026-12-28)

- **Why:** Beszel shows the same kind of cards as LibreHardwareMonitor (CPU, RAM, drives, ...) and is meant to look the same. A source must not import from another one (D88), and a copy of the page, its style sheet and its layout rules would drift apart.
- **Decision:** the view types and texts (`meterView.ts`), the layout rules (`meterPlan.ts`), the page script, the style sheet and the panels (`card/meter*`) are in `src/sourcekit/`. A source brings its values, its header and the cards only it has.
- **Markup and styles are put in by the builds.** A card page has no network and no imports in HTML or CSS, so `cardMarkup` and `cardStyles` in `scripts/source-pages.mjs` replace `<!-- include: name -->` and `/* include: name */` with the shared file. The app, the server and the website use the same two functions.
- **Consequence:** a change to these files changes the cards of both sources; the reference pictures of both show it.

## D127. Beszel: the login of a user, renewed by the app (2026-12-28)

- **Why:** a Beszel hub knows the load of all servers of a home network. It is built on PocketBase and has no API keys; a login gives a token that ends after some days. A display has to run for months without anybody renewing something.
- **Decision:** the user enters the email and the password of a user of the hub once. They are stored encrypted and bound to the address, and the client gets itself a new token whenever the old one is over. A pasted token would be simpler to build and would stop working after some days. A readonly user is recommended.
- **The token is kept over a stop** (D25), in memory only: a hub allows ten logins a minute, and the rotation can come back to the card often.
- **A new login stops the card that runs**, like the token of Discord: it could still show the old hub, and the new login must not go there. In the Docker variant the list of the servers is only read from the saved address.
- **An empty list is checked.** An older hub does not refuse a token that is over, it answers as if the user could see nothing. So the first empty list of a kept token is followed by `auth-refresh`, which does refuse it.
- **Only a refusal by the hub stops the polling**, because more attempts with the same password are pointless. Everything else is tried again without an end: a hub that restarts, a proxy in trouble, a limit of the logins.
- **Values of every minute.** The page of Beszel shows a server live over a realtime channel that is not documented and makes the hub ask the agent every second. The records are the documented way; the card asks for the small list of the servers every 20 seconds and for the rest only when it says that there is something new.
- **One server, and a card with all of them.** The cards are made for the values of one machine; **Systems** gives the overview.
- **The look and the layout rules are those of LibreHardwareMonitor** (D126), with containers and systems as cards of its own.
- **Lenient answers:** the fields have short names that a new version may change. Every value may be missing, and a part an older hub does not have (404) is empty.
- **Left out:** Proxmox, systemd services, network monitors, hubs under a path, and logins with a second factor or only through OAuth. For the last ones API keys of Beszel would be the way, once it has them.

## D128. Sensor cards on the 3.5": a list gets the room the others do not need (2026-12-29)

- **Why:** three cards on top of each other had a third of the display each. The network card needs much less, and the list next to it (containers, drives) was cut after two rows.
- **Decision:** when one of three cards in portrait is a list, the others take the height of what they show and the list gets the rest. It is a rule in `meterCard.css`, so it counts for LibreHardwareMonitor and Beszel.
- **Only there:** four cards are as low as they can be already, two have a graph that fills the room, cards side by side keep the same height (D102), and larger displays have their own plan (`meterPlan.ts`).
- **Not done:** a calculation of the best height for every card. It would be much code for little more.
- **Consequence:** without a list the room stays free, because no other card could use it.

## D129. Beszel: a container that is no longer reported does not run (2026-12-29)

- **Why:** the agents up to 0.21.2 ask Docker only for the containers that run. The hub keeps the last report of one that crashed and stayed down, and once an hour deletes those older than ten minutes. The card showed it as running for that time, and the website showed an "Exited" container, which no released Beszel sends.
- **Decision:** every record says when it was last written (`updated`). One that is more than 90 seconds older than the newest report is `missing`: it stands with the problems at the top as "Not reported", with the time since the last report instead of its old values.
- **Why not "Crashed" or "Stopped":** Glimmer does not know. The user may have stopped it, or the agent may have lost its access to Docker.
- **The newest report** is that of the other containers or of the server itself, so a server whose containers are all gone is noticed too. While the server is down nothing counts as missing: the badge says what is wrong.
- **A container made again** has a new id; the old record is left out when the same name is reported.
- **"Crashed" is what a container in a restart loop shows**, which every agent reports. With "Stopped" it is also there for agents that report stopped containers (`DOCKER_STOPPED_CONTAINERS` in the development version of Beszel).
- **The website shows only what a released version really does**, so its example has an unhealthy container.

## D130. Docker: a smaller image on plain Debian (2026-12-29)

- **Why:** Glimmer is a nice extra on a server and should not take much room there. The image had 930 MB (353 MB to download), and about 200 MB of that was never used: `playwright-core install --with-deps` brings xvfb for browsers with a window, and with it Mesa and LLVM.
- **Decision:** the Dockerfile names the packages itself, without xvfb and its fonts. Chromium comes without ffmpeg and without the translations of its own menus. The image is built on plain Debian and takes only the `node` program from the Node image, so npm is not in it.
- **Measured (amd64):** about 630 MB, 255 MB to download, and slightly less memory (201 instead of 219 MiB with the clock).
- **The order of the layers:** Chromium gets only `playwright-core`, not `package.json`, so a new version of Glimmer keeps the large layers. That needs the build cache: a build without it makes them again.
- **Not Alpine:** Debian is only about 75 MB of the image, and Playwright does not support musl. The browser of Alpine would have another version than the one the reference pictures were taken with.
- **The fonts for Chinese, Japanese, Thai and emojis stay:** feeds and titles of songs need them.
- **Consequence:** the list of the packages has to be compared when Playwright or Debian changes. A missing library stops Chromium, which the smoke test and the integration tests of the CI notice.

## D131. The Docker image is released with the app, on ghcr.io (2026-12-29)

- **Why:** until now everybody had to clone the repository and build the image on the own server.
- **Decision:** the tag of a version builds the image for amd64 and arm64 and puts it into the registry of GitHub as `X.Y.Z-draft`, next to the draft of the Windows files (D83). Publishing the release only adds the tags `X.Y.Z` and `latest` to it, so people get exactly the image that was tested.
- **ghcr.io:** free for public images, and the workflow needs no account or stored password of another service.
- **The image does not hold up the app:** the draft of the Windows files does not wait for it.
- **The build cache lies in the registry** (`cache-amd64`, `cache-arm64`), where only the release workflow writes. With it the large layers stay the same from version to version (D130). The cache of GitHub Actions is deleted after some days without use.
- **Updates of Debian, Node and Chromium** come with the pull requests of Dependabot and reach people with the next version. When one of them closes a serious hole, that is a reason for a patch version.
- **arm64** is tested only by the CI, with a simulated display.
- **`compose.yaml` downloads the image** and needs only `seccomp-chromium.json` beside it. Building is in `compose.build.yaml`, so the file of the users has no path into the repository.
- **The security profile stays a file of its own:** Docker reads it before the container runs, so it cannot be in the image. Without it only a weaker sandbox would be left, and the webpage source shows any page.

## D132. Docker: the container finds the group of the display itself (2026-12-29)

- **Why:** the display belongs to a group of the host whose number differs (20 on Debian, 16 on Unraid). Without the right `DEVICE_GID` the display stayed black, and nobody knows that number. Docker sets the groups before the container runs, and a normal user cannot join one.
- **Decision:** the container starts as root, reads the group of the display and changes to the user 10001 in that group before the server starts (`server/docker/entrypoint.sh`). The group of root is never taken.
- **The price:** root for a moment, and the capabilities `SETUID`, `SETGID` and `KILL`. The last one is for the init process of Docker: it stays root and could not pass on `docker stop` without it, so the display would stay on.
- **Checked by the smoke test:** the server has no capability and the right group, and it ends by itself when the container is stopped.
- **`DEVICE_GID` stays** for a display that is not there at the start. An older `compose.yaml` without the capabilities stops with a message that names them.
- **Not done:** a fixed list of the usual groups. It needs no root, but a host with another number would be back at the start.

## D133. Website: the display check asks WebUSB and never opens the device (2026-12-29)

- **Why:** the first question of a visitor is whether the own display works, and few people know the revision of theirs.
- **One dialog for all displays:** WebUSB instead of Web Serial, although most displays are serial. The chooser of Chromium on Windows also lists a device without WinUSB and tells its serial number without opening it, which is all the check needs. Verified with a real 3.5" Rev. A and the Chromium of Electron.
- **The code of the app decides** (`matchPanel`, `isUnsupportedPanel`), so there is no second list of IDs. The list to pick from by hand is written in `site/src/check.ts` and follows the README.
- **"Tested" only with the serial number of the Rev. A:** the USB IDs alone belong to other models too (D7). The IDs of the Linux gadget driver get a "maybe".
- **An empty dialog proves nothing:** the page cannot tell it from a cancelled one, so it never says "not supported" then.
- **The permission is given back** at once (`forget`), and nothing is sent anywhere.

## D134. BeadaPanel: written after the documents of the manufacturer, experimental (2026-12-29)

- **Why:** the manufacturer publishes both protocols, and they fit the interface of D101: Panel-Link carries the pictures, Status-Link asks for the size and sets the backlight. Written after the documents; no code was taken over.
- **Status-Link is required** (firmware 5.00 and later). Every model has the same USB ID, so without it the size is unknown. Older firmware gets an error, not a guess.
- **`UsbBulkLink` knows a second pair of endpoints.** Only that one keeps an answer that arrives between two reads; the Turing USB displays work as before.
- **What the documents do not say** comes from other programs: before the first picture the panel is asked for its data, its stream is reset and gets a second of rest, and packets nobody has read are fetched first. The version byte of Status-Link is 1, as working programs send it, although the document says 2.
- **`video/x-raw` with RGB565** and the size the panel names: that works on every model. Writing straight into the picture memory is faster but needs a table of the models.
- **After a picture that was cut off** the stream is reset, because the pictures follow each other without a header.
- **Not built:** a repeated picture to keep the stream alive. One program reports that some firmware needs it; the kernel driver of the manufacturer sends only changes. An owner has to tell.
- **Checked:** the examples of checksums in the document, a strict simulated panel in the tests, and once the Docker image with a second simulated panel, written separately, behind the USB stack of Linux (`vhci_hcd`): 800x480 and 1920x480, unplugging and stopping included.
- **Not checked:** any real panel, WebUSB on Windows with these displays, and whether Windows assigns WinUSB by itself.

## D135. Problem report: copied, then pasted into a prefilled issue (2026-12-29)

- **Why:** most reports arrive without the facts that are needed. The report now names the display and its connection, and a popover after copying leads to the issue form.
- **The report goes through the clipboard**, not the address: GitHub refuses a long address (`414`). The address carries only the variant and the display name, built from fixed parts in `shared/diagnostics/issueUrl.ts`; the renderer passes no text of its own (`app:openIssue` takes the typed facts). `app:openExternal` stays an exact list.
- **Private data is masked**, because the issue is public: serial numbers, host names, addresses, e-mail addresses and paths.
- **The server page** gets the address in a header of `/api/report`, so both come from one read and the state is unchanged. Over plain `http` there is no clipboard API: the old copy command is tried, then the report is saved as a file.
- **Nothing is sent by Glimmer.** Without a GitHub account nothing changes: the report is still copied.
- **`variant` is a text field** in the issue form: GitHub fills only text fields from the address and ignores the value for a dropdown.

## D136. Trofeo Vision 6.86": HID, a careful greeting, darkened pixels, experimental (2026-12-29)

- **Why:** a common panel that can be driven without software of the manufacturer and fits the interface of D101. It is a HID device: WebHID in the app, the interrupt endpoints over `usb` in the server, so both variants have it.
- **Exact IDs:** only `0416:5302` gets a permission, a udev rule and a place in the search. `0416` is a chip maker, so the vendor ID alone never counts.
- **Careful greeting:** other displays share these IDs, and at least one is reported to restart when it is greeted. So the driver first listens (3 s), then greets at most three times. Without an earlier success, a report with the magic bytes that is no full reply ends it as another panel, and a greeting that goes out counts as failed until it is answered. After a failed first greeting nothing more is sent until the user picks the model or clicks Connect, or the app restarts. After an earlier success the normal retries apply.
- **Another display in use:** once another display was the last one connected, no attempt the user did not start goes to a HID device that has not answered yet; it counts as not there, so the other display is waited for. Picking the model or clicking Connect lifts this. Both rules are `HandshakeGate` (`src/shared/display/`). The app keeps it in `sessionStorage`, so a reload of the page (language, crashed renderer) keeps it and a restart empties it; the server keeps it in memory.
- **The HID driver of Linux** is detached while the server has the device open and attached again when it closes it (seen with `vhci_hcd`).
- **The last picture is repeated** (500 ms) by the send loop, because the panel may go blank without new pictures. A failed repeat takes the same way as any failed transfer: retry, then reconnect.
- **Exception to D9:** no brightness command is known, so the backlight stays at 100 %, above the 60 % cap. The pixels are darkened instead, with a gamma curve so that the light falls like that of a dimmed backlight. The panel is not protected from heat by this.
- **Protocol facts** come from two projects: `usausa/turing-smart-screen` (MIT) names no origin of its knowledge; `Lexonight1/thermalright-trcc-linux` (GPL-3.0-or-later) states that the protocol was reverse-engineered from the Windows software of the manufacturer. Only facts (IDs, byte layout, order) were used; no code was taken over.
- **Checked:** a strict simulated panel in the tests, and once the server with a second simulated panel, written separately, behind the USB stack of Linux (`vhci_hcd`).
- **Not checked:** any real panel, WebHID on Windows with it, the units that are reported to stay blank, the direction of the extra turn of variant 2, and the heat of the backlight over a long time.

## D137. The Lian Li panels behind the `1cbe` IDs: limits, a clock command, names, experimental (2026-12-29)

- **Why:** the panels of the Lian Li coolers, of the Lancool 207 case and of the Lian Li screens are the same hardware as the Turing/TURZX USB displays (the same vendor ID `1cbe`, the same Win207 protocol and DES key) and are sold by both makers under different names. The Turzx compatibility list names the `a`-prefixed product IDs itself, so there is no identity clash; only the product behind an ID is not certain.
- **Sources (facts only, no code):** `xushouzun/TurzxOpenSource` (MIT, docs/win207-protocol.md and docs/compatibility.md, branch `master`) for the protocol and the sizes; `sgtaziz/lian-li-linux` (MIT, crates/lianli-devices/src/winusb/lcd/ and crates/lianli-shared/src/screen.rs) for the products, their picture limits and their init. The limits are measured there on real hardware; the 950,000 bytes of the manufacturer were never verified against the live transfer.
- **New per-model limits (`maxPictureBytes`):** 153,600 for the HydroShift II Square (`a034`), 512,000 for the Universal Screen 8.8" (`a088`), 1,048,576 for the OLED Curve (`a068`). A picture that does not fit is encoded as a JPEG of lower quality, as before; the JPEG stays the last resort of the Curve, because an oversized PNG that is refused would leave image-heavy cards (the gallery) without a picture. Where the JPEG of the Curve is shown is unknown without hardware.
- **One clock command for the Lian Li products (`a034`, `a088`):** command 51 (SET_DEVICE_CLOCK, mode 2: time only, local time) before the StopClock that was already sent. Their firmware never answers the version request, which the driver tolerates as before. The shared rows (`a021`, `a065`, `a092`) keep the default limit and get no clock command (decision of the maintainer, option B); they get the extra behaviour when a report asks for it. `a068` gets no clock command either, although lian-li-linux sends it there.
- **Names:** the report and the display list name the family "USB display, Win207 protocol (Turing/TURZX or Lian Li)"; "Lian Li" stands before the name only where the product ID belongs to one maker alone (`a034`, which no Turzx row lists). The maintainer named the Square as a 3.4" IPS panel (480x480, magnetic, hot-swappable).
- **Notes for the user:** a panel of a cooler or a case gets the note to close the maker's software (L-Connect, iCUE, NZXT CAM, Armoury Crate), a round panel the note that the corners of a card are cut off. Both stand where the display is connected, in the app and on the page of the Docker variant, in the four languages (`deviceNotes.ts`). The software note comes from the recognised model (its USB IDs), so it also stands while that display is being connected, reconnected or cannot be opened, which is when the maker's software may hold it; it goes after a disconnect. The corner note comes from the abilities of the connected panel and stands only while it is connected. The round rows are the ones the Turzx list names round (`0021`, `a021`, `b021`, `0028`, `0288`, `0034`, `b034`); the software note holds for `a021`, `a034`, `a065` and `a068`. Whether the curved OLED Curve cuts the corners as well is unknown without hardware, so it gets no corner note yet.
- **PNG first on `a034` and `a088` (deliberate, unchecked deviation):** lian-li-linux sends them JPEG (command `0x65`) and uses PNG only for overlays and for clearing a layer; Glimmer sends PNG first, as to the other panels of the family. PNG is known to be accepted for the overlay layer. According to a comment in its `h2_lcd.rs`, JPEG frames leave the coolant and pump overlay of the firmware running and only a PNG push or StartPlay pauses it, so that overlay may come back when Glimmer falls back to JPEG. Not tested on a real panel.
- **The header padding:** the manufacturer document and lian-li-linux encrypt 500 plaintext bytes with PKCS#7 (padding `04 04 04 04`), our driver and the Python reference encrypt 504 bytes whose last four are zeros. Both are field-proven in the ecosystem on the same panels; the bytes past plaintext 499 are outside the argument region. Glimmer keeps its zero padding; a PKCS#7 flag is the fallback if a real panel refuses it.
- **Not built from the field-tested flow:** waiting for the buffer level (reply byte 8) between pictures, the frame-rate command, and the separate clear of both layers. Glimmer sends few whole pictures and a full-size PNG covers everything; these are revisited when a report says otherwise.
- **Left out:** `a018` (the Turing 1.8" is too small for a card, and the Flex init must not be sent to it), `0005` and `0006` (the wireless LCD fans), `a019` (SL Infinity Flex, never tested upstream, needs the Flex init).
- **Checked:** the strict simulated panel of the tests; the card fit on square panels comes from the merged change before this one.
- **Not checked:** any real Lian Li panel, WebUSB on Windows with one, the Docker variant with one, whether the Lian Li firmware accepts our zero padding, whether the clock command and the omitted steps are needed, and which Turzx USB models are round besides the named ones.

## D138. The README and the website say how likely a display is to work (2026-12-29)

- **Why:** "experimental" alone put a display that speaks the protocol of the tested one beside a panel with a known problem. Owners should see their chances, without a promise.
- **Levels:** _works, tested_ (seen on the real display); _likely, not tested_ (until 2027-01-02 written "experimental, likely"; the protocol of a family that is built and known from a project that drives such displays, or a document of the manufacturer); _experimental_ (built from byte layouts of one or two other projects; none yet); _experimental, uncertain_ (a known open point, named below the table).
- **Likely now:** UsbPCMonitor (exactly the protocol of the tested display, D100), Rev. B, Rev. C, Rev. D and WeAct (ports whose bytes are compared with the Python project, D101), the `1cbe` displays of Turing/TURZX and Lian Li (D101, D137), BeadaPanel (D134). **Uncertain:** Trofeo Vision (D136).
- **Round displays** are marked in addition: the cards are not adapted to them. A row does not mix round and other models as far as the shape is known; the 4" is not confirmed either way.
- **Website:** "likely to work" always stands together with "not tested" (until 2027-01-02: "experimental") and with the fact that we do not own these displays, in the section and in the answer of the check. A report from an owner moves a display to _tested_, or down.

## D139. Three HID displays that share one text protocol: Thermaltake, Cooler Master, AIGO, experimental (2026-12-29)

- **Why:** three common displays whose protocol is one family: an HTTP-like text command framed between two `5A` bytes, and a JPEG in slices of 1000 bytes, one HID report each. What differs stands as data in `usb/textPanels.ts`; one driver (`lcdTextPanel.ts`) speaks for all three. No new display-model choice: the identity is exact enough, and a choice would be a setting for nothing.
- **Sources (facts only, no code):** `deniswsrosa/thermaltake-6inch-lcd-linux` (MIT) and `borferkic/corelcd-linux` (MIT) for the two 6" panels; `syntensa/libre-panel` (GPL-3.0) for AIGO, which credits `Savathun/LanScreen` (MIT) as its second source. Where the sources differ in a detail (the unit of the `Date` header: seconds for the Cooler Master, milliseconds for AIGO), each display follows its own source.
- **Identity:** Thermaltake `264a:2347` and Cooler Master `2516:023a` are sure matches. AIGO `1d6b:0103` belongs to the USB gadget driver of Linux and is taken only where the product name contains "aigo" ignoring case (as libre-panel does), in both variants, before anything is sent; a device without that name is never listed and never opened. The Rev. C displays with other `1d6b` IDs are untouched. While the Cooler Master boots, it shows as `33c3:6677` and reconnects two or three times; that device is never sent anything.
- **No handshake gate** (unlike the Trofeo, D136): these IDs stand for one product each (or are name-checked), and a failed start is a normal connection error with the usual retries — the Cooler Master must connect on its own after its reboot, unattended. The gate stays with the Trofeo only.
- **Commands per display:** Thermaltake `conn`, `realtimeDisplay`, `brightness` (its backlight takes a value; the 60 % cap of D9 applies); the Cooler Master `realtimeDisplay` only, answers read leniently (its source goes on without any answer, so silence is not an error); AIGO `power`, 100 ms, `conn`, `STATE all 1` and `realtimeDisplay`, and on close `realtimeDisplay {"enable":false}`. Never sent: Thermaltake `transport`, `transported`, `rotate`; Cooler Master report `0x02`, `resetConfig`, `layout`, `enterpage`, `rotation`; AIGO anything not named here.
- **Keeping the picture up:** Thermaltake falls back to its own screen after about 5 s without a picture, so its last one is sent again every 2 s (the source daemon's keepalive), with a fresh picture counter (0–59). The Cooler Master gets the same repeat, because nothing is known about its behaviour. AIGO keeps its link with a heartbeat, pictures or not: before a picture when 2 s have passed, and through the send loop's resend after 2.5 s of quiet — the largest distance between two heartbeats stays under 5 s, measured with a monotonic clock.
- **Brightness:** the Thermaltake dims by command; the other two darken the pixels, like the Trofeo.
- **Answers are read leniently:** none of the sources checks the length or the checksum of an answer, so a firmware that differs there is not locked out; only the status line (`200` as the second word of the first line) decides, and a broken length or checksum is noted. A screen that already shows pictures may refuse `realtimeDisplay` again; the answer to `conn` says so (AIGO). The `conn` answer holds a serial number: only the status line is ever logged.
- **WebHID:** the Cooler Master has several output reports, one of which resets the display; the app takes the device entry whose output reports hold both of its report IDs, in whatever collection of that device (`sendReport` takes the report's ID). Where they only appear on two devices, it is left out instead of guessed. Over `usb` the report IDs sit on the wire in front of the data; the server link puts them there and takes them off the answers.
- **Checked:** the strict simulated panel of the tests (written from the tables of the sources, with the byte examples of the task as literals), both variants.
- **Not checked:** any real panel, WebHID on Windows with one, the Docker variant with one, whether the `Date` header is read at all, whether the picture counter matters to the firmware, and how the Cooler Master behaves after minutes without a picture.

## D140. The LCD caps of Corsair: HID without any greeting, darkened pixels, experimental (2026-12-30)

- **Why:** a wide family of round 480x480 caps on the coolers and water blocks of Corsair, spoken by two free projects without the software of the manufacturer, and a good fit for the interface of D101. It is a HID device: WebHID in the app, the interrupt endpoints over `usb` in the server, so both variants have it.
- **Sources (facts only, no code):** `jurkovic-nikola/OpenLinkHub` (GPL-3.0) for the IDs, the products and which of the caps speaks which protocol; `Dycool/corsair-elite-display` (MIT) for the packet, the repeat and the JPEG size. Two further projects (`UDPSendToFailed/corsair_lcd_tool`, without a licence; `toshokanneko/corsair-lcd-blank`, GPL-3.0) confirm the packet of the Elite cap; they are read only and get no credit.
- **Identity:** seven exact IDs of the vendor `1b1c`: the Elite caps `0c39` and `0c33`, the iCUE LINK AIO LCD `0c4e`, the XD5 `0c43`, the XC7 `0c42` and the two Nautilus caps `0c55` and `0c57`, all sure matches. The vendor never counts alone: Corsair makes keyboards, mice and pumps. Not taken, although `corsair-elite-display` lists them as displays: `0c37` and `0c40` (for OpenLinkHub the pump and fan controllers of the H150i and H100i RGB ELITE, without a display) and `0c53` and `0c5b` (no second source names their protocol). A test names the four and checks that both variants do not recognise, list or open them. No handshake gate (unlike the Trofeo): these IDs stand for one product each, and a failed start is a normal connection error with the usual retries. No new display-model choice: the identity is exact enough.
- **Protocol:** no greeting, no start command, no answer. A picture is a JPEG of 480x480 in slices of 1016 bytes, one output report (`02`, 1024 bytes with its ID, so 1023 follow it) each. The last slice is the one that ends the JPEG, also when it is full — OpenLinkHub only marks a slice that is not full, which would never show a JPEG of an exact multiple of 1016 bytes; that behaviour is not copied. Byte 2 of the reports differs between the sources: `corsair-elite-display` sends `40` to all models, OpenLinkHub `00` or `01`; nobody explains it. Every model gets the value of the source that uses it the widest (`0c39`/`0c33`: `40`, `0c4e`/`0c43`: `01`, the rest: `00`), kept as data per model in `usb/corsairLcd.ts` and named as unknown here.
- **Repeat:** the display falls back to its own screen without new pictures; both sources send at least one a second, so the send loop repeats the last picture after 1000 ms.
- **Never sent:** output report `02 07` (the LED colours of the XC7), any feature report (`03 0B` brightness, `03 0C` rotation, `03 19` power, `03 1D`, `03 1E` hardware mode, `05` firmware) and anything to another Corsair device. The strict simulated cap of the tests refuses each of these, and a test sends each of them to it to prove that.
- **No brightness command,** although it is known: its values differ per model (0 to `40` on the Elite cap, 0 to 100 on the others) and it would need feature reports in both links. The pixels are darkened instead, like with the Trofeo and the Cooler Master (exception to D9, D136). The panel is round, so the corners of a card are cut off; both notes for the user stand (D137), in both variants and in four languages.
- **Shared driver code:** the handling of the last picture (darken, turn, black, repeat) that `lcdTextPanel.ts` and the new driver need once more now lives in `drivers/jpegPanel.ts`, which both extend; `lcdTrofeo.ts` keeps its own handling, because its greeting and its variant are its own. The tests of the text panels run unchanged.
- **WebHID:** the app takes only a device entry whose output reports hold report `02`, like the check of the Cooler Master's two reports. Over `usb` the report ID sits on the wire in front of the data; the server link puts it there. The server does not assume that the cap sends anything, and if its interface has no OUT endpoint the existing error stands; no control transfers are added.
- **Checked:** the strict simulated cap of the tests (written from the tables of the task, with the byte examples as literals), both variants.
- **Not checked:** any real cap, WebHID on Windows with one, the Docker variant with one, which value of byte 2 the firmware takes, how long it waits before it falls back to its own screen, whether its HID interface has an OUT endpoint (needed by the Docker variant), and whether it works while iCUE's service runs.

## D141. Round displays: simulated ones, and a round preview (2026-12-30)

- **Why:** views for round displays need a way to look at them without the hardware, and a preview with corners shows what a round display cuts off.
- **Simulated displays (extends D50):** the 2.1" is round now (every real 2.1" is), a round 2.8" is new, and the 3.4" stands for the square ones with the same 480x480 pixels. Both variants: the Display dropdown of an unpackaged build and `DISPLAY_PATH=simulated:2.1`. `SimulatedDisplay.round` reaches the capabilities of the driver, so everything after it asks `capabilities.round`, like with a real display.
- **Preview:** `#screen-viewport` gets `data-round` and a style rule rounds it, with the overlay of the last transfer; the frames that are sent and the PNG of the simulated display of the server keep their corners. This holds for every connected display that says it is round, not only for simulated ones.
- **Rev. C:** its 480x480 displays are round, and their driver says so once the size is known.
- **The card pages** learn it from the bridge (`onRound`), never from the size: the app sends it with the announced display size, the server opens a page with it and draws the content anew when only the shape changed. The shared runtime sets `data-round` on the root element.

## D142. Round views of the cards (2026-12-30)

- **Why:** the cards are rectangles; a round display cuts their corners, and with them badges, names and values.
- **One view per card beside the normal one**, in the same page, chosen by `data-round` (D141). The normal view does not change. Each is drawn for 480x480: text of at least 22 px, white or a strong colour, never grey; text within a radius of 210, rings within 240. No animation (every changed pixel costs transfer time).
- **Not a shrunken card:** a view shows what matters most (one value with an arc, rings, a short list) and leaves the rest out. Problem, stale and disabled states stay visible in a strong colour.
- **Sensor cards (LibreHardwareMonitor, Beszel)** have a fixed layout; the choice of cards is locked with a hint while a round display is connected, and what is saved stays. A third accent colour is computed from the two hues.
- **Custom API** has no fixed places, as nobody knows the values: the user picks one section, `planBoard` divides it for twelve rectangles inside the circle, and the one that leaves out the least and writes largest wins (`roundBoard.ts`). Only here text may be below 22 px, because values would be left out instead.
- **Messages** of all cards share one look (`message.css`, `round.css`), and the setup code of the server has a round form.
- **Not covered:** websites and gallery pictures keep their corners, which the note about a round display says. Tried with simulated displays only.

## D143. The LEDs of the flagship take the primary colour (2027-01-02)

- **Why:** the XuanFang "flagship" (variants `0x02`, `0x12`) has LEDs on its back, and the project its driver is ported from can set them (`SET_LIGHTING`, `0xCD`, red, green, blue). No other protocol here has such a command; the light commands of the Corsair XC7 are not ported.
- **Colour:** the primary colour the app shows (own, Windows or cycle), fully saturated at half lightness (`shared/appearance/ledColor.ts`), times `ledBrightness` (0 to 100 %, default 50). It is not capped like the backlight, which protects the panel.
- **Where:** the capability `leds` of the driver; without it nothing is sent and the setting is hidden. `screenOff` of the driver turns lit LEDs off, so quitting and sleep need no wiring of their own. The app sends colours only while connected, so no step of the colour cycle lights them again during the teardown.
- **Not done:** the dark mode does not touch the LEDs.
- **Not checked:** the real display.
