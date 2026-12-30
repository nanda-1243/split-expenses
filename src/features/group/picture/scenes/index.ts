/** The scenes to choose from, in the order the picker shows them. How to add one: see scene.ts. */
import type { GroupType } from '../../../../db/schema';
import { backwaters } from './backwaters';
import { beach } from './beach';
import { camp } from './camp';
import { cricket } from './cricket';
import { diwali } from './diwali';
import { feast } from './feast';
import { flat } from './flat';
import { ghats } from './ghats';
import { hills } from './hills';
import { kitchen } from './kitchen';
import { kites } from './kites';
import { monsoon } from './monsoon';
import { pass } from './pass';
import type { Scene } from './scene';
import { street } from './street';
import { streetFood } from './street-food';
import { train } from './train';
import { wedding } from './wedding';

export const SCENES: readonly Scene[] = [
  hills,
  train,
  camp,
  street,
  feast,
  beach,
  backwaters,
  pass,
  ghats,
  monsoon,
  flat,
  kitchen,
  streetFood,
  cricket,
  kites,
  diwali,
  wedding,
];

/** The scene a kind of group starts with, until someone picks another. */
const FIRST: Record<GroupType, Scene> = { trip: hills, home: street, couple: street, event: feast, direct: feast, other: feast };

/** The scene with this id. A phone may remember one this version doesn't have: then the group's first. */
export const sceneFor = (id: string | null, type: GroupType): Scene => SCENES.find((s) => s.id === id) ?? FIRST[type];
