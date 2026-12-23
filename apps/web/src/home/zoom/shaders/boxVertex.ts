export const BOX_VERTEX = `#version 300 es
in vec3 aPos; in vec4 iBox; in vec4 iCol; in vec3 iScale;
uniform mat4 uVP;
out vec4 vCol;
void main() { gl_Position = uVP * vec4(iBox.xyz + aPos * iScale * iBox.w, 1.0); vCol = iCol; }`;
