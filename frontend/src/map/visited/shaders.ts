import { SIDE } from "@/map/visited/cells";
import { BORDER, PICTURE } from "@/map/visited/levels";

/** One tile of visited ground, counted in areas from the middle of the view. */
export const VERTEX = `#version 300 es
precision highp float;
uniform mat4 u_matrix;
uniform vec3 u_tile;  // its corner, and how wide it is
uniform vec3 u_part;  // the same in dots of the rougher picture
in vec2 a_corner;
out vec2 v_fine;
out vec2 v_rough;
void main() {
  v_fine = a_corner * ${SIDE}.0;
  v_rough = u_part.xy + a_corner * u_part.z;
  gl_Position = u_matrix * vec4(u_tile.xy + a_corner * u_tile.z, 0.0, 1.0);
}`;

export const FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_fine;
in vec2 v_rough;
out vec4 o_colour;
uniform sampler2D u_fine;   // red is now, green is before
uniform sampler2D u_rough;  // the same, with dots twice as wide
uniform float u_between;    // from the one to the other, 0 to 1
uniform float u_change;     // from before to now, 0 to 1
uniform vec3 u_colour;
uniform float u_strength;
uniform float u_light;      // 1 adds light, 0 covers what is below

/** Round and soft: a cubic B-spline, in four reads between the dots. */
vec2 soft(sampler2D dots, vec2 at) {
  at -= 0.5;
  vec2 f = fract(at);
  at -= f;
  vec2 g = 1.0 - f;
  vec2 w0 = g * g * g / 6.0;
  vec2 w1 = (4.0 + 3.0 * f * f * (f - 2.0)) / 6.0;
  vec2 w3 = f * f * f / 6.0;
  vec2 low = w0 + w1;
  vec2 high = 1.0 - low;
  vec2 a = (at - 0.5 + w1 / low + ${BORDER}.0) / ${PICTURE}.0;
  vec2 b = (at + 1.5 + w3 / high + ${BORDER}.0) / ${PICTURE}.0;
  return low.y * (low.x * texture(dots, a).rg + high.x * texture(dots, vec2(b.x, a.y)).rg)
    + high.y * (low.x * texture(dots, vec2(a.x, b.y)).rg + high.x * texture(dots, b).rg);
}

void main() {
  vec2 known = mix(soft(u_fine, v_fine), soft(u_rough, v_rough), u_between);
  float glow = smoothstep(0.06, 0.62, mix(known.g, known.r, u_change));
  // Finer than the steps of the screen, or a soft edge shows bands.
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float alpha = max(0.0, glow * u_strength + (grain - 0.5) / 255.0 * step(0.001, glow));
  o_colour = vec4(u_colour * alpha, alpha * (1.0 - u_light));
}`;
