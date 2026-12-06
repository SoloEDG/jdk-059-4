export type Point = { x: number; y: number };
export type Vector = Point & { z: number };
export type Quad<T> = readonly [T, T, T, T];
export type Surface = {
  id: string;
  name: string;
  kind: 'stone' | 'glass' | 'column' | 'trim';
  corners: Quad<Vector>;
  receives: boolean;
  movableBlock?: boolean;
};
export type Rect = { u: number; v: number; width: number; height: number };
export type Region = Rect & {
  id: string;
  surfaceId: string;
  name: string;
  intensity: number;
  /** Key motif: no rehearsal marks may be placed here. */
  critical?: boolean;
};
export type Artwork = {
  id: string;
  name: string;
  ink: string;
  ground: string;
  mode: 'wave' | 'grid' | 'rings' | 'image';
  image?: HTMLImageElement;
};
export type Cue = { id: string; regionId: string; artworkId: string; start: number; end: number; fade: number };
export type LightCue = { second: number; level: number };
export type Venue = { angle: number; elevation: number; ambient: number; outlines: boolean; blocker: boolean };
export type Op = (message: string) => void;
export type RenderLayer = { region: Region; artwork: Artwork; gain: number; time: number };
export const SHOW_LENGTH = 18;
