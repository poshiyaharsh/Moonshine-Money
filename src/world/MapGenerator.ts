import * as THREE from 'three';
import { BuildingGenerator } from './Building';
import { SpatialColliderGrid } from './Colliders';
import { District, findDistrictAt } from './District';
import { NavGrid } from './NavGrid';
import { createProceduralTextures, type ProceduralTextureSet } from './ProceduralTextures';
import { buildProps, type PropsBuildResult } from './Props';
import { SeededRandom } from './Random';
import { buildRoadNetwork, type RoadBuildResult } from './RoadNetwork';
import { buildTerrain, type TerrainBuildResult } from './Terrain';
import type { AABB, BuildingLotConfig, MapConfig, PoiConfig, PoiType, WorldChunk } from './types';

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
  public readonly textures: ProceduralTextureSet;
  public readonly buildingGenerator: BuildingGenerator;
  public readonly terrain: TerrainBuildResult;
  public readonly roads: RoadBuildResult;
  public readonly props: PropsBuildResult;
  public readonly navGrid: NavGrid;
  public readonly colliders: SpatialColliderGrid;
  public readonly buildingLods: THREE.LOD[] = [];
  public loadAllChunks = false;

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
    this.textures = createProceduralTextures();
    this.buildingGenerator = new BuildingGenerator(this.textures);

    // Global terrain & road layers
    this.terrain = buildTerrain(config, this.districts, this.textures);
    this.rootGroup.add(this.terrain.group);

    this.roads = buildRoadNetwork(config, this.textures);
    this.rootGroup.add(this.roads.group);

    // Combine hand-authored lots with procedural infill lots to reach 250+ buildings
    const allLots = this.generateInfillLots(config.buildingLots, 260);

    // Generate buildings into 50x50 chunks with LOD
    for (const lot of allLots) {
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

    // Add iconic skyline landmarks & central square monument (and register their colliders before NavGrid)
    this.addLandmarks();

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
    radiusChunks = 5,
    camera?: THREE.Camera
  ): number {
    const { cx: pcx, cz: pcz } = this.getChunkCoords(playerX, playerZ);
    let activeCount = 0;

    if (camera && !this.loadAllChunks) {
      camera.updateMatrixWorld();
      this.projScreenMatrix.multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse
      );
      this.frustum.setFromProjectionMatrix(this.projScreenMatrix);
    }

    for (const chunk of this.chunks.values()) {
      let visible = this.loadAllChunks ||
        (Math.abs(chunk.cx - pcx) <= radiusChunks &&
         Math.abs(chunk.cz - pcz) <= radiusChunks);
      if (visible && camera && !this.loadAllChunks) {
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
    markerGroup.userData.interactMeta = {
      kind: 'poi',
      id: poi.id,
      name: poi.name,
      typeLabel: poi.type.replace(/_/g, ' '),
      district: poi.district,
      poi
    };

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

  private generateInfillLots(
    baseLots: readonly BuildingLotConfig[],
    targetTotal: number
  ): BuildingLotConfig[] {
    const lots: BuildingLotConfig[] = [...baseLots];
    const placed: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }> = baseLots.map((l) => ({
      minX: l.x - l.width * 0.5 - 2.5,
      maxX: l.x + l.width * 0.5 + 2.5,
      minZ: l.z - l.depth * 0.5 - 2.5,
      maxZ: l.z + l.depth * 0.5 + 2.5
    }));

    let attempts = 0;
    let idCounter = 1;
    while (lots.length < targetTotal && attempts < 10000) {
      attempts++;
      const d = this.rng.pick(this.districts);
      const w = d.id === 'working_class' ? this.rng.int(9, 13) : this.rng.int(10, 18);
      const depth = d.id === 'working_class' ? this.rng.int(9, 13) : this.rng.int(10, 16);
      const x = this.rng.range(d.bounds.minX + w, d.bounds.maxX - w);
      const z = this.rng.range(d.bounds.minZ + depth, d.bounds.maxZ - depth);

      // Avoid river, southern bay, railway
      if (Math.abs(z - this.config.river.zCenter) < this.config.river.width * 0.75 + depth * 0.5) continue;
      if (z > 240 - depth * 0.5) continue;
      if (Math.abs(z - 166) < 8 + depth * 0.5) continue;

      const minX = x - w * 0.5;
      const maxX = x + w * 0.5;
      const minZ = z - depth * 0.5;
      const maxZ = z + depth * 0.5;

      // Avoid roads
      const hitsRoad = this.roads.roadBoxes.some(
        (r) => maxX >= r.minX - 1.0 && minX <= r.maxX + 1.0 && maxZ >= r.minZ - 1.0 && minZ <= r.maxZ + 1.0
      );
      if (hitsRoad) continue;

      // Avoid existing buildings
      const hitsBuilding = placed.some(
        (b) => maxX >= b.minX && minX <= b.maxX && maxZ >= b.minZ && minZ <= b.maxZ
      );
      if (hitsBuilding) continue;

      placed.push({ minX: minX - 1.4, maxX: maxX + 1.4, minZ: minZ - 1.4, maxZ: maxZ + 1.4 });
      lots.push({
        id: `infill_${d.id}_${idCounter++}`,
        district: d.id,
        x: Math.round(x),
        z: Math.round(z),
        width: w,
        depth,
        doorSide: this.rng.pick(['south', 'north', 'east', 'west'])
      });
    }

    return lots;
  }

  private addLandmarks(): void {
    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0xb5aa99,
      map: this.textures.stone.map,
      roughness: 0.85
    });
    const spireMat = new THREE.MeshStandardMaterial({ color: 0x3f4f4a, roughness: 0.6, metalness: 0.3 });
    const clockFaceMat = new THREE.MeshBasicMaterial({ color: 0xffe4a3 });
    const siloMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.6, roughness: 0.4 });

    // 1. Downtown Central Square Monument (x=5, z=-4)
    const plaza = new THREE.Group();
    plaza.position.set(5, 0, -4);
    const baseStep = new THREE.Mesh(new THREE.BoxGeometry(8, 0.5, 8), stoneMat);
    baseStep.position.y = 0.25;
    const obelisk = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.3, 8.5, 4), stoneMat);
    obelisk.rotation.y = Math.PI / 4;
    obelisk.position.y = 4.75;
    plaza.add(baseStep, obelisk);
    this.rootGroup.add(plaza);
    this.buildingColliders.push({ id: 'lm_monument', minX: 1, maxX: 9, minY: 0, maxY: 10, minZ: -8, maxZ: 0 });

    // 2. Downtown Clock Tower (x=28, z=-12, height 36)
    const clockTower = new THREE.Group();
    clockTower.position.set(28, 0, -12);
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(6.5, 30, 6.5), stoneMat);
    shaft.position.y = 15;
    shaft.castShadow = true;
    const cap = new THREE.Mesh(new THREE.ConeGeometry(4.8, 7, 4), spireMat);
    cap.rotation.y = Math.PI / 4;
    cap.position.y = 33.5;
    const face = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 6.8, 12), clockFaceMat);
    face.rotation.x = Math.PI / 2;
    face.position.y = 26;
    clockTower.add(shaft, cap, face);
    this.rootGroup.add(clockTower);
    this.buildingColliders.push({ id: 'lm_clock_tower', minX: 24.5, maxX: 31.5, minY: 0, maxY: 36, minZ: -15.5, maxZ: -8.5 });

    // 3. Farmland Twin Grain Silos (x=-120, z=-232)
    for (const offset of [-3.2, 3.2]) {
      const silo = new THREE.Group();
      const sx = -120 + offset;
      const sz = -232;
      const gy = Math.max(0, this.terrain.getHeightAt(sx, sz));
      silo.position.set(sx, gy, sz);
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 18, 14), siloMat);
      cyl.position.y = 9;
      cyl.castShadow = true;
      const dome = new THREE.Mesh(new THREE.SphereGeometry(2.6, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), siloMat);
      dome.position.y = 18;
      silo.add(cyl, dome);
      this.rootGroup.add(silo);
      this.buildingColliders.push({ id: `lm_silo_${offset}`, minX: sx - 2.8, maxX: sx + 2.8, minY: gy, maxY: gy + 21, minZ: sz - 2.8, maxZ: sz + 2.8 });
    }

    // 4. Church Spire on Working-Class / Downtown border (x=-118, z=-30)
    const church = new THREE.Group();
    church.position.set(-118, 0, -30);
    const nave = new THREE.Mesh(new THREE.BoxGeometry(10, 9, 16), stoneMat);
    nave.position.y = 4.5;
    nave.castShadow = true;
    const steeple = new THREE.Mesh(new THREE.BoxGeometry(4, 12, 4), stoneMat);
    steeple.position.set(0, 15, 5);
    const spire = new THREE.Mesh(new THREE.ConeGeometry(2.6, 12, 4), spireMat);
    spire.rotation.y = Math.PI / 4;
    spire.position.set(0, 27, 5);
    church.add(nave, steeple, spire);
    this.rootGroup.add(church);
    this.buildingColliders.push({ id: 'lm_church', minX: -123, maxX: -113, minY: 0, maxY: 33, minZ: -38, maxZ: -22 });

    // 5. Police Precinct Watchtower (x=150, z=-25)
    const policeTower = new THREE.Mesh(new THREE.BoxGeometry(5.5, 24, 5.5), stoneMat);
    policeTower.position.set(150, 12, -25);
    policeTower.castShadow = true;
    this.rootGroup.add(policeTower);
  }
}
