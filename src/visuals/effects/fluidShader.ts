// A small caustic field runs only on the note silhouettes. Warp the
// material, not the contour: the contact edge and pitch label stay stable.
export const fluidFilm = `
uniform float seconds;
uniform float amount;

half4 main(float2 xy) {
  float2 p = xy * float2(0.32, 0.081);
  float tide = sin(p.y + seconds * 1.7 + 0.43 * sin(p.x - seconds));
  float swell = sin(p.x + amount * (1.7 * tide + cos(p.y * 0.7 - seconds)));
  float film = sin(1.8 * p.y - seconds * 2.2 + 2.4 * swell + tide);
  float glint = 1.0 - smoothstep(0.01, 0.26, abs(film - 0.4 * tide));
  float3 hue = mix(float3(0.29, 0.37, 0.97), float3(0.32, 1.0, 0.91), 0.5 + 0.5 * swell);
  float a = amount * (0.36 + 0.32 * glint);
  return half4(mix(hue, float3(1.0), glint) * a, a);
}`;
