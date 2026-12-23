export const CLOUD_FRAGMENT = `#version 300 es
precision highp float;
in vec3 vCol; in float vA; out vec4 o;
void main() { float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0) discard; float a = exp(-r * r * 7.0) * vA; o = vec4(vCol * a, a); }`;
