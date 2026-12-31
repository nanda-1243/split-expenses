/**
 * The photos that come with the app (assets/photos), to pick beside the drawn scenes. To add one: only
 * a photo whose own page allows this use, also in an app that earns money; its file named after its id;
 * a line here and in bundledPhotos.ts.
 *
 * They were enlarged and compressed for the app; the picture cuts them to fit and darkens them behind words.
 */
import { photoScene } from './photo';
import type { Scene } from './scene';

export interface PhotoCredit {
  /** Who to name, and the page the photo is from. */
  by: string;
  page: string;
  licence: 'CC BY 2.0' | 'CC0' | 'NASA image guidelines';
  licencePage: string;
  /** On the picture itself, for those who ask to be named wherever the photo goes. */
  onPicture?: string;
}

/** The address of a photo that comes with the app, by its id. PictureSvg finds the file. */
export const BUNDLED = 'bundled:';

const CREDITS: Record<string, PhotoCredit> = {
  tower: {
    by: 'Daniel Büchele',
    page: 'https://www.flickr.com/photos/danielbuechele/6061409035/',
    licence: 'CC BY 2.0',
    licencePage: 'https://creativecommons.org/licenses/by/2.0/',
    onPicture: 'Photo: Daniel Büchele, CC BY 2.0, creativecommons.org/licenses/by/2.0',
  },
  // Made for scikit-image, whose documentation is its source page.
  coffee: {
    by: 'Rachel Michetti',
    page: 'https://scikit-image.org/docs/stable/api/skimage.data.html',
    licence: 'CC0',
    licencePage: 'https://creativecommons.org/publicdomain/zero/1.0/',
  },
  // "Gravel04" of CC0Textures, which is called ambientCG now.
  stones: {
    by: 'CC0Textures (ambientCG)',
    page: 'https://ambientcg.com/',
    licence: 'CC0',
    licencePage: 'https://docs.ambientcg.com/license/',
  },
  // The Hubble eXtreme Deep Field. Free to use; NASA asks to be named as the source.
  galaxies: {
    by: 'NASA, ESA, G. Illingworth, D. Magee and P. Oesch, R. Bouwens and the HUDF09 Team',
    page: 'https://science.nasa.gov/asset/hubble/hubble-extreme-deep-field-xdf/',
    licence: 'NASA image guidelines',
    licencePage: 'https://www.nasa.gov/nasa-brand-center/',
    onPicture: 'Photo: NASA and ESA',
  },
};

/** Who to name for a photo that comes with the app; nothing for the other backgrounds. */
export const photoCredit = (sceneId: string): PhotoCredit | undefined => (Object.hasOwn(CREDITS, sceneId) ? CREDITS[sceneId] : undefined);

const bundled = (id: string, name: string): Scene => photoScene(`${BUNDLED}${id}`, { id, name, credit: CREDITS[id].onPicture });

export const PHOTOS: readonly Scene[] = [bundled('tower', 'Tower by the lake'), bundled('coffee', 'Coffee cup'), bundled('stones', 'Stones'), bundled('galaxies', 'Galaxies')];
