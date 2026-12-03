import * as THREE from 'three';
import { BuildingGenerator } from './Building';
import { SpatialColliderGrid } from './Colliders';
import { District, findDistrictAt } from './District';
import { NavGrid } from './NavGrid';
import { buildProps, type PropsBuildResult } from './Props';
import { SeededRandom } from './Random';
import { buildRoadNetwork, type RoadBuildResult } from './RoadNetwork';
import { buildTerrain, type TerrainBuildResult } from './Terrain';
import type { AABB, MapConfig, PoiConfig, PoiType, WorldChunk } from './types';

const POI_COLORS: Record<PoiType, number> = {
  home_cellar: 0x6ea864,
  farm_still: 0x87b849,
  warehouse: 0xd99b38,
  speakeasy: 0xc9527a,
  front_business: 0x52a5c9,
  police_station: 0x4c78d1,
  supplier: 0xc97b38,
  dead_drop: 0x9b59b6,
  rival_hideout: 0xd94545,
  checkpoint: 0xe6c84f
};

/**
 * Orchestrates procedural generation of Harlow Bay from map.json into 50x50 streamable chunks.
 */
export class MapGenerator {
  public readonly districts: District[];
  public readonly rng: SeededRandom;
  public readonly rootGroup = new THREE.Group();
  public readonly chunks = new Map<string, WorldChunk>();
  public readonly buildingColliders: AABB[] = [];
  public readonly buildingGenerator = new BuildingGenerator();
  public readonly terrain: TerrainBuildResult;
  public readonly roads: RoadBuildResult;
  public readonly props: PropsBuildResult;
  public readonly navGrid: NavGrid;
  public readonly colliders: SpatialColliderGrid;
  public readonly buildingLods: THREE.LOD[] = [];

  private readonly chunkSize: number;
  private readonly chunkBoxMap = new Map<string, THREE.Box3>();
  private readonly frustum = new THREE.Frustum();
  private readonly projScreenMatrix = new THREE.Matrix4();
  private readonly poiMatCache = new Map<PoiType, THREE.MeshStandardMaterial>();
  private readonly poiPostGeo = new THREE.CylinderGeometry(0.18, 0.24, 1.4, 8);
  private readonly poiDiamondGeo = new THREE.OctahedronGeometry(0.42);

  /**
   * Builds the world terrain, roads, buildings, and POIs from the given MapConfig.
   */
  constructor(public readonly config: MapConfig) {
    this.rootGroup.name = `World_${config.name}`;
    this.rng = new SeededRandom(config.seed);
    this.chunkSize = config.chunkSize;
    this.districts = config.districts.map((d) => new District(d));

    // Global terrain & road layers
    this.terrain = buildTerrain(config, this.districts);
    this.rootGroup.add(this.terrain.group);

    this.roads = buildRoadNetwork(config);
    this.rootGroup.add(this.roads.group);

    // Generate buildings into 50x50 chunks with LOD
    for (const lot of config.buildingLots) {
      const district = findDistrictAt(this.districts, lot.x, lot.z);
      const groundY = Math.max(0, this.terrain.getHeightAt(lot.x, lot.z));
      const bldg = this.buildingGenerator.generate(lot, district, this.rng, groundY);
      this.buildingColliders.push(bldg.collider);
      this.buildingLods.push(bldg.lod);
      this.addToChunk(lot.x, lot.z, bldg.lod);
    }

    // Generate POI markers into chunks
    for (const poi of config.pois) {
      const marker = this.createPoiMarker(poi);
      this.addToChunk(poi.position.x, poi.position.z, marker);
    }

    // Generate instanced props & moving train
    this.props = buildProps(
      config,
      this.districts,
      this.roads.lampPositions,
      this.rng,
      this.terrain.getHeightAt,
      this.buildingColliders
    );
    this.rootGroup.add(this.props.group);

    // Build 1-unit NavGrid and Spatial Hash Collider Grid
    this.navGrid = new NavGrid(config, this.districts, this.buildingColliders);
    this.colliders = new SpatialColliderGrid([
      ...this.buildingColliders,
      ...this.props.propColliders
    ]);
  }

  /**
   * Returns the chunk key for a world (x, z) coordinate.
   */
  getChunkCoords(x: number, z: number): { cx: number; cz: number; key: string } {
    const cx = Math.floor(x / this.chunkSize);
    const cz = Math.floor(z / this.chunkSize);
    return { cx, cz, key: `${cx},${cz}` };
  }

  /**
   * Adds an Object3D to the 50x50 chunk containing (x, z).
   */
  addToChunk(x: number, z: number, object: THREE.Object3D): void {
    const { cx, cz, key } = this.getChunkCoords(x, z);
    let chunk = this.chunks.get(key);
    if (!chunk) {
      const group = new THREE.Group();
      group.name = `Chunk_${key}`;
      chunk = {
        key,
        cx,
        cz,
        group,
        bounds: {
          minX: cx * this.chunkSize,
          maxX: (cx + 1) * this.chunkSize,
          minZ: cz * this.chunkSize,
          maxZ: (cz + 1) * this.chunkSize
        }
      };
      this.chunks.set(key, chunk);
      this.chunkBoxMap.set(
        key,
        new THREE.Box3(
          new THREE.Vector3(chunk.bounds.minX, -5, chunk.bounds.minZ),
          new THREE.Vector3(chunk.bounds.maxX, 45, chunk.bounds.maxZ)
        )
      );
      this.rootGroup.add(group);
    }
    chunk.group.add(object);
  }

  /**
   * Enables only chunks within `radiusChunks` (and inside camera frustum if provided) and updates LODs.
   */
  updateStreaming(
    playerX: number,
    playerZ: number,
    radiusChunks = 3,
    camera?: THREE.Camera
  ): number {
    const { cx: pcx, cz: pcz } = this.getChunkCoords(playerX, playerZ);
    let activeCount = 0;

    if (camera) {
      camera.updateMatrixWorld();
      this.projScreenMatrix.multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse
      );
      this.frustum.setFromProjectionMatrix(this.projScreenMatrix);
    }

    for (const chunk of this.chunks.values()) {
      const inRange =
        Math.abs(chunk.cx - pcx) <= radiusChunks &&
        Math.abs(chunk.cz - pcz) <= radiusChunks;
      let visible = inRange;
      if (visible && camera) {
        const box = this.chunkBoxMap.get(chunk.key);
        if (box && !this.frustum.intersectsBox(box)) {
          visible = false;
        }
      }
      chunk.group.visible = visible;
      if (visible) activeCount++;
    }

    if (camera) {
      for (const lod of this.buildingLods) {
        if (lod.parent?.visible) {
          lod.update(camera);
        }
      }
    }

    return activeCount;
  }

  private createPoiMarker(poi: PoiConfig): THREE.Group {
    const markerGroup = new THREE.Group();
    const groundY = Math.max(0, this.terrain.getHeightAt(poi.position.x, poi.position.z));
    markerGroup.position.set(poi.position.x, groundY, poi.position.z);
    markerGroup.rotation.y = poi.rotationY;

    let mat = this.poiMatCache.get(poi.type);
    if (!mat) {
      const color = POI_COLORS[poi.type] ?? 0xffffff;
      mat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.45,
        roughness: 0.4
      });
      this.poiMatCache.set(poi.type, mat);
    }

    const post = new THREE.Mesh(this.poiPostGeo, mat);
    post.position.y = 0.7;

    const diamond = new THREE.Mesh(this.poiDiamondGeo, mat);
    diamond.position.y = 2.0;

    markerGroup.add(post, diamond);
    return markerGroup;
  }
}
