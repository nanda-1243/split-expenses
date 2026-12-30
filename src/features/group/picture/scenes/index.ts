/** The scenes to choose from, in the order the picker shows them. How to add one: see scene.ts. */
import type { GroupType } from '../../../../db/schema';
import { camp } from './camp';
import { feast } from './feast';
import { hills } from './hills';
import type { Scene } from './scene';
import { street } from './street';
import { train } from './train';

export const SCENES: readonly Scene[] = [
  hills,
  train,
  camp,
  street,
  feast,
];

/** The scene a kind of group starts with, until someone picks another. */
const FIRST: Record<GroupType, Scene> = { trip: hills, home: street, couple: street, event: feast, direct: feast, other: feast };

/** The scene with this id. A phone may remember one this version doesn't have: then the group's first. */
export const sceneFor = (id: string | null, type: GroupType): Scene => SCENES.find((s) => s.id === id) ?? FIRST[type];
