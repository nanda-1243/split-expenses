import { createElement, type ComponentType, type ReactNode, type Ref } from 'react';
import { Image, PixelRatio, Platform, View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, Image as SvgImage, LinearGradient, Path, Rect, Stop, Text } from 'react-native-svg';
import { photoSource } from './bundledPhotos';
import type { CostPicture } from './costPicture';
import type { PicNode, Tag } from './node';

const PARTS: Record<Tag, ComponentType<any>> = { g: G, defs: Defs, linearGradient: LinearGradient, stop: Stop, path: Path, rect: Rect, circle: Circle, ellipse: Ellipse, image: SvgImage, text: Text };

/** A photo gets a part of its own for each address: Android doesn't redraw one whose address changes. */
const draw = (n: PicNode, i: number): ReactNode => createElement(PARTS[n.tag], { key: n.attrs.href ?? i, ...n.attrs, ...(n.tag === 'image' ? { href: photoSource(String(n.attrs.href)) } : null) }, typeof n.children === 'string' ? n.children : n.children?.map(draw));

/**
 * The picture on screen, as wide as asked. `onPhoto` says when the photo in it can be drawn, or that
 * it can't be.
 *
 * On Android a drawing only has a photo that is in the phone's memory at that moment, and leaves it
 * out otherwise, without a word: also from the PNG. So the same photo is shown behind the drawing,
 * unseen: that says when it is loaded, and keeps it in memory. It has to be loaded whole ("scale"),
 * as the drawing does: one shrunk to its place on screen counts as another photo.
 */
export function PictureSvg({ picture, width, svgRef, onPhoto }: { picture: CostPicture; width: number; svgRef?: Ref<Svg>; onPhoto?: (ok: boolean) => void }) {
  const height = (width * picture.height) / picture.width;
  const svg = (
    <Svg ref={svgRef} width={width} height={height} viewBox={`0 0 ${picture.width} ${picture.height}`}>
      {picture.nodes.map(draw)}
    </Svg>
  );
  if (!picture.photo || !onPhoto) return svg;
  return (
    <View style={{ width, height }}>
      <Image key={picture.photo} source={photoSource(picture.photo)} resizeMethod="scale" style={{ position: 'absolute', width, height }} onLoad={() => onPhoto(true)} onError={() => onPhoto(false)} />
      {svg}
    </View>
  );
}

/** A phone that hasn't made the file by then won't. */
const GIVE_UP_MS = 8000;

/** The drawing as a PNG (base64), at the picture's full size whatever its size on screen. It has to be on the screen: the phone draws nothing else. */
export function toPng(svg: Svg, { pixels }: CostPicture): Promise<string> {
  // iOS counts in points, Android in pixels.
  const unit = Platform.OS === 'ios' ? PixelRatio.get() : 1;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The picture took too long')), GIVE_UP_MS);
    svg.toDataURL(
      (png) => {
        clearTimeout(timer);
        if (png) resolve(png);
        else reject(new Error('The picture came out empty'));
      },
      { width: Math.round(pixels.width / unit), height: Math.round(pixels.height / unit) },
    );
  });
}
