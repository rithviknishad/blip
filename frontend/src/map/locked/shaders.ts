/** Rectangles for each state. The biggest ones first, so the rest are specks. */
export const MOST = 64;
/** Cells that wait for their detail. */
export const MOST_ASKED = 40;

/**
 * One sheet over the ground around the middle of the view. Everything is counted
 * in cells of the grid, from the middle or from a cell near it: a position on
 * the whole Earth has not enough digits for a street.
 */
export const VERTEX = `#version 300 es
precision highp float;
uniform mat4 u_matrix;
uniform float u_reach;
in vec2 a_corner;
out vec2 v_from;
void main() {
  v_from = a_corner * u_reach;
  gl_Position = u_matrix * vec4(v_from, 0.0, 1.0);
}`;

export const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
in vec2 v_from;
out vec4 o_colour;

// Each frame.
uniform vec2 u_middle;   // of the view, from u_base
uniform vec2 u_base;     // a cell near it
uniform float u_pixel;   // one pixel at the middle, in cells
uniform float u_raster;  // survey marks for each cell
uniform float u_between; // from one raster to the next finer one, 0 to 1
uniform float u_height;  // of the screen, in cells
uniform float u_change;  // from what was unlocked to what is, 0 to 1
uniform float u_pulse;   // 0 to 1
uniform float u_density; // of the mist, 0 to 1

// Only when areas change. A rectangle is its middle and half its size.
uniform vec4 u_now[${MOST}];
uniform vec4 u_before[${MOST}];
uniform vec4 u_asked[${MOST_ASKED}];
uniform ivec3 u_counts;

// Only when the look changes.
uniform vec3 u_mist;
uniform vec3 u_light;
uniform vec3 u_marks;
uniform vec3 u_far;
uniform sampler2D u_clouds;

const float WORLD = 1024.0;
const float POLE = 72.0;   // cells
const float EDGE = 110.0;  // pixels, all of them inside the unlocked ground
const float GLOW = 60.0;   // pixels, outside of it

/** How far a spot is inside each pair of sides. Less than 0 is outside. */
vec2 inside(vec4 r, vec2 at) {
  vec2 d = at - (r.xy - u_base);
  d.x -= WORLD * round(d.x / WORLD); // the map repeats to the left and right
  return r.zw - abs(d);
}

/** x: how open the ground is. y: how far it is to the nearest open ground. */
vec2 opening(vec4 r, vec2 at, float ragged, vec2 so_far) {
  vec2 d = inside(r, at);
  float edge = min(EDGE * u_pixel, 0.85 * min(r.z, r.w));
  vec2 open = smoothstep(vec2(ragged * 0.4 * edge), vec2((0.55 + ragged * 0.45) * edge), d);
  return vec2(max(so_far.x, open.x * open.y), min(so_far.y, length(min(d, 0.0))));
}

float line(float d, float unit) {
  return 1.0 - smoothstep(0.35 * unit, 1.15 * unit, abs(d));
}

void main() {
  vec2 at = v_from + u_middle;
  vec2 fine = at * u_raster * 2.0;

  // Clouds keep their size on the screen, and still lie on the ground.
  vec2 drift = at * u_raster * 0.125;
  float big = mix(texture(u_clouds, drift).r, texture(u_clouds, drift * 2.0).r, u_between);
  float small = mix(texture(u_clouds, drift * 4.0).g, texture(u_clouds, drift * 8.0).g, u_between);
  float cloud = big * 0.7 + small * 0.3;

  vec2 now = vec2(0.0, 1e6);
  for (int i = 0; i < u_counts.x; i++) now = opening(u_now[i], at, cloud, now);
  now.y = exp2(-now.y / (GLOW * u_pixel)); // from here on: how light it is
  if (u_change < 1.0) {
    vec2 before = vec2(0.0, 1e6);
    for (int i = 0; i < u_counts.y; i++) before = opening(u_before[i], at, cloud, before);
    before.y = exp2(-before.y / (GLOW * u_pixel));
    // Thin mist goes first, and what is left breaks up into patches.
    now = mix(before, now, smoothstep(cloud * 0.6, cloud * 0.6 + 0.4, u_change));
  }
  float open = now.x;
  float light = now.y * (1.0 - open);

  float asked = 0.0;
  for (int i = 0; i < u_counts.z; i++) {
    vec2 d = inside(u_asked[i], at) / (u_asked[i].zw * 0.35);
    asked = max(asked, smoothstep(0.0, 1.0, d.x) * smoothstep(0.0, 1.0, d.y));
  }

  vec3 colour = u_mist * (0.78 + 0.44 * cloud);
  float cover = u_density + 0.2 * (cloud - 0.5);
  cover *= 1.0 - 0.28 * asked * u_pulse;

  // Survey marks: a small cross at each point of a raster. A finer raster comes
  // in between the marks that are there already.
  vec2 unit = fwidth(fine);
  float dense = max(unit.x, unit.y);
  vec2 id = round(fine);
  vec2 d = fine - id;
  float size = 5.0 * u_pixel * u_raster * 2.0;
  float plus = max(
    line(d.x, unit.x) * step(abs(d.y), size),
    line(d.y, unit.y) * step(abs(d.x), size));
  float is_coarse = step(abs(mod(id.x, 2.0)) + abs(mod(id.y, 2.0)), 0.5);
  float marks = plus * mix(u_between, 1.0, is_coarse) * (1.0 - smoothstep(0.05, 0.16, dense)) * 0.5;

  // The border of each area that could be unlocked.
  vec2 cell = fwidth(at);
  vec2 border = at - round(at);
  float frame = max(line(border.x, cell.x), line(border.y, cell.y));
  marks = max(marks, frame * 0.3 * (1.0 - smoothstep(0.008, 0.016, max(cell.x, cell.y))));
  colour = mix(colour, u_marks, marks);

  float alpha = clamp(cover, 0.0, 1.0) * (1.0 - open);
  vec4 result = vec4(colour * alpha, alpha);
  // Light is added, not painted: it shines through the mist.
  result.rgb += u_light * (light * light * light + asked * (0.25 + 0.6 * u_pulse));

  // The ground ends in the colour of the horizon, not in a line.
  // Past the poles there is no map at all, so the haze is full there.
  float far = smoothstep(3.0, 22.0, length(v_from) / u_height);
  float north = at.y + u_base.y;
  far = max(far, 1.0 - smoothstep(0.0, POLE, min(north, WORLD - north)));
  result = mix(result, vec4(u_far, 1.0), far);

  // Finer than the steps of the screen, or a dark gradient shows bands.
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  o_colour = result + vec4(vec3((grain - 0.5) / 255.0), 0.0) * result.a;
}`;
