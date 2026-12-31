# Made by others

Hisaab's own code, text and design are covered by [LICENSE](LICENSE): all rights reserved. The parts below were made by other people. They stay under their own licences, and Hisaab claims no rights in them.

Adding something made by others, like a font, an icon or a photo? Add it here in the same commit, with its author, its source and its licence.

## Starter code: Expo

The project began from Expo's starter template (`create-expo`, 17 December 2026). What is left of it: `.gitignore`, `AGENTS.md`, `tsconfig.json`, `.claude/settings.json`, and the first lines of `app.json` and `package.json`.

The template came with the licence text below, which stood in this repository's `LICENSE` file until 31 December 2026. It belongs to the starter code.

```text
The MIT License (MIT)

Copyright (c) 2015-present 650 Industries, Inc. (aka Expo)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Icons: Phosphor Icons

The outlines in `src/ui/icons.generated.ts` come from [Phosphor Icons](https://phosphoricons.com), copied by `scripts/build-icons.mjs`.

```text
MIT License

Copyright (c) 2023 Phosphor Icons

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Fonts

The font files in `assets/fonts` are under the [SIL Open Font License 1.1](https://openfontlicense.org). Each family's copyright line and full licence is in the `OFL-*.txt` file beside it.

| Font | Copyright | Licence file |
|---|---|---|
| Anek Latin, Anek Latin Condensed | 2021 The Anek Project Authors | [OFL-aneklatin.txt](assets/fonts/OFL-aneklatin.txt) |
| EB Garamond | 2017 The EB Garamond Project Authors | [OFL-ebgaramond.txt](assets/fonts/OFL-ebgaramond.txt) |
| Familjen Grotesk | 2021 The Familjen Grotesk Project Authors | [OFL-familjengrotesk.txt](assets/fonts/OFL-familjengrotesk.txt) |
| IBM Plex Sans | 2019 IBM Corp. | [OFL-ibmplexsans.txt](assets/fonts/OFL-ibmplexsans.txt) |
| Mukta | 2014 Girish Dalvi, Ek Type | [OFL-mukta.txt](assets/fonts/OFL-mukta.txt) |
| Nunito | 2014 The Nunito Project Authors | [OFL-nunito.txt](assets/fonts/OFL-nunito.txt) |
| Rozha One | 2014 Indian Type Foundry | [OFL-rozhaone.txt](assets/fonts/OFL-rozhaone.txt) |
| Work Sans | 2019 The Work Sans Project Authors | [OFL-worksans.txt](assets/fonts/OFL-worksans.txt) |

The app carries them cut down to Latin letters, punctuation and currency signs.

## Photos

The photos in `assets/photos` are backgrounds for the shared cost picture. They were enlarged and compressed for the app, and the picture cuts and darkens them. [docs/13-looks.md](docs/13-looks.md#assets) says how they are used.

| File | Photo by | Licence | Source |
|---|---|---|---|
| `tower.jpg` | Daniel Büchele | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | [Flickr, IMG_2143](https://www.flickr.com/photos/danielbuechele/6061409035/) |
| `coffee.jpg` | Rachel Michetti, courtesy of Pikolo Espresso Bar | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | [scikit-image, `data.coffee`](https://scikit-image.org/docs/stable/api/skimage.data.html) |
| `stones.jpg` | CC0Textures, now ambientCG ("Gravel04") | [CC0](https://docs.ambientcg.com/license/) | [ambientCG](https://ambientcg.com/) |
| `galaxies.jpg` | NASA, ESA, G. Illingworth, D. Magee and P. Oesch (University of California, Santa Cruz), R. Bouwens (Leiden University) and the HUDF09 Team | [NASA image guidelines](https://www.nasa.gov/nasa-brand-center/) | [Hubble eXtreme Deep Field](https://science.nasa.gov/asset/hubble/hubble-extreme-deep-field-xdf/) |

## Packages

Hisaab is built with packages from npm, such as React Native, Expo, React, Supabase's client library, Drizzle ORM and date-fns. Their code is not copied into this repository. `package.json` names the ones Hisaab asks for, and `package-lock.json` lists every one, with the licence it states. The published apps contain many of them, each under its own licence.

## Names

Google Pay, PhonePe, Paytm, UPI, the banks and the other products that Hisaab's code and documents mention belong to their owners. Hisaab is not connected with them.
