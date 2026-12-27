import type { MapData, TeamMapSection } from "../types";
import type { CounterUtilityItem } from "./wargame";
import { isBlockedBySmoke } from "./wargame";

const MAX_SMOKES = 6;
const MAX_LASERS = 8;

const VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 v_uv;
void main() {
  vec2 p = POS[gl_VertexID];
  v_uv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 outColor;

uniform vec2 u_res;
uniform vec2 u_camUV;          // Camera position in normalized wallHex grid space (0..1)
uniform float u_camAngle;      // Camera yaw in radians
uniform float u_time;
uniform float u_hasMinimap;
uniform vec4 u_uvMap;          // (xMul, xAdd, yMul, yAdd) or world bounds mapping
uniform vec4 u_bounds;         // (minX, maxX, minY, maxY)
uniform int u_smokeCount;
uniform vec4 u_smokes[${MAX_SMOKES}]; // (gridU, gridV, radiusGrid, 1.0)
uniform int u_laserCount;
uniform vec4 u_lasers[${MAX_LASERS}]; // (u0, v0, u1, v1) in grid space
uniform float u_laserBlocked[${MAX_LASERS}]; // 1.0 = smoke-occluded (emerald), 0.0 = lethal (crimson)
uniform sampler2D u_wallTex;   // R = 1.0 solid Riot wallHex, G = 1.0 walkable floor
uniform sampler2D u_miniTex;   // Official Riot tactical minimap PNG!

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

vec2 gridToMinimapUV(vec2 gUV) {
  float wx = mix(u_bounds.x, u_bounds.y, gUV.x);
  float wy = mix(u_bounds.z, u_bounds.w, gUV.y);
  // Official Riot minimap formula: u = wy * xMul + xAdd, v = wx * yMul + yAdd
  return vec2(wy * u_uvMap.x + u_uvMap.y, wx * u_uvMap.z + u_uvMap.w);
}

void main() {
  vec2 ndc = v_uv * 2.0 - 1.0;
  float aspect = u_res.x / u_res.y;
  float fovTan = 0.68;

  // Camera basis in normalized map grid space (X=col, Y=row, Z=height)
  vec3 fwd = vec3(cos(u_camAngle), sin(u_camAngle), 0.0);
  vec3 right = vec3(-sin(u_camAngle), cos(u_camAngle), 0.0);
  vec3 up = vec3(0.0, 0.0, 1.0);

  float wallH = 0.052;
  vec3 ro = vec3(u_camUV, 0.025);
  vec3 rd = normalize(fwd + right * (ndc.x * aspect * fovTan) + up * (ndc.y * fovTan));

  // 1. Raymarch against official Riot wallHex GPU texture (110 steps, smooth sub-cell precision!)
  float maxT = 0.62;
  float bestT = maxT;
  int hitType = 0; // 0=sky, 1=floor, 2=wall
  vec3 hitPos = ro + rd * maxT;

  if (rd.z < -1e-4) {
    float tf = (0.0 - ro.z) / rd.z;
    if (tf > 0.002 && tf < bestT) {
      bestT = tf;
      hitType = 1;
      hitPos = ro + rd * tf;
    }
  }

  float t = 0.004;
  float dt = 0.0042;
  for (int i = 0; i < 120; i++) {
    if (t >= bestT) break;
    vec3 p = ro + rd * t;
    if (p.z < 0.0 || p.z > wallH) {
      t += dt;
      continue;
    }
    if (p.x < 0.01 || p.x > 0.99 || p.y < 0.01 || p.y > 0.99) {
      bestT = t;
      hitType = 2;
      hitPos = p;
      break;
    }
    float wVal = texture(u_wallTex, p.xy).r;
    if (wVal > 0.45) {
      // Binary refine hit edge for crisp architectural corners!
      float lo = t - dt;
      float hi = t;
      for (int b = 0; b < 4; b++) {
        float mid = 0.5 * (lo + hi);
        if (texture(u_wallTex, (ro + rd * mid).xy).r > 0.45) hi = mid;
        else lo = mid;
      }
      bestT = hi;
      hitType = 2;
      hitPos = ro + rd * hi;
      break;
    }
    t += dt;
  }

  // 2. Shade Sky / Textured Riot Floor / Tactical Concrete Corridor Walls
  float fog = exp(-bestT * 3.6);
  vec3 col = mix(vec3(0.03, 0.045, 0.075), vec3(0.08, 0.11, 0.17), clamp(rd.z * 2.2 + 0.3, 0.0, 1.0));

  if (hitType == 1) {
    // Official Riot Minimap PNG projected directly onto the 3D floor!
    vec2 mUV = gridToMinimapUV(hitPos.xy);
    vec3 floorTex = vec3(0.08, 0.10, 0.14);
    if (u_hasMinimap > 0.5 && mUV.x > 0.01 && mUV.x < 0.99 && mUV.y > 0.01 && mUV.y < 0.99) {
      floorTex = texture(u_miniTex, mUV).rgb * 0.72 + vec3(0.03, 0.04, 0.06);
    }
    vec2 grid = abs(fract(hitPos.xy * 40.0 - 0.5) - 0.5) / fwidth(hitPos.xy * 40.0 + 1e-4);
    float line = 1.0 - min(min(grid.x, grid.y), 1.0);
    col = mix(vec3(0.03, 0.04, 0.06), floorTex + vec3(0.08, 0.16, 0.24) * line * 0.35, fog);
  } else if (hitType == 2) {
    // Estimate wall surface normal via central difference on u_wallTex!
    float eps = 0.008;
    float nx = texture(u_wallTex, hitPos.xy + vec2(eps, 0.0)).r - texture(u_wallTex, hitPos.xy - vec2(eps, 0.0)).r;
    float ny = texture(u_wallTex, hitPos.xy + vec2(0.0, eps)).r - texture(u_wallTex, hitPos.xy - vec2(0.0, eps)).r;
    vec2 norm2 = normalize(vec2(-nx, -ny) + vec2(1e-5));
    float keyLight = 0.55 + 0.45 * max(0.0, dot(norm2, normalize(vec2(0.65, 0.75))));

    // Architectural concrete ribs + VALORANT VCT crimson/cyan baseboard & crown LED strip
    float rib = smoothstep(0.82, 0.98, abs(sin((hitPos.x + hitPos.y) * 260.0)));
    float heightFrac = clamp(hitPos.z / wallH, 0.0, 1.0);
    float ao = smoothstep(0.0, 0.18, heightFrac) * smoothstep(1.0, 0.85, heightFrac);
    vec3 wallBase = vec3(0.14, 0.18, 0.25) * keyLight * (0.72 + 0.28 * ao) * (1.0 - rib * 0.22);

    float crown = smoothstep(0.93, 1.0, heightFrac);
    float baseStrip = smoothstep(0.06, 0.0, heightFrac);
    wallBase += vec3(0.22, 0.74, 0.97) * (crown * 0.75 + baseStrip * 0.35);

    col = mix(vec3(0.03, 0.045, 0.075), wallBase, fog);
  }

  // 3. VOLUMETRIC 3D SWIRLING COUNTER-SMOKES & GLOWING 4D OPERATOR LASER BEAMS!
  vec3 volAdd = vec3(0.0);
  float smokeOcc = 0.0;
  const int VSTEPS = 24;
  float vMax = min(bestT, 0.55);
  float vStep = vMax / float(VSTEPS);

  for (int s = 1; s <= VSTEPS; s++) {
    float vt = (float(s) - 0.5) * vStep;
    vec3 vp = ro + rd * vt;
    if (vp.z < 0.0 || vp.z > wallH * 1.1) continue;

    // 3a. Volumetric 3D Operator Lasers (Crimson = Lethal, Emerald = Smoke-Occluded!)
    for (int l = 0; l < ${MAX_LASERS}; l++) {
      if (l >= u_laserCount) break;
      vec4 ls = u_lasers[l];
      vec2 ba = ls.zw - ls.xy;
      float bl2 = max(1e-6, dot(ba, ba));
      float proj = clamp(dot(vp.xy - ls.xy, ba) / bl2, 0.0, 1.0);
      vec2 near = ls.xy + ba * proj;
      float dLaser = length(vec3(vp.xy - near, (vp.z - 0.024) * 1.1));
      if (dLaser < 0.022) {
        vec3 lCol = (u_laserBlocked[l] > 0.5) ? vec3(0.08, 0.95, 0.58) : vec3(1.0, 0.24, 0.38);
        float dash = (u_laserBlocked[l] > 0.5) ? step(0.45, fract(proj * 12.0 - u_time * 1.5)) : 1.0;
        volAdd += lCol * exp(-dLaser * 165.0) * 1.15 * dash * (1.0 - smokeOcc * 0.65);
      }
    }

    // 3b. Animated Swirling Volumetric 3D Omen/Viper Counter-Smoke Spheres!
    for (int k = 0; k < ${MAX_SMOKES}; k++) {
      if (k >= u_smokeCount) break;
      vec4 sm = u_smokes[k];
      vec3 sp = vec3(sm.xy, 0.025);
      float d = length((vp - sp) * vec3(1.0, 1.0, 0.95));
      if (d < sm.z) {
        float edge = 1.0 - smoothstep(sm.z * 0.45, sm.z, d);
        float swirl = 0.62 + 0.38 * noise(vp.xy * 95.0 + vec2(u_time * 0.65, -u_time * 0.45));
        float shell = smoothstep(sm.z * 0.72, sm.z * 0.98, d) * edge;
        float dens = edge * swirl * 0.24;
        vec3 smokeCol = mix(vec3(0.32, 0.14, 0.65), vec3(0.68, 0.45, 1.0), shell * 1.8 + swirl * 0.35);
        col = mix(col, smokeCol, clamp(dens, 0.0, 0.85));
        smokeOcc = min(1.0, smokeOcc + dens * 1.3);
      }
    }
  }

  col += volAdd;

  // Filmic tone-map + subtle HUD vignette
  col = col / (col + vec3(0.65));
  float vig = 1.0 - dot(ndc * 0.38, ndc * 0.38);
  col *= clamp(vig, 0.55, 1.0);
  outColor = vec4(col, 1.0);
}
`;

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    console.error("VectorScout WebGL2 POV shader error:", gl.getShaderInfoLog(s));
    gl.deleteShader(s);
    return null;
  }
  return s;
}

function decodeHexBit(hexRow: string, col: number): boolean {
  const nibbleFromRight = Math.floor(col / 4);
  const bitInNibble = col % 4;
  const charIdx = hexRow.length - 1 - nibbleFromRight;
  if (charIdx < 0 || charIdx >= hexRow.length) return false;
  return ((parseInt(hexRow[charIdx], 16) >> bitInNibble) & 1) === 1;
}

export class WebGLMapPovRenderer {
  public readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private prog: WebGLProgram | null = null;
  private wallTex: WebGLTexture | null = null;
  private miniTex: WebGLTexture | null = null;
  private loadedMapKey = "";
  private loadedMiniSrc = "";
  private smokeBuf = new Float32Array(MAX_SMOKES * 4);
  private laserBuf = new Float32Array(MAX_LASERS * 4);
  private laserBlk = new Float32Array(MAX_LASERS);
  private loc: Record<string, WebGLUniformLocation | null> = {};

  constructor(width = 640, height = 640) {
    this.canvas = document.createElement("canvas");
    this.canvas.width = width;
    this.canvas.height = height;
    this.init();
  }

  public isReady(): boolean {
    return Boolean(this.gl && this.prog && this.wallTex);
  }

  private init(): void {
    const gl = this.canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false });
    if (!gl) return;
    const vs = compile(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) return;
    const prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;

    this.gl = gl;
    this.prog = prog;
    this.wallTex = gl.createTexture();
    this.miniTex = gl.createTexture();

    const names = [
      "u_res", "u_camUV", "u_camAngle", "u_time", "u_hasMinimap",
      "u_uvMap", "u_bounds", "u_smokeCount", "u_smokes",
      "u_laserCount", "u_lasers", "u_laserBlocked", "u_wallTex", "u_miniTex",
    ];
    for (const n of names) this.loc[n] = gl.getUniformLocation(prog, n);
  }

  private syncMapTextures(mapData: MapData, minimapImg: HTMLImageElement | null): void {
    const gl = this.gl;
    if (!gl || !this.wallTex || !this.miniTex) return;

    if (this.loadedMapKey !== mapData.map) {
      this.loadedMapKey = mapData.map;
      const g = mapData.gridSize;
      const rgba = new Uint8Array(g * g * 4);
      for (let r = 0; r < g; r++) {
        const wRow = mapData.wallHex[r] || "";
        const kRow = mapData.walkableHex[r] || "";
        for (let c = 0; c < g; c++) {
          const o = (r * g + c) * 4;
          rgba[o] = decodeHexBit(wRow, c) ? 255 : 0;
          rgba[o + 1] = decodeHexBit(kRow, c) ? 255 : 0;
          rgba[o + 3] = 255;
        }
      }
      gl.bindTexture(gl.TEXTURE_2D, this.wallTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, g, g, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    }

    if (minimapImg && minimapImg.complete && minimapImg.naturalWidth > 0 && this.loadedMiniSrc !== minimapImg.src) {
      this.loadedMiniSrc = minimapImg.src;
      gl.bindTexture(gl.TEXTURE_2D, this.miniTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, minimapImg);
    }
  }

  public render(params: {
    mapData: MapData;
    mapSection: TeamMapSection;
    minimapImg: HTMLImageElement | null;
    camWorldX: number;
    camWorldY: number;
    camAngle: number;
    timeSec: number;
    counterUtil: CounterUtilityItem[];
  }): boolean {
    const gl = this.gl;
    if (!gl || !this.prog || !this.wallTex || !this.miniTex) return false;
    this.syncMapTextures(params.mapData, params.minimapImg);

    const { minX, maxX, minY, maxY } = params.mapData.bounds;
    const spanX = Math.max(1, maxX - minX);
    const spanY = Math.max(1, maxY - minY);
    const toGridU = (wx: number) => (wx - minX) / spanX;
    const toGridV = (wy: number) => (wy - minY) / spanY;

    const smokes = params.counterUtil.filter((u) => u.kind === "smoke").slice(0, MAX_SMOKES);
    for (let i = 0; i < smokes.length; i++) {
      this.smokeBuf[i * 4] = toGridU(smokes[i].x);
      this.smokeBuf[i * 4 + 1] = toGridV(smokes[i].y);
      this.smokeBuf[i * 4 + 2] = Math.max(0.025, smokes[i].radiusWorld / spanX);
      this.smokeBuf[i * 4 + 3] = 1.0;
    }

    const opSls = (params.mapSection.weapons.defender?.operator?.sightlines || []).slice(0, MAX_LASERS);
    for (let i = 0; i < opSls.length; i++) {
      const sl = opSls[i];
      this.laserBuf[i * 4] = toGridU(sl.sx);
      this.laserBuf[i * 4 + 1] = toGridV(sl.sy);
      this.laserBuf[i * 4 + 2] = toGridU(sl.vx);
      this.laserBuf[i * 4 + 3] = toGridV(sl.vy);
      this.laserBlk[i] = isBlockedBySmoke(sl.sx, sl.sy, sl.vx, sl.vy, smokes) ? 1.0 : 0.0;
    }

    const mm = params.mapData.landmarks.minimap;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.prog);
    gl.uniform2f(this.loc.u_res, this.canvas.width, this.canvas.height);
    gl.uniform2f(this.loc.u_camUV, toGridU(params.camWorldX), toGridV(params.camWorldY));
    gl.uniform1f(this.loc.u_camAngle, params.camAngle);
    gl.uniform1f(this.loc.u_time, params.timeSec);
    gl.uniform1f(this.loc.u_hasMinimap, this.loadedMiniSrc ? 1.0 : 0.0);
    gl.uniform4f(
      this.loc.u_uvMap,
      mm?.xMultiplier ?? 0,
      mm?.xScalarToAdd ?? 0,
      mm?.yMultiplier ?? 0,
      mm?.yScalarToAdd ?? 0
    );
    gl.uniform4f(this.loc.u_bounds, minX, maxX, minY, maxY);
    gl.uniform1i(this.loc.u_smokeCount, smokes.length);
    gl.uniform4fv(this.loc.u_smokes, this.smokeBuf);
    gl.uniform1i(this.loc.u_laserCount, opSls.length);
    gl.uniform4fv(this.loc.u_lasers, this.laserBuf);
    gl.uniform1fv(this.loc.u_laserBlocked, this.laserBlk);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.wallTex);
    gl.uniform1i(this.loc.u_wallTex, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.miniTex);
    gl.uniform1i(this.loc.u_miniTex, 1);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }
}
