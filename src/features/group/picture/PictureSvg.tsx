import { createElement, type ComponentType, type ReactNode, type Ref } from 'react';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop, Text } from 'react-native-svg';
import type { CostPicture } from './costPicture';
import type { PicNode, Tag } from './node';

const PARTS: Record<Tag, ComponentType<any>> = { g: G, defs: Defs, linearGradient: LinearGradient, stop: Stop, path: Path, rect: Rect, circle: Circle, ellipse: Ellipse, text: Text };

const draw = (n: PicNode, key: number): ReactNode => createElement(PARTS[n.tag], { key, ...n.attrs }, typeof n.children === 'string' ? n.children : n.children?.map(draw));

/** The picture at any size on screen; `toDataURL` on the ref gives it as a file, at the size asked for. */
export function PictureSvg({ picture, height, svgRef }: { picture: CostPicture; height: number; svgRef?: Ref<Svg> }) {
  return (
    <Svg ref={svgRef} width={(height * picture.width) / picture.height} height={height} viewBox={`0 0 ${picture.width} ${picture.height}`}>
      {picture.nodes.map(draw)}
    </Svg>
  );
}
