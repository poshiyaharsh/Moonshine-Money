import type { DistrictConfig, DistrictId, Vec2 } from './types';

/**
 * Represents a named city or countryside district with bounds, styling, and patrol routes.
 */
export class District {
  public readonly id: DistrictId;
  public readonly name: string;
  public readonly minimapColor: string;
  public readonly bounds: DistrictConfig['bounds'];
  public readonly style: DistrictConfig['style'];
  public readonly policePatrol: Vec2[][];

  /**
   * Constructs a District instance from map.json configuration.
   */
  constructor(config: DistrictConfig) {
    this.id = config.id;
    this.name = config.name;
    this.minimapColor = config.minimapColor;
    this.bounds = config.bounds;
    this.style = config.style;
    this.policePatrol = config.policePatrol;
  }

  /**
   * Checks whether a world (x, z) coordinate lies inside this district.
   */
  contains(x: number, z: number): boolean {
    return (
      x >= this.bounds.minX &&
      x <= this.bounds.maxX &&
      z >= this.bounds.minZ &&
      z <= this.bounds.maxZ
    );
  }
}

/**
 * Finds the district containing the given world (x, z) point.
 */
export function findDistrictAt(
  districts: readonly District[],
  x: number,
  z: number
): District | undefined {
  return districts.find((d) => d.contains(x, z));
}
