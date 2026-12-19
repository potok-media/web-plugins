link on plugins (copy and paste in Settings -> Extensions -> install from URL)

https://potok-media.github.io/web-plugins/torrents-plugin

### Release assets

Run `sh build-plugins.sh` with Node.js and npm to stage the public catalog in `dist/`.
Publish the contents of `dist/` at the existing Pages root to use the bundled plugins.
Each plugin keeps its original `manifest.json` and one `index.js` with `potok-sdk`
provided by Core. The Online Balancers Docker build uses the same bundler for `/plugin/`.
Local development still uses the original ES modules.

🔗 [Live](https://potok.rip) · [Wiki](https://potok.rip/wiki) · [GitHub](https://github.com/potok-media/web-plugins) · [DeepWiki](https://deepwiki.com/potok-media/web-plugins)
