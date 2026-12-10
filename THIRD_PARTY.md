# Third-party dependencies

`js/vendor/fzstd.js` is the UMD distribution of **fzstd 0.1.1** by Arjun Barrett, distributed under the MIT license. Its full copyright and license notice is in `js/vendor/fzstd-LICENSE.txt`.

- Source: https://github.com/101arrowz/fzstd
- Published package: https://www.npmjs.com/package/fzstd/v/0.1.1
- Purpose: decode Zstandard-compressed language entries from user-selected WH3 packs.

The decoder is bundled locally; the editor does not fetch code from a CDN.

## English labels and game-data facts

`js/game-data.js` contains short English names/labels and eligibility facts derived from [Shazbot/WH3-Dump, 9.0.6 hotfix](https://github.com/Shazbot/WH3-Dump/tree/ca81f8b34baa6d0ae277197497ec29162ac58b41). Game names and content originate from Creative Assembly / SEGA. This project's MIT license covers its code; it does not grant rights in third-party game content. No artwork, descriptions or game executable code is bundled. The generator and precise scope are documented in [docs/game-data.md](docs/game-data.md).

Version-matched 9.0.5 trait eligibility facts also use [WH3-Dump commit 773b6d85](https://github.com/Shazbot/WH3-Dump/tree/773b6d85b429c2b4b48e235ec8c3d33b273af5cf), under the same provenance and scope described above.
