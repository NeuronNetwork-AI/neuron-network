export const BOX_FRAGMENT = `#version 300 es
precision highp float;
in vec4 vCol; uniform float uFace; out vec4 o;
void main() { float a = vCol.a * uFace; o = vec4(vCol.rgb * a, a); }`;
