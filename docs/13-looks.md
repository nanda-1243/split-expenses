# Looks

Hisaab has three looks. They change how things are drawn, never what they say or do: every screen has the same facts, controls and accessibility labels in each.

| Look | Idea | Display / text face |
|---|---|---|
| `bahi` (default) | The red cloth-bound account book: stitching, a pasted label, ruled columns, blue ink | Rozha One / Mukta |
| `station` | Railway signs and boards: yellow enamel, black condensed letters, a route line for a trip | Anek Latin Condensed / Anek Latin |
| `faces` | Clean and modern; each person has a colour, groups have an illustrated cover | Familjen Grotesk |

## How it works
- `src/ui/look.ts` keeps the choice (`settings.look`, this phone only) and tells the app when it changes.
- `src/ui/palette.ts` has six palettes (three looks, light and dark), people colours and chart colours. `src/ui/theme.ts` adds type, corners and rules; screens read everything from `useTheme()`.
- `src/ui/components.tsx` draws the shared parts (header, card, row, chip, button, field) per look. A few things have a form of their own in each look: `features/home/Standing.tsx`, `features/group/GroupHeader.tsx`, `features/group/Timeline.tsx`, `features/expense/PeoplePickers.tsx`, `ui/Segmented.tsx` and the tab bar.

## Rules
- **No colour, radius or font size by hand** in a screen: use the theme. A fixed colour inside a design (label paper, station black) goes into the list in `test/theme-contrast.test.ts`, which checks 4.5:1 for all text in all six palettes.
- **Weights are separate font files.** Use `T`, or `fontFamily: t.face.*`; `T` turns an inline `fontWeight` into the right file.
- **Emoji:** categories and groups are stored as emoji. `Labelled` and `Chip` draw the app's own ones as icons (`src/ui/glyphs.ts`). Text people typed goes through `T`, which never touches their emoji.
- **Plain cards are for content, lists sit on the page.** `Card` with no vertical padding is a list.
- **Check all of them:** `node e2e/looks.cjs` photographs the main screens in every look, light and dark, and fails on nested controls, text off the screen or console errors.

## The shared cost picture
**Share with the group** (Summary, Cost per member) sends a picture. It goes to people without the app, so it doesn't follow this phone's look: the sender picks a scene, and each scene brings its own card, colours and typeface.

- `features/group/picture/costPicture.ts` works out the whole picture as plain data, with the widths of the letters from `widths.generated.ts` (`node scripts/build-text-widths.mjs` after a font changes). `PictureSvg.tsx` turns it into react-native-svg, and `toPng` into a file.
- One file per scene in `picture/scenes`, listed in `scenes/index.ts`. `scenes/scene.ts` says how to add one.
- `scenes/photo.ts` is the person's own photo: across the top and again under the card, darker where words stand, so that white letters can be read even on a photo of snow. `ownPhoto.ts` keeps one shrunk copy in the app's own folder, which `plugins/withoutPhotoBackup.js` leaves out of Android's backup.
- `test/cost-picture.test.ts` checks every listed scene: words readable on it, and nothing running over with long names, 40 members, crores, other scripts.

## Assets
- Fonts (SIL Open Font License, texts in `assets/fonts/`) are cut down to Latin, punctuation and currency signs. Other scripts fall back to the phone's own font.
- Icons: [Phosphor](https://phosphoricons.com) (MIT). Add one in `scripts/build-icons.mjs`.
- App icon and store graphic: `node scripts/build-brand.cjs`.
