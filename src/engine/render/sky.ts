import * as THREE from 'three';

export interface SkyOptions {
  zenith: string;
  horizon: string;
  ground: string;
  /** Sun direction as [azimuth deg, elevation deg]. */
  sun: [number, number];
  sunColor: string;
  /** HDR brightness of the sun disc. Bright suns give crisp reflections and strong IBL. */
  sunIntensity: number;
  sunSize: number;
}

export const defaultSky: SkyOptions = {
  zenith: '#2d5fa8',
  horizon: '#c9d8e6',
  ground: '#4a463f',
  sun: [40, 35],
  sunColor: '#fff1d6',
  sunIntensity: 40,
  sunSize: 0.03,
};

export function sunDirection(o: Partial<SkyOptions> = {}): THREE.Vector3 {
  const [az, el] = o.sun ?? defaultSky.sun;
  const a = THREE.MathUtils.degToRad(az), e = THREE.MathUtils.degToRad(el);
  return new THREE.Vector3(Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a));
}

/**
 * A procedural HDR sky (gradient plus sun disc) as a tiny scene, so PMREM can turn it into image-based
 * lighting with no download. Pass an .hdr URL as the environment instead for captured lighting.
 */
export function makeSkyScene(opts: Partial<SkyOptions> = {}): THREE.Scene {
  const o = { ...defaultSky, ...opts };
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      zenith: { value: new THREE.Color(o.zenith) },
      horizon: { value: new THREE.Color(o.horizon) },
      ground: { value: new THREE.Color(o.ground) },
      sunDir: { value: sunDirection(o) },
      sunColor: { value: new THREE.Color(o.sunColor).multiplyScalar(o.sunIntensity) },
      sunSize: { value: o.sunSize },
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform vec3 zenith, horizon, ground, sunDir, sunColor; uniform float sunSize; varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir); float y = d.y;
        vec3 sky = mix(horizon, zenith, pow(clamp(y, 0.0, 1.0), 0.55));
        vec3 col = y > 0.0 ? sky : mix(horizon * 0.6, ground, clamp(-y * 4.0, 0.0, 1.0));
        float s = dot(d, normalize(sunDir));
        col += sunColor * smoothstep(1.0 - sunSize * 0.02, 1.0 - sunSize * 0.01, s);
        col += sunColor * 0.012 * pow(max(s, 0.0), 64.0);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), mat));
  return s;
}
