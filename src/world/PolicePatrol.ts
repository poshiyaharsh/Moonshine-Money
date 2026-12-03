import * as THREE from 'three';
import type { NavGrid } from './NavGrid';
import type { DistrictId, Vec2 } from './types';

export interface PatrolAgent {
  id: string;
  districtId: DistrictId;
  loop: Vec2[];
  waypointIndex: number;
  speed: number;
  mesh: THREE.Group;
  position: THREE.Vector3;
}

/**
 * Builds closed police patrol waypoint loops on the NavGrid for specified districts
 * and animates beat cops along those loops with an F1 debug visualization.
 */
export class PolicePatrolManager {
  public readonly group = new THREE.Group();
  public readonly agents: PatrolAgent[] = [];
  private readonly loops: Array<{ districtId: DistrictId; points: Vec2[] }> = [];

  /**
   * Computes NavGrid A* loops from district patrol waypoints and spawns patrol officers.
   */
  constructor(
    navGrid: NavGrid,
    districtIds: readonly DistrictId[],
    private readonly getHeightAt: (x: number, z: number) => number
  ) {
    this.group.name = 'PolicePatrols';

    const coatMat = new THREE.MeshStandardMaterial({ color: 0x1e3254, roughness: 0.85 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xd9b391, roughness: 0.8 });
    const badgeMat = new THREE.MeshStandardMaterial({ color: 0xe6c15a, metalness: 0.7, roughness: 0.3 });

    for (const districtId of districtIds) {
      const rawRoutes = navGrid.getPatrolRoutes(districtId);
      rawRoutes.forEach((waypoints, rIdx) => {
        if (waypoints.length < 2) return;
        const loop: Vec2[] = [];

        for (let i = 0; i < waypoints.length; i++) {
          const from = waypoints[i];
          const to = waypoints[(i + 1) % waypoints.length];
          const segment = navGrid.findPath(from, to);
          if (segment.length > 0) {
            // Downsample dense 1-unit grid steps to clean waypoints every 4 cells
            for (let s = 0; s < segment.length; s += 4) {
              loop.push(segment[s]);
            }
          } else {
            loop.push(from);
          }
        }

        if (loop.length < 2) return;
        this.loops.push({ districtId, points: loop });

        const officer = this.createOfficerMesh(coatMat, skinMat, badgeMat);
        const start = loop[0];
        const y = Math.max(0, this.getHeightAt(start.x, start.z));
        officer.position.set(start.x, y, start.z);
        this.group.add(officer);

        this.agents.push({
          id: `cop_${districtId}_${rIdx}`,
          districtId,
          loop,
          waypointIndex: 1 % loop.length,
          speed: 3.2,
          mesh: officer,
          position: officer.position
        });
      });
    }
  }

  /**
   * Advances all patrol officers along their closed NavGrid waypoint loops.
   */
  update(dt: number): void {
    for (const agent of this.agents) {
      const target = agent.loop[agent.waypointIndex];
      const dx = target.x - agent.position.x;
      const dz = target.z - agent.position.z;
      const dist = Math.hypot(dx, dz);

      if (dist < 0.4) {
        agent.waypointIndex = (agent.waypointIndex + 1) % agent.loop.length;
        continue;
      }

      const step = Math.min(dist, agent.speed * dt);
      agent.position.x += (dx / dist) * step;
      agent.position.z += (dz / dist) * step;
      agent.position.y = Math.max(0, this.getHeightAt(agent.position.x, agent.position.z));
      agent.mesh.rotation.y = Math.atan2(dx, dz);
    }
  }

  /**
   * Creates a debug line-loop overlay showing all patrol routes and waypoints (toggled with F1).
   */
  createDebugOverlay(): THREE.Group {
    const debugGroup = new THREE.Group();
    debugGroup.name = 'PolicePatrolDebug';

    for (const route of this.loops) {
      const color = route.districtId === 'downtown' ? 0x3b82f6 : 0x38bdf8;
      const mat = new THREE.LineBasicMaterial({ color });
      const pts = route.points.map(
        (p) => new THREE.Vector3(p.x, Math.max(0, this.getHeightAt(p.x, p.z)) + 0.6, p.z)
      );
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const lineLoop = new THREE.LineLoop(geo, mat);
      debugGroup.add(lineLoop);

      const nodeMat = new THREE.PointsMaterial({ color: 0x93c5fd, size: 0.65 });
      debugGroup.add(new THREE.Points(geo, nodeMat));
    }

    return debugGroup;
  }

  private createOfficerMesh(
    coatMat: THREE.Material,
    skinMat: THREE.Material,
    badgeMat: THREE.Material
  ): THREE.Group {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.15, 0.38), coatMat);
    body.position.y = 0.85;
    body.castShadow = true;

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, 0.36), skinMat);
    head.position.y = 1.62;

    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.14, 8), coatMat);
    cap.position.y = 1.85;

    const badge = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.06), badgeMat);
    badge.position.set(0.14, 1.15, 0.2);

    g.add(body, head, cap, badge);
    return g;
  }
}
