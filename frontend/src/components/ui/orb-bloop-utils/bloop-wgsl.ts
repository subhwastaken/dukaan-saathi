import { prepareShader } from "@vgpu/wgsl/prepare";

const RAW_BLOOP_WGSL = /* wgsl */ `
struct Ubo {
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

@group(0) @binding(0) var<uniform> ubo: Ubo;

fn hash21(p: vec2<f32>) -> f32 {
  let h = dot(p, vec2<f32>(127.1, 311.7));
  return fract(sin(h) * 43758.5453123);
}

fn vnoise(p: vec2<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let a = hash21(i + vec2<f32>(0.0, 0.0));
  let b = hash21(i + vec2<f32>(1.0, 0.0));
  let c = hash21(i + vec2<f32>(0.0, 1.0));
  let d = hash21(i + vec2<f32>(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

fn fbm(p_in: vec2<f32>) -> f32 {
  var p = p_in;
  var value = 0.0;
  var amp = 0.5;
  let rot = mat2x2<f32>(0.8, 0.6, -0.6, 0.8);
  for (var i = 0; i < 5; i = i + 1) {
    value = value + amp * vnoise(p);
    p = rot * p * 2.03 + vec2<f32>(1.7, 9.2);
    amp = amp * 0.5;
  }
  return value;
}

@fragment
fn fs_main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  // Centered coordinates in [-1, 1]
  let p = (uv - vec2<f32>(0.5, 0.5)) * 2.0;
  let dist = length(p);

  // Audio-reactive breathing radius and surface ripple
  let audioBoost = clamp(ubo.micLevel * 0.95 + ubo.avgMag.x * 0.65, 0.0, 1.0);
  let angle = atan2(p.y, p.x);
  let voiceRipple = (sin(angle * 3.0 + ubo.time * 5.0) * 0.5 + cos(angle * 5.0 - ubo.time * 4.0) * 0.5) * audioBoost * 0.055;
  let breath = sin(ubo.time * (1.8 + ubo.stateSpeak * 2.5 + ubo.stateListen * 1.6)) * 0.015;
  let radius = 0.84 + breath + audioBoost * 0.11 + voiceRipple;

  // Crisp anti-aliased sphere mask like ChatGPT voice orb
  let circleMask = 1.0 - smoothstep(radius - 0.018, radius + 0.005, dist);
  if (circleMask <= 0.001) {
    return vec4<f32>(0.0, 0.0, 0.0, 0.0);
  }

  // Domain-warped watercolor cloud flow inside the sphere
  let speed = 0.35 + ubo.stateListen * 0.45 + ubo.stateSpeak * 0.85 + ubo.stateThink * 0.55;
  let t = ubo.time * speed + ubo.cumulativeAudio.x * 0.28;

  let q = vec2<f32>(
    fbm(p * 1.65 + vec2<f32>(t * 0.45, -t * 0.32)),
    fbm(p * 1.65 + vec2<f32>(-t * 0.38 + 5.2, t * 0.41 + 1.3))
  );

  let warpAmt = 0.75 + ubo.watercolorStrength * 0.65 + audioBoost * 1.35;
  let cloud = fbm(p * 1.9 + q * warpAmt + vec2<f32>(0.0, -t * 0.55));
  let plume = fbm(p * 2.6 - q * 0.5 + vec2<f32>(t * 0.2, -t * 0.7));

  // Vertical sky gradient: bright luminous white/sky clouds at top, rich cobalt blue at bottom
  let topFactor = clamp(1.0 - uv.y * 1.18, 0.0, 1.0);
  let topCloud = smoothstep(0.22, 0.85, topFactor + (cloud - 0.42) * 0.75);

  var col = mix(ubo.bloopColorLow.rgb, ubo.bloopColorMain.rgb, clamp(cloud * 1.35, 0.0, 1.0));
  col = mix(col, ubo.bloopColorMid.rgb, smoothstep(0.35, 0.78, plume) * 0.65);
  col = mix(col, ubo.bloopColorHigh.rgb, smoothstep(0.3, 0.85, topCloud));

  // Luminous soft white cloud highlight near the top crest
  let whiteHighlight = smoothstep(0.55, 0.96, topFactor + (plume - 0.35) * 0.65);
  col = mix(col, vec3<f32>(0.97, 0.99, 1.0), whiteHighlight * 0.92);

  // Subtle audio-reactive inner brightening when speaking or listening
  let energy = (ubo.stateSpeak * 0.18 + ubo.stateListen * 0.10) * (0.4 + audioBoost * 1.4);
  col = clamp(col + ubo.bloopColorHigh.rgb * energy * (1.0 - dist * 0.6), vec3<f32>(0.0), vec3<f32>(1.0));

  // Soft spherical depth shading near lower rim
  let rimShade = smoothstep(0.45, 0.95, dist) * (1.0 - topFactor) * 0.18;
  col = col * (1.0 - rimShade);

  return vec4<f32>(col * circleMask, circleMask);
}
`;

export const BLOOP_WGSL = prepareShader(RAW_BLOOP_WGSL, "bloop-wgsl.wgsl");
