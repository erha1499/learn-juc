# Vendored Open-Source Libraries

All files in this directory are official minified browser builds from high-star GitHub open-source repositories, inlined into `docs/index.html` by `site/build.py` so the handbook remains a single self-contained offline HTML file with zero runtime CDN requests.

| Library | GitHub Repository | Version | License | Purpose |
| --- | --- | --- | --- | --- |
| Floating UI (`@floating-ui/core`, `@floating-ui/dom`) | [floating-ui/floating-ui](https://github.com/floating-ui/floating-ui) | 1.7.4 | MIT | Viewport-aware tooltips & cross-reference section hover previews |
| Fuse.js | [krisk/Fuse](https://github.com/krisk/Fuse) | 7.1.0 | Apache-2.0 | Fuzzy, typo-tolerant search for sidebar, `⌘K` Command Palette, and cheatsheet |
| Prism.js (`core`, `clike`, `java`, `sql`) | [PrismJS/prism](https://github.com/PrismJS/prism) | 1.30.0 | MIT | Full Java & SQL syntax highlighting across article blocks and demo panels |
| morphdom | [patrick-steele-idem/morphdom](https://github.com/patrick-steele-idem/morphdom) | 2.7.7 | MIT | In-place DOM diffing for interactive demos so CSS/SVG transitions & scroll stay intact |
| Notyf | [caroso1222/notyf](https://github.com/caroso1222/notyf) | 3.10.0 | MIT | Non-intrusive toast notifications (with undo action support) |
| tinykeys | [jamiebuilds/tinykeys](https://github.com/jamiebuilds/tinykeys) | 3.0.0 | MIT | Cross-platform keyboard shortcuts (`⌘K`/`Ctrl+K`, `/`, `\`, `[`, `]`, `?`) |
