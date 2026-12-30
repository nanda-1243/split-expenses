import { createElement, type ComponentType, type ReactNode, type Ref } from 'react';
import { PixelRatio, Platform } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop, Text } from 'react-native-svg';
import type { CostPicture } from './costPicture';
import type { PicNode, Tag } from './node';

const PARTS: Record<Tag, ComponentType<any>> = { g: G, defs: Defs, linearGradient: LinearGradient, stop: Stop, path: Path, rect: Rect, circle: Circle, ellipse: Ellipse, text: Text };

const draw = (n: PicNode, key: number): ReactNode => createElement(PARTS[n.tag], { key, ...n.attrs }, typeof n.children === 'string' ? n.children : n.children?.map(draw));

/** The picture on screen, as wide as asked. */
export function PictureSvg({ picture, width, svgRef }: { picture: CostPicture; width: number; svgRef?: Ref<Svg> }) {
  return (
    <Svg ref={svgRef} width={width} height={(width * picture.height) / picture.width} viewBox={`0 0 ${picture.width} ${picture.height}`}>
      {picture.nodes.map(draw)}
    </Svg>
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
