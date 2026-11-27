# @coolestprojects/presentation

No web app here. This is a shell-script fleet (`sync-deck.sh` + `slideshow.sh`/`feh-slideshow.sh`/`imv-slideshow.sh`) deployed directly on the Raspberry Pi devices driving Coolest Projects venue displays — it pulls the slide deck (as HTML) from `apps/api`'s `PresentationController`, renders each slide to PNG on the device with headless Chromium, and shows it full-screen.

**Documentation:** [docs/apps/presentation.md](../../docs/apps/presentation.md)
