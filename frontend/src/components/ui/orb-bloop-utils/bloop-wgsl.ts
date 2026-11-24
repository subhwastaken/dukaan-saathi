/**
 * WGSL Shader for OrbBloop fluid metaball rendering.
 */
export const BLOOP_WGSL = /* wgsl */ `
struct Uniforms {
  time: f32,
  micLevel: f32,
  stateListen: f32,
  listenTimestamp: f32,
  stateThink: f32,
  thinkTimestamp: f32,
  stateSpeak: f32,
  speakTimestamp: f32,
  avgMag: vec4<f32>,
  cumulativeAudio: vec4<f32>,
  viewport: vec2<f32>,
  watercolorStrength: f32,
  watercolorAnimated: f32,
  bloopColorMain: vec4<f32>,
  bloopColorLow: vec4<f32>,
  bloopColorMid: vec4<f32>,
  bloopColorHigh: vec4<f32>,
};

@group(0) @binding(0) var<uniform> ubo: Uniforms;

struct VertexOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vertex_index: u32) -> VertexOutput {
  var out: VertexOutput;
  let pos = array<vec2<f32>, 4>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 1.0, -1.0),
    vec2<f32>(-1.0,  1.0),
    vec2<f32>( 1.0,  1.0)
  );
  let uv = array<vec2<f32>, 4>(
    vec2<f32>(0.0, 1.0),
    vec2<f32>(1.0, 1.0),
    vec2<f32>(0.0, 0.0),
    vec2<f32>(1.0, 0.0)
  );
  let p = pos[vertex_index];
  out.position = vec4<f32>(p.x, p.y, 0.0, 1.0);
  out.uv = uv[vertex_index];
  return out;
}

// Simplex-style 2D noise helpers
fn hash(p: vec2<f32>) -> f32 {
  return fract(sin(dot(p, vec2<f32>(127.1, 311.7))) * 43758.5453123);
}

fn noise(p: vec2<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i + vec2<f32>(0.0, 0.0)), hash(i + vec2<f32>(1.0, 0.0)), u.x),
    mix(hash(i + vec2<f32>(0.0, 1.0)), hash(i + vec2<f32>(1.0, 1.0)), u.x),
    u.y
  );
}

fn fbm(p: vec2<f32>) -> f32 {
  var v = 0.0;
  var a = 0.5;
  var shift = vec2<f32>(100.0);
  var pos = p;
  for (var i = 0; i < 4; i++) {
    v += a * noise(pos);
    pos = pos * 2.0 + shift;
    a *= 0.5;
  }
  return v;
}

@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
  // Center coordinates to [-1, 1]
  let p = (in.uv - 0.5) * 2.0;
  let dist = length(p);

  // Audio & State reactivity
  let pulse = ubo.micLevel * 0.45;
  let speed = mix(1.0, 2.5, ubo.stateSpeak) + (ubo.stateThink * 1.8);
  let t = ubo.time * speed;

  // Fluid noise deformation
  let angle = atan2(p.y, p.x);
  let n1 = fbm(p * 2.2 + vec2<f32>(cos(t * 0.5), sin(t * 0.5)));
  let n2 = sin(angle * 5.0 + t * 2.0) * (0.05 + pulse * 0.12);
  let r = 0.65 + (n1 - 0.5) * 0.35 + n2 + pulse * 0.2;

  // Soft edge / glow calculation
  let edge = smoothstep(r + 0.15, r - 0.2, dist);
  let glow = exp(-dist * 2.2) * (0.4 + pulse * 0.6);

  // Dynamic state color palette interpolation
  var baseColor = ubo.bloopColorMain.rgb;
  if (ubo.stateListen > 0.5) {
    baseColor = mix(baseColor, ubo.bloopColorHigh.rgb, 0.6);
  } else if (ubo.stateThink > 0.5) {
    baseColor = mix(baseColor, ubo.bloopColorMid.rgb, 0.8);
  } else if (ubo.stateSpeak > 0.5) {
    baseColor = mix(baseColor, ubo.bloopColorLow.rgb, 0.4 + sin(t * 4.0) * 0.3);
  }

  let finalColor = mix(baseColor, ubo.bloopColorHigh.rgb, clamp(n1, 0.0, 1.0));
  let alpha = clamp(edge * 0.95 + glow * 0.55, 0.0, 1.0);

  return vec4<f32>(finalColor * alpha, alpha);
}
`;
