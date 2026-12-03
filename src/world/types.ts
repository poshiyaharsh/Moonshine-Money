import type * as THREE from 'three';

export type DistrictId =
  | 'harbor'
  | 'downtown'
  | 'rich_district'
  | 'working_class'
  | 'farmland'
  | 'police_city_hall';

export type RoofType = 'flat' | 'gabled' | 'art_deco';

export type PoiType =
  | 'home_cellar'
  | 'farm_still'
  | 'warehouse'
  | 'speakeasy'
  | 'front_business'
  | 'police_station'
  | 'supplier'
  | 'dead_drop'
  | 'rival_hideout'
  | 'checkpoint';

export interface Vec2 {
  x: number;
  z: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Bounds2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface DistrictStyleConfig {
  groundColor: string;
  minFloors: number;
  maxFloors: number;
  roofTypes: RoofType[];
  facadeColors: string[];
  propDensity: number;
}

export interface DistrictConfig {
  id: DistrictId;
  name: string;
  minimapColor: string;
  bounds: Bounds2D;
  style: DistrictStyleConfig;
  policePatrol: Vec2[][];
}

export interface RoadSegmentConfig {
  id: string;
  kind: 'paved' | 'dirt';
  width: number;
  points: Vec2[];
  hasSidewalks: boolean;
  hasCrosswalks: boolean;
}

export interface BuildingLotConfig {
  id: string;
  district: DistrictId;
  x: number;
  z: number;
  width: number;
  depth: number;
  floors?: number;
  roofType?: RoofType;
  facadeColor?: string;
  rotationY?: number;
  doorSide?: 'north' | 'south' | 'east' | 'west';
}

export interface PoiConfig {
  id: string;
  name: string;
  type: PoiType;
  position: Vec3;
  rotationY: number;
  district: DistrictId;
  interactable: boolean;
}

export interface BridgeConfig {
  id: string;
  x: number;
  z: number;
  width: number;
  length: number;
  rotationY: number;
  material: 'steel' | 'wood';
}

export interface RiverConfig {
  zCenter: number;
  width: number;
  waterColor: string;
  creek: {
    points: Vec2[];
    width: number;
  };
  bridges: BridgeConfig[];
}

export interface RailwayConfig {
  points: Vec2[];
  trainSpeed: number;
}

export interface DayNightConfig {
  realSecondsPerGameHour: number;
  startHour: number;
  daySunColor: string;
  goldenHourColor: string;
  nightAmbientColor: string;
  dayAmbientColor: string;
  lampWarmColor: string;
  fogColorDay: string;
  fogColorNight: string;
}

export interface MapConfig {
  name: string;
  seed: number;
  size: number;
  chunkSize: number;
  lampSpacing: number;
  districts: DistrictConfig[];
  roads: RoadSegmentConfig[];
  river: RiverConfig;
  railway: RailwayConfig;
  buildingLots: BuildingLotConfig[];
  pois: PoiConfig[];
  dayNight: DayNightConfig;
}

export interface AABB {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface WeatherState {
  rainEnabled: boolean;
  fogEnabled: boolean;
  fogDensity: number;
}

export interface WorldChunk {
  key: string;
  cx: number;
  cz: number;
  group: THREE.Group;
  bounds: Bounds2D;
}
