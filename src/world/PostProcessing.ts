import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

export type GraphicsQuality = 'Low' | 'Medium' | 'High';

const ProhibitionGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uSepia: { value: 0.22 },
    uGrain: { value: 0.045 },
    uVignette: { value: 0.38 }
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uSepia;
    uniform float uGrain;
    uniform float uVignette;
    varying vec2 vUv;

    float rand(vec2 co) {
      return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = tex.rgb;

      // Mild 1920s sepia grade
      vec3 sepiaCol = vec3(
        dot(col, vec3(0.393, 0.769, 0.189)),
        dot(col, vec3(0.349, 0.686, 0.168)),
        dot(col, vec3(0.272, 0.534, 0.131))
      );
      col = mix(col, sepiaCol, uSepia);

      // Subtle film grain
      float n = (rand(vUv + fract(uTime)) - 0.5) * uGrain;
      col += n;

      // Soft vignette
      float dist = distance(vUv, vec2(0.5));
      col *= smoothstep(0.88, 0.88 - uVignette, dist);

      gl_FragColor = vec4(col, tex.a);
    }
  `
};

/**
 * Manages EffectComposer post-processing (Bloom, Sepia, Vignette, Film Grain)
 * with Low / Medium / High quality presets for 60 FPS scaling.
 */
export class PostProcessingPipeline {
  private readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly bloomPass: UnrealBloomPass;
  private readonly gradePass: ShaderPass;
  private quality: GraphicsQuality = 'High';

  /**
   * Initializes EffectComposer passes for the given renderer, scene, and camera.
   */
  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera
  ) {
    this.composer = new EffectComposer(renderer);
    this.renderPass = new RenderPass(scene, camera);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.38, // subtle bloom strength
      0.55,
      0.78
    );
    this.gradePass = new ShaderPass(ProhibitionGradeShader);

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.gradePass);
  }

  /**
   * Cycles quality preset: High -> Medium -> Low -> High.
   */
  cycleQuality(): GraphicsQuality {
    if (this.quality === 'High') this.setQuality('Medium');
    else if (this.quality === 'Medium') this.setQuality('Low');
    else this.setQuality('High');
    return this.quality;
  }

  /**
   * Applies a graphics quality preset.
   */
  setQuality(q: GraphicsQuality): void {
    this.quality = q;
    this.bloomPass.enabled = q === 'High';
    this.renderer.shadowMap.enabled = q !== 'Low';
  }

  /**
   * Returns the active quality preset.
   */
  getQuality(): GraphicsQuality {
    return this.quality;
  }

  /**
   * Resizes composer targets when the viewport resizes.
   */
  resize(width: number, height: number): void {
    this.composer.setSize(width, height);
    this.bloomPass.setSize(width, height);
  }

  /**
   * Renders the given scene using either direct rendering (Low) or EffectComposer (Medium/High).
   */
  render(scene: THREE.Scene, camera: THREE.Camera, timeSeconds: number): void {
    if (this.quality === 'Low') {
      this.renderer.render(scene, camera);
      return;
    }
    this.renderPass.scene = scene;
    this.renderPass.camera = camera;
    this.gradePass.uniforms.uTime.value = timeSeconds;
    this.composer.render();
  }
}
