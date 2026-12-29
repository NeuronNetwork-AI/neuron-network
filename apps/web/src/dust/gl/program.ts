import type { Gl } from "./resources.ts";

export type Program = {
  readonly handle: WebGLProgram;
  at(uniform: string): WebGLUniformLocation | null;
  attribute(name: string): number;
};

function compile(gl: Gl, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("no shader");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) || "shader compile failed");
  }
  return shader;
}

export function createProgram(gl: Gl, vertex: string, fragment: string): Program {
  const handle = gl.createProgram();
  const shaders = [
    compile(gl, gl.VERTEX_SHADER, vertex),
    compile(gl, gl.FRAGMENT_SHADER, fragment),
  ];
  shaders.forEach((shader) => gl.attachShader(handle, shader));
  gl.linkProgram(handle);
  shaders.forEach((shader) => gl.deleteShader(shader));
  if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(handle) || "link failed");
  }
  const found = new Map<string, WebGLUniformLocation | null>();
  return {
    handle,
    at: (uniform) => {
      if (!found.has(uniform)) found.set(uniform, gl.getUniformLocation(handle, uniform));
      return found.get(uniform) ?? null;
    },
    attribute: (name) => gl.getAttribLocation(handle, name),
  };
}
