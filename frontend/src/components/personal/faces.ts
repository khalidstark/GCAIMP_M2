export interface FaceLook {
  name: string;
  back: string;
  skin: string;
  ear: string;
  hair: string;
  top: string;
  collar: string;
  style: 'swept' | 'short' | 'curly' | 'long' | 'bun' | 'scarf' | 'bald' | 'side';
  brow: string;
  glasses?: 'round' | 'square';
  beard?: 'moustache' | 'full';
  inner?: string;
  hat?: 'beret' | 'field' | 'goggles' | 'cap' | 'helmet' | 'laurel';
}

/** Flat portraits in one drawing style. The first one is the original sample. The ones with a hat are opened by levels. */
export const FACES: Record<string, FaceLook> = {
  professor: { name: 'Professor', back: '#f2ede1', skin: '#f2c9a0', ear: '#e7b88e', hair: '#f6f6f4', top: '#7b8c70', collar: '#6a7b5f', style: 'swept', brow: '#ffffff', glasses: 'round', beard: 'moustache' },
  scarf: { name: 'Scarf', back: '#e6eef0', skin: '#eebf95', ear: '#e0ac80', hair: '#3f6f78', top: '#2f5259', collar: '#3f6f78', style: 'scarf', brow: '#4a2f22', inner: '#34606a' },
  curls: { name: 'Curls', back: '#fbe9c4', skin: '#c98f62', ear: '#b97f53', hair: '#2b1d18', top: '#d7261e', collar: '#b51f18', style: 'curly', brow: '#2b1d18' },
  beard: { name: 'Beard', back: '#e4e6ee', skin: '#dba577', ear: '#cb9465', hair: '#2a211f', top: '#26262b', collar: '#3a3a40', style: 'short', brow: '#2a211f', beard: 'full' },
  long: { name: 'Long hair', back: '#f7dfd8', skin: '#f3cba8', ear: '#e6b98f', hair: '#7a4326', top: '#f0ede6', collar: '#dcd6ca', style: 'long', brow: '#5f331c', glasses: 'square' },
  bun: { name: 'Bun', back: '#e3ecdf', skin: '#8d5a3b', ear: '#7d4e32', hair: '#1c1513', top: '#f5c93b', collar: '#dcae22', style: 'bun', brow: '#1c1513' },
  bald: { name: 'Bald', back: '#dfe6f2', skin: '#a8714b', ear: '#97633f', hair: '#a8714b', top: '#34466b', collar: '#293856', style: 'bald', brow: '#2a1d17', glasses: 'round', beard: 'full' },
  side: { name: 'Side part', back: '#fff1c9', skin: '#f6d3b3', ear: '#e9c09b', hair: '#d49a3a', top: '#5a5a66', collar: '#484852', style: 'side', brow: '#b57f28' },
  artist: { name: 'Artist', back: '#fbe3df', skin: '#efc29b', ear: '#e0b088', hair: '#33211b', top: '#17171a', collar: '#ffffff', style: 'long', brow: '#33211b', hat: 'beret' },
  explorer: { name: 'Explorer', back: '#e6ecd9', skin: '#b87f56', ear: '#a87049', hair: '#241914', top: '#b79a63', collar: '#9a7f4c', style: 'short', brow: '#241914', beard: 'full', hat: 'field' },
  scientist: { name: 'Scientist', back: '#dcecf2', skin: '#f1cba7', ear: '#e3b98f', hair: '#8e8f98', top: '#f7f7f9', collar: '#dfe1e8', style: 'curly', brow: '#77787f', hat: 'goggles' },
  graduate: { name: 'Graduate', back: '#fff1c9', skin: '#9c6644', ear: '#8b583a', hair: '#1c1513', top: '#17171a', collar: '#d7261e', style: 'bun', brow: '#1c1513', hat: 'cap' },
  astronaut: { name: 'Astronaut', back: '#1d2136', skin: '#eebf95', ear: '#e0ac80', hair: '#4a2f22', top: '#f1f2f6', collar: '#d7261e', style: 'side', brow: '#4a2f22', hat: 'helmet' },
  laureate: { name: 'Laureate', back: '#17171a', skin: '#d9a47a', ear: '#c99368', hair: '#2a211f', top: '#f5c93b', collar: '#dcae22', style: 'short', brow: '#2a211f', hat: 'laurel' },
};

export type FaceKey = keyof typeof FACES;

interface Choice { face: string; url: string }
const keyOf = (idNo: string) => `gcaimp.face.${idNo}`;

/** The drawing stays alive only while the saved picture is the one made from it. */
export function liveFace(idNo: string, url: string | null, read: (key: string) => Choice | null): FaceKey | null {
  const choice = read(keyOf(idNo));
  return choice && choice.url === url && choice.face in FACES ? choice.face : null;
}

export const faceStoreKey = keyOf;
